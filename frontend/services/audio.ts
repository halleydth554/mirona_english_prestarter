import { approvedClip, defaultSpeakingRates } from '../domain/audio';
import type { AudioCue, AudioManifestEntry, AudioSpeed, BrowserVoiceSelection, PlaybackResult, SpeakingRates } from '../domain/audio';
import { audioManifest, browserVoices } from '../content/audio';

export type AudioState = 'idle' | 'speaking' | 'unavailable';

export interface SpeechHost {
  voices(): readonly SpeechSynthesisVoice[];
  speak(text: string, voice: SpeechSynthesisVoice, rate: number, done: (failed: boolean) => void): void;
  cancel(): void;
  watch?(listener: () => void): () => void;
}

export function browserSpeech(): SpeechHost | undefined {
  const synth = window.speechSynthesis;
  if (!synth || !window.SpeechSynthesisUtterance) return undefined;
  return {
    voices: () => synth.getVoices(),
    speak(text, voice, rate, done) {
      const utterance = new SpeechSynthesisUtterance(text);
      utterance.voice = voice;
      utterance.lang = voice.lang;
      utterance.rate = rate;
      utterance.pitch = 1.0;
      utterance.volume = 1.0;
      utterance.onend = () => done(false);
      utterance.onerror = () => done(true);
      synth.speak(utterance);
    },
    cancel: () => synth.cancel(),
    watch(listener) {
      synth.addEventListener('voiceschanged', listener);
      return () => synth.removeEventListener('voiceschanged', listener);
    },
  };
}

export function localEnglishVoices(host: SpeechHost | undefined): SpeechSynthesisVoice[] {
  return host?.voices().filter(voice => voice.localService && /^en(?:[-_]|$)/i.test(voice.lang)) ?? [];
}

export interface ClipHost {
  play(path: string, done: (failed: boolean) => void): () => void;
}

interface AudioOptions {
  manifest?: readonly AudioManifestEntry[];
  browserVoices?: readonly BrowserVoiceSelection[];
  clips?: ClipHost;
  gapMs?: number;
  timeoutMs?: number;
}

export interface AuditionOptions { voice?: BrowserVoiceSelection; clipPath?: string }
interface SequenceOptions {
  rates?: SpeakingRates;
  onStart?: (index: number) => void;
  audition?: (cue: AudioCue) => AuditionOptions;
}

const equalLocale = (one: string, two: string) => one.toLowerCase().replaceAll('_', '-') === two.toLowerCase().replaceAll('_', '-');
export const playbackGapsMs = { 'letter-name': 800, phoneme: 800, word: 1000, sentence: 1000 } as const;

function waitForPlayback(
  signal: AbortSignal, timeout: number, start: (done: (failed: boolean) => void) => (() => void) | void,
): Promise<PlaybackResult> {
  return new Promise(resolve => {
    if (signal.aborted) { resolve('stopped'); return; }
    let cancel: (() => void) | void;
    let settled = false;
    let cancelAfterStart = false;
    const finish = (result: PlaybackResult) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      signal.removeEventListener('abort', abort);
      if (result !== 'completed') { cancelAfterStart = true; cancel?.(); }
      resolve(result);
    };
    const abort = () => finish('stopped');
    const timer = setTimeout(() => finish('unavailable'), timeout);
    signal.addEventListener('abort', abort, { once: true });
    try {
      cancel = start(failed => finish(failed ? 'unavailable' : 'completed'));
      if (cancelAfterStart) cancel?.();
    }
    catch { finish('unavailable'); }
  });
}

function gap(signal: AbortSignal, duration: number) {
  return waitForPlayback(signal, duration + 1000, done => {
    const timer = setTimeout(() => done(false), duration);
    return () => clearTimeout(timer);
  });
}

