import { classifications, colorMarks, difficulties, exerciseRegistry, exerciseTypes, listeningExercises } from './schema';
import type { ExerciseType, Label, Mapping, Question, ShapeLabel, Task, ValidationContext } from './schema';
import { contentKey, labelFor, normalizeAnswer, normalizeLabel, sorted } from './keys';
import { isLearningColor } from './colors';

export interface ValidationIssue { code: string; message: string; questionId?: string; path: string; severity: 'error' | 'warning' }
export type ValidationResult = { question?: Question; errors: ValidationIssue[]; warnings: ValidationIssue[] };
export const record = (value: unknown): value is Record<string, unknown> =>
  Boolean(value && typeof value === 'object' && !Array.isArray(value) &&
    (Object.getPrototypeOf(value) === Object.prototype || Object.getPrototypeOf(value) === null));
const text = (value: unknown): value is string => typeof value === 'string' && Boolean(value.trim());
export const id = (value: unknown): value is string => typeof value === 'string' && /^[a-z\d][a-z\d._:-]{0,127}$/i.test(value);
export const integer = (value: unknown): value is number => typeof value === 'number' && Number.isSafeInteger(value);
export const list = <T>(value: unknown, test: (item: unknown) => item is T): value is T[] =>
  Array.isArray(value) && value.length <= 256 && [...value].every(test);
export const oneOf = <T extends string>(value: unknown, values: readonly T[]): value is T =>
  typeof value === 'string' && (values as readonly string[]).includes(value);
const optionalText = (value: unknown) => value === undefined || text(value);
const label = (value: unknown): value is Label => record(value) && id(value.id) && text(value.label) &&
  (value.paint === undefined || record(value.paint) && isLearningColor(value.paint.color) &&
    (value.paint.secondary === undefined || (isLearningColor(value.paint.secondary) && value.paint.secondary !== value.paint.color)) &&
    oneOf(value.paint.mark, colorMarks));
const shape = (value: unknown): value is ShapeLabel => label(value) && record(value) && id(value.shape);
const mapping = (value: unknown): value is Mapping => record(value) && Object.entries(value).every(([key, target]) => id(key) && id(target));
const order = (value: unknown): value is string[] => list(value, id);
const distinct = (values: readonly string[]) => new Set(values).size === values.length;
const ids = (values: readonly Label[]) => values.map(item => item.id);
const subset = (wanted: readonly string[], available: readonly string[]) => wanted.every(item => available.includes(item));
const sameSet = (left: readonly string[], right: readonly string[]) => left.length === right.length && distinct(left) && subset(left, right);
const speechModes = ['normal', 'slow'] as const;
const speechMode = (value: unknown): value is typeof speechModes[number] => oneOf(value, speechModes);
const sceneShape = (visual: unknown): boolean => record(visual) && visual.kind === 'scene' && list(visual.items, label) &&
  (visual.sceneId === undefined || id(visual.sceneId)) &&
  (visual.groups === undefined || list(visual.groups, (group): group is { label: string; itemIds: string[] } =>
    record(group) && text(group.label) && list(group.itemIds, id)));

function taskShape(value: unknown): value is Task {
  if (!record(value)) return false;
  switch (value.kind) {
    case 'choice': return list(value.options, label) && oneOf(value.selection, ['single', 'multiple']) && list(value.correctIds, id);
    case 'text': return oneOf(value.rule, ['exact', 'case-insensitive', 'sentence']) && list(value.accepted, text) &&
      (value.slots === undefined || integer(value.slots) && value.slots >= 1 && value.slots <= 12) &&
      (value.letters === undefined || (value.slots !== undefined && list(value.letters, label) && value.letters.every(letter => /^[a-z]$/i.test(letter.label))));
    case 'pairing': return list(value.left, label) && list(value.right, label) && mapping(value.pairs);
    case 'ordering': return list(value.tokens, label) && list(value.orders, order);
    case 'sorting': return list(value.items, label) && list(value.bins, label) && mapping(value.destinations);
    case 'counting': return id(value.target) && integer(value.total);
    case 'coloring': return list(value.targetIds, id) && list(value.palette, label) && mapping(value.colors);
    case 'objects': return list(value.correctIds, id) && integer(value.count);
    case 'placement': return list(value.slots, shape) && list(value.pieces, shape);
    case 'sequence': return list(value.steps, (step): step is Task<'sequence'>['steps'][number] =>
      record(step) && id(step.id) && text(step.instruction) && optionalText(step.title) && (step.challenge === undefined
        ? list(step.options, label) && list(step.correctIds, id)
        : step.options === undefined && step.correctIds === undefined && record(step.challenge) &&
          oneOf(step.challenge.kind, ['text', 'ordering', 'counting', 'coloring', 'objects', 'sorting']) &&
          (!oneOf(step.challenge.kind, ['counting', 'coloring', 'objects']) || sceneShape(step.challenge.visual)) && taskShape(step.challenge)));
    default: return false;
  }
}

