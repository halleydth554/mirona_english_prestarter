import type { Lesson, Theme } from '../domain/catalog';
import { cue } from '../domain/audio';
import type { AudioManifestEntry } from '../domain/audio';
import type { Assignment, Template } from '../domain/assignments';
import { generateQuestions } from '../domain/questions/generation';
import { contentKey, seeded, shuffle } from '../domain/questions/keys';
import type { ExerciseType, Question, Task, ValidationContext } from '../domain/questions/schema';
import { validateBank, validateQuestion } from '../domain/questions/validation';

export const alphabetVersion = 1;
const unitId = 'alphabet-island';
const source = { documentId: 'lesson-01-alphabet', slides: [3, 4, 5] } as const;
const words = ['apple', 'bear', 'cat', 'doll', 'elephant', 'fish', 'goat', 'hat', 'insect', 'jug', 'key', 'lion', 'monkey',
  'nut', 'octopus', 'panda', 'queen', 'robot', 'sun', 'tiger', 'umbrella', 'van', 'watch', 'fox', 'yogurt', 'zoo'] as const;
const descriptions = ['A red fruit with a stem and leaf', 'A furry brown animal with round ears', 'A whiskered pet with a curled tail',
  'A toy in a spotted dress', 'A large gray animal with a long trunk', 'A striped animal with fins and a tail',
  'An animal with curved horns and a small beard', 'A yellow straw sun shade with a red bow', 'A tiny six-legged animal with a spotted shell',
  'A blue pouring container with one handle', 'A golden metal object that opens a lock', 'A big animal with a golden mane',
  'A brown animal with a long curled tail', 'A small brown seed with a hard shell', 'A purple sea animal with eight arms',
  'A black and white animal with dark patches around its eyes', 'A royal person in a crown and red cloak', 'A blue mechanical toy with an antenna',
  'A bright yellow circle with rays', 'A large orange animal with black stripes', 'A rainbow canopy with a curved handle',
  'A blue vehicle with a boxy body and several windows', 'A small clock with a strap', 'A russet animal with pointy ears and a bushy tail',
  'A cup of a creamy snack with a spoon', 'An entrance with animal silhouettes behind a gate'] as const;
export const alphabetCards = words.map((word, index) => {
  const upper = String.fromCharCode(65 + index), lower = upper.toLowerCase();
  return { upper, lower, word, version: alphabetVersion, source,
    asset: { id: 'island-' + word, kind: 'vocabulary' as const, alt: word },
    description: descriptions[index]!,
    letter: cue('island-letter-' + lower, upper, 'letter-name', alphabetVersion),
    spokenWord: cue('island-word-' + word, word, 'word', alphabetVersion),
  };
});
export const islandWorld = { id: 'alphabet-island-world', kind: 'world', alt: 'A jungle island with a wooden bridge and a treasure chest' } as const;
export const islandArtwork = [
  ...alphabetCards.map(card => ({ id: card.asset.id, file: card.word + '.jpg', usage: ['Explore', 'Vocabulary exercises'] })),
  { id: islandWorld.id, file: 'world.jpg', usage: ['Island welcome', 'Exercise backdrop'] },
].map(row => ({ ...row, source: 'Original ImageGen artwork', license: 'Classroom and publishing rights pending review', reviewStatus: 'in-review' as const }));
export const islandTheme: Theme = {
  world: islandWorld, scene: islandWorld, mascot: { welcome: { id: 'milo', kind: 'mascot', alt: 'Milo the fox' } },
  layout: 'trail', skin: 'forest', motion: 'gentle',
};
const dialogues = [
  { id: 'identify-letter', title: 'What letter is it?', text: 'It’s letter Aa.',
    audio: cue('island-ask-letter', 'What letter is it?', 'sentence', alphabetVersion),
    answerAudio: cue('island-answer-letter', "It's letter A.", 'sentence', alphabetVersion) },
  { id: 'spell-example', title: 'How do you spell your name?', text: 'C–H–E–R–R–Y',
    audio: cue('island-ask-spelling', 'How do you spell your name?', 'sentence', alphabetVersion),
    answerAudio: cue('island-answer-spelling', 'C, H, E, R, R, Y.', 'sentence', alphabetVersion) },
];
export const islandLesson: Lesson = {
  id: unitId, slug: unitId, contentVersionId: unitId + '.v1', version: alphabetVersion, status: 'in-review', order: 20,
  title: 'Alphabet Island', summary: 'Follow the island trail from A to Z. Meet a new word with every letter.',
  objectives: ['Recognize uppercase and lowercase letters', 'Listen to letter names', 'Put letters in order', 'Recognize and spell familiar words'],
  vocabulary: alphabetCards.map(card => 'alphabet.' + card.word), grammar: [],
  exercise: { kinds: [], skillIds: ['letter-case', 'letter-name', 'sequence', 'vocabulary', 'spelling'] },
  assets: [islandWorld, ...alphabetCards.map(card => card.asset)], activities: [], theme: islandTheme,
  explore: [{ id: 'island-az', title: 'Explore A–Z', items: alphabetCards.map(card => ({
    id: card.lower, title: card.word, text: card.upper, lower: card.lower, visual: card.asset, audio: card.letter,
    wordAudio: card.spokenWord, note: card.upper === 'X' ? 'Fox ends with X.' : undefined,
  })) }, { id: 'island-language', title: 'Say it together', items: dialogues }],
};

