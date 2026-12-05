<script lang="ts">
	// The game stream player's own page: /play sends sessions that resolved
	// with `gameStream` here, so the video player stays entirely out of it.
	// The frames arrive over routes/api/gamestream and are rendered by
	// GameStreamPlayer the moment they decode.
	import { page } from '$app/state';
	import { goto } from '$app/navigation';
	import { resolve } from '$app/paths';
	import type { Path } from '$app/types';
	import { onDestroy } from 'svelte';
	import { client } from '#lib/api/rumbleClient/client';
	import { createGamepadStream } from '#lib/input/gamepads.svelte';
	import { createInputForwarder } from '#lib/input/inputForwarder';
	import GameStreamPlayer from '../GameStreamPlayer.svelte';

	const appId = page.params.appId!;
	const sessionId = page.params.sessionId!;

	const info = await client.query.appPlaybackInfo({
		__args: { appId, sessionId },
		title: true,
		gameStreamCodec: true,
		gameStreamWidth: true,
		gameStreamHeight: true
	});

	// Anything that is not a game stream (an old link, a stale route) belongs
	// to the regular player, not this page.
	const gameStream =
		info?.gameStreamCodec && info?.gameStreamWidth && info?.gameStreamHeight
			? {
					codec: info.gameStreamCodec,
					width: info.gameStreamWidth,
					height: info.gameStreamHeight
				}
			: null;
	if (!gameStream) {
		void goto(
			resolve(`/play/${encodeURIComponent(appId)}/${encodeURIComponent(sessionId)}` as Path)
		);
	}

	function goBack(): void {
		void goto(resolve(`/apps/${encodeURIComponent(appId)}` as Path));
	}

	// A game wants its controllers: gamepad snapshots go to the app at the
	// display's frame rate while this page is open, exactly like the video
	// player does for a `gameInput` session.
	const forwarder = createInputForwarder(appId, sessionId);
	onDestroy(createGamepadStream({ send: (events) => forwarder.send(events) }));
</script>

{#if gameStream}
	<GameStreamPlayer
		{appId}
		{sessionId}
		title={info?.title ?? ''}
		stream={gameStream}
		onBack={goBack}
	/>
{/if}
