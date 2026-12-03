// The audio output setting in the app settings. PipeWire runs system wide
// (nix/module.nix) with an "All outputs" sink that plays to every device at
// once, the default. Picking a single device makes it PipeWire's default sink,
// which WirePlumber remembers across restarts and gives up on by itself when
// the device goes away, falling back to the highest priority sink again.
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';

const run = promisify(execFile);

// Pinned by the NixOS module, along with PULSE_SERVER for where to find PipeWire.
const PACTL = process.env.PIVI_PACTL;

/** The combined sink's node name, from nix/module.nix. */
const ALL_OUTPUTS = 'pivi_all_outputs';

export type AudioOutput = { name: string; description: string };
export type AudioSettings = {
	supported: boolean;
	current: string | null;
	outputs: AudioOutput[];
	/** Of the current output, 1 is unchanged, up to MAX_VOLUME. */
	volume: number;
	muted: boolean;
};

/**
 * PipeWire amplifies past 100%, for when what the TV or a soundbar does with
 * the signal is still too quiet. Further than this mostly adds distortion.
 */
const MAX_VOLUME = 1.5;

type PactlSink = { name: string; description: string | null };

// pactl warns about every non-ASCII character on stderr, stdout stays valid
// JSON. Its plain output is translated, so the C locale keeps it parseable.
async function pactl(...args: string[]): Promise<string> {
	const { stdout } = await run(PACTL!, args, {
		timeout: 10_000,
		maxBuffer: 4 << 20,
		env: { ...process.env, LC_ALL: 'C' }
	});
	return stdout.trim();
}

// "Volume: front-left: 65536 / 100% / 0.00 dB, ...", the first channel stands for all.
async function volume(): Promise<number> {
	const match = /(\d+)%/.exec(await pactl('get-sink-volume', '@DEFAULT_SINK@'));
	return match ? Number(match[1]) / 100 : 1;
}

async function muted(): Promise<boolean> {
	return (await pactl('get-sink-mute', '@DEFAULT_SINK@')).endsWith('yes');
}

async function sinks(): Promise<AudioOutput[]> {
	const list = JSON.parse(await pactl('--format=json', 'list', 'sinks')) as PactlSink[];
	const outputs = list.map((sink) => ({
		name: sink.name,
		// An unnamed device comes through as "(null)".
		description: sink.description && sink.description !== '(null)' ? sink.description : sink.name
	}));
	// All outputs first, it's the one most people want.
	return outputs.sort((a, b) => Number(b.name === ALL_OUTPUTS) - Number(a.name === ALL_OUTPUTS));
}

export async function audioSettings(): Promise<AudioSettings> {
	if (!PACTL) return { supported: false, current: null, outputs: [], volume: 1, muted: false };
	const [outputs, current, level, mute] = await Promise.all([
		sinks(),
		pactl('get-default-sink'),
		volume(),
		muted()
	]);
	return { supported: true, current: current || null, outputs, volume: level, muted: mute };
}

/** The current output's volume, clamped to 0..MAX_VOLUME. Unmutes, like turning a knob does. */
export async function setAudioVolume(level: number): Promise<void> {
	if (!PACTL) throw new Error('The volume can only be changed on a pivi device');
	const percent = Math.round(Math.min(MAX_VOLUME, Math.max(0, level)) * 100);
	await pactl('set-sink-volume', '@DEFAULT_SINK@', `${percent}%`);
	await pactl('set-sink-mute', '@DEFAULT_SINK@', '0');
}

export async function setAudioMuted(mute: boolean): Promise<void> {
	if (!PACTL) throw new Error('The volume can only be changed on a pivi device');
	await pactl('set-sink-mute', '@DEFAULT_SINK@', mute ? '1' : '0');
}

/** Switches the default output. Playing sound moves over right away. */
export async function setAudioOutput(name: string): Promise<void> {
	if (!PACTL) throw new Error('The audio output can only be changed on a pivi device');
	if (!(await sinks()).some((sink) => sink.name === name)) {
		throw new Error(`No audio output "${name}"`);
	}
	await pactl('set-default-sink', name);
}
