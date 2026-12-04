import { useMemo, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { collectionCatalog } from '../../content/practice';
import { cue } from '../../domain/audio';
import { generateQuestions } from '../../domain/questions/generation';
import { browserAudio } from '../../services/audio';
import { contractScope, lessonFixtures } from '../question-lab/fixtures';
import { cueTexts, exerciseFixtureContext, exerciseFixtures } from '../exercise-playground/fixtures';
import { fixtureAsset } from '../exercise-playground/preview-media';
import { Journey } from './Journey';
import '../../design/styles.css';

const fixtureIndex = 'mirona:practice-lab-fixture';
const settings = 'mirona:practice-lab-settings';
const fixtureProfile = 'mirona:practice-lab-profile';
function PracticeLab() {
  const [fixture, setFixture] = useState(() => sessionStorage.getItem(fixtureIndex) ?? contractScope.lessonId);
  const [seed, setSeed] = useState(() => sessionStorage.getItem(settings) ?? 'mirona-3c');
  const [empty, setEmpty] = useState(false);
  const [audioFailure, setAudioFailure] = useState(false);
  const [profile, setProfile] = useState(() => sessionStorage.getItem(fixtureProfile) ?? 'fixture-learner-1');
  const [audio] = useState(browserAudio);
  const chosen = lessonFixtures.find(row => row.scope.lessonId === fixture);
  const scope = chosen?.scope ?? contractScope;
  const bank = useMemo(() => chosen ? chosen.inputs.flatMap(item => generateQuestions(item, exerciseFixtureContext, 'practice-lab-pool').questions)
    .filter(q => !q.audio?.required || cueTexts[q.audio.id]) :
    exerciseFixtures, [chosen]);
  const collectionId = chosen?.title.toLowerCase().replaceAll(' ', '-');
  const collection = collectionCatalog.find(item => item.id === collectionId) ?? collectionCatalog[0];
  return <div className="practice-lab">
    <header className="journey-panel"><p className="journey-kicker">Mirona English · Development only</p>
      <h1>Practice Lab</h1><p>Synthetic sessions, exercise fixtures and local assessment diagnostics.</p></header>
    <section className="journey-panel practice-lab-tools" aria-label="Lab controls">
      <div className="practice-lab-fields">
        <label>Lesson fixture<select name="fixture" value={fixture} onChange={event => {
          setFixture(event.target.value); sessionStorage.setItem(fixtureIndex, event.target.value);
        }}><option value={contractScope.lessonId}>Exercise contracts</option>
          {lessonFixtures.map(row => <option key={row.scope.lessonId} value={row.scope.lessonId}>{row.title}</option>)}</select></label>
        <label>Seed<input name="seed" value={seed} maxLength={64} onChange={event => {
          setSeed(event.target.value); sessionStorage.setItem(settings, event.target.value);
        }} /></label>
        <label>Fixture profile<select name="fixture-profile" value={profile} onChange={event => {
          setProfile(event.target.value); sessionStorage.setItem(fixtureProfile, event.target.value);
        }}>
          <option value="fixture-learner-1">Learner One</option><option value="fixture-learner-2">Learner Two</option></select></label>
      </div>
      <div className="journey-actions">
        <button type="button" onClick={() => location.reload()}>Simulate reload</button>
        <label><input name="audio-failure" type="checkbox" checked={audioFailure} onChange={event => setAudioFailure(event.target.checked)} /> Simulate audio failure</label>
        <label><input name="empty-pool" type="checkbox" checked={empty} onChange={event => setEmpty(event.target.checked)} /> Exhaust pool</label>
      </div>
    </section>
    <Journey key={scope.lessonVersionId + ':' + profile} profileId={profile} scope={scope} bank={bank} context={exerciseFixtureContext}
      source="lab" collection={collection} audio={audio} resolveCue={id =>
        !audioFailure && cueTexts[id] ? cue(id, cueTexts[id]!) : undefined}
      resolveAsset={fixtureAsset} theme={{ layout: 'trail', skin: 'forest', motion: 'gentle' }} debug={{ seed, empty }} />
  </div>;
}
const root = document.getElementById('practice-lab');
if (root && import.meta.env.DEV) createRoot(root).render(<PracticeLab />);
