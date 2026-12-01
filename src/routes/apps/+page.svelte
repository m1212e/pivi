<script lang="ts">
	// Install and manage apps (apps) from the TV itself, with nothing but the
	// remote's gestures: move focus with the trackpad, press to select, and type
	// into the focused field on the phone's keyboard. The same panel as the phone's
	// own sheet, over the same shared state — an install started on one shows up on
	// the other.
	import * as m from '#lib/paraglide/messages';
	import { onMount } from 'svelte';
	import { page } from '$app/state';
	import { graphQLErrorMessage } from '#lib/api/errors';
	import { client } from '#lib/api/rumbleClient/client';
	import { freshQuery } from '#lib/api/freshQuery';
	import { stopSubscription } from '#lib/api/subscription';
	import AppManagerPanel, { type AppActions } from '#lib/components/AppManagerPanel.svelte';
	import SystemUpdateSection from '#lib/components/SystemUpdateSection.svelte';
	import DisplaySection from '#lib/components/DisplaySection.svelte';
	import PowerDialog from '#lib/components/PowerDialog.svelte';
	import Button from '#lib/components/Button.svelte';
	import { Power, RotateCcw } from '@lucide/svelte';
	import { getSystemUpdate } from '#lib/state/systemUpdate';
	import { appsStateSchema, type AppsState } from '#lib/apps/management';
	import type { PermissionKey } from '@pivi/sdk/manifest';

	const FIELDS = {
		apps: {
			id: true,
			name: true,
			version: true,
			image: true,
			enabled: true,
			autoUpdate: true,
			features: true,
			permissions: { key: true, granted: true },
			domains: true,
			signerFingerprint: true,
			update: { version: true, addedPermissions: true, addedDomains: true },
			errorMessage: true,
			icon: true,
			primaryColor: true,
			secondaryColor: true
		},
		preview: {
			id: true,
			image: true,
			name: true,
			version: true,
			features: true,
			permissions: true,
			domains: true,
			signerFingerprint: true,
			conflict: true,
			icon: true,
			primaryColor: true,
			secondaryColor: true
		},
		installs: {
			id: true,
			name: true,
			version: true,
			icon: true,
			primaryColor: true,
			secondaryColor: true,
			phase: true,
			downloadedBytes: true,
			totalBytes: true
		},
		busy: true,
		errorMessage: true,
		lastCheckSummary: { checkedAt: true, applied: true, pending: true, failed: true }
	} as const;

	const EMPTY: AppsState = {
		apps: [],
		preview: null,
		installs: [],
		busy: null,
		error: null,
		lastCheckSummary: null
	};

	// What liveQuery hands back is a memoized Proxy that's the same object on every
	// emission (see home/+page.svelte), so it's copied into plain data — and
	// checked against the shape the panel expects — before it becomes $state.
	type Fetched = Omit<AppsState, 'error' | 'apps'> & {
		errorMessage: string | null;
		apps: (Omit<AppsState['apps'][number], 'error'> & { errorMessage: string | null })[];
	};

	// The GraphQL fields are `errorMessage` (a field called `error` would be thrown by
	// the generated client); the panel's shape calls them `error`.
	function toState(value: unknown): AppsState | null {
		const { errorMessage, apps, ...rest } = JSON.parse(JSON.stringify(value)) as Fetched;
		const parsed = appsStateSchema.safeParse({
			...rest,
			error: errorMessage,
			apps: apps.map(({ errorMessage: error, ...app }) => ({ ...app, error }))
		});
		return parsed.success ? parsed.data : null;
	}

	// The subscription below only pushes on changes and doesn't update urql's
	// cached copy of this query, so a cached answer would show the app list from
	// the last visit, e.g. an app uninstalled since then still installed.
	const initial = await freshQuery.appManagement(FIELDS);
	// Not called `state`: a variable of that name makes `$state(...)` parse as a store
	// dereference of it.
	let managed = $state<AppsState>((initial && toState(initial)) || EMPTY);

	// pivi's own updates, shown above the apps (SystemUpdateSection.svelte).
	const systemUpdate = await getSystemUpdate().catch(() => null);

	// A short, operator-configured list of known apps (see
	// src/api/apps/suggested.ts) -- fixed for the life of the page, so it's
	// fetched once rather than kept live like the installed set above. Fresh,
	// not from urql's cache: the server leaves out an app whose registry lookup
	// failed (often right after boot), and a cached answer from such a moment
	// would keep that app missing on every later visit.
	let suggested = $state<
		{
			id: string;
			name: string;
			description: string | null;
			icon: string | null;
			image: string;
		}[]
	>([]);
	freshQuery
		.suggestedApps({
			id: true,
			name: true,
			description: true,
			icon: true,
			image: true
		})
		.then((result) => {
			suggested = result ?? [];
		})
		.catch(() => {});

	// Said up front, since an install would otherwise only fail at its first start.
	const SANDBOX_PROBLEMS: Record<string, () => string> = {
		'no-kvm': m.apps_sandbox_no_kvm,
		'kvm-denied': m.apps_sandbox_kvm_denied,
		'no-runtime': m.apps_sandbox_no_runtime
	};
	let sandboxProblem = $state<string | null>(null);
	freshQuery
		.sandboxSupport({ problem: true })
		.then((result) => {
			sandboxProblem = result?.problem ?? null;
		})
		.catch(() => {});

	let power = $state<{
		kind: 'off' | 'restart';
		poweringOff: boolean;
		error: string | null;
	} | null>(null);

	function confirmPower() {
		if (!power) return;
		const { kind } = power;
		power = { kind, poweringOff: true, error: null };
		const request = kind === 'off' ? client.mutate.powerOffDevice() : client.mutate.rebootDevice();
		request.catch((err: unknown) => {
			const fallback = kind === 'off' ? m.power_off_failed() : m.restart_failed();
			power = { kind, poweringOff: false, error: graphQLErrorMessage(err, fallback) };
		});
	}

	// A mutation can be refused outright (no paired phone connected); anything that
	// goes wrong while the work runs arrives through the shared state instead.
	let refusal = $state<string | null>(null);

	// Set when the home screen's update prompt sent the user here.
	const updateAppId = page.url.searchParams.get('update');

	onMount(() => {
		// The tile's dot can come from the registry alone, before anything was
		// pulled, so there is nothing to approve yet until a check fetches it.
		if (updateAppId && !managed.apps.find((app) => app.id === updateAppId)?.update) {
			actions.checkUpdates();
		}
		const subscription = client.liveQuery.appManagement(FIELDS).subscribe((value) => {
			const next = value && toState(value);
			if (next) managed = next;
		});
		return () => stopSubscription(subscription);
	});

	function run(request: Promise<unknown>) {
		refusal = null;
		request.catch((err: unknown) => (refusal = graphQLErrorMessage(err, m.apps_refused())));
	}

	const actions: AppActions = {
		preview: (image, publicKey) =>
			run(client.mutate.previewAppInstall({ __args: { image, publicKey } })),
		install: (granted: PermissionKey[]) => run(client.mutate.installApp({ __args: { granted } })),
		dismissPreview: () => run(client.mutate.dismissAppPreview()),
		uninstall: (appId) => run(client.mutate.uninstallApp({ __args: { appId } })),
		setEnabled: (appId, enabled) =>
			run(client.mutate.setAppEnabled({ __args: { appId, enabled } })),
		setAutoUpdate: (appId, autoUpdate) =>
			run(client.mutate.setAppAutoUpdate({ __args: { appId, autoUpdate } })),
		setPermission: (appId, permission, granted) =>
			run(client.mutate.setAppPermission({ __args: { appId, permission, granted } })),
		approveUpdate: (appId) => run(client.mutate.approveAppUpdate({ __args: { appId } })),
		rejectUpdate: (appId) => run(client.mutate.rejectAppUpdate({ __args: { appId } })),
		clearCache: (appId) => run(client.mutate.clearAppCache({ __args: { appId } })),
		clearStorage: (appId) => run(client.mutate.clearAppStorage({ __args: { appId } })),
		checkUpdates: () => run(client.mutate.checkAppUpdates())
	};
