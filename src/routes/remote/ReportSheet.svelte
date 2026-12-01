<!-- "Report a problem": the user describes it, the TV collects its logs and
     measurements, and the phone saves them as a file to attach to a GitHub
     issue. Nothing is sent anywhere without the user doing it. -->
<script lang="ts">
	import { fade, scale } from 'svelte/transition';
	import { Download, ExternalLink, LoaderCircle } from '@lucide/svelte';
	import * as m from '#lib/paraglide/messages';
	import Button from '#lib/components/Button.svelte';
	import { issueUrl, reportFileName } from '#lib/diagnostics/issue';
	import type { ReportRequest } from '#lib/remote/remoteController.svelte';

	let {
		report,
		onCollect,
		onClose
	}: {
		report: ReportRequest | null;
		onCollect: (description: string) => void;
		onClose: () => void;
	} = $props();

	let description = $state('');
	const fileName = reportFileName(new Date());
	const ready = $derived(report?.status === 'ready' ? report.text : null);

	function download(text: string) {
		const url = URL.createObjectURL(new Blob([text], { type: 'text/plain' }));
		const link = Object.assign(document.createElement('a'), { href: url, download: fileName });
		link.click();
		setTimeout(() => URL.revokeObjectURL(url), 1000);
	}
</script>

<div
	transition:fade={{ duration: 150 }}
	class="fixed inset-0 z-30 flex items-center justify-center bg-black/60 p-4 backdrop-blur-sm"
>
	<div
		transition:scale={{ start: 0.95, duration: 150 }}
		role="dialog"
		aria-modal="true"
		aria-labelledby="report-title"
		class="flex max-h-full w-full max-w-sm flex-col gap-4 rounded-3xl bg-slate-900/90 p-6 shadow-2xl ring-1 shadow-black/40 ring-white/20"
	>
		<h2 id="report-title" class="text-lg font-semibold text-white">{m.report_open()}</h2>

		{#if ready !== null}
			<p class="text-sm text-white/70">{m.report_ready()}</p>
			<pre
				class="max-h-48 overflow-auto rounded-2xl bg-black/40 p-3 text-[0.65rem] leading-snug whitespace-pre-wrap text-white/70">{ready.slice(
					0,
					4000
				)}</pre>
			<Button variant="solid" size="md" onclick={() => download(ready)}>
				<Download class="size-5" />
				{m.report_download()}
			</Button>
			<Button size="md" href={issueUrl(description, ready, fileName)} external>
				<ExternalLink class="size-5" />
				{m.report_open_issue()}
			</Button>
		{:else if report?.status === 'collecting'}
			<div class="flex flex-col items-center gap-3 py-6 text-sm text-white/70">
				<LoaderCircle class="size-8 animate-spin" />
				{m.report_collecting()}
			</div>
		{:else}
			<p class="text-sm text-white/70">{m.report_description()}</p>
			<textarea
				bind:value={description}
				rows="4"
				maxlength="10000"
				placeholder={m.report_placeholder()}
				class="w-full rounded-2xl bg-white/10 p-3 text-sm text-white ring-1 ring-white/20 placeholder:text-white/40 focus:ring-white/40 focus:outline-none"
			></textarea>
			<Button variant="solid" size="md" onclick={() => onCollect(description)}>
				{m.report_collect()}
			</Button>
		{/if}

		<Button size="md" onclick={onClose}>{m.report_close()}</Button>
	</div>
</div>
