import { catalog } from './catalog';
import { lessonEntries } from '../domain/catalog';
import { contentKey } from '../domain/questions/keys';
import type { Question, LessonScope, ValidationContext } from '../domain/questions/schema';
import type { CollectionDefinition } from '../domain/practice-progress';
import { eligible } from '../domain/assignments';
import type { Assignment, Template } from '../domain/assignments';

const collection = (id: string, title: string, items: readonly (readonly [string, string])[]): CollectionDefinition => ({
  id, title, items: items.map(([title, mark]) => ({ id: id + ':' + mark.toLowerCase(), title, mark })),
});
export const collectionCatalog = [
  collection('alphabet-island', 'Alphabet Island', Array.from('ABCDEFGHIJKLMNOPQRSTUVWXYZ', glyph => [glyph + ' letter tile', glyph] as const)),
  collection('number-express', 'Train Collection', [
    ['Engine', '01'], ['Garden carriage', '02'], ['Treasure carriage', '03'],
    ...Array.from({ length: 20 }, (_, index) => [`Carriage ${index + 1}`, `Car ${index + 1}`] as const),
  ]),
  collection('little-artist-studio', 'Little Artist Studio', [['Kite painting', 'Kite'], ['Flower painting', 'Bloom'], ['Night painting', 'Moon']]),
  collection('butterfly-garden', 'Butterfly Garden', [['Blue butterfly', 'Blue'], ['Meadow butterfly', 'Meadow']]),
  collection('rainbow-safari', 'Rainbow Safari', [['Safari patch', 'Trail'], ['Rainbow compass', 'Sky']]),
  collection('shape-factory', 'Shape Factory', [['Toy train', 'Train'], ['Toy robot', 'Robot']]),
  collection('shape-galaxy', 'Shape Galaxy', [['Ring planet', 'Orbit'], ['Moon badge', 'Moon']]),
  collection('shape-kingdom', 'Shape Kingdom', [['Castle key', 'Key'], ['Tower pennant', 'Flag']]),
  collection('school-supply-shop', 'School Supply Shop', [['Sketchbook', 'Book'], ['Pencil case', 'Pens']]),
  collection('classroom-adventure', 'Classroom Adventure', [['Classroom globe', 'World'], ['Discovery notebook', 'Notes']]),
];
const entries = lessonEntries(catalog);
export const publishedCollections = Object.fromEntries(entries.flatMap(({ lesson }) => lesson.practice ?
  [[lesson.id, collectionCatalog.find(item => item.id === lesson.practice?.collectionId)]] : []));

const scopes: LessonScope[] = [];
const bank: Question[] = [];
for (const { curriculum, lesson } of entries) {
  const activity = lesson.activities.find(activity => activity.kind === 'mixed');
  const explore = lesson.activities.find(activity => activity.kind === 'explore');
  const config = lesson.practice;
  const skill = lesson.exercise.skillIds[0];
  if (!config || !activity || !skill) continue;
  const scope: LessonScope = { curriculumId: curriculum.id, lessonId: lesson.id,
    lessonVersionId: lesson.id + '.v' + lesson.version, status: lesson.status, activityIds: [activity.id],
    exercises: explore && explore.letters.length > 1 ? ['look-and-choose', 'matching-pairs'] : ['look-and-choose'],
    skills: lesson.exercise.skillIds, vocabulary: lesson.vocabulary, grammar: lesson.grammar,
    verifiedSources: [{ documentId: config.documentId, slides: config.slides }] };
  scopes.push(scope);
  const common = { schemaVersion: 1, lessonId: lesson.id, lessonVersionId: scope.lessonVersionId,
    activityId: activity.id, questionVersion: lesson.version, primarySkill: skill, skillTags: [skill],
    grammarTags: [], classification: 'core', source: scope.verifiedSources[0]!, visual: { kind: 'none' },
    feedback: { correct: 'Well done!', retry: 'Good try. Take another look.' }, status: 'published', origin: 'curated' } as const;
  for (const row of activity.questions) {
    const options = row.options.map((label, index) => ({ id: 'opt-' + index, label }));
    const word = explore?.letters.find(item => item.glyph === row.answer)?.word;
    const vocabularyTags = lesson.vocabulary.filter(id => word && id.endsWith('.' + word));
    const questionId = lesson.id + '.' + row.id;
    const q = { ...common, questionId, variantKey: questionId, difficulty: 'easy', exerciseType: 'look-and-choose',
      vocabularyTags, prompt: { instruction: row.prompt },
      task: { kind: 'choice', selection: 'single', options, correctIds: options.filter(option => option.label === row.answer).map(option => option.id) } } as const;
    bank.push({ ...q, contentKey: contentKey(q) });
  }
  if (explore && explore.letters.length > 1) {
    const pairs = explore.letters.map((row, index) => ({ row, left: 'letter-' + index, right: 'word-' + index }));
    const questionId = lesson.id + '.match-letter-word';
    const q = { ...common, questionId, variantKey: questionId, difficulty: 'medium', exerciseType: 'matching-pairs',
      vocabularyTags: lesson.vocabulary, prompt: { instruction: 'Match each letter to its word.' },
      hint: 'Start with the letter you know best.', task: { kind: 'pairing',
        left: pairs.map(({ left, row }) => ({ id: left, label: row.glyph })),
        right: pairs.map(({ right, row }) => ({ id: right, label: row.word })),
        pairs: Object.fromEntries(pairs.map(({ left, right }) => [left, right])) } } as const;
    bank.push({ ...q, contentKey: contentKey(q) });
  }
}
export const publishedPractice = { bank: bank as readonly Question[], context: { lessons: scopes, assets: [], audioAssets: [] } satisfies ValidationContext };

export function publicPractice(lessonId: string): Assignment | undefined {
  const scope = { kind: 'lesson', id: lessonId } as const;
  const bank = eligible(scope, { ...publishedPractice, catalog });
  if (!bank.length) return undefined;
  const version = bank[0]!.questionVersion;
  const template: Template = { id: 'public.' + lessonId, version, scope, title: 'Practice challenges', status: 'published',
    challenges: [...new Set(bank.map(q => q.exerciseType))].map(exercise => ({ id: exercise, exercise,
      count: bank.filter(q => q.exerciseType === exercise).length })), completion: 'flexible', allowRetakes: true };
  return { ...template, template: { id: template.id, version }, status: 'published', classId: 'public',
    orgId: 'public', createdBy: 'published-content', createdAt: 0, lessonVersionIds: [...new Set(bank.map(q => q.lessonVersionId))], bank };
}
