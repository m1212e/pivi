import { freshQuery } from '#lib/api/freshQuery';

/**
 * Polled by the setup and home screens to notice server side changes, like the
 * phone finishing a wifi join. Always a real round trip, same reasoning as getPairing.
 */
export function getNetworkStatus() {
	return freshQuery.network({
		available: true,
		mode: true,
		ssid: true,
		online: true,
		ethernet: true,
		wired: true,
		hotspotSsid: true,
		hotspotPassword: true,
		hotspotError: true
	});
}

/** The network page's details and bandwidth, polled while it's open. */
export async function getNetworkStats() {
	const result = await freshQuery.networkStats({
		interfaces: {
			name: true,
			kind: true,
			up: true,
			mac: true,
			addresses: true,
			speedMbps: true,
			rxBytes: true,
			txBytes: true
		},
		gateway: true,
		dns: true,
		wifi: {
			ssid: true,
			signal: true,
			frequencyMhz: true,
			channel: true,
			bitrateMbps: true,
			security: true
		},
		history: { at: true, rxBps: true, txBps: true }
	});
	// Copied out of the client's memoized Proxy, see home/+page.svelte.
	return JSON.parse(JSON.stringify(result)) as typeof result;
}

export type NetworkStatsView = Awaited<ReturnType<typeof getNetworkStats>>;
