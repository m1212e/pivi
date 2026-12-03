// Numbers on the network page. Speeds in bits like every router and ISP
// quotes them, totals in bytes like every file size.

const BIT_UNITS = ['bit/s', 'kbit/s', 'Mbit/s', 'Gbit/s'];
const BYTE_UNITS = ['B', 'KB', 'MB', 'GB', 'TB'];

function scaled(value: number, units: string[], step: number): string {
	let index = 0;
	while (value >= step && index < units.length - 1) {
		value /= step;
		index++;
	}
	const digits = value >= 100 || index === 0 ? 0 : 1;
	return `${value.toFixed(digits)} ${units[index]}`;
}

/** A byte rate as a bit rate, "12.4 Mbit/s". */
export function formatBitRate(bytesPerSecond: number): string {
	return scaled(Math.max(0, bytesPerSecond) * 8, BIT_UNITS, 1000);
}

/** A byte count, "1.2 GB". */
export function formatBytes(bytes: number): string {
	return scaled(Math.max(0, bytes), BYTE_UNITS, 1000);
}

/** "5 GHz" for a channel's frequency, the band people know their router by. */
export function wifiBand(frequencyMhz: number): string {
	if (frequencyMhz >= 5925) return '6 GHz';
	if (frequencyMhz >= 4900) return '5 GHz';
	return '2.4 GHz';
}

/**
 * The chart's top: a round number just above `max` bytes per second, so the
 * axis reads 0, half and full in round values. Never under 1 kbit/s, an idle
 * line would otherwise fill the chart with noise.
 */
export function chartCeiling(maxBytesPerSecond: number): number {
	const bits = Math.max(maxBytesPerSecond * 8, 1000);
	const magnitude = 10 ** Math.floor(Math.log10(bits));
	const step = [1, 2, 5, 10].find((factor) => factor * magnitude >= bits)!;
	return (step * magnitude) / 8;
}
