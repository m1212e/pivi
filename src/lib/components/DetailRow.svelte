<script lang="ts">
	// A label and its value in a detail list, nothing at all when there's no
	// value, so lists can name every row and show only what applies.
	let { label, value }: { label: string; value: string | number | null | undefined | false } =
		$props();
</script>

{#if value || value === 0}
	<div class="flex gap-6">
		<dt class="w-28 shrink-0 text-white/50">{label}</dt>
		<dd class="min-w-0 break-words whitespace-pre-line text-white/85 tabular-nums">{value}</dd>
	</div>
{/if}
