import { labelFor, normalizeAnswer } from './keys';
import { listeningExercises } from './schema';
import type { Label, Mapping, Primitive, Question, ShapeLabel, Step, Task, ValidationContext, Visual } from './schema';
import { id, list, record, validateQuestion } from './validation';

export type Evaluation = 'correct' | 'incorrect' | 'invalid' | 'skipped-audio';
interface AnswerMap {
  choice: string | readonly string[];
  text: string;
  pairing: Mapping;
  ordering: readonly string[];
  sorting: Mapping;
  counting: number;
  coloring: Mapping;
  objects: readonly string[];
  placement: Mapping;
  sequence: readonly unknown[];
}
export type InteractionAnswer<P extends Primitive> = AnswerMap[P];

const has = (values: readonly Label[], value: string) => values.some(item => item.id === value);
function selection(input: unknown, available: readonly string[], count?: number): string[] | undefined {
  return list(input, id) && input.length > 0 && (count === undefined || input.length === count) &&
    new Set(input).size === input.length && input.every(key => available.includes(key)) ? input : undefined;
}
function gradeSet(input: string[] | undefined, expected: readonly string[]): Evaluation {
  return !input ? 'invalid' : input.length === expected.length && input.every(key => expected.includes(key)) ? 'correct' : 'incorrect';
}
function gradeMap(value: unknown, expectedKeys: readonly string[], available: readonly string[],
  matches: (key: string, selected: string) => boolean): Evaluation {
  if (!record(value) || Object.keys(value).length !== expectedKeys.length ||
    !expectedKeys.every(key => typeof value[key] === 'string' && available.includes(value[key]))) return 'invalid';
  return expectedKeys.every(key => matches(key, value[key] as string)) ? 'correct' : 'incorrect';
}
const keys = (labels: readonly Label[]) => labels.map(label => label.id);
const exactMap = (value: unknown, expected: Mapping, choices: readonly Label[]) =>
  gradeMap(value, Object.keys(expected), keys(choices), (key, selected) => expected[key] === selected);

// Input is untrusted submission data. The question comes from a validated bank or pinned version.
export function evaluate(question: Question, submission: unknown, audio: 'played' | 'unavailable' | 'not-played' = 'not-played'): Evaluation {
  if (question.audio?.required && audio !== 'played') return audio === 'unavailable' ? 'skipped-audio' : 'invalid';
  return evaluateTask(question.task, question.visual, submission);
}

export function stageTask(step: Step): Exclude<Task, Task<'sequence'>> {
  return step.challenge ?? { kind: 'choice', options: step.options, correctIds: step.correctIds,
    selection: step.correctIds.length === 1 ? 'single' : 'multiple' };
}

export function stageVisual(step: Step): Visual {
  return step.challenge && 'visual' in step.challenge ? step.challenge.visual : { kind: 'none' };
}

export function evaluateStage(step: Step, answer: unknown): Evaluation {
  const task = stageTask(step);
  return evaluateTask(task, stageVisual(step), task.kind === 'choice' && task.selection === 'single' &&
    Array.isArray(answer) && answer.length === 1 ? answer[0] : answer);
}

export function evaluateTask(task: Task, visual: Visual, submission: unknown): Evaluation {
  switch (task.kind) {
    case 'choice':
      if (task.selection === 'single') return typeof submission !== 'string' || !has(task.options, submission)
        ? 'invalid' : task.correctIds[0] === submission ? 'correct' : 'incorrect';
      return gradeSet(selection(submission, keys(task.options)), task.correctIds);
    case 'text':
      if (typeof submission !== 'string' || submission.length > 512 || !normalizeAnswer(submission, task.rule)) return 'invalid';
      return task.accepted.some(answer => normalizeAnswer(answer, task.rule) === normalizeAnswer(submission, task.rule)) ? 'correct' : 'incorrect';
    case 'pairing': return !record(submission) || new Set(Object.values(submission)).size !== task.right.length
      ? 'invalid' : exactMap(submission, task.pairs, task.right);
    case 'ordering': {
      const order = selection(submission, keys(task.tokens), task.tokens.length);
      if (!order) return 'invalid';
      return task.orders.some(expected => expected.every((key, index) =>
        labelFor(task.tokens, key) === labelFor(task.tokens, order[index]!))) ? 'correct' : 'incorrect';
    }
    case 'sorting': return exactMap(submission, task.destinations, task.bins);
    case 'counting':
      return typeof submission !== 'number' || !Number.isSafeInteger(submission) || submission < 0
        ? 'invalid' : submission === task.total ? 'correct' : 'incorrect';
    case 'coloring': return exactMap(submission, task.colors, task.palette);
    case 'objects': return gradeSet(selection(submission, visual.kind === 'scene' ? keys(visual.items) : [], task.count), task.correctIds);
    case 'placement': {
      if (!record(submission) || new Set(Object.values(submission)).size !== task.slots.length) return 'invalid';
      return gradeMap(submission, keys(task.slots), keys(task.pieces), (slot, piece) =>
        task.slots.find(item => item.id === slot)?.shape === task.pieces.find(item => item.id === piece)?.shape);
    }
    case 'sequence': {
      if (!Array.isArray(submission) || submission.length !== task.steps.length) return 'invalid';
      const grades = task.steps.map((step, index) => evaluateStage(step, submission[index]));
      return grades.includes('invalid') ? 'invalid' : grades.includes('incorrect') ? 'incorrect' : 'correct';
    }
  }
}

