// The host/app protocol (protocol.ts) as a JSON document, so app authors outside
// TypeScript have something to implement against. It is published
// as app-protocol.schema.json with each release, and inside this package as
// schema/protocol.schema.json.
import { z } from 'zod';
import { dashboardContributionSchema } from './dashboard';
import { appScreenSchema, uiEventSchema } from './ui';
import {
	activateNotification,
	activateParamsSchema,
	chatMessagesNotification,
	chatMessagesParamsSchema,
	chatParamsSchema,
	closeChatNotification,
	openChatNotification,
	resolveLiveStatusParamsSchema,
	resolveLiveStatusRequest,
	resolveLiveStatusResultSchema,
	localeNotification,
	openOnPhoneNotification,
	openOnPhoneParamsSchema,
	publishDashboardNotification,
	pingRequest,
	publishScreenNotification,
	PROTOCOL_VERSION,
	readyNotification,
	readyParamsSchema,
	refreshDashboardNotification,
	resolvedStreamSchema,
	resolveNextParamsSchema,
	resolveNextRequest,
	resolveNextResultSchema,
	resolveSkipSegmentsParamsSchema,
	resolveSkipSegmentsRequest,
	resolveSkipSegmentsResultSchema,
	resolveStreamParamsSchema,
	resolveStreamRequest,
	shutdownNotification,
	uiEventNotification,
	inputEventsNotification,
	inputEventsParamsSchema,
	openGameStreamNotification,
	closeGameStreamNotification,
	gameStreamParamsSchema,
	gameStreamFrameNotification,
	gameStreamFrameParamsSchema
} from './protocol';
import { featureSchema, type Feature } from './manifest';

// One row per protocol method, so the published document can't drift from protocol.ts.
export type MethodSpec = {
	method: string;
	// Who sends it.
	from: 'app' | 'host';
	kind: 'request' | 'notification';
	// The manifest feature that has to be declared for the host to use it.
	feature?: Feature;
	description: string;
	params?: z.ZodType;
	result?: z.ZodType;
};

