<script lang="ts">
	// The overscan border (state/overscan.svelte.ts): some TVs cut off a few
	// percent of the picture around the edges, so the whole interface can be
	// moved inward by an artificial border.
	import * as m from '#lib/paraglide/messages';
	import Select from './Select.svelte';
	import { overscan, setOverscan } from '#lib/state/overscan.svelte';

	const OPTIONS = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10];

	function label(percent: number): string {
		return percent === 0 ? m.overscan_off() : `${percent}%`;
	}
</script>

<section class="flex max-w-xl flex-col gap-4 rounded-3xl bg-white/8 p-6 ring-1 ring-white/15">
	<div>
		<h2 class="text-lg font-semibold">{m.overscan_title()}</h2>
		<p class="text-sm text-white/60">{m.overscan_description()}</p>
	</div>
	<Select
		bind:value={overscan.percent}
		options={OPTIONS}
		label={m.overscan_title()}
		placement="below"
		onChange={setOverscan}
	>
		{#snippet option(percent)}
			{label(percent)}
		{/snippet}
	</Select>
</section>
