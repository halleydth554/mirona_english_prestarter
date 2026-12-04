import { useSearchParams } from 'react-router';
import { useStudent } from '../../app/student-state';
import { assets } from '../../content/assets';
import { alphabetCards, islandLesson, islandQuestions, islandSample, islandSandboxContext, islandSandboxScope, islandWorld } from '../../content/alphabet-island';
import { collectionCatalog } from '../../content/practice';
import { islandExerciseTheme, reviewArt } from '../../content/alphabet-review-media';
import { LocalPracticeProfile } from '../profile/LocalPracticeProfile';
import { ExploreContent } from './Lesson';
import { Journey } from '../practice/Journey';
import { UnscoredGamePreview } from '../exercises/UnscoredGamePreview';
import './alphabet-review.css';

const cues = alphabetCards.flatMap(card => [card.letter, card.spokenWord]);
const resolveCue = (id: string) => cues.find(cue => cue.id === id);

export default function AlphabetReview() {
  const { active, audio, preferences } = useStudent();
  const [query, navigate] = useSearchParams();
  const mode = query.get('view');
  const game = mode === 'game' ? islandQuestions.find(row => row.exerciseType === query.get('exercise') &&
    (!query.has('skill') || row.primarySkill === query.get('skill'))) : undefined;
  const challenge = islandSample.challenges.find(row => row.id === mode);
  const collection = collectionCatalog.find(row => row.id === 'alphabet-island');
  return <div className="island-review">
    <p className="island-review-status">Teacher review · Local preview</p>
    {!mode ? <>
      <section className="island-hero">
        <div><h1>Alphabet Island</h1><p>Follow the island trail from A to Z.</p>
          <button type="button" onClick={() => navigate({ view: 'explore' })}>Explore A–Z</button></div>
        <img className="island-landscape" src={reviewArt(islandWorld.id)} alt={islandWorld.alt} />
        <img className="island-milo" src={assets.milo?.url} alt="" />
      </section>
      <section className="island-challenge-menu"><h2>Practice challenges</h2><ul>
        {islandSample.challenges.map((row, index) => <li key={row.id}><button type="button" onClick={() => navigate({ view: row.id })}>
          <span aria-hidden="true">{['Aa', 'Bb', 'Cc'][index]}</span>
          <strong>{row.exercise === 'balloon-pop' ? 'Balloon Pop' : row.exercise === 'matching-pairs' ? 'Matching Pairs' : 'Missing Letters'}</strong>
          <small>{row.count} activities</small></button></li>)}
      </ul></section>
      <div className="actions"><button type="button" onClick={() => navigate({ view: 'progress' })}>Lesson progress</button>
        <button type="button" onClick={() => navigate({ view: 'collection' })}>Alphabet Collection</button></div>
    </> : <>
      <div className="actions"><button type="button" onClick={() => navigate({})}>Back to Alphabet Island</button></div>
      {mode === 'explore' ? <ExploreContent lesson={islandLesson} audio={audio} preferences={preferences} resolveArt={reviewArt} /> :
        game ? <UnscoredGamePreview key={game.questionId} question={game} theme={islandExerciseTheme} audio={audio}
          speed={preferences.speed} resolveCue={resolveCue} resolveAsset={reviewArt} close={() => navigate({})} /> :
        !active ? <section className="journey-panel"><LocalPracticeProfile /></section> :
          <Journey key={active.id + ':' + mode} profileId={'alphabet-review.' + active.id} scope={islandSandboxScope}
            bank={islandSample.bank} context={islandSandboxContext} source="lab" theme={islandExerciseTheme}
            assigned={challenge ? { assignment: islandSample, challenge } : undefined} tutorials onBack={() => navigate({})}
            view={mode === 'collection' ? 'collection' : mode === 'progress' ? 'progress' : 'practice'} collection={collection}
            audio={audio} speed={preferences.speed} resolveCue={resolveCue}
            resolveAsset={reviewArt} links={<button type="button" onClick={() => navigate({})}>Back to Alphabet Island</button>} /> }
    </>}
  </div>;
}
