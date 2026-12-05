// The player's raw input channel: while a player page shows a session whose
// stream asked for game input (`gameInput: true`, see @pivi/sdk/protocol's
// ResolvedStream), the kiosk's browser batches gamepad state snapshots to
// here at its frame rate, and this route hands each batch to the app as a
// host/inputEvents notification. Only apps declaring the `input` feature
// receive anything, so this is a plain relay: no interpretation, no storage.
//
// The endpoint is meant for the TV's own browser (loopback, behind the LAN
// filter in deploy/pivi-server.mjs). The per-session rate below is the
// backstop for anything else reaching it, so a flood can't keep an app busy.
import { error } from '@sveltejs/kit';
import { inputEventsParamsSchema, type InputEvent } from '@pivi/sdk/protocol';
import { getApp } from '#api/apps/manager';
import type { RequestHandler } from './$types';

// The player batches at 60 Hz at most, so a player stays far under this.
// Anything sustained above it is not the player.
const MAX_REQUESTS_PER_SECOND = 120;

const bodySchema = inputEventsParamsSchema.omit({ sessionId: true });

const seen = new Map<string, number[]>();

function allowed(key: string): boolean {
	const now = Date.now();
	const windowStart = now - 1_000;
	const stamps = (seen.get(key) ?? []).filter((stamp) => stamp > windowStart);
	if (stamps.length >= MAX_REQUESTS_PER_SECOND) {
		seen.set(key, stamps);
		return false;
	}
	stamps.push(now);
	seen.set(key, stamps);
	return true;
}

// Parsing its own function so the route itself stays readable (and small).
async function readBatch(request: Request): Promise<InputEvent[]> {
	const parsed = bodySchema.safeParse(await request.json().catch(() => null));
	if (!parsed.success) error(400, 'Malformed input batch');
	return parsed.data.events;
}

export const POST: RequestHandler = async ({ params, request }) => {
	const appId = params.appId;
	const sessionId = params.sessionId;

	const key = `${appId}:${sessionId}`;
	if (!allowed(key)) error(429, 'Too many input batches');

	const app = await getApp(appId);
	if (!app.manifest.features.includes('input')) error(404, 'This app takes no game input');

	app.sendInputEvents({ sessionId, events: await readBatch(request) });
	return new Response(null, { status: 204 });
};