type Report = (code: string, path: string, message: string, severity?: ValidationIssue['severity']) => void;

function validateInteraction(question: { task: Task; visual: Question['visual']; exerciseType: ExerciseType }, report: Report) {
  const { task, visual, exerciseType } = question;
  const scene = visual.kind === 'scene' ? visual.items : [];
  const sceneIds = ids(scene);
  const checkLabels = (labels: readonly Label[], path: string, min = 1, sameLabels = false) => {
    if (labels.length < min || !distinct(ids(labels))) report('INVALID_OPTIONS', path, 'Use enough items with distinct IDs.');
    if (!sameLabels && !distinct(labels.map(item => normalizeLabel(item.label).toLowerCase()))) {
      report('AMBIGUOUS_LABEL', path, 'Item labels must be distinguishable.');
    }
  };
  const checkChoice = (options: readonly Label[], correct: readonly string[], path: string, min: number, max: number) => {
    checkLabels(options, path + '.options', 2);
    if (correct.length < min || correct.length > max || !distinct(correct) || !subset(correct, ids(options))) {
      report('INVALID_ANSWER', path + '.correctIds', 'Each correct answer must be a distinct available option.');
    }
  };
  if (visual.kind === 'scene') {
    checkLabels(scene, 'visual.items', 1, true);
    if (visual.groups && (visual.groups.some(group => !group.itemIds.length) ||
      !sameSet(visual.groups.flatMap(group => group.itemIds), sceneIds))) {
      report('INVALID_SCENE', 'visual.groups', 'Groups must partition the scene items exactly once.');
    }
  }
  switch (task.kind) {
    case 'choice':
      checkChoice(task.options, task.correctIds, 'task', task.selection === 'single' ? 1 : 2, task.selection === 'single' ? 1 : task.options.length);
      if (exerciseType === 'yes-or-no' && (task.selection !== 'single' ||
        JSON.stringify(sorted(task.options.map(option => normalizeLabel(option.label).toLowerCase()))) !== '["no","yes"]')) {
        report('INVALID_OPTIONS', 'task.options', 'Yes or No needs exactly these two labels.');
      }
      break;
    case 'text':
      if (!task.accepted.length || !distinct(task.accepted.map(answer => normalizeAnswer(answer, task.rule))) ||
        task.accepted.some(answer => !normalizeAnswer(answer, task.rule))) {
        report('INVALID_ANSWER', 'task.accepted', 'Supply distinct non-empty accepted text forms.');
      }
      if (task.slots !== undefined && task.accepted.some(answer => [...normalizeAnswer(answer, task.rule)].length !== task.slots)) {
        report('INVALID_SLOTS', 'task.slots', 'Each accepted spelling must fill the specified slots.');
      }
      if (task.letters) {
        checkLabels(task.letters, 'task.letters', task.slots, true);
        const pool = task.letters.map(letter => normalizeAnswer(letter.label, task.rule));
        if (task.accepted.some(answer => {
          const available = [...pool];
          return [...normalizeAnswer(answer, task.rule)].some(glyph => {
            const index = available.indexOf(glyph);
            if (index < 0) return true;
            available.splice(index, 1);
            return false;
          });
        })) report('INVALID_SLOTS', 'task.letters', 'Letter tokens must allow each accepted spelling.');
      }
      break;
    case 'pairing':
      checkLabels(task.left, 'task.left', 2);
      checkLabels(task.right, 'task.right', 2);
      if (!sameSet(Object.keys(task.pairs), ids(task.left)) || !sameSet(Object.values(task.pairs), ids(task.right))) {
        report('INVALID_PAIRS', 'task.pairs', 'Each left and right item must be matched exactly once.');
      }
      break;
    case 'ordering': {
      checkLabels(task.tokens, 'task.tokens', 2, true);
      if (!task.orders.length || task.orders.some(sequence => !sameSet(sequence, ids(task.tokens)))) {
        report('INVALID_ORDER', 'task.orders', 'Every accepted order must use all token IDs exactly once.');
      }
      if (exerciseType === 'alphabet-ordering' || exerciseType === 'number-ordering') {
        const alphabet = exerciseType === 'alphabet-ordering';
        if (!distinct(task.tokens.map(token => token.label.toUpperCase())) || task.orders.some(sequence => {
          const values = sequence.map(key => labelFor(task.tokens, key));
          return values.some((value, index) => alphabet
            ? !/^[A-Za-z]$/.test(value) || (index > 0 && values[index - 1]!.toUpperCase() >= value.toUpperCase())
            : !/^(?:0|[1-9]\d*)$/.test(value) || (index > 0 && Number(values[index - 1]) >= Number(value)));
        })) report('INVALID_ORDER', 'task.orders', 'Alphabet and number orders must ascend using valid distinct labels.');
      }
      break;
    }
    case 'sorting':
      checkLabels(task.items, 'task.items');
      checkLabels(task.bins, 'task.bins', 2);
      if (!sameSet(Object.keys(task.destinations), ids(task.items)) || !subset(Object.values(task.destinations), ids(task.bins))) {
        report('INVALID_SORT', 'task.destinations', 'Assign every item to an existing bin.');
      }
      break;
    case 'counting':
      if (!scene.length || task.total < 1 || scene.filter(item => normalizeLabel(item.label).toLowerCase() === task.target.toLowerCase()).length !== task.total) {
        report('INVALID_COUNT', 'task.total', 'The quantity must equal the matching items in a countable scene.');
      }
      break;
    case 'coloring':
      checkLabels(task.palette, 'task.palette', 2);
      if (!task.targetIds.length || !distinct(task.targetIds) || !subset(task.targetIds, sceneIds) ||
        !sameSet(Object.keys(task.colors), task.targetIds) || !subset(Object.values(task.colors), ids(task.palette))) {
        report('INVALID_COLORS', 'task.colors', 'Each target must exist in the scene and have a palette color.');
      }
      break;
    case 'objects':
      if (task.count < 1 || task.correctIds.length !== task.count || !distinct(task.correctIds) || !subset(task.correctIds, sceneIds)) {
        report('INVALID_TARGETS', 'task.correctIds', 'Select distinct valid scene objects that match the required count.');
      }
      break;
    case 'placement':
      checkLabels(task.slots, 'task.slots', 1, true);
      checkLabels(task.pieces, 'task.pieces', 1, true);
      if (JSON.stringify(sorted(task.slots.map(item => item.shape))) !== JSON.stringify(sorted(task.pieces.map(item => item.shape)))) {
        report('INVALID_SHAPES', 'task.slots', 'The pieces must exactly fill the required shape slots.');
      }
      break;
    case 'sequence':
      if (!task.steps.length || !distinct(task.steps.map(step => step.id))) report('INVALID_SEQUENCE', 'task.steps', 'Use distinct consecutive steps.');
      task.steps.forEach((step, index) => {
        if (!step.challenge) { checkChoice(step.options, step.correctIds, 'task.steps.' + index, 1, step.options.length); return; }
        validateInteraction({ task: step.challenge, exerciseType: 'treasure-hunt',
          visual: 'visual' in step.challenge ? step.challenge.visual : { kind: 'none' } },
        (code, path, message) => report(code, 'task.steps.' + index + '.' + path, message));
      });
      break;
  }
}

