<!-- The header's power button opens this: the power menu the TV has too, plus
     the problem report, which only the phone can save and send. -->
<script lang="ts">
	import { Bug } from '@lucide/svelte';
	import * as m from '#lib/paraglide/messages';
	import Button from '#lib/components/Button.svelte';
	import PowerMenu from '#lib/components/PowerMenu.svelte';
	import type { RemoteController } from '#lib/remote/remoteController.svelte';
	import type { PowerAction } from '#lib/remote/remoteProtocol';
	import ReportSheet from './ReportSheet.svelte';

	let { remote, open = $bindable() }: { remote: RemoteController; open: boolean } = $props();

	let reportOpen = $state(false);

	// The TV carries it out, the phone has nothing left to show.
	function onAction(action: PowerAction) {
		remote.power(action);
		open = false;
	}

	function closeReport() {
		reportOpen = false;
		remote.closeReport();
	}
</script>

{#if open}
	<PowerMenu sleeping={remote.tv.sleeping} {onAction} onClose={() => (open = false)}>
		{#snippet extra()}
			<Button
				size="md"
				onclick={() => {
					open = false;
					reportOpen = true;
				}}
			>
				<Bug class="size-5" />
				{m.report_open()}
			</Button>
		{/snippet}
	</PowerMenu>
{/if}

{#if reportOpen}
	<ReportSheet report={remote.report} onCollect={remote.requestReport} onClose={closeReport} />
{/if}
