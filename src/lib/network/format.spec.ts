import { describe, expect, it } from 'vitest';
import { chartCeiling, formatBitRate, formatBytes, wifiBand } from './format';

describe('formatBitRate', () => {
	it('quotes byte rates in bits', () => {
		expect(formatBitRate(0)).toBe('0 bit/s');
		expect(formatBitRate(1_550_000)).toBe('12.4 Mbit/s');
		expect(formatBitRate(125_000_000)).toBe('1.0 Gbit/s');
	});
});

describe('formatBytes', () => {
	it('picks the unit that keeps the number short', () => {
		expect(formatBytes(512)).toBe('512 B');
		expect(formatBytes(2_386_443_860)).toBe('2.4 GB');
		expect(formatBytes(150_000_000)).toBe('150 MB');
	});
});

describe('wifiBand', () => {
	it('names the band of a channel frequency', () => {
		expect(wifiBand(2437)).toBe('2.4 GHz');
		expect(wifiBand(5180)).toBe('5 GHz');
		expect(wifiBand(5955)).toBe('6 GHz');
	});
});

describe('chartCeiling', () => {
	it('rounds up to 1, 2 or 5 of a power of ten in bits', () => {
		expect(chartCeiling(1_550_000) * 8).toBe(20_000_000);
		expect(chartCeiling(100_000) * 8).toBe(1_000_000);
		expect(chartCeiling(70_000) * 8).toBe(1_000_000);
	});

	it('never goes under 1 kbit/s', () => {
		expect(chartCeiling(0) * 8).toBe(1000);
	});
});
