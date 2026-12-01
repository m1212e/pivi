<script lang="ts">
	// The codec picker, in the TV player and on the phone's player tab.
	// Hardware decoded codecs get a chip icon, automatic says what it means here.
	import { Cpu } from '@lucide/svelte';
	import * as m from '#lib/paraglide/messages';
	import {
		CODEC_CHOICES,
		codecLabel,
		type CodecChoice,
		type CodecPicker
	} from '#lib/playback/codecs';
	import Select from './Select.svelte';

	let {
		picker,
		disabled = false,
		onChange
	}: {
		picker: CodecPicker;
		disabled?: boolean;
		onChange: (choice: CodecChoice) => void;
	} = $props();
</script>

{#snippet option(choice: CodecChoice, onLight: boolean)}
	<span>{codecLabel(choice, picker, m.codec_auto())}</span>
	{#if choice !== 'auto' && picker.hardware.includes(choice)}
		<span title={m.codec_hardware()}>
			<Cpu class="size-4 {onLight ? 'text-emerald-600' : 'text-emerald-400'}" />
		</span>
	{/if}
{/snippet}

<Select
	value={picker.choice}
	{onChange}
	options={CODEC_CHOICES}
	label={m.codec()}
	{disabled}
	{option}
/>
