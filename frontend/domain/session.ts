import { evaluate, evaluateStage } from './questions/evaluation';
import { exerciseSnapshot, restoreExercise } from './questions/interaction';
import type { ExerciseEvent } from './questions/interaction';
import { selectQuestions } from './questions/selection';
import type { HistoryEntry, PracticeMode } from './questions/selection';
import { difficulties, exerciseTypes } from './questions/schema';
import type { Difficulty, ExerciseType, LessonScope, Question, ValidationContext } from './questions/schema';
import { id, integer, list, oneOf, record, validateBank } from './questions/validation';
import type { AssignmentLink } from './assignments';

export const modes = ['quick', 'daily', 'super', 'endless', 'skill', 'exercise', 'mistakes'] as const;
export type Mode = typeof modes[number];
export const modeLabels: Record<Mode, string> = { quick: 'Quick Practice', daily: 'Daily Challenge', super: 'Super Challenge',
  endless: 'Endless Adventure', skill: 'Practice by Skill', exercise: 'Practice by Exercise Type', mistakes: 'Practice My Mistakes' };
export type Status = 'created' | 'ready' | 'in-progress' | 'paused' | 'interrupted' | 'submitting' | 'feedback' | 'completed' | 'abandoned' | 'error';
export interface PracticeConfig {
  mode: Mode; difficulty: Difficulty | 'mixed'; skill?: string; exercise?: ExerciseType | 'mixed-review';
}
export interface SessionHeader {
  schema: 1; id: string; profileId: string; curriculumId: string; lessonId: string; lessonVersionId: string;
  settings: PracticeConfig; seed: string; createdAt: number; requested: number;
  source: 'local-practice'; policy: 'practice-v1'; questions: readonly Question[];
  pinnedContext?: ValidationContext;
  assignment?: AssignmentLink;
}
type Snapshot = ReturnType<typeof exerciseSnapshot>;
type AttemptEvent = Extract<ExerciseEvent, { type: 'attempt' }>;
export interface PracticeAttempt {
  id: string; unitId: string; unit: AttemptEvent['unit']; questionId: string; questionVersion: number;
  number: number; answer: unknown; correct: boolean; assisted: boolean; at: number; activeMs: number; durationMs: number;
}
interface Round {
  sequence: number; attempts: readonly PracticeAttempt[]; hints: number; technical: readonly string[];
  outcome?: 'solved' | 'skipped'; skipReason?: string; snapshot?: Snapshot; activeMs: number; audioReady: boolean;
}
export interface Session {
  header: SessionHeader; status: Status; index: number; rounds: readonly Round[];
  startedAt?: number; updatedAt: number; completedAt?: number;
}
export type SessionCommand = { at: number } & (
  { type: 'prepare' | 'start' | 'submit' | 'skip' | 'pause' | 'interrupt' | 'resume' | 'next' | 'abandon' | 'fail' } |
  { type: 'update'; index: number; events: readonly ExerciseEvent[]; snapshot: Snapshot } |
  { type: 'time'; index: number; ms: number }
);
export interface SessionRecord { header: SessionHeader; journal: readonly SessionCommand[]; revision: number }
export const blankRound = (): Round => ({ sequence: 0, attempts: [], hints: 0, technical: [], activeMs: 0, audioReady: false });
export const runKey = (header: SessionHeader, index: number) => header.id + ':' + index;
const timestamp = (value: unknown): value is number => integer(value) && value >= 0 && value <= 8_640_000_000_000_000;
export const practiceDay = (time: number) => new Date(time).toISOString().slice(0, 10);
export const sameChallenge = (a: AssignmentLink | undefined, b: AssignmentLink | undefined) =>
  a?.id === b?.id && a?.version === b?.version && a?.challengeId === b?.challengeId;
const terminal = (status: Status) => status === 'completed' || status === 'abandoned';
export const openSession = (header: SessionHeader): Session => ({ header, index: 0, status: 'created',
  rounds: header.questions.map(blankRound), updatedAt: header.createdAt });

export function validSettings(value: unknown): value is PracticeConfig {
  return record(value) && oneOf(value.mode, modes) && oneOf(value.difficulty, [...difficulties, 'mixed']) &&
    (value.skill === undefined || id(value.skill)) && (value.exercise === undefined || oneOf(value.exercise, [...exerciseTypes, 'mixed-review'])) &&
    (value.mode !== 'skill' || Boolean(value.skill)) && (value.mode !== 'exercise' || Boolean(value.exercise));
}

