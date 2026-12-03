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
export type AudioSettings = { supported: boolean; current: string | null; outputs: AudioOutput[] };

type PactlSink = { name: string; description: string | null };

// pactl warns about every non-ASCII character on stderr, stdout stays valid JSON.
async function pactl(...args: string[]): Promise<string> {
	const { stdout } = await run(PACTL!, args, { timeout: 10_000, maxBuffer: 4 << 20 });
	return stdout.trim();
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
	if (!PACTL) return { supported: false, current: null, outputs: [] };
	const [outputs, current] = await Promise.all([sinks(), pactl('get-default-sink')]);
	return { supported: true, current: current || null, outputs };
}

/** Switches the default output. Playing sound moves over right away. */
export async function setAudioOutput(name: string): Promise<void> {
	if (!PACTL) throw new Error('The audio output can only be changed on a pivi device');
	if (!(await sinks()).some((sink) => sink.name === name)) {
		throw new Error(`No audio output "${name}"`);
	}
	await pactl('set-default-sink', name);
}
