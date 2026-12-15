// The DASH counterpart of hlsPlaylist.ts. A DASH manifest builds most segment
// URLs from templates (`$Number$`, `$Time$`) relative to a BaseURL, so
// rewriting each URL the way HLS playlists are rewritten isn't possible.
// Instead every upstream origin gets a path prefix on the stream-dash route:
//
//   /api/stream-dash/{app}/{session}/o/{signature}/{scheme}/{host}/{upstream path}
//
// A manifest served under that prefix resolves its relative links to more
// paths under it, so templates keep working untouched, and only absolute and
// root-relative URLs in it need rewriting. The signature covers the origin, so
// the route only fetches from hosts a manifest it served named, on top of the
// per-app domain check every fetch gets anyway.
import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';

// Per process, like hlsPlaylist.ts: links only have to outlive one playback.
const KEY = randomBytes(32);

function signatureFor(appId: string, sessionId: string, origin: string): string {
	return createHmac('sha256', KEY)
		.update(`dash\n${appId}\n${sessionId}\n${origin}`)
		.digest('base64url')
		.slice(0, 32);
}

function routeBase(appId: string, sessionId: string): string {
	return `/api/stream-dash/${encodeURIComponent(appId)}/${encodeURIComponent(sessionId)}`;
}

// Everything up to the upstream path, for one origin.
function originPrefix(appId: string, sessionId: string, origin: string): string {
	const url = new URL(origin);
	const scheme = url.protocol.slice(0, -1);
	return `${routeBase(appId, sessionId)}/o/${signatureFor(appId, sessionId, url.origin)}/${scheme}/${url.host}`;
}

/** The proxied path for an absolute upstream http(s) URL, query included. */
export function dashProxyUrl(appId: string, sessionId: string, upstream: string): string {
	const url = new URL(upstream);
	return `${originPrefix(appId, sessionId, url.origin)}${url.pathname}${url.search}`;
}

/**
 * Reads the route's `[...path]` back into the upstream URL, or undefined when
 * it isn't a proxied path or its signature doesn't match.
 */
export function dashUpstreamFor(
	appId: string,
	sessionId: string,
	path: string,
	search: string
): string | undefined {
	const match = /^o\/([A-Za-z0-9_-]{32})\/(https?)\/([^/]+)(\/.*)?$/.exec(path);
	if (!match) return undefined;
	const [, signature, scheme, host, rest = '/'] = match;
	let upstream: URL;
	try {
		upstream = new URL(`${scheme}://${host}${rest}${search}`);
	} catch {
		return undefined;
	}
	// `host` must be exactly a host, a path in it would move the origin.
	if (upstream.host !== host.toLowerCase()) return undefined;
	const expected = Buffer.from(signatureFor(appId, sessionId, upstream.origin));
	const given = Buffer.from(signature);
	if (expected.length !== given.length || !timingSafeEqual(expected, given)) return undefined;
	return upstream.href;
}

/** True for a response that is a DASH manifest rather than a segment. */
export function isManifest(contentType: string | null, url: string): boolean {
	if (contentType?.toLowerCase().includes('dash+xml')) return true;
	return new URL(url).pathname.toLowerCase().endsWith('.mpd');
}

// Element text and attributes that hold a URL the player fetches. Relative
// ones resolve under the proxied manifest's own path and stay as they are.
const URL_ELEMENTS = ['BaseURL', 'Location', 'PatchLocation'];
const URL_ATTRIBUTES = ['media', 'initialization', 'index', 'sourceURL', 'xlink:href'];

/**
 * Rewrites the absolute and root-relative URLs in a manifest fetched from
 * `manifestUrl` to proxied paths. Values are rewritten in their XML escaped
 * form, only the scheme and host change, so `&amp;` in a query stays intact.
 */
export function rewriteManifest(
	text: string,
	manifestUrl: string,
	appId: string,
	sessionId: string
): string {
	const base = new URL(manifestUrl);
	const rewrite = (value: string): string => {
		const trimmed = value.trim();
		let absolute: string;
		if (/^https?:\/\//i.test(trimmed)) absolute = trimmed;
		else if (trimmed.startsWith('//')) absolute = `${base.protocol}${trimmed}`;
		else if (trimmed.startsWith('/')) absolute = `${base.origin}${trimmed}`;
		else return value;
		try {
			// Only the origin is parsed, the rest keeps its template variables
			// and escaping exactly as the manifest had them.
			const origin = new URL(absolute).origin;
			const slash = absolute.indexOf('/', absolute.indexOf('//') + 2);
			const rest = slash === -1 ? '/' : absolute.slice(slash);
			return `${originPrefix(appId, sessionId, origin)}${rest}`;
		} catch {
			return value;
		}
	};

	let out = text;
	for (const name of URL_ELEMENTS) {
		const element = new RegExp(`(<(?:[\\w-]+:)?${name}(?:\\s[^>]*)?>)([^<]*)(</)`, 'g');
		out = out.replace(element, (_, open: string, value: string, close: string) => {
			return `${open}${rewrite(value)}${close}`;
		});
	}
	for (const name of URL_ATTRIBUTES) {
		const attribute = new RegExp(`(\\s${name}\\s*=\\s*)(["'])(.*?)\\2`, 'g');
		out = out.replace(attribute, (_, lead: string, quote: string, value: string) => {
			return `${lead}${quote}${rewrite(value)}${quote}`;
		});
	}
	return out;
}
