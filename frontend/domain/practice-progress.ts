import type { HistoryEntry } from './questions/selection';
import { questionTopics } from './questions/selection';
import type { Question } from './questions/schema';
import type { PracticeAttempt, Session } from './session';
import { unitTotal } from './session';

const day = 86_400_000;
const rate = (amount: number, total: number) => total ? amount / total : null;
const unique = <T>(items: readonly T[]) => [...new Set(items)];
const first = (attempt: PracticeAttempt) => attempt.number === 1;
const firstEvidence = (question: Question, rows: readonly PracticeAttempt[]) =>
  rows.some(row => !row.correct) ? false : rows.length === unitTotal(question) ? true : null;

export function objectiveEvidence(session: Session, topics: readonly string[]) {
  return topics.map(topic => {
    const evidence = session.header.questions.flatMap((question, index) => {
      if (!questionTopics(question).includes(topic)) return [];
      const round = session.rounds[index]!;
      return [{ evidence: firstEvidence(question, round.attempts.filter(first)), technical: round.technical.length > 0 }];
    });
    const correct = evidence.filter(row => row.evidence === true).length;
    const incorrect = evidence.filter(row => row.evidence === false).length;
    return { topic, correct, incorrect, selected: evidence.length, technical: evidence.filter(row => row.technical).length };
  });
}

export function measure(session: Session) {
  const { rounds, header: { questions } } = session;
  const attempts = rounds.flatMap(round => round.attempts);
  const initial = attempts.filter(first);
  const unassisted = initial.filter(row => !row.assisted);
  const byUnit = (['question', 'pair', 'stage'] as const).map(unit => {
    const rows = initial.filter(row => row.unit === unit);
    const unassisted = rows.filter(row => !row.assisted);
    return { unit, eligible: rows.length, accuracy: rate(rows.filter(row => row.correct).length, rows.length),
      unassistedAccuracy: rate(unassisted.filter(row => row.correct).length, unassisted.length) };
  });
  const completed = rounds.filter(round => round.outcome === 'solved').length;
  const excluded = rounds.filter(round => round.outcome === 'skipped' && round.skipReason !== 'learner-choice' && !round.attempts.length).length;
  return {
    assigned: questions.length, completed, excluded, answered: rounds.filter(round => round.attempts.length).length,
    completionRate: rate(completed, questions.length - excluded),
    firstAccuracy: byUnit.filter(row => row.eligible).length <= 1 ? rate(initial.filter(row => row.correct).length, initial.length) : null,
    unassistedAccuracy: byUnit.filter(row => row.eligible).length <= 1 ? rate(unassisted.filter(row => row.correct).length, unassisted.length) : null,
    eventualCorrectness: rate(completed, rounds.filter(round => round.attempts.length).length),
    byUnit, incorrect: attempts.filter(row => !row.correct).length, retries: attempts.length - initial.length,
    hints: rounds.reduce((sum, row) => sum + row.hints, 0), skipped: rounds.filter(row => row.outcome === 'skipped').length,
    technical: rounds.reduce((sum, row) => sum + row.technical.length, 0),
    activeMs: rounds.reduce((sum, row) => sum + row.activeMs, 0),
  };
}

export function completedChallenge(session: Session) {
  if (session.status !== 'completed') return false;
  const result = measure(session);
  return result.completed > 0 && result.completionRate === 1;
}

export function historyFor(sessions: readonly Session[], profileId: string, curriculumId: string): HistoryEntry[] {
  return sessions.filter(row => row.header.profileId === profileId && row.header.curriculumId === curriculumId)
    .flatMap(session => session.header.questions.flatMap((q, index) => {
      const firstAttempts = session.rounds[index]!.attempts.filter(first);
      if (!firstAttempts.length) return [];
      return [{ profileId, sessionId: session.header.id, contentKey: q.contentKey, occurredAt: firstAttempts.at(-1)!.at,
        firstAttemptCorrect: firstEvidence(q, firstAttempts) }];
    }));
}

