import { contentKey } from '../../domain/questions/keys';
import type { ExerciseType, Question, Visual } from '../../domain/questions/schema';
import { curatedFixtures, fixtureContext } from '../question-lab/fixtures';

type Details = { [K in ExerciseType]: Pick<Question<K>, 'exerciseType' | 'task' | 'prompt'> & { visual?: Visual } }[ExerciseType];
const options = (...labels: string[]) => labels.map((label, index) => ({ id: 'opt-' + index, label }));
const single = (labels: string[], answer: number) => ({
  kind: 'choice' as const, options: options(...labels), selection: 'single' as const, correctIds: ['opt-' + answer],
});
const text = (accepted: string[], slots?: number, letters?: string[]) => ({
  kind: 'text' as const, accepted, rule: 'exact' as const, slots, letters: letters && options(...letters),
});
const order = (...values: string[]) => {
  const tokens = options(...values);
  return { kind: 'ordering' as const, tokens, orders: [tokens.map(token => token.id)] };
};
const scene = (...values: string[]) => ({ kind: 'scene' as const, items: options(...values) });
const pairs = (leftLabels: string[], rightLabels: string[]) => ({
  kind: 'pairing' as const,
  left: leftLabels.map((label, i) => ({ id: 'l' + i, label })),
  right: rightLabels.map((label, i) => ({ id: 'r' + i, label })),
  pairs: Object.fromEntries(leftLabels.map((_, i) => ['l' + i, 'r' + i])),
});
const palette = ['red', 'blue', 'green'].map(label => ({ id: label, label }));
const regions1 = scene('triangle', 'circle');
const regions2 = scene('square', 'star');
const placement = (...values: string[]) => ({
  kind: 'placement' as const,
  slots: values.map((shape, i) => ({ id: 'slot-' + i, label: 'Opening ' + (i + 1), shape })),
  pieces: values.map((shape, i) => ({ id: 'piece-' + i, label: shape + ' piece', shape })),
});

const primary: Details[] = [
  { exerciseType: 'look-and-choose', prompt: { instruction: 'Which shape is shown?' },
    task: single(['circle', 'square', 'triangle'], 2), visual: { kind: 'asset', assetId: 'shape-triangle', alt: 'A polygon with three sides' } },
  { exerciseType: 'missing-letters', prompt: { instruction: 'Fill both gaps with uppercase letters.', text: 'B _ _ K' }, task: text(['OO'], 2, ['O', 'O', 'A', 'B']) },
  { exerciseType: 'find-the-mistake', prompt: { instruction: 'Select the word that must change.', text: 'There is two books.' },
    task: single(['There', 'is', 'two', 'books'], 1) },
  { exerciseType: 'coloring-game', prompt: { instruction: 'Color the triangle red and the circle blue.' }, visual: regions1,
    task: { kind: 'coloring', palette, targetIds: ['opt-0', 'opt-1'], colors: { 'opt-0': 'red', 'opt-1': 'blue' } } },
  { exerciseType: 'build-something', prompt: { instruction: 'Fit the roof, cabin and wheel into the openings.' }, task: placement('triangle', 'square', 'circle') },
  { exerciseType: 'treasure-hunt', prompt: { instruction: 'Find the treasure.' }, task: { kind: 'sequence', steps: [
    { id: 'count', instruction: 'Count the stars.', challenge: { kind: 'counting', target: 'star', total: 2, visual: scene('star', 'star', 'circle') } },
    { id: 'spell', instruction: 'Fill the missing letters in B _ _ K.', challenge: text(['OO'], 2, ['O', 'O', 'C']) },
  ] } },
];

