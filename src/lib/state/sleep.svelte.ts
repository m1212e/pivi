// Sleep mode: the TV goes into standby over HDMI-CEC and the shell unmounts
// its page behind a black screen, so nothing keeps animating, polling or
// playing. pivi itself keeps running and stays paired, so the phone can wake
// it, which also turns the TV back on.
import { goto } from '$app/navigation';
import { resolve } from '$app/paths';
import { client } from '#lib/api/rumbleClient/client';
import { ROUTES, isPlayPath } from '#lib/routes';

/** Read by the root layout and the remote bridge, changed only through enterSleep and wake. */
export const sleep = $state({ active: false });

/** Throws only if HDMI-CEC failed, the shell is asleep either way. */
export async function enterSleep(): Promise<void> {
	if (sleep.active) return;
	// Waking up in the middle of a video that kept going would be odd.
	if (isPlayPath(location.pathname)) await goto(resolve(ROUTES.home));
	sleep.active = true;
	await client.mutate.turnOffTv();
}

/** Also turns the TV on, which is what "wake" means from the phone even when the shell was awake. */
export async function wake(): Promise<void> {
	sleep.active = false;
	await client.mutate.turnOnTv();
}