const asTags = (q: Question) => unique([
  'lesson:' + q.lessonId, 'objective:' + q.lessonId + '/' + q.primarySkill, 'skill:' + q.primarySkill,
  ...q.skillTags.map(id => 'skill:' + id), ...q.vocabularyTags.map(id => 'vocabulary:' + id), ...q.grammarTags.map(id => 'grammar:' + id),
]);
export type MasteryLevel = 'Unseen' | 'Learning' | 'Practicing' | 'Developing' | 'Mastered' | 'Needs review';
export function mastery(sessions: readonly Session[], profileId: string, curriculumId: string, questions: readonly Question[], now: number) {
  const observations = new Map(questions.flatMap(asTags).map(tag => [tag, [] as { at: number; independent: boolean; key: string }[]]));
  for (const session of sessions.filter(row => row.header.profileId === profileId && row.header.curriculumId === curriculumId)) {
    session.header.questions.forEach((q, index) => {
      const round = session.rounds[index]!;
      const attempts = round.attempts.filter(first);
      const evidence = firstEvidence(q, attempts);
      if (evidence === null) return;
      const at = attempts.at(-1)!.at;
      if (at > now) return;
      for (const tag of asTags(q)) {
        const rows = observations.get(tag) ?? [];
        rows.push({ at, key: q.contentKey,
          independent: evidence && attempts.every(row => !row.assisted) });
        observations.set(tag, rows);
      }
    });
  }
  return [...observations].map(([tag, all]) => {
    const recent = all.sort((a, b) => b.at - a.at).slice(0, 8);
    const score = rate(recent.filter(row => row.independent).length, recent.length);
    const distinct = unique(recent.map(row => row.key)).length;
    const age = now - (recent[0]?.at ?? now);
    const level: MasteryLevel = !recent.length ? 'Unseen' : recent.length === 1 ? 'Learning' :
      age >= 21 * day ? 'Needs review' : recent.length < 3 ? 'Practicing' : (score ?? 0) < .6 ? 'Needs review' :
      recent.length >= 5 && distinct >= 3 && (score ?? 0) >= .8 ? 'Mastered' : 'Developing';
    return { tag, samples: recent.length, distinct, score, level, reviewAt: recent[0] ? recent[0].at + day * (level === 'Mastered' ? 21 : 3) : null };
  });
}

export function mistakes(sessions: readonly Session[], profileId: string, curriculumId: string, lessonId?: string) {
  return sessions.filter(row => row.header.profileId === profileId && row.header.curriculumId === curriculumId &&
    (!lessonId || row.header.lessonId === lessonId)).flatMap(session => session.rounds.flatMap((round, index) =>
    round.attempts.filter(row => !row.correct).map(attempt => {
      const question = session.header.questions[index]!;
      return { attempt, question, topics: asTags(question), reviewAt: attempt.at + 3 * day };
    })));
}

export interface CollectionDefinition {
  id: string; title: string; items: readonly { id: string; title: string; mark: string; art?: string }[];
}
export interface RewardEvent {
  id: string; sessionId: string; curriculumId: string; lessonId: string; at: number;
  type: 'star' | 'effort' | 'collectible' | 'badge' | 'milestone' | 'improvement';
  title: string; count?: number; collectionId?: string; itemId?: string;
}
export function rewards(sessions: readonly Session[], definitions: Readonly<Record<string, CollectionDefinition | undefined>>,
  persisted: readonly RewardEvent[] = []): RewardEvent[] {
  const granted = new Set(persisted.map(event => event.id));
  const awardedSessions = new Set(persisted.map(event => event.sessionId));
  const results: RewardEvent[] = [];
  const previous = new Map<string, Session>();
  for (const session of [...sessions].sort((a, b) => (a.completedAt ?? 0) - (b.completedAt ?? 0) || a.header.id.localeCompare(b.header.id))) {
    const at = session.completedAt;
    if (session.status !== 'completed' || at === undefined) continue;
    const { id, profileId, lessonId, lessonVersionId, curriculumId } = session.header;
    const key = JSON.stringify([profileId, curriculumId, lessonVersionId]);
    if (awardedSessions.has(id)) { previous.set(key, session); continue; }
    const score = measure(session);
    if (!score.answered) continue;
    const grant = (kind: RewardEvent['type'], title: string, extra?: Partial<RewardEvent>, suffix = id) => {
      const identity = JSON.stringify([profileId, kind, suffix]);
      if (granted.has(identity)) return;
      granted.add(identity);
      results.push({ ...extra, id: identity, sessionId: id, curriculumId, lessonId, at, type: kind, title });
    };
    grant('effort', 'Trail Explorer');
    if (score.completed) {
      grant('star', 'Trail star', { count: score.completionRate === 1 && (score.firstAccuracy ?? 0) >= .9 ? 3 :
        score.completionRate === 1 && (score.firstAccuracy ?? 0) >= .7 ? 2 : 1 });
      grant('badge', 'First trail completed', undefined, JSON.stringify([curriculumId]));
      const collection = definitions[lessonId];
      if (collection) {
        const collectionKey = (itemId: string) => JSON.stringify([curriculumId, collection.id, itemId]);
        const item = collection.items.find(item => !granted.has(JSON.stringify([profileId, 'collectible', collectionKey(item.id)])));
        if (item) {
          grant('collectible', item.title, { collectionId: collection.id, itemId: item.id }, collectionKey(item.id));
          if (item.id === collection.items.at(-1)?.id) grant('milestone', collection.title + ' complete', undefined, collectionKey('milestone'));
        }
      }
    }
    const earlier = previous.get(key);
    if (earlier && earlier.header.questions.length === session.header.questions.length &&
      earlier.header.settings.mode === session.header.settings.mode && earlier.header.settings.difficulty === session.header.settings.difficulty &&
      earlier.header.settings.skill === session.header.settings.skill && earlier.header.settings.exercise === session.header.settings.exercise) {
      const old = measure(earlier);
      if (old.answered >= 3 && score.answered >= 3 && score.firstAccuracy !== null &&
        old.firstAccuracy !== null && score.firstAccuracy > old.firstAccuracy) grant('improvement', 'Growing confidence');
    }
    previous.set(key, session);
    awardedSessions.add(id);
  }
  return results;
}

