// Which video codec the player asks apps for. Automatic puts what this browser
// decodes in hardware first, then whatever is cheapest to decode in software.
// The viewer can always pick another one, even one that plays badly here.
import type { VideoCodec } from '@pivi/sdk/protocol';

/** What the codec picker offers. `auto` follows the device. */
export type CodecChoice = 'auto' | VideoCodec;

// Cheapest to decode in software first. HEVC is mostly hardware only in
// Chromium on Linux, so it rarely plays at all without a decoder.
const SOFTWARE_ORDER: VideoCodec[] = ['h264', 'vp9', 'hevc', 'av1'];

export const CODEC_CHOICES: readonly CodecChoice[] = ['auto', ...SOFTWARE_ORDER];

export function isCodecChoice(value: unknown): value is CodecChoice {
	return CODEC_CHOICES.includes(value as CodecChoice);
}

/** How this browser decodes each codec, from mediaCapabilities. */
export type DecoderSupport = { supported: VideoCodec[]; hardware: VideoCodec[] };

// A representative stream per codec. The profile matters, a browser can
// decode one profile of a codec in hardware and not another.
const PROBES: Record<VideoCodec, string> = {
	h264: 'video/mp4; codecs="avc1.640028"',
	vp9: 'video/webm; codecs="vp09.00.40.08"',
	av1: 'video/mp4; codecs="av01.0.08M.08"',
	hevc: 'video/mp4; codecs="hvc1.1.6.L120.90"'
};

let detected: Promise<DecoderSupport> | undefined;

/** Asked once per page load, at the height the player starts on. Never rejects. */
export function decoderSupport(height: number): Promise<DecoderSupport> {
	detected ??= detect(height);
	return detected;
}

async function detect(height: number): Promise<DecoderSupport> {
	const support: DecoderSupport = { supported: [], hardware: [] };
	if (typeof navigator === 'undefined' || !navigator.mediaCapabilities) return support;
	const width = Math.round((height * 16) / 9);
	await Promise.all(
		SOFTWARE_ORDER.map(async (codec) => {
			try {
				const info = await navigator.mediaCapabilities.decodingInfo({
					type: 'media-source',
					video: { contentType: PROBES[codec], width, height, bitrate: 5_000_000, framerate: 30 }
				});
				if (!info.supported) return;
				support.supported.push(codec);
				// Chromium reports powerEfficient only for a hardware decoder.
				if (info.powerEfficient) support.hardware.push(codec);
			} catch {
				// Counts as unsupported.
			}
		})
	);
	// Keep the software order, whatever order the answers came in.
	const byOrder = (a: VideoCodec, b: VideoCodec) =>
		SOFTWARE_ORDER.indexOf(a) - SOFTWARE_ORDER.indexOf(b);
	support.supported.sort(byOrder);
	support.hardware.sort(byOrder);
	return support;
}

/**
 * The codec list sent to apps, most wanted first. A picked codec always leads
 * even if this browser can't play it, the viewer asked for it.
 */
export function codecPreference(choice: CodecChoice, support: DecoderSupport): VideoCodec[] {
	const playable = support.supported.length > 0 ? support.supported : SOFTWARE_ORDER;
	const automatic = [
		...support.hardware,
		...playable.filter((codec) => !support.hardware.includes(codec))
	];
	if (choice === 'auto') return automatic;
	return [choice, ...automatic.filter((codec) => codec !== choice)];
}

/** Display names, codec names aren't translated. */
export const CODEC_NAMES: Record<VideoCodec, string> = {
	h264: 'H.264',
	vp9: 'VP9',
	av1: 'AV1',
	hevc: 'HEVC'
};

/** What the codec pickers on the TV and the phone show. Null where there is nothing to pick. */
export type CodecPicker = {
	choice: CodecChoice;
	/** What automatic currently means here, shown next to it. */
	automatic: VideoCodec | null;
	/** Marked in the list, the rest decode in software. */
	hardware: VideoCodec[];
};

/** "Automatic (H.264)" and the like, used by both pickers. */
export function codecLabel(
	choice: CodecChoice,
	picker: CodecPicker,
	automaticWord: string
): string {
	if (choice !== 'auto') return CODEC_NAMES[choice];
	return picker.automatic ? `${automaticWord} (${CODEC_NAMES[picker.automatic]})` : automaticWord;
}
