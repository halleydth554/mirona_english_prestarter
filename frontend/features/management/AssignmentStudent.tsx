import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router';
import { rolePermissions } from '../../domain/administration';
import type { Principal } from '../../domain/administration';
import { planChallenge, scopeLessons } from '../../domain/assignments';
import type { Assignment } from '../../domain/assignments';
import { studentAssignments } from '../../services/assignment-workspace';
import { browserAudio } from '../../services/audio';
import { practiceStorage } from '../../services/practice-storage';
import type { StoredPractice } from '../../services/practice-storage';
import { cue } from '../../domain/audio';
import { cueTexts } from '../exercise-playground/fixtures';
import { fixtureAsset } from '../exercise-playground/preview-media';
import { ExploreContent } from '../lesson/Lesson';
import { Journey } from '../practice/Journey';
import { assignmentEnvironment, assignmentProfile, reviewLessonIds, useWorkspace } from './assignment-data';
import { completedChallenge } from '../../domain/practice-progress';
import { alphabetCards, islandLesson } from '../../content/alphabet-island';
import { islandExerciseTheme, reviewArt } from '../../content/alphabet-review-media';
import { collectionCatalog } from '../../content/practice';
import { numberCues, numberLesson } from '../../content/number-express';
import { numberExerciseTheme } from '../../content/number-review-media';
import { NumberExplore } from '../lesson/NumberExplore';
import { studioCues, studioLesson } from '../../content/little-artist-studio';
import { studioArtCollection, studioExerciseTheme } from '../../content/studio-review-media';
import { StudioExplore } from '../lesson/StudioExplore';
import { ColorWorldExplore } from '../lesson/ColorWorldExplore';
import { colorWorldCue, colorWorldFor } from '../../content/color-worlds';
import { colorWorldThemes } from '../../content/color-world-media';
import type { ExerciseTheme } from '../exercises/ExerciseGame';
import '../lesson/alphabet-review.css';
import { previewDirectory } from './state';

const learnerKey = 'mirona:assignment-lab-learner';
const genericTheme: ExerciseTheme = { layout: 'trail', skin: 'forest', motion: 'gentle' };
const themes: Readonly<Record<string, ExerciseTheme>> = {
  [studioLesson.id]: studioExerciseTheme, [numberLesson.id]: numberExerciseTheme, [islandLesson.id]: islandExerciseTheme,
};
const themeForLesson = (id: string) => colorWorldThemes[id] ?? themes[id] ?? genericTheme;
const isSession = (attempt: StoredPractice, assignment: Assignment) =>
  attempt.session.header.assignment?.id === assignment.id && attempt.session.header.assignment.version === assignment.version;

