import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router';
import { useStudent } from '../../app/student-state';
import { useLesson, PendingActivity } from '../lesson/Lesson';
import type { Activity, Lesson } from '../../domain/catalog';
import { lessonPath } from '../../domain/catalog';
import { answerQuestion, completedRounds, RECORD_VERSION } from '../../domain/learning';
import type { Attempt, SessionSnapshot } from '../../domain/learning';
import { ActionLink, Button, FeedbackPanel, GameShell, LessonHeader, Modal, ProgressBar, Reward } from '../../design/components';
import { AudioButton } from '../../design/audio-button';
import { EmptyState, ErrorState, LoadingState } from '../../design/states';
import { InvalidSnapshot } from '../../services/storage';
import { cue } from '../../domain/audio';

type Mixed = Extract<Activity, { kind: 'mixed' }>;
type Loaded = { snapshot: SessionSnapshot; incompatible: boolean } | { error: string; damaged: boolean };

export function MixedPage() {
  const { course, unit, lesson } = useLesson();
  const { active } = useStudent();
  const activity = lesson.activities.find(item => item.kind === 'mixed');
  if (!activity) return <PendingActivity title="Mixed Practice" />;
  if (!active) return <EmptyState title="Choose a learning profile">
    <p>A profile keeps your progress available on this device.</p><ActionLink to="/profile">Open profiles</ActionLink>
  </EmptyState>;
  return <Practice key={active.id + ':' + lesson.id + ':' + activity.id} profileId={active.id} lesson={lesson} activity={activity}
    resultsPath={lessonPath(course, unit, lesson) + '/results'} />;
}

function Practice({ profileId, lesson, activity, resultsPath }: { profileId: string; lesson: Lesson; activity: Mixed; resultsPath: string }) {
  const { storage, audio, preferences } = useStudent();
  const navigate = useNavigate();
  const [loaded, setLoaded] = useState<Loaded>();
  const [version, setVersion] = useState(0);
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState(false);
  const [confirmation, setConfirmation] = useState(false);
  const lock = useRef(false);
  const live = useRef(false);
  const heading = useRef<HTMLHeadingElement>(null);
  const refocus = useRef(false);

  function refresh() {
    setLoaded(undefined); setNotice(''); setVersion(value => value + 1);
  }

  useEffect(() => {
    let attached = true;
    live.current = true;
    storage.session(profileId, activity.id).then(saved => {
      if (!attached) return;
      const snapshot = saved ?? {
        schema: RECORD_VERSION,
        id: crypto.randomUUID(), profileId, lessonId: lesson.id, lessonVersion: lesson.version,
        activityId: activity.id, activitySize: activity.questions.length, revision: 0, rounds: [],
        updatedAt: new Date().toISOString(),
      };
      const incompatible = snapshot.lessonId !== lesson.id || snapshot.lessonVersion !== lesson.version ||
        snapshot.activitySize !== activity.questions.length || snapshot.rounds.some((round, index) =>
          round.answers.some(answer => {
            const question = activity.questions[index];
            return question?.id !== answer.questionId || !question.options.includes(answer.selected) ||
              answer.correct !== (question.answer === answer.selected);
          }));
      setLoaded({ snapshot, incompatible });
    }, failure => {
      if (attached) setLoaded({ error: failure instanceof InvalidSnapshot ? failure.message : 'The session could not be loaded.', damaged: failure instanceof InvalidSnapshot });
    });
    return () => { attached = false; live.current = false; };
  }, [storage, profileId, activity, lesson.id, lesson.version, version]);

  const roundIndex = loaded && 'snapshot' in loaded ? completedRounds(loaded.snapshot) : 0;
  useEffect(() => {
    if (refocus.current) {
      heading.current?.focus();
      refocus.current = false;
    }
  }, [roundIndex]);

  async function commit(operation: () => Promise<void>) {
    if (lock.current) return;
    lock.current = true; setBusy(true); setNotice('');
    try { await operation(); }
    catch (error) {
      if (live.current) setNotice(error instanceof Error ? error.message : 'Your answer could not be saved.');
    } finally {
      lock.current = false;
      if (live.current) setBusy(false);
    }
  }

  if (!loaded) return <LoadingState />;
  if ('error' in loaded) return <>
    <ErrorState message={loaded.error} retry={refresh} />
    {loaded.damaged && <Button className="secondary" disabled={busy} onClick={() => setConfirmation(true)}>Set damaged session aside</Button>}
    {notice && <p role="alert" className="warning">{notice}</p>}
    {confirmation && <Modal title="Start a fresh session?" onClose={() => setConfirmation(false)}>
      <p>Your damaged session will be kept separately. Completed results stay in your history.</p>
      <div className="actions"><Button className="secondary" onClick={() => setConfirmation(false)}>Cancel</Button>
        <Button disabled={busy} onClick={() => { setConfirmation(false); void commit(async () => { await storage.recoverSession(profileId, activity.id); refresh(); }); }}>Set aside and start</Button></div>
    </Modal>}
  </>;

  const { snapshot, incompatible } = loaded;
  if (incompatible || roundIndex === activity.questions.length) return <>
    <EmptyState title={incompatible ? 'This activity has been updated' : 'You’ve completed this activity'}>
      <p>{incompatible ? 'Start a new session to use the current lesson.' : 'Your result is saved on this device.'}</p>
      <div className="actions">
        <ActionLink to={resultsPath} secondary>See results</ActionLink>
        <Button disabled={busy} onClick={() => void commit(async () => { await storage.restartSession(snapshot); refresh(); })}>Start a new session</Button>
      </div>
    </EmptyState>{notice && <ErrorState message={notice} retry={refresh} />}
  </>;
  const question = activity.questions[roundIndex];
  if (!question) return <PendingActivity title="Mixed Practice" />;
  const alreadyTried = Boolean(snapshot.rounds[roundIndex]?.answers.length);
  function respond(selected: string) {
    void commit(async () => {
      const next = answerQuestion(snapshot, activity.questions, selected, new Date().toISOString());
      if (next === snapshot) return;
      const correct = next.rounds[roundIndex]?.answers.at(-1)?.correct === true;
      const pending = storage.saveSession(next);
      audio.feedback(correct, preferences.effects);
      const saved = await pending;
      if (!live.current) return;
      if (completedRounds(saved) === activity.questions.length) {
        navigate(resultsPath);
      } else {
        refocus.current = correct;
        setLoaded({ snapshot: saved, incompatible: false });
      }
    });
  }

  return <>
    <LessonHeader tag="MIXED PRACTICE" title={activity.title} />
    <div className="game-progress"><strong>{roundIndex} / {activity.questions.length} matched</strong>
      <ProgressBar value={roundIndex} total={activity.questions.length} label="Matched letters" /></div>
    <GameShell theme={lesson.theme}>
      <div className="game-question"><h2 ref={heading} tabIndex={-1}>{question.prompt}</h2>
        <AudioButton cue={cue(activity.id + '-' + question.id, question.prompt, 'sentence', lesson.version)} /></div>
      <div className="letter-options" role="group" aria-label="Choose a letter">
        {question.options.map(choice => <Button key={choice} className="letter-choice" disabled={busy || Boolean(notice)} onClick={() => respond(choice)}>{choice}</Button>)}
      </div>
      <FeedbackPanel tone={alreadyTried ? 'retry' : 'hint'} message={alreadyTried ? 'Good try. Pick another letter.' :
        roundIndex > 0 ? 'That was right. Now try the next word.' : 'Pick the first letter.'} />
    </GameShell>
    {notice && <ErrorState message={notice} retry={refresh} />}
  </>;
}

