<script lang="ts">
	// The devices this box is paired with, connectable and forgettable from
	// here. BlueZ keeps a paired controller working across reboots.
	import * as m from '#lib/paraglide/messages';
	import { Trash2 } from '@lucide/svelte';
	import Button from '../Button.svelte';
	import type { BluetoothDeviceEntry } from '#api/bluetooth';

	let {
		devices,
		onAction
	}: {
		devices: BluetoothDeviceEntry[];
		onAction: (action: string, args?: Record<string, unknown>) => void;
	} = $props();

	function status(device: BluetoothDeviceEntry): string {
		return device.connected ? m.devices_bluetooth_connected() : m.devices_bluetooth_not_connected();
	}
</script>

<h3 class="text-sm font-semibold text-white/80">{m.devices_bluetooth_paired_title()}</h3>
{#if devices.length === 0}
	<p class="text-sm text-white/60">{m.devices_bluetooth_none()}</p>
{:else}
	<ul class="flex flex-col gap-2">
		{#each devices as device (device.address)}
			<li
				class="flex flex-wrap items-center justify-between gap-3 rounded-2xl bg-white/10 px-4 py-3 ring-1 ring-white/15"
			>
				<span class="min-w-0">
					<span class="block truncate text-sm font-medium">{device.alias}</span>
					<span class="block text-xs text-white/50">{status(device)}</span>
				</span>
				<span class="flex gap-2">
					<Button
						size="sm"
						onclick={() =>
							onAction(device.connected ? 'disconnectBluetoothDevice' : 'connectBluetoothDevice', {
								address: device.address
							})}
					>
						{device.connected ? m.devices_bluetooth_disconnect() : m.devices_bluetooth_connect()}
					</Button>
					<Button
						size="sm"
						onclick={() => onAction('removeBluetoothDevice', { address: device.address })}
					>
						<Trash2 class="size-4" />
						{m.devices_bluetooth_forget()}
					</Button>
				</span>
			</li>
		{/each}
	</ul>
{/if}
