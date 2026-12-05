// The player's gamepad input relay: one POST per batch to routes/api/input,
// which hands it to the app as a host/inputEvents notification. Kept here so
// the player only decides *that* input goes, not how it travels.
import type { GamepadSnapshot } from './gamepads.svelte';

/** One input batch POSTed to the host. Resolves to the status, 0 when the request failed. */
async function post(url: string, events: GamepadSnapshot[]): Promise<number> {
	try {
		const response = await fetch(url, {
			method: 'POST',
			headers: { 'content-type': 'application/json' },
			body: JSON.stringify({ events })
		});
		return response.status;
	} catch {
		return 0;
	}
}

/**
 * Sends input batches to an app and keeps count of what went wrong, so the
 * caller can stop forwarding into a dead endpoint. `send` resolves to false
 * once the endpoint is gone for good.
 */
export function createInputForwarder(appId: string, sessionId: string) {
	const url = `/api/input/${encodeURIComponent(appId)}/${encodeURIComponent(sessionId)}`;
	let failures = 0;
	return {
		async send(events: GamepadSnapshot[]): Promise<boolean> {
			const status = await post(url, events);
			// 404 is the app not taking input (stopped, feature gone), which
			// is final. Anything else gets a second chance.
			if (status === 404) return false;
			failures = status >= 200 && status < 300 ? 0 : failures + 1;
			return failures < 2;
		}
	};
}
