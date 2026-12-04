import { contentKey } from '../../domain/questions/keys';
import { exerciseTypes } from '../../domain/questions/schema';
import type { ExerciseType, LessonScope, Question, ValidationContext } from '../../domain/questions/schema';
import type { GenerationInput, GeneratorId, VerifiedPools } from '../../domain/questions/generation';

const letters = [...'ABCDEFGHIJKLMNOPQRSTUVWXYZ'];
const numbers = Array.from({ length: 20 }, (_, index) => index + 1);
const numberAudio = { 11: { id: 'qa-number-eleven', clipId: 'qa-number-eleven-clip' } };
const colorsI = ['red', 'green', 'blue', 'yellow', 'purple'];
const colorsII = ['pink', 'black', 'white', 'brown', 'gray', 'orange'];
const shapesI = ['circle', 'square', 'rectangle', 'triangle'];
const shapesII = ['oval', 'star', 'diamond', 'heart'];
const nouns = (terms: string[]) => terms.map(singular => ({
  singular, plural: singular + 's', article: singular === 'oval' ? 'an' as const : 'a' as const,
}));
type GeneratorPlan = { generator: GeneratorId; exercise: ExerciseType; slides: number[]; skill: string;
  classification?: GenerationInput['classification']; grammarTags?: string[] };
const plans = (entries: GeneratorPlan[]) => entries;

const lessonPlans = [
  { number: '01', title: 'Alphabet Island', pools: { letters }, plans: plans([
    { generator: 'alphabet-recognition', exercise: 'look-and-choose', slides: [3, 4, 5, 20], skill: 'letter-recognition' },
    { generator: 'uppercase-lowercase', exercise: 'matching-pairs', slides: [20, 23], skill: 'letter-case' },
    { generator: 'alphabet-ordering', exercise: 'alphabet-ordering', slides: [8, 13], skill: 'ordering', classification: 'extension' },
    { generator: 'missing-letters', exercise: 'missing-letters', slides: [8, 13], skill: 'spelling' },
  ]) },
  { number: '02', title: 'Number Express', pools: { numbers, numberAudio, additions: [[7, 7], [9, 6], [6, 6], [5, 9], [6, 5], [6, 4]] } satisfies VerifiedPools,
    plans: plans([
      { generator: 'number-recognition', exercise: 'read-and-find', slides: [3, 7, 9, 11, 15, 17], skill: 'number-recognition' },
      { generator: 'number-word-recognition', exercise: 'read-and-find', slides: [3, 15], skill: 'number-reading' },
      { generator: 'number-word-matching', exercise: 'matching-pairs', slides: [3, 15], skill: 'number-reading' },
      { generator: 'number-name-listening', exercise: 'listen-and-choose', slides: [3], skill: 'number-listening' },
      { generator: 'missing-numbers', exercise: 'fill-in-the-blank', slides: [3], skill: 'ordering' },
      { generator: 'fictional-age', exercise: 'read-and-find', slides: [5, 11], skill: 'age', grammarTags: ['age'] },
      { generator: 'counting', exercise: 'count-and-match', slides: [12, 17], skill: 'counting' },
      { generator: 'number-ordering', exercise: 'number-ordering', slides: [3, 17], skill: 'ordering', classification: 'extension' },
      { generator: 'basic-addition', exercise: 'count-and-match', slides: [7, 9], skill: 'addition' },
    ]) },
  { number: '03', title: 'Little Artist Studio', pools: { colors: colorsI, colorExercises: ['look-and-choose'] } satisfies VerifiedPools, plans: plans([
    { generator: 'color-recognition', exercise: 'look-and-choose', slides: [1, 3, 19], skill: 'color-recognition' },
    { generator: 'color-activities', exercise: 'look-and-choose', slides: [3, 17], skill: 'color-recognition' },
  ]) },
  { number: '04', title: 'Butterfly Garden', pools: { colors: colorsII }, plans: plans([
    { generator: 'color-recognition', exercise: 'look-and-choose', slides: [1, 3, 19], skill: 'color-recognition' },
  ]) },
  { number: '05', title: 'Rainbow Safari', pools: { colors: [...colorsI, ...colorsII] }, plans: plans([
    { generator: 'color-recognition', exercise: 'look-and-choose', slides: [1, 3, 4], skill: 'color-recognition', classification: 'review' },
  ]) },
  { number: '06', title: 'Shape Factory', pools: { shapes: shapesI, numbers }, plans: plans([
    { generator: 'shape-recognition', exercise: 'look-and-choose', slides: [1, 3, 7], skill: 'shape-recognition' },
    { generator: 'shape-counting', exercise: 'count-and-match', slides: [13], skill: 'counting' },
  ]) },
  { number: '07', title: 'Shape Galaxy', pools: { shapes: [...shapesI, ...shapesII], colors: colorsI, nouns: nouns(shapesII),
    coloring: [{ object: 'square', color: 'green' }, { object: 'heart', color: 'red' },
      { object: 'rectangle', color: 'blue' }, { object: 'circle', color: 'yellow' }] },
    plans: plans([
      { generator: 'coloring-instructions', exercise: 'coloring-game', slides: [11, 13], skill: 'reading' },
      { generator: 'a-an', exercise: 'fill-in-the-blank', slides: [5, 15], skill: 'article', grammarTags: ['article.a-an'] },
    ]) },
  { number: '08', title: 'Shape Kingdom', pools: { shapes: [...shapesI, ...shapesII], numbers }, plans: plans([
    { generator: 'shape-counting', exercise: 'count-and-match', slides: [18], skill: 'counting' },
  ]) },
  { number: '09', title: 'School Supply Shop', pools: { nouns: nouns(['book', 'bag', 'pen', 'pencil', 'ruler']) }, plans: plans([
    { generator: 'singular-plural', exercise: 'fill-in-the-blank', slides: [5, 17, 19], skill: 'grammar', grammarTags: ['noun.number'] },
    { generator: 'there-is-there-are', exercise: 'fill-in-the-blank', slides: [5, 17, 19], skill: 'grammar', grammarTags: ['existential.singular-plural'] },
  ]) },
  { number: '10', title: 'Classroom Adventure', pools: { nouns: [
    { singular: 'apple', plural: 'apples', article: 'an' as const }, { singular: 'ant', plural: 'ants', article: 'an' as const },
    { singular: 'bird', plural: 'birds', article: 'a' as const }, { singular: 'panda', plural: 'pandas', article: 'a' as const },
  ] }, plans: plans([
    { generator: 'a-an', exercise: 'fill-in-the-blank', slides: [17], skill: 'article', classification: 'review', grammarTags: ['article.a-an'] },
  ]) },
];

