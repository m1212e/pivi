<script lang="ts">
	// Download and upload over the last few minutes, on one axis since both are
	// the same unit. The legend carries the current values, the TV has no
	// pointer to hover a point with.
	import * as m from '#lib/paraglide/messages';
	import { chartCeiling, formatBitRate } from '#lib/network/format';

	type Sample = { at: number; rxBps: number; txBps: number };

	let { samples, windowMs }: { samples: Sample[]; windowMs: number } = $props();

	// Drawn in this space and stretched to the element. The strokes don't
	// stretch with it (vector-effect below).
	const WIDTH = 600;
	const HEIGHT = 160;

	const ceiling = $derived(
		chartCeiling(Math.max(0, ...samples.flatMap((s) => [s.rxBps, s.txBps])))
	);
	const end = $derived(samples.at(-1)?.at ?? 0);
	const latest = $derived(samples.at(-1));

	function points(value: (sample: Sample) => number): string {
		return samples
			.map((sample) => {
				const x = ((sample.at - (end - windowMs)) / windowMs) * WIDTH;
				// Kept a pixel off the edges, so a line at zero or at the top isn't cut in half.
				const y = HEIGHT - 1 - (value(sample) / ceiling) * (HEIGHT - 2);
				return `${x.toFixed(1)},${y.toFixed(1)}`;
			})
			.join(' ');
	}
</script>

{#snippet legendEntry(name: string, series: 'download' | 'upload', bytesPerSecond?: number)}
	<span class="flex items-center gap-2">
		<span class="swatch {series} size-2.5 rounded-full"></span>
		<span class="text-white/60">{name}</span>
		<span class="font-medium text-white tabular-nums">
			{bytesPerSecond === undefined ? '–' : formatBitRate(bytesPerSecond)}
		</span>
	</span>
{/snippet}

<div class="-mt-2 flex gap-5 text-sm">
	{@render legendEntry(m.network_download(), 'download', latest?.rxBps)}
	{@render legendEntry(m.network_upload(), 'upload', latest?.txBps)}
</div>

<div class="flex gap-3">
	<div class="flex h-40 flex-col justify-between text-right text-xs text-white/40 tabular-nums">
		<span>{formatBitRate(ceiling)}</span>
		<span>{formatBitRate(ceiling / 2)}</span>
		<span>0</span>
	</div>
	<div class="flex min-w-0 flex-1 flex-col gap-1">
		<div class="relative h-40">
			<svg
				viewBox="0 0 {WIDTH} {HEIGHT}"
				preserveAspectRatio="none"
				class="absolute inset-0 size-full overflow-visible"
				role="img"
				aria-label={m.network_last_minutes()}
			>
				{#each [0, 0.5, 1] as fraction (fraction)}
					<line
						x1="0"
						x2={WIDTH}
						y1={HEIGHT - 1 - fraction * (HEIGHT - 2)}
						y2={HEIGHT - 1 - fraction * (HEIGHT - 2)}
						class="stroke-white/10"
						stroke-width="1"
						vector-effect="non-scaling-stroke"
					/>
				{/each}
				{#if samples.length > 1}
					<polyline points={points((s) => s.txBps)} class="line upload" />
					<polyline points={points((s) => s.rxBps)} class="line download" />
				{/if}
			</svg>
			{#if samples.length < 2}
				<p class="absolute inset-0 flex items-center justify-center text-sm text-white/50">
					{m.network_collecting()}
				</p>
			{/if}
		</div>
		<div class="flex justify-between text-xs text-white/40">
			<span>{m.network_chart_start()}</span>
			<span>{m.network_chart_now()}</span>
		</div>
	</div>
</div>

<style>
	.line {
		fill: none;
		stroke-width: 2;
		stroke-linejoin: round;
		stroke-linecap: round;
		vector-effect: non-scaling-stroke;
	}
	/* Slots 1 and 2 of the chart palette, validated against this dark surface. */
	.download {
		--series: #3987e5;
	}
	.upload {
		--series: #d95926;
	}
	.line {
		stroke: var(--series);
	}
	.swatch {
		background: var(--series);
	}
</style>
