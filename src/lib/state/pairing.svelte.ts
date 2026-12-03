import { freshQuery } from '#lib/api/freshQuery';

/**
 * The TV's pairing code. Uses freshQuery since client.query would resolve with
 * a possibly minutes old cached result first.
 */
export function getPairing() {
	return freshQuery.pairing({
		pairingToken: true,
		remoteUrl: true,
		refreshInMs: true,
		refreshEveryMs: true
	});
}

type Pairing = Awaited<ReturnType<typeof getPairing>>;

// Asked a moment after the code is due, so the server already has the next one.
const DUE_SLACK_MS = 250;
const RETRY_MS = 5_000;

/**
 * A pairing code that replaces itself whenever the server issues the next one,
 * for PairingCode.svelte. Starts fetching right away without an `initial`.
 * Must be created during component init.
 */
export function createPairingCode(initial: Pairing | null) {
	let current = $state(initial && { ...initial });
	let receivedAt = $state(Date.now());

	$effect(() => {
		let stopped = false;
		let timer: ReturnType<typeof setTimeout>;
		const schedule = (ms: number) => (timer = setTimeout(refresh, ms));

		async function refresh() {
			try {
				const next = await getPairing();
				if (stopped) return;
				// Copied out of the client's memoized Proxy, see home/+page.svelte.
				current = { ...next };
				receivedAt = Date.now();
				schedule(next.refreshInMs + DUE_SLACK_MS);
			} catch {
				if (!stopped) schedule(RETRY_MS);
			}
		}

		schedule(initial ? initial.refreshInMs + DUE_SLACK_MS : 0);
		return () => {
			stopped = true;
			clearTimeout(timer);
		};
	});

	return {
		/** Null until the first fetch, or when the device has no LAN address to put in it. */
		get remoteUrl() {
			return current?.remoteUrl ?? null;
		},
		/** When the next code replaces this one, as a Date.now() timestamp. */
		get refreshAt() {
			return receivedAt + (current?.refreshInMs ?? 0);
		},
		/** How long each code is shown in all. */
		get refreshEveryMs() {
			return current?.refreshEveryMs ?? 0;
		}
	};
}

export type PairingCode = ReturnType<typeof createPairingCode>;
