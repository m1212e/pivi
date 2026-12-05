// The single definition of the host/app JSON-RPC protocol, shared by the host
// runtime and the TypeScript app SDK so neither side can drift. Apps in other
// languages get the same methods as JSON Schema (schema.ts).
//
// Everything in @pivi/sdk is the contract between pivi and its apps, and nothing
// else: it imports only zod, vscode-jsonrpc and itself, never host code, so an
// app can be built from this package alone.
import { NotificationType, NotificationType0, RequestType, RequestType0 } from 'vscode-jsonrpc';

// The message types themselves, so tools typing against the protocol need nothing else.
export type { NotificationType, NotificationType0, RequestType, RequestType0 };
import { z } from 'zod';
import { dashboardContributionSchema } from './dashboard';
import {
	idSchema,
	MAX_GAMEPAD_AXES,
	MAX_GAME_STREAM_FRAME_BYTES,
	MAX_GAMEPAD_BUTTONS,
	MAX_INPUT_EVENTS_PER_BATCH,
	MAX_LIST_ITEMS,
	textSchema,
	tokenSchema,
	urlSchema
} from './limits';
import { localeSchema } from './locale';
import { appScreenSchema, uiEventSchema } from './ui';

// App -> host

/** Sent by apps in `app/ready` and declared in their manifest. */
export const PROTOCOL_VERSION = 2;
/** Checked by the registry at install and the runtime at start, so an incompatible app is refused instead of failing oddly. */
export const SUPPORTED_PROTOCOLS: readonly number[] = [PROTOCOL_VERSION];

/**
 * The app's first message, telling the host it can take requests. Only the
 * protocol version, since what the app may do comes from its approved
 * manifest, never from the running app.
 */
export const readyParamsSchema = z.object({ protocol: z.number().int().positive() });
export const readyNotification = new NotificationType<z.infer<typeof readyParamsSchema>>(
	'app/ready'
);

/** How an app fills its part of the home dashboard. Replaces its previous cards. */
export const publishDashboardNotification = new NotificationType<
	z.infer<typeof dashboardContributionSchema>
>('app/publishDashboard');

/** How an app shows its own pages (ui.ts). Replaces the screen with the same id. */
export const publishScreenNotification = new NotificationType<z.infer<typeof appScreenSchema>>(
	'app/publishScreen'
);

/**
 * Asks the paired phone to open a link without the user pressing an
 * `openOnPhone` button first, e.g. as soon as a sign-in code is shown. The
 * phone still asks before opening it. Must be https, and the host drops
 * repeats sent too quickly.
 */
export const openOnPhoneParamsSchema = z.object({ url: urlSchema });
export const openOnPhoneNotification = new NotificationType<
	z.infer<typeof openOnPhoneParamsSchema>
>('app/openOnPhone');

// The container each track is packaged in. It has to come from whatever
// resolved the stream, since the codec alone doesn't tell (vp9 comes as both
// mp4 and webm).
const containerSchema = z.enum(['mp4', 'webm']);
// The video side can also be an HLS playlist (`.m3u8`), the format live
// sources serve. It carries its own audio, so it comes without `audioUrl`.
const videoContainerSchema = z.enum(['mp4', 'webm', 'hls']);

// Rides along on ResolvedStream since extractors usually report caption URLs
// with the stream. `url` stays server side and is only fetched through the
// host's subtitle proxy. Only vtt, so the host never converts formats.
// A busy chat runs at dozens of lines a second. Far more than one batch can
// show is dropped by the host anyway.
const MAX_CHAT_BATCH = 100;
// Text runs and emotes of one line. A 500 character Twitch message can't
// split into more than this.
const MAX_CHAT_PARTS = 500;

const subtitleTrackSchema = z.object({
	language: tokenSchema,
	// Falls back to `language` on the client when absent.
	label: textSchema.optional(),
	// Shown in the picker so auto-generated tracks don't read as equally
	// reliable as authored ones.
	kind: z.enum(['caption', 'transcription']),
	url: urlSchema,
	format: z.literal('vtt')
});
/** Used across the player's subtitle picker, the subtitle proxy and the phone remote. */
export type SubtitleTrack = z.infer<typeof subtitleTrackSchema>;

/**
 * Which shared player controls an app wants shown for a stream, so a live
 * stream can drop scrubbing and skip buttons. Every flag is optional and
 * defaults to true, an app that sends none gets the full player. This only
 * hides controls, the stream itself is unaffected.
 */
