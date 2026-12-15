import { attachDualTrackSource, type DualTrackHandle } from '#lib/mse/dualTrackPlayer';
import {
	attachManifestSource,
	KEY_SYSTEM_UNAVAILABLE,
	type ManifestHandle
} from '#lib/mse/manifestPlayer';
import { describeError } from './errors';
import {
	isManifest,
	isMseCandidate,
	type MseQualityMeta,
	type QualityMeta,
	type QualityOption
} from './quality';
import { clampSeek, settleTimeUpdate, type SeekTarget } from './seek';
import { fetchTrackIndexes } from './segmentIndex';
import { mimeTypeFor, type SessionUrls } from './urls';

type Deps = {
	urls: SessionUrls;
	duration: number;
	getVideo: () => HTMLVideoElement | undefined;
	getQuality: () => QualityOption | undefined;
};

// Fallback reason for the diagnostics panel when the element itself errors.
function describeMediaError(error: MediaError | null | undefined): string {
	if (!error) return 'native video error (no detail available)';
	return `native video error ${error.code}: ${error.message || '(no message)'}`;
}

/** The path currently playing, shown in the diagnostics panel. */
export type PlaybackMode = 'direct' | 'mse' | 'ffmpeg' | 'hls';

/**
 * Playback core of the TV play page. Not every stream plays everywhere, so it
 * drives one <video> through three ways to play, best first.
 *
 * - direct: one URL, plain `<video src>`, native seeking.
 * - mse: separate tracks via Shaka over the range proxy, no remuxing.
 * - ffmpeg: live remux proxy. Works everywhere but slowest, so last resort.
 * - hls: an HLS playlist or DASH manifest via Shaka over the stream-hls or
 *   stream-dash proxy. Taken whenever the stream is one, which none of the
 *   others can play, so it has no fallback. Also the only DRM path.
 *
 * Owns everything derived from the element's clock (position, buffering,
 * seek bookkeeping). Must be created during component init.
 */
