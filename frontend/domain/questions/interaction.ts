import { evaluate, evaluateStage, stageTask, stageVisual } from './evaluation';
import type { Evaluation } from './evaluation';
import type { Mapping, Question, Task } from './schema';
import { id, list, record } from './validation';

export type ExercisePhase = 'initializing' | 'ready' | 'playing' | 'submitting' | 'correct' | 'retry' |
  'completed' | 'paused' | 'audio-unavailable' | 'interrupted' | 'error';
type AudioState = 'not-played' | 'played' | 'unavailable';
export type Unit = 'question' | 'pair' | 'stage';
export type ExerciseEvent = { sequence: number; questionId: string; questionVersion: number; runId: string } & (
  { type: 'attempt'; unit: Unit; unitId: string; answer: unknown; result: 'correct' | 'incorrect'; firstAttempt: boolean } |
  { type: 'completed' | 'hint' | 'reset' | 'paused' | 'resumed' | 'audio-played' } |
  { type: 'skipped'; reason: 'audio-unavailable' | 'missing-asset' } |
  { type: 'technical'; reason: 'audio-unavailable' | 'missing-asset' | 'invalid-submission' }
);
type EventDetail = ExerciseEvent extends infer E ? E extends ExerciseEvent
  ? Omit<E, 'sequence' | 'questionId' | 'questionVersion' | 'runId'> : never : never;

interface Draft {
  selected: readonly string[];
  tokens: readonly string[];
  text: string;
  count: number | null;
  mapping: Mapping;
  anchor?: string;
  paintHistory?: readonly Mapping[];
}
type Card = { side: 'left' | 'right'; id: string };
export interface ExerciseState {
  identity: string;
  runId: string;
  phase: ExercisePhase;
  audio: AudioState;
  draft: Draft;
  stage: number;
  open: readonly Card[];
  matched: readonly string[];
  attempted: readonly string[];
  pending?: unknown;
  sequence: number;
  events: readonly ExerciseEvent[];
  hint: boolean;
}
export type Action =
  | { type: 'init' | 'submit' | 'resolve' | 'retry' | 'next-stage' | 'resolve-memory' | 'hint' | 'reset' | 'pause' | 'resume' | 'skip'
    | 'undo-paint' | 'clear-paint' }
  | { type: 'audio'; value: AudioState } | { type: 'asset-error' }
  | { type: 'choose' | 'token-add' | 'token-remove' | 'pick' | 'place' | 'clear'; id: string }
  | { type: 'token-move'; id: string; direction: -1 | 1 }
  | { type: 'text'; value: string }
  | { type: 'count'; value: number }
  | { type: 'flip'; card: Card };

const blank = (): Draft => ({ selected: [], tokens: [], text: '', count: null, mapping: {} });
const rememberPaint = (draft: Draft, mapping: Mapping): Draft => ({
  ...draft, mapping, paintHistory: [...(draft.paintHistory ?? []).slice(-15), draft.mapping],
});
const identity = (q: Question) => JSON.stringify([q.questionId, q.questionVersion, q.lessonVersionId]);
export function startExercise(q: Question, runId: string): ExerciseState {
  return { identity: identity(q), runId, phase: 'initializing', audio: 'not-played',
    draft: blank(), stage: 0, open: [], matched: [], attempted: [], events: [], sequence: 0, hint: false };
}
function emit(q: Question, state: ExerciseState, event: EventDetail): ExerciseState {
  const sequence = state.sequence + 1;
  return { ...state, sequence, events: [...state.events, { ...event, sequence, questionId: q.questionId,
    questionVersion: q.questionVersion, runId: state.runId }] };
}
const has = (values: readonly { id: string }[], value: string) => values.some(item => item.id === value);
const cardKey = (card: Card) => card.side + ':' + card.id;
const activeStep = (q: Question, stage: number) => q.task.kind === 'sequence' ? q.task.steps[stage] : undefined;
function addAttempt(q: Question, state: ExerciseState, unit: Unit, unitId: string, answer: unknown, result: 'correct' | 'incorrect') {
  const firstAttempt = !state.attempted.includes(unitId);
  return emit(q, { ...state, attempted: firstAttempt ? [...state.attempted, unitId] : state.attempted },
    { type: 'attempt', unit, unitId, answer, result, firstAttempt });
}
function finish(q: Question, state: ExerciseState): ExerciseState {
  return emit(q, { ...state, phase: 'completed' }, { type: 'completed' });
}