const playerControlsSchema = z.object({
	// The progress bar and dragging it, also the phone's seek slider.
	seek: z.boolean().optional(),
	// The skip back / forward buttons, also the phone's.
	seekButtons: z.boolean().optional(),
	// The play/pause button, also the phone's.
	playPause: z.boolean().optional(),
	volume: z.boolean().optional(),
	// Hides the subtitle picker even when the stream carries tracks.
	subtitles: z.boolean().optional(),
	// Hides the quality picker even when `qualities` lists tiers.
	quality: z.boolean().optional()
});

// Game input, what an app with the `input` feature receives for a stream that
// asked for it (see `gameInput` on ResolvedStream). One event per gamepad
// snapshot, key press or mouse movement, batched a few dozen times a second.
// The host sends full state snapshots, not deltas: an app that forwards them
// (a game stream, a remote control) can rebuild the whole input state from
// every batch, so a lost one costs nothing.
export const gamepadInputEventSchema = z.object({
	// Which of the connected gamepads this is, the browser's gamepad index.
	// Stable for as long as it stays connected.
	index: z.number().int().nonnegative(),
	// The gamepad's name, as the driver reports it. For the app to tell
	// controllers apart, not a stable identifier across reconnects.
	id: tokenSchema,
	// Button states in the browser's order, true while held. Trailing
	// unpressed buttons may be left off.
	buttons: z.array(z.boolean()).max(MAX_GAMEPAD_BUTTONS),
	// Axis values in the browser's order, -1..1, rounded to 3 decimals.
	axes: z.array(z.number()).max(MAX_GAMEPAD_AXES)
});
/** One gamepad state snapshot. */
export type GamepadInputEvent = z.infer<typeof gamepadInputEventSchema>;

const keyInputEventSchema = z.object({
	// A KeyboardEvent.key value, so 'a', 'ArrowLeft' or 'Escape'.
	key: tokenSchema,
	down: z.boolean()
});

const mouseMoveInputEventSchema = z.object({
	// Pixels, relative to the player's viewport, -1..1 normalized when the
	// pointer device reports no absolute position.
	x: z.number(),
	y: z.number()
});

const mouseButtonInputEventSchema = z.object({
	// 0 is the primary (left) button, 1 middle, 2 secondary (right).
	button: z.number().int().nonnegative(),
	down: z.boolean()
});

const mouseWheelInputEventSchema = z.object({
	// Scroll steps, positive scrolling down.
	delta: z.number()
});

export const inputEventSchema = z.discriminatedUnion('type', [
	z.object({ type: z.literal('gamepad'), ...gamepadInputEventSchema.shape }),
	z.object({ type: z.literal('key'), ...keyInputEventSchema.shape }),
	z.object({ type: z.literal('mouseMove'), ...mouseMoveInputEventSchema.shape }),
	z.object({ type: z.literal('mouseButton'), ...mouseButtonInputEventSchema.shape }),
	z.object({ type: z.literal('mouseWheel'), ...mouseWheelInputEventSchema.shape })
]);
/** Anything an `input` app can receive from the host. */
export type InputEvent = z.infer<typeof inputEventSchema>;

export const inputEventsParamsSchema = z.object({
	sessionId: z.string(),
	// The events since the last batch, in order. Sent whether or not anything
	// changed, an app forwarding full state wants a steady stream.
	events: z.array(inputEventSchema).max(MAX_INPUT_EVENTS_PER_BATCH)
});
/** One batch of input for a session whose stream asked for game input. */
export type InputEventsParams = z.infer<typeof inputEventsParamsSchema>;

/**
 * The generic answer to `app/resolveStream`, so the shared player and the
 * stream proxy never need to know an app's source. Audio is separate because
 * most sources serve video-only plus audio-only, which the proxy remuxes, and
 * `duration` comes from here because a live remux can't report its own.
 *
 * Separate tracks are played through MSE, which needs each file's segment
 * index: an mp4 must carry a `sidx` box and a webm a `Cues` element within its
 * first 2 MiB, as DASH-ready adaptive files do. A single `videoUrl` without
 * `audioUrl` is played as is and has no such requirement.
 *
 * With `videoContainer: 'hls'`, `videoUrl` is an HLS master or media playlist.
 * The host proxies the playlist and everything it references, so every
 * variant playlist and segment must be on a declared domain too. The player
 * picks among the playlist's variants itself: `qualities` should list their
 * heights, and `maxHeight` can be ignored.
 */
