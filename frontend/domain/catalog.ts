export type ReleaseStatus = 'draft' | 'in-review' | 'published' | 'archived';
export type AssetKind = 'branding' | 'mascot' | 'world' | 'vocabulary' | 'audio' | 'game' | 'reward';
export interface AssetRef {
  id: string;
  kind: AssetKind;
  alt: string;
}
export interface Theme {
  world?: AssetRef;
  scene?: AssetRef;
  mascot?: Partial<Record<'welcome' | 'success' | 'guide', AssetRef>>;
  layout: 'trail' | 'studio' | 'workbench';
  skin: 'forest' | 'clay' | 'blueprint';
  reward?: AssetRef;
  motion: 'gentle' | 'static';
}
export interface Letter { glyph: string; word: string }
export interface Question { id: string; prompt: string; options: readonly string[]; answer: string }
export type Activity =
  | { id: string; title: string; kind: 'explore'; letters: readonly Letter[] }
  | { id: string; title: string; kind: 'mixed'; questions: readonly Question[] };
export interface Lesson {
  id: string;
  slug: string;
  order: number;
  version: number;
  contentVersionId?: string;
  status: ReleaseStatus;
  title: string;
  summary: string;
  objectives: readonly string[];
  vocabulary: readonly string[];
  grammar: readonly string[];
  exercise: { kinds: readonly Activity['kind'][]; skillIds: readonly string[] };
  theme: Theme;
  assets: readonly AssetRef[];
  activities: readonly Activity[];
  practice?: { documentId: string; slides: readonly number[]; collectionId: string };
  explore?: readonly ExploreGroup[];
}

export interface ExploreItem {
  id: string; title: string; text?: string; lower?: string; visual?: AssetRef;
  audio?: { id: string; text: string; kind: 'letter-name' | 'phoneme' | 'word' | 'sentence' };
  wordAudio?: ExploreItem['audio'];
  answerAudio?: ExploreItem['audio'];
  note?: string;
}
export interface ExploreGroup { id: string; title: string; items: readonly ExploreItem[] }

export function exploreGroups(lesson: Lesson): readonly ExploreGroup[] {
  if (lesson.explore) return lesson.explore;
  return lesson.activities.flatMap(activity => activity.kind !== 'explore' ? [] : [{
    id: activity.id, title: activity.title,
    items: activity.letters.map(letter => ({ id: activity.id + '-' + letter.glyph.toLowerCase(),
      title: letter.glyph + ' is for ' + letter.word, text: letter.glyph, lower: letter.glyph.toLowerCase(),
      audio: { id: activity.id + '-' + letter.glyph.toLowerCase() + '-name', text: 'The letter ' + letter.glyph + '.', kind: 'letter-name' as const } })),
  }]);
}
export interface Unit { id: string; slug: string; title: string; order: number; theme: Theme; lessons: readonly Lesson[] }
export interface Course { id: string; slug: string; title: string; order: number; showOnHome?: boolean; units: readonly Unit[] }
export interface Curriculum { id: string; title: string; courses: readonly Course[] }

function ordered<T extends { order: number }>(items: readonly T[]): T[] {
  return [...items].sort((a, b) => a.order - b.order);
}

export function studentCatalog(catalog: readonly Curriculum[]): Curriculum[] {
  return catalog.flatMap(curriculum => {
    const courses = ordered(curriculum.courses).flatMap(course => {
      const units = ordered(course.units).flatMap(unit => {
        const lessons = ordered(unit.lessons.filter(lesson => lesson.status === 'published'));
        return lessons.length ? [{ ...unit, lessons }] : [];
      });
      return units.length ? [{ ...course, units }] : [];
    });
    return courses.length ? [{ ...curriculum, courses }] : [];
  });
}

export function lessonEntries(catalog: readonly Curriculum[]) {
  return catalog.flatMap(curriculum => curriculum.courses.flatMap(course =>
    course.units.flatMap(unit => unit.lessons.map(lesson => ({ curriculum, course, unit, lesson })))));
}

export function lessonPath(course: Course, unit: Unit, lesson: Lesson) {
  return '/courses/' + course.slug + '/units/' + unit.slug + '/lessons/' + lesson.slug;
}
