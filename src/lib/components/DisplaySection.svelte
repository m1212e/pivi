<script lang="ts">
	// The display mode in the app settings (routes/apps). Applying one restarts
	// the kiosk, so the screen goes dark for a few seconds and comes back on
	// this page.
	import * as m from '#lib/paraglide/messages';
	import { client } from '#lib/api/rumbleClient/client';
	import { freshQuery } from '#lib/api/freshQuery';
	import { graphQLErrorMessage } from '#lib/api/errors';
	import Select from './Select.svelte';

	let settings = $state<{ supported: boolean; mode: string; modes: string[] } | null>(null);
	let error = $state<string | null>(null);
	let applying = $state(false);

	freshQuery
		.displaySettings({ supported: true, mode: true, modes: true })
		.then((result) => (settings = { ...result, modes: [...result.modes] }))
		.catch(() => {});

	// A setting saved for an earlier TV stays pickable, even if this one doesn't offer it.
	const options = $derived(
		settings ? [...new Set(['auto', 'native', ...settings.modes, settings.mode])] : []
	);

	function label(mode: string): string {
		if (mode === 'auto') return m.display_mode_auto();
		if (mode === 'native') return m.display_mode_native();
		return mode.replace('x', ' × ');
	}

	function apply(mode: string) {
		error = null;
		applying = true;
		client.mutate.setDisplayMode({ __args: { mode } }).catch((err: unknown) => {
			applying = false;
			error = graphQLErrorMessage(err, m.display_mode_failed());
		});
	}
</script>

{#if settings?.supported}
	<section class="flex max-w-xl flex-col gap-4 rounded-3xl bg-white/8 p-6 ring-1 ring-white/15">
		<div>
			<h2 class="text-lg font-semibold">{m.display_mode_title()}</h2>
			<p class="text-sm text-white/60">{m.display_mode_description()}</p>
		</div>
		<Select
			bind:value={settings.mode}
			{options}
			label={m.display_mode_title()}
			placement="below"
			disabled={applying}
			onChange={apply}
		>
			{#snippet option(mode)}
				{label(mode)}
			{/snippet}
		</Select>
		{#if applying}
			<p class="text-sm text-white/80">{m.display_mode_applying()}</p>
		{/if}
		{#if error}
			<p class="rounded-2xl bg-red-500/15 px-4 py-3 text-sm text-red-200 ring-1 ring-red-400/30">
				{error}
			</p>
		{/if}
	</section>
{/if}
