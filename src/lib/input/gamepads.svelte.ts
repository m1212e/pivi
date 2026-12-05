// Gamepads on the kiosk's browser: what's connected, a snapshot of their
// current state, and the stream that forwards those snapshots to an app
// (see routes/api/input and @pivi/sdk/protocol's inputEventsNotification).
//
// The browser is the only place input hardware shows up: gamepads arrive
// through the Gamepad API whether they are plugged in, have a USB dongle or
// were paired over Bluetooth (see the Controllers settings section), and
// each button press only becomes visible by polling. All polling is driven
// by the callers -- the settings page while it is open, the player while a
// game stream session plays -- so nothing runs the rest of the time.

/** A connected gamepad as the settings page shows it. */
export type GamepadInfo = {
	/** The browser's gamepad index, stable while it stays connected. */
	index: number;
	/** The driver's name for the device, as the Gamepad API reports it. */
	id: string;
	/** Whether the browser maps it to the standard layout. */
	standard: boolean;
};

/** One gamepad state snapshot as it goes to an app. */
export type GamepadSnapshot = {
	type: 'gamepad';
	index: number;
	id: string;
	buttons: boolean[];
	axes: number[];
};

/**
 * Keeps the list of connected gamepads current. Must be created during
 * component init; the returned object stays alive with its listeners.
 */
export function createGamepadMonitor() {
	// navigator.getGamepads() only reports pads seen after a button press or
	// a gamepadconnected event, which is what both are used for here.
	const gamepads = $state<GamepadInfo[]>([]);

	function rescan() {
		gamepads.splice(
			0,
			gamepads.length,
			...connected()
				.map((pad) => ({
					index: pad.index,
					id: pad.id,
					standard: pad.mapping === 'standard'
				}))
				.sort((a, b) => a.index - b.index)
		);
	}

	function connected(): Gamepad[] {
		if (typeof navigator === 'undefined' || !navigator.getGamepads) return [];
		return [...navigator.getGamepads()].filter((pad): pad is Gamepad => pad !== null);
	}

	$effect(() => {
		window.addEventListener('gamepadconnected', rescan);
		window.addEventListener('gamepaddisconnected', rescan);
		rescan();
		return () => {
			window.removeEventListener('gamepadconnected', rescan);
			window.removeEventListener('gamepaddisconnected', rescan);
		};
	});

	return {
		get gamepads(): GamepadInfo[] {
			return gamepads;
		},
		/** How many buttons are held right now, for the settings page's live display. */
		pressedCount(index: number): number {
			return navigator.getGamepads()[index]?.buttons.filter((button) => button.pressed).length ?? 0;
		},
		/** Plays a short rumble, so a controller can be told from the others. */
		async vibrate(index: number): Promise<boolean> {
			const actuator = navigator.getGamepads()[index]?.vibrationActuator;
			if (!actuator) return false;
			try {
				return (
					(await actuator.playEffect('dual-rumble', {
						duration: 400,
						strongMagnitude: 1,
						weakMagnitude: 0.5
					})) === 'complete'
				);
			} catch {
				return false;
			}
		}
	};
}

/**
 * Full state snapshots of every connected gamepad, rounded the way the
 * protocol's inputEventSchema expects. Gamepads that vanished mid-poll are
 * left out rather than sent empty.
 */
export function gamepadSnapshots(): GamepadSnapshot[] {
	if (typeof navigator === 'undefined' || !navigator.getGamepads) return [];
	const snapshots: GamepadSnapshot[] = [];
	for (const pad of navigator.getGamepads()) {
		if (!pad) continue;
		snapshots.push({
			type: 'gamepad',
			index: pad.index,
			id: pad.id.slice(0, 256),
			// The schema caps both lists, a gamepad can't exceed either.
			buttons: pad.buttons.map((button) => button.pressed),
			axes: pad.axes.map((axis) => Math.round(axis * 1000) / 1000)
		});
	}
	return snapshots;
}

/**
 * Forwards gamepad snapshots to an app while a player shows a game input
 * session: samples at the display's frame rate and hands `send` one batch
 * per tick, empty batches included, so the app always has a current full
 * state to forward. Stops when `send` returns false, and always when the
 * returned function is called.
 */
export function createGamepadStream(deps: {
	send: (events: GamepadSnapshot[]) => boolean | Promise<boolean>;
	/** Sampling below this rate is pointless noise, defaults to every frame. */
	minIntervalMs?: number;
}) {
	const minIntervalMs = deps.minIntervalMs ?? 0;
	let stopped = false;
	let last = 0;
	let running = false;

	async function tick() {
		if (stopped) return;
		if (running) return;
		running = true;
		try {
			const now = performance.now();
			if (now - last >= minIntervalMs) {
				last = now;
				if (!(await deps.send(gamepadSnapshots()))) {
					stopped = true;
					return;
				}
			}
		} finally {
			running = false;
		}
		if (!stopped) requestAnimationFrame(tick);
	}

	requestAnimationFrame(tick);

	return () => {
		stopped = true;
	};
}
