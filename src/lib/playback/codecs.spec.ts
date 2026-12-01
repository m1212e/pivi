import { describe, expect, it } from 'vitest';
import { codecPreference, isCodecChoice } from './codecs';

const SOFTWARE_ONLY = { supported: ['h264', 'vp9', 'av1'] as const, hardware: [] as const };

describe('codecPreference', () => {
	it('puts the cheapest software codec first without a hardware decoder', () => {
		expect(
			codecPreference('auto', { supported: [...SOFTWARE_ONLY.supported], hardware: [] })
		).toEqual(['h264', 'vp9', 'av1']);
	});

	it('puts hardware decoded codecs first', () => {
		expect(
			codecPreference('auto', { supported: ['h264', 'vp9', 'hevc'], hardware: ['hevc'] })
		).toEqual(['hevc', 'h264', 'vp9']);
	});

	it('leads with a picked codec even when it plays badly', () => {
		expect(
			codecPreference('av1', { supported: ['h264', 'vp9', 'av1'], hardware: ['h264'] })
		).toEqual(['av1', 'h264', 'vp9']);
	});

	it('leads with a picked codec the browser does not report at all', () => {
		expect(codecPreference('hevc', { supported: ['h264'], hardware: [] })[0]).toBe('hevc');
	});

	it('falls back to the software order when detection found nothing', () => {
		expect(codecPreference('auto', { supported: [], hardware: [] })).toEqual([
			'h264',
			'vp9',
			'hevc',
			'av1'
		]);
	});
});

describe('isCodecChoice', () => {
	it('accepts only known choices', () => {
		expect(isCodecChoice('auto')).toBe(true);
		expect(isCodecChoice('vp9')).toBe(true);
		expect(isCodecChoice('mpeg2')).toBe(false);
		expect(isCodecChoice(null)).toBe(false);
	});
});
