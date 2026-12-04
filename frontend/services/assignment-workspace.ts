import { permits } from '../domain/administration';
import type { ManagementSnapshot, Principal } from '../domain/administration';
import { questionMatchesChallenge, reviewAssignment } from '../domain/assignments';
import type { Assignment, AssignmentEnvironment, AssignmentInput, Template } from '../domain/assignments';
import type { Question } from '../domain/questions/schema';
import { list, record, validateBank, validateQuestion } from '../domain/questions/validation';

export interface Workspace {
  assignments: Assignment[]; questions: Question[]; templates: Template[];
  audit: { actorId: string; action: string; resourceId: string; at: number }[];
}
type Directory = Pick<ManagementSnapshot, 'organization' | 'classes' | 'teacherAssignments' | 'students' | 'enrollments'>;
const denied = () => new Error('Unavailable in your assigned scope.');
function teacherAllowed(actor: Principal, directory: Directory, classId: string) {
  return actor.role === 'teacher' && directory.classes.some(row => row.id === classId && row.orgId === directory.organization.id &&
    row.status === 'active') && permits(actor, 'assignment:write', { orgId: directory.organization.id, classId }, directory.teacherAssignments);
}
function member(directory: Directory, studentId: string, classId: string) {
  return directory.students.some(row => row.id === studentId && row.orgId === directory.organization.id && row.status === 'active') &&
    directory.enrollments.some(row => row.studentId === studentId && row.classId === classId && row.orgId === directory.organization.id && !row.endedAt);
}
export function studentAssignments(actor: Principal, directory: Directory, state: Workspace, history = false) {
  if (actor.role !== 'student' || !actor.studentId ||
    !permits(actor, 'learning:read', { orgId: directory.organization.id, studentId: actor.studentId })) return [];
  const rows = state.assignments.filter(row => row.orgId === actor.orgId && row.status !== 'draft' &&
    (!row.studentId || row.studentId === actor.studentId) && member(directory, actor.studentId!, row.classId));
  if (history) return rows.filter(row => row.publishedAt !== undefined);
  const active = rows.filter(row => row.status === 'published' && !rows.some(other => other.id === row.id && other.version > row.version));
  return active.sort((a, b) => (b.publishedAt ?? 0) - (a.publishedAt ?? 0))
    .filter((row, index, all) => all.findIndex(candidate => candidate.scope.kind === row.scope.kind && candidate.scope.id === row.scope.id) === index);
}
export function scopedAssignments(actor: Principal, directory: Directory, workspace: Workspace) {
  return workspace.assignments.filter(row => row.orgId === directory.organization.id && teacherAllowed(actor, directory, row.classId));
}

interface Mutation<T> { state: Workspace; value: T }
function audit(state: Workspace, actor: Principal, action: string, resourceId: string, at: number): Workspace {
  return { ...state, audit: [...state.audit, { actorId: actor.id, action, resourceId, at }] };
}
export function saveAssignment(state: Workspace, actor: Principal, directory: Directory, environment: AssignmentEnvironment,
  input: AssignmentInput, at: number, action: 'draft' | 'publish', edit?: { id: string; version: number }): Mutation<Assignment> {
  if (!teacherAllowed(actor, directory, input.classId) || (input.studentId && !member(directory, input.studentId, input.classId))) throw denied();
  const previous = edit && state.assignments.find(row => row.id === edit.id && row.version === edit.version);
  if (edit && (!previous || !teacherAllowed(actor, directory, previous.classId) || previous.classId !== input.classId ||
      state.assignments.some(row => row.id === edit.id && row.version > edit.version) || previous.status === 'archived')) throw denied();
  const review = reviewAssignment(input, environment);
  if (action === 'publish' && review.errors.length) throw new Error(review.errors.join(' '));
  if (!input.title.trim() || !['sequential', 'flexible'].includes(input.completion) || typeof input.allowRetakes !== 'boolean')
    throw new Error('Assignment metadata is invalid.');
  const version = previous ? previous.version + (previous.status === 'draft' ? 0 : 1) : 1;
  const bank = action === 'publish' ? review.choices.filter(q => input.challenges.some(challenge => questionMatchesChallenge(q, challenge))) : [];
  const assignment: Assignment = { ...structuredClone(input), id: previous?.id ?? crypto.randomUUID(), version,
    orgId: actor.orgId, createdBy: actor.id, createdAt: previous?.version === version ? previous.createdAt : at,
    publishedAt: action === 'publish' ? at : undefined, status: action === 'publish' ? 'published' : 'draft',
    lessonVersionIds: review.versions.map(row => row.lessonVersionId), bank };
  return { value: assignment, state: audit({ ...state, assignments: [
    ...state.assignments.filter(row => row.id !== assignment.id || row.version !== version), assignment,
  ] }, actor, 'assignment.' + action, assignment.id, at) };
}
export function archiveAssignment(state: Workspace, actor: Principal, directory: Directory, assignment: Assignment, at: number) {
  const row = scopedAssignments(actor, directory, state).find(row => row.id === assignment.id && row.version === assignment.version);
  if (!row || row.status !== 'published' || state.assignments.some(candidate => candidate.id === row.id && candidate.version > row.version &&
    candidate.status !== 'draft')) throw denied();
  return audit({ ...state, assignments: state.assignments.map(candidate => candidate !== row ? candidate : { ...row, status: 'archived' }) },
    actor, 'assignment.archive', row.id, at);
}
export function saveTemplate(state: Workspace, actor: Principal, directory: Directory, template: Template, environment: AssignmentEnvironment, at: number) {
  if (template.status === 'published' && !permits(actor, 'content:publish', { orgId: directory.organization.id })) throw denied();
  if (!permits(actor, 'content:edit', { orgId: directory.organization.id })) throw denied();
  const validation = reviewAssignment({ ...template, classId: '' }, environment);
  if (validation.errors.length) throw new Error(validation.errors.join(' '));
  const already = state.templates.filter(row => row.id === template.id);
  const latest = Math.max(0, ...already.map(row => row.version));
  if (latest >= template.version) throw new Error('A template update must use a new version.');
  return audit({ ...state, templates: [...state.templates, structuredClone(template)] }, actor, 'template.' + template.status, template.id, at);
}