export function planSession(pool: readonly Question[], context: ValidationContext, options: {
  settings: PracticeConfig; seed: string; profileId: string; curriculumId: string; lessonId: string; lessonVersionId: string;
  now: number; history: readonly HistoryEntry[]; source: 'published' | 'lab';
  mistakeTopics?: readonly string[]; mistakeKeys?: readonly string[];
}) {
  const settings = options.settings;
  const mode: PracticeMode = settings.mode === 'skill' ? { mode: 'skill', skill: settings.skill ?? '', size: 10 } :
    settings.mode === 'exercise' ? settings.exercise === 'mixed-review' ? { mode: 'mixed', size: 10 } :
      { mode: 'exercise', exerciseType: settings.exercise!, size: 10 } :
    settings.mode === 'mistakes' ? { mode: 'mistakes', size: 10 } :
    settings.mode === 'endless' ? { mode: 'endless', batchSize: 100 } : { mode: settings.mode };
  return selectQuestions(pool.filter(q => q.lessonVersionId === options.lessonVersionId &&
    (!settings.skill || [q.primarySkill, ...q.skillTags].includes(settings.skill))), context, {
    ...options, mode, difficulty: settings.difficulty, lessonIds: [options.lessonId], curriculumIds: [options.curriculumId],
    exerciseTypes: settings.exercise && settings.exercise !== 'mixed-review' ? [settings.exercise] : undefined,
  });
}

const publishedScope = (row: unknown): row is LessonScope => record(row) && id(row.curriculumId) && id(row.lessonId) &&
  id(row.lessonVersionId) && row.status === 'published' && list(row.activityIds, id) &&
  list(row.exercises, (value): value is ExerciseType => oneOf(value, exerciseTypes)) &&
  list(row.skills, id) && list(row.vocabulary, id) && list(row.grammar, id) &&
  Array.isArray(row.verifiedSources) && row.verifiedSources.every(row => record(row) && id(row.documentId) && list(row.slides, integer));

function pinnedContext(value: unknown): ValidationContext | undefined {
  if (!record(value) || !list(value.lessons, publishedScope) || !value.lessons.length ||
      !Array.isArray(value.assets) || !value.assets.every(row => record(row) && id(row.id) && row.approved === true) ||
      !Array.isArray(value.audioAssets) || !value.audioAssets.every(row => record(row) && id(row.id) && id(row.audioId) &&
        typeof row.locale === 'string' && Array.isArray(row.modes) && row.modes.every(mode => mode === 'normal' || mode === 'slow') && row.approved === true)) return undefined;
  return value as unknown as ValidationContext;
}

export function pinSessionContext(header: SessionHeader, context: ValidationContext): ValidationContext | undefined {
  const scope = context.lessons.find(row => row.curriculumId === header.curriculumId && row.lessonId === header.lessonId &&
    row.lessonVersionId === header.lessonVersionId && row.status === 'published');
  if (!scope) return undefined;
  const visuals = new Set(header.questions.flatMap(q => q.visual.kind === 'asset' ? [q.visual.assetId] : []));
  const clips = new Set(header.questions.flatMap(q => q.audio?.approvedAssetId ?? []));
  const versions = new Set(header.assignment?.lessonVersionIds ?? [scope.lessonVersionId]);
  return { lessons: context.lessons.filter(row => row.status === 'published' && row.curriculumId === scope.curriculumId &&
    versions.has(row.lessonVersionId)), assets: context.assets.filter(row => row.approved && visuals.has(row.id)),
    audioAssets: context.audioAssets.filter(row => row.approved && clips.has(row.id)) };
}

function attemptGrade(q: Question, round: Round, event: AttemptEvent) {
  if (q.audio?.required && !round.audioReady) return 'invalid';
  if (q.exerciseType === 'memory-cards') {
    const answer = event.answer;
    if (event.unit !== 'pair' || !Array.isArray(answer) || answer.length !== 2 || answer[0] === answer[1] ||
        answer.some(key => typeof key !== 'string' || ![...q.task.left.map(card => 'left:' + card.id),
          ...q.task.right.map(card => 'right:' + card.id)].includes(key)) ||
        round.attempts.some(row => row.correct && Array.isArray(row.answer) && row.answer.some(key => answer.includes(key)))) return 'invalid';
    const left = answer.find(key => key.startsWith('left:'));
    const right = answer.find(key => key.startsWith('right:'));
    if (event.unitId !== (left ?? answer[0])) return 'invalid';
    return left && right && q.task.pairs[left.slice(5)] === right.slice(6) ? 'correct' : 'incorrect';
  }
  if (q.task.kind === 'sequence') {
    const stage = q.task.steps[round.attempts.filter(row => row.correct).length];
    return stage && event.unit === 'stage' && event.unitId === stage.id ? evaluateStage(stage, event.answer) : 'invalid';
  }
  return event.unit === 'question' && event.unitId === 'question' && !round.attempts.some(row => row.correct)
    ? evaluate(q, event.answer, 'played') : 'invalid';
}

