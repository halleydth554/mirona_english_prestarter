import { useEffect, useId, useReducer, useRef, useState } from 'react';
import type { CSSProperties } from 'react';
import { stageVisual } from '../../domain/questions/evaluation';
import { exerciseSnapshot, reduceExercise, restoreExercise, stagedTask, startExercise } from '../../domain/questions/interaction';
import type { Action, ExerciseEvent, ExerciseState } from '../../domain/questions/interaction';
import type { AudioCue, AudioSpeed } from '../../domain/audio';
import type { Question, Task } from '../../domain/questions/schema';
import type { PaintingScene } from '../../content/studio-scenes';
import type { browserAudio } from '../../services/audio';
import { ExerciseVisual, RenderExercise } from './renderers';
import type { AssetResolver } from './renderers';
import './styles.css';

export interface ExerciseTheme {
  concept?: string;
  layout: 'trail' | 'studio' | 'workbench'; skin: 'forest' | 'clay' | 'blueprint';
  motion: 'gentle' | 'static'; backdrop?: string; scene?: string;
  mascot?: Partial<Record<'ready' | 'completed', { src: string; alt: string }>>;
  reward?: { src: string; alt: string };
  sequenceReward?: { src: string; alt: string };
  stageLabel?: string;
  leadPiece?: { src: string; alt: string };
  countRange?: readonly [number, number];
  paintings?: Readonly<Record<string, PaintingScene>>;
  colors?: { accent: string; surface: string; panel: string };
  objects?: Readonly<Record<string, string>>;
}
export type AudioPlayer = Pick<ReturnType<typeof browserAudio>, 'listen' | 'stop'>;
interface Props {
  question: Question; seed: string; runId: string; profileKey: string; theme: ExerciseTheme;
  resolveAsset: AssetResolver; audioPlayer: AudioPlayer; resolveCue: (id: string, assetId: string | undefined, version: number) => AudioCue | undefined;
  onEvent?: (event: ExerciseEvent) => void; onSnapshot?: (value: ReturnType<typeof exerciseSnapshot>) => void; snapshot?: unknown;
  onUpdate?: (events: readonly ExerciseEvent[], snapshot: ReturnType<typeof exerciseSnapshot>) => void;
  hosted?: boolean; initialSpeed?: AudioSpeed; suspended?: boolean;
}

export function ExerciseGame(props: Props) {
  const q = props.question;
  return <Game key={JSON.stringify([props.profileKey, props.runId, q.lessonVersionId, q.questionId, q.questionVersion])} {...props} />;
}

function useReducedMotion(themeMotion: ExerciseTheme['motion']) {
  const [reduced, setReduced] = useState(() => window.matchMedia('(prefers-reduced-motion: reduce)').matches);
  useEffect(() => {
    const query = window.matchMedia('(prefers-reduced-motion: reduce)');
    const update = () => setReduced(query.matches);
    query.addEventListener('change', update);
    return () => query.removeEventListener('change', update);
  }, []);
  return reduced || themeMotion === 'static';
}

function readyToSubmit(task: Task, state: ExerciseState) {
  const draft = state.draft;
  switch (task.kind) {
    case 'choice': return draft.selected.length > 0;
    case 'text': return task.letters ? draft.tokens.length === task.slots :
      Boolean(draft.text.trim()) && (task.slots === undefined || [...draft.text.trim()].length === task.slots);
    case 'ordering': return draft.tokens.length === task.tokens.length;
    case 'counting': return draft.count !== null;
    case 'objects': return draft.selected.length === task.count;
    case 'pairing': return task.left.length === Object.keys(draft.mapping).length;
    case 'sorting': return task.items.length === Object.keys(draft.mapping).length;
    case 'placement': return task.slots.length === Object.keys(draft.mapping).length;
    case 'coloring': return task.targetIds.length === Object.keys(draft.mapping).length;
    default: return false;
  }
}