export function AssignmentStudent() {
  const workspace = useWorkspace();
  const environment = useMemo(() => assignmentEnvironment(workspace), [workspace]);
  const [student, setStudent] = useState(() => sessionStorage.getItem(learnerKey) ?? 'learner-01');
  const [directory, setDirectory] = useState<Awaited<ReturnType<typeof previewDirectory>>>();
  const [history, setHistory] = useState<{ student: string; items: StoredPractice[] }>();
  const [problem, setProblem] = useState(false);
  const [picked, setPicked] = useState('');
  const [lesson, setLesson] = useState('');
  const [active, setActive] = useState('');
  const [explore, setExplore] = useState(false);
  const [audioFailure, setAudioFailure] = useState(false);
  const [audio] = useState(browserAudio);
  const reload = () => practiceStorage(environment.context, 'lab').list(assignmentProfile(student));
  useEffect(() => {
    let current = true;
    void Promise.all([previewDirectory(), reload()]).then(([directory, rows]) => {
      if (current) { setDirectory(directory); setHistory({ student, items: rows.items }); }
    }, () => { if (current) setProblem(true); });
    return () => { current = false; audio.stop(); };
  }, [environment.context, student, audio]);
  const attempts = history?.student === student ? history.items : [];
  const actor: Principal = { id: student, studentId: student, orgId: directory?.organization.id ?? '', role: 'student', permissions: rolePermissions.student };
  const currentAssignments = directory ? studentAssignments(actor, directory, workspace) : [];
  const old = directory ? studentAssignments(actor, directory, workspace, true).filter(row =>
    !currentAssignments.some(live => live.id === row.id && live.version === row.version) && attempts.some(attempt => isSession(attempt, row))) : [];
  const accessible = [...currentAssignments, ...old];
  const key = (row: Assignment) => row.id + ':' + row.version;
  const selected = accessible.find(row => key(row) === picked) ?? accessible[0];
  const locations = selected ? scopeLessons(selected.scope, environment) : [];
  const chosen = locations.find(row => row.lesson.id === lesson) ?? locations[0];
  const challenge = selected?.challenges.find(row => row.id === active);
  const scope = selected && environment.context.lessons.find(row => row.lessonVersionId === selected.lessonVersionIds[0]);
  const historical = Boolean(selected && old.includes(selected));
  const island = chosen?.lesson.id === islandLesson.id;
  const number = chosen?.lesson.id === numberLesson.id;
  const studio = chosen?.lesson.id === studioLesson.id;
  const colorWorld = colorWorldFor(chosen?.lesson.id);
  const completed = (id: string) => Boolean(selected && attempts.some(row => completedChallenge(row.session) &&
    isSession(row, selected) && row.session.header.assignment?.challengeId === id));
  const legacyChallenge = (id: string) => Boolean(selected && attempts.some(row => isSession(row, selected) &&
    row.session.header.assignment?.challengeId === id && row.session.status !== 'abandoned'));
  const pairs = selected && directory ? directory.students.filter(row =>
    studentAssignments({ ...actor, studentId: row.id, id: row.id }, directory, workspace).some(other => key(other) === key(selected))).slice(0, 2) : [];
  function reset() { setPicked(''); setLesson(''); setActive(''); setExplore(false); audio.stop(); }
  return <main className="practice-lab assignment-student" aria-label="Assignment Lab">
    <header className="journey-panel"><p className="journey-kicker">Development preview · Synthetic learners</p>
      <h1>Assignment Lab</h1><Link to="/teacher/assignment-builder">Back to Assignment Builder</Link>
      <div className="practice-lab-fields"><label>Simulate learner<select name="lab-student" value={student} onChange={event => {
        reset(); setStudent(event.target.value); sessionStorage.setItem(learnerKey, event.target.value);
      }}>{directory?.students.filter(row => row.status === 'active').map(row => <option key={row.id} value={row.id}>{row.displayName}</option>)}</select></label>
      {accessible.length > 1 && <label>Assignment<select name="lab-assignment" value={selected ? key(selected) : ''} onChange={event => {
        setPicked(event.target.value); setLesson(''); setActive(''); setExplore(false);
      }}>{accessible.map(row => <option key={key(row)} value={key(row)}>{row.title} · v{row.version}{old.includes(row) ? ' · history' : ''}</option>)}</select></label>}</div>
      {selected?.bank.some(row => row.audio?.required) && <label><input type="checkbox" checked={audioFailure}
        onChange={event => { audio.stop(); setAudioFailure(event.target.checked); }} /> Simulate audio failure</label>}
    </header>
    {problem ? <p role="alert">The preview directory could not open.</p> : !directory || history?.student !== student ? <p role="status">Opening assignments…</p> :
      !selected || !chosen ? <section className="journey-panel"><h2>No assignments for this learner</h2><p>A teacher can assign a challenge to this class.</p></section> :
        <><section className="journey-panel"><h2>{selected.title}</h2><p>{chosen.lesson.title} · v{selected.version}</p>
          {historical && <p>Earlier version · Resume or view existing attempts.</p>}
          {locations.length > 1 && <label>Lesson<select name="lab-lesson" value={chosen.lesson.id} onChange={event => {
            setLesson(event.target.value); setExplore(false); setActive('');
          }}>{locations.map(row => <option key={row.lesson.id} value={row.lesson.id}>{row.lesson.title}</option>)}</select></label>}
          <div className="journey-actions"><button type="button" onClick={() => { setActive(''); setExplore(!explore); }}>Explore &amp; Learn</button>
            {selected.challenges.map((row, index) => {
              const unlock = selected.completion === 'flexible' || selected.challenges.slice(0, index).every(item => completed(item.id));
              return <button type="button" key={row.id} disabled={!unlock || historical && !legacyChallenge(row.id)}
                onClick={() => { setExplore(false); setActive(row.id); }}>Challenge {index + 1}{completed(row.id) ? ' · Completed' : ''}</button>;
            })}</div></section>
          {explore && (colorWorld ? <ColorWorldExplore key={colorWorld.lesson.id} world={colorWorld} audio={audio}
            preferences={{ speed: 'normal', effects: true }} /> : studio ? <StudioExplore audio={audio} preferences={{ speed: 'normal', effects: true }} /> :
            number ? <NumberExplore audio={audio} preferences={{ speed: 'normal', effects: true }} /> :
            <ExploreContent key={chosen.lesson.id} lesson={chosen.lesson} audio={audio}
            preferences={{ speed: 'normal', effects: true }} resolveArt={island ? reviewArt : undefined} />)}
          {!explore && challenge && scope && <Journey key={[student, key(selected), challenge.id].join(':')}
            profileId={assignmentProfile(student)} scope={scope} bank={selected.bank} context={environment.context} source="lab"
            assigned={{ assignment: historical ? { ...selected, allowRetakes: false } : selected, challenge }}
            theme={themeForLesson(chosen.lesson.id)} themeForLesson={themeForLesson} audio={audio}
            tutorials={selected.bank.some(row => reviewLessonIds.has(row.lessonId))} onBack={() => setActive('')}
            collection={studio ? studioArtCollection : collectionCatalog.find(row => row.id === chosen.lesson.id)}
            resolveCue={id => audioFailure ? undefined : colorWorldCue(id) ?? studioCues.find(row => row.id === id) ??
              alphabetCards.find(row => row.letter.id === id)?.letter ?? numberCues.find(row => row.id === id) ??
              (cueTexts[id] ? cue(id, cueTexts[id]!) : undefined)}
            resolveAsset={id => reviewArt(id) ?? fixtureAsset(id)}
            resultLinks={!historical && selected.challenges[selected.challenges.indexOf(challenge) + 1] &&
              <button type="button" onClick={() => void reload().then(rows => {
                setHistory({ student, items: rows.items });
                setActive(selected.challenges[selected.challenges.indexOf(challenge) + 1]!.id);
              }, () => setProblem(true))}>Next Challenge</button>}
            links={<button type="button" onClick={() => {
              setActive(''); void reload().then(rows => setHistory({ student, items: rows.items }), () => setProblem(true));
            }}>Back to challenges</button>} />}
          {pairs && pairs.length === 2 && selected.challenges[0] && <details className="journey-panel"><summary>Compare example question sets</summary>
            {pairs.map(row => <p key={row.id}>{row.displayName} · {planChallenge(selected, selected.challenges[0]!, environment.context,
              'compare:' + row.id, row.id, [], Date.now()).entries.map(item => item.question.questionId).join(', ')}</p>)}
          </details>}
        </>}
  </main>;
}
