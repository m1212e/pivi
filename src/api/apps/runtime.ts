// The app host: talks to one running app over the JSON-RPC protocol in
// sdk/protocol.ts, carried on the stdin/stdout of the sandboxed process
// (src/api/apps/sandbox). Everything here treats the app as untrusted: its
// messages are schema-checked, anything it publishes that it didn't declare in
// its manifest is dropped, and URLs it hands back are held to the domains that
// manifest declared.
//
// What an app may *do* isn't decided here. That's the sandbox it was started
// in (network, storage, cache). This file decides what the host will *believe*
// and *forward* from it.
//
// The bare vscode-jsonrpc package, not a /node subpath. See rpcRal.ts for why
// (its conditional-only export doesn't resolve consistently under this
// project's Vite setup), and ensureRal() installs the RAL createMessageConnection
// needs.
import { dev } from '$app/env';
import { getHostLocale } from './hostLocale';
import {
	CancellationTokenSource,
	createMessageConnection,
	type MessageConnection,
	type RequestParam,
	type RequestType
} from 'vscode-jsonrpc';
import {
	ensureRal,
	PushMessageReader,
	SinkMessageWriter,
	encodeMessage,
	LineSplitter
} from '@pivi/sdk/rpc';
import { domainsAllow, type PermissionKey, type AppManifest } from '@pivi/sdk/manifest';
import type { DashboardContribution } from '@pivi/sdk/dashboard';
import type { AppScreen, UiEvent } from '@pivi/sdk/ui';
import { supportsMethod } from '@pivi/sdk/schema';
import {
	CHAT_BACKLOG,
	HOST_TIMEOUTS,
	MAX_MESSAGE_BYTES,
	MAX_MESSAGES_PER_SECOND,
	MAX_SCREEN_BYTES,
	MAX_SCREENS,
	OPEN_ON_PHONE_INTERVAL_MS
} from '@pivi/sdk/limits';
import {
	activateNotification,
	chatMessagesNotification,
	chatMessagesParamsSchema,
	closeChatNotification,
	closeGameStreamNotification,
	gameStreamFrameNotification,
	gameStreamFrameParamsSchema,
	localeNotification,
	openGameStreamNotification,
	openChatNotification,
	resolveLiveStatusRequest,
	resolveLiveStatusResultSchema,
	openOnPhoneNotification,
	openOnPhoneParamsSchema,
	publishDashboardNotification,
	publishScreenNotification,
	readyNotification,
	readyParamsSchema,
	refreshDashboardNotification,
	resolvedStreamSchema,
	resolveNextRequest,
	resolveNextResultSchema,
	resolveSkipSegmentsRequest,
	resolveSkipSegmentsResultSchema,
	inputEventsNotification,
	type InputEventsParams,
	pingRequest,
	resolveStreamRequest,
	shutdownNotification,
	SUPPORTED_PROTOCOLS,
	uiEventNotification,
	type ChatBatch,
	type ChatMessage,
	type GameStreamFrame,
	type ResolvedStream,
	type SkipSegment,
	type VideoCodec
} from '@pivi/sdk/protocol';
import { dashboardContributionSchema } from '@pivi/sdk/dashboard';
import { appScreenSchema } from '@pivi/sdk/ui';
import { sanitizeChat, sanitizeDashboard, sanitizeScreen } from './sanitize';
import { applyChatBatch } from '#lib/chat/removals';
import { gameStreamEventKey, gameStreamPubSub } from './events';
import { isPhoneSafeUrl } from '#lib/remote/remoteProtocol';
import type { RunningSandbox, SandboxHandlers } from './sandbox/types';

/**
 * A running app as handed out by manager.ts's getApp to the screen, playback
 * and stream code. Everything crossing it is already validated and filtered,
 * so callers never touch the raw protocol.
 */
/** What the viewer asked for besides the session, passed through to the app's resolveStream. */
export type StreamChoice = { maxHeight?: number; codecs?: VideoCodec[] };

