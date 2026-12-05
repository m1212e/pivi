// Lets the Controllers settings section (handlers/bluetooth.ts) get pushed
// every state change instead of polling. Published by bluetooth.ts.
import { createPubSub } from 'graphql-yoga';

export const BLUETOOTH_EVENT = 'bluetooth:devices';

export const bluetoothPubSub = createPubSub<Record<string, []>>();
