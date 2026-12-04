import type { Curriculum, Lesson, ReleaseStatus } from './catalog';

export type Portal = 'student' | 'teacher' | 'admin';
export type Role = Portal | 'guest';
export type Permission = 'catalog:read' | 'learning:read' | 'learning:write' | 'roster:read' | 'roster:write' |
  'assignment:write' | 'comment:write' | 'report:export' | 'content:read' | 'content:edit' | 'content:review' |
  'content:publish' | 'audit:read' | 'account:manage' | 'system:manage';
export interface Principal {
  id: string;
  role: Role;
  orgId: string;
  permissions: readonly Permission[];
  studentId?: string;
}
export interface ResourceScope { orgId: string; classId?: string; studentId?: string; published?: boolean; publicAccess?: boolean }
export interface TeacherClassAssignment { teacherId: string; classId: string; startedAt: string; endedAt?: string }
export const rolePermissions: Record<Role, readonly Permission[]> = {
  guest: ['catalog:read'],
  student: ['catalog:read', 'learning:read', 'learning:write'],
  teacher: ['catalog:read', 'roster:read', 'learning:read', 'assignment:write', 'comment:write', 'report:export'],
  admin: ['catalog:read', 'roster:read', 'roster:write', 'content:read', 'content:edit', 'content:review',
    'content:publish', 'audit:read', 'account:manage', 'system:manage'],
};

// Mirrors the planned policy for demo navigation and repository contracts.
export function permits(actor: Principal, permission: Permission, scope: ResourceScope,
  assignments: readonly TeacherClassAssignment[] = []): boolean {
  if (!actor.permissions.includes(permission) || !rolePermissions[actor.role].includes(permission)) return false;
  if (permission === 'catalog:read') return scope.published === true &&
    (actor.role === 'guest' ? scope.publicAccess === true : Boolean(actor.orgId && actor.orgId === scope.orgId));
  if (!actor.orgId || actor.orgId !== scope.orgId) return false;
  if (actor.role === 'student') return Boolean(actor.studentId && scope.studentId === actor.studentId);
  if (actor.role === 'teacher') return Boolean(scope.classId && assignments.some(row =>
    row.teacherId === actor.id && row.classId === scope.classId && !row.endedAt));
  return actor.role === 'admin';
}

export type AccountStatus = 'active' | 'inactive';
export interface Organization { id: string; name: string; locale: string }
export interface ClassRecord { id: string; orgId: string; title: string; code: string; status: AccountStatus }
export interface StudentRecord { id: string; orgId: string; displayName: string; status: AccountStatus }
export interface TeacherRecord { id: string; orgId: string; displayName: string; status: AccountStatus }
export interface Enrollment { id: string; orgId: string; studentId: string; classId: string; startedAt: string; endedAt?: string }
export interface LessonTrack { id: string; orgId: string; unitId: string; slug: string; order: number; publishedVersionId?: string }
export interface LessonRevision {
  id: string;
  lessonId: string;
  version: number;
  status: ReleaseStatus;
  updatedAt: string;
  content: Omit<Lesson, 'id' | 'slug' | 'order' | 'status' | 'version'>;
  questionVersionIds: readonly string[];
}
export type LessonDraft = Pick<LessonTrack, 'unitId' | 'slug' | 'order'> & Pick<LessonRevision['content'], 'title' | 'summary'>;
export interface QuestionRevision {
  id: string; questionId: string; lessonId: string; version: number; status: ReleaseStatus;
  exercise: 'choice' | 'match' | 'listen'; skill: string; difficulty: 'starter' | 'practice' | 'challenge';
  prompt: string; options: readonly string[]; answer: string;
}
export interface QuestionImport {
  schemaVersion: 1;
  items: readonly (Pick<QuestionRevision, 'lessonId' | 'exercise' | 'skill' | 'difficulty' | 'prompt' | 'options' | 'answer'> &
    { externalKey: string; expectedVersion?: number })[];
}
export interface QuestionImportReview {
  accepted: number;
  issues: readonly { row: number; field: string; message: string }[];
}
export interface MediaRecord {
  id: string; kind: 'image' | 'audio'; title: string; source: string; license: string;
  status: 'draft' | 'in-review' | 'approved' | 'rejected'; audioId?: string;
}
export interface AssignmentRecord {
  id: string; classId: string; lessonId: string; lessonVersionId: string; activityIds: readonly string[];
  title: string; createdAt: string; dueDate?: string;
}
export interface TeacherComment { id: string; classId: string; studentId: string; teacherId: string; body: string; createdAt: string }
export interface AuditEvent { id: string; actorId: string; action: string; resourceId: string; happenedAt: string }
export interface ReportFilters { classId: string; studentId?: string; lessonId?: string; sessionId?: string; from?: string; to?: string }
export interface Ratio { numerator: number; denominator: number }
export interface ReportMetrics {
  sessions: number;
  firstAttemptAccuracy: Ratio | null;
  completionRate: Ratio | null;
  practiceDays: number;
  correctAttempts: number;
  incorrectAttempts: number;
  vocabulary: Readonly<Record<string, Ratio>>;
  grammar: Readonly<Record<string, Ratio>>;
  skills: Readonly<Partial<Record<'listening' | 'reading' | 'spelling', Ratio>>>;
  trend: readonly { date: string; firstAttemptAccuracy: Ratio | null }[];
}
export interface StudentReport {
  student: StudentRecord; enrollmentHistory: readonly Enrollment[]; filters: ReportFilters;
  metrics: ReportMetrics | null;
  lessonProgress: readonly { lessonId: string; lessonVersionId: string; completed: number; assigned: number }[];
  comments: readonly TeacherComment[];
}
export interface ManagementSnapshot {
  organization: Organization; classes: ClassRecord[]; students: StudentRecord[]; teachers: TeacherRecord[];
  enrollments: Enrollment[]; teacherAssignments: TeacherClassAssignment[]; curriculum: Curriculum[];
  lessons: LessonTrack[]; lessonVersions: LessonRevision[]; questions: QuestionRevision[]; assets: MediaRecord[];
  assignments: AssignmentRecord[]; audit: AuditEvent[];
}

export function csvCell(value: string | number): string {
  let text = String(value);
  if (typeof value === 'string' && /^(?:\s*[=+\-@＝＋－＠]|[\t\r\n])/.test(text)) text = "'" + text;
  return '"' + text.replaceAll('"', '""') + '"';
}

export function csv(rows: readonly (readonly (string | number)[])[]): string {
  return rows.map(row => row.map(csvCell).join(',')).join('\r\n') + '\r\n';
}