// Descriptions are written for third party app authors, not for this codebase.
const METHODS: MethodSpec[] = [
	{
		method: readyNotification.method,
		from: 'app',
		kind: 'notification',
		description:
			'First message, sent once the app can receive requests. Nothing else is sent to it before.',
		params: readyParamsSchema
	},
	{
		method: activateNotification.method,
		from: 'host',
		kind: 'notification',
		description: 'Sent once after ready: the app may start publishing.',
		params: activateParamsSchema
	},
	{
		method: localeNotification.method,
		from: 'host',
		kind: 'notification',
		description: 'The host language changed since activate. Same params.',
		params: activateParamsSchema
	},
	{
		method: shutdownNotification.method,
		from: 'host',
		kind: 'notification',
		description: 'The app should exit. It is killed shortly after regardless.'
	},
	{
		method: publishDashboardNotification.method,
		from: 'app',
		kind: 'notification',
		feature: 'dashboard',
		description: 'The cards this app contributes to the home dashboard. Replaces the last set.',
		params: dashboardContributionSchema
	},
	{
		method: refreshDashboardNotification.method,
		from: 'host',
		kind: 'notification',
		feature: 'dashboard',
		description:
			'The home screen was opened. Publish the dashboard again with fresh content if it can go stale.'
	},
	{
		method: publishScreenNotification.method,
		from: 'app',
		kind: 'notification',
		feature: 'screen',
		description: 'A declarative screen. Replaces the last version of the screen with that id.',
		params: appScreenSchema
	},
	{
		method: openOnPhoneNotification.method,
		from: 'app',
		kind: 'notification',
		feature: 'screen',
		description:
			'Ask the paired phone to open an https link, e.g. a sign-in page. The phone asks the user first. Ignored without a connected phone, and when sent more than once every few seconds.',
		params: openOnPhoneParamsSchema
	},
	{
		method: uiEventNotification.method,
		from: 'host',
		kind: 'notification',
		feature: 'screen',
		description: 'The user interacted with a node of a published screen that carried an event id.',
		params: uiEventSchema
	},
	{
		method: pingRequest.method,
		from: 'host',
		kind: 'request',
		description:
			'Sent after another request timed out. Answer right away, any response will do. An app that does not answer is stopped.'
	},
	{
		method: resolveStreamRequest.method,
		from: 'host',
		kind: 'request',
		feature: 'playback',
		description:
			'Resolve a session id to a playable stream. URLs must be on a domain the manifest declares.',
		params: resolveStreamParamsSchema,
		result: resolvedStreamSchema
	},
	{
		method: resolveSkipSegmentsRequest.method,
		from: 'host',
		kind: 'request',
		feature: 'skipSegments',
		description: 'Skippable stretches of a session’s stream.',
		params: resolveSkipSegmentsParamsSchema,
		result: resolveSkipSegmentsResultSchema
	},
	{
		method: resolveNextRequest.method,
		from: 'host',
		kind: 'request',
		feature: 'playback',
		description:
			'The session to play after this one ended, from the context its action carried. Optional, answer with no sessionId when there is none.',
		params: resolveNextParamsSchema,
		result: resolveNextResultSchema
	},
	{
		method: resolveLiveStatusRequest.method,
		from: 'host',
		kind: 'request',
		feature: 'playback',
		description:
			'Current figures for a live session, polled while its player is open. Answer with an empty object when there is nothing to report.',
		params: resolveLiveStatusParamsSchema,
		result: resolveLiveStatusResultSchema
	},
	{
		method: openChatNotification.method,
		from: 'host',
		kind: 'notification',
		feature: 'chat',
		description:
			'A player started showing the chat of a session whose stream had `chat: true`. Start sending app/chatMessages for it.',
		params: chatParamsSchema
	},
	{
		method: closeChatNotification.method,
		from: 'host',
		kind: 'notification',
		feature: 'chat',
		description: 'Nobody shows this session’s chat anymore. Stop sending messages for it.',
		params: chatParamsSchema
	},
	{
		method: chatMessagesNotification.method,
		from: 'app',
		kind: 'notification',
		feature: 'chat',
		description:
			'New messages of an open chat, oldest first, batched a few times a second at most, plus what moderators removed since the last batch (applied to earlier lines; leave affected lines out of the batch itself). Ignored for chats that are not open.',
		params: chatMessagesParamsSchema
	},
	{
		method: inputEventsNotification.method,
		from: 'host',
		kind: 'notification',
		feature: 'input',
		description:
			'Input events for a session whose stream said `gameInput: true`, while a player shows it. Batches arrive at the player’s frame rate; gamepad events are full state snapshots. Sent whether or not anything changed.',
		params: inputEventsParamsSchema
	},
	{
		method: openGameStreamNotification.method,
		from: 'host',
		kind: 'notification',
		feature: 'gamestream',
		description:
			'A player started rendering a session whose stream resolved with `gameStream`. Start sending app/gameStreamFrame for it.',
		params: gameStreamParamsSchema
	},
	{
		method: closeGameStreamNotification.method,
		from: 'host',
		kind: 'notification',
		feature: 'gamestream',
		description: 'Nobody renders this session’s game stream anymore. Stop sending frames.',
		params: gameStreamParamsSchema
	},
	{
		method: gameStreamFrameNotification.method,
		from: 'app',
		kind: 'notification',
		feature: 'gamestream',
		description:
			'One encoded video frame, base64 Annex-B, sent at the frame rate and in order while the session’s game stream is open. Ignored for sessions that are not open.',
		params: gameStreamFrameParamsSchema
	}
];

/** Every protocol method with its direction, feature gate and zod schemas, for tooling that speaks the protocol (the pivi CLI). */
export const protocolMethods: readonly MethodSpec[] = METHODS;

const byMethod = new Map(METHODS.map((spec) => [spec.method, spec]));

/** The table entry of one message, by the notification or request type that sends it, or by name. */
export function methodSpec(message: { method: string } | string): MethodSpec | undefined {
	return byMethod.get(typeof message === 'string' ? message : message.method);
}

/**
 * Whether an app with these features takes part in `message`: the host only sends a
 * message whose feature the manifest declares, and drops one an app sends without it.
 * The table above is the only place that says which feature a message needs.
 */
export function supportsMethod(features: readonly Feature[], message: { method: string }): boolean {
	const spec = byMethod.get(message.method);
	if (!spec) throw new Error(`${message.method} is not a protocol method`);
	return !spec.feature || features.includes(spec.feature);
}

// Input side of each schema, since that is what the sender has to produce.
// Unrepresentable zod types become `any` instead of failing the release build.
const toSchema = (schema: z.ZodType | undefined) =>
	schema ? z.toJSONSchema(schema, { io: 'input', unrepresentable: 'any' }) : undefined;

/** Used at release time (and by `bun run build` here) to write the published protocol schema. */
export function buildProtocolDocument() {
	return {
		title: 'pivi app protocol',
		protocol: PROTOCOL_VERSION,
		transport:
			'JSON-RPC 2.0 over the container entrypoint’s stdin/stdout, one UTF-8 JSON message per line. stderr is the log stream; nothing else may be written to stdout.',
		features: featureSchema.options,
		methods: METHODS.map(({ params, result, ...method }) => ({
			...method,
			params: toSchema(params),
			result: toSchema(result)
		}))
	};
}
