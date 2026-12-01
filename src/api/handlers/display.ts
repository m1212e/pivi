// The display mode section in the app settings. The work itself is in ../display.ts.
import { GraphQLError } from 'graphql';
import { schemaBuilder } from '../rumble';
import { displaySettings, setDisplayMode, type DisplaySettings } from '../display';

const DisplaySettingsRef = schemaBuilder.objectRef<DisplaySettings>('DisplaySettings').implement({
	fields: (t) => ({
		supported: t.exposeBoolean('supported'),
		mode: t.exposeString('mode'),
		modes: t.exposeStringList('modes')
	})
});

schemaBuilder.queryFields((t) => ({
	displaySettings: t.field({ type: DisplaySettingsRef, resolve: () => displaySettings() })
}));

schemaBuilder.mutationFields((t) => ({
	setDisplayMode: t.field({
		type: 'Boolean',
		args: { mode: t.arg.string({ required: true }) },
		resolve: async (_root, { mode }) => {
			try {
				await setDisplayMode(mode);
				return true;
			} catch (error) {
				throw new GraphQLError(error instanceof Error ? error.message : String(error));
			}
		}
	})
}));
