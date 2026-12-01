<script lang="ts">
	import { browser } from '$app/env';
	import PinPad from '#lib/components/PinPad.svelte';
	import * as m from '#lib/paraglide/messages';
	import { Sun } from '@lucide/svelte';
	import { createKeyboardInset } from '#lib/remote/keyboardInset.svelte';
	import { createRemoteController } from '#lib/remote/remoteController.svelte';
	import { createRemoteTabState } from '#lib/remote/remoteTabState.svelte';
	import { browserStorage } from '#lib/storage';
	import AppShortcuts from './AppShortcuts.svelte';
	import KeyboardTab from './KeyboardTab.svelte';
	import LinkPrompt from './LinkPrompt.svelte';
	import PlayerTab from './PlayerTab.svelte';
	import PowerMenu from './PowerMenu.svelte';
	import ReportSheet from './ReportSheet.svelte';
	import ProfilesTab from './ProfilesTab.svelte';
	import RemoteHeader from './RemoteHeader.svelte';
	import StatusScreen from './StatusScreen.svelte';
	import TrackpadTab from './TrackpadTab.svelte';
	import TrackpadToggle from './TrackpadToggle.svelte';

	const remote = createRemoteController();
	const tabs = createRemoteTabState({
		storage: browserStorage(browser),
		getTv: () => remote.tv
	});
	const keyboardInset = createKeyboardInset();

	$effect(() => remote.setPhoneKeyboard(tabs.phoneKeyboard));

	let pin = $state('');
	let menuOpen = $state(false);
	let reportOpen = $state(false);
</script>

<svelte:head>
	<title>{m.remote_title()}</title>
	<link rel="manifest" href="/remote/manifest.webmanifest" />
	<meta name="theme-color" content="#020617" />
	<link rel="apple-touch-icon" href="/remote/apple-touch-icon.png" />
	<meta name="apple-mobile-web-app-capable" content="yes" />
	<meta name="apple-mobile-web-app-status-bar-style" content="black-translucent" />
	<meta name="apple-mobile-web-app-title" content={m.remote_title()} />
</svelte:head>

<div
	class="flex h-dvh flex-col bg-linear-to-br from-slate-950 via-indigo-950 to-slate-950 text-white"
>
	{#if remote.phase === 'ready'}
		<RemoteHeader
			canGoBack={remote.tv.canGoBack}
			canGoHome={remote.tv.canGoHome}
			connected={remote.connected}
			onBack={remote.back}
			onHome={remote.home}
			onMenu={() => (menuOpen = true)}
		/>

		<main
			class="flex flex-1 flex-col items-center justify-center px-6 transition-transform duration-300 ease-out"
			style="transform: translateY(-{tabs.displayed === 'keyboard'
				? keyboardInset.value / 2
				: 0}px)"
		>
			{#if remote.tv.sleeping}
				<button
					type="button"
					onclick={() => remote.power('wake')}
					class="flex size-48 flex-col items-center justify-center gap-3 rounded-full bg-white/12 text-lg font-medium text-white shadow-lg ring-1 shadow-black/20 ring-white/25 backdrop-blur-2xl transition hover:bg-white/20 focus:outline-none"
				>
					<Sun class="size-12" />
					{m.wake()}
				</button>
			{:else if tabs.displayed === 'trackpad'}
				<AppShortcuts apps={remote.tv.apps} onSelect={remote.selectApp} />
				<TrackpadTab actions={remote.trackpad} />
			{:else if tabs.displayed === 'pin'}
				<PinPad bind:value={pin} onkey={remote.pinKey} oncomplete={() => (pin = '')} />
			{:else if tabs.displayed === 'profiles'}
				<ProfilesTab profiles={remote.tv.profiles} onSelect={remote.selectProfile} />
			{:else if tabs.displayed === 'player'}
				<PlayerTab {remote} />
			{:else}
				<KeyboardTab
					bind:text={remote.text}
					masked={remote.tv.textMasked}
					suggestions={remote.tv.suggestions}
					onInput={remote.sendText}
					onSubmit={remote.submitText}
					onExit={remote.exitText}
					onPickSuggestion={remote.pickSuggestion}
				/>
			{/if}
		</main>

		{#if tabs.required !== 'trackpad' && !remote.tv.sleeping}
			<TrackpadToggle
				target={tabs.toggleTarget}
				keyboardInset={keyboardInset.value}
				onToggle={tabs.toggleTrackpad}
			/>
		{/if}

		{#if menuOpen}
			<PowerMenu
				sleeping={remote.tv.sleeping}
				onSleep={() => remote.power('sleep')}
				onWake={() => remote.power('wake')}
				onRestart={() => remote.power('restart')}
				onReport={() => (reportOpen = true)}
				onClose={() => (menuOpen = false)}
			/>
		{/if}

		{#if reportOpen}
			<ReportSheet
				report={remote.report}
				onCollect={remote.requestReport}
				onClose={() => {
					reportOpen = false;
					remote.closeReport();
				}}
			/>
		{/if}

		{#if remote.pendingLink}
			<LinkPrompt url={remote.pendingLink} onDismiss={remote.dismissLink} />
		{/if}
	{:else}
		<StatusScreen phase={remote.phase} errorMessage={remote.errorMessage} />
	{/if}
</div>