export function createAudio(host: SpeechHost | undefined, tone?: (correct: boolean) => () => void, options: AudioOptions = {}) {
  const listeners = new Set<() => void>();
  const manifest = options.manifest ?? [];
  let state: AudioState = 'idle';
  let revision = 0;
  let current: AbortController | undefined;
  let stopTone: (() => void) | undefined;
  let unwatch: (() => void) | undefined;

  function notify() {
    revision++;
    listeners.forEach(listener => listener());
  }
  function set(next: AudioState) {
    if (next === state) return;
    state = next;
    notify();
  }
  function stop() {
    current?.abort();
    current = undefined;
    stopTone?.();
    stopTone = undefined;
    set('idle');
  }
  function matchingVoices(locale: string, selections = options.browserVoices ?? []) {
    const available = localEnglishVoices(host);
    const matches = new Set<SpeechSynthesisVoice>();
    for (const selection of selections) {
      if (!equalLocale(selection.locale, locale)) continue;
      const match = available.find(voice => equalLocale(voice.lang, selection.locale) &&
        ('name' in selection ? voice.name === selection.name : voice.voiceURI === selection.voiceId));
      if (match) matches.add(match);
    }
    return [...matches];
  }
  const timeout = options.timeoutMs ?? 30000;
  async function play(cue: AudioCue, speed: AudioSpeed, rate: number, signal: AbortSignal, audition?: AuditionOptions): Promise<PlaybackResult> {
    if (signal.aborted) return 'stopped';
    const path = audition ? audition.clipPath : approvedClip(manifest, cue, speed);
    if (path && options.clips) {
      const clips = options.clips;
      const result = await waitForPlayback(signal, timeout, done => clips.play(path, done));
      if (result !== 'unavailable' || audition) return result;
    }
    if (!host || cue.kind === 'phoneme') return 'unavailable';
    const voices = matchingVoices(cue.locale, audition ? (audition.voice ? [audition.voice] : []) : undefined);
    for (const voice of voices) {
      const result = await waitForPlayback(signal, timeout, done => {
        host.speak(cue.text, voice, rate, done);
        return () => host.cancel();
      });
      if (result !== 'unavailable') return result;
    }
    return 'unavailable';
  }
  async function playAll(cues: readonly AudioCue[], speed: AudioSpeed, sequence: SequenceOptions = {}): Promise<PlaybackResult> {
    stop();
    const controller = new AbortController();
    current = controller;
    set('speaking');
    let result: PlaybackResult = 'completed';
    for (const [index, cue] of cues.entries()) {
      sequence.onStart?.(index);
      result = await play(cue, speed, (sequence.rates ?? defaultSpeakingRates)[speed], controller.signal, sequence.audition?.(cue));
      if (result !== 'completed') break;
      if (index + 1 < cues.length) {
        result = await gap(controller.signal, options.gapMs ?? playbackGapsMs[cue.kind]);
        if (result !== 'completed') break;
      }
    }
    if (controller.signal.aborted) return 'stopped';
    current = undefined;
    set(result === 'unavailable' ? 'unavailable' : 'idle');
    return result;
  }

  return {
    subscribe(listener: () => void) {
      if (!listeners.size) {
        unwatch = host?.watch?.(notify);
        revision++; // A voice list may arrive between render and subscription.
      }
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
        if (!listeners.size) { unwatch?.(); unwatch = undefined; }
      };
    },
    snapshot: () => state,
    changeCount: () => revision,
    stop,
    availableBrowserVoice: (locale: string) => matchingVoices(locale)[0],
    canPlay(cue: AudioCue, speed: AudioSpeed) {
      return Boolean((options.clips && approvedClip(manifest, cue, speed)) ||
        (cue.kind !== 'phoneme' && matchingVoices(cue.locale).length));
    },
    listen: (cue: AudioCue, speed: AudioSpeed, rates?: SpeakingRates) => playAll([cue], speed, { rates }),
    playAll,
    feedback(correct: boolean, enabled: boolean) {
      stop();
      if (enabled) stopTone = tone?.(correct);
    },
  };
}

function browserClips(): ClipHost {
  let media: HTMLAudioElement | undefined;
  return {
    play(path, done) {
      const url = new URL(path, document.baseURI);
      if (url.origin !== location.origin || !['http:', 'https:', 'blob:'].includes(url.protocol)) {
        done(true);
        return () => {};
      }
      // One lazily created player. Replays reuse the source and use the browser HTTP cache.
      const player = media ??= new Audio();
      player.preload = 'none';
      if (player.src !== url.href) player.src = url.href;
      let active = true;
      const cleanup = () => { active = false; player.onended = null; player.onerror = null; };
      const finish = (failed: boolean) => {
        if (!active) return;
        cleanup();
        done(failed);
      };
      player.onended = () => finish(false);
      player.onerror = () => finish(true);
      player.currentTime = 0;
      void player.play().catch(() => finish(true));
      return () => { cleanup(); player.pause(); };
    },
  };
}

function playTone(correct: boolean) {
  if (!window.AudioContext) return () => {};
  try {
    const context = new AudioContext();
    const oscillator = context.createOscillator();
    const gain = context.createGain();
    const close = () => { if (context.state !== 'closed') void context.close().catch(() => {}); };
    oscillator.frequency.value = correct ? 660 : 310;
    gain.gain.setValueAtTime(0.09, context.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, context.currentTime + 0.18);
    oscillator.connect(gain).connect(context.destination);
    oscillator.onended = close;
    void context.resume().catch(close);
    oscillator.start();
    oscillator.stop(context.currentTime + 0.2);
    return close;
  } catch { return () => {}; }
}

export function browserAudio(host = browserSpeech()) {
  return createAudio(host, playTone, { manifest: audioManifest, browserVoices, clips: browserClips() });
}
