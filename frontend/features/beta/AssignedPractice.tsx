import { useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { resolveTutorial } from '../../domain/tutorials';
import type { ExerciseType, Label, Visual } from '../../domain/questions/schema';
import type { Connection } from '../auth/client';
import { rpc } from '../auth/client';
import { ChoiceOptions, ExerciseVisual } from '../exercises/renderers';
import { useApprovedImage } from './approved-image';
import { useSchoolData } from './workspace-data';
import type { SchoolWorld } from './workspace-data';

const noAsset = () => undefined;

type Guide = { kind: ExerciseType; started: boolean; returning: boolean; onClose: () => void; onBack: () => void };
type PracticeProps = { world: SchoolWorld; connection: Connection; org: string;
  resolveAsset?: (id: string) => string | undefined; renderGuide?: (guide: Guide) => ReactNode };
type Challenge = { revision: number; challenge: number; exercise: ExerciseType | 'choice'; count: number; started: boolean; completed: boolean };
type Prompt = { ordinal: number; prompt: string | { instruction: string; text?: string }; visual?: Visual; imageKey?: string; options: Label[] };
type Practice = { session_id: string; completed: boolean; answered: number; first_correct: number; attempts: number; total: number; question: Prompt | null; correct?: boolean };
type Answer = { eventId: string; ordinal: number; option: string };

const title = (exercise: Challenge['exercise'], slug: string) =>
  exercise === 'choice' ? 'Multiple choice' : resolveTutorial(exercise, slug).title;

export default function AssignedPractice(props: PracticeProps) {
  const { connection, org, world } = props;
  const [opened, setOpened] = useState<Challenge>();
  const challenges = useSchoolData<Challenge[]>(world.lesson_id, async signal =>
    rpc(connection).rpc('local_assigned_challenges', { p_org: org, p_lesson: world.lesson_id }).abortSignal(signal));
  if (opened) return <ChallengeRun key={opened.revision + ':' + opened.challenge} {...props} challenge={opened}
    onClose={() => { setOpened(undefined); challenges.reload(); }} />;
  return <section>
    <h3>Assigned Practice Challenges</h3>
    {challenges.error ? <p role="alert">Could not open your challenges. <button onClick={challenges.reload}>Try again</button></p> :
      !challenges.data ? <p role="status">Opening challenges…</p> :
      challenges.data.length === 0 ? <p>Your teacher has not assigned a challenge for this lesson yet.</p> :
      <ul className="beta-reading">{challenges.data.map(challenge => <li key={challenge.revision + ':' + challenge.challenge}>
        <strong>{title(challenge.exercise, world.lesson_slug)}</strong>
        <p>{challenge.count} questions · Version {challenge.revision}</p>
        <button onClick={() => setOpened(challenge)}>
          {challenge.completed ? 'See practice result' : challenge.started ? 'Continue learning' : 'Start Challenge'}</button>
      </li>)}</ul>}
  </section>;
}

function ChallengeRun({ connection, org, world, resolveAsset, renderGuide, challenge, onClose }: PracticeProps & {
  challenge: Challenge; onClose: () => void;
}) {
  const [showTutorial, setShowTutorial] = useState(!challenge.started);
  const [started, setStarted] = useState(challenge.started);
  const [latest, setLatest] = useState<Practice>();
  const [option, setOption] = useState('');
  const [queued, setQueued] = useState<Answer>();
  const [sending, setSending] = useState(false);
  const [failure, setFailure] = useState(false);
  const [artError, setArtError] = useState(false);
  const lock = useRef(false);
  const opened = useSchoolData<Practice>(started ? world.lesson_id : '', async signal => rpc(connection).rpc('open_local_practice', {
    p_org: org, p_lesson: world.lesson_id, p_revision: challenge.revision, p_challenge: challenge.challenge,
  }).abortSignal(signal));
  const view = latest ?? opened.data;
  const question = view?.question;
  const kind = challenge.exercise === 'choice' ? 'look-and-choose' : challenge.exercise;
  const visual = question?.visual;
  const approvedImage = useApprovedImage(connection, question?.imageKey ?? undefined);
  const resolveQuestionAsset = (id: string) => question?.imageKey ? approvedImage : resolveAsset?.(id);
  const missingArt = visual?.kind === 'asset' && (artError || !resolveQuestionAsset(visual.assetId));
  const dismissGuide = () => { setShowTutorial(false); setStarted(true); };

  async function submit() {
    if (!question || !view || !option || lock.current) return;
    lock.current = true; setSending(true); setFailure(false);
    const answer = queued ?? { eventId: crypto.randomUUID(), ordinal: question.ordinal, option };
    setQueued(answer);
    try {
      const reply = await rpc(connection).rpc('answer_local_practice', { p_org: org, p_session: view.session_id,
        p_event: answer.eventId, p_ordinal: answer.ordinal, p_option: answer.option });
      if (reply.error) throw reply.error;
      setLatest(reply.data as Practice); setQueued(undefined); setOption(''); setArtError(false);
    } catch { setFailure(true); } finally { lock.current = false; setSending(false); }
  }

  return <section className="beta-assigned-practice">
    <h3>{title(challenge.exercise, world.lesson_slug)}</h3>
    <div className="beta-tools">
      <button type="button" onClick={onClose}>Back to Challenges</button>
      {!view?.completed && started && <button type="button" disabled={sending} onClick={() => setShowTutorial(true)}>How to Play</button>}
    </div>
    {showTutorial && (challenge.exercise !== 'choice' && renderGuide ?
      renderGuide({ kind, started, returning: challenge.started, onBack: onClose, onClose: dismissGuide }) :
      <section aria-label="How to Play"><h4>How to Play</h4><p>Choose one answer, then tap Check answer.</p>
        <button type="button" onClick={dismissGuide}>Let’s Play</button></section>)}
    {opened.error ? <p role="alert">Could not open this practice. <button onClick={opened.reload}>Try again</button></p> :
      view?.completed ? <section aria-label="Practice result">
        <h4>Practice complete!</h4><p>{view.first_correct} of {view.total} correct on the first try</p>
        <p>{view.attempts - view.total} retries</p>
      </section> :
      question && view ? <>
        <p>Question {question.ordinal} of {view.total}</p>
        <h4>{typeof question.prompt === 'string' ? question.prompt : question.prompt.instruction}</h4>
        {typeof question.prompt !== 'string' && question.prompt.text && <p>{question.prompt.text}</p>}
        {visual && <ExerciseVisual question={{ visual, task: { kind: 'choice' } }}
          resolveAsset={question?.imageKey || resolveAsset ? resolveQuestionAsset : noAsset} onError={() => setArtError(true)} />}
        {missingArt &&
          <p role="alert">This picture is unavailable. Reopen the challenge to try again.</p>}
        <fieldset disabled={sending || Boolean(queued)}>
          <ChoiceOptions options={question.options} kind={kind} selected={option ? [option] : []} choose={setOption} />
        </fieldset>
        {latest?.correct !== undefined && <p role="status">{latest.correct ? 'Nice work!' : 'Try again.'}</p>}
        {failure && <p role="alert">The answer could not be saved. Try sending the same answer again.</p>}
        <button className="auth-primary" disabled={sending || !option || missingArt}
          onClick={() => void submit()}>{failure ? 'Retry submission' : 'Check answer'}</button>
      </> : started && <p role="status">Opening practice…</p>}
  </section>;
}
