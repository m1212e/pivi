// Metadata the shared player page (routes/play) needs that the <video>
// element can't give it, like the duration of a remuxed stream or the codecs
// for MSE (#lib/mse). Raw stream and subtitle URLs never leave the server,
// the routes under routes/api/stream* proxy them.
import { schemaBuilder } from '../rumble';
import { getApp, holdApp } from '../apps/manager';
import { resolveStreamCached } from '../apps/streamCache';
import { knownCodecs } from '../apps/trackResolution';
import { resolveSkipSegmentsCached } from '../apps/skipSegmentsCache';
import { chatEventKey, chatPubSub } from '../apps/events';
import { releaseWhenDone } from '../apps/usage';
import type { ChatBatch, ChatMessage } from '@pivi/sdk/protocol';
import { markAppUsed } from '../apps/appUsage';

// Lets the player offer a subtitle menu. Without `url`, the player fetches a
// track through routes/api/stream-subtitle by its language.
type AppSubtitleTrack = {
	language: string;
	label: string | null;
	kind: 'caption' | 'transcription';
};

function toGraphqlSubtitleTracks(
	tracks: { language: string; label?: string; kind: 'caption' | 'transcription' }[] | undefined
): AppSubtitleTrack[] {
	return (tracks ?? []).map(({ language, label, kind }) => ({
		language,
		label: label ?? null,
		kind
	}));
}

type ResolvedStream = Awaited<ReturnType<typeof resolveStreamCached>>;

// Which player controls an app leaves on, see @pivi/sdk/protocol's
// playerControlsSchema. Every flag it doesn't mention is on.
function controlFlags(stream: ResolvedStream) {
	const control = (key: keyof NonNullable<ResolvedStream['controls']>) =>
		stream.controls?.[key] ?? true;
	return {
		controlSeek: control('seek'),
		controlSeekButtons: control('seekButtons'),
		controlPlayPause: control('playPause'),
		controlVolume: control('volume'),
		controlSubtitles: control('subtitles'),
		controlQuality: control('quality')
	};
}

// What the stream itself says, with the feature gates the host owns: only
// an app that can deliver chat or take input gets to say so here.
// A stream flag the host gates on a manifest feature: only an app that can
// deliver it gets to say so, whatever the stream claims.
function gated(features: readonly string[], feature: string, value: boolean | undefined): boolean {
	return features.includes(feature) && (value ?? false);
}

// The game stream's shape, flattened into nullable fields for the generated
// client: only an app with the feature may push frames at all.
function gameStreamField<T>(
	gameStream: ResolvedStream['gameStream'],
	pick: (stream: NonNullable<ResolvedStream['gameStream']>) => T
): T | null {
	return gameStream ? pick(gameStream) : null;
}

function gameStreamFields(stream: ResolvedStream, features: readonly string[]) {
	// Without the feature nothing of the sort is published, whatever the
	// stream claims.
	const gameStream = features.includes('gamestream') ? stream.gameStream : undefined;
	return {
		gameStreamCodec: gameStreamField(gameStream, (entry) => entry.codec),
		gameStreamWidth: gameStreamField(gameStream, (entry) => entry.width),
		gameStreamHeight: gameStreamField(gameStream, (entry) => entry.height),
		gameStreamFps: gameStreamField(gameStream, (entry) => entry.fps)
	};
}

function streamFlags(stream: ResolvedStream, features: readonly string[]) {
	return {
		live: stream.live ?? false,
		chat: gated(features, 'chat', stream.chat),
		gameInput: gated(features, 'input', stream.gameInput)
	};
}

function toGraphqlPlaybackInfo(stream: ResolvedStream, features: readonly string[]) {
	const { title, duration, audioUrl, vcodec, acodec, videoContainer, audioContainer } = stream;
	return {
		title,
		duration,
		...streamFlags(stream, features),
		direct: !audioUrl,
		vcodec,
		acodec: acodec ?? null,
		videoContainer,
		audioContainer: audioContainer ?? null,
		qualities: stream.qualities ?? [],
		subtitleTracks: toGraphqlSubtitleTracks(stream.subtitleTracks),
		...gameStreamFields(stream, features),
		...controlFlags(stream)
	};
}

const AppSubtitleTrackRef = schemaBuilder
	.objectRef<AppSubtitleTrack>('AppSubtitleTrack')
	.implement({
		fields: (t) => ({
			language: t.exposeString('language'),
			label: t.exposeString('label', { nullable: true }),
			kind: t.exposeString('kind')
		})
	});

