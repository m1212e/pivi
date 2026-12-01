// Lets the root layout resolve a session while the stand-in for the player
// shows, so the player itself mounts without waiting.
import { browser } from '$app/env';
import { client } from '#lib/api/rumbleClient/client';
import { browserStorage } from '#lib/storage';
import { startCodecs } from './preferences';
import { screenStartHeight } from './quality';

/**
 * Settles once the server has the session's stream cached, so the player's own
 * lookup (same height, same cache entry) answers right away. Never rejects,
 * a failure is left for the player to show.
 */
export async function warmPlaybackSession(appId: string, sessionId: string): Promise<void> {
	try {
		const maxHeight = screenStartHeight();
		const codecs = await startCodecs(browserStorage(browser), maxHeight);
		await client.query.appPlaybackInfo({
			__args: { appId, sessionId, maxHeight, codecs },
			title: true
		});
	} catch {
		// The player asks again and shows its error screen.
	}
}
