// Power off and restart from the app settings and the phone, and the TV's
// standby for sleep mode. The work itself is in ../power.ts.
import { GraphQLError } from 'graphql';
import { schemaBuilder } from '../rumble';
import { powerOffDevice, rebootDevice, turnOffTv, turnOnTv } from '../power';

// The tools' own wording is what's useful when this fails.
async function attempt(work: () => Promise<void>): Promise<boolean> {
	try {
		await work();
		return true;
	} catch (error) {
		throw new GraphQLError(error instanceof Error ? error.message : String(error));
	}
}

schemaBuilder.mutationFields((t) => ({
	powerOffDevice: t.field({ type: 'Boolean', resolve: () => attempt(powerOffDevice) }),
	rebootDevice: t.field({ type: 'Boolean', resolve: () => attempt(rebootDevice) }),
	turnOffTv: t.field({ type: 'Boolean', resolve: () => attempt(turnOffTv) }),
	turnOnTv: t.field({ type: 'Boolean', resolve: () => attempt(turnOnTv) })
}));
