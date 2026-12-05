// Keys on the app pubsub (pubsub.ts) that aren't tied to one app.
import { createPubSub } from 'graphql-yoga';
import type { ChatBatch, GameStreamFrame } from '@pivi/sdk/protocol';
import type { ForcedStopReason } from './runtime';
import { appPubSub } from './pubsub';

/**
 * The home screen shows every app's dashboard at once, so its subscription
 * (handlers/apps.ts) listens to this one key instead of one per app.
 */
export const ANY_DASHBOARD_EVENT = 'apps:dashboard';
/** Drives the home screen's app tiles, which change on install, removal or an update. */
export const APP_LIST_EVENT = 'apps:list';

/**
 * Keeps the app management screens live (handlers/appManagement.ts) while an
 * install, preview or error is in progress.
 */
export const APP_MANAGEMENT_EVENT = 'apps:management';

/**
 * Call after anything changes the installed set. Dashboards are told too, since
 * a new or re-enabled app only starts once they're asked for again, and a
 * removed one needs its cards dropped.
 */
export function announceAppListChanged(): void {
	appPubSub.publish(APP_LIST_EVENT);
	appPubSub.publish(ANY_DASHBOARD_EVENT);
}

/** One app the watchdog killed, for the TV's error toast. */
export type AppForcedStop = { appId: string; appName: string; reason: ForcedStopReason };

/**
 * Separate from appPubSub because these carry a payload: the toast is about
 * one moment, so there is no state for a resolver to read back afterwards.
 */
export const forcedStopPubSub = createPubSub<{ 'apps:forcedStop': [AppForcedStop] }>();

/**
 * New chat lines per open chat, keyed `${appId}:chat:${sessionId}`. Carries
 * the batch since a subscriber only wants what's new, the backlog it starts
 * from comes from the app instance (handlers/playback.ts).
 */
export const chatPubSub = createPubSub<Record<string, [ChatBatch]>>();

/** The chatPubSub key for one session's chat. */
export const chatEventKey = (appId: string, sessionId: string) => `${appId}:chat:${sessionId}`;

/**
 * Frames per open game stream, keyed `${appId}:gamestream:${sessionId}. Carries
 * the frame itself: like chat, a subscriber only wants what arrives while it
 * listens, a game stream has no backlog to replay.
 */
export const gameStreamPubSub = createPubSub<Record<string, [GameStreamFrame]>>();

/** The gameStreamPubSub key for one session's stream. */
export const gameStreamEventKey = (appId: string, sessionId: string) =>
	`${appId}:gamestream:${sessionId}`;
