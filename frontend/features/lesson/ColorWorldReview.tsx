import { useEffect, useState } from 'react';
import { useParams, useSearchParams } from 'react-router';
import { useStudent } from '../../app/student-state';
import { colorWorldFor } from '../../content/color-worlds';
import type { ColorWorld } from '../../content/color-worlds';
import { colorWorldThemes } from '../../content/color-world-media';
import { LocalPracticeProfile } from '../profile/LocalPracticeProfile';
import { challengeAvailability } from '../../domain/assignments';
import { completedChallenge } from '../../domain/practice-progress';
import { resolveTutorial } from '../../domain/tutorials';
import { practiceStorage } from '../../services/practice-storage';
import { UnscoredGamePreview } from '../exercises/UnscoredGamePreview';
import { Journey } from '../practice/Journey';
import { ColorWorldExplore } from './ColorWorldExplore';
import './color-world-review.css';

const noAsset = () => undefined;
const names = {
  garden: ['coloring-game', 'matching-pairs', 'hidden-objects', 'memory-cards', 'sentence-builder', 'listen-and-choose'],
  safari: ['look-and-choose', 'listen-and-choose', 'unscramble-words', 'sentence-builder', 'coloring-game', 'sorting-game', 'hidden-objects', 'treasure-hunt'],
} as const;

function World({ world }: { world: ColorWorld }) {
  const { active, audio, preferences } = useStudent();
  const [query, setQuery] = useSearchParams();
  const view = query.get('view');
  useEffect(() => { window.scrollTo(0, 0); }, [view]);
  const go = (value?: string) => { audio.stop(); setQuery(value ? { view: value } : {}); };
  const id = world.lesson.id;
  const safari = id === 'rainbow-safari';
  const theme = colorWorldThemes[id]!;
  const challenge = world.sample.challenges.find(row => row.id === view);
  const learner = active && id + '-review.' + active.id;
  const [progress, setProgress] = useState<{ learner: string; completed: Set<string>; saved: Set<string> }>();
  useEffect(() => {
    if (view || !learner) return;
    let attached = true;
    void practiceStorage(world.localContext, 'lab').list(learner).then(result => {
      if (!attached) return;
      const sessions = result.items.map(row => row.session).filter(row => row.header.assignment?.id === world.sample.id);
      setProgress({ learner, completed: new Set(sessions.filter(completedChallenge).map(row => row.header.assignment!.challengeId)),
        saved: new Set(sessions.filter(row => !['completed', 'abandoned'].includes(row.status)).map(row => row.header.assignment!.challengeId)) });
    }, () => { if (attached) setProgress(undefined); });
    return () => { attached = false; };
  }, [learner, view, world]);
  const currentProgress = progress?.learner === learner ? progress : undefined;
  const resolveCue = (cueId: string) => world.cues.find(row => row.id === cueId);
  const game = view === 'game' ? world.checked.questions.find(row => row.exerciseType === query.get('exercise') &&
    (!query.has('skill') || row.primarySkill === query.get('skill'))) : undefined;
  const playable = challenge && challengeAvailability(world.sample.bank, challenge) >= challenge.count;
  return <div className={'studio-review color-world-review ' + id}>
    {!view ? <>
      <section className="color-world-hero">
        <div><h1>{world.lesson.title}</h1><p>{world.lesson.summary}</p>
          <button className="studio-primary" type="button" onClick={() => go('explore')}>
            {safari ? 'Explore & Review' : 'Explore Colors'}
          </button></div>
        <img src={theme.backdrop} alt={safari ? 'A jeep beside the river under a rainbow' : 'Butterflies above a pond and a garden path'} />
      </section>
      <section className="studio-panel"><header className="studio-row"><h2>Practice Challenges</h2>
        {currentProgress && <p>{currentProgress.completed.size} of {world.sample.challenges.length} complete</p>}</header>
        <ul className="studio-challenges">{world.sample.challenges.map(row => {
          const available = challengeAvailability(world.sample.bank, row);
          return <li key={row.id}><button type="button" disabled={available < row.count} onClick={() => go(row.id)}>
            <strong>{resolveTutorial(row.exercise, id).title}</strong>
            <small>{row.count} activities · {available < row.count ? 'More questions needed' : currentProgress?.completed.has(row.id) ? 'Completed' :
              currentProgress?.saved.has(row.id) ? 'Continue' : 'Start'}</small>
          </button></li>;
        })}</ul>
      </section>
      <section className="studio-panel"><h2>{safari ? 'Safari Stops' : 'Around the Garden'}</h2>
        <ul className="color-world-stops">{names[safari ? 'safari' : 'garden'].map(exercise => <li key={exercise}>
          <button type="button" onClick={() => { audio.stop(); setQuery({ view: 'game', exercise }); }}>
            {resolveTutorial(exercise, id).title}</button></li>)}</ul>
      </section>
    </> : <>
      <div className="actions"><button type="button" onClick={() => go()}>Back to {world.lesson.title}</button></div>
      {view === 'explore' ? <ColorWorldExplore world={world} audio={audio} preferences={preferences} /> :
        game ? <UnscoredGamePreview key={game.questionId} question={game} theme={theme} audio={audio} speed={preferences.speed}
          resolveCue={resolveCue} resolveAsset={noAsset} close={() => go()} /> :
        !learner ? <section className="studio-panel"><LocalPracticeProfile /></section> :
        playable ? <Journey key={learner + ':' + challenge.id} profileId={learner}
          scope={world.labScope} bank={world.sample.bank} context={world.localContext} source="lab" theme={theme}
          assigned={{ assignment: world.sample, challenge }} tutorials onBack={() => go()} audio={audio} speed={preferences.speed}
          resolveAsset={noAsset} resolveCue={resolveCue} links={<button type="button" onClick={() => go()}>Back to challenges</button>} /> :
        <p>Choose a challenge from {world.lesson.title}.</p>}
    </>}
  </div>;
}

export default function ColorWorldReview() {
  const world = colorWorldFor(useParams().world);
  return world ? <World key={world.lesson.id} world={world} /> : <p>This trail isn’t available.</p>;
}
