<script lang="ts">
	// Renders a game stream: frames arrive over SSE (routes/api/gamestream),
	// each one decoded the moment it lands and drawn at the next animation
	// frame. Nothing buffers, which is the whole point: a game stream is late
	// exactly when it is not shown.
	import * as m from '#lib/paraglide/messages';
	import { onDestroy } from 'svelte';
	import { ArrowLeft } from '@lucide/svelte';
	import Button from '#lib/components/Button.svelte';

	let {
		appId,
		sessionId,
		title,
		stream,
		onBack
	}: {
		appId: string;
		sessionId: string;
		title: string;
		stream: { codec: string; width: number; height: number };
		onBack: () => void;
	} = $props();

	let canvas = $state<HTMLCanvasElement>();
	let failed = $state<string | null>(null);
	let waitingForKeyframe = $state(true);
	let decodedCount = $state(0);
	let framesPerSecond = $state(0);

	// Frames decoded this second, for the small counter; dropped when the
	// decoder is gone, so no frame ever leaks.
	let decodedInWindow = 0;
	setInterval(() => {
		framesPerSecond = decodedInWindow;
		decodedInWindow = 0;
	}, 1_000);

	type Frame = { seq: number; timestampMs: number; key: boolean; data: string };
	type FrameEvent = { type: 'init' } | ({ type: 'frame' } & Frame);

	let decoder: VideoDecoder | undefined;
	let pending: VideoFrame | undefined;
	let rafId = 0;

	function draw(): void {
		rafId = requestAnimationFrame(draw);
		if (!pending || !canvas) return;
		const context = canvas.getContext('2d');
		if (context) context.drawImage(pending, 0, 0, canvas.width, canvas.height);
		pending.close();
		pending = undefined;
	}

	function base64ToBytes(value: string): Uint8Array {
		const binary = atob(value);
		const bytes = new Uint8Array(binary.length);
		for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
		return bytes;
	}

	function ensureDecoder(): VideoDecoder | undefined {
		if (decoder) return decoder;
		if (typeof VideoDecoder === 'undefined') {
			failed = m.game_no_webcodecs();
			return undefined;
		}
		decoder = new VideoDecoder({
			output: (frame) => {
				// Only the newest decoded frame is ever drawn; a game stream
				// catches up by skipping, never by queuing.
				pending?.close();
				pending = frame;
				decodedCount++;
				decodedInWindow++;
				waitingForKeyframe = false;
			},
			error: (error) => {
				failed = error.message || m.game_stopped();
			}
		});
		decoder.configure({ codec: stream.codec });
		return decoder;
	}

	// A game stream starts mid-GOP; the first frame the player can show is
	// the next keyframe the host sends. Past that it skips rather than queues
	// whenever the decoder is behind.
	function skip(target: VideoDecoder, frame: Frame): boolean {
		if (frame.key) waitingForKeyframe = false;
		return waitingForKeyframe || target.decodeQueueSize > 8;
	}

	function chunkFor(frame: Frame): EncodedVideoChunk {
		return new EncodedVideoChunk({
			type: frame.key ? 'key' : 'delta',
			timestamp: frame.timestampMs * 1000,
			data: base64ToBytes(frame.data)
		});
	}

	function decode(target: VideoDecoder, frame: Frame): void {
		if (skip(target, frame)) return;
		try {
			target.decode(chunkFor(frame));
		} catch (error) {
			failed = error instanceof Error ? error.message : m.game_stopped();
		}
	}

	function onFrame(event: FrameEvent): void {
		if (event.type !== 'frame') return;
		const target = ensureDecoder();
		if (!target || failed) return;
		decode(target, event);
	}

	rafId = requestAnimationFrame(draw);
	$effect(() => {
		// The route params are fixed for the page's life, so the URL is built once.
		const events = new EventSource(
			`/api/gamestream/${encodeURIComponent(appId)}/${encodeURIComponent(sessionId)}`
		);
		events.addEventListener('message', (event) =>
			onFrame(JSON.parse((event as MessageEvent).data))
		);
		events.onerror = () => {
			if (events.readyState === EventSource.CLOSED && !failed) failed = m.game_stopped();
		};
		return () => events.close();
	});
	onDestroy(() => {
		cancelAnimationFrame(rafId);
		pending?.close();
		decoder?.close();
	});

	function back(event: KeyboardEvent): void {
		if (event.key === 'Escape' || event.key === 'Backspace') onBack();
	}
</script>

<svelte:window onkeydown={back} />

<div class="fixed inset-0 bg-black">
	<canvas
		bind:this={canvas}
		width={stream.width}
		height={stream.height}
		class="size-full object-contain"
	></canvas>

	<div class="absolute top-4 left-4 z-10 flex items-center gap-3">
		<Button size="md" onclick={onBack}>
			<ArrowLeft class="size-5" />
			{m.back()}
		</Button>
		<span class="text-sm text-white/60">{title}</span>
	</div>

	{#if waitingForKeyframe && !failed}
		<div class="absolute inset-0 flex items-center justify-center">
			<p class="text-lg text-white/70">{m.game_waiting()}</p>
		</div>
	{/if}

	<div class="absolute top-4 right-4 z-10 text-right text-xs text-white/50">
		<p>{framesPerSecond} fps</p>
		<p>{decodedCount} {m.game_frames()}</p>
	</div>

	{#if failed}
		<div class="absolute inset-0 z-20 flex flex-col items-center justify-center gap-4">
			<p class="rounded-2xl bg-red-500/15 px-4 py-3 text-sm text-red-200 ring-1 ring-red-400/30">
				{failed}
			</p>
			<Button size="md" onclick={onBack}>{m.back()}</Button>
		</div>
	{/if}
</div>