export function stagedTask(q: Question, stage: number) {
  const step = activeStep(q, stage);
  return step ? stageTask(step) : q.task;
}

function submission(task: Task, draft: Draft) {
  switch (task.kind) {
    case 'choice': return task.selection === 'single' ? draft.selected[0] : draft.selected;
    case 'text': return task.letters ? draft.tokens.map(key => task.letters?.find(letter => letter.id === key)?.label ?? '').join('') : draft.text;
    case 'ordering': return draft.tokens;
    case 'counting': return draft.count;
    case 'objects': return draft.selected;
    case 'pairing': case 'sorting': case 'coloring': case 'placement': return draft.mapping;
    case 'sequence': return undefined;
  }
}

function flip(q: Question, state: ExerciseState, card: Card): ExerciseState {
  if (q.exerciseType !== 'memory-cards' || !has(q.task[card.side], card.id) || state.matched.includes(cardKey(card)) ||
    state.open.some(open => cardKey(open) === cardKey(card)) || state.open.length > 1) return state;
  const previous = state.open[0];
  if (!previous) return { ...state, open: [card], phase: 'playing' };
  const left = previous.side === 'left' ? previous : card.side === 'left' ? card : undefined;
  const right = previous.side === 'right' ? previous : card.side === 'right' ? card : undefined;
  const rightMatch = left && right && q.task.pairs[left.id] === right.id;
  const result = rightMatch ? 'correct' : 'incorrect';
  const cards = [previous, card];
  // Each flip of a second card is a single pair attempt, even when both cards are from the same side.
  const unit = left ? cardKey(left) : cardKey(previous);
  const scored = addAttempt(q, { ...state, open: cards, matched: rightMatch ? [...state.matched, ...cards.map(cardKey)] : state.matched,
    phase: rightMatch ? 'correct' : 'retry' }, 'pair', unit, cards.map(cardKey), result);
  // The final match and completion must be saved together. Animation cannot own progress.
  return rightMatch && scored.matched.length === q.task.left.length + q.task.right.length ? finish(q, { ...scored, open: [] }) : scored;
}

