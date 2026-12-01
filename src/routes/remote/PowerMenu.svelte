<!-- The phone's menu for things the TV has no button for while it's dark:
     sleep and wake, restarting the device and reporting a problem. -->
<script lang="ts">
	import { fade, scale } from 'svelte/transition';
	import { Bug, Moon, RotateCcw, Sun } from '@lucide/svelte';
	import * as m from '#lib/paraglide/messages';
	import Button from '#lib/components/Button.svelte';

	let {
		sleeping,
		onSleep,
		onWake,
		onRestart,
		onReport,
		onClose
	}: {
		sleeping: boolean;
		onSleep: () => void;
		onWake: () => void;
		onRestart: () => void;
		onReport: () => void;
		onClose: () => void;
	} = $props();

	// A restart interrupts whatever is on the TV, so it takes a second tap.
	let confirmRestart = $state(false);

	function then(action: () => void) {
		return () => {
			action();
			onClose();
		};
	}
</script>

<div
	transition:fade={{ duration: 150 }}
	class="fixed inset-0 z-30 flex items-end justify-center bg-black/60 p-4 backdrop-blur-sm sm:items-center"
	role="presentation"
	onclick={(event) => event.target === event.currentTarget && onClose()}
>
	<div
		transition:scale={{ start: 0.95, duration: 150 }}
		role="dialog"
		aria-modal="true"
		aria-label={m.remote_menu()}
		class="flex w-full max-w-sm flex-col gap-3 rounded-3xl bg-slate-900/90 p-6 shadow-2xl ring-1 shadow-black/40 ring-white/20"
	>
		{#if sleeping}
			<Button variant="solid" size="md" onclick={then(onWake)}>
				<Sun class="size-5" />
				{m.wake()}
			</Button>
		{:else}
			<Button size="md" onclick={then(onSleep)}>
				<Moon class="size-5" />
				{m.sleep()}
			</Button>
			<!-- For a TV switched off with its own remote while pivi stayed awake. -->
			<Button size="md" onclick={then(onWake)}>
				<Sun class="size-5" />
				{m.tv_on()}
			</Button>
		{/if}
		{#if confirmRestart}
			<p class="pt-1 text-center text-sm text-white/70">{m.restart_description()}</p>
			<div class="flex gap-3">
				<Button size="md" class="flex-1" onclick={() => (confirmRestart = false)}>
					{m.power_off_cancel()}
				</Button>
				<Button variant="solid" size="md" class="flex-1" onclick={then(onRestart)}>
					{m.restart_confirm()}
				</Button>
			</div>
		{:else}
			<Button size="md" onclick={() => (confirmRestart = true)}>
				<RotateCcw class="size-5" />
				{m.restart_open()}
			</Button>
		{/if}
		<Button size="md" onclick={then(onReport)}>
			<Bug class="size-5" />
			{m.report_open()}
		</Button>
	</div>
</div>
