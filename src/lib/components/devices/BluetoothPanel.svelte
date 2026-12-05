<script lang="ts">
	// The Bluetooth half of the Controllers settings section: pairing and
	// forgetting controllers through BlueZ (src/api/bluetooth.ts), driven by
	// the bluetoothState subscription. The lists render in their own
	// components, so this stays the state owner and nothing else.
	import * as m from '#lib/paraglide/messages';
	import { onMount } from 'svelte';
	import { Bluetooth } from '@lucide/svelte';
	import { client } from '#lib/api/rumbleClient/client';
	import { stopSubscription } from '#lib/api/subscription';
	import BluetoothPowerButton from './BluetoothPowerButton.svelte';
	import PairedDeviceList from './PairedDeviceList.svelte';
	import FoundDeviceList from './FoundDeviceList.svelte';
	import ScanButton from './ScanButton.svelte';
	import type { BluetoothAdapterState } from '#api/bluetooth';

	const FIELDS = {
		available: true,
		powered: true,
		discovering: true,
		devices: {
			address: true,
			alias: true,
			paired: true,
			connected: true,
			trusted: true,
			icon: true
		}
	} as const;

	const EMPTY: BluetoothAdapterState = {
		available: false,
		powered: false,
		discovering: false,
		devices: []
	};

	// What liveQuery hands back is a memoized Proxy (see routes/wifi), so it
	// is copied into plain data before it becomes $state.
	function toState(value: unknown): BluetoothAdapterState | null {
		const copy = JSON.parse(JSON.stringify(value)) as BluetoothAdapterState;
		return Array.isArray(copy.devices) ? copy : null;
	}

	const initial = await client.liveQuery.bluetoothState(FIELDS);
	let bluetooth = $state<BluetoothAdapterState>(toState(initial) ?? EMPTY);

	// Bluetooth operations report back through the subscription, the same way
	// the /wifi screen's do; nothing here needs the answer itself.
	function mutate(name: string, args: Record<string, unknown> = {}) {
		const request = (
			client.mutate[name as keyof typeof client.mutate] as (input: {
				__args: unknown;
			}) => Promise<unknown>
		)({ __args: args });
		request.catch(() => {});
	}

	onMount(() => {
		const subscription = client.liveQuery.bluetoothState(FIELDS).subscribe((value) => {
			const next = value && toState(value);
			if (next) bluetooth = next;
		});
		return () => stopSubscription(subscription);
	});

	const paired = $derived(bluetooth.devices.filter((device) => device.paired));
	const found = $derived(bluetooth.devices.filter((device) => !device.paired));
</script>

<section class="flex max-w-xl flex-col gap-4 rounded-3xl bg-white/8 p-6 ring-1 ring-white/15">
	<div class="flex items-start justify-between gap-4">
		<div>
			<h2 class="flex items-center gap-2 text-lg font-semibold">
				<Bluetooth class="size-5" />
				{m.devices_bluetooth_title()}
			</h2>
			<p class="text-sm text-white/60">{m.devices_bluetooth_description()}</p>
		</div>
		{#if bluetooth.available}
			<BluetoothPowerButton
				powered={bluetooth.powered}
				onToggle={() => mutate('setBluetoothPower', { power: !bluetooth.powered })}
			/>
		{/if}
	</div>

	{#if !bluetooth.available}
		<p class="text-sm text-white/60">{m.devices_bluetooth_unavailable()}</p>
	{:else if !bluetooth.powered}
		<p class="text-sm text-white/60">{m.devices_bluetooth_turn_on()}</p>
	{:else}
		<ScanButton
			scanning={bluetooth.discovering}
			onToggle={() => mutate(bluetooth.discovering ? 'stopBluetoothScan' : 'scanBluetoothDevices')}
		/>
		<PairedDeviceList devices={paired} onAction={mutate} />
		<FoundDeviceList
			devices={found}
			onPair={(address) => mutate('pairBluetoothDevice', { address })}
		/>
	{/if}
</section>
