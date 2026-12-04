import type { Curriculum } from './catalog';
import { lessonEntries } from './catalog';
import type { ExerciseType, Question, ValidationContext, Difficulty } from './questions/schema';
import { difficulties, exerciseTypes } from './questions/schema';
import { id, integer, list, oneOf, record, validateBank } from './questions/validation';
import { selectQuestions } from './questions/selection';
import type { HistoryEntry } from './questions/selection';

export interface AssignmentScope { kind: 'course' | 'unit' | 'lesson'; id: string }
export interface Challenge {
  id: string; exercise: ExerciseType | 'mixed-review'; count: number; difficulty?: Difficulty; skill?: string; selection?: 'adaptive' | 'balanced';
}
export interface Template {
  id: string; version: number; scope: AssignmentScope; title: string; challenges: readonly Challenge[];
  completion: 'sequential' | 'flexible'; allowRetakes: boolean; status: 'draft' | 'in-review' | 'published' | 'archived';
}
export interface AssignmentInput {
  classId: string; studentId?: string; scope: AssignmentScope; title: string; challenges: readonly Challenge[];
  dueDate?: string; completion: Template['completion']; allowRetakes: boolean;
  template?: { id: string; version: number };
}
export interface Assignment extends AssignmentInput {
  id: string; version: number; orgId: string; createdBy: string; createdAt: number; publishedAt?: number;
  status: 'draft' | 'published' | 'archived'; lessonVersionIds: readonly string[]; bank: readonly Question[];
}
export interface AssignmentLink {
  id: string; version: number; challengeId: string; lessonVersionIds: readonly string[];
  allowRetakes: boolean; assignmentTitle: string;
}
export interface AssignmentEnvironment {
  catalog: readonly Curriculum[]; bank: readonly Question[]; context: ValidationContext;
}

export function scopes(catalog: readonly Curriculum[]) {
  return catalog.flatMap(program => program.courses.flatMap(course => [
    { value: { kind: 'course', id: course.id } as const, title: course.title },
    ...course.units.flatMap(unit => [{ value: { kind: 'unit', id: unit.id } as const, title: unit.title },
      ...unit.lessons.filter(lesson => lesson.status === 'published').map(lesson => ({
        value: { kind: 'lesson', id: lesson.id } as const, title: lesson.title,
      }))]),
  ]));
}
export function scopeLessons(scope: AssignmentScope, environment: AssignmentEnvironment) {
  return lessonEntries(environment.catalog).filter(({ lesson, course, unit }) => lesson.status === 'published' &&
    (scope.kind === 'lesson' ? lesson.id : scope.kind === 'unit' ? unit.id : course.id) === scope.id);
}
export function scopeVersions(scope: AssignmentScope, environment: AssignmentEnvironment) {
  return scopeLessons(scope, environment).flatMap(({ curriculum, lesson }) => environment.context.lessons.filter(row =>
    row.status === 'published' && row.curriculumId === curriculum.id && row.lessonId === lesson.id &&
    row.lessonVersionId === (lesson.contentVersionId ?? lesson.id + '.v' + lesson.version)));
}
export function eligible(scope: AssignmentScope, environment: AssignmentEnvironment) {
  const versions = new Set(scopeVersions(scope, environment).map(row => row.lessonVersionId));
  return validateBank(environment.bank.filter(q => versions.has(q.lessonVersionId) && q.status === 'published' && q.origin !== 'fixture'),
    environment.context).questions;
}
export const questionMatchesChallenge = (q: Question, challenge: Challenge) =>
  (challenge.exercise === 'mixed-review' ? q.classification !== 'extension' : q.exerciseType === challenge.exercise) &&
  (!challenge.difficulty || q.difficulty === challenge.difficulty) &&
  (!challenge.skill || [q.primarySkill, ...q.skillTags].includes(challenge.skill));
export function challengeAvailability(bank: readonly Question[], challenge: Challenge) {
  return new Set(bank.filter(q => questionMatchesChallenge(q, challenge)).map(q => q.contentKey)).size;
}

export function validChallenge(value: unknown): value is Challenge {
  return record(value) && id(value.id) && oneOf(value.exercise, [...exerciseTypes, 'mixed-review']) && integer(value.count) &&
    value.count >= 1 && value.count <= 100 && (value.difficulty === undefined || oneOf(value.difficulty, difficulties)) &&
    (value.skill === undefined || id(value.skill)) && (value.selection === undefined || oneOf(value.selection, ['adaptive', 'balanced']));
}

export function reviewAssignment(input: AssignmentInput, environment: AssignmentEnvironment) {
  const choices = eligible(input.scope, environment);
  const versions = scopeVersions(input.scope, environment);
  const errors: string[] = [];
  if (!input.title.trim() || input.title.length > 100) errors.push('Enter an assignment title (1–100 characters).');
  if (!versions.length || new Set(versions.map(row => row.curriculumId)).size !== 1) errors.push('Select a published curriculum scope.');
  if (!list(input.challenges, validChallenge) || !input.challenges.length || input.challenges.length > 32 ||
      new Set(input.challenges.map(row => row.id)).size !== input.challenges.length) errors.push('Use 1–32 distinct valid challenges.');
  if (input.dueDate && (!/^\d{4}-\d{2}-\d{2}$/.test(input.dueDate) || !Number.isFinite(Date.parse(input.dueDate))))
    errors.push('Enter a valid due date.');
  const rows = input.challenges.map(challenge => {
    const mixed = challenge.exercise === 'mixed-review';
    const supportsMixed = versions.length === 1 && Boolean(versions[0]?.mixedReview?.length);
    const available = mixed && !supportsMixed ? 0 : challengeAvailability(choices, challenge);
    const coverage = mixed && supportsMixed && validChallenge(challenge) ? planChallenge({
      bank: choices, lessonVersionIds: versions.map(row => row.lessonVersionId),
    }, challenge, environment.context, 'assignment-preview', 'assignment-preview', [], 0).coverage : undefined;
    if (available < challenge.count) errors.push(challenge.exercise + ' needs ' + challenge.count + ' unique questions; ' + available + ' available.');
    return { challengeId: challenge.id, available, requested: challenge.count, coverage };
  });
  return { errors, rows, versions, choices };
}

export function planChallenge(assignment: Pick<Assignment, 'bank' | 'lessonVersionIds'>, challenge: Challenge,
  context: ValidationContext, seed: string, profileId: string, history: readonly HistoryEntry[], now: number, source: 'lab' | 'published' = 'published') {
  const requiredTopics = assignment.lessonVersionIds.length === 1 ?
    context.lessons.find(row => row.lessonVersionId === assignment.lessonVersionIds[0])?.mixedReview : undefined;
  const mixed = challenge.exercise === 'mixed-review';
  return selectQuestions(assignment.bank.filter(q => (!mixed || requiredTopics?.length) &&
      assignment.lessonVersionIds.includes(q.lessonVersionId) && questionMatchesChallenge(q, challenge)), context,
    { mode: challenge.exercise === 'mixed-review' ? { mode: 'mixed', size: challenge.count } :
      { mode: 'exercise', exerciseType: challenge.exercise, size: challenge.count }, source, requiredTopics: mixed ? requiredTopics : undefined,
      profileId, seed, now, history: challenge.selection === 'balanced' ? [] : history });
}

export function cloneTemplate(template: Template): AssignmentInput['challenges'] {
  return template.challenges.map(challenge => ({ ...challenge }));
}

export const assignmentCloud = { status: 'disabled', reason: 'staging-security-pending' } as const;
