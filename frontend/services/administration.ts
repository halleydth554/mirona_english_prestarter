import { permits, csv } from '../domain/administration';
import type {
  AccountStatus, AssignmentRecord, ClassRecord, LessonDraft, LessonRevision, ManagementSnapshot, Principal,
  ReportFilters, ResourceScope, StudentRecord, StudentReport,
} from '../domain/administration';
import { studentCatalog } from '../domain/catalog';
import type { Curriculum } from '../domain/catalog';

type StudentInput = Pick<StudentRecord, 'displayName' | 'status'>;
type ClassInput = Pick<ClassRecord, 'title' | 'code' | 'status'>;
export type ReleaseAction = 'submit' | 'return' | 'publish' | 'archive' | 'revise';
export type LessonEdit = Pick<LessonDraft, 'title' | 'summary'> & {
  starter?: { objective: string; glyph: string; word: string };
};
export interface StudentRepository {
  saveStudent(actor: Principal, input: StudentInput, id?: string): Promise<StudentRecord>;
}
export interface ClassRepository {
  saveClass(actor: Principal, input: ClassInput, id?: string): Promise<ClassRecord>;
}
export interface EnrollmentRepository {
  placeStudent(actor: Principal, studentId: string, classId: string, expectedClassId?: string): Promise<void>;
}
export interface TeacherRepository {
  assignTeacher(actor: Principal, teacherId: string, classId: string): Promise<void>;
}
export interface LessonRepository {
  createLesson(actor: Principal, input: LessonDraft): Promise<void>;
  editLesson(actor: Principal, id: string, input: LessonEdit): Promise<void>;
  releaseLesson(actor: Principal, revisionId: string, action: ReleaseAction): Promise<void>;
  publishedCatalog(actor: Principal): Promise<Curriculum[]>;
}
export interface QuestionRepository {
  releaseQuestion(actor: Principal, revisionId: string, action: ReleaseAction): Promise<void>;
}
export interface AssignmentRepository {
  assignLesson(actor: Principal, classId: string, lessonId: string, dueDate?: string): Promise<void>;
}
export interface ReportingRepository {
  studentReport(actor: Principal, filters: ReportFilters & { studentId: string }): Promise<StudentReport>;
  rosterCsv(actor: Principal, classId: string): Promise<string>;
  addComment(actor: Principal, classId: string, studentId: string, body: string): Promise<void>;
}

// The scoped read model groups curriculum, media and audit queries for this preview.
export interface AdministrationRepository extends StudentRepository, ClassRepository, EnrollmentRepository,
  TeacherRepository, LessonRepository, QuestionRepository, AssignmentRepository, ReportingRepository {
  snapshot(actor: Principal): Promise<ManagementSnapshot>;
}

type Permission = Parameters<typeof permits>[1];
const releasePermission: Record<ReleaseAction, Permission> = {
  revise: 'content:edit', submit: 'content:edit', return: 'content:review', publish: 'content:publish', archive: 'content:publish',
};
const nextRelease = { submit: ['draft', 'in-review'], return: ['in-review', 'draft'],
  publish: ['in-review', 'published'], archive: ['published', 'archived'] } as const;

function requiredText(value: string, label: string, max = 80): string {
  if (typeof value !== 'string') throw new Error(label + ' is invalid.');
  const result = value.trim();
  if (!result || result.length > max || /[\u0000-\u001f\u007f]/.test(result)) {
    throw new Error(label + ' must contain 1–' + max + ' characters without control characters.');
  }
  return result;
}

function status(value: AccountStatus): AccountStatus {
  if (value !== 'active' && value !== 'inactive') throw new Error('Choose a valid status.');
  return value;
}

function date(value: string | undefined): string | undefined {
  if (!value) return undefined;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value) || !Number.isFinite(Date.parse(value)) ||
    new Date(value).toISOString().slice(0, 10) !== value) throw new Error('Choose a valid calendar date.');
  return value;
}

function find<T extends { id: string }>(rows: readonly T[], id: string): T {
  const result = rows.find(row => row.id === id);
  if (!result) throw new Error('This record is unavailable.');
  return result;
}