// A stream the app pushes frames for itself, instead of pointing at a URL:
// what a game stream needs (see the `gamestream` feature and
// gameStreamFrameNotification). The player then renders the frames itself,
// with none of the buffering a seekable video gets.
export const gameStreamSchema = z.object({
	// A codec string the player can hand its decoder, e.g. 'avc1.640034'.
	codec: tokenSchema,
	width: z.number().int().positive(),
	height: z.number().int().positive(),
	fps: z.number().int().positive()
});
/** What an app sends instead of a videoUrl for a game stream. */
export type GameStream = z.infer<typeof gameStreamSchema>;

export const resolvedStreamSchema = z.object({
	// Exactly one of videoUrl and gameStream, checked by the runtime before
	// anything is cached or played.
	videoUrl: urlSchema.optional(),
	gameStream: gameStreamSchema.optional(),
	audioUrl: urlSchema.optional(),
	vcodec: tokenSchema,
	acodec: tokenSchema.optional(),
	videoContainer: videoContainerSchema,
	audioContainer: containerSchema.optional(),
	title: textSchema,
	// 0 for a live stream, which has no end to measure to.
	duration: z.number(),
	// A stream still being broadcast. The player starts at the live edge and
	// shows a live badge instead of the progress bar. Usually sent with seek
	// controls switched off.
	live: z.boolean().optional(),
	// Video heights the app can serve through `maxHeight`, so the player offers
	// exactly these. Absent or empty for an app without a quality choice, then
	// the player shows no picker and never sends a cap.
	qualities: z.array(z.number().int().positive()).max(MAX_LIST_ITEMS).optional(),
	// Absent (not just empty) for an app that has no subtitle source at
	// all. Same "optional, treated as none" convention resolveSkipSegments
	// uses for an app with no handler registered.
	subtitleTracks: z.array(subtitleTrackSchema).max(MAX_LIST_ITEMS).optional(),
	// Absent means every control is available, see playerControlsSchema.
	controls: playerControlsSchema.optional(),
	// The app can show this stream's chat (the `chat` feature, see
	// chatMessagesNotification). The player then offers a chat toggle.
	chat: z.boolean().optional(),
	// The app receives the viewer's gamepad, keyboard and mouse input for
	// this session while the player shows it (the `input` feature, see
	// inputEventsNotification). The player forwards raw input instead of
	// using it for its own controls, which is what a game stream needs.
	gameInput: z.boolean().optional()
});
export type ResolvedStream = z.infer<typeof resolvedStreamSchema>;

// Which session's game stream, for the open/close notifications below.
export const gameStreamParamsSchema = z.object({ sessionId: z.string() });

// A player started showing a session's game stream (the `gamestream`
// feature): send frames until the matching close. Only the first open and
// the last close reach the app, like the chat messages.
export const openGameStreamNotification = new NotificationType<
	z.infer<typeof gameStreamParamsSchema>
>('host/openGameStream');
/** Nobody renders this session's game stream anymore. */
export const closeGameStreamNotification = new NotificationType<
	z.infer<typeof gameStreamParamsSchema>
>('host/closeGameStream');

// One encoded video frame, base64. Timestamps are the app's, in any monotonic
// unit it likes; the player renders in arrival order, a game stream has no
// reason to buffer. `key` marks a frame a decoder can start from.
export const gameStreamFrameParamsSchema = z.object({
	sessionId: z.string(),
	// Frames of one session, monotonically increasing, so the host can drop a
	// late one instead of rendering it out of order.
	seq: z.number().int().nonnegative(),
	// Per-frame, handed to the decoder. 0 is fine for an app without clocks.
	timestampMs: z.number().nonnegative(),
	key: z.boolean(),
	// The frame, Annex-B for h264/hevc, base64. Capped at a size far above
	// what a 4K keyframe needs.
	data: z.string().max(MAX_GAME_STREAM_FRAME_BYTES)
});
/** One frame of a game stream, see gameStreamFrameNotification. */
export type GameStreamFrame = z.infer<typeof gameStreamFrameParamsSchema>;

/**
 * A frame for a session whose stream resolved with `gameStream`, only taken
 * from apps declaring the `gamestream` feature and only while a player
 * shows the session (host/openGameStream .. host/closeGameStream). Sent at
 * the frame rate, in order, base64.
 */
export const gameStreamFrameNotification = new NotificationType<
	z.infer<typeof gameStreamFrameParamsSchema>
