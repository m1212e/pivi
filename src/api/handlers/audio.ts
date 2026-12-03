// The audio output section in the app settings. The work itself is in ../audio.ts.
import { GraphQLError } from 'graphql';
import { schemaBuilder } from '../rumble';
import {
	audioSettings,
	setAudioMuted,
	setAudioOutput,
	setAudioVolume,
	type AudioOutput,
	type AudioSettings
} from '../audio';

// The tools' own wording is what's useful when this fails.
async function attempt(work: () => Promise<void>): Promise<boolean> {
	try {
		await work();
		return true;
	} catch (error) {
		throw new GraphQLError(error instanceof Error ? error.message : String(error));
	}
}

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
		outputs: t.field({ type: [AudioOutputRef], resolve: (settings) => settings.outputs }),
		volume: t.exposeFloat('volume'),
		muted: t.exposeBoolean('muted')
	})
});

schemaBuilder.queryFields((t) => ({
	audioSettings: t.field({ type: AudioSettingsRef, resolve: () => audioSettings() })
}));

schemaBuilder.mutationFields((t) => ({
	setAudioOutput: t.field({
		type: 'Boolean',
		args: { name: t.arg.string({ required: true }) },
		resolve: (_root, { name }) => attempt(() => setAudioOutput(name))
	}),
	setAudioVolume: t.field({
		type: 'Boolean',
		args: { volume: t.arg.float({ required: true }) },
		resolve: (_root, { volume }) => attempt(() => setAudioVolume(volume))
	}),
	setAudioMuted: t.field({
		type: 'Boolean',
		args: { muted: t.arg.boolean({ required: true }) },
		resolve: (_root, { muted }) => attempt(() => setAudioMuted(muted))
	})
}));
