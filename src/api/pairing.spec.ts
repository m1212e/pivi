import { afterEach, describe, expect, it, vi } from 'vitest';
import { pairingTokenId } from '#lib/crypto/pairing';

// Only the in-memory token store is under test, not the TV identity row.
vi.mock('./db', () => ({ db: {} }));

const {
	consumePairingToken,
	createPairingToken,
	pairingTokenFor,
	pairingTokenRefreshIn,
	restorePairingToken,
	PAIRING_TOKEN_REFRESH_MS,
	PAIRING_TOKEN_TTL_MS
} = await import('./pairing');

const isKnown = (token: string) => pairingTokenFor(pairingTokenId(token)) === token;

describe('pairing tokens', () => {
	afterEach(() => {
		vi.useRealTimers();
	});

	it('is found by its id, the only thing a phone sends', () => {
		const token = createPairingToken();
		expect(pairingTokenFor(pairingTokenId(token))).toBe(token);
		expect(pairingTokenFor(token)).toBeUndefined();
	});

	it('can be consumed once', () => {
		const token = createPairingToken();
		expect(consumePairingToken(token)).toMatchObject({ token });
		expect(consumePairingToken(token)).toBeUndefined();
		expect(pairingTokenRefreshIn(token)).toBe(0);
	});

	it('comes back after a failure that was not the phone’s fault', () => {
		const token = createPairingToken();
		restorePairingToken(consumePairingToken(token)!);
		expect(isKnown(token)).toBe(true);
	});

	it('is due for a refresh on schedule but still pairs a while after', () => {
		vi.useFakeTimers();
		const token = createPairingToken();
		expect(pairingTokenRefreshIn(token)).toBe(PAIRING_TOKEN_REFRESH_MS);

		vi.advanceTimersByTime(PAIRING_TOKEN_REFRESH_MS);
		expect(pairingTokenRefreshIn(token)).toBe(0);
		expect(isKnown(token)).toBe(true);

		vi.advanceTimersByTime(PAIRING_TOKEN_TTL_MS);
		expect(isKnown(token)).toBe(false);
	});

	it('keeps only a bounded number of open tokens', () => {
		const first = createPairingToken();
		for (let i = 0; i < 100; i++) createPairingToken();
		expect(isKnown(first)).toBe(false);
	});
});
