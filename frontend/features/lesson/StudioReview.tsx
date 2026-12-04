import { useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router';
import { useStudent } from '../../app/student-state';
import { studioCues, studioLesson, studioLocalPracticeContext, studioQuestions, studioSample, studioSandboxScope } from '../../content/little-artist-studio';
import { studioArtCollection, studioExerciseTheme, studioWorldArt } from '../../content/studio-review-media';
import { LocalPracticeProfile } from '../profile/LocalPracticeProfile';
import { challengeAvailability } from '../../domain/assignments';
import { completedChallenge } from '../../domain/practice-progress';
import { resolveTutorial } from '../../domain/tutorials';
import { practiceStorage } from '../../services/practice-storage';
import { UnscoredGamePreview } from '../exercises/UnscoredGamePreview';
import { Journey } from '../practice/Journey';
import { StudioExplore } from './StudioExplore';

const resolveCue = (id: string) => studioCues.find(cue => cue.id === id);
const resolveAsset = () => undefined;
const challenges = studioSample.challenges.map(challenge => ({
  challenge, available: challengeAvailability(studioSample.bank, challenge),
  title: resolveTutorial(challenge.exercise, studioLesson.id).title,
}));

export default function StudioReview() {
  const { active, audio, preferences } = useStudent();
  const [query, setQuery] = useSearchParams();
  const view = query.get('view');
  const go = (target?: string) => setQuery(target ? { view: target } : {});
  const game = view === 'game' && studioQuestions.find(row => row.exerciseType === query.get('exercise') &&
    (!query.has('skill') || row.primarySkill === query.get('skill')));
  const entry = challenges.find(item => item.challenge.id === view);
  const playable = entry && entry.available >= entry.challenge.count ? entry.challenge : undefined;
  const next = playable && challenges.slice(challenges.findIndex(row => row.challenge.id === playable.id) + 1)
    .find(row => row.available >= row.challenge.count)?.challenge;
  const learner = active && 'studio-review.' + active.id;
  const [saved, setSaved] = useState<{ profile: string; completed: Set<string>; active: Set<string> }>();
  const repository = useMemo(() => practiceStorage(studioLocalPracticeContext, 'lab'), []);
  useEffect(() => {
    if (!learner || view) return;
    let live = true;
    void repository.list(learner).then(data => {
      if (!live) return;
      const rows = data.items.map(row => row.session).filter(row => row.header.assignment?.id === studioSample.id);
      setSaved({ profile: learner, completed: new Set(rows.filter(completedChallenge).map(row => row.header.assignment!.challengeId)),
        active: new Set(rows.filter(row => !['completed', 'abandoned'].includes(row.status)).map(row => row.header.assignment!.challengeId)) });
    }, () => { if (live) setSaved(undefined); });
    return () => { live = false; };
  }, [learner, repository, view]);
  const progress = saved?.profile === learner ? saved : undefined;
  return <div className="studio-review">
    <p className="journey-kicker">Teacher review · Local preview</p>
    {!view ? <>
      <section className="studio-hero">
        <div><h1>Little Artist Studio</h1><p>{studioLesson.summary}</p>
          <button className="studio-primary" type="button" onClick={() => go('explore')}>Explore Colors</button></div>
        <img src={studioWorldArt} alt="An easel, paint pots and paper inside an art studio" />
      </section>
      <section className="studio-panel"><header className="studio-row"><h2>Practice Challenges</h2>
        {progress && <p>{progress.completed.size} of {challenges.filter(row => row.available >= row.challenge.count).length} ready challenges completed</p>}</header>
        <ul className="studio-challenges">{challenges.map(({ challenge, title, available }) => <li key={challenge.id}>
          <button type="button" disabled={available < challenge.count} onClick={() => go(challenge.id)}>
            <strong>{title}</strong><small>{challenge.count} activities · {available < challenge.count ? 'Audio approval pending' :
              progress?.completed.has(challenge.id) ? 'Completed' : progress?.active.has(challenge.id) ? 'Continue' : 'Start'}</small>
          </button>
        </li>)}</ul>
        <div className="actions"><button type="button" onClick={() => go('collection')}>My Art Gallery</button></div>
      </section>
    </> : <>
      <div className="actions"><button type="button" onClick={() => go()}>Back to Little Artist Studio</button></div>
      {view === 'explore' ? <StudioExplore audio={audio} preferences={preferences} /> :
        game ? <UnscoredGamePreview key={game.questionId} question={game} theme={studioExerciseTheme} audio={audio} speed={preferences.speed}
          resolveCue={resolveCue} resolveAsset={resolveAsset} close={() => go()} /> :
        !learner ? <section className="studio-panel"><LocalPracticeProfile /></section> :
        (playable || view === 'collection') ? <Journey key={learner + ':' + view} profileId={learner} scope={studioSandboxScope}
          bank={studioSample.bank} context={studioLocalPracticeContext} source="lab" theme={studioExerciseTheme} collection={studioArtCollection}
          assigned={playable ? { assignment: studioSample, challenge: playable } : undefined} tutorials onBack={() => go()}
          view={view === 'collection' ? view : 'practice'} audio={audio} speed={preferences.speed} resolveAsset={resolveAsset} resolveCue={resolveCue}
          links={<button type="button" onClick={() => go()}>Back to Little Artist Studio</button>}
          resultLinks={next && <button type="button" onClick={() => go(next.id)}>Next Challenge</button>} /> :
        <p>{entry ? 'This challenge is waiting for approved audio.' : 'Choose a challenge from the lesson page.'}</p>}
    </>}
  </div>;
}