export function inspectImport(raw: string, environment: AssignmentEnvironment, state: Workspace) {
  try {
    const document: unknown = JSON.parse(raw);
    if (!record(document) || document.schemaVersion !== 1 || !list(document.questions, record) || !document.questions.length)
      return { questions: [], errors: ['Use a JSON object with schemaVersion 1 and a non-empty questions array (max 256).'] };
    const rows = document.questions.map(value => ({ ...value, status: 'draft' }));
    const result = validateBank(rows, environment.context);
    const errors = result.errors.map(issue => (issue.questionId ?? 'Question') + ' · ' + issue.path + ' · ' + issue.message);
    for (const row of result.questions) {
      const revisions = [...environment.bank, ...state.questions].filter(q => q.questionId === row.questionId);
      const version = Math.max(0, ...revisions.map(q => q.questionVersion));
      if (row.questionVersion !== version + 1) errors.push(row.questionId + ' must use version ' + (version + 1) + '.');
      if ([...environment.bank, ...state.questions].some(q => q.questionId !== row.questionId && q.lessonVersionId === row.lessonVersionId &&
        q.status !== 'archived' && q.contentKey === row.contentKey)) errors.push(row.questionId + ' duplicates another question.');
    }
    return { questions: result.questions, errors };
  } catch {
    return { questions: [], errors: ['The document is not valid JSON.'] };
  }
}

export function commitImport(state: Workspace, actor: Principal, directory: Directory, environment: AssignmentEnvironment, raw: string, at: number) {
  if (!permits(actor, 'content:edit', { orgId: directory.organization.id })) throw denied();
  const checked = inspectImport(raw, environment, state);
  if (checked.errors.length) throw new Error(checked.errors.join(' '));
  return audit({ ...state, questions: [...state.questions, ...checked.questions] }, actor, 'question.import', 'question-bank', at);
}

export function releaseQuestion(state: Workspace, actor: Principal, directory: Directory, environment: AssignmentEnvironment,
  question: Question, status: 'in-review' | 'published' | 'archived' | 'draft', at: number) {
  const permission = status === 'published' || status === 'archived' ? 'content:publish' : 'content:review';
  if (!permits(actor, permission, { orgId: directory.organization.id })) throw denied();
  const saved = state.questions.find(row => row.questionId === question.questionId && row.questionVersion === question.questionVersion);
  const current = saved ?? (status === 'archived' ? environment.bank.find(row => row.questionId === question.questionId &&
    row.questionVersion === question.questionVersion && row.status === 'published') : undefined);
  if (!current || !({ draft: ['in-review'], 'in-review': ['published', 'draft'], published: ['archived'], archived: [] } as const)[current.status]
    .some(target => target === status)) throw new Error('That publication transition is unavailable.');
  const next = { ...current, status };
  const checked = validateQuestion(next, environment.context);
  if (checked.errors.length || status === 'published' && [...state.questions, ...environment.bank].some(row =>
    row.status === 'published' && row.questionId !== next.questionId && row.lessonVersionId === next.lessonVersionId &&
    row.contentKey === next.contentKey)) throw new Error('Question validation or duplicate check failed.');
  const questions = saved ? state.questions.map(row => row === current ? next :
    status === 'published' && next.questionId === row.questionId && row.status === 'published' ? { ...row, status: 'archived' as const } : row) :
    [...state.questions, next];
  return audit({ ...state, questions },
  actor, 'question.' + status, question.questionId, at);
}

export function publishedBank(base: readonly Question[], authored: readonly Question[]) {
  return [...base, ...authored].filter(row => row.status === 'published' && !authored.some(replacement => replacement.questionId === row.questionId &&
    (replacement.status === 'published' && replacement.questionVersion > row.questionVersion ||
      replacement.status === 'archived' && replacement.questionVersion >= row.questionVersion)));
}
