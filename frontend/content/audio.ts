import type { AudioManifestEntry, BrowserVoiceSelection } from '../domain/audio';

// Use versioned paths under assets/audio/published/. The build emits approved clips only.
export const audioManifest: readonly AudioManifestEntry[] = [];

export const preferredVoiceLocale = 'en-US';
const approvedZiraId = 'Microsoft Zira - English (United States)';
const approvedFemaleFallbacks: readonly BrowserVoiceSelection[] = [];

export const browserVoices: readonly BrowserVoiceSelection[] = [
  { voiceId: approvedZiraId, locale: preferredVoiceLocale },
  { name: approvedZiraId, locale: preferredVoiceLocale },
  { name: 'Microsoft Zira', locale: preferredVoiceLocale },
  ...approvedFemaleFallbacks,
];
