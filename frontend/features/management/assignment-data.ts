import { useSyncExternalStore } from 'react';
import type { AssignmentEnvironment, Template } from '../../domain/assignments';
import type { Curriculum, ExploreItem, Lesson, Theme } from '../../domain/catalog';
import { generateQuestions } from '../../domain/questions/generation';
import { contractScope, lessonFixtures } from '../question-lab/fixtures';
import { cueTexts, exerciseFixtureContext, exerciseFixtures } from '../exercise-playground/fixtures';
import { publishedBank } from '../../services/assignment-workspace';
import type { Workspace } from '../../services/assignment-workspace';
import { islandLesson, islandSandboxBank, islandSandboxContext, islandSandboxScope, islandTemplate } from '../../content/alphabet-island';
import { numberLesson, numberSandboxBank, numberSandboxScope, numberTemplate } from '../../content/number-express';
import { studioLesson, studioSandboxBank, studioSandboxContext, studioSandboxScope, studioTemplate } from '../../content/little-artist-studio';
import { colorWorlds } from '../../content/color-worlds';
import { resolveTutorial, validateTutorial } from '../../domain/tutorials';

const theme: Theme = { layout: 'trail', skin: 'forest', motion: 'gentle' };
const lessonScopes = lessonFixtures.map(item => ({ ...item.scope, status: 'published' as const }));
const sandboxScope = { ...contractScope, curriculumId: lessonScopes[0]!.curriculumId, status: 'published' as const };
const lessons: Lesson[] = lessonFixtures.map(({ scope, title, inputs }, index) => {
  const first = inputs[0]?.pools;
  const item = (type: string, content: string, text?: string): ExploreItem => ({
    id: type + '-' + content.toLowerCase().replaceAll(' ', '-'), title: content, text, lower: type === 'letter' ? content.toLowerCase() : undefined,
    audio: { id: 'assignment-lab-' + type + '-' + content.toLowerCase().replaceAll(' ', '-'),
      text: type === 'letter' ? 'The letter ' + content + '.' : content, kind: type === 'letter' ? 'letter-name' : 'word' },
  });
  const groups = [
    { id: 'letters', title: 'Letters', items: (first?.letters ?? []).map(letter => item('letter', letter, letter)) },
    { id: 'numbers', title: 'Numbers', items: (first?.numbers ?? []).map(number => item('number', String(number))) },
    { id: 'words', title: 'Vocabulary', items: [...(first?.colors ?? []), ...(first?.shapes ?? []),
      ...(first?.nouns ?? []).map(noun => noun.singular)].map(word => item('word', word)) },
  ].filter(group => group.items.length);
  return { id: scope.lessonId, version: 1, contentVersionId: scope.lessonVersionId, slug: scope.lessonId, order: index + 1, status: 'published',
    title, summary: 'Explore all of the sample learning items, then start a challenge.', objectives: scope.skills,
    vocabulary: scope.vocabulary, grammar: scope.grammar, theme, assets: [], activities: [],
    exercise: { kinds: [], skillIds: scope.skills }, explore: groups };
});
lessons.push({ id: sandboxScope.lessonId, slug: sandboxScope.lessonId, contentVersionId: sandboxScope.lessonVersionId,
  version: 1, order: lessons.length + 1, status: 'published', title: 'Exercise contracts',
  summary: 'Synthetic input for testing the exercise registry and media fallbacks.', objectives: [], vocabulary: [], grammar: [],
  theme, assets: [], activities: [], exercise: { kinds: [], skillIds: sandboxScope.skills } });
