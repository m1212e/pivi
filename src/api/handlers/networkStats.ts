// The details section of the TV's network page. The work is in ../networkStats.ts.
import { schemaBuilder } from '../rumble';
import {
	networkStats,
	type BandwidthSample,
	type NetworkInterfaceInfo,
	type NetworkStats
} from '../networkStats';
import type { WifiLink } from '../wifi';

const NetworkInterfaceRef = schemaBuilder
	.objectRef<NetworkInterfaceInfo>('NetworkInterface')
	.implement({
		fields: (t) => ({
			name: t.exposeString('name'),
			kind: t.exposeString('kind'),
			up: t.exposeBoolean('up'),
			mac: t.exposeString('mac', { nullable: true }),
			addresses: t.exposeStringList('addresses'),
			speedMbps: t.exposeInt('speedMbps', { nullable: true }),
			// Floats, byte counts outgrow GraphQL's 32 bit Int within hours.
			rxBytes: t.exposeFloat('rxBytes'),
			txBytes: t.exposeFloat('txBytes')
		})
	});

const WifiLinkRef = schemaBuilder.objectRef<WifiLink>('WifiLink').implement({
	fields: (t) => ({
		ssid: t.exposeString('ssid'),
		signal: t.exposeInt('signal'),
		frequencyMhz: t.exposeInt('frequencyMhz', { nullable: true }),
		channel: t.exposeInt('channel', { nullable: true }),
		bitrateMbps: t.exposeInt('bitrateMbps', { nullable: true }),
		security: t.exposeString('security')
	})
});

const BandwidthSampleRef = schemaBuilder.objectRef<BandwidthSample>('BandwidthSample').implement({
	fields: (t) => ({
		at: t.exposeFloat('at'),
		rxBps: t.exposeFloat('rxBps'),
		txBps: t.exposeFloat('txBps')
	})
});

const NetworkStatsRef = schemaBuilder.objectRef<NetworkStats>('NetworkStats').implement({
	fields: (t) => ({
		interfaces: t.field({ type: [NetworkInterfaceRef], resolve: (stats) => stats.interfaces }),
		gateway: t.exposeString('gateway', { nullable: true }),
		dns: t.exposeStringList('dns'),
		wifi: t.field({ type: WifiLinkRef, nullable: true, resolve: (stats) => stats.wifi }),
		history: t.field({ type: [BandwidthSampleRef], resolve: (stats) => stats.history })
	})
});

schemaBuilder.queryFields((t) => ({
	networkStats: t.field({ type: NetworkStatsRef, resolve: () => networkStats() })
}));
