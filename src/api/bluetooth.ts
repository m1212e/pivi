// Bluetooth through BlueZ's D-Bus API, so game controllers can be paired to
// the box itself: once BlueZ knows them the kiosk's browser sees them as
// gamepads (see #lib/input/gamepads.svelte.ts), whatever transport they use.
//
// Everything degrades to `available: false` when there is no Bluetooth at all
// -- no bluetoothd on the bus, no adapter, an adapter without firmware -- so
// the settings page can say so instead of failing. Like wifiDbus.ts, all
// communication stays on the bus; nothing runs a shell command.
import dbus, { Variant, type MessageBus, type ProxyObject } from 'dbus-next';

const { Interface } = dbus.interface;
import { BLUETOOTH_EVENT, bluetoothPubSub } from './bluetoothPubsub';

const BLUEZ = 'org.bluez';
const BLUEZ_ROOT = '/';
const AGENT_PATH = '/org/pivi/agent';
const AGENT_CAPABILITY = 'NoInputNoOutput';
const PROPS = 'org.freedesktop.DBus.Properties';

const DISCOVERY_TIMEOUT_MS = 30_000;
const PAIR_TIMEOUT_MS = 30_000;
const CONNECT_TIMEOUT_MS = 15_000;

export type BluetoothDeviceEntry = {
	address: string;
	alias: string;
	paired: boolean;
	connected: boolean;
	trusted: boolean;
	icon: string | null;
};

export type BluetoothAdapterState = {
	available: boolean;
	powered: boolean;
	discovering: boolean;
	devices: BluetoothDeviceEntry[];
};

const UNAVAILABLE: BluetoothAdapterState = {
	available: false,
	powered: false,
	discovering: false,
	devices: []
};

let bus: MessageBus | undefined;
let unavailable = false;
let watchStarted = false;
let discoveryTimer: ReturnType<typeof setTimeout> | undefined;

function systemBus(): MessageBus {
	if (unavailable) throw new Error('Bluetooth is not available');
	if (!bus) bus = dbus.systemBus();
	return bus;
}

function proxy(path: string): Promise<ProxyObject> {
	return systemBus().getProxyObject(BLUEZ, path);
}

async function iface<T = unknown>(path: string, name: string): Promise<T> {
	const object = await proxy(path);
	return object.getInterface(name) as T;
}

// Whether BlueZ is on the bus at all, cached so a box without Bluetooth costs
// one failed lookup, not one per settings visit.
async function bluezPresent(): Promise<boolean> {
	if (unavailable) return false;
	try {
		await proxy(BLUEZ_ROOT);
		return true;
	} catch {
		unavailable = true;
		bus?.disconnect();
		bus = undefined;
		return false;
	}
}

type ManagedObjects = Record<string, Record<string, Record<string, Variant>>>;

async function managedObjects(): Promise<ManagedObjects> {
	const manager = await iface<{
		GetManagedObjects(): Promise<ManagedObjects>;
	}>(BLUEZ_ROOT, 'org.freedesktop.DBus.ObjectManager');
	return manager.GetManagedObjects();
}

function findAdapterPath(objects: ManagedObjects): string | undefined {
	return Object.keys(objects).find(
		(path) => path.startsWith('/org/bluez/hci') && 'org.bluez.Adapter1' in objects[path]
	);
}

// The adapter's own path, not hardcoded hci0, so the device paths below match
// whatever adapter the box has.
function adapterPrefix(objects: ManagedObjects): string {
	const adapterPath = findAdapterPath(objects);
	if (!adapterPath) throw new Error('No Bluetooth adapter');
	return adapterPath.slice(0, adapterPath.lastIndexOf('/'));
}

function devicePath(prefix: string, address: string): string {
	return `${prefix}/dev_${address.toUpperCase().replaceAll(':', '_')}`;
}

function prop<T>(device: Record<string, Variant>, key: string): T | undefined {
	return device[key]?.value as T | undefined;
}

function isOn(device: Record<string, Variant>, key: string): boolean {
	return prop<boolean>(device, key) === true;
}

function deviceFrom(device: Record<string, Variant>, address: string): BluetoothDeviceEntry {
	const alias = prop<string>(device, 'Alias');
	return {
		address,
		alias: alias || address,
		paired: isOn(device, 'Paired'),
		connected: isOn(device, 'Connected'),
		trusted: isOn(device, 'Trusted'),
		icon: prop<string>(device, 'Icon') ?? null
	};
}

function deviceEntry(
	interfaces: Record<string, Record<string, Variant>>
): BluetoothDeviceEntry | undefined {
	const device = interfaces['org.bluez.Device1'];
	if (!device) return undefined;
	const address = prop<string>(device, 'Address');
	if (typeof address !== 'string') return undefined;
	return deviceFrom(device, address);
}