function Game({ question, seed, runId, theme, resolveAsset, audioPlayer, resolveCue, onEvent, onSnapshot, snapshot, onUpdate, hosted, initialSpeed, suspended }: Props) {
  const [state, send] = useReducer((current: ExerciseState, action: Action) => reduceExercise(question, current, action),
    null, () => {
      const restored = restoreExercise(question, snapshot);
      return restored?.runId === runId ? restored : startExercise(question, runId);
    });
  const last = useRef(state.sequence);
  const reduced = useReducedMotion(theme.motion);
  const stage = question.task.kind === 'sequence' ? question.task.steps[state.stage] : undefined;
  const task = stagedTask(question, state.stage);
  const visual = stage ? stageVisual(stage) : question.visual;
  const [lastAudioSpeed, setLastAudioSpeed] = useState<AudioSpeed>(
    initialSpeed && question.audio?.modes.includes(initialSpeed) ? initialSpeed : question.audio?.modes[0] ?? 'normal');
  const playback = useRef(0);
  const [playing, setPlaying] = useState(false);
  const feedbackRef = useRef<HTMLDivElement>(null);
  const promptRef = useRef<HTMLHeadingElement>(null);
  const headingId = useId();
  const cue = question.audio ? resolveCue(question.audio.id, question.audio.approvedAssetId, question.questionVersion) : undefined;
  const disabled = ['initializing', 'submitting', 'paused', 'audio-unavailable', 'error', 'interrupted', 'completed'].includes(state.phase) ||
    (state.phase === 'correct' && question.exerciseType !== 'memory-cards');
  const unlocked = !question.audio?.required || state.audio === 'played';

  function stop() {
    playback.current++;
    audioPlayer.stop();
    setPlaying(false);
  }
  async function play() {
    if (playing) { stop(); return; }
    if (!cue) { send({ type: 'audio', value: 'unavailable' }); return; }
    const token = ++playback.current;
    setPlaying(true);
    let result: Awaited<ReturnType<AudioPlayer['listen']>> = 'unavailable';
    try { result = await audioPlayer.listen(cue, lastAudioSpeed); } catch { /* playback failure is handled below */ }
    if (token !== playback.current) return;
    setPlaying(false);
    if (result === 'completed') send({ type: 'audio', value: 'played' });
    if (result === 'unavailable') send({ type: 'audio', value: 'unavailable' });
  }

  useEffect(() => {
    send({ type: 'init' });
    return () => { playback.current++; audioPlayer.stop(); };
  }, [audioPlayer]);
  useEffect(() => {
    if (visual.kind === 'asset' && !resolveAsset(visual.assetId) ||
      visual.kind === 'scene' && visual.sceneId && !theme.paintings?.[visual.sceneId]) send({ type: 'asset-error' });
  }, [visual, theme.paintings, resolveAsset, state.phase]);
  useEffect(() => {
    if (suspended || state.phase !== 'submitting') return;
    const timer = window.setTimeout(() => send({ type: 'resolve' }), 0);
    return () => window.clearTimeout(timer);
  }, [state.phase, suspended]);
  useEffect(() => {
    if (suspended || state.open.length !== 2) return;
    const timer = window.setTimeout(() => send({ type: 'resolve-memory' }), reduced ? 80 : 460);
    return () => window.clearTimeout(timer);
  }, [state.open, reduced, suspended]);
  useEffect(() => {
    if (suspended) {
      playback.current++;
      setPlaying(false);
    }
  }, [suspended]);
  const listeners = useRef({ onEvent, onSnapshot, onUpdate });
  listeners.current = { onEvent, onSnapshot, onUpdate };
  const priorSnapshot = useRef('');
  useEffect(() => {
    const events = state.events.filter(event => event.sequence > last.current);
    last.current = state.sequence;
    const next = exerciseSnapshot(state);
    const fingerprint = JSON.stringify(next);
    if (!events.length && fingerprint === priorSnapshot.current) return;
    priorSnapshot.current = fingerprint;
    for (const event of events) listeners.current.onEvent?.(event);
    listeners.current.onSnapshot?.(next);
    listeners.current.onUpdate?.(events, next);
  }, [state]);
  useEffect(() => {
    if (state.phase !== 'completed' && !(state.phase === 'correct' && stage)) return;
    feedbackRef.current?.focus();
  }, [state.phase, stage]);
  useEffect(() => {
    if (state.stage > 0) promptRef.current?.focus();
  }, [state.stage]);

  const themeVars = theme.colors && { '--exercise-accent': theme.colors.accent, '--exercise-surface': theme.colors.surface,
    '--exercise-panel': theme.colors.panel } as CSSProperties;
  const required = question.audio?.required === true;
  const prompt = required ? 'Listen to the recording.' : stage?.instruction ?? question.prompt.instruction;
  const feedback = state.phase === 'retry' ? question.feedback.retry :
    state.phase === 'correct' ? stage ? 'Clue solved.' : 'Pair matched.' :
      state.phase === 'completed' ? question.feedback.correct + ' Activity complete.' :
        state.phase === 'error' ? 'An activity asset is unavailable.' : state.phase === 'audio-unavailable' ? 'Audio unavailable.' :
          state.phase === 'interrupted' ? 'Activity skipped.' : undefined;
  const mascot = theme.mascot?.[state.phase === 'completed' ? 'completed' : 'ready'];
  const reward = question.task.kind === 'sequence' && theme.sequenceReward ? theme.sequenceReward : theme.reward;
  return <section className="exercise-game" data-layout={theme.layout} data-skin={theme.skin} data-concept={theme.concept} data-motion={reduced ? 'static' : 'gentle'}
    data-phase={state.phase} style={themeVars} aria-labelledby={headingId} inert={suspended}>
    {theme.backdrop && <img className="exercise-backdrop" src={theme.backdrop} alt="" />}
    <header className="exercise-instruction">
      <div><h2 id={headingId} ref={promptRef} tabIndex={-1}>{prompt}</h2>
        {!required && !stage && question.prompt.text && <p className="exercise-stimulus">{question.prompt.text}</p>}
        {question.task.kind === 'sequence' && <p>{theme.stageLabel ?? 'Clue'} {state.stage + 1} of {question.task.steps.length}
          {stage?.title && <> · {stage.title}</>}</p>}</div>
      {mascot && <img className="exercise-mascot" src={mascot.src} alt={mascot.alt} />}
    </header>
    {question.audio && !['completed', 'error', 'interrupted'].includes(state.phase) && <div className="exercise-audio">
      <label>Speed<select value={lastAudioSpeed} disabled={playing} onChange={event => setLastAudioSpeed(event.target.value as AudioSpeed)}>
        {question.audio.modes.map(mode => <option key={mode} value={mode}>{mode === 'normal' ? 'Normal' : 'Slow'}</option>)}
      </select></label>
      <button type="button" disabled={state.phase === 'paused' || state.phase === 'submitting' || (!question.audio.replay && state.audio === 'played')}
        onClick={() => void play()}>{playing ? 'Stop audio' : state.audio === 'played' ? 'Replay audio' : 'Play audio'}</button>
      {state.audio === 'unavailable' && !required && <p role="status">Audio unavailable. You can continue reading.</p>}
    </div>}
    {required && !unlocked && state.phase !== 'interrupted' && state.audio !== 'unavailable' && <p>Listen before answering.</p>}
    {unlocked && !['error', 'interrupted', 'paused'].includes(state.phase) && <div className="exercise-stage">
      {theme.scene && <img src={theme.scene} className="exercise-scene-art" alt="" />}
      {!stage && <ExerciseVisual question={question} resolveAsset={resolveAsset} objects={theme.objects} onError={() => send({ type: 'asset-error' })} />}
      <fieldset disabled={disabled} className="exercise-controls" inert={disabled}>
        <RenderExercise task={task} visual={visual} objects={theme.objects} paintings={theme.paintings}
          leadPiece={theme.leadPiece} countRange={theme.countRange} state={state}
          send={send} seed={seed + ':' + (stage?.id ?? question.questionId)} kind={question.exerciseType} />
      </fieldset>
    </div>}
    {feedback && <div ref={feedbackRef} tabIndex={-1} className="exercise-feedback" role="status">{feedback}</div>}
    {state.phase === 'completed' && <div className="exercise-reward">
      {reward ? <img src={reward.src} alt={reward.alt} /> : <svg aria-label="Completion star" viewBox="0 0 48 48">
        <path d="m24 3 6 13 14 2-10 10 2 15-12-7-13 7 3-15L4 18l14-2Z" fill="#efb64d" stroke="#5e411e" strokeWidth="2" />
      </svg>}
    </div>}
    {state.hint && !required && <p className="exercise-hint" role="status">{question.hint}</p>}
    <footer className="exercise-toolbar">
      {unlocked && question.exerciseType !== 'memory-cards' && ['ready', 'playing', 'submitting'].includes(state.phase) &&
        <button className="exercise-primary" type="button" onClick={() => send({ type: 'submit' })}
          disabled={disabled || playing || !readyToSubmit(task, state)}>{stage ? 'Check clue' : 'Check answer'}</button>}
      {state.phase === 'correct' && stage && <button type="button" className="exercise-primary" onClick={() => send({ type: 'next-stage' })}>Next clue</button>}
      {state.phase === 'retry' && question.exerciseType !== 'memory-cards' && <button type="button" onClick={() => send({ type: 'retry' })}>Try again</button>}
      {(state.phase === 'audio-unavailable' || state.phase === 'error') && <button type="button" onClick={() => {
        stop(); send({ type: 'skip' });
      }}>Skip activity</button>}
      {unlocked && !disabled && question.hint && !required && !state.hint && <button type="button" onClick={() => send({ type: 'hint' })}>Show hint</button>}
      {!hosted && (state.phase === 'paused' ? <button type="button" onClick={() => send({ type: 'resume' })}>Resume</button> :
        ['ready', 'playing', 'retry'].includes(state.phase) && state.open.length < 2 && <button type="button" onClick={() => {
          stop(); send({ type: 'pause' });
        }}>Pause</button>)}
      {!hosted && <button type="button" onClick={() => { stop(); send({ type: 'reset' }); }}>Reset interaction</button>}
    </footer>
  </section>;
}
