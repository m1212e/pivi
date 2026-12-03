<script lang="ts">
	// Sound in the settings (routes/apps): the system volume and where sound
	// plays. "All outputs" plays on every device at once and is the default, so
	// sound reaches the TV whichever output it's on. The volume is PipeWire's,
	// so it applies on top of whatever the TV or a soundbar is set to.
	import { Minus, Plus, Volume2, VolumeX } from '@lucide/svelte';
	import * as m from '#lib/paraglide/messages';
	import { client } from '#lib/api/rumbleClient/client';
	import { freshQuery } from '#lib/api/freshQuery';
	import { graphQLErrorMessage } from '#lib/api/errors';
	import Button from './Button.svelte';
	import Select from './Select.svelte';

	// The combined sink's node name, from nix/module.nix.
	const ALL_OUTPUTS = 'pivi_all_outputs';
	// api/audio.ts' MAX_VOLUME, and how far one press moves.
	const MAX_VOLUME = 1.5;
	const STEP = 0.05;

	type Settings = {
		supported: boolean;
		current: string | null;
		outputs: { name: string; description: string }[];
		volume: number;
		muted: boolean;
	};

	let settings = $state<Settings | null>(null);
	let error = $state<string | null>(null);

	freshQuery
		.audioSettings({
			supported: true,
			current: true,
			outputs: { name: true, description: true },
			volume: true,
			muted: true
		})
		// Copied out of the client's memoized Proxy, see home/+page.svelte.
		.then((result) => (settings = JSON.parse(JSON.stringify(result))))
		.catch(() => {});

	function label(name: string): string {
		if (name === ALL_OUTPUTS) return m.audio_all_outputs();
		return settings?.outputs.find((output) => output.name === name)?.description ?? name;
	}

	function run(request: Promise<unknown>, fallback: () => string) {
		error = null;
		request.catch((err: unknown) => (error = graphQLErrorMessage(err, fallback())));
	}

	function selectOutput(name: string) {
		run(client.mutate.setAudioOutput({ __args: { name } }), m.audio_output_failed);
	}

	// Shown right away, a press shouldn't wait for PipeWire to answer.
	function changeVolume(delta: number) {
		if (!settings) return;
		const next = Math.round(Math.min(MAX_VOLUME, Math.max(0, settings.volume + delta)) * 100) / 100;
		settings.volume = next;
		settings.muted = false;
		run(client.mutate.setAudioVolume({ __args: { volume: next } }), m.audio_volume_failed);
	}

	function toggleMute() {
		if (!settings) return;
		settings.muted = !settings.muted;
		run(client.mutate.setAudioMuted({ __args: { muted: settings.muted } }), m.audio_volume_failed);
	}
</script>

{#if settings?.supported}
	<section class="flex max-w-xl flex-col gap-4 rounded-3xl bg-white/8 p-6 ring-1 ring-white/15">
		<div>
			<h2 class="text-lg font-semibold">{m.audio_volume_title()}</h2>
			<p class="text-sm text-white/60">{m.audio_volume_description()}</p>
		</div>
		<div class="flex items-center gap-3">
			<Button
				onclick={toggleMute}
				aria-pressed={settings.muted}
				aria-label={settings.muted ? m.audio_unmute() : m.audio_mute()}
			>
				{#if settings.muted}<VolumeX class="size-5" />{:else}<Volume2 class="size-5" />{/if}
			</Button>
			<Button onclick={() => changeVolume(-STEP)} aria-label={m.audio_volume_down()}>
				<Minus class="size-5" />
			</Button>
			<!-- 100% is marked, past it PipeWire amplifies. -->
			<div class="relative h-2 flex-1 overflow-hidden rounded-full bg-white/15">
				<div
					class="h-full rounded-full {settings.muted ? 'bg-white/30' : 'bg-indigo-300'}"
					style:width="{(settings.volume / MAX_VOLUME) * 100}%"
				></div>
				<div
					class="absolute inset-y-0 w-0.5 bg-white/50"
					style:left="{(1 / MAX_VOLUME) * 100}%"
				></div>
			</div>
			<Button onclick={() => changeVolume(STEP)} aria-label={m.audio_volume_up()}>
				<Plus class="size-5" />
			</Button>
			<span class="w-14 text-right font-medium tabular-nums">
				{settings.muted ? m.audio_muted() : `${Math.round(settings.volume * 100)} %`}
			</span>
		</div>

		{#if settings.outputs.length > 0}
			<div class="flex flex-col gap-2 border-t border-white/10 pt-4">
				<h3 class="font-medium">{m.audio_output_title()}</h3>
				<p class="text-sm text-white/60">{m.audio_output_description()}</p>
				<Select
					value={settings.current ?? ALL_OUTPUTS}
					options={settings.outputs.map((output) => output.name)}
					label={m.audio_output_title()}
					placement="below"
					onChange={selectOutput}
				>
					{#snippet option(name)}
						{label(name)}
					{/snippet}
				</Select>
			</div>
		{/if}

		{#if error}
			<p class="rounded-2xl bg-red-500/15 px-4 py-3 text-sm text-red-200 ring-1 ring-red-400/30">
				{error}
			</p>
		{/if}
	</section>
{/if}
