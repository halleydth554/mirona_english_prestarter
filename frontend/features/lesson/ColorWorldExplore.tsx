import { safariAppleAnswers, safariAppleQuestion, safariPairs, safariPhrase, safariSeeQuestion, safariStory, safariStoryCues } from '../../content/color-worlds';
import type { ColorWorld } from '../../content/color-worlds';
import { studioColorQuestion } from '../../content/little-artist-studio';
import type { Preferences } from '../../domain/learning';
import type { browserAudio } from '../../services/audio';
import { ColorWorldExploreView } from './ColorWorldExploreView';

export function ColorWorldExplore({ world, audio, preferences }: {
  world: ColorWorld; audio: ReturnType<typeof browserAudio>; preferences: Preferences;
}) {
  const example = world.questions.find(row => row.exerciseType === 'read-and-find' && row.task.kind === 'choice');
  const safari = world.lesson.slug === 'rainbow-safari' ? {
    pairs: safariPairs, appleQuestion: safariAppleQuestion, appleAnswers: safariAppleAnswers,
    seeQuestion: safariSeeQuestion, phraseCue: safariPhrase, phrase: example?.prompt.text ?? '',
    phraseArt: example?.task.kind === 'choice' ? example.task.options[0] : undefined,
    story: safariStory, storyCues: safariStoryCues,
  } : undefined;
  return <ColorWorldExploreView audio={audio} preferences={preferences}
    content={{ cards: world.cards, preferenceQuestion: world.preferenceQuestion, colorQuestion: studioColorQuestion, safari }} />;
}
