import { build } from 'esbuild';
import { parseArgs } from 'node:util';

const { values } = parseArgs({ options: { voice: { type: 'string' }, sample: { type: 'string' } } });
const result = await build({
  entryPoints: ['frontend/features/audio-lab/fixtures.ts'], bundle: true, write: false, platform: 'node', format: 'esm',
});
const { neuralCandidates, pronunciationSamples } = await import(
  'data:text/javascript;base64,' + Buffer.from(result.outputFiles[0].text).toString('base64')
);
const candidate = neuralCandidates.find(item => item.voiceId === values.voice);
if (!candidate) throw new Error('Use --voice with a configured voice ID: ' + neuralCandidates.map(item => item.voiceId).join(', '));
const samples = values.sample ? pronunciationSamples.filter(item => item.cue.id === values.sample) : pronunciationSamples;
if (!samples.length) throw new Error('Unknown --sample audio ID.');
const xml = value => value.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');
const jobs = samples.flatMap(({ cue }) => ['normal', 'slow'].map(speed => {
  const rate = speed === 'normal' ? 1 : 0.82;
  return {
    audioId: cue.id,
    text: cue.text,
    locale: cue.locale,
    voiceId: candidate.voiceId,
    speed,
    speakingRate: rate,
    contentVersion: cue.contentVersion,
    reviewStatus: 'draft',
    filename: cue.id + '.' + speed + '.mp3',
    providerInput: candidate.provider === 'Microsoft'
      ? { ssml: '<speak version="1.0" xmlns="http://www.w3.org/2001/10/synthesis" xml:lang="' + cue.locale +
        '"><voice name="' + candidate.voiceId + '"><prosody rate="' + (rate === 1 ? '0%' : '-18%') + '">' +
        xml(cue.text) + '</prosody></voice></speak>' }
      : { input: { text: cue.text }, voice: { name: candidate.voiceId, languageCode: cue.locale },
        audioConfig: { audioEncoding: 'MP3', speakingRate: rate } },
  };
}));
console.log(JSON.stringify({ mode: 'offline-plan-only', provider: candidate.provider, jobs }, null, 2));
