// The audio output section in the app settings. The work itself is in ../audio.ts.
import { GraphQLError } from 'graphql';
import { schemaBuilder } from '../rumble';
import { audioSettings, setAudioOutput, type AudioOutput, type AudioSettings } from '../audio';

const AudioOutputRef = schemaBuilder.objectRef<AudioOutput>('AudioOutput').implement({
	fields: (t) => ({
		name: t.exposeString('name'),
		description: t.exposeString('description')
	})
});

const AudioSettingsRef = schemaBuilder.objectRef<AudioSettings>('AudioSettings').implement({
	fields: (t) => ({
		supported: t.exposeBoolean('supported'),
		current: t.exposeString('current', { nullable: true }),
		outputs: t.field({ type: [AudioOutputRef], resolve: (settings) => settings.outputs })
	})
});

schemaBuilder.queryFields((t) => ({
	audioSettings: t.field({ type: AudioSettingsRef, resolve: () => audioSettings() })
}));

schemaBuilder.mutationFields((t) => ({
	setAudioOutput: t.field({
		type: 'Boolean',
		args: { name: t.arg.string({ required: true }) },
		resolve: async (_root, { name }) => {
			try {
				await setAudioOutput(name);
				return true;
			} catch (error) {
				throw new GraphQLError(error instanceof Error ? error.message : String(error));
			}
		}
	})
}));
