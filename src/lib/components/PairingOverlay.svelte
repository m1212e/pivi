<script lang="ts">
	// Corner QR from the root layout so a phone remote can be paired from any
	// screen. The layout hides it where a pairing QR is already the main content
	// and in the player. It also hides once a phone connects, as it's just noise then.
	import { fade } from 'svelte/transition';
	import { onMount } from 'svelte';
	import { client } from '#lib/api/rumbleClient/client';
	import { freshQuery } from '#lib/api/freshQuery';
	import { stopSubscription } from '#lib/api/subscription';
	import { createPairingCode } from '#lib/state/pairing.svelte';
	import { pollEvery } from '#lib/poll';
	import PairingCode from './PairingCode.svelte';

	let { hidden }: { hidden: boolean } = $props();

	const pairing = createPairingCode(null);
	let phoneConnected = $state(true);

	// The phone state is polled on top of the subscription because a dead
	// stream never reconnects, and the TV may run for days without a reload.
	onMount(() => {
		const stopPhonePoll = pollEvery(
			60_000,
			() => freshQuery.phoneConnection({ connected: true }),
			(result) => {
				phoneConnected = result.connected;
			}
		);

		const subscription = client.liveQuery
			.phoneConnection({ connected: true })
			.subscribe((value) => {
				if (value) phoneConnected = value.connected;
			});

		return () => {
			stopPhonePoll();
			stopSubscription(subscription);
		};
	});

	const visible = $derived(!hidden && !phoneConnected && !!pairing.remoteUrl);
</script>

<!-- Below the top bars, whose right end holds the home screen's power button
     and the settings' power menu. -->
{#if visible}
	<div
		class="fixed top-24 right-8 z-40 rounded-3xl bg-white/12 p-3 shadow-lg ring-1 shadow-black/20 ring-white/25 backdrop-blur-2xl backdrop-saturate-150 sm:right-12"
		transition:fade={{ duration: 400 }}
	>
		<div style:view-transition-name="pairing-qr">
			<PairingCode code={pairing} size={220} />
		</div>
	</div>
{/if}
