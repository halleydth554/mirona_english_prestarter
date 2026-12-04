import { lazy, Suspense, useMemo, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { cue } from '../../domain/audio';
import { generateQuestions } from '../../domain/questions/generation';
import { seeded, shuffle } from '../../domain/questions/keys';
import { difficulties, exerciseTypes } from '../../domain/questions/schema';
import type { ExerciseType, Question } from '../../domain/questions/schema';
import type { ExerciseEvent } from '../../domain/questions/interaction';
import { validateQuestion } from '../../domain/questions/validation';
import { browserAudio } from '../../services/audio';
import type { ExerciseTheme } from '../exercises/ExerciseGame';
import { fixtureAsset } from './preview-media';
import { lessonFixtures } from '../question-lab/fixtures';
import { cueTexts, exerciseFixtureContext, exerciseFixtures } from './fixtures';
import milo from '../../assets/mascot/milo.svg';
import factory from '../../assets/game/factory.svg';
import './styles.css';

const ExerciseGame = lazy(() => import('../exercises/ExerciseGame').then(module => ({ default: module.ExerciseGame })));
const label = (value: string) => value.split('-').map(word => word.charAt(0).toUpperCase() + word.slice(1)).join(' ');
const themes = {
  explorer: { layout: 'trail', skin: 'forest', motion: 'gentle', mascot: { ready: { src: milo, alt: '' } } },
  artist: { layout: 'studio', skin: 'clay', motion: 'gentle' },
  factory: { layout: 'workbench', skin: 'blueprint', motion: 'gentle' },
  contrast: { layout: 'trail', skin: 'forest', motion: 'gentle', colors: { accent: '#102e28', surface: '#e3efe8', panel: '#ffffff' } },
} as const satisfies Record<string, ExerciseTheme>;
type ThemeId = keyof typeof themes;

function Playground() {
  const [exercise, setExercise] = useState<ExerciseType>('look-and-choose');
  const [lesson, setLesson] = useState('');
  const [difficulty, setDifficulty] = useState('');
  const [seed, setSeed] = useState('mirona-3b');
  const [themeId, setTheme] = useState<ThemeId>('explorer');
  const [motion, setMotion] = useState(false);
  const [scenario, setScenario] = useState('');
  const [current, setCurrent] = useState<Question>();
  const [index, setIndex] = useState(0);
  const [run, setRun] = useState(0);
  const [events, setEvents] = useState<ExerciseEvent[]>([]);
  const [audio] = useState(browserAudio);
  const fixture = lessonFixtures.find(item => item.scope.lessonId === lesson);
  const pool = useMemo(() => {
    const inventory = fixture ? fixture.inputs.flatMap(input => generateQuestions(input, exerciseFixtureContext, seed).questions) : exerciseFixtures;
    return inventory.filter(q => q.exerciseType === exercise && (!difficulty || q.difficulty === difficulty));
  }, [fixture, exercise, difficulty, seed]);
  const bank = useMemo(() => fixture ? shuffle(pool, seeded(seed + ':playground')) : pool, [fixture, pool, seed]);
  const result = current && validateQuestion(current, exerciseFixtureContext);
  const basis = themes[themeId];
  const theme: ExerciseTheme = {
    ...basis, motion: motion ? 'static' : basis.motion,
    reward: exercise === 'build-something' ? { src: factory, alt: 'Prototype Shape Factory reward' } : undefined,
  };
  function load(next: number) {
    const item = bank.length ? bank[next % bank.length] : undefined;
    setCurrent(item && (scenario === 'invalid' ? { ...item, contentKey: 'invalid' } : item));
    setIndex(next);
    setRun(previous => previous + 1);
    setEvents([]);
  }
  function clear() { setCurrent(undefined); setIndex(0); setEvents([]); }
  function setType(type: ExerciseType) { setExercise(type); setLesson(''); clear(); }
  return <main className="playground">
    <header className="playground-header"><div><p className="playground-brand">Mirona English</p><h1>Exercise Playground</h1>
      <p>Development only · Synthetic fixtures and prototype assets</p></div></header>
    <section className="playground-panel" aria-label="Exercise setup">
      <div className="playground-fields">
        <label>Exercise type<select name="type" value={exercise} onChange={event => setType(event.target.value as ExerciseType)}>
          {exerciseTypes.map(type => <option key={type} value={type}>{label(type)}</option>)}</select></label>
        <label>Lesson fixture<select name="lesson" value={lesson} onChange={event => { setLesson(event.target.value); clear(); }}>
          <option value="">Exercise contracts</option>{lessonFixtures.filter(item => item.scope.exercises.includes(exercise)).map(item =>
            <option key={item.scope.lessonId} value={item.scope.lessonId}>{item.title}</option>)}</select></label>
        <label>Theme<select name="theme" value={themeId} onChange={event => setTheme(event.target.value as ThemeId)}>
          {Object.keys(themes).map(type => <option key={type} value={type}>{label(type)}</option>)}</select></label>
        <label>Difficulty<select name="difficulty" value={difficulty} onChange={event => { setDifficulty(event.target.value); clear(); }}>
          <option value="">Mixed</option>{difficulties.map(value => <option key={value}>{value}</option>)}</select></label>
        <label>Seed<input name="seed" value={seed} maxLength={64} onChange={event => { setSeed(event.target.value); clear(); }} /></label>
        <label>Test scenario<select name="scenario" value={scenario} onChange={event => { setScenario(event.target.value); clear(); }}>
          <option value="">Use device audio and fixture assets</option><option value="audio">Audio unavailable</option>
          <option value="asset">Visual asset unavailable</option><option value="invalid">Invalid question</option></select></label>
      </div>
      <div className="playground-actions">
        <button type="button" className="playground-main" disabled={!pool.length} onClick={() => load(0)}>Generate question</button>
        <button type="button" disabled={!current || pool.length < 2} onClick={() => load(index + 1)}>Next fixture</button>
        <label className="motion-checkbox"><input name="motion" type="checkbox" checked={motion} onChange={event => setMotion(event.target.checked)} /> Reduce motion</label>
        <span>{bank.length} candidates</span>
      </div>
    </section>
    {!current && <p role="status">{pool.length ? 'Generate a question to start.' : 'No fixtures match the selected filters.'}</p>}
    {result?.errors.length ? <section className="playground-panel" aria-label="Validation results">
      <h2>Validation blocked this question</h2><ul>{result.errors.map(issue =>
        <li key={issue.code + issue.path}>{issue.code} · {issue.path} · {issue.message}</li>)}</ul>
    </section> : result?.question && <>
      <Suspense fallback={<p role="status">Loading the renderer…</p>}>
        <ExerciseGame question={result.question} seed={seed} runId={'run-' + run} profileKey="fixture-profile" theme={theme}
          resolveAsset={scenario === 'asset' ? () => undefined : fixtureAsset} audioPlayer={audio} resolveCue={id =>
            scenario === 'audio' || !cueTexts[id] ? undefined : cue(id, cueTexts[id]!)}
          onEvent={event => setEvents(rows => [...rows, event])} />
      </Suspense>
      <details className="playground-panel"><summary>Validation and emitted events</summary>
        <p>Validated {result.question.questionId} · {result.warnings.length} warnings</p>
        <pre data-events>{JSON.stringify(events, null, 2)}</pre>
      </details>
    </>}
  </main>;
}
const root = document.getElementById('exercise-playground');
if (root && import.meta.env.DEV) createRoot(root).render(<Playground />);
