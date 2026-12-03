// A thin byte-range relay -- no muxing, no transcoding, just forwards
// whatever Range header the browser's MSE pump (#lib/mse/dualTrackPlayer)
// asked for straight to the resolved CDN URL and streams the response back
// untouched. This is what lets the browser do its own buffering via two
// MediaSource SourceBuffers instead of a live ffmpeg remux -- the same
// mechanism a real DASH player uses for split video/audio adaptation sets,
// just with this route standing in for direct CORS-friendly access to the
// underlying CDN. Generic over any app: it only ever touches the generic
// ResolvedStream shape (src/routes/api/stream is the same way).
import { requireTrackName, resolveTrack, streamChoiceFrom } from '#api/apps/trackResolution';
import type { RequestHandler } from './$types';

function forwardableHeaders(upstream: Response): Headers {
	const headers = new Headers();
	for (const key of ['content-type', 'content-length', 'content-range', 'accept-ranges']) {
		const value = upstream.headers.get(key);
		if (value) headers.set(key, value);
	}
	return headers;
}

export const GET: RequestHandler = async ({ params, url, request }) => {
	const { appId, sessionId } = params;
	const track = requireTrackName(params.track);
	const target = await resolveTrack(appId, sessionId, track, streamChoiceFrom(url));

	// Shaka asks for small segment ranges, which pass through as they are. A
	// plain <video> asks for open-ended ones, which get split up upstream.
	const upstream = await target.fetchRange(request.headers.get('range') ?? undefined);

	return new Response(upstream.body, {
		status: upstream.status,
		headers: forwardableHeaders(upstream)
	});
};
