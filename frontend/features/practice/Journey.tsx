import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { modeLabels, planSession, practiceDay, runKey, sameChallenge, transition, validSettings } from '../../domain/session';
import { resolveTutorial } from '../../domain/tutorials';
import type { Tutorial } from '../../domain/tutorials';
import type { Mode, PracticeConfig, SessionCommand, SessionHeader } from '../../domain/session';
import { historyFor, lessonProgress, mastery, measure, mistakes } from '../../domain/practice-progress';
import type { CollectionDefinition } from '../../domain/practice-progress';
import type { LessonScope, Question, ValidationContext } from '../../domain/questions/schema';
import type { AudioCue, AudioSpeed } from '../../domain/audio';
import { practiceStorage } from '../../services/practice-storage';
import type { StoredPractice } from '../../services/practice-storage';
import type { AudioPlayer, ExerciseTheme } from '../exercises/ExerciseGame';
import { planChallenge } from '../../domain/assignments';
import type { Assignment, AssignmentLink, Challenge } from '../../domain/assignments';
import { formatLabel as label, PracticeSetup } from './PracticeSetup';
import './journey.css';

const ExerciseGame = lazy(() => import('../exercises/ExerciseGame').then(module => ({ default: module.ExerciseGame })));
const GameTutorial = lazy(() => import('../exercises/GameTutorial').then(module => ({ default: module.GameTutorial })));
const resumable = (row: StoredPractice) => !['completed', 'abandoned'].includes(row.session.status);

interface Props {
  profileId: string; scope: LessonScope; bank: readonly Question[]; context: ValidationContext;
  theme: ExerciseTheme; collection?: CollectionDefinition;
  themeForLesson?: (lessonId: string) => ExerciseTheme;
  catalogCollections?: Readonly<Record<string, CollectionDefinition | undefined>>;
  audio: AudioPlayer; speed?: AudioSpeed; resolveCue: (id: string, assetId: string | undefined, version: number) => AudioCue | undefined;
  resolveAsset: (id: string) => string | undefined;
  initialMode?: Mode; source: 'published' | 'lab'; view?: 'collection' | 'progress' | 'practice' | 'results';
  links?: ReactNode; resultLinks?: ReactNode; debug?: { seed: string; empty: boolean };
  assigned?: { assignment: Assignment; challenge: Challenge };
  tutorials?: boolean; onBack?: () => void;
}

export function CollectionShelf({ collection, owned }: { collection: CollectionDefinition; owned: ReadonlySet<string> }) {
  return <section className="collection-shelf" data-collection={collection.id} aria-label={collection.title}>
    <h2>{collection.title}</h2><p>{collection.items.filter(item => owned.has(item.id)).length} of {collection.items.length} collected</p>
    <ul>{collection.items.map(item => <li key={item.id} data-earned={owned.has(item.id)}>
      {owned.has(item.id) && item.art ? <img className="collection-art" src={item.art} alt="" /> :
        <span aria-hidden="true">{owned.has(item.id) ? item.mark : '·'}</span>}
      <small>{owned.has(item.id) ? item.title : 'To discover'}</small>
    </li>)}</ul>
  </section>;
}