function devicesOf(objects: ManagedObjects): BluetoothDeviceEntry[] {
	return Object.values(objects)
		.map(deviceEntry)
		.filter((device): device is BluetoothDeviceEntry => device !== undefined)
		.sort((a, b) => a.alias.localeCompare(b.alias));
}

function adapterState(objects: ManagedObjects): BluetoothAdapterState | undefined {
	const adapterPath = findAdapterPath(objects);
	if (!adapterPath) return undefined;
	const adapter = objects[adapterPath]['org.bluez.Adapter1'];
	return {
		available: true,
		powered: prop<boolean>(adapter, 'Powered') === true,
		discovering: prop<boolean>(adapter, 'Discovering') === true,
		devices: devicesOf(objects)
	};
}

/** The current Bluetooth state, `available: false` whenever there is none. */
export async function bluetoothState(): Promise<BluetoothAdapterState> {
	if (!(await bluezPresent())) return UNAVAILABLE;
	try {
		const objects = await managedObjects();
		return adapterState(objects) ?? UNAVAILABLE;
	} catch {
		return UNAVAILABLE;
	}
}

// The settings page refreshes its whole state on every publish, and the
// signals below arrive in bursts while a controller pairs, so this waits for
// a quiet moment instead of publishing each one.
let publishTimer: ReturnType<typeof setTimeout> | undefined;

function publishSoon() {
	clearTimeout(publishTimer);
	publishTimer = setTimeout(() => void bluetoothPubSub.publish(BLUETOOTH_EVENT), 250);
}

export async function setBluetoothPower(powered: boolean): Promise<void> {
	const objects = await managedObjects();
	const adapterPath = findAdapterPath(objects);
	if (!adapterPath) throw new Error('No Bluetooth adapter');
	const props = await iface<{ Set(iface: string, name: string, value: Variant): Promise<void> }>(
		adapterPath,
		PROPS
	);
	await props.Set('org.bluez.Adapter1', 'Powered', new Variant('b', powered));
	publishSoon();
}

function adapterPath(objects: ManagedObjects): string {
	const path = findAdapterPath(objects);
	if (!path) throw new Error('No Bluetooth adapter');
	return path;
}

export async function startBluetoothDiscovery(): Promise<void> {
	const objects = await managedObjects();
	const adapter = await iface<{ StartDiscovery(): Promise<void> }>(
		adapterPath(objects),
		'org.bluez.Adapter1'
	);
	await adapter.StartDiscovery();
	// BlueZ keeps discovering until told to stop; leaving it on forever keeps
	// the radio busy, so scanning ends on its own after a while.
	clearTimeout(discoveryTimer);
	discoveryTimer = setTimeout(
		() => void stopBluetoothDiscovery().catch(() => {}),
		DISCOVERY_TIMEOUT_MS
	);
	publishSoon();
}

export async function stopBluetoothDiscovery(): Promise<void> {
	clearTimeout(discoveryTimer);
	const objects = await managedObjects();
	const adapter = await iface<{ StopDiscovery(): Promise<void> }>(
		adapterPath(objects),
		'org.bluez.Adapter1'
	);
	await adapter.StopDiscovery().catch(() => {});
	publishSoon();
}

function withTimeout<T>(work: Promise<T>, ms: number, gaveUp: () => void): Promise<T> {
	return Promise.race([
		work,
		new Promise<T>((_, reject) =>
			setTimeout(() => {
				gaveUp();
				reject(new Error('Bluetooth: timed out'));
			}, ms)
		)
	]);
}

function deviceInterface<T>(path: string): Promise<T> {
	return iface<T>(path, 'org.bluez.Device1');
}

export async function pairBluetoothDevice(address: string): Promise<void> {
	const prefix = await adapterPrefix(await managedObjects());
	const device = await deviceInterface<{
		Pair(): Promise<void>;
		CancelPairing(): Promise<void>;
		Set(iface: string, name: string, value: Variant): Promise<void>;
	}>(devicePath(prefix, address));
	// Pairing HID controllers with NoInputNoOutput needs no input on either
	// end, so this either settles or times out; a stuck pairing is cancelled.
	await withTimeout(
		device.Pair(),
		PAIR_TIMEOUT_MS,
		() => void device.CancelPairing().catch(() => {})
	);
	await device.Set('org.bluez.Device1', 'Trusted', new Variant('b', true)).catch(() => {});
	publishSoon();
}

export async function connectBluetoothDevice(address: string): Promise<void> {
	const prefix = await adapterPrefix(await managedObjects());
	const device = await deviceInterface<{
		Connect(): Promise<void>;
		Disconnect(): Promise<void>;
	}>(devicePath(prefix, address));
	await withTimeout(
		device.Connect(),
		CONNECT_TIMEOUT_MS,
		() => void device.Disconnect().catch(() => {})
	);
	publishSoon();
}

