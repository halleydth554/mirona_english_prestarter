import { rolePermissions } from '../../domain/administration';
import type { ManagementSnapshot, Principal } from '../../domain/administration';
import type { Theme } from '../../domain/catalog';

const orgId = 'preview-org';
const time = '2026-11-02T08:00:00.000Z';
const theme: Theme = { layout: 'trail', skin: 'forest', motion: 'static' };
const lessonBase = { summary: 'A synthetic activity for reviewing the management workflow.',
  objectives: ['Recognize the letter M.'], vocabulary: ['moon'], grammar: [],
  exercise: { kinds: ['explore'] as const, skillIds: ['letter-recognition'] }, theme, assets: [],
  activities: [{ id: 'activity-letters', title: 'Letter practice', kind: 'explore' as const, letters: [{ glyph: 'M', word: 'moon' }] }],
};

export const admin: Principal = { id: 'staff-admin', orgId, role: 'admin', permissions: rolePermissions.admin };
export const teacher: Principal = { id: 'teacher-01', orgId, role: 'teacher', permissions: rolePermissions.teacher };

export const demoData: ManagementSnapshot = {
  organization: { id: orgId, name: 'Mirona Learning Centre', locale: 'en-US' },
  classes: [
    { id: 'class-01', orgId, title: 'Maple Morning', code: 'MAP-01', status: 'active' },
    { id: 'class-02', orgId, title: 'Cedar Afternoon', code: 'CED-02', status: 'active' },
    { id: 'class-03', orgId, title: 'Willow Workshop', code: 'WIL-03', status: 'active' },
    { id: 'class-04', orgId, title: 'Birch Trial Class', code: 'BIR-04', status: 'inactive' },
  ],
  students: Array.from({ length: 12 }, (_, index) => ({
    id: 'learner-' + String(index + 1).padStart(2, '0'), orgId,
    displayName: 'Demo learner ' + String(index + 1).padStart(2, '0'), status: index === 11 ? 'inactive' : 'active',
  })),
  teachers: [
    { id: teacher.id, orgId, displayName: 'Demo teacher A', status: 'active' },
    { id: 'teacher-02', orgId, displayName: 'Demo teacher B', status: 'active' },
    { id: 'teacher-03', orgId, displayName: 'Demo teacher C', status: 'inactive' },
  ],
  enrollments: Array.from({ length: 10 }, (_, index) => ({
    id: 'enrollment-' + (index + 1), orgId, studentId: 'learner-' + String(index + 1).padStart(2, '0'),
    classId: index < 5 ? 'class-01' : index < 8 ? 'class-02' : 'class-03', startedAt: time,
  })),
  teacherAssignments: [
    { teacherId: teacher.id, classId: 'class-01', startedAt: time },
    { teacherId: teacher.id, classId: 'class-02', startedAt: time },
    { teacherId: 'teacher-02', classId: 'class-03', startedAt: time },
  ],
  curriculum: [{
    id: 'curriculum-01', title: 'Early English',
    courses: [{ id: 'course-01', title: 'First English Adventures', slug: 'first-english-adventures', order: 1, units: [
      { id: 'unit-01', title: 'Letters & Sounds', slug: 'letters-and-sounds', order: 1, theme, lessons: [] },
      { id: 'unit-02', title: 'Everyday English', slug: 'everyday-english', order: 2, theme, lessons: [] },
    ] }],
  }],
  lessons: [
    { id: 'lesson-demo-01', orgId, unitId: 'unit-01', slug: 'moon-and-map', order: 1, publishedVersionId: 'lesson-revision-01' },
    { id: 'lesson-demo-02', orgId, unitId: 'unit-01', slug: 'letters-in-motion', order: 2 },
    { id: 'lesson-demo-03', orgId, unitId: 'unit-02', slug: 'my-classroom', order: 1 },
  ],
  lessonVersions: [
    { id: 'lesson-revision-01', lessonId: 'lesson-demo-01', version: 1, status: 'published', updatedAt: time,
      content: { ...lessonBase, title: 'Moon and Map', assets: [{ id: 'media-03', kind: 'vocabulary', alt: 'Synthetic moon outline' }] }, questionVersionIds: [] },
    { id: 'lesson-revision-02', lessonId: 'lesson-demo-02', version: 1, status: 'in-review', updatedAt: time,
      content: { ...lessonBase, title: 'Letters in Motion' }, questionVersionIds: ['question-rev-01'] },
    { id: 'lesson-revision-03', lessonId: 'lesson-demo-03', version: 1, status: 'draft', updatedAt: time,
      content: { ...lessonBase, title: 'My Classroom' }, questionVersionIds: [] },
  ],
  questions: [
    { id: 'question-rev-01', questionId: 'question-01', lessonId: 'lesson-demo-02', version: 1, status: 'published',
      exercise: 'choice', skill: 'Reading', difficulty: 'starter', prompt: 'Which letter starts “moon”?', options: ['M', 'L', 'P'], answer: 'M' },
    { id: 'question-rev-02', questionId: 'question-02', lessonId: 'lesson-demo-03', version: 1, status: 'in-review',
      exercise: 'choice', skill: 'Vocabulary', difficulty: 'practice', prompt: 'Which object can you write with?',
      options: ['Pencil', 'Chair', 'Table'], answer: 'Pencil' },
    { id: 'question-rev-03', questionId: 'question-03', lessonId: 'lesson-demo-01', version: 1, status: 'draft',
      exercise: 'listen', skill: 'Listening', difficulty: 'starter', prompt: 'Listen and choose the word.',
      options: ['Moon', 'Map'], answer: 'Moon' },
  ],
  assets: [
    { id: 'media-01', kind: 'image', title: 'Moon illustration concept', source: 'Synthetic metadata', license: 'Preview only', status: 'in-review' },
    { id: 'media-02', kind: 'audio', title: 'Letter M reference', source: 'Synthetic metadata', license: 'Pending review', status: 'draft', audioId: 'demo-letter-m' },
    { id: 'media-03', kind: 'image', title: 'Moon outline reference', source: 'Synthetic metadata', license: 'Preview only', status: 'approved' },
  ],
  assignments: [],
  audit: [{ id: 'event-01', actorId: admin.id, action: 'Lesson · publish', resourceId: 'lesson-revision-01', happenedAt: time }],
};
