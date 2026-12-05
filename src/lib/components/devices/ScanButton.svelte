<script lang="ts">
	// The scan toggle: scanning shows it as in progress, a second press stops.
	import * as m from '#lib/paraglide/messages';
	import { LoaderCircle, RefreshCw } from '@lucide/svelte';
	import Button from '../Button.svelte';

	let {
		scanning,
		onToggle
	}: {
		scanning: boolean;
		onToggle: () => void;
	} = $props();
</script>

<Button size="sm" variant={scanning ? 'soft' : 'solid'} onclick={onToggle}>
	{#if scanning}
		<LoaderCircle class="size-4 animate-spin" />
		{m.devices_bluetooth_scanning()}
	{:else}
		<RefreshCw class="size-4" />
		{m.devices_bluetooth_scan()}
	{/if}
</Button>