function edit(task: Task, q: Question, state: ExerciseState, action: Action): Draft {
  const draft = state.draft;
  const stage = activeStep(q, state.stage);
  const visual = stage ? stageVisual(stage) : q.visual;
  if (task.kind === 'coloring' && action.type === 'undo-paint') {
    const history = draft.paintHistory;
    const previous = history?.at(-1);
    return previous ? { ...draft, mapping: previous, paintHistory: history!.slice(0, -1) } : draft;
  }
  if (task.kind === 'coloring' && action.type === 'clear-paint') {
    return Object.keys(draft.mapping).length ? rememberPaint(draft, {}) : draft;
  }
  if (action.type === 'choose') {
    const available = task.kind === 'choice' ? task.options :
      (task.kind === 'objects' || task.kind === 'counting') && visual.kind === 'scene' ? visual.items : [];
    if (!has(available, action.id)) return draft;
    const selected = draft.selected.includes(action.id) ? draft.selected.filter(id => id !== action.id) :
      task.kind === 'choice' && task.selection === 'single' ? [action.id] : [...draft.selected, action.id];
    return { ...draft, selected, count: task.kind === 'counting' ? selected.length : draft.count };
  }
  if (action.type === 'text' && task.kind === 'text') return { ...draft, text: action.value.slice(0, 512) };
  if (action.type === 'count' && task.kind === 'counting' && Number.isSafeInteger(action.value)) {
    return { ...draft, count: Math.max(0, Math.min(256, action.value)) };
  }
  const tokens = task.kind === 'ordering' ? task.tokens : task.kind === 'text' ? task.letters : undefined;
  if (tokens && action.type === 'token-add' && has(tokens, action.id) && !draft.tokens.includes(action.id) &&
    (task.kind !== 'text' || draft.tokens.length < (task.slots ?? tokens.length))) {
    return { ...draft, tokens: [...draft.tokens, action.id] };
  }
  if (tokens && action.type === 'token-remove') return { ...draft, tokens: draft.tokens.filter(id => id !== action.id) };
  if (tokens && action.type === 'token-move') {
    const from = draft.tokens.indexOf(action.id), to = from + action.direction;
    if (from < 0 || to < 0 || to >= draft.tokens.length) return draft;
    const ordered = [...draft.tokens];
    [ordered[from], ordered[to]] = [ordered[to]!, ordered[from]!];
    return { ...draft, tokens: ordered };
  }
  const sources = task.kind === 'pairing' ? task.left : task.kind === 'sorting' ? task.items : task.kind === 'placement' ? task.pieces :
    task.kind === 'coloring' ? task.palette : [];
  if (action.type === 'pick' && has(sources, action.id)) return { ...draft, anchor: action.id };
  if (action.type === 'clear' && Object.hasOwn(draft.mapping, action.id)) {
    const mapping = Object.fromEntries(Object.entries(draft.mapping).filter(([key]) => key !== action.id));
    return task.kind === 'coloring' ? rememberPaint(draft, mapping) : { ...draft, mapping };
  }
  if (action.type === 'place' && draft.anchor) {
    const target = action.id, source = draft.anchor;
    const available = task.kind === 'pairing' ? has(task.right, target) :
      task.kind === 'sorting' ? has(task.bins, target) :
        task.kind === 'placement' ? has(task.slots, target) :
          task.kind === 'coloring' && task.targetIds.includes(target);
    if (!available) return draft;
    if (task.kind === 'coloring') return draft.mapping[target] === source ? draft :
      rememberPaint(draft, { ...draft.mapping, [target]: source });
    const key = task.kind === 'pairing' || task.kind === 'sorting' ? source : target;
    const value = task.kind === 'pairing' || task.kind === 'sorting' ? target : source;
    const unique = task.kind === 'pairing' || task.kind === 'placement';
    return { ...draft, anchor: undefined,
      mapping: { ...Object.fromEntries(Object.entries(draft.mapping).filter(([, existing]) => !unique || existing !== value)), [key]: value } };
  }
  return draft;
}

function validDraft(q: Question, stage: number, draft: Draft) {
  const task = stagedTask(q, stage);
  const step = activeStep(q, stage);
  const visual = step ? stageVisual(step) : q.visual;
  const saveIds = (ids: readonly string[], options: readonly { id: string }[]) =>
    new Set(ids).size === ids.length && ids.every(key => has(options, key));
  const choices = task.kind === 'choice' ? task.options :
    (task.kind === 'objects' || task.kind === 'counting') && visual.kind === 'scene' ? visual.items : [];
  const tokens = task.kind === 'ordering' ? task.tokens : task.kind === 'text' ? task.letters ?? [] : [];
  if (!saveIds(draft.selected, choices) || !saveIds(draft.tokens, tokens) ||
    task.kind === 'choice' && task.selection === 'single' && draft.selected.length > 1 ||
    task.kind === 'text' && draft.tokens.length > (task.slots ?? 0) ||
    task.kind !== 'text' && Boolean(draft.text) || task.kind !== 'counting' && draft.count !== null) return false;
  const source = task.kind === 'pairing' ? task.left : task.kind === 'sorting' ? task.items : task.kind === 'placement' ? task.pieces :
    task.kind === 'coloring' ? task.palette : [];
  const target = task.kind === 'pairing' ? task.right : task.kind === 'sorting' ? task.bins : task.kind === 'placement' ? task.slots :
    task.kind === 'coloring' ? task.targetIds.map(id => ({ id })) : [];
  const reversed = task.kind === 'placement' || task.kind === 'coloring';
  const mapKeys = Object.keys(draft.mapping), mapValues = Object.values(draft.mapping);
  return (!draft.anchor || has(source, draft.anchor)) &&
    (!draft.paintHistory || task.kind === 'coloring' && draft.paintHistory.every(row => Object.entries(row)
      .every(([key, value]) => has(target, key) && has(source, value)))) &&
    mapKeys.every(key => has(reversed ? target : source, key)) &&
    mapValues.every(key => has(reversed ? source : target, key)) &&
    (!(task.kind === 'pairing' || task.kind === 'placement') || new Set(mapValues).size === mapValues.length);
}

