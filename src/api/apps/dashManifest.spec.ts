import { describe, expect, it } from 'vitest';
import { dashProxyUrl, dashUpstreamFor, isManifest, rewriteManifest } from './dashManifest';
import { licenseFrom, LicenseError } from './license';

const ROUTE = '/api/stream-dash/cr/ep1/';

// What the route does with a proxied path: strip its own prefix, then read it back.
function upstreamOf(proxied: string): string | undefined {
	const url = new URL(proxied, 'http://tv');
	return dashUpstreamFor('cr', 'ep1', url.pathname.slice(ROUTE.length), url.search);
}

describe('dashProxyUrl', () => {
	it('round trips an upstream URL, query included', () => {
		const upstream = 'https://cdn.example.com/a/b/manifest.mpd?token=x%2Fy&b=2';
		const proxied = dashProxyUrl('cr', 'ep1', upstream);
		expect(proxied.startsWith(ROUTE + 'o/')).toBe(true);
		expect(upstreamOf(proxied)).toBe(upstream);
	});

	it('resolves relative links under the proxied path to the same origin', () => {
		const proxied = dashProxyUrl('cr', 'ep1', 'https://cdn.example.com/a/manifest.mpd');
		const segment = new URL('video/seg-12.m4s', new URL(proxied, 'http://tv')).href;
		expect(upstreamOf(segment)).toBe('https://cdn.example.com/a/video/seg-12.m4s');
	});

	it('refuses another session, a forged signature and a swapped host', () => {
		const proxied = dashProxyUrl('cr', 'ep1', 'https://cdn.example.com/m.mpd');
		const path = new URL(proxied, 'http://tv').pathname.slice(ROUTE.length);
		expect(dashUpstreamFor('cr', 'ep2', path, '')).toBeUndefined();
		expect(dashUpstreamFor('cr', 'ep1', path.replace(/^o\/./, 'o/A'), '')).toBeUndefined();
		expect(
			dashUpstreamFor('cr', 'ep1', path.replace('cdn.example.com', 'evil.example.com'), '')
		).toBeUndefined();
		expect(dashUpstreamFor('cr', 'ep1', 'manifest.mpd', '')).toBeUndefined();
	});
});

describe('rewriteManifest', () => {
	const manifestUrl = 'https://cdn.example.com/a/manifest.mpd';

	it('keeps relative links and templates as they are', () => {
		const mpd = `<MPD><Period><AdaptationSet><SegmentTemplate media="v/$Number$.m4s" initialization="v/init.mp4"/></AdaptationSet></Period></MPD>`;
		expect(rewriteManifest(mpd, manifestUrl, 'cr', 'ep1')).toBe(mpd);
	});

	it('proxies absolute and root-relative BaseURLs and template attributes', () => {
		const mpd = [
			'<MPD>',
			'<BaseURL>https://other.example.com/x/</BaseURL>',
			'<Period><BaseURL serviceLocation="b">/root/</BaseURL>',
			'<SegmentTemplate media="https://seg.example.com/$RepresentationID$/$Number$.m4s?t=1&amp;u=2" initialization="//seg.example.com/init.mp4"/>',
			'</Period></MPD>'
		].join('');
		const out = rewriteManifest(mpd, manifestUrl, 'cr', 'ep1');
		const values = [
			...out.matchAll(/<BaseURL[^>]*>([^<]*)<\/BaseURL>/g),
			...out.matchAll(/(?:media|initialization)="([^"]*)"/g)
		].map((m) => m[1]!);
		expect(values).toHaveLength(4);
		for (const value of values) expect(value.startsWith(ROUTE + 'o/')).toBe(true);

		const [other, root, media, init] = values;
		expect(upstreamOf(other!)).toBe('https://other.example.com/x/');
		expect(upstreamOf(root!)).toBe('https://cdn.example.com/root/');
		// Template variables and XML escaping survive untouched.
		expect(media!.endsWith('/$RepresentationID$/$Number$.m4s?t=1&amp;u=2')).toBe(true);
		expect(upstreamOf(init!)).toBe('https://seg.example.com/init.mp4');
		// The serviceLocation attribute stays on its element.
		expect(out).toContain('<BaseURL serviceLocation="b">');
	});

	it('leaves data URLs alone', () => {
		const mpd = '<SegmentTemplate initialization="data:video/mp4;base64,AAAA"/>';
		expect(rewriteManifest(mpd, manifestUrl, 'cr', 'ep1')).toBe(mpd);
	});
});

describe('isManifest', () => {
	it('goes by content type, else by extension', () => {
		expect(isManifest('application/dash+xml', 'https://a/x')).toBe(true);
		expect(isManifest(null, 'https://a/x/stream.MPD')).toBe(true);
		expect(isManifest('video/mp4', 'https://a/x/seg.m4s')).toBe(false);
	});
});

describe('licenseFrom', () => {
	it('passes a raw license through', () => {
		const raw = Buffer.from([8, 2, 18]);
		expect(licenseFrom(raw, undefined)).toBe(raw);
	});

	it('unwraps a base64 license from a JSON field', () => {
		const body = Buffer.from(JSON.stringify({ status: 'OK', license: 'CAIS' }));
		expect([...licenseFrom(body, 'license')]).toEqual([8, 2, 18]);
	});

	it('refuses JSON without the field and non JSON', () => {
		expect(() => licenseFrom(Buffer.from('{}'), 'license')).toThrow(LicenseError);
		expect(() => licenseFrom(Buffer.from('nope'), 'license')).toThrow(LicenseError);
	});
});
