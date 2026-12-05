import { islandLesson } from '../../content/alphabet-island';
import { islandExerciseTheme, reviewArt } from '../../content/alphabet-review-media';
import { colorWorldFor } from '../../content/color-worlds';
import { colorWorldThemes } from '../../content/color-world-media';
import { studioLesson } from '../../content/little-artist-studio';
import { studioExerciseTheme } from '../../content/studio-review-media';
import { numberLesson } from '../../content/number-express';
import { numberExerciseTheme } from '../../content/number-review-media';
import { reviewWorlds } from '../../content/review-worlds';
import { resolveTutorial } from '../../domain/tutorials';
import type { browserAudio } from '../../services/audio';
import type { Connection } from '../auth/client';
import { GameTutorial } from '../exercises/GameTutorial';
import { ColorWorldExplore } from '../lesson/ColorWorldExplore';
import { ExploreContent } from '../lesson/Lesson';
import { NumberExplore } from '../lesson/NumberExplore';
import { StudioExplore } from '../lesson/StudioExplore';
import AssignedPractice from './AssignedPractice';
import type { SchoolWorld } from './workspace-data';
import '../lesson/alphabet-review.css';
import '../lesson/color-world-review.css';
import '../lesson/studio-review.css';

const preferences = { speed: 'normal' as const, effects: true };

type Panel =
  | { mode: 'cover'; world: SchoolWorld }
  | { mode: 'explore'; world: SchoolWorld; audio: ReturnType<typeof browserAudio> }
  | { mode: 'practice'; world: SchoolWorld; audio: ReturnType<typeof browserAudio>; connection: Connection; org: string };

export default function LocalReview(panel: Panel) {
  const { world } = panel;
  const art = reviewWorlds.find(item => item.slug === world.lesson_slug);
  if (panel.mode === 'cover') return art && <div className="beta-cover"><img src={art.image} alt="" /></div>;
  if (panel.mode === 'practice') {
    const theme = colorWorldThemes[world.lesson_slug] ?? (world.lesson_slug === islandLesson.slug ?
      islandExerciseTheme : world.lesson_slug === studioLesson.slug ? studioExerciseTheme : numberExerciseTheme);
    return <AssignedPractice world={world} org={panel.org} connection={panel.connection} resolveAsset={reviewArt}
      renderGuide={({ kind, started, returning, onClose, onBack }) => <GameTutorial
        tutorial={resolveTutorial(kind, world.lesson_slug)} audio={panel.audio} theme={theme}
        profile="local-review-tutorial" help={started} returning={returning} onBack={onBack} onClose={onClose} />} />;
  }
  const { audio } = panel;
  if (world.local_review_key === islandLesson.contentVersionId)
    return <div className="island-review"><ExploreContent lesson={islandLesson} audio={audio} preferences={preferences} resolveArt={reviewArt} /></div>;
  if (world.local_review_key === numberLesson.contentVersionId)
    return <NumberExplore audio={audio} preferences={preferences} />;
  if (world.local_review_key === studioLesson.contentVersionId)
    return <StudioExplore audio={audio} preferences={preferences} />;
  const colors = colorWorldFor(world.lesson_slug);
  if (colors?.lesson.contentVersionId === world.local_review_key && colors)
    return <ColorWorldExplore world={colors} audio={audio} preferences={preferences} />;
  return <p role="status">This version of Explore is unavailable.</p>;
}
