<script lang="ts">
	// What the scan found that isn't paired yet, pairable in one press.
	import * as m from '#lib/paraglide/messages';
	import Button from '../Button.svelte';
	import type { BluetoothDeviceEntry } from '#api/bluetooth';

	let {
		devices,
		onPair
	}: {
		devices: BluetoothDeviceEntry[];
		onPair: (address: string) => void;
	} = $props();
</script>

{#if devices.length > 0}
	<h3 class="text-sm font-semibold text-white/80">{m.devices_bluetooth_found_title()}</h3>
	<ul class="flex flex-col gap-2">
		{#each devices as device (device.address)}
			<li
				class="flex items-center justify-between gap-3 rounded-2xl bg-white/10 px-4 py-3 ring-1 ring-white/15"
			>
				<span class="min-w-0 truncate text-sm font-medium">{device.alias}</span>
				<Button size="sm" variant="solid" onclick={() => onPair(device.address)}>
					{m.devices_bluetooth_pair()}
				</Button>
			</li>
		{/each}
	</ul>
{/if}
