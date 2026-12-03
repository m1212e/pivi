// Shared by the stream-track proxy and index routes and the stream-subtitle
// route, so they all resolve a session the same way and fail with the same 404.
import { error } from '@sveltejs/kit';
import { getApp } from '#api/apps/manager';
import { resolveStreamCached } from '#api/apps/streamCache';
import { videoCodecSchema, type ResolvedStream, type VideoCodec } from '@pivi/sdk/protocol';
import { fetchAppUrl, type AppFetchInit } from './appFetch';
import { fetchAppUrlChunked } from './chunkedFetch';
import type { AppInstance, StreamChoice } from './runtime';

/**
 * The player's codec preference as the app gets it. Unknown names are dropped
 * rather than refused, a newer player may know more codecs than this host.
 */
export function knownCodecs(names: readonly string[]): VideoCodec[] | undefined {
	const codecs = names.flatMap((name) => {
		const parsed = videoCodecSchema.safeParse(name);
		return parsed.success ? [parsed.data] : [];
	});
	return codecs.length > 0 ? codecs : undefined;
}

/**
 * The player's `?quality=` and `?codecs=` (#lib/playback/urls), read the same
 * way by every stream route so they all hit the same cache entry.
 */
export function streamChoiceFrom(url: URL): StreamChoice {
	return {
		maxHeight: Number(url.searchParams.get('quality')) || undefined,
		codecs: knownCodecs((url.searchParams.get('codecs') ?? '').split(','))
	};
}

/** Rejects a `[track]` route param that isn't video or audio before it picks a URL. */
export function requireTrackName(track: string): 'video' | 'audio' {
	if (track === 'video' || track === 'audio') return track;
	error(400, 'Invalid track');
}

/**
 * Used by the stream-subtitle route, which needs the whole resolved stream.
 * Any failure becomes a 404 so an app that can't serve a session doesn't
 * show up as a server error. The app comes along so the route can fetch its
 * URLs through fetchAppUrl.
 */
export async function resolveStreamOrError(
	appId: string,
	sessionId: string,
	choice: StreamChoice
): Promise<{ app: AppInstance; stream: ResolvedStream }> {
	try {
		const app = await getApp(appId);
		return { app, stream: await resolveStreamCached(appId, sessionId, app, choice) };
	} catch (err) {
		error(404, err instanceof Error ? err.message : 'Could not resolve stream');
	}
}

/**
 * The CDN url the stream-track routes proxy bytes from or read the segment
 * index of, with fetches bound to it that keep redirects to what the app may
 * reach. `fetchRange` is for relaying a client's Range request, see
 * chunkedFetch.ts. 404s when the stream has no such track.
 */
export async function resolveTrack(
	appId: string,
	sessionId: string,
	track: 'video' | 'audio',
	choice: StreamChoice
): Promise<{
	url: string;
	fetch: (init?: AppFetchInit) => Promise<Response>;
	fetchRange: (range: string | undefined, signal?: AbortSignal) => Promise<Response>;
}> {
	const { app, stream } = await resolveStreamOrError(appId, sessionId, choice);
	const url = track === 'video' ? stream.videoUrl : stream.audioUrl;
	if (!url) error(404, `No ${track} track for this session`);
	return {
		url,
		fetch: (init) => fetchAppUrl(app, url, init),
		fetchRange: (range, signal) => fetchAppUrlChunked(app, url, range, { signal })
	};
}
