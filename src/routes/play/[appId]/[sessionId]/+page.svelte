<script lang="ts">
	import * as m from '#lib/paraglide/messages';
	import { LoaderCircle } from '@lucide/svelte';
	import { browser } from '$app/env';
	import { page } from '$app/state';
	import { goto } from '$app/navigation';
	import type { Path } from '$app/types';
	import { resolve } from '$app/paths';
	import { client } from '#lib/api/rumbleClient/client';
	import { createControlsVisibility } from '#lib/playback/controlsVisibility.svelte';
	import { createDiagnostics } from '#lib/playback/diagnostics.svelte';
	import { createPlayerEngine } from '#lib/playback/engine.svelte';
	import {
		clampVolume,
		loadChatMode,
		loadCodecChoice,
		loadSubtitleLanguage,
		loadVolume,
		saveChatMode,
		saveCodecChoice,
		saveSubtitleLanguage,
		saveVolume
	} from '#lib/playback/preferences';
	import {
		isManifest,
		normalizeQualities,
		screenStartHeight,
		startQuality,
		toQualityMeta,
		type QualityOption
	} from '#lib/playback/quality';
	import { createQualityCatalog } from '#lib/playback/qualityCatalog.svelte';
	import { codecPreference, decoderSupport, type CodecChoice } from '#lib/playback/codecs';
	import {
		announcePlayerStateChange,
		bindRemotePlayerEvents,
		playerBridgeAttributes
	} from '#lib/playback/remoteBridge';
	import { SEEK_STEP_SECONDS } from '#lib/playback/seek';
	import { createSkipController } from '#lib/playback/skipController.svelte';
	import { toSubtitleTracks } from '#lib/playback/subtitles';
	import { createSessionUrls, nextSessionHref } from '#lib/playback/urls';
	import { browserStorage } from '#lib/storage';
	import LaunchBackdrop from '#lib/components/LaunchBackdrop.svelte';
	import { launchBackdrop } from '#lib/state/launchBackdrop.svelte';
	import { onDestroy } from 'svelte';
	import BottomOverlay from './BottomOverlay.svelte';
	import ChatPanel from './ChatPanel.svelte';
	import type { ChatMode } from '#lib/playback/chatMode';
	import DiagnosticsPanel from './DiagnosticsPanel.svelte';
	import ErrorScreen from './ErrorScreen.svelte';
	import SkipSegmentBanner from './SkipSegmentBanner.svelte';
	import TopOverlay from './TopOverlay.svelte';

	const appId = page.params.appId!;
	const sessionId = page.params.sessionId!;
	// Set when the session was started from a sequence such as a playlist.
	const context = page.url.searchParams.get('context');
	const storage = browserStorage(browser);

	const preferredHeight = screenStartHeight();

	// Asked for on every resolve, see #lib/playback/codecs. A switch re-resolves the session.
	const support = await decoderSupport(preferredHeight);
	const initialCodecChoice = loadCodecChoice(storage);
	let codecChoice = $state<CodecChoice>(initialCodecChoice);
	const codecs = $derived(codecPreference(codecChoice, support));
	const urls = createSessionUrls(appId, sessionId, () => codecs);

	// What differs per quality tier. Codecs depend on the tier, so they are
	// asked for again on every switch.
	const TIER_FIELDS = {
		direct: true,
		vcodec: true,
		acodec: true,
		videoContainer: true,
		audioContainer: true
	} as const;

	// Metadata only, raw stream URLs stay on the server.
	// Fetched once, title and duration don't change mid-session.
	const info = await client.liveQuery.appPlaybackInfo({
		__args: {
			appId,
			sessionId,
			maxHeight: preferredHeight,
			codecs: codecPreference(initialCodecChoice, support)
		},
		title: true,
		duration: true,
		startPosition: true,
		live: true,
		chat: true,
		qualities: true,
		controlSeek: true,
		controlSeekButtons: true,
		controlPlayPause: true,
		controlVolume: true,
		controlSubtitles: true,
		controlQuality: true,
		...TIER_FIELDS,
		subtitleTracks: { language: true, label: true, kind: true }
	});
	const duration = info?.duration ?? 0;
	const title = info?.title ?? '';
	const live = info?.live ?? false;
	// Where the app wants to resume from, see @pivi/sdk/protocol's startPosition.
	const startPosition = info?.startPosition ?? 0;
	const chatAvailable = info?.chat ?? false;
	// Empty for an app without a quality choice, then nothing is capped or offered.
	// What the app allows, a control it doesn't mention stays on.
	const allowed = {
		seek: info?.controlSeek ?? true,
		seekButtons: info?.controlSeekButtons ?? true,
		playPause: info?.controlPlayPause ?? true,
		volume: info?.controlVolume ?? true,
		subtitles: info?.controlSubtitles ?? true,
		quality: info?.controlQuality ?? true
	};
	const qualities = allowed.quality ? normalizeQualities(info?.qualities) : [];
	const initialQuality = startQuality(qualities, preferredHeight);
	const subtitleTracks = $derived(allowed.subtitles ? toSubtitleTracks(info?.subtitleTracks) : []);

	let videoEl: HTMLVideoElement | undefined = $state();
	let playPauseButton = $state<HTMLButtonElement>();
	// Focus anchor for when the app hides play/pause, see focusTarget.
	let playerRoot = $state<HTMLElement>();
	let quality = $state<QualityOption | undefined>(initialQuality);
	let volume = $state(loadVolume(storage));
	let chatMode = $state<ChatMode>(loadChatMode(storage));
	// What actually shows: nothing for a stream without chat, whatever was picked.
	const shownChatMode = $derived<ChatMode>(chatAvailable ? chatMode : 'off');
	// From the app, refreshed while a live stream plays.
	let viewers = $state<number | null>(null);
	// null means captions off.
	let subtitleLanguage = $state<string | null>(loadSubtitleLanguage(storage));

	const catalog = createQualityCatalog({
		urls,
		qualities,
		startQuality: initialQuality,
		defaultMeta: info ? toQualityMeta(info) : undefined,
		fetchMeta: (option) =>
			client.query
				.appPlaybackInfo({
					__args: { appId, sessionId, maxHeight: option, codecs },
					...TIER_FIELDS
				})
				.then((result) => (result ? toQualityMeta(result) : undefined))
				.catch(() => undefined)
	});

	const engine = createPlayerEngine({
		urls,
		duration,
		getVideo: () => videoEl,
		getQuality: () => quality
	});

	const diagnostics = createDiagnostics({
		getVideo: () => videoEl,
		getShakaStats: engine.getShakaStats
	});

	const skip = createSkipController({
		storage,
		fetchSegments: async () =>
			(await client.query.appSkipSegments({
				__args: { appId, sessionId },
				startSeconds: true,
				endSeconds: true,
				label: true
			})) ?? [],
		getPosition: () => engine.position,
		getPlaying: () => engine.playing,
		getBuffering: () => engine.buffering,
		seek: engine.seek
	});

	const controls = createControlsVisibility({
		getPlaying: () => engine.playing,
		// Never a button that locking disables, the browser would drop focus to <body>.
		getFocusTarget: () => playPauseButton ?? playerRoot
	});

	// Start on the best tier confirmed for MSE, else the start tier, at the
	// position the app resumes from.
	let readyForInitialAttach = $state(false);
	catalog.resolveAll().then(() => {
		quality = catalog.bestInitial();
		readyForInitialAttach = true;
	});
	let attached = false;
	const canAttach = $derived(!!videoEl && readyForInitialAttach);
	function attachInitialPlayback() {
		attached = true;
		const meta = catalog.metaFor(quality);
		if (meta) engine.setupPlayback(meta, startPosition);
	}
	$effect(() => {
		if (canAttach && !attached) attachInitialPlayback();
	});

	// A quality switch can change the whole mode, so it's a fresh setup.
	async function selectQuality(target: QualityOption) {
		if (target === quality) return;
		const resumeAt = engine.position;
		quality = target;
		const meta = await catalog.ensure(target);
		if (meta && quality === target) engine.setupPlayback(meta, resumeAt);
	}

	// Every tier resolves to a different stream now, so it starts over like a
	// quality switch, from where the video was.
	async function selectCodec(choice: CodecChoice) {
		if (choice === codecChoice) return;
		const resumeAt = engine.position;
		codecChoice = choice;
		saveCodecChoice(storage, choice);
		catalog.reset();
		const meta = await catalog.ensure(quality);
		if (meta && codecChoice === choice) engine.setupPlayback(meta, resumeAt);
		void catalog.resolveAll();
	}

	const failureMessage = $derived(
		engine.drmUnavailable ? m.stream_drm_unavailable() : m.stream_stopped()
	);

	// HLS and DASH players pick among the manifest's own variants, the app has no codec to choose.
	const codecSelectable = $derived.by(() => {
		const meta = catalog.metaFor(quality);
		return allowed.quality && !(meta && isManifest(meta));
	});
	const codecPicker = $derived(
		codecSelectable
			? {
					choice: codecChoice,
					automatic: codecPreference('auto', support)[0] ?? null,
					hardware: support.hardware
				}
			: null
	);

	function selectChatMode(mode: ChatMode) {
		chatMode = mode;
		saveChatMode(storage, mode);
	}

	// Viewer counts move slowly, once a minute is plenty.
	const LIVE_STATUS_INTERVAL_MS = 60_000;
	async function refreshLiveStatus() {
		try {
			const status = await client.query.appLiveStatus({
				__args: { appId, sessionId },
				viewers: true
			});
			viewers = status?.viewers ?? null;
		} catch {
			// Keeps the last count, the badge just shows it a while longer.
		}
	}
	$effect(() => {
		if (!live) return;
		void refreshLiveStatus();
		const timer = setInterval(refreshLiveStatus, LIVE_STATUS_INTERVAL_MS);
		return () => clearInterval(timer);
	});

	function selectSubtitle(language: string | null) {
		subtitleLanguage = language;
		saveSubtitleLanguage(storage, language);
	}

	// The phone drives playback through DOM events so it works while controls are locked.
	$effect(() =>
		bindRemotePlayerEvents({
			onAction: (action) =>
				({
					playPause: () => allowed.playPause && engine.togglePlayPause(),
					seekBack: () => allowed.seekButtons && engine.seekBy(-SEEK_STEP_SECONDS),
					seekForward: () => allowed.seekButtons && engine.seekBy(SEEK_STEP_SECONDS),
					toggleInfo: diagnostics.toggle,
					goToLive: () => live && engine.goToLive()
				})[action](),
			onSeek: (seconds) => allowed.seek && engine.seek(seconds),
			onQuality: selectQuality,
			onCodec: (choice) => codecSelectable && selectCodec(choice),
			onSubtitle: selectSubtitle,
			onVolume: (target) => allowed.volume && (volume = clampVolume(target)),
			onChatMode: (mode) => chatAvailable && selectChatMode(mode),
			getSubtitleTracks: () => subtitleTracks,
			getQualities: () => qualities
		})
	);

	// Quality, subtitle pick and the info panel change without a DOM mutation RemoteBridge would see.
	$effect(() => {
		void quality;
		void codecChoice;
		void subtitleLanguage;
		void diagnostics.open;
		void chatMode;
		void viewers;
		// Position too. RemoteBridge's timeupdate push runs before this page renders
		// the new value, so the phone's progress bar would trail by a tick.
		void engine.position;
		announcePlayerStateChange();
	});

	const bridgeAttributes = $derived(
		playerBridgeAttributes({
			position: engine.position,
			duration,
			qualities,
			quality,
			qualityModes: catalog.modes,
			codec: codecPicker,
			subtitleLanguage,
			subtitleTracks,
			diagnosticsOpen: diagnostics.open,
			volume,
			controls: allowed,
			live: live ? { viewers, latency: engine.liveLatency } : null,
			chat: { available: chatAvailable, mode: chatMode }
		})
	);

	// Pushes slider changes onto the element. Guarded so it doesn't fight onvolumechange.
	$effect(() => {
		if (videoEl && Math.abs(videoEl.volume - volume) > 0.001) videoEl.volume = volume;
	});

	// Remembered for the next session.
	$effect(() => saveVolume(storage, volume));

	// The <track> elements stay put across quality switches and fallbacks.
	// Only the selected one leaves 'disabled', so cues load for just that language.
	$effect(() => {
		if (!videoEl) return;
		const tracks = videoEl.textTracks;
		for (let i = 0; i < tracks.length; i++) {
			tracks[i].mode = tracks[i].language === subtitleLanguage ? 'showing' : 'disabled';
		}
	});

	// Focus something on arrival so a remote has a starting point: play/pause
	// when the app allows it, else the first enabled button, else the player.
	$effect(() =>
		(
			playPauseButton ??
			playerRoot?.querySelector<HTMLElement>('button:not([disabled])') ??
			playerRoot
		)?.focus()
	);

	function goBack() {
		history.back();
	}

	// A failed lookup counts as no next entry.
	async function nextSessionId(sequence: string): Promise<string | undefined> {
		try {
			const result = await client.query.appNextSession({
				__args: { appId, sessionId, context: sequence },
				sessionId: true
			});
			return result?.sessionId ?? undefined;
		} catch {
			return undefined;
		}
	}

	// The app learns where the user is so it can sync watch progress (or keep
	// it itself) and resume there next time. Not for live streams, which have
	// no position worth keeping.
	const PROGRESS_INTERVAL_MS = 15_000;
	let ended = false;
	function reportProgress(state: 'playing' | 'paused' | 'stopped' | 'ended') {
		if (live || duration <= 0 || engine.failed) return;
		client.mutate
			.reportPlaybackProgress({
				__args: {
					appId,
					sessionId,
					context,
					position: Math.max(0, Math.min(engine.position, duration)),
					duration,
					state
				}
			})
			.catch(() => {
				// Progress is best effort, a lost report only costs a few seconds of resume.
			});
	}
	$effect(() => {
		if (!engine.playing) return;
		const timer = setInterval(() => reportProgress('playing'), PROGRESS_INTERVAL_MS);
		return () => clearInterval(timer);
	});
	// A pause is worth reporting at once, the user may turn the TV off next.
	let wasPlaying = false;
	$effect(() => {
		const playing = engine.playing;
		if (wasPlaying && !playing && !ended) reportProgress('paused');
		wasPlaying = playing;
	});
	onDestroy(() => {
		if (!ended && engine.position > 0) reportProgress('stopped');
	});

	// Plays the next entry or leaves. Replacing the entry keeps one back press enough.
	async function onVideoEnded() {
		ended = true;
		reportProgress('ended');
		if (!context) return goBack();
		const nextId = await nextSessionId(context);
		if (nextId) {
			return goto(resolve(nextSessionHref(appId, nextId, context) as Path), { replaceState: true });
		}
		goBack();
	}

	// The softened thumbnail stays up until the video has something to show.
	let firstFrame = $state(false);
	$effect(() => {
		if (!engine.buffering) firstFrame = true;
	});
	onDestroy(() => (launchBackdrop.url = null));
