<script lang="ts">
	// The Bluetooth on/off switch, its label following the adapter's state.
	import * as m from '#lib/paraglide/messages';
	import { BluetoothConnected, BluetoothOff } from '@lucide/svelte';
	import Button from '../Button.svelte';

	let {
		powered,
		onToggle
	}: {
		powered: boolean;
		onToggle: () => void;
	} = $props();
</script>

<Button size="sm" onclick={onToggle}>
	{#if powered}
		<BluetoothConnected class="size-4" />
		{m.devices_bluetooth_on()}
	{:else}
		<BluetoothOff class="size-4" />
		{m.devices_bluetooth_off()}
	{/if}
</Button>
