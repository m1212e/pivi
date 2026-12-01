<script lang="ts">
	// What's left on screen in sleep mode. Static on purpose, so a TV someone
	// switched back on by hand shows something cheap to draw. One button over
	// everything, so the phone's trackpad press or any key wakes it.
	import { onMount } from 'svelte';
	import { toast } from 'svelte-sonner';
	import { Moon } from '@lucide/svelte';
	import * as m from '#lib/paraglide/messages';
	import { graphQLErrorMessage } from '#lib/api/errors';
	import { wake } from '#lib/state/sleep.svelte';

	let button: HTMLButtonElement | undefined = $state();

	onMount(() => button?.focus());

	// Enter on the focused button is both a keydown and a click.
	let waking = false;

	function wakeUp() {
		if (waking) return;
		waking = true;
		wake().catch((err: unknown) => toast.error(graphQLErrorMessage(err, m.tv_on_failed())));
	}
</script>

<svelte:window onkeydown={wakeUp} />

<button
	type="button"
	bind:this={button}
	onclick={wakeUp}
	class="fixed inset-0 z-30 flex cursor-none flex-col items-center justify-center gap-4 bg-black text-white/40 focus:outline-none"
>
	<Moon class="size-10" />
	<span class="text-xl">{m.sleep_screen_hint()}</span>
</button>
