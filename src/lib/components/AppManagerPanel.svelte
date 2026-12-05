<script lang="ts">
	// Install, permissions and updates for the TV's /apps page. Driven only by
	// remote focus and press, so switches are buttons, text goes into TextFields
	// the phone types into, and nothing opens a native dialog. The page owns the API calls.
	import {
		ChevronDown,
		Eraser,
		LoaderCircle,
		RefreshCw,
		Recycle,
		SquarePlay,
		Trash2
	} from '@lucide/svelte';
	import { untrack } from 'svelte';
	import { fade, fly, scale, slide } from 'svelte/transition';
	import { quintOut } from 'svelte/easing';
	import type { AppsState } from '#lib/apps/management';
	import type { PermissionKey } from '@pivi/sdk/manifest';
	import { appIconDataUrl } from '#lib/apps/icon';
	import { installFraction, installLabel } from '#lib/apps/installProgress';
	import { appAccentGradient } from '#lib/appAccent';
	import HoldToConfirmButton from './HoldToConfirmButton.svelte';
	import TextField from './TextField.svelte';
	import * as m from '#lib/paraglide/messages';

	type InstalledApp = AppsState['apps'][number];
	type PendingInstall = AppsState['installs'][number];

	export type AppActions = {
		// `publicKey` is left out to install without signature verification.
		preview: (image: string, publicKey?: string) => void;
		install: (granted: PermissionKey[]) => void;
		dismissPreview: () => void;
		uninstall: (appId: string) => void;
		setEnabled: (appId: string, enabled: boolean) => void;
		setAutoUpdate: (appId: string, autoUpdate: boolean) => void;
		setPermission: (appId: string, permission: PermissionKey, granted: boolean) => void;
		approveUpdate: (appId: string) => void;
		rejectUpdate: (appId: string) => void;
		clearCache: (appId: string) => void;
		clearStorage: (appId: string) => void;
		checkUpdates: () => void;
	};

	type SuggestedApp = {
		id: string;
		name: string;
		description: string | null;
		icon: string | null;
		image: string;
	};

	let {
		apps,
		actions,
		suggested = [],
		expand = null
	}: {
		apps: AppsState;
		actions: AppActions;
		suggested?: SuggestedApp[];
		// The app whose settings start open.
		expand?: string | null;
	} = $props();

	let image = $state('');
	let publicKey = $state('');
	// Off by default since most installs here are test builds, not signed
	// releases. Leaving it off sends no `publicKey` at all, not an empty one.
	let verifySignature = $state(false);
	// Starts with everything the app asks for, the user turns off what they won't give.
	// Only resets when the previewed app itself changes, not on every state
	// push, which would silently switch back on what the user turned off.
	const previewKey = $derived(
		apps.preview
			? `${apps.preview.image}|${apps.preview.version}|${apps.preview.permissions.join(',')}`
			: ''
	);
	let chosen = $state<PermissionKey[]>([]);
	$effect.pre(() => {
		void previewKey;
		untrack(() => {
			chosen = apps.preview ? [...apps.preview.permissions] : [];
		});
	});
	// Only one app's settings show at a time, so several apps don't become a
	// wall of switches.
	// svelte-ignore state_referenced_locally
	let expandedAppId = $state<string | null>(expand);

	// Picking an installed one would just preview-install over it.
	const visibleSuggested = $derived(
		suggested.filter((entry) => !apps.apps.some((app) => app.id === entry.id))
	);

	const permissionLabel = (key: PermissionKey) =>
		({
			network: m.apps_perm_network(),
			storage: m.apps_perm_storage(),
			cache: m.apps_perm_cache(),
			lan: m.apps_perm_lan()
		})[key];

	const permissionHint = (key: PermissionKey) =>
		({
			network: m.apps_perm_network_hint(),
			storage: m.apps_perm_storage_hint(),
			cache: m.apps_perm_cache_hint(),
			lan: m.apps_perm_lan_hint()
		})[key];

	const busyLabel = $derived(
		apps.busy &&
			{
				previewing: m.apps_reviewing(),
				checking: m.apps_checking(),
				working: m.apps_working()
			}[apps.busy]
	);

	// Without this a check that finds nothing, or silently applies an update
	// with an unchanged version, looks like the button did nothing.
	const checkSummaryText = $derived.by(() => {
		const summary = apps.lastCheckSummary;
		if (!summary || apps.busy) return null;
		const nameOf = (id: string) => apps.apps.find((a) => a.id === id)?.name ?? id;
		const parts: [string[], (inputs: { apps: string }) => string][] = [
			[summary.applied, m.apps_check_summary_applied],
			[summary.pending, m.apps_check_summary_pending],
			[summary.failed, m.apps_check_summary_failed]
		];
		const text = parts
			.filter(([ids]) => ids.length > 0)
			.map(([ids, message]) => message({ apps: ids.map(nameOf).join(', ') }))
			.join(' ');
		return text || m.apps_check_summary_none();
	});

	function toggleChosen(key: PermissionKey, on: boolean) {
		chosen = on ? [...chosen.filter((k) => k !== key), key] : chosen.filter((k) => k !== key);
	}

	let keyField = $state<TextField>();

	const canReview = $derived(
		image.trim() !== '' && (!verifySignature || publicKey.trim() !== '') && apps.busy === null
	);

	function review(event: SubmitEvent) {
		event.preventDefault();
		// A submit doesn't respect the button being disabled (the remote's Enter
		// submits the form directly), so an incomplete form is ignored here.
		if (!canReview) return;
		actions.preview(image.trim(), verifySignature ? publicKey.trim() : undefined);
	}

	// With verification on, Enter after the image moves to the key field
	// instead of submitting an incomplete form.
	function nextAfterImage(event: KeyboardEvent) {
		if (!verifySignature) return;
		event.preventDefault();
		keyField?.focus();
	}

	// The short form of a key fingerprint is enough to recognise, not to compare.
	const shortFingerprint = (fingerprint: string) => `${fingerprint.slice(0, 16)}…`;

	const buttonBase =
		'rounded-2xl px-5 py-3 font-medium transition focus:outline-none disabled:opacity-50';

	// Clearing only makes sense for data the app was allowed to keep.
	const appHasClearCache = (app: InstalledApp) =>
		app.permissions.some((p) => p.key === 'cache' && p.granted);
	const appHasClearStorage = (app: InstalledApp) =>
		app.permissions.some((p) => p.key === 'storage' && p.granted);