export async function disconnectBluetoothDevice(address: string): Promise<void> {
	const prefix = await adapterPrefix(await managedObjects());
	const device = await deviceInterface<{ Disconnect(): Promise<void> }>(
		devicePath(prefix, address)
	);
	await device.Disconnect();
	publishSoon();
}

export async function removeBluetoothDevice(address: string): Promise<void> {
	const objects = await managedObjects();
	const path = adapterPath(objects);
	const adapter = await iface<{ RemoveDevice(path: string): Promise<void> }>(
		path,
		'org.bluez.Adapter1'
	);
	const prefix = path.slice(0, path.lastIndexOf('/'));
	await adapter.RemoveDevice(devicePath(prefix, address));
	publishSoon();
}

// The agent BlueZ asks during pairing. Accepting without interaction is what
// HID controllers want: they have no display or keypad, so any question
// BlueZ could ask has no answer to wait for anyway.
class PairingAgent extends Interface {
	constructor() {
		super('org.bluez.Agent1');
	}

	Release(): void {}
	RequestPinCode(): string {
		return '';
	}
	RequestPasskey(): number {
		return 0;
	}
	DisplayPinCode(): void {}
	DisplayPasskey(): void {}
	RequestAuthorization(): void {}
	AuthorizeService(): void {}
	AuthorizePairing(): void {}
	ConfirmOutOfBand(): void {}
	Cancel(): void {}
}

// Without decorators (see Interface.configureMembers), with every method's
// signature spelled out so BlueZ accepts the agent registration.
PairingAgent.configureMembers({
	methods: {
		Release: { inSignature: '', outSignature: '' },
		RequestPinCode: { inSignature: 'o', outSignature: 's' },
		RequestPasskey: { inSignature: 'o', outSignature: 'u' },
		DisplayPinCode: { inSignature: 'os', outSignature: '' },
		DisplayPasskey: { inSignature: 'ouq', outSignature: '' },
		RequestAuthorization: { inSignature: 'o', outSignature: '' },
		AuthorizeService: { inSignature: 'os', outSignature: '' },
		AuthorizePairing: { inSignature: 'ooa{sv}', outSignature: '' },
		ConfirmOutOfBand: { inSignature: 'oay', outSignature: '' },
		Cancel: { inSignature: '', outSignature: '' }
	}
});

function registerAgent(): void {
	bus?.export(AGENT_PATH, new PairingAgent());
}

type SignalEmitter = {
	on(event: string, listener: (...args: unknown[]) => void): void;
};

// PropertiesChanged arrives from any BlueZ object (device, adapter), so the
// watch is set up per path and only the interfaces that change the settings
// page's state are republished.
async function watchProperties(path: string): Promise<void> {
	const props = await iface<SignalEmitter>(path, PROPS);
	props.on('PropertiesChanged', (...args: unknown[]) => {
		const ifaceName = args[0];
		if (ifaceName === 'org.bluez.Device1' || ifaceName === 'org.bluez.Adapter1') publishSoon();
	});
}

async function watchObjectManager(): Promise<void> {
	const objectManager = await iface<SignalEmitter>(
		BLUEZ_ROOT,
		'org.freedesktop.DBus.ObjectManager'
	);
	objectManager.on('InterfacesAdded', () => publishSoon());
	objectManager.on('InterfacesRemoved', () => publishSoon());
}

async function watchKnownObjects(objects: ManagedObjects): Promise<void> {
	const adapterPath = findAdapterPath(objects);
	if (adapterPath) await watchProperties(adapterPath);
	for (const [path, interfaces] of Object.entries(objects)) {
		if (interfaces['org.bluez.Device1']) await watchProperties(path).catch(() => {});
	}
}

/**
 * Registers the pairing agent and relays BlueZ's own changes to the settings
 * page, so a controller pairing from its own side (holding its pair button)
 * shows up too. Safe to call when Bluetooth is absent: it does nothing then.
 */
export async function startBluetoothWatch(): Promise<void> {
	if (watchStarted) return;
	watchStarted = true;
	if (!(await bluezPresent())) return;
	try {
		const objects = await managedObjects();
		registerAgent();
		const manager = await iface<{
			RegisterAgent(path: string, capability: string): Promise<void>;
			RequestDefaultAgent(path: string): Promise<void>;
		}>('/org/bluez', 'org.bluez.AgentManager1');
		await manager.RegisterAgent(AGENT_PATH, AGENT_CAPABILITY);
		await manager.RequestDefaultAgent(AGENT_PATH).catch(() => {});
		await watchObjectManager();
		await watchKnownObjects(objects);
	} catch {
		// A box where the agent can't be registered can still list and manage
		// devices; only interactive pairing from the TV would fail.
	}
}
