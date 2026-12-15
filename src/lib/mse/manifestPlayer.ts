// The engine's manifest path: Shaka plays the session's HLS playlist or DASH
// manifest through the stream-hls or stream-dash proxy (src/routes/api), which
// point every variant and segment back at themselves. Shaka handles what
// makes these different from the MSE path's static files: live playlists
// that keep growing, starting at the live edge, transmuxing MPEG-TS segments,
// and for DASH, Widevine encrypted content, whose license requests go to the
// stream-license relay.
//
// Quality is a cap rather than a reload: the manifest already lists every
// variant, so a switch just picks another one and Shaka moves over at the
// next segment.
import { loadShaka } from './shaka';

/** What the engine plays here, see `videoContainer` in @pivi/sdk/protocol. */
export type ManifestSource = {
	kind: 'hls' | 'dash';
	url: string;
	// The stream-license relay, for a DASH stream that may be encrypted.
	licenseUrl?: string;
};

const WIDEVINE = 'com.widevine.alpha';

/**
 * Shaka's error when no requested key system is available, which on the TV
 * means the Widevine CDM isn't installed (yet), see pivi-widevine in
 * nix/module.nix.
 */
export const KEY_SYSTEM_UNAVAILABLE = 6001;

/** Kept by the engine to seek, switch quality, tear down, and read stats. */
export type ManifestHandle = {
	seek(seconds: number): void;
	/** Picks the best variant at or below `height`, or lets Shaka adapt when undefined. */
	setMaxHeight(height: number | undefined): void;
	/** Seconds behind the live edge, null for a stream that isn't live. */
	liveLatency(): number | null;
	goToLive(): void;
	destroy(): Promise<void>;
	getStats(): unknown;
};

type Shaka = Awaited<ReturnType<typeof loadShaka>>;
type ShakaPlayer = InstanceType<Shaka['Player']>;

// Several variants can share a height (60 fps and 30 fps), the highest
// bandwidth one wins. Below the lowest variant the lowest one plays.
function variantFor(player: ShakaPlayer, height: number) {
	const variants = player
		.getVariantTracks()
		.filter((track) => track.height != null)
		.sort((a, b) => b.height! - a.height! || b.bandwidth - a.bandwidth);
	return variants.find((track) => track.height! <= height) ?? variants.at(-1);
}

function applyMaxHeight(player: ShakaPlayer, height: number | undefined, switching: boolean) {
	player.configure('abr.enabled', height === undefined);
	if (height === undefined) return;
	const variant = variantFor(player, height);
	// Clearing the buffer on a switch makes it show within a couple of
	// seconds instead of after everything already buffered played out.
	if (variant && !variant.active) player.selectVariantTrack(variant, switching, 2);
}

/**
 * Plays `source` in `videoEl` through Shaka. Rejects when the browser can't,
 * there is no fallback for a manifest, so the caller shows its error screen.
 */
export async function attachManifestSource(
	videoEl: HTMLVideoElement,
	source: ManifestSource,
	maxHeight: number | undefined,
	onError: (err: unknown) => void = () => {}
): Promise<ManifestHandle> {
	const shaka = await loadShaka();
	if (!shaka.Player.isBrowserSupported()) {
		throw new Error('Shaka Player is not supported in this browser');
	}

	const player = new shaka.Player();
	player.addEventListener('error', ((event: CustomEvent) =>
		onError(event.detail)) as EventListener);
	await player.attach(videoEl);
	player.configure('abr.enabled', maxHeight === undefined);
	// Some Twitch channels send fMP4 segments stamped with the broadcast's
	// running time (hours in), while Shaka's live timeline starts near 0. By
	// default Shaka trusts those stamps and buffers far ahead of the playhead,
	// which then waits forever. In sequence mode segments are placed one after
	// another on Shaka's timeline, whatever their stamps, for TS as for fMP4.
	player.configure('manifest.hls.sequenceMode', true);
	if (source.licenseUrl) {
		player.configure({
			drm: {
				// Only used when the manifest says the content is encrypted.
				servers: { [WIDEVINE]: new URL(source.licenseUrl, location.origin).href },
				// The software CDM, all desktop Chromium has. Naming it spares
				// Chromium's warning about an empty robustness.
				advanced: {
					[WIDEVINE]: {
						videoRobustness: ['SW_SECURE_CRYPTO'],
						audioRobustness: ['SW_SECURE_CRYPTO']
					}
				}
			}
		});
	}
	// Absolute, since Shaka resolves the manifest's own links against it, and
	// against a bare path they come out as file:// URLs the browser refuses.
	// Naming the type spares Shaka a request to sniff it.
	const absoluteUrl = new URL(source.url, location.origin).href;
	await player.load(
		absoluteUrl,
		undefined,
		source.kind === 'hls' ? 'application/x-mpegurl' : 'application/dash+xml'
	);
	applyMaxHeight(player, maxHeight, false);

	return {
		seek(seconds) {
			const { start, end } = player.seekRange();
			videoEl.currentTime = Math.max(start, Math.min(end, seconds));
		},
		setMaxHeight: (height) => applyMaxHeight(player, height, true),
		// The seek range ends where Shaka plays a live stream from (the edge
		// minus its safety delay), so playing from there counts as 0 behind.
		liveLatency: () =>
			player.isLive() ? Math.max(0, player.seekRange().end - videoEl.currentTime) : null,
		goToLive: () => {
			player.goToLive();
			videoEl.play().catch(() => {});
		},
		destroy: () => player.destroy(),
		getStats: () => player.getStats()
	};
}