export type AssessmentSource = 'local-practice' | 'student-reported' | 'server-verified';
export interface TeacherReportRow {
  profileId: string; curriculumId: string; lessonId: string; lessonVersionId: string; sessionId: string;
  completedAt: number; source: AssessmentSource; metrics: ReturnType<typeof measure>;
  topics: readonly { key: string; practiced: number; missedFirst: number }[];
}
export function teacherRow(session: Session): TeacherReportRow | undefined {
  if (session.completedAt === undefined) return undefined;
  const topics = new Map<string, { key: string; practiced: number; missedFirst: number }>();
  session.header.questions.forEach((q, index) => {
    const rows = session.rounds[index]!.attempts.filter(first);
    if (!rows.length) return;
    for (const key of asTags(q)) {
      const topic = topics.get(key) ?? { key, practiced: 0, missedFirst: 0 };
      topic.practiced++;
      if (rows.some(row => !row.correct)) topic.missedFirst++;
      topics.set(key, topic);
    }
  });
  return { profileId: session.header.profileId,
    curriculumId: session.header.curriculumId, lessonId: session.header.lessonId, lessonVersionId: session.header.lessonVersionId,
    sessionId: session.header.id, completedAt: session.completedAt, source: 'local-practice', metrics: measure(session), topics: [...topics.values()] };
}

export interface ReportPeriod { curriculumId: string; from?: number; to?: number; lessonId?: string; source: AssessmentSource }
export const filterReportingPeriod = (rows: readonly TeacherReportRow[], scope: ReportPeriod) => rows.filter(row =>
  row.curriculumId === scope.curriculumId && row.source === scope.source && (!scope.lessonId || row.lessonId === scope.lessonId) &&
  (scope.from === undefined || row.completedAt >= scope.from) && (scope.to === undefined || row.completedAt < scope.to));

export function lessonProgress(sessions: readonly Session[], pool: readonly Question[], lessonVersionId: string) {
  const rows = sessions.filter(session => session.header.lessonVersionId === lessonVersionId);
  const bank = pool.filter(q => q.lessonVersionId === lessonVersionId);
  const seen = new Set(rows.flatMap(session => session.header.questions.filter((_, index) => session.rounds[index]!.attempts.length).map(q => q.contentKey)));
  const covered = bank.filter(q => seen.has(q.contentKey));
  const completed = rows.filter(row => row.status === 'completed');
  const coverage = (tags: (q: Question) => readonly string[]) => ({ seen: unique(covered.flatMap(tags)), available: unique(bank.flatMap(tags)) });
  return { covered: covered.length, available: bank.length, skills: coverage(q => [q.primarySkill, ...q.skillTags]),
    vocabulary: coverage(q => q.vocabularyTags),
    completed: completed.length, days: unique(completed.map(session => new Date(session.completedAt!).toISOString().slice(0, 10))).length,
    trend: completed.map(teacherRow).sort((a, b) => a!.completedAt - b!.completedAt),
    activities: unique(bank.map(q => q.activityId).filter(Boolean)).map(id => ({ id,
      seen: covered.filter(q => q.activityId === id).length, count: bank.filter(q => q.activityId === id).length })),
  };
}