>('app/gameStreamFrame');

/**
 * Input for a session whose stream said `gameInput: true`, only sent to apps
 * declaring the `input` feature. Batches arrive at the player's frame rate
 * while it shows the session, and stop when it doesn't.
 */
export const inputEventsNotification = new NotificationType<
	z.infer<typeof inputEventsParamsSchema>
>('host/inputEvents');

/** Video codec families the player can ask for, see `codecs` on resolveStream. */
export const videoCodecSchema = z.enum(['h264', 'vp9', 'av1', 'hevc']);
export type VideoCodec = z.infer<typeof videoCodecSchema>;

// `maxHeight` lets the viewer cap quality in the player, since always asking
// for the best stream made real-time remuxing choppy in practice.
//
// `codecs` is the viewer's codec preference, most wanted first: what this
// device decodes in hardware, or whatever the viewer picked. Choose the height
// from `maxHeight` exactly as without it, then among the formats of that
// height take the first codec in the list you have, and anything else if none
// match. A weak device decodes 1080p H.264 smoothly and the same video in AV1
// not at all, so this matters as much as the height. Absent means no preference.
export const resolveStreamParamsSchema = z.object({
	sessionId: z.string(),
	maxHeight: z.number().optional(),
	codecs: z.array(videoCodecSchema).max(videoCodecSchema.options.length).optional()
});
/** How the shared player gets something playable for a `session` action, from any app with the `playback` feature. */
export const resolveStreamRequest = new RequestType<
	z.infer<typeof resolveStreamParamsSchema>,
	ResolvedStream,
	void
>('app/resolveStream');

const skipSegmentSchema = z.object({
	startSeconds: z.number(),
	endSeconds: z.number(),
	label: textSchema
});
/**
 * A stretch the player skips automatically (a sponsor segment, an intro).
 * Kept source agnostic, the player only needs a range and a label for its banner.
 */
export type SkipSegment = z.infer<typeof skipSegmentSchema>;

export const resolveSkipSegmentsParamsSchema = z.object({ sessionId: z.string() });
export const resolveSkipSegmentsResultSchema = z.object({
	segments: z.array(skipSegmentSchema).max(MAX_LIST_ITEMS)
});
/** Feeds the player's auto skip. Only sent to apps declaring the `skipSegments` feature. */
export const resolveSkipSegmentsRequest = new RequestType<
	z.infer<typeof resolveSkipSegmentsParamsSchema>,
	z.infer<typeof resolveSkipSegmentsResultSchema>,
	void
>('app/resolveSkipSegments');

// `context` is whatever the app put on the session action. No `sessionId` in
// the answer means there is nothing after this one.
export const resolveNextParamsSchema = z.object({
	sessionId: z.string(),
	context: z.string().optional()
});
export const resolveNextResultSchema = z.object({ sessionId: idSchema.optional() });
/** Lets the player continue a playlist once a session ends, without knowing the app's sequencing. */
export const resolveNextRequest = new RequestType<
	z.infer<typeof resolveNextParamsSchema>,
	z.infer<typeof resolveNextResultSchema>,
	void
>('app/resolveNext');

// What a live stream's player shows next to its live badge. Asked for every
// minute or so while a `live` stream plays. Every field is optional, an app
// with nothing to say answers with an empty object.
export const resolveLiveStatusParamsSchema = z.object({ sessionId: z.string() });
export const resolveLiveStatusResultSchema = z.object({
	viewers: z.number().int().nonnegative().optional()
});
/** Feeds the live badge's viewer count. Only sent for `live` streams of `playback` apps. */
export const resolveLiveStatusRequest = new RequestType<
	z.infer<typeof resolveLiveStatusParamsSchema>,
	z.infer<typeof resolveLiveStatusResultSchema>,
	void
>('app/resolveLiveStatus');