export function Journey(props: Props) {
  const { profileId, scope, bank, context, audio, source, debug, collection, assigned } = props;
  const assignmentLink: AssignmentLink | undefined = assigned && { id: assigned.assignment.id, version: assigned.assignment.version,
    challengeId: assigned.challenge.id, lessonVersionIds: assigned.assignment.lessonVersionIds, allowRetakes: assigned.assignment.allowRetakes,
    assignmentTitle: assigned.assignment.title };
  const repository = useMemo(() => practiceStorage(context, source, props.catalogCollections ?? (collection ? { [scope.lessonId]: collection } : {})),
    [context, source, props.catalogCollections, scope.lessonId, collection]);
  const [list, setList] = useState<Awaited<ReturnType<typeof repository.list>>>();
  const [current, setCurrent] = useState<StoredPractice>();
  const stored = useRef<StoredPractice | undefined>(undefined);
  const queue = useRef<Promise<void>>(Promise.resolve());
  const live = useRef(false);
  const blocked = useRef(false);
  const startLock = useRef(false);
  const opened = useRef(false);
  const pendingAction = useRef(false);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState('');
  const [showSetup, setShowSetup] = useState(false);
  const [confirm, setConfirm] = useState(false);
  const [mode, setMode] = useState<Mode>(props.initialMode ?? 'quick');
  const [difficulty, setDifficulty] = useState<PracticeConfig['difficulty']>('mixed');
  const skills = [...new Set(bank.flatMap(q => [q.primarySkill, ...q.skillTags]))];
  const types = [...new Set(bank.map(q => q.exerciseType))];
  const [skill, setSkill] = useState('');
  const [exercise, setExercise] = useState<PracticeConfig['exercise']>();
  const [selection, setSelection] = useState<ReturnType<typeof planSession>>();
  const [version, setVersion] = useState(0);
  const stamp = useRef<number | undefined>(undefined);
  const heading = useRef<HTMLHeadingElement>(null);
  const [tutorial, setTutorial] = useState<{ content: Tutorial; help: boolean; theme: ExerciseTheme }>();
  const tutorialOpen = useRef(false);
  const activate = (row: StoredPractice | undefined) => { stored.current = row; setCurrent(row); };

  useEffect(() => {
    let attached = true;
    live.current = true;
    repository.list(profileId).then(rows => {
      if (!attached) return;
      setList(rows);
      if (props.view === 'results') activate(rows.items.find(row => row.session.status === 'completed' &&
        row.session.header.lessonVersionId === scope.lessonVersionId));
    },
      () => { if (attached) setProblem('Your saved trails could not be opened.'); });
    return () => { attached = false; live.current = false; audio.stop(); };
  }, [repository, profileId, audio, version, props.view, scope.lessonVersionId]);

  const rows = list?.items.map(item => item.session) ?? [];
  const history = rows.filter(row => row.header.curriculumId === scope.curriculumId);
  const completed = history.filter(row => row.header.lessonVersionId === scope.lessonVersionId && row.status === 'completed' &&
    (!assigned || sameChallenge(assignmentLink, row.header.assignment)));
  const older = history.filter(row => row.header.lessonId === scope.lessonId && row.header.lessonVersionId !== scope.lessonVersionId && row.status === 'completed');
  const previous = list?.items.find(row => row.record.header.lessonVersionId === scope.lessonVersionId &&
    row.record.header.curriculumId === scope.curriculumId && sameChallenge(assignmentLink, row.record.header.assignment) && resumable(row));
  const daily = list?.items.find(row => row.record.header.lessonVersionId === scope.lessonVersionId &&
    row.record.header.curriculumId === scope.curriculumId && row.record.header.settings.mode === 'daily' &&
    row.session.status !== 'abandoned' && practiceDay(row.record.header.createdAt) === practiceDay(Date.now()));
  const events = list?.earned.filter(event => event.curriculumId === scope.curriculumId) ?? [];
  const owned = new Set(events.filter(event => event.collectionId === collection?.id).flatMap(event => event.itemId ?? []));
  const errors = mistakes(history, profileId, scope.curriculumId, scope.lessonId);
  const progress = lessonProgress(history, bank, scope.lessonVersionId);

  function refresh() {
    blocked.current = false;
    setProblem('');
    setList(undefined);
    activate(undefined);
    setVersion(value => value + 1);
  }
  const fail = (error: unknown) => {
    blocked.current = true;
    if (live.current) setProblem(error instanceof Error ? error.message : 'Your trail could not be saved.');
  };
  const enqueue = useCallback((id: string, operation: (row: StoredPractice) => readonly SessionCommand[]) => {
    queue.current = queue.current.then(async () => {
      const row = stored.current;
      if (blocked.current || !row || row.session.header.id !== id) return;
      const commands = operation(row);
      if (!commands.length) return;
      const next = await repository.append(row, commands);
      stored.current = next;
      if (live.current) {
        setCurrent(next);
        setList(existing => existing && { ...existing, items: [next, ...existing.items.filter(item => item.record.header.id !== id)],
          earned: [...existing.earned, ...(next.earned ?? [])] });
      }
    }).catch(fail);
    return queue.current;
  }, [repository]);

  function settings(): PracticeConfig {
    return { mode, difficulty, skill: mode === 'skill' ? skill || skills[0] : skill || undefined,
      exercise: mode === 'exercise' ? exercise || types[0] : exercise };
  }
  async function start(afterTutorial = false) {
    if (startLock.current || !list) return;
    if (assigned && props.tutorials && !afterTutorial) {
      const representative = bank.find(q => q.exerciseType === assigned.challenge.exercise &&
        (!assigned.challenge.skill || q.primarySkill === assigned.challenge.skill || q.skillTags.includes(assigned.challenge.skill)));
      audio.stop();
      tutorialOpen.current = true;
      const theme = representative ? props.themeForLesson?.(representative.lessonId) ?? props.theme : props.theme;
      setTutorial({ content: resolveTutorial(assigned.challenge.exercise, theme.concept, representative), help: false, theme });
      return;
    }
    startLock.current = true;
    setBusy(true);
    try {
      const options: PracticeConfig = assigned ? { mode: 'exercise', exercise: assigned.challenge.exercise,
        difficulty: assigned.challenge.difficulty ?? 'mixed', skill: assigned.challenge.skill } : settings();
      if (!validSettings(options)) return;
      const now = Date.now();
      const seed = debug?.seed.trim() || crypto.randomUUID();
      const selected = assigned ? planChallenge(assigned.assignment, assigned.challenge, context, seed, profileId,
        historyFor(history, profileId, scope.curriculumId), now, source === 'lab' && context.localSpeech ? 'lab' : 'published') :
        planSession(debug?.empty ? [] : bank, context, { ...scope, settings: options, seed, profileId, now, source,
        history: historyFor(history, profileId, scope.curriculumId),
        mistakeTopics: [...new Set(errors.flatMap(row => row.topics.filter(topic => topic.startsWith('vocabulary:') ||
          topic.startsWith('grammar:') || (!row.question.vocabularyTags.length && topic.startsWith('skill:')))))],
        mistakeKeys: [...new Set(errors.map(row => row.question.contentKey))],
      });
      setSelection(selected);
      if (!selected.entries.length || assigned && selected.entries.length !== assigned.challenge.count) return;
      const header: SessionHeader = { schema: 1, id: crypto.randomUUID(), profileId, curriculumId: scope.curriculumId,
        lessonId: scope.lessonId, lessonVersionId: scope.lessonVersionId, settings: options, seed, createdAt: now,
        requested: selected.requested, questions: selected.entries.map(row => row.question), source: 'local-practice', policy: 'practice-v1',
        assignment: assignmentLink };
      const row = await repository.create(header);
      if (!live.current) return;
      activate(row);
      setList(existing => existing && { ...existing, items: [row, ...existing.items.filter(item => item.record.header.id !== row.record.header.id)] });
      setShowSetup(false);
    } catch (error) { fail(error); }
    finally { startLock.current = false; if (live.current) setBusy(false); }
  }
  useEffect(() => {
    if (!assigned || !list || opened.current || problem) return;
    opened.current = true;
    const recent = previous ?? list.items.find(row => row.record.header.id === completed[0]?.header.id);
    if (recent) activate(recent);
    else void start();
  }, [assigned, list, problem, previous, completed]);

  function flushTime(row: StoredPractice, now: number): SessionCommand[] {
    const before = stamp.current;
    stamp.current = !tutorialOpen.current && document.visibilityState === 'visible' && row.session.status === 'in-progress' ? performance.now() : undefined;
    const elapsed = before === undefined ? 0 : Math.min(30_000, Math.max(0, Math.round(performance.now() - before)));
    return elapsed && row.session.status === 'in-progress' ? [{ type: 'time', index: row.session.index, ms: elapsed, at: now }] : [];
  }

  useEffect(() => {
    const id = current?.session.header.id;
    if (!id || current.session.status !== 'in-progress') { stamp.current = undefined; return; }
    stamp.current = !tutorialOpen.current && document.visibilityState === 'visible' ? performance.now() : undefined;
    const flush = (event?: Event) => {
      const checkpoint = stamp.current;
      const elapsed = checkpoint === undefined ? 0 : Math.min(30_000, Math.max(0, Math.round(performance.now() - checkpoint)));
      stamp.current = !tutorialOpen.current && document.visibilityState === 'visible' ? performance.now() : undefined;
      if (document.visibilityState !== 'visible') audio.stop();
      const hiding = !tutorialOpen.current && event?.type === 'visibilitychange' && document.visibilityState !== 'visible';
      if (!elapsed && !hiding) return;
      const index = current.session.index;
      void enqueue(id, row => {
        if (row.session.status !== 'in-progress' || row.session.index !== index) return [];
        const at = Math.max(Date.now(), row.session.updatedAt);
        return [...(elapsed ? [{ type: 'time', index, ms: elapsed, at } as const] : []),
          ...(hiding ? [{ type: 'interrupt', at } as const] : [])];
      });
    };
    const timer = window.setInterval(flush, 10_000);
    document.addEventListener('visibilitychange', flush);
    window.addEventListener('pagehide', flush);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', flush);
      window.removeEventListener('pagehide', flush);
    };
  }, [current?.session.header.id, current?.session.status, current?.session.index, audio, enqueue]);

  function showHelp(row: StoredPractice, question: Question) {
    audio.stop();
    tutorialOpen.current = true;
    const time = flushTime(row, Math.max(Date.now(), row.session.updatedAt));
    if (time.length) void enqueue(row.session.header.id, latest => latest.session.index === row.session.index ? time : []);
    const theme = props.themeForLesson?.(question.lessonId) ?? props.theme;
    setTutorial({ content: resolveTutorial(question.exerciseType, theme.concept, question), help: true, theme });
  }

  function closeTutorial() {
    if (!tutorial) return;
    audio.stop();
    tutorialOpen.current = false;
    setTutorial(undefined);
    if (tutorial.help) {
      stamp.current = document.visibilityState === 'visible' ? performance.now() : undefined;
    } else {
      try { localStorage.setItem(seenTutorialKey(tutorial.content), '1'); } catch { /* preferences may be unavailable */ }
      void start(true);
    }
  }

  function command(type: 'pause' | 'resume' | 'next' | 'abandon' | 'skip', id: string) {
    if (pendingAction.current) return;
    pendingAction.current = true;
    if (type !== 'resume') audio.stop();
    setBusy(true);
    void enqueue(id, row => {
      const at = Math.max(Date.now(), row.session.updatedAt);
      const action = { type, at };
      return transition(row.session, action) ? [...flushTime(row, at), action] : [];
    }).finally(() => {
      pendingAction.current = false;
      if (live.current) { setBusy(false); heading.current?.focus(); }
    });
  }

  if (problem) return <section className="journey-panel"><h2>Your trail is saved on this device</h2>
    <p role="alert">{problem}</p><button type="button" onClick={refresh}>Reload saved trails</button>{props.links}</section>;
  if (!list) return <p role="status">Opening your learning trail…</p>;
  const session = current?.session;
  const question = session?.header.questions[session.index];
  const result = session?.status === 'completed' ? measure(session) : undefined;
  function seenTutorialKey(tutorial: Tutorial) { return 'mirona:tutorial:' + JSON.stringify([profileId, tutorial.id, tutorial.version]); }
  let returning = false;
  try { returning = !!tutorial && localStorage.getItem(seenTutorialKey(tutorial.content)) === '1'; } catch { /* use the full tutorial */ }
  const earned = events.filter(event => event.sessionId === session?.header.id);
  const newItem = collection?.items.find(item => earned.some(event => event.itemId === item.id));
  if (props.view === 'collection') return collection ? <CollectionShelf collection={collection} owned={owned} /> : <p>No collection is available for this lesson yet.</p>;
  if (props.view === 'progress') return <section className="journey-panel"><h2>Lesson progress</h2>
    <p>{progress.covered} of {progress.available} questions explored · {progress.completed} practice sessions finished</p>
    <p>{progress.vocabulary.seen.length} of {progress.vocabulary.available.length} words practiced · {progress.days} practice days</p>
    <p>{progress.skills.seen.length} of {progress.skills.available.length} skills explored</p>
    {older.length > 0 && <p>{older.length} practice sessions from earlier lesson versions</p>}
    {progress.activities.map(activity => <p key={activity.id}>{activity.seen} of {activity.count} questions explored in {label(activity.id ?? '')}</p>)}
    {props.links}</section>;

  return <section className="journey" aria-label="Practice trail">
    {tutorial && <Suspense fallback={<p role="status">Opening How to Play…</p>}>
      <GameTutorial key={tutorial.content.id} tutorial={tutorial.content} audio={audio} theme={tutorial.theme}
        profile={profileId} speed={props.speed} help={tutorial.help} returning={returning} onClose={closeTutorial} onBack={props.onBack} />
    </Suspense>}
    {Boolean(list.unavailable.length) && <aside className="journey-note">
      <p role="status">A saved version could not be opened. You can start a new trail.</p>
      <button type="button" onClick={() => void repository.quarantine(profileId, list.unavailable[0]!).then(refresh, fail)}>Set unavailable trail aside</button>
    </aside>}
    {result && session && !showSetup ? <section className="journey-panel journey-results">
      <p className="journey-kicker">Trail complete</p><h2 ref={heading} tabIndex={-1}>Look how far you came!</h2>
      <p>{result.completed} of {result.assigned} activities solved</p>
      {result.skipped > 0 && <p>{result.skipped} skipped · {result.answered} activities answered</p>}
      {result.byUnit.filter(row => row.eligible > 0).length === 1 && result.firstAccuracy !== null &&
        <p>{Math.round(result.firstAccuracy * 100)}% right on the first try</p>}
      {newItem && <div className="journey-new-item">
        {newItem.art ? <img className="collection-art" src={newItem.art} alt="" /> : <span aria-hidden="true">{newItem.mark}</span>}
        <div><strong>{newItem.title}</strong><p>Added to {collection?.title}</p></div>
      </div>}
      <ul>{earned.filter(event => event.type !== 'collectible').map(event =>
        <li key={event.id}>{event.type === 'star' ? event.count + ' ' + event.title.toLowerCase() + (event.count === 1 ? '' : 's') : event.title}</li>)}</ul>
      <div className="journey-actions">
        {(!assigned || assigned.assignment.allowRetakes) && <button type="button" disabled={busy} onClick={() => {
          if (assigned) void start();
          else { activate(undefined); setShowSetup(true); }
        }}>Play again</button>}
        {!assigned && import.meta.env.DEV && <button type="button" onClick={() => { activate(undefined); setMode('mistakes'); setShowSetup(true); }}>Practice mistakes</button>}
        {props.resultLinks}
        {props.links}
      </div>
      {collection && <CollectionShelf collection={collection} owned={owned} />}
    </section> : session && question && !['abandoned', 'completed'].includes(session.status) && !showSetup ?
      <>
        <header className="journey-panel journey-running"><div><h2 tabIndex={-1} ref={heading}>{assigned?.challenge.exercise === 'mixed-review' ?
          'Mixed Review' : assigned ? 'Challenge' : modeLabels[session.header.settings.mode]}</h2>
          <p>Activity {session.index + 1} of {session.header.questions.length}</p></div>
          <progress max={session.header.questions.length} value={session.rounds.filter(row => row.outcome).length} aria-label="Practice progress" />
          {session.header.questions.length < session.header.requested && session.header.settings.mode !== 'endless' &&
            <p>This trail has {session.header.questions.length} available activities.</p>}
        </header>
        {session.status === 'paused' || session.status === 'interrupted' || session.status === 'error' ?
          <div className="journey-panel"><p>Your trail is paused.</p>
          <button type="button" disabled={busy} onClick={() => command('resume', session.header.id)}>Resume trail</button></div> :
          session.rounds[session.index]?.outcome === 'skipped' ? <p role="status">This activity was skipped. You can keep going.</p> :
          <Suspense fallback={<p role="status">Getting the activity ready…</p>}>
            <ExerciseGame question={question} seed={session.header.seed} runId={runKey(session.header, session.index)} profileKey={profileId}
              hosted suspended={tutorial?.help} initialSpeed={props.speed}
              theme={props.themeForLesson?.(question.lessonId) ?? props.theme} audioPlayer={audio} resolveCue={props.resolveCue} resolveAsset={props.resolveAsset}
              snapshot={session.rounds[session.index]?.snapshot}
              onUpdate={(events, snapshot) => {
                if (session.status !== 'in-progress') return;
                if (snapshot.schema !== 1) return;
                const index = session.index;
                void enqueue(session.header.id, row => {
                  if (row.session.status !== 'in-progress' || row.session.index !== index) return [];
                  if (!events.length && JSON.stringify(row.session.rounds[index]?.snapshot) === JSON.stringify(snapshot)) return [];
                  const at = Math.max(Date.now(), row.session.updatedAt);
                  return [...(events.length ? flushTime(row, at) : []),
                    ...(events.some(event => event.type === 'attempt') ? [{ type: 'submit', at } as const] : []),
                    { type: 'update', index, events, snapshot, at }];
                });
              }} />
          </Suspense>}
        <div className="journey-actions">
          {props.tutorials && current && <button type="button" className="journey-secondary"
            onClick={() => showHelp(current, question)}>How to Play</button>}
          {session.status === 'feedback' && <button type="button" disabled={busy} onClick={() => command('next', session.header.id)}>
            {session.index + 1 === session.header.questions.length ? 'See my results' : 'Next activity'}</button>}
          {session.status === 'in-progress' && <button type="button" className="journey-secondary" disabled={busy}
            onClick={() => command('pause', session.header.id)}>Pause trail</button>}
          {session.status === 'in-progress' && <button type="button" className="journey-secondary" disabled={busy}
            onClick={() => command('skip', session.header.id)}>Skip for now</button>}
          <button type="button" className="journey-secondary" onClick={() => setConfirm(!confirm)}>Leave trail</button>
          {confirm && <button type="button" onClick={() => { command('abandon', session.header.id); setConfirm(false); }}>End this trail</button>}
          {props.links}
        </div>
      </> :
      assigned ? <section className="journey-panel"><h2>{selection && !selection.entries.length ? 'This challenge is unavailable' : 'Getting your challenge ready…'}</h2>
        {session?.status === 'abandoned' && <button type="button" onClick={() => void start()}>Start again</button>}{props.links}</section> :
      import.meta.env.DEV && debug ? <section className="journey-panel"><h2>Choose your trail</h2>
        {previous && <p><button type="button" onClick={() => { activate(previous); setShowSetup(false); }}>Continue trail</button></p>}
        {completed.length > 0 && <p><button type="button" className="journey-secondary" onClick={() =>
          { activate(list.items.find(row => row.session.header.id === completed[0]?.header.id)); setShowSetup(false); }}>See last results</button></p>}
        {bank.length ? <form onSubmit={event => { event.preventDefault(); void start(); }}>
          <PracticeSetup settings={{ mode, difficulty, skill, exercise }} skills={skills} types={types} onChange={next => {
            setMode(next.mode); setDifficulty(next.difficulty); setSkill(next.skill ?? ''); setExercise(next.exercise); setSelection(undefined);
          }} />
          {mode === 'mistakes' && !errors.length && <p>Nothing to revisit yet. Try another trail to get started.</p>}
          {mode === 'daily' && daily ? <button type="button" onClick={() => { activate(daily); setShowSetup(false); }}>
            {daily.session.status === 'completed' ? 'Today’s results' : 'Continue today’s trail'}</button> :
            <button type="submit" disabled={busy}>Start practice</button>}
          {selection && !selection.entries.length && <p role="status">No activities match these choices. Try a different trail.</p>}
        </form> : <p>Practice activities are waiting for approved lesson content.</p>}
        <p>{progress.covered} of {progress.available} activities explored · {progress.completed} sessions finished</p>
        {props.links}
      </section> : <p>Choose an assigned challenge from the lesson page.</p>}
    {import.meta.env.DEV && debug && <details className="journey-panel"><summary>Practice diagnostics</summary>
      <pre data-practice-inspect>{JSON.stringify({ selection, session, journal: current?.record.journal, assessment: session && measure(session),
        mastery: mastery(history, profileId, scope.curriculumId, bank, Date.now()), mistakes: errors.length, rewards: events }, null, 2)}</pre></details>}
  </section>;
}
