// The gamepad snapshot shape that goes over the wire (see
// routes/api/input and @pivi/sdk/protocol's inputEventSchema): the browser
// state, rounded and capped exactly the way the app side expects it.
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { gamepadSnapshots } from './gamepads.svelte';

function fakeGamepad(overrides: Partial<Gamepad>): Gamepad {
	return {
		index: 0,
		id: 'Test pad',
		mapping: 'standard',
		connected: true,
		timestamp: 0,
		axes: [],
		buttons: [],
		haptics: [],
		vibrationActuator: undefined,
		...overrides
	} as Gamepad;
}

describe('gamepadSnapshots', () => {
	beforeEach(() => {
		vi.stubGlobal('navigator', { getGamepads: () => [] });
	});

	it('is empty without gamepads', () => {
		expect(gamepadSnapshots()).toEqual([]);
	});

	it('sends full state, with axes rounded to three decimals', () => {
		vi.stubGlobal('navigator', {
			getGamepads: () => [
				fakeGamepad({
					index: 1,
					id: 'Xbox pad',
					buttons: [{ pressed: true } as GamepadButton, { pressed: false } as GamepadButton],
					axes: [0.123456, -0.000049, 1]
				})
			]
		});
		expect(gamepadSnapshots()).toEqual([
			{
				type: 'gamepad',
				index: 1,
				id: 'Xbox pad',
				buttons: [true, false],
				axes: [0.123, -0.0, 1]
			}
		]);
	});

	it('skips empty slots and cuts ids to the protocol limit', () => {
		vi.stubGlobal('navigator', {
			getGamepads: () => [null, fakeGamepad({ index: 2, id: 'x'.repeat(400) })]
		});
		const snapshots = gamepadSnapshots();
		expect(snapshots).toHaveLength(1);
		expect(snapshots[0]!.index).toBe(2);
		expect(snapshots[0]!.id).toHaveLength(256);
	});
});
