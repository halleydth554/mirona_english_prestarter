import { additionAudio, numberAdditions, numberCards, numberPatterns } from '../../content/number-express';
import { numberArt } from '../../content/number-review-media';
import type { Preferences } from '../../domain/learning';
import type { browserAudio } from '../../services/audio';
import { NumberExploreView } from './NumberExploreView';

export function NumberExplore({ audio, preferences }: { audio: ReturnType<typeof browserAudio>; preferences: Preferences }) {
  return <NumberExploreView audio={audio} preferences={preferences} crate={numberArt.crate}
    content={{ cards: numberCards, patterns: numberPatterns, additions: numberAdditions, additionAudio }} />;
}
