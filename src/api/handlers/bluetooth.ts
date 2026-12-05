// The Controllers settings section's Bluetooth half: the box's paired
// devices and the scan that finds new ones. The work is in ../bluetooth.ts.
import { schemaBuilder } from '../rumble';
import {
	bluetoothState,
	connectBluetoothDevice,
	disconnectBluetoothDevice,
	pairBluetoothDevice,
	removeBluetoothDevice,
	setBluetoothPower,
	startBluetoothDiscovery,
	stopBluetoothDiscovery,
	type BluetoothAdapterState
} from '../bluetooth';
import { BLUETOOTH_EVENT, bluetoothPubSub } from '../bluetoothPubsub';

const BluetoothDeviceEntryRef = schemaBuilder
	.objectRef<BluetoothAdapterState['devices'][number]>('BluetoothDevice')
	.implement({
		fields: (t) => ({
			address: t.exposeString('address'),
			alias: t.exposeString('alias'),
			paired: t.exposeBoolean('paired'),
			connected: t.exposeBoolean('connected'),
			trusted: t.exposeBoolean('trusted'),
			icon: t.exposeString('icon', { nullable: true })
		})
	});

const BluetoothRef = schemaBuilder.objectRef<BluetoothAdapterState>('BluetoothState').implement({
	fields: (t) => ({
		available: t.exposeBoolean('available'),
		powered: t.exposeBoolean('powered'),
		discovering: t.exposeBoolean('discovering'),
		devices: t.expose('devices', { type: [BluetoothDeviceEntryRef] })
	})
});

// Mutations return right away; progress reaches the screen through the
// subscription below, like the /wifi screen's.
function start(work: () => Promise<void>): boolean {
	void work().catch((err: unknown) =>
		// Reported through the subscription's next state: there is no error
		// field to carry it, and a failure to pair is visible in the list.
		console.error(`Bluetooth operation failed: ${String(err)}`)
	);
	return true;
}

schemaBuilder.queryFields((t) => ({
	bluetoothState: t.field({ type: BluetoothRef, resolve: () => bluetoothState() })
}));

schemaBuilder.subscriptionFields((t) => ({
	bluetoothState: t.field({
		type: BluetoothRef,
		subscribe: () => bluetoothPubSub.subscribe(BLUETOOTH_EVENT),
		resolve: () => bluetoothState()
	})
}));

schemaBuilder.mutationFields((t) => ({
	setBluetoothPower: t.field({
		type: 'Boolean',
		args: { power: t.arg.boolean({ required: true }) },
		resolve: (_root, { power }) => start(() => setBluetoothPower(power))
	}),
	scanBluetoothDevices: t.field({ type: 'Boolean', resolve: () => start(startBluetoothDiscovery) }),
	stopBluetoothScan: t.field({ type: 'Boolean', resolve: () => start(stopBluetoothDiscovery) }),
	pairBluetoothDevice: t.field({
		type: 'Boolean',
		args: { address: t.arg.string({ required: true }) },
		resolve: (_root, { address }) => start(() => pairBluetoothDevice(address))
	}),
	connectBluetoothDevice: t.field({
		type: 'Boolean',
		args: { address: t.arg.string({ required: true }) },
		resolve: (_root, { address }) => start(() => connectBluetoothDevice(address))
	}),
	disconnectBluetoothDevice: t.field({
		type: 'Boolean',
		args: { address: t.arg.string({ required: true }) },
		resolve: (_root, { address }) => start(() => disconnectBluetoothDevice(address))
	}),
	removeBluetoothDevice: t.field({
		type: 'Boolean',
		args: { address: t.arg.string({ required: true }) },
		resolve: (_root, { address }) => start(() => removeBluetoothDevice(address))
	})
}));
