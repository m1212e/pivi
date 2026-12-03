<script lang="ts">
	// The power menu as the TV opens it, from the home screen and the settings,
	// carrying the actions out on the device itself.
	import { toast } from 'svelte-sonner';
	import * as m from '#lib/paraglide/messages';
	import { client } from '#lib/api/rumbleClient/client';
	import { graphQLErrorMessage } from '#lib/api/errors';
	import { enterSleep } from '#lib/state/sleep.svelte';
	import type { PowerAction } from '#lib/remote/remoteProtocol';
	import PowerMenu from './PowerMenu.svelte';

	let { onClose }: { onClose: () => void } = $props();

	let pending = $state<'restart' | 'poweroff' | null>(null);
	let error = $state<string | null>(null);

	function onAction(action: PowerAction) {
		error = null;
		if (action === 'sleep') {
			onClose();
			enterSleep().catch((err: unknown) =>
				toast.error(graphQLErrorMessage(err, m.tv_off_failed()))
			);
			return;
		}
		// Waking only exists on the phone, a sleeping TV shows no menu.
		if (action === 'wake') return;
		pending = action;
		const request =
			action === 'restart' ? client.mutate.rebootDevice() : client.mutate.powerOffDevice();
		request.catch((err: unknown) => {
			pending = null;
			error = graphQLErrorMessage(
				err,
				action === 'restart' ? m.restart_failed() : m.power_off_failed()
			);
		});
	}
</script>

<PowerMenu {pending} {error} {onAction} {onClose} />
