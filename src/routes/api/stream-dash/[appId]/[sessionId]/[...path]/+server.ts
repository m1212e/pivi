// The DASH counterpart of stream-hls: serves a session's DASH manifest (see
// @pivi/sdk/protocol's `videoContainer: 'dash'`) and every segment it
// references, so the player (#lib/mse/manifestPlayer) never talks to the
// app's CDN itself.
//
// `manifest.mpd` is the session's own manifest. It redirects to the
// manifest's proxied path (dashManifest.ts), so the player resolves the
// manifest's relative links against that path and they land here too.
// Manifests are rewritten on the way through, segments are relayed untouched
// with Range forwarded.
import { error, redirect } from '@sveltejs/kit';
import { assertAppUrl, fetchAppUrlFollowed, readTextCapped } from '#api/apps/appFetch';
import { dashProxyUrl, dashUpstreamFor, isManifest, rewriteManifest } from '#api/apps/dashManifest';
import { getApp } from '#api/apps/manager';
import { resolveStreamOrError, streamChoiceFrom } from '#api/apps/trackResolution';
import type { RequestHandler } from './$types';

// A long VOD manifest with SegmentTimeline runs to a few hundred KB.
const MAX_MANIFEST_BYTES = 4 << 20;

const FORWARDED_HEADERS = ['content-type', 'content-length', 'content-range', 'accept-ranges'];

function forwardedHeaders(upstream: Response): Headers {
	const headers = new Headers();
	for (const key of FORWARDED_HEADERS) {
		const value = upstream.headers.get(key);
		if (value) headers.set(key, value);
	}
	return headers;
}

// The session's own manifest, see the comment at the top.
async function sessionManifest(appId: string, sessionId: string, url: URL): Promise<never> {
	const { stream } = await resolveStreamOrError(appId, sessionId, streamChoiceFrom(url));
	if (stream.videoContainer !== 'dash') error(404, 'This session is not a DASH stream');
	redirect(302, dashProxyUrl(appId, sessionId, stream.videoUrl));
}

// The upstream URL a proxied path stands for, held to the app's domains.
async function proxiedTarget(appId: string, sessionId: string, url: URL) {
	// The raw path, since the decoded route param would turn an upstream %2F
	// into a separator.
	const prefix = `/api/stream-dash/${encodeURIComponent(appId)}/${encodeURIComponent(sessionId)}/`;
	const rawPath = url.pathname.startsWith(prefix) ? url.pathname.slice(prefix.length) : '';
	const upstream = dashUpstreamFor(appId, sessionId, rawPath, url.search);
	if (!upstream) error(403, 'Unknown DASH resource');
	try {
		const app = await getApp(appId);
		// Signed means a manifest named the host, not that it's allowed.
		await assertAppUrl(app, upstream);
		return { app, upstream };
	} catch (err) {
		console.warn(`[stream-dash] ${appId}: refused ${new URL(upstream).hostname}: ${String(err)}`);
		error(403, err instanceof Error ? err.message : 'Refused');
	}
}

async function manifestResponse(
	response: Response,
	upstream: string,
	finalUrl: string,
	appId: string,
	sessionId: string
): Promise<Response> {
	// Relative links resolve against where the manifest really is, so the
	// player has to load it from there.
	if (finalUrl !== upstream) {
		await response.body?.cancel();
		redirect(302, dashProxyUrl(appId, sessionId, finalUrl));
	}
	const text = await readTextCapped(response, MAX_MANIFEST_BYTES).catch(() =>
		error(502, 'Manifest too large')
	);
	return new Response(rewriteManifest(text, finalUrl, appId, sessionId), {
		headers: {
			'content-type': 'application/dash+xml',
			// A live manifest changes every few seconds.
			'cache-control': 'no-store'
		}
	});
}

export const GET: RequestHandler = async ({ params, url, request }) => {
	const { appId, sessionId } = params;
	if (params.path === 'manifest.mpd') return sessionManifest(appId, sessionId, url);

	const { app, upstream } = await proxiedTarget(appId, sessionId, url);
	const range = request.headers.get('range');
	const method = request.method === 'HEAD' ? 'HEAD' : 'GET';
	const { response, url: finalUrl } = await fetchAppUrlFollowed(app, upstream, {
		method,
		headers: range ? { range } : {},
		signal: request.signal
	}).catch((err: unknown) => error(502, err instanceof Error ? err.message : 'Upstream failed'));

	if (!response.ok) {
		await response.body?.cancel();
		error(response.status === 404 ? 404 : 502, `Upstream answered ${response.status}`);
	}
	if (method === 'GET' && isManifest(response.headers.get('content-type'), finalUrl)) {
		return manifestResponse(response, upstream, finalUrl, appId, sessionId);
	}
	return new Response(response.body, {
		status: response.status,
		headers: forwardedHeaders(response)
	});
};
