import { describe, expect, it } from 'vitest';
import { resolvedStreamSchema } from './protocol';

const dash = {
	videoUrl: 'https://cdn.example.com/manifest.mpd',
	vcodec: 'avc1',
	videoContainer: 'dash',
	title: 'Episode 1',
	duration: 1420
};

describe('resolvedStreamSchema drm', () => {
	it('accepts a DASH stream with and without drm', () => {
		expect(resolvedStreamSchema.safeParse(dash).success).toBe(true);
		const encrypted = {
			...dash,
			drm: {
				keySystem: 'com.widevine.alpha',
				licenseUrl: 'https://license.example.com/widevine',
				licenseHeaders: { 'x-content-id': 'G1', authorization: 'Bearer abc' },
				licenseJsonField: 'license'
			}
		};
		expect(resolvedStreamSchema.safeParse(encrypted).success).toBe(true);
	});

	it('refuses other key systems and header injection', () => {
		const drm = { keySystem: 'com.widevine.alpha', licenseUrl: 'https://l.example.com' };
		const bad = [
			{ ...drm, keySystem: 'com.microsoft.playready' },
			{ ...drm, licenseHeaders: { 'x-a': 'one\r\nhost: evil' } },
			{ ...drm, licenseHeaders: { 'bad header': 'x' } },
			{
				...drm,
				licenseHeaders: Object.fromEntries(Array.from({ length: 17 }, (_, i) => [`h${i}`, 'x']))
			}
		];
		for (const value of bad) {
			expect(resolvedStreamSchema.safeParse({ ...dash, drm: value }).success).toBe(false);
		}
	});
});