export function summarizeEvaluation(attempts: readonly Evaluation[]) {
  const submitted = attempts.filter(result => result === 'correct' || result === 'incorrect');
  return { firstAttemptCorrect: submitted.length ? submitted[0] === 'correct' : null,
    completed: submitted.includes('correct'), attempts: submitted.length,
    skippedAudio: !submitted.length && attempts.includes('skipped-audio') };
}

const labels = (items: readonly Label[]): Label[] => items.map(({ id, label, paint }) => ({
  id, label, ...(paint && { paint: { color: paint.color, mark: paint.mark } }),
}));
const shapes = (items: readonly ShapeLabel[]): ShapeLabel[] => items.map(({ id, label, shape }) => ({ id, label, shape }));

function publicPrimitive(task: Exclude<Task, Task<'sequence'>>, listening: boolean) {
  switch (task.kind) {
    case 'choice': return { kind: task.kind, options: labels(task.options), selection: task.selection };
    case 'text': return { kind: task.kind, slots: task.slots, letters: task.letters && labels(task.letters) };
    case 'pairing': return { kind: task.kind, left: labels(task.left), right: labels(task.right) };
    case 'ordering': return { kind: task.kind, tokens: labels(task.tokens) };
    case 'sorting': return { kind: task.kind, items: labels(task.items), bins: labels(task.bins) };
    case 'counting': return { kind: task.kind, target: listening ? undefined : task.target };
    case 'coloring': return { kind: task.kind, targetIds: [...task.targetIds], palette: labels(task.palette) };
    case 'objects': return { kind: task.kind, count: task.count };
    case 'placement': return { kind: task.kind, slots: shapes(task.slots), pieces: shapes(task.pieces) };
  }
}

function publicTask(task: Task, listening: boolean) {
  return task.kind !== 'sequence' ? publicPrimitive(task, listening) : { kind: task.kind, steps: task.steps.map(step => ({
    id: step.id, instruction: listening ? 'Follow the recording.' : step.instruction,
    task: publicPrimitive(stageTask(step), listening), visual: publicVisual(stageVisual(step)),
  })) };
}

function publicVisual(visual: Visual) {
  return visual.kind === 'scene' ? { kind: visual.kind, items: labels(visual.items), ...(visual.sceneId && { sceneId: visual.sceneId }),
    groups: visual.groups?.map(group => ({ label: group.label, itemIds: [...group.itemIds] })) } :
    visual.kind === 'asset' ? { kind: visual.kind, assetId: visual.assetId, alt: visual.alt } : { kind: visual.kind };
}

// Call on the server with the authorized bank context. Never serialize the underlying Question.
export function assessmentView(input: unknown, context: ValidationContext) {
  const { question } = validateQuestion(input, context);
  if (!question || question.status !== 'published' || !context.lessons.some(lesson =>
    lesson.lessonId === question.lessonId && lesson.lessonVersionId === question.lessonVersionId && lesson.status === 'published')) return undefined;
  const { visual, audio } = question;
  const listening = Boolean(audio?.required) || listeningExercises.includes(question.exerciseType);
  return {
    questionId: question.questionId, questionVersion: question.questionVersion, lessonVersionId: question.lessonVersionId,
    exerciseType: question.exerciseType,
    prompt: listening ? { instruction: 'Listen to the recording.' } :
      { instruction: question.prompt.instruction, text: question.prompt.text },
    task: publicTask(question.task, listening),
    visual: publicVisual(visual),
    audio: audio && { id: audio.id, approvedAssetId: audio.approvedAssetId, locale: audio.locale,
      required: audio.required, modes: [...audio.modes], replay: audio.replay, failure: 'skip' as const },
  };
}

export interface AssessmentSubmission {
  sessionId: string;
  submissionId: string;
  questionId: string;
  questionVersion: number;
  ordinal: number;
  answer: unknown;
}

export function assessmentSubmission(value: unknown): AssessmentSubmission | undefined {
  const fields = ['sessionId', 'submissionId', 'questionId', 'questionVersion', 'ordinal', 'answer'];
  if (!record(value) || Object.keys(value).length !== fields.length || !fields.every(key => Object.hasOwn(value, key)) ||
    !id(value.sessionId) || !id(value.submissionId) || !id(value.questionId) ||
    typeof value.questionVersion !== 'number' || !Number.isSafeInteger(value.questionVersion) || value.questionVersion < 1 ||
    typeof value.ordinal !== 'number' || !Number.isSafeInteger(value.ordinal) || value.ordinal < 1) return undefined;
  return { sessionId: value.sessionId, submissionId: value.submissionId, questionId: value.questionId,
    questionVersion: value.questionVersion, ordinal: value.ordinal, answer: value.answer };
}