export function createMemoryAdministration(seed: ManagementSnapshot, now = () => new Date().toISOString()): AdministrationRepository {
  const data = structuredClone(seed);
  const orgId = data.organization.id;
  const comments: StudentReport['comments'][number][] = [];
  const id = () => crypto.randomUUID();
  const scope = (classId?: string, studentId?: string): ResourceScope => ({ orgId, classId, studentId });
  const activeEnrollment = (studentId: string) => data.enrollments.find(row => row.studentId === studentId && !row.endedAt);
  function allowed(actor: Principal, permission: Permission, classId?: string, studentId?: string) {
    return permits(actor, permission, scope(classId, studentId), data.teacherAssignments) &&
      (actor.role !== 'teacher' || data.teachers.some(row => row.id === actor.id && row.orgId === orgId && row.status === 'active'));
  }
  function requirePermission(actor: Principal, permission: Permission, classId?: string, studentId?: string) {
    if (!allowed(actor, permission, classId, studentId)) throw new Error('This action is unavailable for this preview role.');
  }
  function audit(actor: Principal, action: string, resourceId: string) {
    data.audit.unshift({ id: id(), actorId: actor.id, action, resourceId, happenedAt: now() });
  }
  function classFor(id: string) { return find(data.classes.filter(row => row.orgId === orgId), id); }
  function studentFor(id: string) { return find(data.students.filter(row => row.orgId === orgId), id); }
  function published() {
    return studentCatalog(data.curriculum.map(curriculum => ({ ...curriculum, courses: curriculum.courses.map(course => ({
      ...course, units: course.units.map(unit => ({ ...unit, lessons: data.lessons.flatMap(lesson => {
        if (lesson.orgId !== orgId || lesson.unitId !== unit.id || !lesson.publishedVersionId) return [];
        const revision = data.lessonVersions.find(row => row.id === lesson.publishedVersionId && row.lessonId === lesson.id);
        if (!revision || revision.status !== 'published') return [];
        return [{ ...revision.content, id: lesson.id, order: lesson.order, slug: lesson.slug, version: revision.version, status: revision.status }];
      }) })),
    })) })));
  }
  function validateReportClass(actor: Principal, classId: string, permission: Permission) {
    requirePermission(actor, permission, classId);
    return classFor(classId);
  }
  function reportStudent(classId: string, studentId: string) {
    const student = studentFor(studentId);
    if (!data.enrollments.some(row => row.classId === classId && row.studentId === studentId)) throw new Error('This record is unavailable.');
    return student;
  }
  function validateLesson(revision: LessonRevision) {
    const content = revision.content;
    if (!content.title.trim() || !content.summary.trim() || !content.objectives.length || !content.activities.length) {
      throw new Error('A lesson needs a title, summary, objective and compatible activity before publishing.');
    }
    const activityIds = new Set<string>();
    for (const activity of content.activities) {
      if (!activity.id || activityIds.has(activity.id) || !content.exercise.kinds.includes(activity.kind) ||
        (activity.kind === 'explore' ? !activity.letters.length : !activity.questions.length)) {
        throw new Error('Review activity IDs and exercise registry references.');
      }
      activityIds.add(activity.id);
    }
    const references = [content.theme.world, content.theme.scene, content.theme.reward, ...Object.values(content.theme.mascot ?? {}), ...content.assets];
    if (references.some(ref => ref && !data.assets.some(asset => asset.id === ref.id && asset.status === 'approved' && asset.license))) {
      throw new Error('Review the source and license of every asset before publishing.');
    }
    if (revision.questionVersionIds.some(questionId => !data.questions.some(question =>
      question.id === questionId && question.lessonId === revision.lessonId && question.status === 'published'))) {
      throw new Error('Referenced question versions must be published first.');
    }
  }
  return {
    async snapshot(actor) {
      if (actor.orgId !== orgId) throw new Error('This preview is unavailable.');
      if (actor.role === 'admin') {
        requirePermission(actor, 'roster:read');
        const content = allowed(actor, 'content:read');
        return structuredClone({ ...data, classes: data.classes.filter(row => row.orgId === orgId),
          students: data.students.filter(row => row.orgId === orgId), teachers: data.teachers.filter(row => row.orgId === orgId),
          enrollments: data.enrollments.filter(row => row.orgId === orgId),
          curriculum: content ? data.curriculum : [], lessons: content ? data.lessons : [],
          lessonVersions: content ? data.lessonVersions : [], questions: content ? data.questions : [], assets: content ? data.assets : [],
          audit: allowed(actor, 'audit:read') ? data.audit : [],
        });
      }
      if (actor.role !== 'teacher' || !actor.permissions.includes('roster:read')) throw new Error('This preview is unavailable.');
      const classes = data.classes.filter(row => row.orgId === orgId && allowed(actor, 'roster:read', row.id));
      const classIds = new Set(classes.map(row => row.id));
      const enrollments = data.enrollments.filter(row => row.orgId === orgId && classIds.has(row.classId));
      const students = data.students.filter(row => row.orgId === orgId && enrollments.some(e => e.studentId === row.id));
      return structuredClone({ organization: data.organization, classes, students, enrollments, curriculum: published(),
        teacherAssignments: data.teacherAssignments.filter(row => row.teacherId === actor.id && classIds.has(row.classId)),
        teachers: data.teachers.filter(row => row.orgId === orgId && row.id === actor.id),
        lessons: [], lessonVersions: [], questions: [], assets: [], audit: [],
        assignments: data.assignments.filter(row => classIds.has(row.classId)),
      });
    },
    async saveStudent(actor, input, studentId) {
      requirePermission(actor, 'roster:write');
      const previous = studentId ? studentFor(studentId) : undefined;
      const student = { id: previous?.id ?? id(), orgId, displayName: requiredText(input.displayName, 'Student name'), status: status(input.status) };
      if (previous) Object.assign(previous, student);
      else data.students.push(student);
      audit(actor, previous ? 'Student updated' : 'Student created', student.id);
      return structuredClone(student);
    },
    async saveClass(actor, input, classId) {
      requirePermission(actor, 'roster:write');
      const previous = classId ? classFor(classId) : undefined;
      const code = requiredText(input.code, 'Class code', 16).toUpperCase();
      if (!/^[A-Z0-9-]+$/.test(code)) throw new Error('Use letters, numbers or hyphens for the class code.');
      if (data.classes.some(row => row.orgId === orgId && row.code === code && row.id !== classId)) throw new Error('This class code is already used.');
      const next = { id: previous?.id ?? id(), orgId, code, title: requiredText(input.title, 'Class name'), status: status(input.status) };
      if (previous) Object.assign(previous, next);
      else data.classes.push(next);
      audit(actor, previous ? 'Class updated' : 'Class created', next.id);
      return structuredClone(next);
    },
    async placeStudent(actor, studentId, classId, expectedClassId) {
      requirePermission(actor, 'roster:write');
      const student = studentFor(studentId);
      const target = classFor(classId);
      const current = activeEnrollment(studentId);
      if (student.status !== 'active' || target.status !== 'active') throw new Error('The student and destination class must be active.');
      if (current?.classId !== expectedClassId) throw new Error('The enrollment changed. Reload before continuing.');
      if (current?.classId === classId) throw new Error('The student is already enrolled in this class.');
      const startedAt = now();
      if (current) current.endedAt = startedAt;
      data.enrollments.push({ id: id(), orgId, studentId, classId, startedAt });
      audit(actor, current ? 'Student transferred' : 'Student enrolled', studentId);
    },
    async assignTeacher(actor, teacherId, classId) {
      requirePermission(actor, 'roster:write');
      const teacher = find(data.teachers.filter(row => row.orgId === orgId), teacherId);
      if (teacher.status !== 'active' || classFor(classId).status !== 'active') throw new Error('The teacher and class must be active.');
      if (data.teacherAssignments.some(row => row.teacherId === teacherId && row.classId === classId && !row.endedAt)) {
        throw new Error('This teacher is already assigned.');
      }
      data.teacherAssignments.push({ teacherId, classId, startedAt: now() });
      audit(actor, 'Teacher assigned', classId);
    },
    async createLesson(actor, input) {
      requirePermission(actor, 'content:edit');
      const units = data.curriculum.flatMap(curriculum => curriculum.courses.flatMap(course => course.units));
      const unit = find(units, input.unitId);
      const slug = requiredText(input.slug, 'Lesson slug', 64);
      if (!/^[a-z\d]+(?:-[a-z\d]+)*$/.test(slug)) throw new Error('Use lower-case words separated by hyphens for the slug.');
      if (data.lessons.some(row => row.orgId === orgId && row.unitId === unit.id && row.slug === slug)) throw new Error('This slug is already used in the unit.');
      if (!Number.isSafeInteger(input.order) || input.order < 1) throw new Error('Enter a positive display order.');
      const lessonId = id();
      const title = requiredText(input.title, 'Lesson title');
      const summary = requiredText(input.summary, 'Lesson summary', 400);
      data.lessons.push({ id: lessonId, orgId, unitId: unit.id, slug, order: input.order });
      data.lessonVersions.push({ id: id(), lessonId, version: 1, status: 'draft', updatedAt: now(), questionVersionIds: [],
        content: { title, summary, objectives: [], vocabulary: [], grammar: [], exercise: { kinds: [], skillIds: [] },
          theme: unit.theme, assets: [], activities: [] } });
      audit(actor, 'Lesson draft created', lessonId);
    },
    async editLesson(actor, revisionId, input) {
      requirePermission(actor, 'content:edit');
      const revision = find(data.lessonVersions, revisionId);
      if (revision.status !== 'draft') throw new Error('Only draft revisions can be edited.');
      const content = { ...revision.content, title: requiredText(input.title, 'Lesson title'),
        summary: requiredText(input.summary, 'Lesson summary', 400) };
      if (input.starter) {
        const glyph = requiredText(input.starter.glyph, 'Letter', 1).toUpperCase();
        const word = requiredText(input.starter.word, 'Vocabulary word', 32);
        const objective = requiredText(input.starter.objective, 'Learning objective', 160);
        if (content.activities.length || !/^[A-Z]$/.test(glyph) || !/^[a-z]+$/i.test(word) || word[0]?.toUpperCase() !== glyph) {
          throw new Error('A starter activity needs one English letter and a word that starts with it.');
        }
        content.objectives = [objective];
        content.vocabulary = [word];
        content.exercise = { kinds: ['explore'], skillIds: ['letter-recognition'] };
        content.activities = [{ id: revision.lessonId + '-explore', kind: 'explore', title: 'Letter practice', letters: [{ glyph, word }] }];
      }
      revision.content = content;
      revision.updatedAt = now();
      audit(actor, 'Lesson draft edited', revision.id);
    },
    async releaseLesson(actor, revisionId, action) {
      requirePermission(actor, releasePermission[action]);
      const revision = find(data.lessonVersions, revisionId);
      const track = find(data.lessons.filter(row => row.orgId === orgId), revision.lessonId);
      if (action === 'revise') {
        const history = data.lessonVersions.filter(row => row.lessonId === revision.lessonId);
        if (revision.status !== 'published' && revision.status !== 'archived') throw new Error('Start a revision from a released version.');
        if (history.some(row => row.status === 'draft' || row.status === 'in-review')) throw new Error('This lesson already has an open revision.');
        data.lessonVersions.push({ ...structuredClone(revision), id: id(), version: Math.max(...history.map(row => row.version)) + 1,
          status: 'draft', updatedAt: now() });
      } else {
        const [before, after] = nextRelease[action];
        if (revision.status !== before) throw new Error('This lifecycle transition is unavailable.');
        if (action === 'publish') {
          validateLesson(revision);
          const previous = data.lessonVersions.find(row => row.id === track.publishedVersionId);
          if (previous) { previous.status = 'archived'; previous.updatedAt = now(); }
          track.publishedVersionId = revision.id;
        }
        if (action === 'archive') {
          if (track.publishedVersionId !== revision.id) throw new Error('This revision is no longer published.');
          track.publishedVersionId = undefined;
        }
        revision.status = after;
        revision.updatedAt = now();
      }
      audit(actor, 'Lesson · ' + action, revisionId);
    },
    async publishedCatalog(actor) {
      if (!permits(actor, 'catalog:read', { orgId, published: true })) throw new Error('This catalog is unavailable.');
      return structuredClone(published());
    },
    async releaseQuestion(actor, revisionId, action) {
      requirePermission(actor, releasePermission[action]);
      const revision = find(data.questions, revisionId);
      const history = data.questions.filter(row => row.questionId === revision.questionId);
      if (action === 'revise') {
        if (revision.status !== 'published' && revision.status !== 'archived') throw new Error('Start a revision from a released version.');
        if (history.some(row => row.status === 'draft' || row.status === 'in-review')) throw new Error('This question already has an open revision.');
        data.questions.push({ ...structuredClone(revision), id: id(), version: Math.max(...history.map(row => row.version)) + 1, status: 'draft' });
      } else {
        const [before, after] = nextRelease[action];
        if (revision.status !== before) throw new Error('This lifecycle transition is unavailable.');
        if (action === 'publish' && (!revision.prompt.trim() || revision.options.length < 2 ||
          new Set(revision.options).size !== revision.options.length || !revision.options.includes(revision.answer))) {
          throw new Error('Review the prompt, answer and distinct options before publishing.');
        }
        if (action === 'archive' && data.lessonVersions.some(row => row.status === 'published' && row.questionVersionIds.includes(revision.id))) {
          throw new Error('A published lesson still references this version.');
        }
        revision.status = after;
      }
      audit(actor, 'Question · ' + action, revisionId);
    },
    async assignLesson(actor, classId, lessonId, dueDate) {
      requirePermission(actor, 'assignment:write', classId);
      if (classFor(classId).status !== 'active') throw new Error('Select an active class.');
      const track = find(data.lessons.filter(row => row.orgId === orgId), lessonId);
      const revision = data.lessonVersions.find(row => row.id === track.publishedVersionId && row.status === 'published');
      if (!revision) throw new Error('Select a published lesson.');
      const assignment: AssignmentRecord = { id: id(), classId, lessonId, lessonVersionId: revision.id,
        activityIds: revision.content.activities.map(activity => activity.id), title: revision.content.title, createdAt: now(), dueDate: date(dueDate) };
      data.assignments.push(assignment);
      audit(actor, 'Lesson assigned', assignment.id);
    },
    async studentReport(actor, filters) {
      validateReportClass(actor, filters.classId, 'learning:read');
      const student = reportStudent(filters.classId, filters.studentId);
      const from = date(filters.from);
      const to = date(filters.to);
      if (from && to && from > to) throw new Error('The start date must be on or before the end date.');
      if (filters.lessonId && !data.lessons.some(row => row.id === filters.lessonId && row.orgId === orgId &&
        (row.publishedVersionId || data.assignments.some(a => a.lessonId === row.id && a.classId === filters.classId)))) {
        throw new Error('This lesson is unavailable for the selected class.');
      }
      if (filters.sessionId) throw new Error('This session is unavailable in this preview.');
      return structuredClone({ student, filters, metrics: null, lessonProgress: [],
        enrollmentHistory: data.enrollments.filter(row => row.studentId === student.id && allowed(actor, 'learning:read', row.classId)),
        comments: comments.filter(row => row.studentId === student.id && row.classId === filters.classId &&
          (!from || row.createdAt.slice(0, 10) >= from) && (!to || row.createdAt.slice(0, 10) <= to)),
      });
    },
    async rosterCsv(actor, classId) {
      const record = validateReportClass(actor, classId, 'report:export');
      const enrollment = data.enrollments.filter(row => row.classId === classId && !row.endedAt);
      return csv([['Preview', 'Class code', 'Student', 'Status'], ...enrollment.map(row => {
        const student = studentFor(row.studentId);
        return ['Synthetic data', record.code, student.displayName, student.status];
      })]);
    },
    async addComment(actor, classId, studentId, body) {
      validateReportClass(actor, classId, 'comment:write');
      reportStudent(classId, studentId);
      if (activeEnrollment(studentId)?.classId !== classId) throw new Error('Teacher comments require a current enrollment.');
      const comment = { id: id(), classId, studentId, teacherId: actor.id, body: requiredText(body, 'Comment', 500), createdAt: now() };
      comments.push(comment);
      audit(actor, 'Teacher comment added', comment.id);
    },
  };
}
