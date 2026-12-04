import { it, mock } from 'node:test';
import assert from 'node:assert/strict';
import { createAudio, playbackGapsMs } from '../services/audio';
import type { SpeechHost } from '../services/audio';
import { approvedClip, canAnswerListening, cue } from '../domain/audio';
import type { AudioManifestEntry } from '../domain/audio';
import { pronunciationSamples, neuralCandidates } from '../features/audio-lab/fixtures';
import { browserVoices } from '../content/audio';

const request = cue('cat', 'cat', 'word');
const voice = { localService: true, lang: 'en-US', voiceURI: 'teacher-selected' } as SpeechSynthesisVoice;
const browserVoice = { voiceId: voice.voiceURI, locale: voice.lang };
const zira = { ...voice, name: 'Microsoft Zira - English (United States)', voiceURI: 'windows-zira' };
const row: AudioManifestEntry = {
  ...request, voiceId: 'pilot-voice', source: 'teacher-recording', reviewStatus: 'approved',
  speakingRate: { normal: 1, slow: 0.82 },
  normalPath: 'assets/audio/published/cat.v1.normal.mp3', slowPath: 'assets/audio/published/cat.v1.slow.mp3',
  license: { name: 'Test permission', reference: 'fixture', classroomUse: true },
};

it('does not auto-select any browser voice and offers a safe non-scored fallback', async () => {
  const speak = mock.fn();
  const host = { voices: () => [voice], speak, cancel: mock.fn() };
  const audio = createAudio(host);
  assert.equal(audio.canPlay(request, 'normal'), false);
  const result = await audio.listen(request, 'normal');
  assert.equal(result, 'unavailable');
  assert.equal(canAnswerListening(result), false);
  assert.equal(canAnswerListening('stopped'), false);
  assert.equal(canAnswerListening('completed'), true);
  assert.equal(speak.mock.callCount(), 0);
  assert.equal(createAudio(host, undefined, { browserVoices: [{ ...browserVoice, locale: 'en-GB' }] }).canPlay(request, 'normal'), false);
  const selected = createAudio(host, undefined, { browserVoices: [browserVoice] });
  assert.equal(selected.canPlay(cue('a-sound', 'a', 'phoneme'), 'normal'), false);
  assert.equal(selected.canPlay(cue('a-name', 'The letter A.', 'letter-name'), 'normal'), true);
});

it('selects the exact local Zira ahead of other voices and reacts to delayed voiceschanged', async () => {
  let available: SpeechSynthesisVoice[] = [];
  let voicesChanged: (() => void) | undefined;
  const unwatch = mock.fn();
  const speak = mock.fn((...args: Parameters<SpeechHost['speak']>) => args[3](false));
  const audio = createAudio({
    voices: () => available, speak, cancel: mock.fn(),
    watch: listener => { voicesChanged = listener; return unwatch; },
  }, undefined, { browserVoices });
  const change = mock.fn();
  const unsubscribe = audio.subscribe(change);
  assert.equal(audio.canPlay(request, 'normal'), false);
  assert.equal(await audio.listen(request, 'normal'), 'unavailable');
  available = [voice, { ...zira, name: 'Microsoft Zira Preview' }, { ...zira, localService: false },
    { ...zira, lang: 'en-GB' }, { ...zira, name: 'Microsoft Zira', voiceURI: 'short-name' }, zira];
  const revision = audio.changeCount();
  voicesChanged?.();
  assert.equal(audio.changeCount(), revision + 1);
  assert.equal(audio.availableBrowserVoice('en-US'), zira);
  assert.equal(await audio.listen(request, 'normal'), 'completed');
  assert.equal(await audio.listen(request, 'slow'), 'completed');
  assert.equal(await audio.listen(request, 'slow', { normal: 0.94, slow: 0.7 }), 'completed');
  assert.deepEqual(speak.mock.calls.map(call => call.arguments.slice(0, 3)), [
    ['cat', zira, 0.90], ['cat', zira, 0.75], ['cat', zira, 0.7],
  ]);
  const exactUri = { ...zira, name: 'Windows display alias', voiceURI: zira.name };
  available = [voice, exactUri];
  assert.equal(audio.availableBrowserVoice('en-US'), exactUri);
  unsubscribe();
  assert.equal(unwatch.mock.callCount(), 1);
});

it('uses an explicitly approved fallback under its own name when Zira is missing', async () => {
  const approved = { ...voice, name: 'Review fixture' };
  const speak = mock.fn((...args: Parameters<SpeechHost['speak']>) => args[3](false));
  const host = { voices: () => [{ ...approved, lang: 'en-GB' }, approved], speak, cancel: mock.fn() };
  assert.equal(await createAudio(host, undefined, { browserVoices }).listen(request, 'normal'), 'unavailable');
  const audio = createAudio(host, undefined, { browserVoices: [...browserVoices, browserVoice] });
  assert.equal(audio.availableBrowserVoice('en-US')?.name, approved.name);
  assert.equal(await audio.listen(request, 'normal'), 'completed');
  assert.equal(speak.mock.calls[0]?.arguments[1], approved);
});