export function reduceExercise(q: Question, state: ExerciseState, action: Action): ExerciseState {
  if (state.identity !== identity(q)) return state;
  if (action.type === 'reset') return emit(q, { ...startExercise(q, state.runId), phase: 'ready',
    sequence: state.sequence, events: state.events }, { type: 'reset' });
  if (action.type === 'init') return state.phase === 'initializing' ? { ...state, phase: 'ready' } : state;
  if (action.type === 'asset-error' && state.phase !== 'error' && state.phase !== 'interrupted' && state.phase !== 'completed') {
    return emit(q, { ...state, phase: 'error', pending: undefined }, { type: 'technical', reason: 'missing-asset' });
  }
  if (action.type === 'skip' && (state.phase === 'audio-unavailable' || state.phase === 'error')) {
    return emit(q, { ...state, phase: 'interrupted' },
      { type: 'skipped', reason: state.phase === 'error' ? 'missing-asset' : 'audio-unavailable' });
  }
  if (action.type === 'audio') {
    if (!q.audio || !['ready', 'playing', 'retry', 'audio-unavailable'].includes(state.phase)) return state;
    const next = { ...state, audio: action.value };
    if (action.value === 'unavailable') return emit(q, { ...next, phase: q.audio.required ? 'audio-unavailable' : state.phase },
      { type: 'technical', reason: 'audio-unavailable' });
    const playable = { ...next, phase: state.phase === 'audio-unavailable' ? 'ready' as const : state.phase };
    return action.value === 'played' && state.audio !== 'played' ? emit(q, playable, { type: 'audio-played' }) : playable;
  }
  if (action.type === 'pause' && ['ready', 'playing', 'retry'].includes(state.phase) && state.open.length < 2) {
    return emit(q, { ...state, phase: 'paused', audio: 'not-played' }, { type: 'paused' });
  }
  if (action.type === 'resume' && state.phase === 'paused') return emit(q, { ...state, phase: 'ready' }, { type: 'resumed' });
  if (action.type === 'resolve-memory' && q.exerciseType === 'memory-cards' && state.open.length === 2) {
    return { ...state, open: [], phase: 'playing' };
  }
  const step = activeStep(q, state.stage);
  if (action.type === 'next-stage' && step && state.phase === 'correct') return { ...state, stage: state.stage + 1, draft: blank(), phase: 'playing', hint: false };
  if (action.type === 'resolve' && state.phase === 'submitting') {
    const result: Evaluation = step ? evaluateStage(step, state.pending) : evaluate(q, state.pending, state.audio);
    const next = { ...state, pending: undefined };
    if (result === 'invalid' || result === 'skipped-audio') return emit(q, { ...next, phase: 'retry' },
      { type: 'technical', reason: 'invalid-submission' });
    const graded = addAttempt(q, { ...next, phase: result === 'correct' ? 'correct' : 'retry' },
      step ? 'stage' : 'question', step?.id ?? 'question', state.pending, result);
    return result === 'correct' && (!step || q.task.kind === 'sequence' && state.stage + 1 === q.task.steps.length)
      ? finish(q, graded) : graded;
  }
  if (!['ready', 'playing', 'retry'].includes(state.phase) || (q.audio?.required && state.audio !== 'played') || state.open.length > 1) return state;
  if (action.type === 'hint' && !state.hint && q.hint) return emit(q, { ...state, hint: true }, { type: 'hint' });
  if (action.type === 'retry' && state.phase === 'retry') return { ...state, phase: 'playing' };
  if (action.type === 'flip') return flip(q, state, action.card);
  const task = stagedTask(q, state.stage);
  if (action.type === 'submit' && state.phase !== 'retry' && q.exerciseType !== 'memory-cards') {
    return { ...state, phase: 'submitting', pending: submission(task, state.draft) };
  }
  const draft = edit(task, q, state, action);
  return draft === state.draft ? state : { ...state, draft, phase: 'playing' };
}