export type AppInstance = {
	manifest: AppManifest;
	getDashboard(): DashboardContribution | undefined;
	getScreen(screenId: string): AppScreen | undefined;
	sendUiEvent(event: UiEvent): void;
	// Forwards a batch of gamepad/keyboard/mouse input to an `input` app, see
	// inputEventsNotification. Dropped for apps without the feature, so callers
	// don't have to check.
	sendInputEvents(params: InputEventsParams): void;
	setLocale(locale: string): void;
	// Asks for new dashboard cards, which arrive as a normal dashboard update.
	refreshDashboard(): void;
	resolveStream(sessionId: string, choice?: StreamChoice): Promise<ResolvedStream>;
	resolveSkipSegments(sessionId: string): Promise<SkipSegment[]>;
	resolveNext(sessionId: string, context: string): Promise<string | undefined>;
	// Undefined fields when the app has nothing to say (or fails to answer).
	resolveLiveStatus(sessionId: string): Promise<{ viewers?: number }>;
	// Starts showing a session's chat, returns the function that stops it.
	// The app is only told on the first open and the last close.
	openChat(sessionId: string): () => void;
	// Starts rendering a session's game stream, returns the function that
	// stops it. The app is told on the first open and the last close, and its
	// frames in between are forwarded to the game stream pubsub.
	openGameStream(sessionId: string): () => void;
	// What arrived since the chat was opened, capped, so a player that joins
	// late isn't empty.
	chatBacklog(sessionId: string): ChatMessage[];
	// Whether the host may fetch (or show) a URL this app supplied: the
	// app has to have been granted network, and the URL has to be on one of
	// the domains its manifest declared. Anything else is the app trying to
	// make the host reach somewhere the user never allowed.
	allowsUrl(url: string): boolean;
	dispose(): Promise<void>;
};

/** What changed, so subscribers only refetch the part that did. */
export type AppUpdateKind = 'dashboard' | 'screen';

/** Why the watchdog killed an app, shown to the user as a toast. */
export type ForcedStopReason = 'unresponsive' | 'cpu';

/** The watchdog's thresholds, see DEFAULT_WATCHDOG. */
export type WatchdogSettings = {
	// How long an app gets to say it's ready. Includes booting the VM and the
	// app's own startup.
	readyMs: number;
	// Resolving a stream runs the app's own extractor, which is the slow one.
	resolveStreamMs: number;
	requestMs: number;
	// How long a host/ping after a timed out request may take before the app
	// counts as hung rather than busy.
	pingMs: number;
	cpuSampleMs: number;
	cpuWindowMs: number;
	// Share of its vCPUs an app may use, averaged over cpuWindowMs, while the
	// host isn't asking it for anything.
	cpuLimit: number;
	// Starting up isn't idling: until the app first publishes something, or
	// for this long, its CPU use doesn't count.
	startupGraceMs: number;
};

/**
 * Keeps this module to the protocol alone. Booting the sandbox and publishing
 * updates are wired in by manager.ts (and by the sandbox e2e test).
 */
export type LoadAppOptions = {
	manifest: AppManifest;
	granted: readonly PermissionKey[];
	// Boots the sandbox and wires its streams to the given handlers.
	start: (handlers: SandboxHandlers) => Promise<RunningSandbox>;
	// Lets a caller (manager.ts) push changes onto a real GraphQL subscription
	// instead of the frontend having to poll for them.
	onUpdate?: (kind: AppUpdateKind, screenId?: string) => void;
	// The process ended without being asked to (a crash, an OOM kill).
	onCrash?: (code: number | null) => void;
	// The watchdog killed it. Not followed by onCrash.
	onForcedStop?: (reason: ForcedStopReason) => void;
	// Already checked to be https and throttled.
	onOpenOnPhone?: (url: string) => void;
	// New messages of an open chat, already validated and sanitized.
	onChat?: (sessionId: string, batch: ChatBatch) => void;
	// What the CPU watchdog measures against.
	cpus?: number;
	// Overridable so tests don't have to wait out real minutes.
	watchdog?: Partial<WatchdogSettings>;
};

