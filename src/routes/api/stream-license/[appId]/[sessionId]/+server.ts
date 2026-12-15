// Relays the player's Widevine license challenge for an encrypted DASH session
// to the license server the app named (`drm` on @pivi/sdk/protocol's
// ResolvedStream), with the app's headers. The license URL and whatever token
// rides in those headers never reach the TV page, and the URL gets the same
// per-app domain check as every other app URL.
import { error } from '@sveltejs/kit';
import { assertAppUrl, fetchAppUrl } from '#api/apps/appFetch';
import { licenseFrom } from '#api/apps/license';
import { resolveStreamOrError, streamChoiceFrom } from '#api/apps/trackResolution';
import type { RequestHandler } from './$types';

// A Widevine challenge is a few KB, a license about as much. Anything far
// larger isn't one.
const MAX_CHALLENGE_BYTES = 64 << 10;
const MAX_LICENSE_BYTES = 1 << 20;

async function readCapped(body: ReadableStream<Uint8Array> | null, max: number): Promise<Buffer> {
	if (!body) return Buffer.alloc(0);
	const chunks: Uint8Array[] = [];
	let size = 0;
	for await (const chunk of body) {
		size += chunk.byteLength;
		if (size > max) {
			await body.cancel().catch(() => {});
			error(413, `Body exceeds ${max} bytes`);
		}
		chunks.push(chunk);
	}
	return Buffer.concat(chunks);
}

// The app's license URL for this session, held to its domains.
async function licenseTarget(appId: string, sessionId: string, url: URL) {
	const { app, stream } = await resolveStreamOrError(appId, sessionId, streamChoiceFrom(url));
	const drm = stream.drm;
	if (!drm) error(404, 'This session has no DRM');
	try {
		await assertAppUrl(app, drm.licenseUrl);
	} catch (err) {
		console.warn(`[stream-license] ${appId}: refused license URL: ${String(err)}`);
		error(403, err instanceof Error ? err.message : 'Refused');
	}
	return { app, drm };
}

function unwrapped(appId: string, response: Response, body: Buffer, jsonField?: string): Buffer {
	if (!response.ok) {
		console.warn(
			`[stream-license] ${appId}: license server answered ${response.status}: ${body.toString('utf8', 0, 200)}`
		);
		error(502, `License server answered ${response.status}`);
	}
	try {
		return licenseFrom(body, jsonField);
	} catch (err) {
		error(502, err instanceof Error ? err.message : 'No license');
	}
}

export const POST: RequestHandler = async ({ params, url, request }) => {
	const { appId, sessionId } = params;
	const { app, drm } = await licenseTarget(appId, sessionId, url);
	const challenge = await readCapped(request.body, MAX_CHALLENGE_BYTES);
	const response = await fetchAppUrl(app, drm.licenseUrl, {
		method: 'POST',
		headers: {
			...drm.licenseHeaders,
			'content-type': 'application/octet-stream',
			'content-length': String(challenge.byteLength)
		},
		body: challenge,
		signal: request.signal
	}).catch((err: unknown) => error(502, err instanceof Error ? err.message : 'Upstream failed'));

	const body = await readCapped(response.body, MAX_LICENSE_BYTES);
	const license = unwrapped(appId, response, body, drm.licenseJsonField);
	return new Response(new Uint8Array(license), {
		headers: { 'content-type': 'application/octet-stream', 'cache-control': 'no-store' }
	});
};
