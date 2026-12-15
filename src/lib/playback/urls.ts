// Raw stream URLs never reach the client, these point at the host's proxy routes.
import type { VideoCodec } from '@pivi/sdk/protocol';
import type { Container, QualityOption } from './quality';
import { playHref } from '../routes';

/** The two separate streams MSE plays side by side. */
export type TrackKind = 'video' | 'audio';
/** Handed to the engine, quality catalog and index probe so they all hit the same session. */
export type SessionUrls = ReturnType<typeof createSessionUrls>;

/**
 * One factory so every URL for a session is built with the same encoding.
 * The codec preference is read on every call, so a codec switch reaches the
 * next stream request without new URLs being handed around.
 */
export function createSessionUrls(
	appId: string,
	sessionId: string,
	getCodecs: () => readonly VideoCodec[] = () => []
) {
	const app = encodeURIComponent(appId);
	const session = encodeURIComponent(sessionId);
	const trackBase = `/api/stream-track/${app}/${session}`;
	// An app without quality tiers gets no cap at all. The codecs ride along so
	// every route resolves the same stream (api/apps/trackResolution.ts).
	const qualityParam = (quality: QualityOption | undefined): Record<string, string> => {
		const codecs = getCodecs();
		return {
			...(quality === undefined ? {} : { quality: String(quality) }),
			...(codecs.length > 0 ? { codecs: codecs.join(',') } : {})
		};
	};

	return {
		stream: (seconds: number, quality: QualityOption | undefined) =>
			`/api/stream/${app}/${session}?${new URLSearchParams({ t: String(seconds), ...qualityParam(quality) })}`,
		track: (track: TrackKind, quality: QualityOption | undefined) => {
			const query = new URLSearchParams(qualityParam(quality)).toString();
			return `${trackBase}/${track}${query && `?${query}`}`;
		},
		trackIndex: (track: TrackKind, container: Container, quality: QualityOption | undefined) =>
			`${trackBase}/${track}/index?${new URLSearchParams({ container, ...qualityParam(quality) })}`,
		// The quality only keeps the server on the same resolved stream as the
		// playback info, the player picks among the playlist's variants itself.
		hls: (quality: QualityOption | undefined) => {
			const query = new URLSearchParams(qualityParam(quality)).toString();
			return `/api/stream-hls/${app}/${session}/index.m3u8${query && `?${query}`}`;
		},
		// Redirects to the manifest's proxied location, see the stream-dash route.
		dash: (quality: QualityOption | undefined) => {
			const query = new URLSearchParams(qualityParam(quality)).toString();
			return `/api/stream-dash/${app}/${session}/manifest.mpd${query && `?${query}`}`;
		},
		// Same query as the manifest, so the relay resolves the same stream.
		license: (quality: QualityOption | undefined) => {
			const query = new URLSearchParams(qualityParam(quality)).toString();
			return `/api/stream-license/${app}/${session}${query && `?${query}`}`;
		},
		subtitle: (language: string) =>
			`/api/stream-subtitle/${app}/${session}/${encodeURIComponent(language)}`
	};
}

/** MIME types for the MSE manifest. Uses the resolved container since guessing from the codec gets vp9 and av1 wrong. */
export function mimeTypeFor(container: Container, kind: TrackKind): string {
	return `${kind}/${container}`;
}

/** Lets the player continue into the next entry of a sequence. Callers replace history with it. */
export function nextSessionHref(appId: string, nextSessionId: string, context: string): string {
	return playHref(appId, nextSessionId, context);
}