// A hung request or a sustained CPU burn with nothing asked of the app gets it
// killed, so an app can't sit in the background mining or spinning. A minute
// at 80% is far past any legitimate background work like refreshing a feed.
const DEFAULT_WATCHDOG: WatchdogSettings = {
	...HOST_TIMEOUTS,
	cpuSampleMs: 5_000,
	cpuWindowMs: 60_000,
	cpuLimit: 0.8,
	// A Pi takes a while to start a Node app and fetch its first content.
	startupGraceMs: 120_000
};
// How long a shutdown notification gets before the sandbox is killed anyway.
const SHUTDOWN_GRACE_MS = 2_000;
// Per log line, see createStderrLogger.
const MAX_LOG_LINE = 2_000;
// The limits an app runs into (screens, message size, rates, timeouts) are part
// of the contract and live in @pivi/sdk/limits, so `pivi-app dev` applies them too.

/** Whether the app takes part in `message`, by the SDK's table of which feature each method needs. */
function supportsFor(manifest: AppManifest) {
	return (message: { method: string }) => supportsMethod(manifest.features, message);
}

/**
 * Same rule for the app's own requests and the host's, so an app can't use the
 * host to reach a domain it was never allowed to. Plain http is only accepted
 * in development, where a local test server rarely has a certificate. In
 * production it would let anyone on the path tamper with what the host fetches.
 */
export function urlAllowed(
	manifest: AppManifest,
	granted: readonly PermissionKey[],
	rawUrl: string,
	allowHttp = dev
): boolean {
	if (!granted.includes('network') || !manifest.network) return false;
	try {
		const url = new URL(rawUrl);
		return (
			(url.protocol === 'https:' || (allowHttp && url.protocol === 'http:')) &&
			domainsAllow(manifest.network.domains, url.hostname)
		);
	} catch {
		return false;
	}
}

/** A request or the ready handshake ran out of time, which gets the app killed. */
class AppTimeoutError extends Error {}

// Cancels the request on the app's side too, so it can stop the work.
async function requestWithTimeout<P, R>(
	connection: MessageConnection,
	type: RequestType<P, R, void>,
	params: P,
	timeoutMs: number
): Promise<unknown> {
	const cancellation = new CancellationTokenSource();
	let timer: ReturnType<typeof setTimeout> | undefined;
	const timeout = new Promise<never>((_, reject) => {
		timer = setTimeout(() => {
			cancellation.cancel();
			reject(new AppTimeoutError(`${type.method} timed out after ${timeoutMs}ms`));
		}, timeoutMs);
	});
	try {
		// Same cast as #lib/rpc's: `RequestParam<P>` can't resolve against a generic P.
		const request = connection.sendRequest(type, params as RequestParam<P>, cancellation.token);
		return await Promise.race([request, timeout]);
	} finally {
		clearTimeout(timer);
		cancellation.dispose();
	}
}

// stderr is the app's log. Line-buffered, and each line capped, so a
// misbehaving app can't flood the host's own log.
function createStderrLogger(appId: string) {
	const splitter = new LineSplitter(MAX_LOG_LINE * 4);
	return (chunk: Uint8Array) => {
		try {
			for (const line of splitter.push(chunk)) {
				console.error(`[app:${appId}] ${line.slice(0, MAX_LOG_LINE)}`);
			}
		} catch {
			console.error(`[app:${appId}] (log line too long, dropped)`);
		}
	};
}

// Latest accepted publish per kind, served to the UI without asking the app.
type PublishedState = {
	dashboard?: DashboardContribution;
	// Open chats by session id: how many players show it, and the latest lines.
	chats: Map<string, { refs: number; messages: ChatMessage[] }>;
	// Open game streams by session id: how many players render it, and the
	// last frame's sequence number, so a late frame can be dropped instead of
	// rendered out of order.
	gameStreams: Map<string, { refs: number; lastSeq: number }>;
	screens: Map<string, AppScreen>;
	// Serialized size per screen id, for MAX_SCREEN_BYTES.
	screenBytes: Map<string, number>;
};

function totalBytes(sizes: Map<string, number>): number {
	let total = 0;
	for (const size of sizes.values()) total += size;
	return total;
}