</script>

{#snippet toggle(label: string, on: boolean, onchange: (next: boolean) => void, hint?: string)}
	<button
		type="button"
		role="switch"
		aria-checked={on}
		onclick={() => onchange(!on)}
		class="flex w-full items-start gap-3 rounded-2xl px-1 py-2 text-left focus:outline-none"
	>
		<span
			data-focus-ring-target
			class="mt-0.5 flex h-6 w-11 shrink-0 items-center rounded-full p-0.5 shadow-inner ring-1 backdrop-blur-xl backdrop-saturate-150 transition-colors duration-300 {on
				? 'bg-indigo-500/40 shadow-indigo-900/30 ring-indigo-300/40'
				: 'bg-white/10 shadow-black/20 ring-white/20'}"
		>
			<span
				class="size-5 rounded-full bg-gradient-to-b from-white to-white/80 shadow-[0_1px_3px_rgba(0,0,0,0.35),inset_0_1px_1px_rgba(255,255,255,0.9)] ring-1 ring-black/5 transition-transform duration-300 ease-out {on
					? 'translate-x-5'
					: ''}"
			></span>
		</span>
		<span class="min-w-0 flex-1">
			<span class="block text-white/90">{label}</span>
			{#if hint}<span class="block text-sm text-white/50">{hint}</span>{/if}
		</span>
	</button>
{/snippet}

{#snippet appBadge(
	id: string,
	name: string,
	icon: string | null,
	primaryColor: string | null,
	secondaryColor: string | null
)}
	<span
		class="flex size-10 shrink-0 items-center justify-center rounded-xl text-sm font-semibold text-white/90 uppercase"
		style="background: {appAccentGradient(id, primaryColor, secondaryColor)}"
	>
		{#if icon}
			<img src={appIconDataUrl(icon)} alt="" class="size-6 object-contain" />
		{:else}
			{name.slice(0, 1)}
		{/if}
	</span>
{/snippet}

{#snippet domainList(domains: string[])}
	<ul class="mt-1 flex flex-wrap gap-1.5 pl-14">
		{#each domains as domain, i (i)}
			<li class="rounded-full bg-white/10 px-2.5 py-0.5 font-mono text-xs text-white/70">
				{domain}
			</li>
		{/each}
	</ul>
{/snippet}

{#snippet preview(p: NonNullable<AppsState['preview']>)}
	<section class="flex flex-col gap-3 rounded-3xl bg-white/10 p-4 ring-1 ring-white/20">
		<div class="flex items-center gap-3">
			{@render appBadge(p.name, p.name, p.icon, p.primaryColor, p.secondaryColor)}
			<h3 class="text-lg font-semibold text-white/90">
				{m.apps_preview_title({ name: p.name, version: p.version })}
			</h3>
		</div>
		<p class="font-mono text-xs break-all text-white/50">{p.image}</p>
		{#if p.signerFingerprint}
			<p class="text-sm text-emerald-300/90">
				{m.apps_signed_by({ fingerprint: shortFingerprint(p.signerFingerprint) })}
			</p>
		{:else}
			<p class="text-sm text-amber-300/90">{m.apps_unsigned()}</p>
		{/if}
		{#if p.conflict}
			<p class="rounded-2xl bg-amber-500/15 px-4 py-3 text-sm text-amber-200">
				{m.apps_conflict()}
			</p>
		{/if}

		<div>
			<h4 class="text-sm font-medium text-white/70">{m.apps_permissions()}</h4>
			{#each p.permissions as key, i (i)}
				{@render toggle(
					permissionLabel(key),
					chosen.includes(key),
					(on) => toggleChosen(key, on),
					permissionHint(key)
				)}
				{#if key === 'network'}{@render domainList(p.domains)}{/if}
			{/each}
		</div>

		<div class="flex gap-2">
			<button
				type="button"
				disabled={p.conflict || apps.busy !== null}
				onclick={() => {
					actions.install(chosen);
					// What was typed has been used; the form starts empty for the next one.
					image = '';
					publicKey = '';
				}}
				class="flex-1 bg-indigo-500 text-white hover:bg-indigo-400 {buttonBase}"
			>
				{m.apps_install()}
			</button>
			<button
				type="button"
				onclick={actions.dismissPreview}
				class="bg-white/12 text-white/80 hover:bg-white/20 {buttonBase}"
			>
				{m.apps_cancel()}
			</button>
		</div>
	</section>
{/snippet}

{#snippet suggestedList()}
	<div class="flex flex-col gap-2">
		<h3 class="text-sm font-medium text-white/70">{m.apps_suggested_heading()}</h3>
		<ul class="flex flex-col gap-2">
			{#each visibleSuggested as entry, i (i)}
				<li in:fly|global={{ y: 16, duration: 350, delay: i * 60, easing: quintOut }}>
					<button
						type="button"
						disabled={apps.busy !== null}
						onclick={() => actions.preview(entry.image)}
						class="flex w-full items-center gap-3 rounded-2xl bg-white/12 px-4 py-2.5 text-left ring-1 ring-white/25 transition hover:scale-[1.02] hover:bg-white/20 active:scale-[0.98] {buttonBase}"
					>
						{#if entry.icon}
							<img
								src={appIconDataUrl(entry.icon)}
								alt=""
								class="size-6 shrink-0 rounded-md object-contain"
							/>
						{:else}
							<SquarePlay class="size-6 shrink-0 text-white/70" />
						{/if}
						<span class="flex min-w-0 flex-col gap-0.5">
							<span class="text-white/90">{entry.name}</span>
							{#if entry.description}
								<span class="text-xs font-normal text-white/50">{entry.description}</span>
							{/if}
						</span>
					</button>
				</li>
			{/each}
		</ul>
	</div>
{/snippet}

{#snippet installForm()}
	<form onsubmit={review} class="flex flex-col gap-3">
		<h3 class="text-sm font-medium text-white/70">{m.apps_install_heading()}</h3>
		<div class="flex flex-col gap-1 text-sm text-white/60">
			{m.apps_image_label()}
			<TextField
				bind:value={image}
				label={m.apps_image_label()}
				placeholder={m.apps_image_placeholder()}
				enterkeyhint="next"
				mono
				class="rounded-2xl bg-white/12 px-4 py-3 text-sm ring-1 ring-white/25"
				onEnter={nextAfterImage}
			/>
		</div>
		{@render toggle(m.apps_verify_signature(), verifySignature, (on) => (verifySignature = on))}
		{#if verifySignature}
			<div class="flex flex-col gap-1 text-sm text-white/60">
				{m.apps_key_label()}
				<TextField
					bind:this={keyField}
					bind:value={publicKey}
					label={m.apps_key_label()}
					placeholder="-----BEGIN PUBLIC KEY-----"
					multiline
					mono
					class="rounded-2xl bg-white/12 px-4 py-3 text-xs ring-1 ring-white/25"
				/>
			</div>
		{/if}
		<button
			type="submit"
			disabled={!canReview}
			class="bg-white/12 text-white/85 ring-1 ring-white/25 hover:bg-white/20 {buttonBase}"
		>
			{m.apps_review()}
		</button>
	</form>
{/snippet}

{#snippet pendingUpdate(app: InstalledApp, update: NonNullable<InstalledApp['update']>)}
	<div
		class="rounded-2xl bg-indigo-500/15 p-3 ring-1 ring-indigo-400/30"
		in:scale={{ start: 0.96, duration: 250, easing: quintOut }}
	>
		<p class="text-sm text-indigo-100">{m.apps_update_available({ version: update.version })}</p>
		{#if !app.signerFingerprint}
			<p class="mt-2 text-sm text-amber-200/90">{m.apps_update_unsigned()}</p>
		{/if}
		{#if update.addedPermissions.length > 0 || update.addedDomains.length > 0}
			<p class="mt-2 text-sm text-white/60">{m.apps_update_adds()}</p>
			<ul class="mt-1 list-disc pl-5 text-sm text-white/80">
				{#each update.addedPermissions as key, i (i)}
					<li>{permissionLabel(key)}</li>
				{/each}
			</ul>
			{#if update.addedDomains.length > 0}{@render domainList(update.addedDomains)}{/if}
		{/if}
		<div class="mt-3 flex gap-2">
			<button
				type="button"
				onclick={() => actions.approveUpdate(app.id)}
				class="flex-1 bg-indigo-500 text-white {buttonBase}"
			>
				{m.apps_approve()}
			</button>
			<button
				type="button"
				onclick={() => actions.rejectUpdate(app.id)}
				class="bg-white/12 text-white/80 {buttonBase}"
			>
				{m.apps_reject()}
			</button>
		</div>
	</div>
{/snippet}

{#snippet installedSummary(app: InstalledApp, expanded: boolean)}
	<button
		type="button"
		aria-expanded={expanded}
		onclick={() => (expandedAppId = expanded ? null : app.id)}
		class="flex w-full items-center gap-3 p-4 text-left focus:outline-none {expanded
			? 'rounded-t-3xl'
			: 'rounded-3xl'}"
	>
		{@render appBadge(app.id, app.name, app.icon, app.primaryColor, app.secondaryColor)}
		<span class="min-w-0 flex-1">
			<span class="flex items-baseline gap-2">
				<span class="truncate text-lg font-semibold text-white/90">{app.name}</span>
				<span class="shrink-0 text-xs text-white/40">{app.version}</span>
			</span>
			{#if !expanded && (app.update || app.error)}
				<span class="block truncate text-xs {app.error ? 'text-red-300' : 'text-indigo-200'}">
					{app.error ?? m.apps_update_available({ version: app.update?.version ?? '' })}
				</span>
			{/if}
		</span>
		<ChevronDown
			class="size-5 shrink-0 text-white/50 transition-transform duration-200 {expanded
				? 'rotate-180'
				: ''}"
		/>
	</button>
{/snippet}

{#snippet installedDetails(app: InstalledApp)}
	<p class="font-mono text-xs break-all text-white/40">{app.image}</p>

	{@render toggle(m.apps_enabled(), app.enabled, (on) => actions.setEnabled(app.id, on))}
	{@render toggle(m.apps_auto_update(), app.autoUpdate, (on) => actions.setAutoUpdate(app.id, on))}

	{#if app.permissions.length > 0}
		<h4 class="mt-1 text-sm font-medium text-white/70">{m.apps_permissions()}</h4>
		{#each app.permissions as permission (permission.key)}
			{@render toggle(
				permissionLabel(permission.key),
				permission.granted,
				(on) => actions.setPermission(app.id, permission.key, on),
				permissionHint(permission.key)
			)}
			{#if permission.key === 'network'}{@render domainList(app.domains)}{/if}
		{/each}
	{/if}

	{#if app.update}{@render pendingUpdate(app, app.update)}{/if}
	{#if app.error}
		<p class="rounded-2xl bg-red-500/15 px-4 py-3 text-sm text-red-200">{app.error}</p>
	{/if}

	<div class="mt-2 flex flex-wrap items-center gap-3">
		{#if appHasClearCache(app)}
			<HoldToConfirmButton
				label={m.apps_clear_cache()}
				icon={Recycle}
				variant="neutral"
				onConfirm={() => actions.clearCache(app.id)}
			/>
		{/if}
		{#if appHasClearStorage(app)}
			<HoldToConfirmButton
				label={m.apps_clear_storage()}
				icon={Eraser}
				variant="warning"
				onConfirm={() => actions.clearStorage(app.id)}
			/>
		{/if}
		<HoldToConfirmButton
			label={m.apps_uninstall()}
			icon={Trash2}
			variant="danger"
			onConfirm={() => actions.uninstall(app.id)}
		/>
	</div>
{/snippet}

{#snippet pendingInstall(install: PendingInstall)}
	{@const fraction = installFraction(install)}
	<li
		class="flex items-center gap-3 rounded-3xl bg-white/10 p-4 ring-1 ring-white/15"
		in:fly|global={{ y: 16, duration: 300, easing: quintOut }}
		out:fade|global={{ duration: 150 }}
	>
		{@render appBadge(
			install.id,
			install.name,
			install.icon,
			install.primaryColor,
			install.secondaryColor
		)}
		<div class="flex min-w-0 flex-1 flex-col gap-1.5">
			<span class="flex items-baseline gap-2">
				<span class="truncate text-lg font-semibold text-white/90">{install.name}</span>
				<span class="shrink-0 text-xs text-white/40">{install.version}</span>
			</span>
			<div
				role="progressbar"
				aria-label={installLabel(install)}
				aria-valuemin={0}
				aria-valuemax={100}
				aria-valuenow={fraction === null ? undefined : Math.round(fraction * 100)}
				class="h-1.5 overflow-hidden rounded-full bg-white/10"
			>
				{#if fraction === null}
					<div class="pivi-indeterminate h-full w-1/3 rounded-full bg-indigo-400/80"></div>
				{:else}
					<div
						class="h-full rounded-full bg-indigo-400 transition-[width] duration-300 ease-out"
						style:width="{fraction * 100}%"
					></div>
				{/if}
			</div>
			<span class="text-xs text-white/50">{installLabel(install)}</span>
		</div>
	</li>
{/snippet}

{#snippet installed(app: InstalledApp)}
	{@const expanded = expandedAppId === app.id}
	<li
		class="flex flex-col rounded-3xl bg-white/10 ring-1 ring-white/15"
		in:fly|global={{ y: 16, duration: 300, easing: quintOut }}
		out:fade|global={{ duration: 150 }}
	>
		{@render installedSummary(app, expanded)}

		{#if expanded}
			<div class="flex flex-col gap-1 px-4 pb-4" transition:slide={{ duration: 200 }}>
				{@render installedDetails(app)}
			</div>
		{/if}
	</li>
{/snippet}

<!-- Top-level, its own complexity unit: installs in flight, then the installed apps. -->
{#snippet appList()}
	{#if apps.installs.length > 0}
		<h3 class="text-sm font-medium text-white/70">{m.apps_installs_heading()}</h3>
		<ul class="flex flex-col gap-3">
			{#each apps.installs as install (install.id)}
				{@render pendingInstall(install)}
			{/each}
		</ul>
	{/if}
	{#if apps.apps.length === 0 && apps.installs.length === 0}
		<p class="text-center text-sm text-white/40" transition:fade={{ duration: 200 }}>
			{m.apps_none()}
		</p>
	{:else if apps.apps.length > 0}
		<ul class="flex flex-col gap-3">
			{#each apps.apps as app, i (i)}
				{@render installed(app)}
			{/each}
		</ul>
		<button
			type="button"
			disabled={apps.busy !== null}
			onclick={actions.checkUpdates}
			class="mt-2 flex items-center justify-center gap-2 bg-white/12 text-white/85 ring-1 ring-white/25 hover:bg-white/20 {buttonBase}"
		>
			<RefreshCw class="size-4" />
			{m.apps_check_updates()}
		</button>
		{#if checkSummaryText}
			<p class="text-center text-xs text-white/50" transition:fade={{ duration: 150 }}>
				{checkSummaryText}
			</p>
		{/if}
	{/if}
{/snippet}

<!-- Installed apps first, they're what this is visited for most. Adding one
     comes after, a suggestion in one press or any image by its name. -->
<div class="flex max-w-5xl flex-col gap-8">
	{#if busyLabel}
		<p class="flex items-center gap-2 text-sm text-white/60" transition:fade={{ duration: 150 }}>
			<LoaderCircle class="size-4 animate-spin" />
			{busyLabel}
		</p>
	{/if}
	{#if apps.error}
		<p
			class="rounded-2xl bg-red-500/15 px-4 py-3 text-sm text-red-200 ring-1 ring-red-400/30"
			transition:fly={{ y: -8, duration: 250, easing: quintOut }}
		>
			{apps.error}
		</p>
	{/if}

	<div class="flex min-w-0 flex-col gap-3">
		{@render appList()}
	</div>

	<div class="grid items-start gap-8 border-t border-white/10 pt-6 xl:grid-cols-2">
		{#if visibleSuggested.length > 0}
			<div class="min-w-0">
				{@render suggestedList()}
			</div>
		{/if}
		{#key apps.preview ? 'preview' : 'form'}
			<div
				class="min-w-0"
				in:fly={{ y: 12, duration: 250, delay: 120, easing: quintOut }}
				out:fade={{ duration: 120 }}
			>
				{#if apps.preview}
					{@render preview(apps.preview)}
				{:else}
					{@render installForm()}
				{/if}
			</div>
		{/key}
	</div>
</div>
