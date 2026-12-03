<script lang="ts">
	// The one power menu: sleep (or wake), restart and power off. The TV opens it
	// from the home screen and the settings (TvPowerMenu.svelte), the phone from
	// its header (routes/remote/RemoteMenu.svelte), which adds its own entries
	// through `extra`. Restart and power off take a second, explicit press.
	import { onMount, type Snippet } from 'svelte';
	import { fade, scale } from 'svelte/transition';
	import { LoaderCircle, Moon, Power, RotateCcw, Sun } from '@lucide/svelte';
	import * as m from '#lib/paraglide/messages';
	import type { PowerAction } from '#lib/remote/remoteProtocol';
	import Button from './Button.svelte';

	let {
		sleeping = false,
		pending = null,
		error = null,
		onAction,
		onClose,
		extra
	}: {
		sleeping?: boolean;
		/** Shown instead of the menu while the device goes down. */
		pending?: 'restart' | 'poweroff' | null;
		error?: string | null;
		onAction: (action: PowerAction) => void;
		onClose: () => void;
		extra?: Snippet;
	} = $props();

	let confirming = $state<'restart' | 'poweroff' | null>(null);
	let dialog: HTMLDivElement | undefined = $state();

	const TEXT = {
		restart: () => ({
			title: m.restart_title(),
			description: m.restart_description(),
			confirm: m.restart_confirm(),
			inProgress: m.restart_in_progress()
		}),
		poweroff: () => ({
			title: m.power_off_title(),
			description: m.power_off_description(),
			confirm: m.power_off_confirm(),
			inProgress: m.power_off_in_progress()
		})
	};

	// The remote lands on the first entry, and on a TV focus goes back where it
	// was when the menu closes.
	onMount(() => {
		const previous = document.activeElement;
		dialog?.querySelector<HTMLElement>('button')?.focus();
		return () => {
			if (previous instanceof HTMLElement && previous.isConnected) previous.focus();
		};
	});

	function confirm(action: 'restart' | 'poweroff') {
		confirming = null;
		onAction(action);
	}
</script>

<div
	transition:fade={{ duration: 150 }}
	class="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 backdrop-blur-sm"
	role="presentation"
	onclick={(event) => event.target === event.currentTarget && !pending && onClose()}
>
	<div
		bind:this={dialog}
		transition:scale={{ start: 0.95, duration: 150 }}
		data-pivi-modal
		role="dialog"
		aria-modal="true"
		aria-label={m.power_menu()}
		class="flex w-full max-w-sm flex-col gap-3 rounded-3xl bg-slate-900/90 p-6 shadow-2xl ring-1 shadow-black/40 ring-white/20"
	>
		{#if pending}
			<div class="flex flex-col items-center gap-3 py-4 text-center">
				<LoaderCircle class="size-10 animate-spin text-rose-300" />
				<p class="text-lg font-medium text-white">{TEXT[pending]().inProgress}</p>
			</div>
		{:else if confirming}
			{@const text = TEXT[confirming]()}
			<h2 class="text-center text-lg font-semibold text-white">{text.title}</h2>
			<p class="text-center text-sm text-white/70">{text.description}</p>
			<div class="flex gap-3">
				<Button size="md" class="flex-1" onclick={() => (confirming = null)}>
					{m.power_off_cancel()}
				</Button>
				<Button variant="solid" size="md" class="flex-1" onclick={() => confirm(confirming!)}>
					{text.confirm}
				</Button>
			</div>
		{:else}
			{#if sleeping}
				<Button variant="solid" size="md" onclick={() => onAction('wake')}>
					<Sun class="size-5" />
					{m.wake()}
				</Button>
			{:else}
				<Button size="md" onclick={() => onAction('sleep')}>
					<Moon class="size-5" />
					{m.sleep()}
				</Button>
			{/if}
			<Button size="md" onclick={() => (confirming = 'restart')}>
				<RotateCcw class="size-5" />
				{m.restart_open()}
			</Button>
			<Button size="md" onclick={() => (confirming = 'poweroff')}>
				<Power class="size-5" />
				{m.power_off_open()}
			</Button>
			{@render extra?.()}
			{#if error}
				<p class="rounded-2xl bg-red-500/15 px-4 py-3 text-sm text-red-200 ring-1 ring-red-400/30">
					{error}
				</p>
			{/if}
			<Button size="md" onclick={onClose}>{m.close()}</Button>
		{/if}
	</div>
</div>