export const lessonFixtures = lessonPlans.map(plan => {
  const pools: VerifiedPools = plan.pools;
  const scope: LessonScope = {
    curriculumId: 'curriculum-fixture', lessonId: 'fixture-lesson-' + plan.number, lessonVersionId: 'qa-' + plan.number + '-v1',
    activityIds: [], exercises: plan.plans.map(item => item.exercise), skills: plan.plans.map(item => item.skill),
    vocabulary: [
      ...(pools.letters ?? []).map(item => 'letter.' + item.toLowerCase()),
      ...(pools.numbers ?? []).map(item => 'number.' + item),
      ...(pools.colors ?? []).map(item => 'color.' + item),
      ...(pools.shapes ?? []).map(item => 'shape.' + item),
      ...(pools.nouns ?? []).map(item => 'noun.' + item.singular),
    ],
    grammar: plan.plans.flatMap(item => item.grammarTags ?? []),
    verifiedSources: [{ documentId: 'lesson-' + plan.number, slides: [...new Set(plan.plans.flatMap(item => item.slides))] }],
  };
  const inputs: GenerationInput[] = plan.plans.map(item => ({
    ...item, scope, pools, source: { documentId: 'lesson-' + plan.number, slides: item.slides },
    primarySkill: item.skill, classification: item.classification ?? 'core',
  }));
  return { title: plan.title, scope, inputs };
});

const qa: LessonScope = {
  curriculumId: 'qa-contracts', lessonId: 'qa-contracts', lessonVersionId: 'qa-contracts-v1', activityIds: [],
  exercises: exerciseTypes, skills: ['qa-contract'], grammar: [], vocabulary: [],
  verifiedSources: [{ documentId: 'synthetic-contract-fixtures', slides: [1] }],
};
export const contractScope = qa;

const options = [{ id: 'opt-b', label: 'B' }, { id: 'opt-a', label: 'A' }, { id: 'opt-c', label: 'C' }];
const single = { kind: 'choice', options, selection: 'single', correctIds: ['opt-a'] } as const;
const pairs = { kind: 'pairing', left: [{ id: 'first', label: 'A' }, { id: 'second', label: 'B' }],
  right: [{ id: 'one', label: 'a' }, { id: 'two', label: 'b' }], pairs: { first: 'one', second: 'two' } } as const;
const scene = { kind: 'scene', items: [{ id: 'a', label: 'star' }, { id: 'b', label: 'star' }, { id: 'c', label: 'circle' }] } as const;
const audio = { id: 'qa-listening-instruction', approvedAssetId: 'qa-audio-reference', locale: 'en-US',
  required: true, modes: ['normal', 'slow'], replay: true, failure: 'skip' } as const;
function ordering(values: readonly string[]) {
  const tokens = values.map((label, index) => ({ id: 'token-' + index, label }));
  return { kind: 'ordering' as const, tokens: [...tokens].reverse(), orders: [tokens.map(item => item.id)] };
}
function fixture<E extends ExerciseType>(exerciseType: E, task: NoInfer<Question<E>['task']>, instruction: string,
  visual: Question['visual'] = { kind: 'none' }, sound?: Question['audio']): Question<E> {
  const q = { exerciseType, task, schemaVersion: 1, questionId: 'qa.' + exerciseType, questionVersion: 1,
    lessonId: qa.lessonId, lessonVersionId: qa.lessonVersionId, primarySkill: 'qa-contract',
    skillTags: [], vocabularyTags: [], grammarTags: [], difficulty: 'easy', source: qa.verifiedSources[0]!,
    prompt: { instruction }, visual, audio: sound, classification: 'review', status: 'draft', origin: 'fixture',
    variantKey: 'contract.' + exerciseType, contentKey: '', feedback: { correct: 'Well done.', retry: 'Try again.' },
  } as unknown as Question<E>;
  return { ...q, contentKey: contentKey(q) };
}

