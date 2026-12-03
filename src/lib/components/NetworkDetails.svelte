<script lang="ts">
	// The network page's details: live bandwidth and what each interface is
	// connected with. Polled while the page is open.
	import * as m from '#lib/paraglide/messages';
	import { onMount } from 'svelte';
	import { pollEvery } from '#lib/poll';
	import { getNetworkStats, type NetworkStatsView } from '#lib/state/network.svelte';
	import BandwidthChart from './BandwidthChart.svelte';
	import DetailRow from './DetailRow.svelte';
	import NetworkInterfaceDetails from './NetworkInterfaceDetails.svelte';

	const POLL_MS = 2_000;
	// Matches the history the server keeps (api/networkStats.ts).
	const WINDOW_MS = 5 * 60 * 1000;

	let stats = $state<NetworkStatsView | null>(null);

	onMount(() => {
		getNetworkStats()
			.then((next) => (stats = next))
			.catch(() => {});
		return pollEvery(POLL_MS, getNetworkStats, (next) => (stats = next));
	});
</script>

<section class="flex flex-col gap-5 rounded-3xl bg-white/8 p-6 ring-1 ring-white/15">
	<h2 class="text-lg font-semibold">{m.network_details_title()}</h2>

	<BandwidthChart samples={stats?.history ?? []} windowMs={WINDOW_MS} />
	<p class="-mt-3 text-xs text-white/40">{m.network_last_minutes()}</p>

	{#each stats?.interfaces ?? [] as iface (iface.name)}
		<NetworkInterfaceDetails
			{iface}
			wifi={iface.kind === 'wifi' && iface.up ? stats!.wifi : null}
		/>
	{/each}

	{#if stats}
		<dl class="flex flex-col gap-1 border-t border-white/10 pt-4 text-sm">
			<DetailRow label={m.network_gateway()} value={stats.gateway} />
			<DetailRow label={m.network_dns()} value={stats.dns.join(', ')} />
		</dl>
	{/if}
</section>
