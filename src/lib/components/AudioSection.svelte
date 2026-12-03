<script lang="ts">
	// The audio output in the app settings (routes/apps). "All outputs" plays on
	// every device at once and is the default, so sound reaches the TV whichever
	// output it's on.
	import * as m from '#lib/paraglide/messages';
	import { client } from '#lib/api/rumbleClient/client';
	import { freshQuery } from '#lib/api/freshQuery';
	import { graphQLErrorMessage } from '#lib/api/errors';
	import Select from './Select.svelte';

	// The combined sink's node name, from nix/module.nix.
	const ALL_OUTPUTS = 'pivi_all_outputs';

	type Settings = {
		supported: boolean;
		current: string | null;
		outputs: { name: string; description: string }[];
	};

	let settings = $state<Settings | null>(null);
	let error = $state<string | null>(null);

	freshQuery
		.audioSettings({ supported: true, current: true, outputs: { name: true, description: true } })
		// Copied out of the client's memoized Proxy, see home/+page.svelte.
		.then((result) => (settings = JSON.parse(JSON.stringify(result))))
		.catch(() => {});

	function label(name: string): string {
		if (name === ALL_OUTPUTS) return m.audio_all_outputs();
		return settings?.outputs.find((output) => output.name === name)?.description ?? name;
	}

	function select(name: string) {
		error = null;
		client.mutate
			.setAudioOutput({ __args: { name } })
			.catch((err: unknown) => (error = graphQLErrorMessage(err, m.audio_output_failed())));
	}
</script>

{#if settings?.supported && settings.outputs.length > 0}
	<section class="flex max-w-xl flex-col gap-4 rounded-3xl bg-white/8 p-6 ring-1 ring-white/15">
		<div>
			<h2 class="text-lg font-semibold">{m.audio_output_title()}</h2>
			<p class="text-sm text-white/60">{m.audio_output_description()}</p>
		</div>
		<Select
			value={settings.current ?? ALL_OUTPUTS}
			options={settings.outputs.map((output) => output.name)}
			label={m.audio_output_title()}
			placement="below"
			onChange={select}
		>
			{#snippet option(name)}
				{label(name)}
			{/snippet}
		</Select>
		{#if error}
			<p class="rounded-2xl bg-red-500/15 px-4 py-3 text-sm text-red-200 ring-1 ring-red-400/30">
				{error}
			</p>
		{/if}
	</section>
{/if}
