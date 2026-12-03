// What the TV's network page shows besides the wifi list: each interface's
// addresses and link, the gateway and DNS, and a few minutes of bandwidth.
// The bandwidth comes from the kernel's byte counters, sampled all the time so
// the page opens on a full history. A few small file reads every two seconds.
import { readdir, readFile } from 'node:fs/promises';
import { networkInterfaces } from 'node:os';
import { activeWifiLink, type WifiLink } from './wifi';

const SAMPLE_MS = 2_000;
// Five minutes of history.
const HISTORY_LENGTH = 150;

export type NetworkInterfaceInfo = {
	name: string;
	kind: 'wifi' | 'ethernet';
	up: boolean;
	mac: string | null;
	addresses: string[];
	/** Negotiated link speed, null for wifi or an unplugged cable. */
	speedMbps: number | null;
	/** Since boot. */
	rxBytes: number;
	txBytes: number;
};

export type BandwidthSample = { at: number; rxBps: number; txBps: number };

export type NetworkStats = {
	interfaces: NetworkInterfaceInfo[];
	gateway: string | null;
	dns: string[];
	wifi: WifiLink | null;
	/** Oldest first, all interfaces together. */
	history: BandwidthSample[];
};

async function read(path: string): Promise<string | null> {
	try {
		return (await readFile(path, 'utf8')).trim();
	} catch {
		return null;
	}
}

// Hardware only: loopback, bridges, VPNs and the app sandboxes' tap devices
// have no `device` behind them.
async function physicalInterfaces(): Promise<string[]> {
	const names = await readdir('/sys/class/net').catch(() => []);
	const physical = await Promise.all(
		names.map(async (name) => ((await read(`/sys/class/net/${name}/device/uevent`)) ? name : null))
	);
	return physical.filter((name): name is string => name !== null).sort();
}

async function counters(name: string): Promise<{ rx: number; tx: number }> {
	const [rx, tx] = await Promise.all([
		read(`/sys/class/net/${name}/statistics/rx_bytes`),
		read(`/sys/class/net/${name}/statistics/tx_bytes`)
	]);
	return { rx: Number(rx) || 0, tx: Number(tx) || 0 };
}

async function describeInterface(name: string): Promise<NetworkInterfaceInfo> {
	const base = `/sys/class/net/${name}`;
	const [wireless, operstate, mac, speed, bytes] = await Promise.all([
		readdir(`${base}/wireless`).then(
			() => true,
			() => false
		),
		read(`${base}/operstate`),
		read(`${base}/address`),
		read(`${base}/speed`),
		counters(name)
	]);
	return {
		name,
		kind: wireless ? 'wifi' : 'ethernet',
		up: operstate === 'up',
		mac,
		addresses: addressesOf(name),
		// Wifi reports no fixed speed, an unplugged cable -1.
		speedMbps: wireless ? null : positive(Number(speed)),
		rxBytes: bytes.rx,
		txBytes: bytes.tx
	};
}

const positive = (value: number) => (value > 0 ? value : null);

function addressesOf(name: string): string[] {
	return (networkInterfaces()[name] ?? [])
		.filter((address) => !address.internal)
		.map((address) => address.cidr ?? address.address);
}

// The kernel's routing table, in hex and little endian. The default route is
// the one to 0.0.0.0.
async function defaultGateway(): Promise<string | null> {
	const table = (await read('/proc/net/route')) ?? '';
	const route = table
		.split('\n')
		.slice(1)
		.map((line) => line.trim().split(/\s+/))
		.find(([, destination]) => destination === '00000000');
	return route?.[2] ? hexAddress(route[2]) : null;
}

function hexAddress(hex: string): string {
	return (hex.match(/../g) ?? [])
		.map((byte) => parseInt(byte, 16))
		.reverse()
		.join('.');
}

async function dnsServers(): Promise<string[]> {
	const resolv = (await read('/etc/resolv.conf')) ?? '';
	return resolv
		.split('\n')
		.map((line) => /^nameserver\s+(\S+)/.exec(line.trim())?.[1])
		.filter((server): server is string => !!server);
}

let history: BandwidthSample[] = [];
let previous: { at: number; rx: number; tx: number } | undefined;
let timer: ReturnType<typeof setInterval> | undefined;

async function sample() {
	const names = await physicalInterfaces();
	const totals = (await Promise.all(names.map(counters))).reduce(
		(sum, bytes) => ({ rx: sum.rx + bytes.rx, tx: sum.tx + bytes.tx }),
		{ rx: 0, tx: 0 }
	);
	const now = Date.now();
	// A counter that went backwards (an interface went away) gives no rate.
	if (previous && totals.rx >= previous.rx && totals.tx >= previous.tx) {
		const seconds = (now - previous.at) / 1000;
		history = [
			...history,
			{
				at: now,
				rxBps: (totals.rx - previous.rx) / seconds,
				txBps: (totals.tx - previous.tx) / seconds
			}
		].slice(-HISTORY_LENGTH);
	}
	previous = { at: now, ...totals };
}

/** Called once at server start (handlers/register.ts). */
export function startNetworkSampling() {
	if (timer) return;
	void sample();
	timer = setInterval(() => void sample(), SAMPLE_MS);
	timer.unref();
}

/** For the network page. */
export async function networkStats(): Promise<NetworkStats> {
	const [interfaces, gateway, dns, wifi] = await Promise.all([
		physicalInterfaces().then((names) => Promise.all(names.map(describeInterface))),
		defaultGateway(),
		dnsServers(),
		activeWifiLink().catch(() => null)
	]);
	return { interfaces, gateway, dns, wifi, history };
}