export function unitTotal(q: Question) {
  return q.exerciseType === 'memory-cards' ? q.task.left.length : q.task.kind === 'sequence' ? q.task.steps.length : 1;
}

function applyEvent(header: SessionHeader, index: number, q: Question, round: Round, input: unknown, at: number): Round | undefined {
  if (!record(input) || input.sequence !== round.sequence + 1 || input.questionId !== q.questionId ||
      input.questionVersion !== q.questionVersion || input.runId !== runKey(header, index) || round.outcome) return undefined;
  const next = { ...round, sequence: input.sequence as number };
  switch (input.type) {
    case 'attempt': {
      if (!id(input.unitId) || !oneOf(input.unit, ['question', 'pair', 'stage']) || round.attempts.length >= 256) return undefined;
      const grade = attemptGrade(q, round, input as unknown as AttemptEvent);
      const previous = round.attempts.filter(row => row.unitId === input.unitId).length;
      if ((grade !== 'correct' && grade !== 'incorrect') || input.result !== grade || input.firstAttempt !== (previous === 0)) return undefined;
      return { ...next, attempts: [...round.attempts, { id: input.runId + ':' + input.sequence, unit: input.unit,
        unitId: input.unitId, number: previous + 1, questionId: q.questionId, questionVersion: q.questionVersion,
        answer: input.answer, correct: grade === 'correct', assisted: round.hints > 0, at, activeMs: round.activeMs,
        durationMs: round.activeMs - (round.attempts.at(-1)?.activeMs ?? 0) }] };
    }
    case 'hint': return q.hint && !q.audio?.required ? { ...next, hints: round.hints + 1 } : undefined;
    case 'audio-played': return q.audio ? { ...next, audioReady: true } : undefined;
    case 'technical': return oneOf(input.reason, ['audio-unavailable', 'missing-asset', 'invalid-submission']) ?
      { ...next, audioReady: input.reason === 'audio-unavailable' ? false : round.audioReady,
        technical: [...round.technical, input.reason] } : undefined;
    case 'skipped': return oneOf(input.reason, ['audio-unavailable', 'missing-asset']) && round.technical.at(-1) === input.reason
      ? { ...next, outcome: 'skipped', skipReason: input.reason } : undefined;
    case 'completed': return round.attempts.filter(row => row.correct).length === unitTotal(q) ? { ...next, outcome: 'solved' } : undefined;
    default: return undefined;
  }
}

export function transition(current: Session, command: SessionCommand): Session | undefined {
  if (!record(command) || !timestamp(command.at) || command.at < current.updatedAt || terminal(current.status)) return undefined;
  const { header, index, status } = current;
  const next = { ...current, updatedAt: command.at };
  const q = header.questions[index], round = current.rounds[index];
  switch (command.type) {
    case 'prepare': return status === 'created' && header.questions.length ? { ...next, status: 'ready' } : undefined;
    case 'start': return status === 'ready' ? { ...next, status: 'in-progress', startedAt: command.at } : undefined;
    case 'submit': return status === 'in-progress' && !round?.outcome ? { ...next, status: 'submitting' } : undefined;
    case 'fail': return status === 'submitting' ? { ...next, status: 'error' } : undefined;
    case 'pause': case 'interrupt': return status === 'in-progress' || status === 'feedback'
      ? { ...next, status: command.type === 'pause' ? 'paused' : 'interrupted',
        rounds: current.rounds.map((row, i) => i === index ? { ...row, audioReady: false } : row) } : undefined;
    case 'resume': return status === 'paused' || status === 'interrupted' || status === 'error'
      ? { ...next, status: round?.outcome ? 'feedback' : 'in-progress' } : undefined;
    case 'abandon': return { ...next, status: 'abandoned' };
    case 'skip': return status === 'in-progress' && round && !round.outcome ? { ...next, status: 'feedback',
      rounds: current.rounds.map((row, i) => i === index ? { ...row, outcome: 'skipped', skipReason: 'learner-choice' } : row) } : undefined;
    case 'next': return status !== 'feedback' || !round?.outcome ? undefined :
      index + 1 < header.questions.length ? { ...next, index: index + 1, status: 'in-progress' } :
        { ...next, status: 'completed', completedAt: command.at };
    case 'time':
      if (!round || command.index !== index || status !== 'in-progress' || !integer(command.ms) || command.ms < 1 || command.ms > 30_000) return undefined;
      return { ...next, rounds: current.rounds.map((row, i) => i === index ? { ...row, activeMs: row.activeMs + command.ms } : row) };
    case 'update': {
      if (!round || !q || command.index !== index || !list(command.events, record) ||
          (command.events.some(event => event.type === 'attempt') ? status !== 'submitting' : status !== 'in-progress')) return undefined;
      const restored = restoreExercise(q, command.snapshot);
      if (restored?.runId !== runKey(header, index)) return undefined;
      let result = round;
      for (const event of command.events) {
        const graded = applyEvent(header, index, q, result, event, command.at);
        if (!graded) return undefined;
        result = graded;
      }
      const attempted = new Set(result.attempts.map(row => row.unitId));
      if (restored.sequence !== result.sequence || (restored.phase === 'completed') !== (result.outcome === 'solved') ||
          restored.attempted.length !== attempted.size || restored.attempted.some(id => !attempted.has(id))) return undefined;
      return { ...next, status: result.outcome ? 'feedback' : 'in-progress',
        rounds: current.rounds.map((row, i) => i === index ? { ...result, snapshot: command.snapshot } : row) };
    }
    default: return undefined;
  }
}

