import { createPubSub } from 'graphql-yoga';
import { describe, expect, it } from 'vitest';
import { withInitialEvent } from './pubsub';

describe('withInitialEvent', () => {
	it('starts with the initial event', async () => {
		const pubsub = createPubSub<Record<string, [number]>>();
		const events = withInitialEvent(pubsub.subscribe('key'), 0);
		expect(await events.next()).toEqual({ done: false, value: 0 });
		await events.return();
	});

	it('catches an event published before anyone asked for the second one', async () => {
		const pubsub = createPubSub<Record<string, [number]>>();
		const events = withInitialEvent(pubsub.subscribe('key'), 0);
		// Let the subscription settle, like the time the resolver takes.
		await new Promise((resolve) => setTimeout(resolve, 0));
		pubsub.publish('key', 1);
		expect(await events.next()).toEqual({ done: false, value: 0 });
		expect(await events.next()).toEqual({ done: false, value: 1 });
		await events.return();
	});

	it('ends when the client unsubscribes', async () => {
		const pubsub = createPubSub<Record<string, [number]>>();
		const events = withInitialEvent(pubsub.subscribe('key'), 0);
		await events.next();
		expect(await events.return()).toMatchObject({ done: true });
	});
});
