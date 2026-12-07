import { useEffect, useId, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { resolveTutorial } from '../../domain/tutorials';
import type { ExerciseType, Label, Visual } from '../../domain/questions/schema';
import type { Connection } from '../auth/client';
import { rpc } from '../auth/client';
import { ChoiceOptions, ExerciseVisual } from '../exercises/renderers';
import { useApprovedImage } from './approved-image';
import { useSchoolData } from './workspace-data';
import type { SchoolWorld } from './workspace-data';
import '../exercises/styles.css';
import '../lesson/alphabet-review.css';
import './assigned-practice.css';

const noAsset = () => undefined;

type Guide = { kind: ExerciseType; started: boolean; returning: boolean; onClose: () => void; onBack: () => void };
type PracticeProps = { world: SchoolWorld; connection: Connection; org: string;
  resolveAsset?: (id: string) => string | undefined; renderGuide?: (guide: Guide) => ReactNode };
type Challenge = { revision: number; challenge: number; exercise: ExerciseType | 'choice'; count: number;
  started: boolean; completed: boolean; attempt_no?: number; attempt_limit?: number | null; can_retake?: boolean };
type Prompt = { ordinal: number; prompt: string | { instruction: string; text?: string }; visual?: Visual; imageKey?: string; options: Label[] };
type Practice = { session_id: string; completed: boolean; answered: number; first_correct: number; attempts: number; total: number; question: Prompt | null; correct?: boolean };
type Answer = { eventId: string; ordinal: number; option: string };

const title = (exercise: Challenge['exercise'], slug: string) =>
  exercise === 'choice' ? 'Multiple choice' : resolveTutorial(exercise, slug).title;
const attemptLabel = (challenge: Challenge) => challenge.attempt_limit === null
  ? 'Attempt ' + (challenge.attempt_no ?? 1) + ' · Unlimited'
  : 'Attempt ' + (challenge.attempt_no ?? 1) + ' of ' + (challenge.attempt_limit ?? 1);

export default function AssignedPractice(props: PracticeProps) {
  const { connection, org, world } = props;
  const [opened, setOpened] = useState<Challenge>();
  const challenges = useSchoolData<Challenge[]>(world.lesson_id, async signal =>
    rpc(connection).rpc('local_assigned_challenges', { p_org: org, p_lesson: world.lesson_id }).abortSignal(signal));
  function retake(challenge: Challenge) {
    const attempt = (challenge.attempt_no ?? 1) + 1;
    setOpened({ ...challenge, attempt_no: attempt, started: true, completed: false,
      can_retake: challenge.attempt_limit === null || attempt < (challenge.attempt_limit ?? 1) });
  }
  if (opened) return <ChallengeRun key={opened.revision + ':' + opened.challenge + ':' + (opened.attempt_no ?? 1)} {...props} challenge={opened}
    onClose={() => { setOpened(undefined); challenges.reload(); }} onRetake={() => retake(opened)} />;
  return <section className="assigned-challenges">
    <h3>Assigned Practice Challenges</h3>
    {challenges.error ? <p role="alert">Could not open your challenges. <button onClick={challenges.reload}>Try again</button></p> :
      !challenges.data ? <p role="status">Opening challenges…</p> :
      challenges.data.length === 0 ? <p>Your teacher has not assigned a challenge for this lesson yet.</p> :
      <ul className="assigned-challenge-list">{challenges.data.map(challenge => <li key={challenge.revision + ':' + challenge.challenge}>
        <strong>{title(challenge.exercise, world.lesson_slug)}</strong>
        <p>{challenge.count} {challenge.count === 1 ? 'question' : 'questions'}</p>
        <p>{attemptLabel(challenge)}</p>
        <button type="button" onClick={() => setOpened(challenge)}>
          {challenge.completed ? 'See practice result' : challenge.started ? 'Continue learning' : 'Start Challenge'}</button>
        {challenge.completed && challenge.can_retake && <button type="button" className="auth-primary" onClick={() => retake(challenge)}>Try again</button>}
      </li>)}</ul>}
  </section>;
}

function ChallengeRun({ connection, org, world, resolveAsset, renderGuide, challenge, onClose, onRetake }: PracticeProps & {
  challenge: Challenge; onClose: () => void; onRetake: () => void;
}) {
  const [showTutorial, setShowTutorial] = useState(!challenge.started);
  const [started, setStarted] = useState(challenge.started);
  const [latest, setLatest] = useState<Practice>();
  const [option, setOption] = useState('');
  const [queued, setQueued] = useState<Answer>();
  const [sending, setSending] = useState(false);
  const [failure, setFailure] = useState(false);
  const [artError, setArtError] = useState(false);
  const [review, setReview] = useState<Prompt>();
  const playfield = useRef<HTMLElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const promptHeading = useRef<HTMLHeadingElement>(null);
  const headingId = useId();
  const lock = useRef(false);
  useEffect(() => {
    heading.current?.focus({ preventScroll: true });
    playfield.current?.scrollIntoView({ block: 'start' });
  }, []);
  const opened = useSchoolData<Practice>(started ? world.lesson_id : '', async signal => rpc(connection).rpc('open_local_practice', {
    p_org: org, p_lesson: world.lesson_id, p_revision: challenge.revision, p_challenge: challenge.challenge,
    ...(challenge.attempt_no !== undefined && { p_attempt: challenge.attempt_no }),
  }).abortSignal(signal));
  const view = latest ?? opened.data;
  const question = review ?? view?.question;
  const kind = challenge.exercise === 'choice' ? 'look-and-choose' : challenge.exercise;
  const tutorial = resolveTutorial(kind, world.lesson_slug);
  const visual = question?.visual;
  const approvedImage = useApprovedImage(connection, question?.imageKey ?? undefined);
  const resolveQuestionAsset = (id: string) => question?.imageKey ? approvedImage : resolveAsset?.(id);
  const missingArt = visual?.kind === 'asset' && (artError || !resolveQuestionAsset(visual.assetId));
  const dismissGuide = () => { setShowTutorial(false); setStarted(true); };
  useEffect(() => {
    if (question && !showTutorial) {
      promptHeading.current?.focus({ preventScroll: true });
      playfield.current?.scrollIntoView({ block: 'start' });
    }
  }, [question?.ordinal, showTutorial]);

  async function submit() {
    if (!question || !view || !option || review || lock.current) return;
    lock.current = true; setSending(true); setFailure(false);
    const answer = queued ?? { eventId: crypto.randomUUID(), ordinal: question.ordinal, option };
    setQueued(answer);
    try {
      const reply = await rpc(connection).rpc('answer_local_practice', { p_org: org, p_session: view.session_id,
        p_event: answer.eventId, p_ordinal: answer.ordinal, p_option: answer.option });
      if (reply.error) throw reply.error;
      const result = reply.data as Practice;
      setLatest(result); setQueued(undefined); setArtError(false);
      if (result.correct && !result.completed) setReview(question);
      else setOption('');
    } catch { setFailure(true); } finally { lock.current = false; setSending(false); }
  }

  return <section ref={playfield} className="beta-assigned-practice exercise-game" data-concept={world.lesson_slug}
    data-phase={view?.completed || review ? 'completed' : latest?.correct === false && !option ? 'retry' : 'playing'} aria-labelledby={headingId}>
    <header className="assigned-practice-header">
      <h3 ref={heading} tabIndex={-1} id={headingId}>{title(challenge.exercise, world.lesson_slug)}</h3>
      <div className="exercise-toolbar">
        <button type="button" onClick={onClose}>Back to Challenges</button>
        {!view?.completed && started && <button type="button" disabled={sending || showTutorial} onClick={() => setShowTutorial(true)}>How to Play</button>}
      </div>
    </header>
    <p className="assigned-attempt">{attemptLabel(challenge)}</p>
    {question && view && <div className="assigned-progress">
      <span>Question {question.ordinal} of {view.total}</span>
      <progress value={view.answered} max={view.total} aria-label="Questions completed" />
    </div>}
    {showTutorial && (challenge.exercise !== 'choice' && renderGuide ?
      renderGuide({ kind, started, returning: challenge.started, onBack: onClose, onClose: dismissGuide }) :
      <section className="exercise-stage assigned-guide" aria-label="How to Play"><h4>How to Play</h4>
        {challenge.exercise === 'choice' ? <p>Choose one answer, then tap Check answer.</p> :
          <ol>{tutorial.steps.map(step => <li key={step}>{step}</li>)}</ol>}
        <button type="button" className="exercise-primary" onClick={dismissGuide}>{started ? 'Close Help' : 'Let’s Play'}</button></section>)}
    {opened.error ? <p role="alert">Could not open this attempt. Reopen the challenge list to check which attempts are available. <button onClick={opened.reload}>Retry loading</button></p> :
      view?.completed ? <section className="exercise-stage assigned-result" aria-label="Practice result">
        <h4>Practice complete!</h4><p>{view.first_correct} of {view.total} correct on the first try</p>
        <p>{view.attempts - view.total} {view.attempts - view.total === 1 ? 'retry' : 'retries'}</p>
        {challenge.can_retake && <button type="button" className="exercise-primary" onClick={onRetake}>Try again</button>}
      </section> :
      question && view ? <section className="exercise-stage assigned-question" key={question.ordinal} hidden={showTutorial}>
        <header className="assigned-prompt">
          <h4 ref={promptHeading} tabIndex={-1}>{typeof question.prompt === 'string' ? question.prompt : question.prompt.instruction}</h4>
          {typeof question.prompt !== 'string' && question.prompt.text && <p className="exercise-stimulus">{question.prompt.text}</p>}
        </header>
        {visual && <div className="assigned-question-art"><ExerciseVisual question={{ visual, task: { kind: 'choice' } }}
          resolveAsset={question?.imageKey || resolveAsset ? resolveQuestionAsset : noAsset} onError={() => setArtError(true)} /></div>}
        {missingArt &&
          <p role="alert">This picture is unavailable. Reopen the challenge to try again.</p>}
        <fieldset className="exercise-controls" disabled={sending || Boolean(queued) || Boolean(review)}>
          <ChoiceOptions options={question.options} kind={kind} selected={option ? [option] : []} completed={Boolean(review)} choose={setOption} />
        </fieldset>
        {failure && <p role="alert">The answer could not be saved. Try sending the same answer again.</p>}
        <footer className="assigned-actions">
          <div role="status" className={review || latest?.correct === false && !option ? 'exercise-feedback' : undefined}>
            {review ? 'Nice work!' : latest?.correct === false && !option ? 'Try again.' : ''}
          </div>
          {review ? <button type="button" autoFocus className="exercise-primary" onClick={() => {
            setReview(undefined); setOption('');
          }}>Next question</button> :
            <button type="button" className="exercise-primary" disabled={sending || !option || missingArt}
              onClick={() => void submit()}>{failure ? 'Retry submission' : sending ? 'Checking…' : 'Check answer'}</button>}
        </footer>
      </section> : started && !showTutorial && <p role="status">Opening practice…</p>}
  </section>;
}
