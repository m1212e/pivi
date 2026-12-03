import { createPubSub } from 'graphql-yoga';

/**
 * Lets the GraphQL subscriptions for app dashboards, screens and the app
 * management views (handlers/apps.ts, handlers/appManagement.ts) push changes
 * instead of the TV polling. Rumble's table-bound pubsub can't be used since
 * this state lives in running apps, not the database. Keys are built at
 * runtime (`${appId}:dashboard`, `${appId}:screen:${screenId}`, events.ts).
 */
export const appPubSub = createPubSub<Record<string, []>>();

/**
 * Wraps a subscription so its resolver runs once right away, then on every
 * event. A live query (rumble's client) reads the value with a query and
 * subscribes separately, and a change in between, an app publishing its first
 * screen while it starts, would otherwise be missed until the next one, which
 * may never come. The pubsub is asked for its first event at once, since it
 * only starts listening then.
 */
export function withInitialEvent<T>(
	source: AsyncIterable<T>,
	initial: T
): AsyncIterableIterator<T> & Required<Pick<AsyncIterableIterator<T>, 'return'>> {
	const inner = source[Symbol.asyncIterator]();
	let pending: Promise<IteratorResult<T>> | undefined = inner.next();
	let sentInitial = false;
	return {
		next() {
			if (!sentInitial) {
				sentInitial = true;
				return Promise.resolve({ done: false, value: initial });
			}
			const result = pending ?? inner.next();
			pending = undefined;
			return result;
		},
		async return(value?: unknown) {
			return (await inner.return?.(value)) ?? { done: true, value: undefined };
		},
		throw(error?: unknown) {
			return inner.throw ? inner.throw(error) : Promise.reject(error);
		},
		[Symbol.asyncIterator]() {
			return this;
		}
	};
}
