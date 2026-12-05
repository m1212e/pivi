// The player's game stream channel: an SSE stream of the frames an app pushes
// (see @pivi/sdk/protocol's gameStreamFrameNotification), for a session whose
// resolved stream carried `gameStream` instead of a video URL. One event per
// frame, so the player decodes as each arrives instead of buffering like a
// seekable video.
import { error } from '@sveltejs/kit';
import { holdApp, getApp } from '#api/apps/manager';
import { resolveStreamCached } from '#api/apps/streamCache';
import { gameStreamEventKey, gameStreamPubSub } from '#api/apps/events';
import type { RequestHandler } from './$types';

// A comment line every so often keeps proxies from closing an idle
// connection; a game stream idles between levels, not frames.
const HEARTBEAT_MS = 15_000;

// The player is the only expected reader, and each one is an open stream on
// the app's protocol; a second screen (the phone mirroring the TV) still
// works, anything past that is a runaway client.
const MAX_SUBSCRIBERS = 4;

const subscribers = new Map<string, number>();

// Forwards frames from the app's pubsub to the response until either side is
// done. The `isDone` check keeps a late frame from writing into a closed
// controller after the reader was told to stop.
async function pumpFrames(
	frames: AsyncIterable<{
		sessionId: string;
		seq: number;
		timestampMs: number;
		key: boolean;
		data: string;
	}>,
	send: (frame: {
		sessionId: string;
		seq: number;
		timestampMs: number;
		key: boolean;
		data: string;
	}) => void
): Promise<void> {
	for await (const frame of frames) send(frame);
}

function sse(data: unknown): string {
	return `data: ${JSON.stringify(data)}\n\n`;
}

// Everything the stream needs before the first frame: the app's feature and
// the session's shape, with the errors for a caller that got either wrong.
async function openSession(appId: string, sessionId: string) {
	const app = await getApp(appId);
	if (!app.manifest.features.includes('gamestream')) {
		error(404, 'This app pushes no game stream');
	}
	const stream = await resolveStreamCached(appId, sessionId, app, {});
	const { gameStream } = stream;
	if (!gameStream) error(404, 'This session is not a game stream');
	return { app, gameStream };
}

export const GET: RequestHandler = async ({ params }) => {
	const appId = params.appId;
	const sessionId = params.sessionId;
	const { app, gameStream } = await openSession(appId, sessionId);

	const key = gameStreamEventKey(appId, sessionId);
	if ((subscribers.get(key) ?? 0) >= MAX_SUBSCRIBERS) error(429, 'Too many game stream readers');

	const close = app.openGameStream(sessionId);
	const release = holdApp(appId);
	const frames = gameStreamPubSub.subscribe(key);

	subscribers.set(key, (subscribers.get(key) ?? 0) + 1);
	let open = true;
	const unsubscribe = () => {
		if (!open) return;
		open = false;
		subscribers.set(key, Math.max(0, (subscribers.get(key) ?? 1) - 1));
		release();
		close();
	};

	const iterator = frames[Symbol.asyncIterator]();
	return new Response(
		new ReadableStream({
			start(controller) {
				const encode = new TextEncoder();
				controller.enqueue(encode.encode(sse({ type: 'init', ...gameStream })));
				const heartbeat = setInterval(
					() => open && controller.enqueue(encode.encode(': keepalive\n\n')),
					HEARTBEAT_MS
				);
				const pump = pumpFrames(iterator, (frame) => {
					const { sessionId: frameSession, seq, timestampMs, key: idr, data } = frame;
					controller.enqueue(
						encode.encode(
							sse({ type: 'frame', sessionId: frameSession, seq, timestampMs, key: idr, data })
						)
					);
				}).finally(() => {
					clearInterval(heartbeat);
					unsubscribe();
					try {
						controller.close();
					} catch {
						// Already closed by the client leaving.
					}
				});
				pump.catch(() => {
					// The app stopped or the pubsub closed; the player sees the
					// stream end and surfaces it.
				});
			},
			cancel() {
				unsubscribe();
				void iterator.return?.();
			}
		}),
		{
			headers: {
				'content-type': 'text/event-stream',
				'cache-control': 'no-store',
				// Not `no-store` enough for every proxy: a game stream must not
				// be buffered anywhere but the decoder.
				'x-accel-buffering': 'no',
				connection: 'keep-alive'
			}
		}
	);
};