export function ResultsPage() {
  const { active, storage } = useStudent();
  const { course, unit, lesson } = useLesson();
  const path = lessonPath(course, unit, lesson);
  const [result, setResult] = useState<{ id: string; items?: Attempt[] }>();
  const id = active?.id;
  useEffect(() => {
    if (!id) return;
    let live = true;
    storage.attempts(id).then(items => { if (live) setResult({ id, items }); },
      () => { if (live) setResult({ id }); });
    return () => { live = false; };
  }, [id, storage]);
  const current = result?.id === id ? result : undefined;
  const attempts = current?.items?.filter(item => item.lessonId === lesson.id && item.lessonVersion === lesson.version)
    .sort((a, b) => b.completedAt.localeCompare(a.completedAt));
  const latest = attempts?.[0];
  return <><LessonHeader tag="RESULTS" title={lesson.title} />
    {!active ? <EmptyState title="Choose a profile"><ActionLink to="/profile">Open profiles</ActionLink></EmptyState> :
      !current ? <LoadingState /> : !attempts ? <ErrorState message="The results could not be opened." /> :
        latest ? <>
          <Reward title="You earned a trail star!" detail={latest.firstCorrect + ' of ' + latest.total + ' correct on the first try.'} art={lesson.theme.reward} />
          <section className="panel result-history"><h2>Practice history</h2><ul>{attempts.map(attempt => <li key={attempt.id}>
            <time dateTime={attempt.completedAt}>{new Date(attempt.completedAt).toLocaleString()}</time>
            <span>{attempt.firstCorrect} / {attempt.total} on first try</span>
          </li>)}</ul></section>
          <div className="actions"><ActionLink to="/">Back to Learning Worlds</ActionLink><ActionLink to={path + '/mixed'} secondary>Open practice</ActionLink></div>
        </> : <EmptyState title="No completed attempts yet"><ActionLink to={path + '/mixed'}>Start practice</ActionLink></EmptyState>}
  </>;
}