export const islandAudio: readonly AudioManifestEntry[] = [
  ...alphabetCards.flatMap(card => [card.letter, card.spokenWord]), ...dialogues.flatMap(row => [row.audio, row.answerAudio]),
].map(audio => ({
  ...audio, voiceId: '', source: 'teacher-recording' as const, speakingRate: { normal: .9, slow: .75 },
  normalPath: null, slowPath: null, reviewStatus: 'draft' as const,
  license: { name: '', reference: '', classroomUse: false },
}));

type Card = typeof alphabetCards[number];
const take = (start: number, count: number) => alphabetCards.slice(start, start + count);
const spread = (count: number, ending = alphabetCards.length - 1) => Array.from({ length: count }, (_, i) =>
  Math.round(i * ending / (count - 1)));
const labels = (values: readonly string[]) => values.map((label, i) => ({ id: 'item-' + i, label }));
const capitals = alphabetCards.map(card => card.upper);
const lowercase = alphabetCards.map(card => card.lower);
const confusable: Readonly<Record<string, readonly string[]>> = { B: ['D', 'P'], D: ['B', 'P'], M: ['N', 'W'],
  N: ['M', 'H'], P: ['Q', 'B'], Q: ['P', 'O'] };
function choose(correct: string, options: readonly string[], seed: string): Task<'choice'> {
  const nearby = (confusable[correct.toUpperCase()] ?? []).map(letter => correct === correct.toLowerCase() ? letter.toLowerCase() : letter)
    .filter(letter => options.includes(letter));
  const rest = shuffle(options.filter(option => option !== correct && !nearby.includes(option)), seeded(seed));
  const rows = labels([correct, ...[...nearby, ...rest].slice(0, 3)]);
  return { kind: 'choice', options: rows, selection: 'single', correctIds: [rows[0]!.id] };
}
function ordering(values: readonly string[]): Task<'ordering'> {
  const tokens = labels(values);
  return { kind: 'ordering', tokens, orders: [tokens.map(token => token.id)] };
}
function pairs(cards: readonly Card[]): Task<'pairing'> {
  const left = labels(cards.map(card => card.upper)), right = labels(cards.map(card => card.lower));
  return { kind: 'pairing', left, right, pairs: Object.fromEntries(left.map((row, i) => [row.id, right[i]!.id])) };
}

type Spec = {
  [K in ExerciseType]: Pick<Question<K>, 'exerciseType' | 'task' | 'prompt' | 'visual' | 'audio'> &
    { key: string; cards: readonly Card[]; skill: string; slides: readonly number[]; classification?: Question['classification'];
      difficulty?: Question['difficulty'] }
}[ExerciseType];
const hints: Readonly<Record<string, string>> = {
  'letter-case': 'Look closely at the letter shape.',
  sequence: 'Say the alphabet quietly and find which letter comes next.',
  vocabulary: 'Look at the shape and details of the picture.',
  spelling: 'Say the whole word slowly, then build it with the tiles.',
};
function authored(spec: Spec): Question {
  const { key, cards, skill, slides, classification, difficulty, ...payload } = spec;
  const questionId = 'island.' + key;
  const question = { ...payload, schemaVersion: 1, questionId, questionVersion: 1, lessonId: islandLesson.id,
    lessonVersionId: islandLesson.contentVersionId!, primarySkill: skill, skillTags: [skill],
    vocabularyTags: cards.map(card => skill === 'vocabulary' || skill === 'spelling' ? 'alphabet.' + card.word : 'letter.' + card.lower), grammarTags: [],
    classification: classification ?? 'core', difficulty: difficulty ?? 'easy', source: { documentId: source.documentId, slides },
    feedback: { correct: 'Great exploring!', retry: 'Take another look. You can try again.' }, hint: hints[skill], status: 'in-review',
    origin: 'curated', variantKey: key, contentKey: '' } as const;
  return { ...question, contentKey: contentKey(question) };
}
const gap = (card: Card): Task<'text'> => ({ kind: 'text', accepted: [card.upper], rule: 'exact', slots: 1,
  letters: choose(card.upper, capitals, 'gap.' + card.lower).options });