// The app's inbound side. Each handler validates first and ignores what fails,
// since the app is untrusted and a bad message must not take the host down.
function wireNotifications(
	connection: MessageConnection,
	options: LoadAppOptions,
	published: PublishedState,
	onReady: (protocol: number) => void
) {
	const { manifest, granted, onUpdate, onOpenOnPhone } = options;
	const supports = supportsFor(manifest);
	const allows = (url: string) => urlAllowed(manifest, granted, url);
	const drop = (what: string) =>
		console.warn(`[app:${manifest.id}] ignored ${what}: not declared in its manifest`);

	connection.onNotification(readyNotification, (raw) => {
		const parsed = readyParamsSchema.safeParse(raw);
		if (parsed.success) onReady(parsed.data.protocol);
	});

	connection.onNotification(publishDashboardNotification, (raw) => {
		if (!supports(publishDashboardNotification)) return drop('a dashboard');
		const parsed = dashboardContributionSchema.safeParse(raw);
		if (!parsed.success) return;
		published.dashboard = sanitizeDashboard(parsed.data, allows);
		onUpdate?.('dashboard');
	});

	connection.onNotification(publishScreenNotification, (raw) => {
		if (!supports(publishScreenNotification)) return drop('a screen');
		const parsed = appScreenSchema.safeParse(raw);
		if (!parsed.success) return;
		const screen = sanitizeScreen(parsed.data, allows);
		if (!screen) return void console.warn(`[app:${manifest.id}] ignored an oversized screen`);
		const isNew = !published.screens.has(screen.screenId);
		if (isNew && published.screens.size >= MAX_SCREENS) {
			return void console.warn(
				`[app:${manifest.id}] ignored a screen past the ${MAX_SCREENS} limit`
			);
		}
		const bytes = JSON.stringify(screen).length;
		const others =
			totalBytes(published.screenBytes) - (published.screenBytes.get(screen.screenId) ?? 0);
		if (others + bytes > MAX_SCREEN_BYTES) {
			return void console.warn(
				`[app:${manifest.id}] ignored a screen past the ${MAX_SCREEN_BYTES} byte budget`
			);
		}
		published.screens.set(screen.screenId, screen);
		published.screenBytes.set(screen.screenId, bytes);
		onUpdate?.('screen', screen.screenId);
	});

	connection.onNotification(chatMessagesNotification, (raw) => {
		if (!supports(chatMessagesNotification)) return drop('chat messages');
		const parsed = chatMessagesParamsSchema.safeParse(raw);
		if (!parsed.success) return;
		const chat = published.chats.get(parsed.data.sessionId);
		if (!chat) return;
		const batch: ChatBatch = {
			messages: sanitizeChat(parsed.data.messages.slice(-CHAT_BACKLOG), allows),
			removed: parsed.data.removed
		};
		chat.messages = applyChatBatch(chat.messages, batch, CHAT_BACKLOG);
		options.onChat?.(parsed.data.sessionId, batch);
	});

	connection.onNotification(gameStreamFrameNotification, (raw) => {
		if (!supports(gameStreamFrameNotification)) return drop('a game stream frame');
		const parsed = gameStreamFrameParamsSchema.safeParse(raw);
		if (!parsed.success) return;
		const open = published.gameStreams.get(parsed.data.sessionId);
		if (!open) return;
		// A frame that arrives late (a retransmit, a slow app) must not render
		// after a newer one.
		if (parsed.data.seq <= open.lastSeq) return;
		open.lastSeq = parsed.data.seq;
		const frame: GameStreamFrame = parsed.data;
		void gameStreamPubSub.publish(gameStreamEventKey(manifest.id, frame.sessionId), frame);
	});

	let lastOpenOnPhone = -Infinity;
	connection.onNotification(openOnPhoneNotification, (raw) => {
		if (!supports(openOnPhoneNotification)) return drop('a link for the phone');
		const parsed = openOnPhoneParamsSchema.safeParse(raw);
		if (!parsed.success || !isPhoneSafeUrl(parsed.data.url)) return;
		const now = Date.now();
		if (now - lastOpenOnPhone < OPEN_ON_PHONE_INTERVAL_MS) {
			return void console.warn(`[app:${manifest.id}] ignored a link for the phone sent too soon`);
		}
		lastOpenOnPhone = now;
		onOpenOnPhone?.(parsed.data.url);
	});
}