// Lets the player autoplay the next entry when a video ends. An object so the
// generated client resolves it to plain data, see handlers/pairing.ts.
const AppNextSessionRef = schemaBuilder
	.objectRef<{ sessionId: string | null }>('AppNextSession')
	.implement({
		fields: (t) => ({ sessionId: t.exposeString('sessionId', { nullable: true }) })
	});

type AppPlaybackInfo = {
	title: string;
	duration: number;
	live: boolean;
	chat: boolean;
	gameInput: boolean;
	direct: boolean;
	vcodec: string;
	acodec: string | null;
	videoContainer: string;
	audioContainer: string | null;
	qualities: number[];
	subtitleTracks: AppSubtitleTrack[];
	controlSeek: boolean;
	controlSeekButtons: boolean;
	controlPlayPause: boolean;
	controlVolume: boolean;
	controlSubtitles: boolean;
	controlQuality: boolean;
	// A frame-pushed game stream instead of a video URL, see
	// routes/api/gamestream. All four are null for a regular stream.
	gameStreamCodec: string | null;
	gameStreamWidth: number | null;
	gameStreamHeight: number | null;
	gameStreamFps: number | null;
};

const AppPlaybackInfoRef = schemaBuilder.objectRef<AppPlaybackInfo>('AppPlaybackInfo').implement({
	fields: (t) => ({
		title: t.exposeString('title'),
		duration: t.exposeFloat('duration'),
		// Still broadcasting: the player starts at the live edge and has no end to show.
		live: t.exposeBoolean('live'),
		// The player offers a chat toggle, see the appChat subscription.
		chat: t.exposeBoolean('chat'),
		// The player forwards raw gamepad input while it shows the stream,
		// see routes/api/input and @pivi/sdk/protocol's inputEventsNotification.
		gameInput: t.exposeBoolean('gameInput'),
		// Mirrors the streaming proxy's fast path check (no separate audio
		// URL) so the player can show whether it plays from the source directly.
		direct: t.exposeBoolean('direct'),
		vcodec: t.exposeString('vcodec'),
		acodec: t.exposeString('acodec', { nullable: true }),
		// Not reliably guessable from the codecs (see @pivi/sdk/protocol's containerSchema),
		// so the player gets it from here.
		videoContainer: t.exposeString('videoContainer'),
		audioContainer: t.exposeString('audioContainer', { nullable: true }),
		qualities: t.exposeIntList('qualities'),
		// Which player controls the app allows, see @pivi/sdk/protocol's playerControlsSchema.
		controlSeek: t.exposeBoolean('controlSeek'),
		controlSeekButtons: t.exposeBoolean('controlSeekButtons'),
		controlPlayPause: t.exposeBoolean('controlPlayPause'),
		controlVolume: t.exposeBoolean('controlVolume'),
		controlSubtitles: t.exposeBoolean('controlSubtitles'),
		controlQuality: t.exposeBoolean('controlQuality'),
		// The player renders these itself, see routes/api/gamestream. Null
		// fields mean the stream is a regular one.
		gameStreamCodec: t.exposeString('gameStreamCodec', { nullable: true }),
		gameStreamWidth: t.exposeInt('gameStreamWidth', { nullable: true }),
		gameStreamHeight: t.exposeInt('gameStreamHeight', { nullable: true }),
		gameStreamFps: t.exposeInt('gameStreamFps', { nullable: true }),
		subtitleTracks: t.field({
			type: [AppSubtitleTrackRef],
			resolve: (parent) => parent.subtitleTracks
		})
	})
});

// A stretch the player offers to skip, like a sponsor segment. Mirrors
// @pivi/sdk/protocol's SkipSegment.
type AppSkipSegment = {
	startSeconds: number;
	endSeconds: number;
	label: string;
};

const AppSkipSegmentRef = schemaBuilder.objectRef<AppSkipSegment>('AppSkipSegment').implement({
	fields: (t) => ({
		startSeconds: t.exposeFloat('startSeconds'),
		endSeconds: t.exposeFloat('endSeconds'),
		label: t.exposeString('label')
	})
});

