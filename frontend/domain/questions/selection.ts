import type { Difficulty, ExerciseType, Question, ValidationContext } from './schema';
import { compare, seeded, shuffle } from './keys';
import { validateBank } from './validation';

export type PracticeMode =
  | { mode: 'quick' | 'daily' | 'super' }
  | { mode: 'endless'; batchSize: number }
  | { mode: 'skill'; skill: string; size: number }
  | { mode: 'exercise'; exerciseType: ExerciseType; size: number }
  | { mode: 'mistakes' | 'mixed'; size: number };

export interface HistoryEntry {
  profileId: string;
  sessionId: string;
  contentKey: string;
  occurredAt: number;
  firstAttemptCorrect: boolean | null;
}
export const questionTopics = (q: Question) => [...new Set([q.primarySkill, ...q.skillTags].map(key => 'skill:' + key))]
  .concat(q.vocabularyTags.map(key => 'vocabulary:' + key), q.grammarTags.map(key => 'grammar:' + key));
const buckets = ['unseen', 'weak', 'review'] as const;
export type Bucket = typeof buckets[number];
type Counts = Record<Bucket, number>;
const counts = (): Counts => ({ unseen: 0, weak: 0, review: 0 });

export interface SelectionOptions {
  mode: PracticeMode;
  seed: string;
  profileId: string;
  now: number;
  history: readonly HistoryEntry[];
  difficulty?: Difficulty | 'mixed';
  curriculumIds?: readonly string[];
  lessonIds?: readonly string[];
  exerciseTypes?: readonly ExerciseType[];
  seen?: { questionIds?: readonly string[]; contentKeys?: readonly string[] };
  source?: 'published' | 'lab';
  mistakeTopics?: readonly string[];
  mistakeKeys?: readonly string[];
  requiredTopics?: readonly string[];
}

export function allocateQuotas(size: number): Counts {
  const weights: Counts = { unseen: 60, weak: 25, review: 15 };
  const target = counts();
  for (const bucket of buckets) target[bucket] = Math.floor(size * weights[bucket] / 100);
  const ranked = [...buckets].sort((a, b) => (size * weights[b] % 100) - (size * weights[a] % 100));
  const assigned = buckets.reduce((sum, key) => sum + target[key], 0);
  for (const bucket of ranked.slice(0, size - assigned)) target[bucket]++;
  return target;
}

function requested(mode: PracticeMode) {
  if (mode.mode === 'quick') return 10;
  if (mode.mode === 'daily') return 20;
  if (mode.mode === 'super') return 30;
  const value = mode.mode === 'endless' ? mode.batchSize : 'size' in mode ? mode.size : 0;
  return Number.isSafeInteger(value) && value > 0 ? Math.min(value, 100) : 0;
}