// Live chat. The host opens a session's chat while a player shows it and
// closes it when the last one stops, and the app pushes what arrives in
// between in batches. Rendering is the host's, so messages are plain data:
// text runs and emote images, never markup.
const chatPartSchema = z.discriminatedUnion('type', [
	z.object({ type: z.literal('text'), text: textSchema }),
	// Shown as an inline image, `name` is its alt text. Same domain rules as
	// any other app image, an emote the app may not reach shows as its name.
	z.object({ type: z.literal('emote'), name: tokenSchema, url: urlSchema })
]);
const chatMessageSchema = z.object({
	id: idSchema,
	author: tokenSchema,
	// A stable id for the author, so a removal by author (a timeout, a ban)
	// can find their lines. Without it only removals by message id apply.
	authorId: idSchema.optional(),
	// The author's name color, a plain hex color like the manifest's.
	color: z
		.string()
		.regex(/^#([0-9a-f]{3}|[0-9a-f]{6})$/i)
		.optional(),
	parts: z.array(chatPartSchema).max(MAX_CHAT_PARTS)
});
/** One chat line as the player shows it. */
export type ChatMessage = z.infer<typeof chatMessageSchema>;

// Moderation: lines that must no longer be shown. Applied to the lines of
// earlier batches, the app leaves affected lines out of the batch itself.
const chatRemovalsSchema = z.object({
	// Single messages a moderator deleted.
	ids: z.array(idSchema).max(MAX_CHAT_BATCH).optional(),
	// Everything by these authors (`authorId`), for a timeout or ban.
	authorIds: z.array(idSchema).max(MAX_CHAT_BATCH).optional(),
	// The whole chat was cleared.
	all: z.boolean().optional()
});
/** What a batch takes away from the chat, see chatMessagesParamsSchema. */
export type ChatRemovals = z.infer<typeof chatRemovalsSchema>;

export const chatMessagesParamsSchema = z.object({
	sessionId: idSchema,
	messages: z.array(chatMessageSchema).max(MAX_CHAT_BATCH),
	removed: chatRemovalsSchema.optional()
});
/** One chat update as the host passes it on: removals first, then the new lines. */
export type ChatBatch = Omit<z.infer<typeof chatMessagesParamsSchema>, 'sessionId'>;
/**
 * New chat messages for an open chat, oldest first, and what moderators took
 * away since the last batch (`removed`, applied before the new lines are
 * added). Batch them (a few times a second at most), the host keeps only the
 * latest ones anyway. Only from apps declaring the `chat` feature, and
 * ignored for chats not open.
 */
export const chatMessagesNotification = new NotificationType<
	z.infer<typeof chatMessagesParamsSchema>
>('app/chatMessages');

// Outbound network access isn't an RPC: it's the `network` permission, enforced
// by the sandbox for exactly the manifest's declared domains. Likewise persistent and disposable state are the
// `storage` and `cache` volumes mounted into the container, and logs are just
// the process's stderr.

// Host -> app

// The user's locale (see locale.ts), so an app shows its own text and asks its
// backend for results in the language the person reads.
export const activateParamsSchema = z.object({ locale: localeSchema });
/** What host/activate and host/locale carry. */
export type LocaleParams = z.output<typeof activateParamsSchema>;
/** Tells a ready app it may start publishing, along with the host's locale. */
export const activateNotification = new NotificationType<z.infer<typeof activateParamsSchema>>(
	'host/activate'
);

/** The only way user input on a published screen reaches the app, since it has no DOM access. */
export const uiEventNotification = new NotificationType<z.infer<typeof uiEventSchema>>(
	'host/uiEvent'
);

/**
 * The user's locale changed: they picked another language in pivi, or the TV's
 * language became known only after the app started. Same params as activate.
 */
export const localeNotification = new NotificationType<z.infer<typeof activateParamsSchema>>(
	'host/locale'
);

/**
 * Sent when the home screen is opened, so the cards there aren't whatever the
 * app published at boot. Answered with a new `app/publishDashboard`. Only sent
 * to apps declaring the `dashboard` feature, at most twice a minute.
 */
export const refreshDashboardNotification = new NotificationType0('host/refreshDashboard');

export const chatParamsSchema = z.object({ sessionId: z.string() });
/** A player started showing this session's chat: connect and start sending `app/chatMessages`. */
export const openChatNotification = new NotificationType<z.infer<typeof chatParamsSchema>>(
	'host/openChat'
);
/** Nobody shows this session's chat anymore: disconnect. */
export const closeChatNotification = new NotificationType<z.infer<typeof chatParamsSchema>>(
	'host/closeChat'
);

/** Gives the app a chance to exit cleanly before the host kills it. */
export const shutdownNotification = new NotificationType0('host/shutdown');

/**
 * Sent when a request to the app timed out, to tell a slow app from a hung
 * one. Any answer counts, even an error for an unknown method, so an app only
 * has to keep its message loop running. One that doesn't answer is killed.
 */
export const pingRequest = new RequestType0<null, void>('host/ping');