export function exerciseSnapshot(state: ExerciseState) {
  const { identity, runId, sequence, stage, draft, matched, attempted, hint } = state;
  return { schema: 1, identity, runId, sequence, stage, draft, matched, attempted, hint,
    phase: state.phase === 'completed' || state.phase === 'paused' || state.phase === 'correct' && !state.open.length ? state.phase : 'ready' };
}

export function restoreExercise(q: Question, value: unknown): ExerciseState | undefined {
  if (!record(value) || value.schema !== 1 || value.identity !== identity(q) || !id(value.runId) ||
    typeof value.sequence !== 'number' || !Number.isSafeInteger(value.sequence) || value.sequence < 0 ||
    typeof value.stage !== 'number' || !Number.isSafeInteger(value.stage) || value.stage < 0 ||
    value.stage >= (q.task.kind === 'sequence' ? q.task.steps.length : 1) ||
    (value.phase !== 'completed' && value.phase !== 'paused' && value.phase !== 'correct' && value.phase !== 'ready') ||
    !list(value.matched, id) || !list(value.attempted, id) || typeof value.hint !== 'boolean' || !record(value.draft)) return undefined;
  if (value.phase === 'correct' && (q.task.kind !== 'sequence' || value.stage + 1 >= q.task.steps.length)) return undefined;
  const { selected, tokens, text, count, mapping, anchor, paintHistory } = value.draft;
  const validMapping = (row: unknown): row is Mapping => record(row) && Object.entries(row).every(([key, val]) => id(key) && id(val));
  if (!list(selected, id) || !list(tokens, id) || typeof text !== 'string' || text.length > 512 ||
    (count !== null && (typeof count !== 'number' || !Number.isSafeInteger(count) || count < 0 || count > 256)) ||
    !validMapping(mapping) || (paintHistory !== undefined && (!list(paintHistory, validMapping) || paintHistory.length > 16)) ||
    !(anchor === undefined || id(anchor))) return undefined;
  const possible = q.exerciseType === 'memory-cards' ? [...q.task.left.map(card => 'left:' + card.id), ...q.task.right.map(card => 'right:' + card.id)] : [];
  if (new Set(value.matched).size !== value.matched.length || !value.matched.every(key => possible.includes(key))) return undefined;
  const units = q.exerciseType === 'memory-cards' ? possible : q.task.kind === 'sequence' ? q.task.steps.map(step => step.id) : ['question'];
  if (new Set(value.attempted).size !== value.attempted.length || !value.attempted.every(key => units.includes(key))) return undefined;
  if (q.exerciseType === 'memory-cards') {
    const matched = value.matched;
    if (Object.entries(q.task.pairs).some(([left, right]) => matched.includes('left:' + left) !== matched.includes('right:' + right)) ||
      value.phase === 'completed' && matched.length !== possible.length) return undefined;
  }
  const draft = { selected, tokens, text, count, anchor, mapping, ...(paintHistory ? { paintHistory } : {}) };
  if (!validDraft(q, value.stage, draft)) return undefined;
  return { ...startExercise(q, value.runId), phase: value.phase, stage: value.stage, sequence: value.sequence,
    draft, matched: value.matched, attempted: value.attempted, hint: value.hint };
}