export function validateQuestion(value: unknown, context: ValidationContext, practiceSource?: 'lab' | 'published'): ValidationResult {
  const errors: ValidationIssue[] = [], warnings: ValidationIssue[] = [];
  const questionId = record(value) && id(value.questionId) ? value.questionId : undefined;
  const report: Report = (code, path, message, severity = 'error') => {
    (severity === 'error' ? errors : warnings).push({ code, path, message, questionId, severity });
  };
  if (!record(value)) {
    report('INVALID_SCHEMA', '', 'A question must be an object.');
    return { errors, warnings };
  }
  const check = (valid: unknown, path: string, code = 'INVALID_SCHEMA') => {
    if (!valid) report(code, path, 'Invalid or missing ' + path + '.');
  };
  check(value.schemaVersion === 1, 'schemaVersion');
  check(questionId, 'questionId');
  check(integer(value.questionVersion) && value.questionVersion > 0, 'questionVersion');
  for (const field of ['lessonId', 'lessonVersionId', 'primarySkill'] as const) check(id(value[field]), field);
  check(value.activityId === undefined || id(value.activityId), 'activityId');
  check(oneOf(value.exerciseType, exerciseTypes), 'exerciseType', 'INVALID_EXERCISE');
  check(oneOf(value.difficulty, difficulties), 'difficulty', 'INVALID_DIFFICULTY');
  check(oneOf(value.classification, classifications), 'classification', 'INVALID_CURRICULUM');
  check(oneOf(value.status, ['draft', 'in-review', 'published', 'archived']), 'status', 'INVALID_STATUS');
  check(oneOf(value.origin, ['fixture', 'curated', 'generated']), 'origin');
  check(text(value.contentKey), 'contentKey', 'INVALID_CONTENT_KEY');
  check(id(value.variantKey), 'variantKey', 'INVALID_VARIANT_KEY');
  for (const field of ['skillTags', 'vocabularyTags', 'grammarTags'] as const) {
    const tags = value[field];
    check(list(tags, id) && distinct(tags), field);
  }
  const source = value.source;
  check(record(source) && id(source.documentId) && list(source.slides, integer) && source.slides.length > 0 &&
    source.slides.every(slide => slide > 0) && new Set(source.slides).size === source.slides.length, 'source', 'INVALID_CURRICULUM');
  check(record(value.prompt) && text(value.prompt.instruction) && optionalText(value.prompt.text), 'prompt');
  check(record(value.feedback) && text(value.feedback.correct) && text(value.feedback.retry), 'feedback');
  check(optionalText(value.hint), 'hint');
  const visual = value.visual;
  check(record(visual) && (visual.kind === 'none' || (visual.kind === 'asset' && id(visual.assetId) && text(visual.alt)) ||
    sceneShape(visual)), 'visual');
  const audio = value.audio;
  check(audio === undefined || (record(audio) && id(audio.id) && (audio.approvedAssetId === undefined || id(audio.approvedAssetId)) &&
    typeof audio.locale === 'string' && /^[a-z]{2,3}(?:-[A-Za-z\d]{2,8})*$/i.test(audio.locale) &&
    typeof audio.required === 'boolean' && typeof audio.replay === 'boolean' && oneOf(audio.failure, ['skip', 'show-prompt']) &&
    list(audio.modes, speechMode) && audio.modes.length > 0 && distinct(audio.modes)), 'audio');
  check(taskShape(value.task), 'task', 'INVALID_INTERACTION');
  if (errors.length) return { errors, warnings };
  const q = value as unknown as Question;
  if (q.task.kind !== exerciseRegistry[q.exerciseType]) report('INVALID_INTERACTION', 'task.kind', 'Task does not match the exercise registry.');
  if (q.contentKey !== contentKey(q)) report('INVALID_CONTENT_KEY', 'contentKey', 'Recompute the semantic content key.');
  if (q.origin === 'fixture' && q.status === 'published') report('FIXTURE_PUBLICATION', 'status', 'Synthetic fixtures cannot be published.');
  const lesson = context.lessons.find(item => item.lessonId === q.lessonId && item.lessonVersionId === q.lessonVersionId);
  if (!lesson || (q.activityId && !lesson.activityIds.includes(q.activityId))) report('INVALID_LESSON', 'lessonVersionId', 'Lesson, version or activity is outside the catalog.');
  if (lesson) {
    if (!lesson.exercises.includes(q.exerciseType)) report('INVALID_CURRICULUM', 'exerciseType', 'Exercise is not approved for this lesson version.');
    for (const [path, used, available] of [
      ['skillTags', [q.primarySkill, ...q.skillTags], lesson.skills],
      ['vocabularyTags', q.vocabularyTags, lesson.vocabulary], ['grammarTags', q.grammarTags, lesson.grammar],
    ] as const) if (!subset(used, available)) report('INVALID_CURRICULUM_TAG', path, 'Unknown or out-of-scope curriculum tags.');
    if (!lesson.verifiedSources.some(item => item.documentId === q.source.documentId &&
      q.source.slides.every(slide => item.slides.includes(slide)))) report('INVALID_CURRICULUM_SOURCE', 'source', 'Use a verified source and slides for this lesson.');
  }
  if (q.visual.kind === 'asset' && !context.assets.some(asset => asset.id === (q.visual.kind === 'asset' && q.visual.assetId) && asset.approved)) {
    report('MISSING_ASSET', 'visual.assetId', 'A referenced visual needs an approved asset.');
  }
  function validateSceneAsset(visual: Question['visual'], path: string) {
    if (visual.kind !== 'scene' || !visual.sceneId) return;
    const asset = context.assets.find(row => row.id === visual.sceneId && row.approved);
    if (!asset?.regions || !sameSet(visual.items.map(item => item.id), asset.regions))
      report('MISSING_ASSET', path, 'A painting scene must reference an available version with exactly these regions.');
  }
  validateSceneAsset(q.visual, 'visual.sceneId');
  if (q.task.kind === 'sequence') q.task.steps.forEach((step, index) => {
    if (step.challenge && 'visual' in step.challenge) validateSceneAsset(step.challenge.visual, 'task.steps.' + index + '.visual.sceneId');
  });
  if (listeningExercises.includes(q.exerciseType) && (!q.audio?.required || q.audio.failure !== 'skip' || q.prompt.text !== undefined)) {
    report('MISSING_AUDIO', 'audio', 'Listening requires audio, no transcript field, and a skip policy.');
  }
  const clip = q.audio && context.audioAssets.find(item => item.id === q.audio?.approvedAssetId && item.audioId === q.audio.id &&
    item.locale === q.audio.locale && item.approved && subset(q.audio.modes, item.modes));
  const localSpeech = practiceSource === 'lab' && listeningExercises.includes(q.exerciseType) && q.audio?.approvedAssetId === undefined &&
    context.localSpeech?.some(row => row.lessonVersionId === q.lessonVersionId && row.audioId === q.audio?.id && row.locale === q.audio?.locale);
  if (q.audio?.required && !clip && !localSpeech) report('MISSING_AUDIO', 'audio.approvedAssetId', 'Required audio needs an approved clip for each mode.');
  if (q.audio && !q.audio.required && !clip) report('OPTIONAL_AUDIO', 'audio.approvedAssetId', 'Optional audio may be unavailable on some devices.', 'warning');
  if (/\bwhat colou?r do you like\b/i.test(q.prompt.instruction + ' ' + (q.prompt.text ?? ''))) {
    report('OPEN_ENDED', 'prompt', 'A preference prompt cannot be graded against one expected color.');
  }
  validateInteraction(q, report);
  return { question: errors.length ? undefined : q, errors, warnings };
}

