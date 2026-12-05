<script lang="ts">
	// The Controllers settings section: the gamepads the kiosk's browser sees
	// (over USB or paired through Bluetooth, which is managed right below), and
	// the Bluetooth devices themselves. Everything works with the remote alone:
	// focus with the trackpad, press to act.
	import * as m from '#lib/paraglide/messages';
	import { onMount } from 'svelte';
	import {
		Bluetooth,
		BluetoothConnected,
		BluetoothOff,
		Gamepad2,
		LoaderCircle,
		RefreshCw,
		Trash2
	} from '@lucide/svelte';
	import { client } from '#lib/api/rumbleClient/client';
	import { stopSubscription } from '#lib/api/subscription';
	import { createGamepadMonitor } from '#lib/input/gamepads.svelte';
	import Button from './Button.svelte';

	type BluetoothDeviceState = {
		address: string;
		alias: string;
		paired: boolean;
		connected: boolean;
		trusted: boolean;
		icon: string | null;
	};

	type BluetoothState = {
		available: boolean;
		powered: boolean;
		discovering: boolean;
		devices: BluetoothDeviceState[];
	};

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

	const EMPTY: BluetoothState = {
		available: false,
		powered: false,
		discovering: false,
		devices: []
	};

	// What liveQuery hands back is a memoized Proxy (see routes/wifi), so it
	// is copied into plain data before it becomes $state.
	function toState(value: unknown): BluetoothState | null {
		const copy = JSON.parse(JSON.stringify(value)) as BluetoothState;
		return Array.isArray(copy.devices) ? copy : null;
	}

	const initial = await client.liveQuery.bluetoothState(FIELDS);
	let bluetooth = $state<BluetoothState>(toState(initial) ?? EMPTY);

	const gamepads = createGamepadMonitor();
	// The settings page's live view of what's held right now, polled cheaply
	// while the section is open and there is anything to show.
	let pressed = $state<Record<number, number>>({});

	function run(request: Promise<unknown>) {
		// Bluetooth operations report back through the subscription, the
		// same way the /wifi screen's do; a refusal here is not worth a
		// message since nothing sensitive is asked for.
		request.catch(() => {});
	}

	function mutate(name: keyof typeof client.mutate, args: Record<string, unknown> = {}) {
		run(
			(client.mutate[name] as (input: { __args: unknown }) => Promise<unknown>)({ __args: args })
		);
	}

	onMount(() => {
		const subscription = client.liveQuery.bluetoothState(FIELDS).subscribe((value) => {
			const next = value && toState(value);
			if (next) bluetooth = next;
		});
		const poll = setInterval(() => {
			const counts: Record<number, number> = {};
			for (const pad of gamepads.gamepads) counts[pad.index] = gamepads.pressedCount(pad.index);
			pressed = counts;
		}, 250);
		return () => {
			stopSubscription(subscription);
			clearInterval(poll);
		};
	});

	const paired = $derived(bluetooth.devices.filter((device) => device.paired));
	const found = $derived(bluetooth.devices.filter((device) => !device.paired));
</script>

<section class="flex max-w-xl flex-col gap-4 rounded-3xl bg-white/8 p-6 ring-1 ring-white/15">
	<div>
		<h2 class="flex items-center gap-2 text-lg font-semibold">
			<Gamepad2 class="size-5" />
			{m.devices_gamepads_title()}
		</h2>
		<p class="text-sm text-white/60">{m.devices_gamepads_description()}</p>
	</div>

	{#if gamepads.gamepads.length === 0}
		<p class="text-sm text-white/60">{m.devices_gamepads_none()}</p>
	{:else}
		<ul class="flex flex-col gap-2">
			{#each gamepads.gamepads as pad (pad.index)}
				<li
					class="flex items-center justify-between gap-4 rounded-2xl bg-white/10 px-4 py-3 ring-1 ring-white/15"
				>
					<span class="min-w-0">
						<span class="block truncate text-sm font-medium">{pad.id}</span>
						<span class="block text-xs text-white/50">
							{m.devices_gamepad_pressed({ count: pressed[pad.index] ?? 0 })}
						</span>
					</span>
					<Button size="sm" onclick={() => gamepads.vibrate(pad.index)}>
						{m.devices_gamepad_test()}
					</Button>
				</li>
			{/each}
		</ul>
	{/if}
</section>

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
			<Button size="sm" onclick={() => mutate('setBluetoothPower', { power: !bluetooth.powered })}>
				{#if bluetooth.powered}
					<BluetoothConnected class="size-4" />
					{m.devices_bluetooth_on()}
				{:else}
					<BluetoothOff class="size-4" />
					{m.devices_bluetooth_off()}
				{/if}
			</Button>
		{/if}
	</div>

	{#if !bluetooth.available}
		<p class="text-sm text-white/60">{m.devices_bluetooth_unavailable()}</p>
	{:else if !bluetooth.powered}
		<p class="text-sm text-white/60">{m.devices_bluetooth_turn_on()}</p>
	{:else}
		<div class="flex items-center gap-3">
			<Button
				size="sm"
				variant={bluetooth.discovering ? 'soft' : 'solid'}
				onclick={() => mutate(bluetooth.discovering ? 'stopBluetoothScan' : 'scanBluetoothDevices')}
			>
				{#if bluetooth.discovering}
					<LoaderCircle class="size-4 animate-spin" />
					{m.devices_bluetooth_scanning()}
				{:else}
					<RefreshCw class="size-4" />
					{m.devices_bluetooth_scan()}
				{/if}
			</Button>
		</div>

		{#if paired.length > 0}
			<h3 class="text-sm font-semibold text-white/80">{m.devices_bluetooth_paired_title()}</h3>
			<ul class="flex flex-col gap-2">
				{#each paired as device (device.address)}
					<li
						class="flex flex-wrap items-center justify-between gap-3 rounded-2xl bg-white/10 px-4 py-3 ring-1 ring-white/15"
					>
						<span class="min-w-0">
							<span class="block truncate text-sm font-medium">{device.alias}</span>
							<span class="block text-xs text-white/50">
								{device.connected
									? m.devices_bluetooth_connected()
									: m.devices_bluetooth_not_connected()}
							</span>
						</span>
						<span class="flex gap-2">
							<Button
								size="sm"
								onclick={() =>
									mutate(
										device.connected ? 'disconnectBluetoothDevice' : 'connectBluetoothDevice',
										{ address: device.address }
									)}
							>
								{device.connected
									? m.devices_bluetooth_disconnect()
									: m.devices_bluetooth_connect()}
							</Button>
							<Button
								size="sm"
								onclick={() => mutate('removeBluetoothDevice', { address: device.address })}
							>
								<Trash2 class="size-4" />
								{m.devices_bluetooth_forget()}
							</Button>
						</span>
					</li>
				{/each}
			</ul>
		{:else}
			<p class="text-sm text-white/60">{m.devices_bluetooth_none()}</p>
		{/if}

		{#if found.length > 0}
			<h3 class="text-sm font-semibold text-white/80">{m.devices_bluetooth_found_title()}</h3>
			<ul class="flex flex-col gap-2">
				{#each found as device (device.address)}
					<li
						class="flex items-center justify-between gap-3 rounded-2xl bg-white/10 px-4 py-3 ring-1 ring-white/15"
					>
						<span class="min-w-0 truncate text-sm font-medium">{device.alias}</span>
						<Button
							size="sm"
							variant="solid"
							onclick={() => mutate('pairBluetoothDevice', { address: device.address })}
						>
							{m.devices_bluetooth_pair()}
						</Button>
					</li>
				{/each}
			</ul>
		{/if}
	{/if}
</section>
