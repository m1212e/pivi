import { browser } from '$app/env';
import { browserStorage, readItem, writeItem } from '#lib/storage';

// Some TVs cut off a few percent of the picture around the edges (overscan).
// The settings page offers to move everything inward by an artificial border;
// like the other preferences, the choice is remembered per TV browser.
const KEY = 'pivi.overscan';
const MAX_PERCENT = 10;
const storage = browserStorage(browser);

/** Whole percentages only, capped so the border can never swallow the screen. */
function clampPercent(value: number): number {
	if (!Number.isFinite(value)) return 0;
	return Math.min(MAX_PERCENT, Math.max(0, Math.round(value)));
}

const stored = readItem(storage, KEY);
const initial = stored === null ? 0 : clampPercent(Number(stored));

/** Read by the settings page (OverscanSection.svelte). */
export const overscan = $state({ percent: initial });

/** Persists and applies a new border; called by the settings page. */
export function setOverscan(percent: number) {
	overscan.percent = clampPercent(percent);
	writeItem(storage, KEY, overscan.percent === 0 ? null : String(overscan.percent));
}

/** Called by the root layout on every TV page. Pair with clearOverscan. */
export function applyOverscan(percent: number) {
	if (!browser) return;
	// Percentage padding on the body resolves against the viewport, so the
	// border scales with any screen (see layout.css).
	document.documentElement.style.setProperty('--pivi-overscan', percent > 0 ? `${percent}%` : '');
}

/** The root layout calls this on /remote, which is read on the phone. */
export function clearOverscan() {
	if (!browser) return;
	document.documentElement.style.removeProperty('--pivi-overscan');
}