export function validateBank(values: readonly unknown[], context: ValidationContext, source?: 'lab' | 'published') {
  const rows = values.map(value => validateQuestion(value, context, source));
  const seenIds = new Set<string>();
  const seenKeys = new Set<string>();
  const seenVariants = new Set<string>();
  for (const [index, row] of rows.entries()) {
    const q = row.question;
    if (!q) continue;
    for (const [key, seen, code, path] of [
      [JSON.stringify([q.questionId, q.questionVersion]), seenIds, 'DUPLICATE_ID', 'questionId'],
      [JSON.stringify([q.lessonVersionId, q.contentKey]), seenKeys, 'DUPLICATE_CONTENT', 'contentKey'],
      [JSON.stringify([q.lessonVersionId, q.exerciseType, q.variantKey]), seenVariants, 'DUPLICATE_VARIANT', 'variantKey'],
    ] as const) {
      if (seen.has(key)) row.errors.push({ code, path: '[' + index + '].' + path, questionId: q.questionId,
        severity: 'error', message: 'This identifier or question content is already present in the bank.' });
      seen.add(key);
    }
  }
  return {
    questions: rows.flatMap(row => row.question && !row.errors.length ? [row.question] : []),
    errors: rows.flatMap(row => row.errors), warnings: rows.flatMap(row => row.warnings),
  };
}

export function curatedBank(values: readonly unknown[], context: ValidationContext) {
  const report = validateBank(values, context);
  const byLesson = new Map<string, Map<string, Question[]>>();
  for (const question of report.questions) {
    const versions = byLesson.get(question.lessonId) ?? new Map<string, Question[]>();
    const bank = versions.get(question.lessonVersionId) ?? [];
    bank.push(question);
    versions.set(question.lessonVersionId, bank);
    byLesson.set(question.lessonId, versions);
  }
  return { ...report, byLesson, publicationAllowed: report.errors.length === 0 && report.questions.length > 0 &&
    report.questions.every(question => question.status === 'published' && question.origin !== 'fixture') };
}
