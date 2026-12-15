import type { ResolvedStream } from '@pivi/sdk/protocol';
import type { AppInstance, StreamChoice } from './runtime';
import { createTtlCache } from './ttlCache';
import { assertAppUrl } from './appFetch';

// The host (ffmpeg, the stream proxy) fetches whatever URLs an app returns, so
// they're checked before anything is cached or handed on: each has to be on a
// domain the app declared and the user allowed, and to resolve to a public
// address. Otherwise an app could point the host at the LAN or at its own
// services.
async function assertSafeStream(app: AppInstance, stream: ResolvedStream): Promise<void> {
	const urls = [
		stream.videoUrl,
		...(stream.audioUrl ? [stream.audioUrl] : []),
		...(stream.subtitleTracks ?? []).map((track) => track.url),
		...(stream.drm ? [stream.drm.licenseUrl] : [])
	];
	for (const url of urls) await assertAppUrl(app, url);
}

const cache = createTtlCache<ResolvedStream>(5 * 60 * 1000);
// Resolutions still running. The video and audio tracks and the player page ask
// for the same stream at once, and every extra resolution in the app's small
// VM (an extractor process, typically) is a chance for the out-of-memory
// killer to take the whole app down.
const inFlight = new Map<string, Promise<ResolvedStream>>();

/**
 * Called by manager.ts whenever an app stops, so a restarted app or one with a
 * revoked permission doesn't keep serving streams resolved under the old terms.
 */
export function dropStreamCache(appId: string): void {
	cache.deletePrefix(`${appId}:`);
}

/**
 * Called when the player stops or finishes a session, so opening it again asks
 * the app afresh and gets the `startPosition` it now has, not the cached one.
 */
export function dropSessionStreams(appId: string, sessionId: string): void {
	cache.deletePrefix(`${appId}:${sessionId}:`);
}

/**
 * The one way the stream routes and the playback query get a session's stream,
 * so the url checks always apply. Resolving is the app's own work and usually
 * too slow to repeat on every seek.
 */
export function resolveStreamCached(
	appId: string,
	sessionId: string,
	app: AppInstance,
	choice: StreamChoice = {}
): Promise<ResolvedStream> {
	// A quality or codec change is a genuinely different resolved stream
	// (different URLs/codecs), not just a different offset into the same one,
	// so it needs its own cache entry rather than reusing whatever the last
	// resolution for this session happened to be.
	const key = `${appId}:${sessionId}:${choice.maxHeight ?? 'auto'}:${choice.codecs?.join(',') ?? 'any'}`;
	const hit = cache.get(key);
	if (hit) return Promise.resolve(hit);

	const running = inFlight.get(key);
	if (running) return running;

	const resolution = (async () => {
		const value = await app.resolveStream(sessionId, choice);
		await assertSafeStream(app, value);
		cache.set(key, value);
		return value;
	})().finally(() => inFlight.delete(key));
	inFlight.set(key, resolution);
	return resolution;
}