const alternate = {
  'look-and-choose': { exerciseType: 'look-and-choose', prompt: { instruction: 'Choose the name of this shape.' }, task: single(['star', 'oval', 'square'], 0),
    visual: { kind: 'asset', assetId: 'shape-star', alt: 'A shape with five points' } },
  'read-and-find': { exerciseType: 'read-and-find', prompt: { instruction: 'Find both words that name shapes.' },
    task: { kind: 'choice', selection: 'multiple', options: options('pen', 'circle', 'star', 'book'), correctIds: ['opt-1', 'opt-2'] } },
  'matching-pairs': { exerciseType: 'matching-pairs', prompt: { instruction: 'Match the number to its word.' }, task: pairs(['1', '2', '3'], ['one', 'two', 'three']) },
  'memory-cards': { exerciseType: 'memory-cards', prompt: { instruction: 'Remember where the number pairs are.' }, task: pairs(['1', '2', '3'], ['one', 'two', 'three']) },
  'listen-and-choose': { exerciseType: 'listen-and-choose', prompt: { instruction: 'Listen and choose.' }, task: single(['Book', 'Bag', 'Pen'], 2) },
  'balloon-pop': { exerciseType: 'balloon-pop', prompt: { instruction: 'Pop the balloon with the number nine.' }, task: single(['6', '8', '9'], 2) },
  'listen-and-count': { exerciseType: 'listen-and-count', prompt: { instruction: 'Listen and count.' }, visual: scene('triangle', 'star', 'triangle', 'triangle'),
    task: { kind: 'counting', target: 'triangle', total: 3 } },
  'listen-and-do': { exerciseType: 'listen-and-do', prompt: { instruction: 'Listen and act.' }, visual: scene('star', 'star', 'square'),
    task: { kind: 'objects', count: 2, correctIds: ['opt-0', 'opt-1'] } },
  'missing-letters': { exerciseType: 'missing-letters', prompt: { instruction: 'Fill both gaps with lowercase letters.', text: 's _ v _ n t e e n' },
    task: text(['ee'], 2, ['a', 'e', 'e', 'v']) },
  'unscramble-words': { exerciseType: 'unscramble-words', prompt: { instruction: 'Spell eleven.' }, task: order(...'ELEVEN') },
  'fill-in-the-blank': { exerciseType: 'fill-in-the-blank', prompt: { instruction: 'Write a complete sentence about two pens.' },
    task: { kind: 'text', rule: 'sentence', accepted: ['There are two pens'] } },
  'sentence-builder': { exerciseType: 'sentence-builder', prompt: { instruction: 'Build a sentence about your pencil case.' },
    task: order('I', 'have', 'a', 'pencil', 'case') },
  'yes-or-no': { exerciseType: 'yes-or-no', prompt: { instruction: 'Does a circle have corners?' }, task: single(['Yes', 'No'], 1) },
  'find-the-mistake': { exerciseType: 'find-the-mistake', prompt: { instruction: 'Select the word that must change.', text: 'It is a oval.' },
    task: single(['It', 'is', 'a', 'oval'], 2) },
  'coloring-game': { exerciseType: 'coloring-game', prompt: { instruction: 'Color the square blue and the star green.' }, visual: regions2,
    task: { kind: 'coloring', palette, targetIds: ['opt-0', 'opt-1'], colors: { 'opt-0': 'blue', 'opt-1': 'green' } } },
  'sorting-game': { exerciseType: 'sorting-game', prompt: { instruction: 'Sort supplies and shapes.' }, task: { kind: 'sorting',
    items: options('book', 'circle', 'pen'), bins: [{ id: 'supplies', label: 'School supplies' }, { id: 'shapes', label: 'Shapes' }],
    destinations: { 'opt-0': 'supplies', 'opt-1': 'shapes', 'opt-2': 'supplies' } } },
  'hidden-objects': { exerciseType: 'hidden-objects', prompt: { instruction: 'Find the two hearts.' }, visual: scene('heart', 'diamond', 'heart', 'star'),
    task: { kind: 'objects', count: 2, correctIds: ['opt-0', 'opt-2'] } },
  'odd-one-out': { exerciseType: 'odd-one-out', prompt: { instruction: 'Which card is a color word?' }, task: single(['book', 'pen', 'red'], 2) },
  'build-something': { exerciseType: 'build-something', prompt: { instruction: 'Build a house with a roof and two windows.' }, task: placement('triangle', 'rectangle', 'circle', 'circle') },
  'treasure-hunt': { exerciseType: 'treasure-hunt', prompt: { instruction: 'Find the second treasure.' }, task: { kind: 'sequence', steps: [
    { id: 'order', instruction: 'Put these numbers in order.', challenge: order('4', '5', '6') },
    { id: 'mark', instruction: 'Choose the letter B.', options: options('A', 'B', 'C'), correctIds: ['opt-1'] },
  ] } },
  'alphabet-ordering': { exerciseType: 'alphabet-ordering', prompt: { instruction: 'Put these letters in order.' }, task: order('D', 'E', 'F', 'G') },
  'number-ordering': { exerciseType: 'number-ordering', prompt: { instruction: 'Start with the smallest number.' }, task: order('11', '12', '13', '14') },
  'count-and-match': { exerciseType: 'count-and-match', prompt: { instruction: 'Count the circles.' }, visual: scene('circle', 'circle', 'circle', 'square'),
    task: { kind: 'counting', target: 'circle', total: 3 } },
} satisfies Record<ExerciseType, Details>;

export const cueTexts: Readonly<Record<string, string>> = {
  'listen-and-choose:0': 'Choose the letter A.', 'listen-and-choose:1': 'Choose the pen.',
  'balloon-pop:0': 'Pop the balloon with the letter A.', 'balloon-pop:1': 'Pop the balloon with the number nine.',
  'listen-and-count:0': 'How many stars are there?', 'listen-and-count:1': 'How many triangles are there?',
  'listen-and-do:0': 'Touch the circle.', 'listen-and-do:1': 'Touch the two stars.',
};

function derived(base: Question, details: Details | undefined, index: number): Question {
  const spec = details ?? base;
  const version = 'playground.' + base.exerciseType + '.' + index;
  const audioId = base.exerciseType + ':' + index;
  const data = {
    ...base, ...spec, questionId: version, variantKey: version, difficulty: index === 0 ? 'easy' : 'medium',
    audio: cueTexts[audioId] && { id: audioId, approvedAssetId: 'fixture-dev-audio', locale: 'en-US',
      required: true, modes: ['normal', 'slow'], replay: true, failure: 'skip' },
    visual: spec.visual ?? { kind: 'none' }, hint: 'Look closely and try one part at a time.',
  } as Question;
  return { ...data, contentKey: contentKey(data) };
}

export const exerciseFixtures = curatedFixtures.flatMap(base => [
  derived(base, primary.find(item => item.exerciseType === base.exerciseType), 0), derived(base, alternate[base.exerciseType], 1),
]);
export const exerciseFixtureContext = { ...fixtureContext, audioAssets: [
  ...fixtureContext.audioAssets,
  ...Object.keys(cueTexts).map(audioId => ({ id: 'fixture-dev-audio', audioId, locale: 'en-US', modes: ['normal', 'slow'] as const, approved: true })),
] };
