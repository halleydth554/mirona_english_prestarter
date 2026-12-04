import { useRef, useState } from 'react';
import { islandLesson } from '../../content/alphabet-island';
import { islandExerciseTheme, reviewArt } from '../../content/alphabet-review-media';
import { colorWorldFor } from '../../content/color-worlds';
import { colorWorldThemes } from '../../content/color-world-media';
import { studioLesson } from '../../content/little-artist-studio';
import { studioExerciseTheme } from '../../content/studio-review-media';
import { numberLesson } from '../../content/number-express';
import { numberExerciseTheme } from '../../content/number-review-media';
import { reviewWorlds } from '../../content/review-worlds';
import { resolveTutorial } from '../../domain/tutorials';
import type { ExerciseType, Label, Visual } from '../../domain/questions/schema';
import type { browserAudio } from '../../services/audio';
import type { Connection } from '../auth/client';
import { rpc } from '../auth/client';
import { ChoiceOptions, ExerciseVisual } from '../exercises/renderers';
import { GameTutorial } from '../exercises/GameTutorial';
import { ColorWorldExplore } from '../lesson/ColorWorldExplore';
import { ExploreContent } from '../lesson/Lesson';
import { NumberExplore } from '../lesson/NumberExplore';
import { StudioExplore } from '../lesson/StudioExplore';
import { useSchoolData } from './workspace-data';
import type { SchoolWorld } from './workspace-data';
import '../lesson/alphabet-review.css';
import '../lesson/color-world-review.css';
import '../lesson/studio-review.css';

const preferences = { speed: 'normal' as const, effects: true };

type Panel =
  | { mode: 'cover'; world: SchoolWorld }
  | { mode: 'explore'; world: SchoolWorld; audio: ReturnType<typeof browserAudio> }
  | { mode: 'practice'; world: SchoolWorld; audio: ReturnType<typeof browserAudio>; connection: Connection; org: string };

export default function LocalReview(panel: Panel) {
  const { world } = panel;
  const art = reviewWorlds.find(item => item.slug === world.lesson_slug);
  if (panel.mode === 'cover') return art && <div className="beta-cover"><img src={art.image} alt="" /></div>;
  if (panel.mode === 'practice') return <AssignedPractice {...panel} />;
  const { audio } = panel;
  if (world.local_review_key === islandLesson.contentVersionId)
    return <div className="island-review"><ExploreContent lesson={islandLesson} audio={audio} preferences={preferences} resolveArt={reviewArt} /></div>;
  if (world.local_review_key === numberLesson.contentVersionId)
    return <NumberExplore audio={audio} preferences={preferences} />;
  if (world.local_review_key === studioLesson.contentVersionId)
    return <StudioExplore audio={audio} preferences={preferences} />;
  const colors = colorWorldFor(world.lesson_slug);
  if (colors?.lesson.contentVersionId === world.local_review_key && colors)
    return <ColorWorldExplore world={colors} audio={audio} preferences={preferences} />;
  return <p role="status">This version of Explore is unavailable.</p>;
}

type PracticeProps = Extract<Panel, { mode: 'practice' }>;
type Challenge = { revision: number; challenge: number; exercise: ExerciseType; count: number; started: boolean; completed: boolean };
type Prompt = { ordinal: number; prompt: { instruction: string; text?: string }; visual: Visual; options: Label[] };
type Practice = { session_id: string; completed: boolean; answered: number; first_correct: number; attempts: number; total: number; question: Prompt | null; correct?: boolean };
type Answer = { eventId: string; ordinal: number; option: string };

function AssignedPractice(props: PracticeProps) {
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
        <strong>{resolveTutorial(challenge.exercise, world.lesson_slug).title}</strong>
        <p>{challenge.count} questions · Version {challenge.revision}</p>
        <button onClick={() => setOpened(challenge)}>
          {challenge.completed ? 'See practice result' : challenge.started ? 'Continue learning' : 'Start Challenge'}</button>
      </li>)}</ul>}
  </section>;
}

function ChallengeRun({ connection, org, world, audio, challenge, onClose }: PracticeProps & {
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
  const theme = colorWorldThemes[world.lesson_slug] ?? (world.lesson_slug === islandLesson.slug ?
    islandExerciseTheme : world.lesson_slug === studioLesson.slug ? studioExerciseTheme : numberExerciseTheme);
  const tutorial = resolveTutorial(challenge.exercise, world.lesson_slug);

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
    <h3>{tutorial.title}</h3>
    <div className="beta-tools">
      <button type="button" onClick={onClose}>Back to Challenges</button>
      {!view?.completed && started && <button type="button" disabled={sending} onClick={() => setShowTutorial(true)}>How to Play</button>}
    </div>
    {showTutorial && <GameTutorial tutorial={tutorial} audio={audio} theme={theme} profile="local-review-tutorial"
      help={started} returning={challenge.started} onBack={onClose}
      onClose={() => { setShowTutorial(false); setStarted(true); }} />}
    {opened.error ? <p role="alert">Could not open this practice. <button onClick={opened.reload}>Try again</button></p> :
      view?.completed ? <section aria-label="Practice result">
        <h4>Practice complete!</h4><p>{view.first_correct} of {view.total} correct on the first try</p>
        <p>{view.attempts - view.total} retries</p>
      </section> :
      question && view ? <>
        <p>Question {question.ordinal} of {view.total}</p>
        <h4>{question.prompt.instruction}</h4>{question.prompt.text && <p>{question.prompt.text}</p>}
        <ExerciseVisual question={{ visual: question.visual, task: { kind: 'choice' } }} resolveAsset={reviewArt} onError={() => setArtError(true)} />
        {question.visual.kind === 'asset' && (artError || !reviewArt(question.visual.assetId)) &&
          <p role="alert">This picture is unavailable. Reopen the challenge to try again.</p>}
        <fieldset disabled={sending || Boolean(queued)}>
          <ChoiceOptions options={question.options} kind={challenge.exercise} selected={option ? [option] : []} choose={setOption} />
        </fieldset>
        {latest?.correct !== undefined && <p role="status">{latest.correct ? 'Nice work!' : 'Try again.'}</p>}
        {failure && <p role="alert">The answer could not be saved. Try sending the same answer again.</p>}
        <button className="auth-primary" disabled={sending || !option || artError ||
          (question.visual.kind === 'asset' && !reviewArt(question.visual.assetId))}
          onClick={() => void submit()}>{failure ? 'Retry submission' : 'Check answer'}</button>
      </> : started && <p role="status">Opening practice…</p>}
  </section>;
}
