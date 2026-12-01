<!-- The header's power button opens this: the power menu, and from it the
     problem report. -->
<script lang="ts">
	import type { RemoteController } from '#lib/remote/remoteController.svelte';
	import PowerMenu from './PowerMenu.svelte';
	import ReportSheet from './ReportSheet.svelte';

	let { remote, open = $bindable() }: { remote: RemoteController; open: boolean } = $props();

	let reportOpen = $state(false);

	function closeReport() {
		reportOpen = false;
		remote.closeReport();
	}
</script>

{#if open}
	<PowerMenu
		sleeping={remote.tv.sleeping}
		onSleep={() => remote.power('sleep')}
		onWake={() => remote.power('wake')}
		onRestart={() => remote.power('restart')}
		onReport={() => (reportOpen = true)}
		onClose={() => (open = false)}
	/>
{/if}

{#if reportOpen}
	<ReportSheet report={remote.report} onCollect={remote.requestReport} onClose={closeReport} />
{/if}