const none = { kind: 'none' } as const;
const photo = (card: Card) => ({ kind: 'asset', assetId: card.asset.id, alt: card.description } as const);
export const islandQuestions: readonly Question[] = [
  ...alphabetCards.map((card, index) => authored({ key: 'picture-' + card.lower, cards: [card], skill: 'vocabulary',
    slides: source.slides, exerciseType: index < 20 ? 'look-and-choose' : 'read-and-find', visual: photo(card),
    prompt: { instruction: 'Which word names the picture?' }, task: choose(card.word, words, 'picture.' + card.word) })),
  ...['B', 'D', 'P', 'Q'].map(letter => {
    const card = alphabetCards.find(card => card.upper === letter)!;
    return authored({ key: 'lower-' + card.lower, cards: [card], skill: 'letter-case', slides: [20, 22, 23],
      exerciseType: 'read-and-find', visual: none, prompt: { instruction: 'Find the matching lowercase letter.', text: card.upper },
      task: choose(card.lower, lowercase, 'lower.' + card.lower) });
  }),
  ...spread(15, 23).map(index => {
    const cards = take(index, 3);
    return authored({ key: 'pairs-' + cards[0]!.lower, cards, skill: 'letter-case', slides: [20, 22, 23],
      exerciseType: 'matching-pairs', visual: none, prompt: { instruction: 'Match each capital letter to its lowercase partner.' },
      task: pairs(cards), difficulty: 'medium' });
  }),
  ...spread(10, 23).map(index => {
    const cards = take(index, 3);
    return authored({ key: 'memory-' + cards[0]!.lower, cards, skill: 'letter-case', slides: [20, 22, 23],
      exerciseType: 'memory-cards', visual: none, prompt: { instruction: 'Turn over cards to find the uppercase and lowercase pairs.' },
      task: pairs(cards), classification: 'review', difficulty: 'medium' });
  }),
  ...spread(20).map(index => {
    const card = alphabetCards[index]!;
    return authored({ key: 'listen-' + card.lower, cards: [card], skill: 'letter-name', slides: [3, 4, 5, 7],
      exerciseType: 'listen-and-choose', visual: none, prompt: { instruction: 'Listen, then find the letter.' },
      task: choose(card.upper, capitals, 'listen.' + card.lower),
      audio: { id: card.letter.id, locale: 'en-US', required: true, modes: ['normal', 'slow'], replay: true, failure: 'skip' } });
  }),
  ...spread(15).map(index => {
    const card = alphabetCards[index]!;
    return authored({ key: 'balloon-' + card.lower, cards: [card], skill: 'letter-case', slides: [8, 9, 22, 23],
      exerciseType: 'balloon-pop', visual: none, prompt: { instruction: 'Pop the lowercase partner of this letter.', text: card.upper },
      task: choose(card.lower, lowercase, 'balloon.' + card.lower) });
  }),
  ...spread(15, 23).map(index => {
    const [before, card, after] = take(index, 3) as [Card, Card, Card];
    return authored({ key: 'gap-' + card.lower, cards: [before, card, after], skill: 'sequence', slides: [12, 13, 18, 19],
      exerciseType: 'missing-letters', visual: none, prompt: { instruction: 'Find the missing letter.', text: before.upper + ' · ___ · ' + after.upper },
      task: gap(card), difficulty: 'medium' });
  }),
  ...['cat', 'doll', 'fish', 'goat', 'hat', 'jug', 'key', 'nut', 'fox', 'zoo'].map(word => {
    const card = alphabetCards.find(card => card.word === word)!;
    return authored({ key: 'spell-' + word, cards: [card], skill: 'spelling', slides: [14, 15, 16],
      exerciseType: 'unscramble-words', visual: photo(card), prompt: { instruction: 'Put the letters together to name the picture.' },
      task: ordering([...word]), difficulty: 'hard' });
  }),
  ...spread(15, 22).map(index => {
    const cards = take(index, 4);
    return authored({ key: 'order-' + cards[0]!.lower, cards, skill: 'sequence', slides: [12, 13],
      exerciseType: 'alphabet-ordering', visual: none, prompt: { instruction: 'Put these letters in A–Z order.' },
      task: ordering(cards.map(card => card.upper)), classification: 'extension', difficulty: 'medium' });
  }),
  ...spread(5, 22).map(index => {
    const cards = take(index, 4);
    const items = labels(cards.map(card => card.word));
    return authored({ key: 'find-' + cards[0]!.lower, cards, skill: 'vocabulary', slides: [3, 4, 5, 14, 15],
      exerciseType: 'hidden-objects', visual: { kind: 'scene', items }, prompt: { instruction: 'Find the ' + cards[0]!.word + ' on the island.' },
      task: { kind: 'objects', count: 1, correctIds: [items[0]!.id] }, classification: 'review', difficulty: 'medium' });
  }),
  ...spread(5, 22).map(index => {
    const cards = take(index, 4);
    return authored({ key: 'odd-' + cards[0]!.lower, cards, skill: 'letter-case', slides: [20, 21, 22, 23],
      exerciseType: 'odd-one-out', visual: none, prompt: { instruction: 'Which one is the lowercase letter?' },
      task: choose(cards[0]!.lower, cards.slice(1).map(card => card.upper), 'odd.' + index), classification: 'review' });
  }),
  ...spread(10, 22).map(index => {
    const cards = take(index, 4), first = cards[0]!;
    const clue = choose(first.lower, lowercase, 'treasure.' + first.lower);
    return authored({ key: 'treasure-' + first.lower, cards, skill: 'sequence', slides: [12, 13, 20, 22],
      exerciseType: 'treasure-hunt', visual: none, prompt: { instruction: 'Follow two clues to open the treasure chest.' },
      task: { kind: 'sequence', steps: [{ id: 'sign', instruction: 'Which lowercase letter matches ' + first.upper + '?',
        options: clue.options, correctIds: clue.correctIds }, { id: 'trail', instruction: 'Put these letters in A–Z order.',
        challenge: ordering(cards.map(card => card.upper)) }] }, classification: 'extension', difficulty: 'hard' });
  }),
];