export function createPlayerEngine({ urls, duration, getVideo, getQuality }: Deps) {
	let mode = $state<PlaybackMode>('ffmpeg');
	let playing = $state(false);
	// True from the start, the first frame always has a gap.
	let buffering = $state(true);
	let currentTime = $state(0);
	// An ffmpeg seek reopens the stream at a new offset, so the element clock only counts from there.
	let seekOffset = $state(0);
	// Where the last seek should land, until playback gets there.
	// Without it the progress bar jumps after a scrub. The element reports the old
	// time for a moment and an ffmpeg reopen adds the offset twice.
	let seekTarget = $state<SeekTarget>(null);
	// Shown in the diagnostics panel so nobody has to dig through the console.
	let lastFallbackReason = $state<string | null>(null);
	// Set once ffmpeg, the last resort, reports an error.
	let failed = $state(false);
	// The stream is encrypted and this browser has no Widevine CDM.
	let drmUnavailable = $state(false);
	// Seconds behind the live edge of a live HLS stream, null otherwise.
	let liveLatency = $state<number | null>(null);

	let dualTrackHandle: DualTrackHandle | undefined;
	let hlsHandle: ManifestHandle | undefined;
	// Video and audio pumps can both fail at once. A second fallback would tear
	// down a SourceBuffer the first one is already discarding.
	let fallenBack = false;

	const position = $derived(seekOffset + currentTime);

	const streamUrlFor = (seconds: number) => urls.stream(seconds, getQuality());

	// Both handles own a Shaka player, at most one is set.
	function destroyShaka() {
		dualTrackHandle?.destroy().catch(() => {});
		dualTrackHandle = undefined;
		hlsHandle?.destroy().catch(() => {});
		hlsHandle = undefined;
	}

	// Stop Shaka fetching after leaving the page.
	$effect(() => destroyShaka);

	// Polled rather than read on timeupdate: while paused the element is quiet,
	// but the live edge keeps moving away.
	$effect(() => {
		const timer = setInterval(() => (liveLatency = hlsHandle?.liveLatency() ?? null), 1000);
		return () => clearInterval(timer);
	});

	/** ffmpeg output can't seek natively, so a seek reopens the stream at the new offset. */
	function reloadFfmpegStream(el: HTMLVideoElement, seconds: number) {
		buffering = true;
		seekOffset = seconds;
		// The new request starts at 0 on its own clock. Reset so position doesn't add the old elapsed time.
		currentTime = 0;
		el.src = streamUrlFor(seconds);
		el.load();
		el.play().catch(() => {});
	}

	function fallbackToFfmpeg(resumeSeconds: number, reason: string) {
		const el = getVideo();
		if (!el || fallenBack) return;
		fallenBack = true;
		lastFallbackReason = reason;
		console.error(`Falling back to remux proxy: ${reason}`);
		destroyShaka();
		mode = 'ffmpeg';
		reloadFfmpegStream(el, clampSeek(resumeSeconds, duration));
	}

	function setupDirectPlayback(el: HTMLVideoElement, resumeSeconds: number) {
		mode = 'direct';
		el.src = streamUrlFor(0);
		el.load();
		if (resumeSeconds > 0) {
			el.addEventListener('loadedmetadata', () => (el.currentTime = resumeSeconds), { once: true });
		}
		el.play().catch(() => {});
	}

	async function setupMsePlayback(
		el: HTMLVideoElement,
		meta: MseQualityMeta,
		resumeSeconds: number
	) {
		const quality = getQuality();
		try {
			const { videoIndex, audioIndex } = await fetchTrackIndexes(urls, meta, quality);
			dualTrackHandle = await attachDualTrackSource(
				el,
				{
					videoUrl: urls.track('video', quality),
					audioUrl: urls.track('audio', quality),
					videoMimeType: mimeTypeFor(meta.videoContainer, 'video'),
					audioMimeType: mimeTypeFor(meta.audioContainer, 'audio'),
					videoCodec: meta.vcodec,
					audioCodec: meta.acodec,
					videoIndex,
					audioIndex,
					duration
				},
				(err) => fallbackToFfmpeg(position, `MSE playback failed: ${describeError(err)}`),
				resumeSeconds
			);
			mode = 'mse';
			// Shaka doesn't autoplay on load.
			el.play().catch(() => {});
		} catch (err) {
			fallbackToFfmpeg(resumeSeconds, `MSE setup failed: ${describeError(err)}`);
		}
	}

	// Shaka reports recoverable errors too and retries those itself.
	function isCritical(err: unknown): boolean {
		return (err as { severity?: number } | undefined)?.severity !== 1;
	}

	async function setupManifestPlayback(
		el: HTMLVideoElement,
		kind: 'hls' | 'dash',
		resumeSeconds: number
	) {
		mode = 'hls';
		const onError = (err: unknown) => {
			if (!isCritical(err)) return;
			lastFallbackReason = `${kind.toUpperCase()} playback failed: ${describeError(err)}`;
			if ((err as { code?: unknown } | undefined)?.code === KEY_SYSTEM_UNAVAILABLE) {
				drmUnavailable = true;
			}
			failed = true;
		};
		const quality = getQuality();
		const source =
			kind === 'hls'
				? { kind, url: urls.hls(quality) }
				: { kind, url: urls.dash(quality), licenseUrl: urls.license(quality) };
		try {
			hlsHandle = await attachManifestSource(el, source, quality, onError);
			if (resumeSeconds > 0) hlsHandle.seek(resumeSeconds);
			el.play().catch(() => {});
		} catch (err) {
			onError(err);
		}
	}

	/**
	 * Starts playback from scratch on whatever stream `meta` describes. Also
	 * used for quality switches, which are a fresh setup on a different stream.
	 */
	// Setups run one at a time. Two overlapping ones (a quality switch during
	// startup) would each create a Shaka player and leave two on one <video>.
	let setupQueue: Promise<void> = Promise.resolve();

	function setupPlayback(meta: QualityMeta, resumeSeconds: number): Promise<void> {
		setupQueue = setupQueue
			.then(() => runSetup(meta, resumeSeconds))
			.catch((err: unknown) => {
				console.error('playback setup failed', err);
				failed = true;
			});
		return setupQueue;
	}

	function resetFailure() {
		fallenBack = false;
		lastFallbackReason = null;
		drmUnavailable = false;
	}

	async function runSetup(meta: QualityMeta, resumeSeconds: number) {
		const el = getVideo();
		if (!el) return;
		// The playlist already lists every tier, a switch stays on the same player.
		if (isManifest(meta) && hlsHandle) return hlsHandle.setMaxHeight(getQuality());
		resetFailure();
		destroyShaka();
		buffering = true;
		seekOffset = 0;
		// Show the resume point now, the old stream's time is stale.
		currentTime = resumeSeconds;
		seekTarget = null;

		if (isManifest(meta)) {
			await setupManifestPlayback(el, meta.videoContainer, resumeSeconds);
		} else if (meta.direct) {
			setupDirectPlayback(el, resumeSeconds);
		} else if (isMseCandidate(meta)) {
			await setupMsePlayback(el, meta, resumeSeconds);
		} else {
			fallbackToFfmpeg(resumeSeconds, 'no audio track resolved for this session');
		}
	}

	function seek(seconds: number) {
		const el = getVideo();
		if (!el || duration <= 0) return;
		const clamped = clampSeek(seconds, duration);
		const seekActions: Record<PlaybackMode, () => void> = {
			direct: () => (el.currentTime = clamped),
			mse: () => dualTrackHandle?.seek(clamped),
			hls: () => hlsHandle?.seek(clamped),
			ffmpeg: () => reloadFfmpegStream(el, clamped)
		};
		seekActions[mode]();
		// Show the target now and ignore stale updates, see seekTarget.
		// ffmpeg already moved position via its offset reset.
		seekTarget = { seconds: clamped, issuedAt: performance.now() };
		if (mode !== 'ffmpeg') currentTime = clamped - seekOffset;
	}

	function togglePlayPause() {
		const el = getVideo();
		if (!el) return;
		if (el.paused) el.play().catch(() => {});
		else el.pause();
	}

	function handleTimeUpdate() {
		const next = getVideo()?.currentTime ?? 0;
		const settled = settleTimeUpdate(seekTarget, seekOffset, next, performance.now());
		seekTarget = settled.target;
		if (settled.apply) currentTime = next;
	}

	// Direct and MSE failures fire this too, next to our own handling.
	// Showing the error screen would destroy the <video> mid fallback.
	// Only give up on ffmpeg and HLS, where nothing is left to fall back to.
	function handleMediaError() {
		if (mode === 'ffmpeg' || mode === 'hls') {
			failed = true;
			return;
		}
		fallbackToFfmpeg(position, describeMediaError(getVideo()?.error));
	}

	/** Spread onto the <video> so the engine sees the element's own state changes. */
	const videoEvents = {
		ontimeupdate: handleTimeUpdate,
		onplay: () => (playing = true),
		onpause: () => (playing = false),
		onwaiting: () => (buffering = true),
		onplaying: () => (buffering = false),
		oncanplay: () => (buffering = false),
		onerror: handleMediaError
	};

	return {
		get mode() {
			return mode;
		},
		get playing() {
			return playing;
		},
		get buffering() {
			return buffering;
		},
		get position() {
			return position;
		},
		get lastFallbackReason() {
			return lastFallbackReason;
		},
		get failed() {
			return failed;
		},
		get drmUnavailable() {
			return drmUnavailable;
		},
		get liveLatency() {
			return liveLatency;
		},
		goToLive: () => hlsHandle?.goToLive(),
		videoEvents,
		setupPlayback,
		seek,
		seekBy: (deltaSeconds: number) => seek(position + deltaSeconds),
		togglePlayPause,
		/** Shaka's running stats, only available while playing through MSE or HLS. */
		getShakaStats: () => (dualTrackHandle ?? hlsHandle)?.getStats() ?? null
	};
}
