<script lang="ts">
	// The pairing QR code with a bar under it that runs down until the next
	// code, so after a failed attempt it's clear how long to wait.
	import type { PairingCode } from '#lib/state/pairing.svelte';
	import PairingQr from './PairingQr.svelte';

	let { code, size }: { code: PairingCode; size: number } = $props();
</script>

{#if code.remoteUrl}
	<div class="flex flex-col gap-2" style="width: {size / 16}rem">
		<PairingQr url={code.remoteUrl} {size} />
		<!-- Restarted for every code. The bar starts where the code is in its
	     lifetime, a screen opened mid-way doesn't show a full bar. -->
		{#key code.refreshAt}
			{@const remaining = Math.max(0, code.refreshAt - Date.now())}
			<div class="h-1 overflow-hidden rounded-full bg-white/15" aria-hidden="true">
				<div
					class="countdown h-full origin-left rounded-full bg-indigo-300/80"
					style:--from={code.refreshEveryMs ? remaining / code.refreshEveryMs : 0}
					style:animation-duration="{remaining}ms"
				></div>
			</div>
		{/key}
	</div>
{/if}

<style>
	/* A transform, so the GPU moves it without repainting the page. */
	.countdown {
		animation-name: drain;
		animation-timing-function: linear;
		animation-fill-mode: forwards;
	}

	@keyframes drain {
		from {
			transform: scaleX(var(--from));
		}
		to {
			transform: scaleX(0);
		}
	}
</style>