export const islandScope = {
  curriculumId: 'curriculum-fixture', lessonId: islandLesson.id, lessonVersionId: islandLesson.contentVersionId!,
  status: 'in-review', activityIds: [], exercises: [...new Set(islandQuestions.map(q => q.exerciseType))],
  skills: islandLesson.exercise.skillIds, vocabulary: [...islandLesson.vocabulary, ...alphabetCards.map(card => 'letter.' + card.lower)],
  grammar: [], verifiedSources: [{ documentId: source.documentId, slides: Array.from({ length: 23 }, (_, i) => i + 1) }],
} as const;
export const islandReviewContext: ValidationContext = {
  // The validation harness permits draft visuals for local QA only. The media manifest holds their review status.
  lessons: [islandScope], assets: islandLesson.assets.map(row => ({ id: row.id, approved: true })), audioAssets: [],
};
export const islandGenerated = ([
  ['alphabet-recognition', 'letter-case', [20, 22]], ['uppercase-lowercase', 'letter-case', [20, 22, 23]],
  ['alphabet-ordering', 'sequence', [12, 13]], ['missing-letters', 'sequence', [12, 13]],
] as const).map(([generator, primarySkill, slides]) => {
  const run = generateQuestions({ generator, scope: islandScope, primarySkill, source: { documentId: source.documentId, slides },
    classification: 'core', pools: { letters: capitals }, origin: 'generated' }, islandReviewContext, 'island-v1');
  return { generator, ...run };
});
export const islandQA = islandQuestions.map(q => ({ q, result: validateQuestion(q, islandReviewContext) }));
export const islandLocalBank = validateBank(islandQA.flatMap(row => row.result.question ?? []), islandReviewContext).questions;
export const islandTemplate: Template = { id: 'alphabet-island-starter', version: 1, scope: { kind: 'lesson', id: islandLesson.id },
  title: 'Alphabet Island starter', status: 'in-review', allowRetakes: true, completion: 'flexible', challenges: [
    { id: 'balloons', exercise: 'balloon-pop', count: 10 }, { id: 'pairs', exercise: 'matching-pairs', count: 5 },
    { id: 'gaps', exercise: 'missing-letters', count: 10 },
  ] };

// These projections only feed local review. Source content and release metadata stay in review.
export const islandSandboxScope = { ...islandScope, status: 'published' as const };
export const islandSandboxBank = islandLocalBank.map(q => ({ ...q, status: 'published' as const }));
export const islandSandboxContext = { ...islandReviewContext, lessons: [islandSandboxScope] };
export const islandSample = { ...islandTemplate, status: 'published', orgId: 'island-review', classId: 'island-review',
  createdBy: 'content-review', createdAt: 0, lessonVersionIds: [islandScope.lessonVersionId], bank: islandSandboxBank } satisfies Assignment;
