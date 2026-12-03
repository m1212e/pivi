<script lang="ts">
	// One interface on the network page: how it's connected and how much went
	// through it. The wifi link is only passed for the interface it belongs to.
	import * as m from '#lib/paraglide/messages';
	import { formatBytes, wifiBand } from '#lib/network/format';
	import type { NetworkStatsView } from '#lib/state/network.svelte';
	import DetailRow from './DetailRow.svelte';

	let {
		iface,
		wifi
	}: {
		iface: NetworkStatsView['interfaces'][number];
		wifi: NetworkStatsView['wifi'];
	} = $props();

	const band = $derived.by(() => {
		if (!wifi?.frequencyMhz) return null;
		const name = wifiBand(wifi.frequencyMhz);
		return wifi.channel ? `${name} · ${m.network_channel()} ${wifi.channel}` : name;
	});
</script>

<div class="flex flex-col gap-2 border-t border-white/10 pt-4">
	<p class="flex items-center gap-2 text-sm font-medium">
		<span class="size-2 rounded-full {iface.up ? 'bg-emerald-400' : 'bg-white/30'}"></span>
		{iface.kind === 'wifi' ? m.network_kind_wifi() : m.network_kind_ethernet()}
		<span class="font-mono text-xs text-white/40">{iface.name}</span>
		{#if !iface.up}<span class="text-white/50">· {m.network_down()}</span>{/if}
	</p>
	<dl class="flex flex-col gap-1 text-sm">
		<DetailRow label={m.network_addresses()} value={iface.addresses.join('\n')} />
		<DetailRow label={m.network_signal()} value={wifi && `${wifi.signal} %`} />
		<DetailRow label={m.network_band()} value={band} />
		<DetailRow
			label={m.network_bitrate()}
			value={wifi?.bitrateMbps && `${wifi.bitrateMbps} Mbit/s`}
		/>
		<DetailRow
			label={m.network_link_speed()}
			value={iface.speedMbps && `${iface.speedMbps} Mbit/s`}
		/>
		<DetailRow label={m.network_mac()} value={iface.mac} />
		<DetailRow
			label={m.network_traffic()}
			value={m.network_traffic_value({
				received: formatBytes(iface.rxBytes),
				sent: formatBytes(iface.txBytes)
			})}
		/>
	</dl>
</div>
