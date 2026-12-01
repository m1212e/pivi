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
const AUTO_MODE = 'auto';
const NATIVE_MODE = 'native';

export type DisplaySettings = { supported: boolean; mode: string; modes: string[] };

// What the connected TVs offer, biggest first. Interlaced modes (`1920x1080i`)
// are left out, they look worse on every TV than the progressive mode below them.
async function offeredModes(): Promise<string[]> {
	const connectors = (await readdir('/sys/class/drm').catch(() => [])).filter((name) =>
		/^card\d+-/.test(name)
	);
	const modes = new Set((await Promise.all(connectors.map(connectorModes))).flat());
	const pixels = (mode: string) =>
		mode
			.split('x')
			.map(Number)
			.reduce((a, b) => a * b, 1);
	return [...modes].sort((a, b) => pixels(b) - pixels(a));
}

async function connectorModes(name: string): Promise<string[]> {
	const status = await readFile(`/sys/class/drm/${name}/status`, 'utf8').catch(() => '');
	if (status.trim() !== 'connected') return [];
	const list = await readFile(`/sys/class/drm/${name}/modes`, 'utf8').catch(() => '');
	return list.split('\n').filter((mode) => /^\d+x\d+$/.test(mode));
}

async function storedMode(): Promise<string> {
	if (!MODE_FILE) return AUTO_MODE;
	return (await readFile(MODE_FILE, 'utf8').catch(() => '')).trim() || AUTO_MODE;
}

export async function displaySettings(): Promise<DisplaySettings> {
	const [mode, modes] = await Promise.all([storedMode(), offeredModes()]);
	return { supported: deviceTools() !== null, mode, modes };
}

/** Saves the mode and restarts the kiosk to apply it, which takes the screen away for a few seconds. */
export async function setDisplayMode(mode: string): Promise<void> {
	const tools = deviceTools();
	if (!tools) throw new Error('The display mode can only be changed on a pivi device');
	if (!(await isPickable(mode))) throw new Error(`The TV doesn't offer ${mode}`);
	await writeFile(tools.modeFile, `${mode}\n`);
	await run(tools.systemctl, ['restart', '--no-block', tools.kioskUnit]);
}

function deviceTools() {
	if (!MODE_FILE || !SYSTEMCTL || !KIOSK_UNIT) return null;
	return { modeFile: MODE_FILE, systemctl: SYSTEMCTL, kioskUnit: KIOSK_UNIT };
}

async function isPickable(mode: string): Promise<boolean> {
	return [AUTO_MODE, NATIVE_MODE, ...(await offeredModes())].includes(mode);
}