schemaBuilder.queryFields((t) => ({
	appPlaybackInfo: t.field({
		type: AppPlaybackInfoRef,
		args: {
			appId: t.arg.string({ required: true }),
			sessionId: t.arg.string({ required: true }),
			// Kept in step with the streaming proxy's own `?quality=` and
			// `?codecs=` so this hits the same cache entry instead of resolving
			// the stream twice.
			maxHeight: t.arg.int({ required: false }),
			codecs: t.arg.stringList({ required: false })
		},
		resolve: async (_root, args, ctx) => {
			// Playing something of the app counts as opening it, see appUsage.ts.
			if (ctx.user) void markAppUsed(ctx.user.id, args.appId);
			const app = await getApp(args.appId);
			const stream = await resolveStreamCached(args.appId, args.sessionId, app, {
				maxHeight: args.maxHeight ?? undefined,
				codecs: knownCodecs(args.codecs ?? [])
			});
			return toGraphqlPlaybackInfo(stream, app.manifest.features);
		}
	}),
	appNextSession: t.field({
		type: AppNextSessionRef,
		args: {
			appId: t.arg.string({ required: true }),
			sessionId: t.arg.string({ required: true }),
			context: t.arg.string({ required: true })
		},
		resolve: async (_root, args) => {
			const app = await getApp(args.appId);
			return { sessionId: (await app.resolveNext(args.sessionId, args.context)) ?? null };
		}
	}),
	appSkipSegments: t.field({
		type: [AppSkipSegmentRef],
		args: {
			appId: t.arg.string({ required: true }),
			sessionId: t.arg.string({ required: true })
		},
		resolve: async (_root, args) => {
			const app = await getApp(args.appId);
			return resolveSkipSegmentsCached(args.appId, args.sessionId, app);
		}
	})
}));

// The live badge's figures. An object so the generated client resolves it to
// plain data, see AppNextSessionRef.
const AppLiveStatusRef = schemaBuilder
	.objectRef<{ viewers: number | null }>('AppLiveStatus')
	.implement({
		fields: (t) => ({ viewers: t.exposeInt('viewers', { nullable: true }) })
	});

schemaBuilder.queryFields((t) => ({
	appLiveStatus: t.field({
		type: AppLiveStatusRef,
		args: {
			appId: t.arg.string({ required: true }),
			sessionId: t.arg.string({ required: true })
		},
		resolve: async (_root, args) => {
			const app = await getApp(args.appId);
			const status = await app.resolveLiveStatus(args.sessionId);
			return { viewers: status.viewers ?? null };
		}
	})
}));

// One chat batch as JSON, like AppScreenData: the messages are nested data
// (text runs and emotes) the player renders as is, so a GraphQL type per part
// would only repeat @pivi/sdk/protocol's ChatMessage.
const AppChatBatchRef = schemaBuilder
	.objectRef<{ json: string }>('AppChatBatch')
	.implement({ fields: (t) => ({ json: t.exposeString('json') }) });

// The backlog first, then every new batch. Wrapped so the iterator can't
// outlive the subscription: closing it (the player hiding chat or leaving)
// closes the app's chat once nobody else shows it.
function chatEvents(
	backlog: ChatMessage[],
	source: AsyncIterable<ChatBatch>
): AsyncIterable<ChatBatch> {
	const inner = source[Symbol.asyncIterator]();
	let sentBacklog = false;
	return {
		[Symbol.asyncIterator]() {
			return {
				next() {
					if (sentBacklog) return inner.next();
					sentBacklog = true;
					return Promise.resolve({ done: false, value: { messages: backlog } });
				},
				async return(value?: unknown) {
					return (await inner.return?.(value)) ?? { done: true, value: undefined };
				}
			};
		}
	};
}

schemaBuilder.subscriptionFields((t) => ({
	appChat: t.field({
		type: AppChatBatchRef,
		args: {
			appId: t.arg.string({ required: true }),
			sessionId: t.arg.string({ required: true })
		},
		subscribe: async (_root, args) => {
			const app = await getApp(args.appId);
			// Subscribed before opening, so nothing sent in between is lost.
			const source = chatPubSub.subscribe(chatEventKey(args.appId, args.sessionId));
			const close = app.openChat(args.sessionId);
			const release = holdApp(args.appId);
			return releaseWhenDone(chatEvents(app.chatBacklog(args.sessionId), source), () => {
				close();
				release();
			});
		},
		resolve: (batch: ChatBatch) => ({ json: JSON.stringify(batch) })
	})
}));