</script>

<svelte:head><title>{title || m.playing()}</title></svelte:head>

<!-- Named so the selected card grows into it, see +layout.svelte. -->
<div
	bind:this={playerRoot}
	tabindex="-1"
	class="fixed inset-0 flex bg-black outline-none"
	style:view-transition-name="player-video"
	{...bridgeAttributes}
>
	<!-- The video and its overlays, narrower only while chat sits outside it. -->
	<div class="relative h-full min-w-0 flex-1">
		{#if engine.failed}
			<ErrorScreen message={failureMessage} onBack={goBack} />
		{:else}
			{#if !firstFrame}
				<LaunchBackdrop />
			{/if}
			<!-- No src here, setupPlayback sets it since the mode isn't known until it tries. -->
			<video
				bind:this={videoEl}
				class="size-full object-contain"
				{...engine.videoEvents}
				onvolumechange={() => (volume = videoEl?.volume ?? 1)}
				onended={onVideoEnded}
			>
				<!-- Independent of mode. Shaka never touches <track> children, and the effect
			     above turns on the selected language. -->
				{#each subtitleTracks as track, i (i)}
					<track
						kind="subtitles"
						srclang={track.language}
						label={track.label ?? track.language}
						src={urls.subtitle(track.language)}
					/>
				{/each}
			</video>

			{#if engine.buffering}
				<div class="pointer-events-none absolute inset-0 flex items-center justify-center">
					<LoaderCircle class="size-12 animate-spin text-white/80" />
				</div>
			{/if}

			<!-- Under the control overlays, so they stay on top when they show. -->
			{#if shownChatMode === 'floating' || shownChatMode === 'embedded'}
				<ChatPanel {appId} {sessionId} mode={shownChatMode} controlsVisible={controls.visible} />
			{/if}

			<TopOverlay
				{title}
				visible={controls.visible}
				locked={controls.locked}
				diagnosticsOpen={diagnostics.open}
				onBack={goBack}
				onToggleDiagnostics={diagnostics.toggle}
			>
				<DiagnosticsPanel
					mode={engine.mode}
					{quality}
					meta={catalog.metaFor(quality)}
					snapshot={diagnostics.snapshot}
					position={engine.position}
					{duration}
					buffering={engine.buffering}
					lastFallbackReason={engine.lastFallbackReason}
				/>
			</TopOverlay>

			<BottomOverlay
				visible={controls.visible}
				locked={controls.locked}
				bind:volume
				bind:playPauseButton
				playing={engine.playing}
				position={engine.position}
				{duration}
				{live}
				{viewers}
				liveLatency={engine.liveLatency}
				onGoLive={engine.goToLive}
				{chatAvailable}
				{chatMode}
				onChatMode={selectChatMode}
				{subtitleTracks}
				{subtitleLanguage}
				{qualities}
				{quality}
				controls={allowed}
				modeFor={catalog.modeFor}
				onTogglePlay={engine.togglePlayPause}
				onSeekBy={engine.seekBy}
				onSeek={engine.seek}
				onSubtitle={selectSubtitle}
				onQuality={selectQuality}
				codec={codecPicker}
				onCodec={selectCodec}
			/>

			<SkipSegmentBanner
				segment={skip.pending}
				skipActive={skip.active}
				onToggle={skip.toggleActive}
			/>
		{/if}
	</div>

	{#if shownChatMode === 'outside'}
		<ChatPanel {appId} {sessionId} mode="outside" controlsVisible={controls.visible} />
	{/if}
</div>

<style>
	/* Some tracks leave cue alignment unset or not centered. Force it for consistent captions. */
	video::cue {
		text-align: center;
	}
</style>