export function selectQuestions(pool: readonly unknown[], context: ValidationContext, options: SelectionOptions) {
  const size = requested(options.mode);
  const target = allocateQuotas(size);
  const selected = counts();
  const histories = options.history.filter(row => options.profileId && row.profileId === options.profileId &&
    row.sessionId && row.contentKey && Number.isFinite(row.occurredAt) && row.occurredAt >= 0 &&
    row.occurredAt <= options.now && typeof row.firstAttemptCorrect === 'boolean')
    .sort((a, b) => b.occurredAt - a.occurredAt || compare(a.sessionId, b.sessionId) || compare(a.contentKey, b.contentKey));
  const recentSessions = new Set([...new Set(histories.map(row => row.sessionId))].slice(0, 2));
  const recentKeys = new Set(histories.filter(row => recentSessions.has(row.sessionId)).map(row => row.contentKey));
  const previous = new Map<string, boolean[]>();
  const countedHistory = new Set<string>();
  for (const row of histories) {
    const key = JSON.stringify([row.sessionId, row.contentKey]);
    if (countedHistory.has(key)) continue;
    countedHistory.add(key);
    const attempts = previous.get(row.contentKey) ?? [];
    if (attempts.length < 3) attempts.push(row.firstAttemptCorrect === true);
    previous.set(row.contentKey, attempts);
  }
  const curated = validateBank(pool, context, options.source);
  const topicStats = new Map<string, { correct: number; total: number }>();
  const topics = questionTopics;
  const known = new Set<string>();
  for (const q of curated.questions) {
    const attempts = previous.get(q.contentKey);
    if (!attempts || known.has(q.contentKey)) continue;
    known.add(q.contentKey);
    for (const key of topics(q)) {
      const measure = topicStats.get(key) ?? { correct: 0, total: 0 };
      measure.correct += attempts.filter(Boolean).length;
      measure.total += attempts.length;
      topicStats.set(key, measure);
    }
  }
  const bucketOf = (q: Question): Bucket => {
    const attempts = previous.get(q.contentKey);
    if (!attempts?.length) return 'unseen';
    const weakTopic = topics(q).some(key => {
      const measure = topicStats.get(key);
      return Boolean(measure && measure.total >= 3 && measure.correct / measure.total < .6);
    });
    return attempts.filter(Boolean).length / attempts.length < .6 || weakTopic ? 'weak' : 'review';
  };
  const match = (filter: readonly string[] | undefined, value: string) => !filter || filter.includes(value);
  const seenKeys = new Set(options.seen?.contentKeys);
  const seenIds = new Set(options.seen?.questionIds);
  const remaining = curated.questions
    .filter(q => (options.source === 'lab' ? q.status !== 'archived' : q.status === 'published' && q.origin !== 'fixture' &&
      context.lessons.some(lesson => lesson.lessonId === q.lessonId && lesson.lessonVersionId === q.lessonVersionId && lesson.status === 'published')) &&
      match(options.lessonIds, q.lessonId) && match(options.exerciseTypes, q.exerciseType) &&
      (!options.curriculumIds || context.lessons.some(lesson => lesson.lessonId === q.lessonId &&
        lesson.lessonVersionId === q.lessonVersionId && options.curriculumIds?.includes(lesson.curriculumId))) &&
      (!options.difficulty || options.difficulty === 'mixed' || q.difficulty === options.difficulty) &&
      (options.mode.mode !== 'skill' || q.primarySkill === options.mode.skill || q.skillTags.includes(options.mode.skill)) &&
      (options.mode.mode !== 'exercise' || q.exerciseType === options.mode.exerciseType) &&
      (options.mode.mode !== 'mistakes' || bucketOf(q) === 'weak' ||
        topics(q).some(topic => options.mistakeTopics?.includes(topic))))
    .sort((a, b) => compare(a.questionId, b.questionId) || b.questionVersion - a.questionVersion)
    .filter(q => {
      if (seenKeys.has(q.contentKey) || seenIds.has(q.questionId)) return false;
      seenKeys.add(q.contentKey);
      seenIds.add(q.questionId);
      return true;
    }).map(question => ({ question, bucket: bucketOf(question), recent: recentKeys.has(question.contentKey),
      repeatedMistake: options.mode.mode === 'mistakes' && Boolean(options.mistakeKeys?.includes(question.contentKey)),
      tie: seeded(JSON.stringify([options.seed, question.questionId, question.questionVersion]))() }));
  const available = remaining.length;
  const required = [...new Set(options.requiredTopics)];
  const uncovered = new Set(required);
  const availableTopics = new Set(remaining.flatMap(item => topics(item.question)));
  const types = new Set<ExerciseType>();
  const coverageGain = (q: Question) => topics(q).filter(topic => uncovered.has(topic)).length;
  const result: { question: Question; bucket: Bucket; reason: 'quota' | 'redistributed'; recent: boolean }[] = [];
  const skills = new Map<string, number>(), vocabulary = new Map<string, number>(), grammar = new Map<string, number>();
  const frequency = (values: readonly string[], index: ReadonlyMap<string, number>) =>
    values.length ? values.reduce((total, key) => total + (index.get(key) ?? 0), 0) / values.length : 0;
  const add = (keys: readonly string[], map: Map<string, number>) => keys.forEach(key => map.set(key, (map.get(key) ?? 0) + 1));
  function score(candidate: typeof remaining[number]) {
    const q = candidate.question;
    const last = result.slice(-2);
    const streak = last.length === 2 && last.every(row => row.question.primarySkill === q.primarySkill);
    return (streak ? 4 : 0) + (skills.get(q.primarySkill) ?? 0) + .5 * frequency(q.vocabularyTags, vocabulary) +
      .5 * frequency(q.grammarTags, grammar);
  }
  while (result.length < size && remaining.length) {
    const overdue = (item: typeof remaining[number]) => selected[item.bucket] < target[item.bucket];
    const prefer = (a: typeof remaining[number], b: typeof remaining[number]) =>
      (options.mode.mode === 'mixed' ? coverageGain(b.question) - coverageGain(a.question) ||
        Number(types.has(a.question.exerciseType)) - Number(types.has(b.question.exerciseType)) : 0) ||
      Number(a.repeatedMistake) - Number(b.repeatedMistake) || Number(a.recent) - Number(b.recent) ||
      Number(overdue(b)) - Number(overdue(a)) || score(a) - score(b) || a.tie - b.tie;
    let best = 0;
    for (let index = 1; index < remaining.length; index++) {
      if (prefer(remaining[index]!, remaining[best]!) < 0) best = index;
    }
    const item = remaining.splice(best, 1)[0]!;
    const { question, bucket, recent } = item;
    result.push({ question, bucket, recent, reason: overdue(item) ? 'quota' : 'redistributed' });
    selected[bucket]++;
    topics(question).forEach(topic => uncovered.delete(topic));
    types.add(question.exerciseType);
    add([question.primarySkill], skills);
    add(question.vocabularyTags, vocabulary);
    add(question.grammarTags, grammar);
  }
  return {
    entries: result, requested: size, available, target, selected,
    exhausted: !remaining.length,
    reason: !size ? 'invalid-size' : !available ? 'empty-pool' : result.length < size ? 'pool-exhausted' : 'complete',
    validationErrors: curated.errors,
    coverage: { required, covered: required.filter(topic => !uncovered.has(topic)), uncovered: [...uncovered],
      unavailable: required.filter(topic => !availableTopics.has(topic)), exercises: [...types] },
  };
}

export function choicePresentation(question: Question, seed: string): string[] | undefined {
  if (question.task.kind !== 'choice') return undefined;
  return presentationIds(question, question.task.options, seed, 'options');
}

function presentationIds(question: Question, items: readonly { id: string }[], seed: string, group: string) {
  return shuffle(items.map(item => item.id).sort(compare),
    seeded(JSON.stringify([seed, question.questionId, question.questionVersion, 'presentation', group])));
}

export function interactionPresentation(question: Question, seed: string): Readonly<Record<string, readonly string[]>> {
  const order = (items: readonly { id: string }[], group: string) => presentationIds(question, items, seed, group);
  const { task } = question;
  switch (task.kind) {
    case 'choice': return { options: order(task.options, 'options') };
    case 'pairing': return { left: order(task.left, 'left'), right: order(task.right, 'right') };
    case 'ordering': return { tokens: order(task.tokens, 'tokens') };
    case 'sorting': return { items: order(task.items, 'items') };
    case 'placement': return { pieces: order(task.pieces, 'pieces') };
    default: return {};
  }
}
