// The display mode setting in the app settings. The kiosk can only set its
// mode from inside its own session, so the choice is a file the kiosk reads
// when it starts (nix/module.nix), and changing it restarts the kiosk.
import { execFile } from 'node:child_process';
import { readdir, readFile, writeFile } from 'node:fs/promises';
import { promisify } from 'node:util';

const run = promisify(execFile);

// All pinned by the NixOS module, unset outside the appliance image.
const MODE_FILE = process.env.PIVI_DISPLAY_MODE_FILE;
const SYSTEMCTL = process.env.PIVI_SYSTEMCTL;
const KIOSK_UNIT = process.env.PIVI_KIOSK_UNIT;

/** `auto` is 1080p up to the Pi 4 and the TV's own mode elsewhere, `native` always the TV's own. */
export const AUTO_MODE = 'auto';
export const NATIVE_MODE = 'native';

export type DisplaySettings = { supported: boolean; mode: string; modes: string[] };

// What the connected TVs offer, biggest first. Interlaced modes (`1920x1080i`)
// are left out, they look worse on every TV than the progressive mode below them.
async function offeredModes(): Promise<string[]> {
	const connectors = (await readdir('/sys/class/drm').catch(() => [])).filter((name) =>
		/^card\d+-/.test(name)
	);
	const modes = new Set<string>();
	for (const name of connectors) {
		const status = await readFile(`/sys/class/drm/${name}/status`, 'utf8').catch(() => '');
		if (status.trim() !== 'connected') continue;
		const list = await readFile(`/sys/class/drm/${name}/modes`, 'utf8').catch(() => '');
		for (const mode of list.split('\n')) if (/^\d+x\d+$/.test(mode)) modes.add(mode);
	}
	const pixels = (mode: string) =>
		mode
			.split('x')
			.map(Number)
			.reduce((a, b) => a * b, 1);
	return [...modes].sort((a, b) => pixels(b) - pixels(a));
}

async function storedMode(): Promise<string> {
	if (!MODE_FILE) return AUTO_MODE;
	return (await readFile(MODE_FILE, 'utf8').catch(() => '')).trim() || AUTO_MODE;
}

export async function displaySettings(): Promise<DisplaySettings> {
	const [mode, modes] = await Promise.all([storedMode(), offeredModes()]);
	return { supported: Boolean(MODE_FILE && SYSTEMCTL && KIOSK_UNIT), mode, modes };
}

/** Saves the mode and restarts the kiosk to apply it, which takes the screen away for a few seconds. */
export async function setDisplayMode(mode: string): Promise<void> {
	if (!MODE_FILE || !SYSTEMCTL || !KIOSK_UNIT) {
		throw new Error('The display mode can only be changed on a pivi device');
	}
	const allowed =
		mode === AUTO_MODE || mode === NATIVE_MODE || (await offeredModes()).includes(mode);
	if (!allowed) throw new Error(`The TV doesn't offer ${mode}`);
	await writeFile(MODE_FILE, `${mode}\n`);
	await run(SYSTEMCTL, ['restart', '--no-block', KIOSK_UNIT]);
}
