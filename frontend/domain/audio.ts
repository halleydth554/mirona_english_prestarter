export type AudioSpeed = 'normal' | 'slow';
export type AudioKind = 'word' | 'sentence' | 'letter-name' | 'phoneme';
export type ReviewStatus = 'draft' | 'in-review' | 'approved' | 'rejected';
export type PlaybackResult = 'completed' | 'unavailable' | 'stopped';

export interface AudioCue {
  id: string;
  text: string;
  locale: string;
  kind: AudioKind;
  contentVersion: number;
}

export interface AudioManifestEntry extends AudioCue {
  voiceId: string;
  source: 'teacher-recording' | 'neural-tts';
  speakingRate: Record<AudioSpeed, number>;
  normalPath: string | null;
  slowPath: string | null;
  reviewStatus: ReviewStatus;
  license: { name: string; reference: string; classroomUse: boolean };
}

export type BrowserVoiceSelection = { locale: string } & ({ voiceId: string } | { name: string });
export type SpeakingRates = Readonly<Record<AudioSpeed, number>>;

export const defaultSpeakingRates: SpeakingRates = { normal: 0.90, slow: 0.75 };
export const speechRateLimits = { min: 0.50, max: 1.20, step: 0.01 };

export function validSpeakingRates(normal: unknown, slow: unknown): boolean {
  return typeof normal === 'number' && typeof slow === 'number' && Number.isFinite(normal) && Number.isFinite(slow) &&
    normal <= speechRateLimits.max && slow >= speechRateLimits.min && slow <= normal;
}

export function cue(id: string, text: string, kind: AudioKind = 'sentence', contentVersion = 1): AudioCue {
  return { id, text, locale: 'en-US', kind, contentVersion };
}

export function isLocalAudioPath(path: string | null): path is string {
  return path !== null && /^(?:\.\/)?(?:[a-z\d_-]+\/)+[a-z\d_.-]+\.(?:mp3|wav|ogg|m4a|webm)$/i.test(path);
}

export function approvedClip(
  manifest: readonly AudioManifestEntry[],
  request: AudioCue,
  speed: AudioSpeed,
): string | undefined {
  const pathFor = (row: AudioManifestEntry) => speed === 'slow' ? row.slowPath : row.normalPath;
  const entry = manifest.find(row => row.id === request.id && row.text === request.text &&
    row.locale === request.locale && row.kind === request.kind && row.contentVersion === request.contentVersion &&
    row.reviewStatus === 'approved' && row.license.classroomUse && row.license.name.trim() &&
    row.license.reference.trim() && row.voiceId.trim() &&
    Object.values(row.speakingRate).every(rate => Number.isFinite(rate) && rate > 0) &&
    isLocalAudioPath(pathFor(row)));
  return entry ? pathFor(entry) ?? undefined : undefined;
}

export function canAnswerListening(result: PlaybackResult | undefined): boolean {
  return result === 'completed';
}