</script>

<svelte:head><title>{m.apps_page_title()}</title></svelte:head>

<div class="flex min-h-screen flex-col gap-6 bg-slate-950 px-8 py-10 text-white sm:px-12">
	<div class="flex items-start justify-between gap-4">
		<h1 class="text-2xl font-semibold">{m.apps_page_title()}</h1>
		<div class="flex gap-3">
			<Button onclick={() => (power = { kind: 'restart', poweringOff: false, error: null })}>
				<RotateCcw class="size-4" />
				{m.restart_open()}
			</Button>
			<Button onclick={() => (power = { kind: 'off', poweringOff: false, error: null })}>
				<Power class="size-4" />
				{m.power_off_open()}
			</Button>
		</div>
	</div>

	{#if refusal}
		<p class="rounded-2xl bg-red-500/15 px-4 py-3 text-sm text-red-200 ring-1 ring-red-400/30">
			{refusal}
		</p>
	{/if}

	{#if sandboxProblem}
		<p
			class="max-w-3xl rounded-2xl bg-amber-500/15 px-4 py-3 text-sm text-amber-200 ring-1 ring-amber-300/30"
		>
			{(SANDBOX_PROBLEMS[sandboxProblem] ?? m.apps_sandbox_no_runtime)()}
		</p>
	{/if}

	{#if systemUpdate}
		<SystemUpdateSection initial={systemUpdate} />
	{/if}

	<DisplaySection />

	<AppManagerPanel apps={managed} {actions} {suggested} expand={updateAppId} />
</div>

{#if power}
	<PowerDialog
		kind={power.kind}
		poweringOff={power.poweringOff}
		error={power.error}
		onConfirm={confirmPower}
		onCancel={() => (power = null)}
	/>
{/if}