export function restoreSession(value: unknown, owner: string, context: ValidationContext, source: 'published' | 'lab') {
  if (!record(value) || !record(value.header) || !integer(value.revision) || value.revision < 1 ||
      !Array.isArray(value.journal) || value.journal.length > 12_000 || !value.journal.every(record)) return undefined;
  const header = value.header;
  if (header.schema !== 1 || header.source !== 'local-practice' || header.policy !== 'practice-v1' || !id(header.id) ||
      header.profileId !== owner || !id(header.curriculumId) || !id(header.lessonId) || !id(header.lessonVersionId) ||
      !validSettings(header.settings) || typeof header.seed !== 'string' || !header.seed.length || header.seed.length > 64 ||
      !timestamp(header.createdAt) || !integer(header.requested) || header.requested < 1 || header.requested > 100 ||
      !Array.isArray(header.questions) || !header.questions.length || header.questions.length > header.requested) return undefined;
  const assignment = header.assignment;
  if (assignment !== undefined && (!record(assignment) || !id(assignment.id) || !integer(assignment.version) ||
    assignment.version < 1 || !id(assignment.challengeId) || !list(assignment.lessonVersionIds, id) ||
    !assignment.lessonVersionIds.includes(header.lessonVersionId) || typeof assignment.allowRetakes !== 'boolean' ||
    typeof assignment.assignmentTitle !== 'string')) return undefined;
  const matches = (row: LessonScope) => row.curriculumId === header.curriculumId && row.lessonId === header.lessonId;
  const current = context.lessons.find(row => matches(row) && row.lessonVersionId === header.lessonVersionId &&
    (source === 'lab' || row.status === 'published'));
  const retained = !current && source === 'published' && context.lessons.some(matches) ? pinnedContext(header.pinnedContext) : undefined;
  const scope = current ?? retained?.lessons.find(row => matches(row) && row.lessonVersionId === header.lessonVersionId);
  if (!scope) return undefined;
  const bank = validateBank(header.questions, retained ?? context, source);
  const permitted = new Set(record(assignment) && list(assignment.lessonVersionIds, id) ? assignment.lessonVersionIds : [scope.lessonVersionId]);
  if (bank.errors.length || bank.questions.length !== header.questions.length || bank.questions.some(q =>
    !permitted.has(q.lessonVersionId) || !(retained ?? context).lessons.some(row => row.lessonId === q.lessonId &&
      row.curriculumId === scope.curriculumId && row.lessonVersionId === q.lessonVersionId && (source === 'lab' || row.status === 'published')) ||
    (source === 'published' && (q.status !== 'published' || q.origin === 'fixture')))) return undefined;
  let session = openSession(header as unknown as SessionHeader);
  for (const command of value.journal) {
    const next = transition(session, command as unknown as SessionCommand);
    if (!next) return undefined;
    session = next;
  }
  return session.status === 'submitting' || Boolean(retained && !terminal(session.status)) ? undefined :
    { session, record: value as unknown as SessionRecord };
}