it('plays approved version-matched clips by speed before the selected browser voice', async () => {
  const speak = mock.fn();
  const play = mock.fn((_path: string, done: (failed: boolean) => void) => { done(false); return () => {}; });
  const audio = createAudio({ voices: () => [voice], speak, cancel: mock.fn() }, undefined, {
    manifest: [row], browserVoices: [browserVoice], clips: { play },
  });
  assert.equal(await audio.listen(request, 'normal'), 'completed');
  assert.equal(await audio.listen(request, 'slow'), 'completed');
  assert.equal(await audio.listen(request, 'slow'), 'completed');
  assert.deepEqual(play.mock.calls.map(call => call.arguments[0]), [row.normalPath, row.slowPath, row.slowPath]);
  assert.equal(speak.mock.callCount(), 0);
  assert.equal(approvedClip([{ ...row, reviewStatus: 'in-review' }], request, 'normal'), undefined);
  assert.equal(approvedClip([{ ...row, license: { ...row.license, classroomUse: false } }], request, 'normal'), undefined);
  assert.equal(approvedClip([{ ...row, normalPath: 'https://example.org/out.mp3' }], request, 'normal'), undefined);
  assert.equal(approvedClip([row], { ...request, contentVersion: 2 }, 'normal'), undefined);
});

it('falls back after a clip error and uses the requested browser rate without overlapping playback', async () => {
  const speak = mock.fn((..._args: Parameters<SpeechHost['speak']>) => {});
  const cancel = mock.fn();
  const stopClip = mock.fn();
  const audio = createAudio({ voices: () => [{ ...voice, voiceURI: 'other' }, voice], speak, cancel }, undefined, {
    manifest: [row], clips: { play: (_, done) => { done(true); return stopClip; } }, browserVoices: [browserVoice],
  });
  const first = audio.listen(request, 'slow');
  await Promise.resolve();
  assert.equal(stopClip.mock.callCount(), 1);
  assert.equal(speak.mock.calls[0]?.arguments[1].voiceURI, voice.voiceURI);
  assert.equal(speak.mock.calls[0]?.arguments[2], 0.75);
  const second = audio.listen(cue('a-name', 'The letter A.', 'letter-name'), 'normal');
  assert.equal(await first, 'stopped');
  assert.equal(cancel.mock.callCount(), 1);
  speak.mock.calls[0]?.arguments[3](true);
  assert.equal(audio.snapshot(), 'speaking');
  assert.equal(speak.mock.calls[1]?.arguments[2], 0.90);
  speak.mock.calls[1]?.arguments[3](false);
  assert.equal(await second, 'completed');
});

it('Play All waits for the prior ended event and the configured pause, and stops on failure', async () => {
  const speak = mock.fn((..._args: Parameters<SpeechHost['speak']>) => {});
  const audio = createAudio({ voices: () => [voice], speak, cancel: mock.fn() }, undefined, { browserVoices: [browserVoice], gapMs: 10 });
  assert.equal(playbackGapsMs['letter-name'], 800);
  assert.equal(playbackGapsMs.word, 1000);
  const start = mock.fn();
  const sequence = audio.playAll([request, cue('red', 'red'), cue('book', 'book')], 'normal', { onStart: start });
  assert.equal(start.mock.callCount(), 1);
  speak.mock.calls[0]?.arguments[3](false);
  await Promise.resolve();
  assert.equal(start.mock.callCount(), 1);
  await new Promise(resolve => setTimeout(resolve, 35));
  assert.equal(start.mock.callCount(), 2);
  speak.mock.calls[1]?.arguments[3](true);
  assert.equal(await sequence, 'unavailable');
  assert.equal(start.mock.callCount(), 2);
});

it('cancels Play All during the inter-item gap', async () => {
  const speak = mock.fn((...args: Parameters<SpeechHost['speak']>) => args[3](false));
  const audio = createAudio({ voices: () => [voice], speak, cancel: mock.fn() }, undefined, { browserVoices: [browserVoice] });
  const sequence = audio.playAll([request, request], 'slow');
  await Promise.resolve();
  await Promise.resolve();
  audio.stop();
  assert.equal(await sequence, 'stopped');
  assert.equal(speak.mock.callCount(), 1);
});

it('times out an unfinished item and reports unavailable without opening answer controls', async () => {
  const cancel = mock.fn();
  const audio = createAudio({ voices: () => [voice], speak: mock.fn(), cancel }, undefined, { browserVoices: [browserVoice], timeoutMs: 5 });
  const result = await audio.listen(request, 'normal');
  assert.equal(result, 'unavailable');
  assert.equal(cancel.mock.callCount(), 1);
  assert.equal(canAnswerListening(result), false);
});

it('keeps all 27 review samples and separates cloud samples from installed voices', () => {
  assert.equal(pronunciationSamples.filter(item => item.cue.kind === 'word').length, 18);
  assert.equal(pronunciationSamples.filter(item => item.cue.kind === 'sentence').length, 9);
  assert.equal(new Set(pronunciationSamples.map(item => item.cue.id)).size, 27);
  assert.equal(neuralCandidates.length, 6);
  assert.equal(neuralCandidates.some(candidate => candidate.provider === 'Browser'), false);
});