/**
 * Called by manager.ts to start an app. Resolves only once it is ready and
 * speaks its manifest's protocol, and stops the sandbox otherwise, so callers
 * never get a half-started app.
 */
export async function loadApp(options: LoadAppOptions): Promise<AppInstance> {
	const { manifest, granted } = options;
	const supports = supportsFor(manifest);
	const watchdog = { ...DEFAULT_WATCHDOG, ...options.watchdog };
	// Checked again here, not just at install: an app installed under an older
	// host can't even say `ready` in a protocol this one speaks, so it would
	// otherwise boot a VM only to time out.
	if (!SUPPORTED_PROTOCOLS.includes(manifest.protocol)) {
		throw new Error(`${manifest.id} speaks app protocol ${manifest.protocol}; update it`);
	}
	const published: PublishedState = {
		screens: new Map(),
		screenBytes: new Map(),
		chats: new Map(),
		gameStreams: new Map()
	};

	const reader = new PushMessageReader();

	let disposing = false;
	let readySettled = false;
	let resolveReady!: (protocol: number) => void;
	let rejectReady!: (error: Error) => void;
	const ready = new Promise<number>((resolve, reject) => {
		resolveReady = resolve;
		rejectReady = reject;
	});
	// A rejection nobody awaits yet (the sandbox dying before loadApp reaches
	// `await ready`) must not surface as an unhandled one.
	ready.catch(() => {});

	let markExited!: () => void;
	const exited = new Promise<void>((resolve) => (markExited = resolve));

	const logStderr = createStderrLogger(manifest.id);
	const splitter = new LineSplitter(MAX_MESSAGE_BYTES);

	// A stream of tiny valid messages stays under the size cap but still makes
	// the host parse and dispatch without end, so a runaway rate stops the app.
	let windowStart = Date.now();
	let windowCount = 0;
	const overRate = () => {
		const now = Date.now();
		if (now - windowStart >= 1000) {
			windowStart = now;
			windowCount = 0;
		}
		return ++windowCount > MAX_MESSAGES_PER_SECOND;
	};

	const sandbox: RunningSandbox = await options.start({
		onStdout(chunk) {
			try {
				for (const line of splitter.push(chunk)) {
					if (overRate()) {
						console.error(`[app:${manifest.id}] sending too many messages; stopping it`);
						void sandbox.stop();
						return;
					}
					try {
						reader.push(JSON.parse(line));
					} catch {
						console.warn(`[app:${manifest.id}] dropped an unparsable protocol line`);
					}
				}
			} catch {
				// The splitter throws when a line exceeds its cap, which is app misbehavior.
				console.error(`[app:${manifest.id}] message too large; stopping it`);
				void sandbox.stop();
			}
		},
		onStderr: logStderr,
		onExit(code) {
			markExited();
			reader.close();
			// Rejects whatever is still pending instead of leaving it to hang.
			try {
				connection.dispose();
			} catch {
				// Already disposed by a forced stop.
			}
			if (!readySettled) rejectReady(new Error(`App exited before it was ready (${code})`));
			if (!disposing) options.onCrash?.(code);
		}
	});

	// Write failures are ignored since a dead sandbox is reported through onExit.
	const writer = new SinkMessageWriter((message) => {
		sandbox.write(encodeMessage(message)).catch(() => {});
	});

	ensureRal();
	const connection = createMessageConnection(reader, writer);
	wireNotifications(connection, options, published, (protocol) => {
		readySettled = true;
		resolveReady(protocol);
	});
	connection.listen();

	let inFlight = 0;
	let cpuWatch: ReturnType<typeof setInterval> | undefined;

	// No shutdown notification or grace period, the app has had its chance.
	async function forceStop(reason: ForcedStopReason) {
		if (disposing) return;
		disposing = true;
		clearInterval(cpuWatch);
		const why = reason === 'cpu' ? 'kept using too much CPU' : 'stopped responding';
		console.error(`[app:${manifest.id}] ${why}, killing it`);
		connection.dispose();
		await sandbox.kill().catch(() => {});
		options.onForcedStop?.(reason);
	}

	// Any answer counts, even an error for a method the app doesn't know, since
	// all it has to show is a message loop that still runs.
	async function answersPing(): Promise<boolean> {
		let timer: ReturnType<typeof setTimeout> | undefined;
		const timedOut = new Promise<false>((resolve) => {
			timer = setTimeout(() => resolve(false), watchdog.pingMs);
		});
		try {
			const answered = connection.sendRequest(pingRequest).then(
				() => true,
				() => true
			);
			return await Promise.race([answered, timedOut]);
		} finally {
			clearTimeout(timer);
		}
	}

	// A timed out request alone only fails that request, an app working through
	// a queue is slow, not hung. Only one that can't even answer a ping is killed.
	async function stopIfHung() {
		if (!(await answersPing())) await forceStop('unresponsive');
	}

	// Every host request goes through here, so a hang gets the app killed and the
	// CPU watchdog knows when the app is busy because the host asked.
	async function request<P, R>(
		type: RequestType<P, R, void>,
		params: P,
		timeoutMs: number
	): Promise<unknown> {
		inFlight++;
		try {
			return await requestWithTimeout(connection, type, params, timeoutMs);
		} catch (error) {
			if (error instanceof AppTimeoutError && !disposing) {
				// A closed connection throws here, which would otherwise be an
				// unhandled rejection that takes the server down.
				stopIfHung().catch(() => {});
			}
			throw error;
		} finally {
			inFlight--;
		}
	}

	// Averages over a sliding window of vCPU time samples. Any request in flight
	// restarts the window, since that work is the host's doing, and so does
	// the app's startup.
	function watchCpu() {
		const share = (options.cpus ?? 1) * 1e6;
		const activatedAt = Date.now();
		const starting = () =>
			!published.dashboard &&
			published.screens.size === 0 &&
			Date.now() - activatedAt < watchdog.startupGraceMs;
		let samples: { at: number; cpuNs: number }[] = [];
		cpuWatch = setInterval(async () => {
			const cpuNs = await sandbox.cpuTimeNs();
			if (cpuNs === undefined || disposing) return;
			const at = Date.now();
			if (inFlight > 0 || starting()) {
				samples = [{ at, cpuNs }];
				return;
			}
			samples = [
				...samples.filter((sample) => at - sample.at <= watchdog.cpuWindowMs),
				{ at, cpuNs }
			];
			const oldest = samples[0];
			if (at - oldest.at < watchdog.cpuWindowMs - watchdog.cpuSampleMs) return;
			if ((cpuNs - oldest.cpuNs) / ((at - oldest.at) * share) > watchdog.cpuLimit) {
				void forceStop('cpu');
			}
		}, watchdog.cpuSampleMs);
		cpuWatch.unref?.();
	}

	const timeout = setTimeout(
		() => rejectReady(new AppTimeoutError('App never became ready')),
		watchdog.readyMs
	);
	try {
		const protocol = await ready;
		if (!SUPPORTED_PROTOCOLS.includes(protocol) || protocol !== manifest.protocol) {
			throw new Error(`App speaks protocol ${protocol}, its manifest says ${manifest.protocol}`);
		}
	} catch (error) {
		if (error instanceof AppTimeoutError) {
			await forceStop('unresponsive');
			throw error;
		}
		disposing = true;
		connection.dispose();
		await sandbox.stop().catch(() => {});
		throw error;
	} finally {
		clearTimeout(timeout);
	}

	// Only now, so the app doesn't act on a locale before it has been vetted.
	connection.sendNotification(activateNotification, { locale: getHostLocale() });
	watchCpu();

	return {
		manifest,
		getDashboard: () => published.dashboard,
		getScreen: (screenId) => published.screens.get(screenId),
		allowsUrl: (url) => urlAllowed(manifest, granted, url),

		setLocale(locale) {
			connection.sendNotification(localeNotification, { locale });
		},

		refreshDashboard() {
			if (supports(refreshDashboardNotification)) {
				connection.sendNotification(refreshDashboardNotification);
			}
		},

		sendUiEvent(event) {
			if (supports(uiEventNotification)) connection.sendNotification(uiEventNotification, event);
		},

		sendInputEvents(params) {
			if (supports(inputEventsNotification)) {
				connection.sendNotification(inputEventsNotification, params);
			}
		},

		async resolveStream(sessionId, { maxHeight, codecs } = {}) {
			if (!supports(resolveStreamRequest)) throw new Error('This app cannot play media');
			const stream = resolvedStreamSchema.parse(
				await request(
					resolveStreamRequest,
					{ sessionId, maxHeight, codecs },
					watchdog.resolveStreamMs
				)
			);
			// A stream is playable or a game stream, never both and never
			// neither: anything else fails here rather than in the player.
			if ((stream.videoUrl ? 1 : 0) + (stream.gameStream ? 1 : 0) !== 1) {
				throw new Error('This app resolved neither a stream nor a game stream');
			}
			return stream;
		},

		async resolveSkipSegments(sessionId) {
			if (!supports(resolveSkipSegmentsRequest)) return [];
			try {
				const result = await request(resolveSkipSegmentsRequest, { sessionId }, watchdog.requestMs);
				return resolveSkipSegmentsResultSchema.parse(result).segments;
			} catch {
				// A failing or malformed answer is treated as nothing to report.
				return [];
			}
		},

		async resolveNext(sessionId, context) {
			if (!supports(resolveNextRequest)) return undefined;
			try {
				const result = await request(
					resolveNextRequest,
					{ sessionId, context },
					watchdog.requestMs
				);
				return resolveNextResultSchema.parse(result).sessionId;
			} catch {
				// Apps that don't sequence playback answer with an error. One that
				// never answers at all was killed by request() by now.
				return undefined;
			}
		},

		async resolveLiveStatus(sessionId) {
			if (!supports(resolveLiveStatusRequest)) return {};
			try {
				const result = await request(resolveLiveStatusRequest, { sessionId }, watchdog.requestMs);
				return resolveLiveStatusResultSchema.parse(result);
			} catch {
				// Apps without live streams answer with an error, which is just nothing to show.
				return {};
			}
		},

		openChat(sessionId) {
			if (!supports(openChatNotification)) return () => {};
			const chat = published.chats.get(sessionId) ?? { refs: 0, messages: [] };
			published.chats.set(sessionId, chat);
			if (chat.refs++ === 0) connection.sendNotification(openChatNotification, { sessionId });
			let closed = false;
			return () => {
				if (closed) return;
				closed = true;
				if (--chat.refs > 0) return;
				published.chats.delete(sessionId);
				if (!disposing) connection.sendNotification(closeChatNotification, { sessionId });
			};
		},

		openGameStream(sessionId) {
			if (!supports(openGameStreamNotification)) return () => {};
			const gameStream = published.gameStreams.get(sessionId) ?? { refs: 0, lastSeq: -1 };
			published.gameStreams.set(sessionId, gameStream);
			if (gameStream.refs++ === 0) {
				connection.sendNotification(openGameStreamNotification, { sessionId });
			}
			let closed = false;
			return () => {
				if (closed) return;
				closed = true;
				if (--gameStream.refs > 0) return;
				published.gameStreams.delete(sessionId);
				if (!disposing) connection.sendNotification(closeGameStreamNotification, { sessionId });
			};
		},

		chatBacklog: (sessionId) => published.chats.get(sessionId)?.messages ?? [],

		async dispose() {
			if (disposing) return;
			disposing = true;
			clearInterval(cpuWatch);
			connection.sendNotification(shutdownNotification);
			// Give it a moment to leave on its own before the sandbox is torn down.
			await Promise.race([
				exited,
				new Promise((resolve) => setTimeout(resolve, SHUTDOWN_GRACE_MS))
			]);
			connection.dispose();
			await sandbox.stop().catch(() => {});
		}
	};
}