export const curatedFixtures: readonly Question[] = [
  fixture('look-and-choose', single, 'Choose the letter A.'),
  fixture('read-and-find', { kind: 'choice', selection: 'multiple',
    options: [{ id: 'a', label: 'A' }, { id: 'e', label: 'E' }, { id: 'b', label: 'B' }],
    correctIds: ['a', 'e'] }, 'Find both vowels.'),
  fixture('matching-pairs', pairs, 'Match uppercase and lowercase.'),
  fixture('memory-cards', pairs, 'Find each pair after turning the cards.'),
  fixture('listen-and-choose', single, 'Listen and choose.', { kind: 'none' }, audio),
  fixture('balloon-pop', single, 'Pop the balloon with A.'),
  fixture('listen-and-count', { kind: 'counting', target: 'star', total: 2 }, 'Listen and count.', scene, audio),
  fixture('listen-and-do', { kind: 'objects', count: 1, correctIds: ['c'] }, 'Listen and act.', scene, audio),
  fixture('missing-letters', { kind: 'text', rule: 'exact', accepted: ['B'] }, 'Complete A, ___, C.'),
  fixture('unscramble-words', ordering(['B', 'O', 'O', 'K']), 'Spell book.'),
  fixture('fill-in-the-blank', { kind: 'text', rule: 'sentence', accepted: ['It is an oval', "It's an oval"] }, 'Describe the oval using a complete sentence.'),
  fixture('sentence-builder', ordering(['There', 'are', 'two', 'books']), 'Build a sentence about two books.'),
  fixture('yes-or-no', { kind: 'choice', selection: 'single', options: [{ id: 'yes', label: 'Yes' }, { id: 'no', label: 'No' }],
    correctIds: ['yes'] }, 'Is A a letter?'),
  fixture('find-the-mistake', single, 'Choose the letter missing from B, C.'),
  fixture('coloring-game', { kind: 'coloring', palette: [{ id: 'red', label: 'red' }, { id: 'blue', label: 'blue' }],
    targetIds: ['c'], colors: { c: 'blue' } }, 'Color the circle blue.', scene),
  fixture('sorting-game', { kind: 'sorting', items: [{ id: 'pencil', label: 'pencil' }, { id: 'circle', label: 'circle' }],
    bins: [{ id: 'school', label: 'School supplies' }, { id: 'shape', label: 'Shapes' }],
    destinations: { pencil: 'school', circle: 'shape' } }, 'Sort the items.'),
  fixture('hidden-objects', { kind: 'objects', count: 2, correctIds: ['a', 'b'] }, 'Find both stars.', scene),
  fixture('odd-one-out', { ...single, options: [{ id: 'opt-a', label: '2' }, { id: 'opt-b', label: 'B' }, { id: 'opt-c', label: 'C' }] }, 'Which card is a number?'),
  fixture('build-something', { kind: 'placement', slots: [{ id: 'left', label: 'Left opening', shape: 'circle' },
    { id: 'right', label: 'Right opening', shape: 'circle' }], pieces: [{ id: 'x', label: 'First piece', shape: 'circle' },
    { id: 'y', label: 'Second piece', shape: 'circle' }] }, 'Fit two circles to build a window.'),
  fixture('treasure-hunt', { kind: 'sequence', steps: [
    { id: 'start', instruction: 'Choose A.', options, correctIds: ['opt-a'] },
    { id: 'finish', instruction: 'Choose C.', options, correctIds: ['opt-c'] },
  ] }, 'Follow both clues.'),
  fixture('alphabet-ordering', ordering(['A', 'B', 'C']), 'Sort these letters in alphabet order.'),
  fixture('number-ordering', ordering(['8', '9', '10']), 'Sort the numbers from smallest to largest.'),
  fixture('count-and-match', { kind: 'counting', target: 'star', total: 2 }, 'How many stars are shown?', scene),
];

export const fixtureContext: ValidationContext = {
  lessons: [...lessonFixtures.map(item => item.scope), qa],
  assets: [...colorsI, ...colorsII].map(term => ({ id: 'swatch-' + term, approved: true }))
    .concat([...shapesI, ...shapesII].map(term => ({ id: 'shape-' + term, approved: true }))),
  audioAssets: [{ id: 'qa-audio-reference', audioId: audio.id, locale: audio.locale, modes: audio.modes, approved: true },
    { id: numberAudio[11].clipId, audioId: numberAudio[11].id, locale: audio.locale, modes: audio.modes, approved: true }],
};
