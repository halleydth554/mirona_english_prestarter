import { useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router';
import { useStudent } from '../../app/student-state';
import { numberCues, numberLesson, numberQuestions, numberSample, numberSandboxContext, numberSandboxScope } from '../../content/number-express';
import { numberArt, numberExerciseTheme } from '../../content/number-review-media';
import { collectionCatalog } from '../../content/practice';
import { LocalPracticeProfile } from '../profile/LocalPracticeProfile';
import { completedChallenge } from '../../domain/practice-progress';
import { resolveTutorial } from '../../domain/tutorials';
import { practiceStorage } from '../../services/practice-storage';
import { Journey } from '../practice/Journey';
import { NumberExplore } from './NumberExplore';
import { UnscoredGamePreview } from '../exercises/UnscoredGamePreview';

const collection = collectionCatalog.find(row => row.id === numberLesson.id);
const resolveCue = (id: string) => numberCues.find(row => row.id === id);
const resolveAsset = () => undefined;

export default function NumberReview() {
  const { active, audio, preferences } = useStudent();
  const [query, navigate] = useSearchParams();
  const mode = query.get('view');
  const game = mode === 'game' ? numberQuestions.find(row => row.exerciseType === query.get('exercise') &&
    (!query.has('skill') || row.primarySkill === query.get('skill'))) : undefined;
  const challenge = numberSample.challenges.find(row => row.id === mode);
  const learner = active && 'number-review.' + active.id;
  const [progress, setProgress] = useState<{ learner: string; finished: ReadonlySet<string>; started: ReadonlySet<string> }>();
  const repository = useMemo(() => practiceStorage(numberSandboxContext, 'lab'), []);
  useEffect(() => {
    if (mode || !learner) return;
    let current = true;
    void repository.list(learner).then(rows => {
      if (!current) return;
      const items = rows.items.filter(row => row.session.header.assignment?.id === numberSample.id);
      setProgress({ learner, finished: new Set(items.filter(row => completedChallenge(row.session))
        .map(row => row.session.header.assignment!.challengeId)),
      started: new Set(items.filter(row => !['abandoned', 'completed'].includes(row.session.status))
        .map(row => row.session.header.assignment!.challengeId)) });
    }, () => { if (current) setProgress(undefined); });
    return () => { current = false; };
  }, [mode, learner, repository]);
  const saved = progress?.learner === learner ? progress : undefined;
  const view = (value: string) => navigate(value ? { view: value } : {});
  const back = () => view('');
  const next = challenge && numberSample.challenges[numberSample.challenges.indexOf(challenge) + 1];
  return <div className="number-review">
    <p className="journey-kicker">Teacher review · Local preview</p>
    {!mode ? <>
      <section className="number-hero">
        <div><h1>Number Express</h1><p>Count the cargo and build your train.</p>
          {active && <p>{active.displayName}</p>}
          <button className="number-primary" type="button" onClick={() => view('explore')}>Explore Numbers 1–20</button></div>
        <img src={numberArt.station} alt="A blue locomotive approaches a railway station." />
      </section>
      <section className="number-panel"><h2>Practice Challenges</h2>
        <ul className="number-challenges">{numberSample.challenges.map(row => <li key={row.id}><button type="button" onClick={() => view(row.id)}>
          <img src={row.exercise === 'count-and-match' ? numberArt.crate :
            row.exercise === 'number-ordering' ? numberArt.locomotive : numberArt.station} alt="" />
          <strong>{resolveTutorial(row.exercise, numberLesson.id).title}</strong>
          <small>{row.count} activities · {saved?.finished.has(row.id) ? 'Completed' : saved?.started.has(row.id) ? 'Continue' : 'Start'}</small>
        </button></li>)}</ul>
        {saved && <p>{saved.finished.size} of {numberSample.challenges.length} challenges completed</p>}
        <div className="actions"><button type="button" onClick={() => view('progress')}>Lesson progress</button>
          <button type="button" onClick={() => view('collection')}>Train Collection</button></div>
      </section>
    </> : <>
      <div className="actions"><button type="button" onClick={back}>Back to Number Express</button></div>
      {mode === 'explore' ? <NumberExplore audio={audio} preferences={preferences} /> :
        game ? <UnscoredGamePreview key={game.questionId} question={game} theme={numberExerciseTheme} audio={audio}
          speed={preferences.speed} resolveCue={resolveCue} resolveAsset={resolveAsset} close={back} /> :
        !learner ? <section className="number-panel"><LocalPracticeProfile /></section> :
          challenge || mode === 'progress' || mode === 'collection' ? <Journey key={learner + ':' + mode} profileId={learner}
            scope={numberSandboxScope} bank={numberSample.bank} context={numberSandboxContext} source="lab" theme={numberExerciseTheme}
            assigned={challenge ? { assignment: numberSample, challenge } : undefined} tutorials onBack={back}
            view={mode === 'collection' || mode === 'progress' ? mode : 'practice'} collection={collection} audio={audio}
            speed={preferences.speed} resolveCue={resolveCue} resolveAsset={resolveAsset}
            links={<button type="button" onClick={back}>Back to Number Express</button>}
            resultLinks={next && <button type="button" onClick={() => view(next.id)}>Next Challenge</button>} /> :
            <p>Choose a challenge from the lesson page.</p>}
    </>}
  </div>;
}
