<script lang="ts">
	// The gamepad half of the Controllers settings section: every controller
	// the kiosk's browser sees, USB or Bluetooth alike, with a live view of
	// what is held and a rumble to tell them apart.
	import * as m from '#lib/paraglide/messages';
	import { onMount } from 'svelte';
	import { Gamepad2 } from '@lucide/svelte';
	import { createGamepadMonitor } from '#lib/input/gamepads.svelte';
	import Button from '../Button.svelte';

	const gamepads = createGamepadMonitor();
	// Polling only while the section is open, since the Gamepad API reports
	// button state through polling alone.
	let pressed = $state<Record<number, number>>({});

	onMount(() => {
		const poll = setInterval(() => {
			const counts: Record<number, number> = {};
			for (const pad of gamepads.gamepads) counts[pad.index] = gamepads.pressedCount(pad.index);
			pressed = counts;
		}, 250);
		return () => clearInterval(poll);
	});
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