const reviews = [
  { lesson: { ...islandLesson, title: 'Alphabet Island · Phase 4 review' }, scope: islandSandboxScope, bank: islandSandboxBank,
    template: { ...islandTemplate, title: 'Alphabet Island A–Z review' } },
  { lesson: { ...numberLesson, title: 'Number Express · Phase 5 review' }, scope: numberSandboxScope, bank: numberSandboxBank, template: numberTemplate },
  { lesson: { ...studioLesson, title: 'Little Artist Studio · Phase 6A review' }, scope: studioSandboxScope, bank: studioSandboxBank, template: studioTemplate },
  ...colorWorlds.map(({ lesson, labScope, labBank, template }) => ({ lesson, scope: labScope, bank: labBank, template })),
];
const reviewTemplates = new Map(reviews.map(row => [row.lesson.id, row.template]));
lessons.push(...reviews.map(({ lesson }) => ({ ...lesson, status: 'published' as const })));
export const reviewLessonIds = new Set(reviewTemplates.keys());
const catalog: Curriculum[] = [{ id: lessonScopes[0]!.curriculumId, title: 'Assignment Lab curriculum',
  courses: [{ id: 'assignment-lab-course', title: 'English Adventures', slug: 'assignment-lab-course', order: 1, units: [
    { id: 'assignment-lab-unit', title: 'Learning Worlds', slug: 'assignment-lab-unit', order: 1, theme, lessons },
  ] }] }];
const context = { ...exerciseFixtureContext,
  lessons: [...lessonScopes, sandboxScope, ...reviews.map(({ scope }) => scope)],
  assets: [...exerciseFixtureContext.assets, ...islandSandboxContext.assets, ...studioSandboxContext.assets, ...colorWorlds[0].labContext.assets] };
const bank = [
  ...lessonFixtures.flatMap(({ inputs }) => inputs.flatMap(input =>
    generateQuestions({ ...input, origin: 'generated' }, context, 'assignment-lab-bank').questions
      .filter(q => !q.audio?.required || cueTexts[q.audio.id]).map(q => ({ ...q, status: 'published' as const })))),
  ...exerciseFixtures.map(q => ({ ...q, origin: 'curated' as const, status: 'published' as const })),
  ...reviews.flatMap(({ bank }) => bank).filter(q =>
    !validateTutorial(resolveTutorial(q.exerciseType, q.lessonId, q), q.exerciseType).errors.length),
];
const shipped: Template[] = lessons.flatMap(lesson => {
  const reviewed = reviewTemplates.get(lesson.id);
  if (reviewed) return [{ ...reviewed, status: 'published' }];
  const rows = bank.filter(q => q.lessonId === lesson.id);
  if (!rows.length) return [];
  return [{ id: 'default.' + lesson.id, version: 1, scope: { kind: 'lesson', id: lesson.id }, title: lesson.title + ' starter',
    status: 'published', completion: 'flexible', allowRetakes: true, challenges: [...new Set(rows.map(q => q.exerciseType))].map(exercise => ({
      id: exercise, exercise, count: Math.min(3, rows.filter(q => q.exerciseType === exercise).length),
    })) }];
});

const key = 'mirona:assignment-lab-v1';
const blank: Workspace = { assignments: [], templates: shipped, questions: [], audit: [] };
function read(): Workspace {
  try {
    const stored = JSON.parse(sessionStorage.getItem(key) ?? 'null');
    if (stored && Array.isArray(stored.assignments) && Array.isArray(stored.questions) && Array.isArray(stored.templates) && Array.isArray(stored.audit)) {
      const ids = new Set(stored.templates.map((row: Template) => row.id));
      return { ...stored, templates: [...stored.templates, ...shipped.filter(row => !ids.has(row.id))] };
    }
  } catch { /* A damaged demo cache can start with the synthetic baseline. */ }
  return blank;
}
let state = read();
const listeners = new Set<() => void>();
const subscribe = (listener: () => void) => { listeners.add(listener); return () => { listeners.delete(listener); }; };
export function useWorkspace() {
  return useSyncExternalStore(subscribe, () => state);
}
export function updateWorkspace(next: Workspace) {
  sessionStorage.setItem(key, JSON.stringify(next));
  state = next;
  listeners.forEach(listener => listener());
}
export function assignmentEnvironment(workspace: Workspace): AssignmentEnvironment {
  return { bank: publishedBank(bank, workspace.questions), context, catalog };
}
export const originalAssignmentBank = () => ({ bank, context, catalog });
export const assignmentProfile = (studentId: string) => 'assignment-lab.' + studentId;
