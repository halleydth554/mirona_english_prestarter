import { cue, defaultSpeakingRates } from '../domain/audio';
import type { AudioManifestEntry } from '../domain/audio';
import type { Lesson } from '../domain/catalog';
import type { Assignment, Template } from '../domain/assignments';
import { generateQuestions, numberWords } from '../domain/questions/generation';
import type { GenerationInput } from '../domain/questions/generation';
import { contentKey } from '../domain/questions/keys';
import type { ExerciseType, Label, Question, Task, ValidationContext, Visual } from '../domain/questions/schema';
import { validateBank } from '../domain/questions/validation';

const id = 'number-express';
const version = 1;
const versionId = id + '.v' + version;
const documentId = 'lesson-02-numbers';
const numberWord = (n: number) => numberWords[n - 1]!;
const tag = (n: number) => 'number.' + n;
const numbers = numberWords.map((_, i) => i + 1);
export const numberCards = numbers.map(n => ({
  id: tag(n), n, word: numberWord(n), classification: n > 10 ? 'core' : 'review',
  source: { documentId, slides: [3] }, audio: cue(id + '-' + n, numberWord(n), 'word', version),
}));
export const numberPatterns = [
  { id: 'identify', question: cue(id + '-identify-q', 'What number is it?'),
    answer: cue(id + '-identify-a', 'It is number eleven.'), number: 11, visual: 'Number ticket', slide: 5 },
  { id: 'age', question: cue(id + '-age-q', 'How old are you?'),
    answer: cue(id + '-age-a', "I'm eighteen years old."), number: 18, visual: 'Alex, a fictional character', slide: 5 },
];
export const numberAdditions = [[7, 7], [9, 6], [6, 6], [5, 9], [6, 5], [6, 4]] as const;
export const additionAudio = numberAdditions.map(([a, b]) =>
  cue(id + '-add-' + a + '-' + b, numberWord(a) + ' plus ' + numberWord(b) + ' equals ' + numberWord(a + b) + '.'));
const countAudio = cue(id + '-count', 'Count the crates. How many are there?');
export const numberCues = [...numberCards.map(card => card.audio), ...numberPatterns.flatMap(row => [row.question, row.answer]),
  ...additionAudio, countAudio, cue(id + '-feedback', 'Well done, conductor!')];
export const numberAudioManifest: readonly AudioManifestEntry[] = numberCues.map(row => ({
  ...row, voiceId: '', source: 'teacher-recording', speakingRate: { ...defaultSpeakingRates }, normalPath: null, slowPath: null,
  reviewStatus: 'draft', license: { name: '', reference: '', classroomUse: false },
}));
export const numberLesson: Lesson = {
  id, slug: id, version, contentVersionId: versionId, order: 2, status: 'in-review',
  title: 'Number Express', summary: 'Count the cargo, collect the tickets and build your train.',
  objectives: ['Recognize numbers 1–20', 'Count objects', 'Ask about a number or age', 'Add two groups'],
  vocabulary: numbers.map(tag), grammar: numberPatterns.map(row => row.id),
  exercise: { kinds: [], skillIds: ['recognition', 'counting', 'ordering', 'addition', 'listening', 'patterns'] },
  theme: { layout: 'trail', skin: 'blueprint', motion: 'gentle' }, assets: [], activities: [],
};

export function cargo(counts: readonly number[], label = 'crate'): Extract<Visual, { kind: 'scene' }> {
  const items: Label[] = [];
  const groups = counts.map((count, index) => {
    const group = Array.from({ length: count }, (_, item) => ({ id: 'cargo-' + index + '-' + item, label }));
    items.push(...group);
    return { label: counts.length === 1 ? 'Cargo' : index === 0 ? 'First load' : 'Second load', itemIds: group.map(item => item.id) };
  });
  return { kind: 'scene', items, groups };
}
const none = { kind: 'none' } as const;
const labels = (values: readonly string[], prefix: string): Label[] => values.map((label, i) => ({ id: prefix + '-' + i, label }));
const nearby = (n: number) => numbers.filter(value => value !== n).sort((a, b) => Math.abs(n - a) - Math.abs(n - b)).slice(0, 3);
function choices(correct: string, other: readonly string[]): Task<'choice'> {
  const options = labels([correct, ...other], 'ticket');
  return { kind: 'choice', options, correctIds: [options[0]!.id], selection: 'single' };
}
const numeral = (n: number) => choices(String(n), nearby(n).map(String));
function order(group: readonly number[]): Task<'ordering'> {
  const tokens = labels(group.map(String), 'carriage');
  return { kind: 'ordering', tokens, orders: [tokens.map(token => token.id)] };
}
function pairs(group: readonly number[]): Task<'pairing'> {
  const left = labels(group.map(String), 'number');
  const right = labels(group.map(numberWord), 'word');
  return { kind: 'pairing', left, right, pairs: Object.fromEntries(left.map((item, i) => [item.id, right[i]!.id])) };
}
const count = (scene: Extract<Visual, { kind: 'scene' }>): Task<'counting'> =>
  ({ kind: 'counting', target: scene.items[0]!.label, total: scene.items.length });
const required = (audioId: string): Question['audio'] => ({
  id: audioId, locale: 'en-US', required: true, modes: ['normal', 'slow'], replay: true, failure: 'skip',
});
type Spec = { [K in ExerciseType]: Pick<Question<K>, 'exerciseType' | 'task' | 'prompt' | 'visual' | 'audio'> }[ExerciseType];
function authored(key: string, values: readonly number[], skill: string, slides: readonly number[], spec: Spec, grammarTags: string[] = []): Question {
  const q = {
    ...spec, questionId: id + '.' + key, variantKey: key, schemaVersion: 1, questionVersion: version, lessonId: id, lessonVersionId: versionId,
    primarySkill: skill, skillTags: [skill], vocabularyTags: [...new Set(values.map(tag))], grammarTags, source: { documentId, slides },
    classification: spec.exerciseType === 'number-ordering' || spec.exerciseType === 'balloon-pop' ? 'extension' :
      values.some(n => n > 10) ? 'core' : 'review',
    difficulty: skill === 'addition' || spec.exerciseType === 'treasure-hunt' ? 'hard' : values.some(n => n > 10) ? 'medium' : 'easy',
    feedback: { correct: 'Well done, conductor!', retry: 'Take another look. Try again.' }, status: 'in-review', origin: 'curated',
  } as const;
  return { ...q, contentKey: contentKey(q) };
}
const windowOfNumbers = (start: number, size: number) => numbers.slice(start - 1, start + size - 1);
export const numberQuestions: readonly Question[] = [
  ...[1, 3, 5, 7, 9, ...numbers.slice(10)].map(n => authored('look-' + n, [n], 'recognition', [3, 5, 7], {
    exerciseType: 'look-and-choose', prompt: { instruction: 'What number is it?', text: String(n) }, visual: none,
    task: choices(numberWord(n), nearby(n).map(numberWord)),
  }, ['identify'])),
  ...numbers.slice(10).map((n, i) => authored('read-' + n, [n], 'recognition', [3, 5, 15], {
    exerciseType: 'read-and-find', prompt: i % 2 ? { instruction: 'Find the number on Alex’s birthday ticket.',
      text: "I'm " + numberWord(n) + ' years old.' } : { instruction: 'Read the word. Find the number.', text: numberWord(n) },
    visual: none, task: numeral(n),
  }, i % 2 ? ['age'] : [])),
  ...numbers.slice(0, 15).map(start => {
    const group = windowOfNumbers(start, 3);
    return authored('match-' + start, group, 'recognition', [3, 7], { exerciseType: 'matching-pairs',
      prompt: { instruction: 'Match each number ticket with its word.' }, visual: none, task: pairs(group) });
  }),
  ...numbers.filter(n => n % 2 === 1).map(start => {
    const group = windowOfNumbers(start, 2);
    return authored('memory-' + start, group, 'recognition', [3, 15], { exerciseType: 'memory-cards',
      prompt: { instruction: 'Flip two cards. Match the number with its word.' }, visual: none, task: pairs(group) });
  }),
  ...numberCards.map(row => authored('listen-' + row.n, [row.n], 'listening', [3, 5], {
    exerciseType: 'listen-and-choose', prompt: { instruction: 'Listen and find the station.' }, visual: none,
    audio: required(row.audio.id), task: numeral(row.n),
  })),
  ...[2, 4, 6, 8, 10, ...numbers.slice(10)].map(n => authored('balloon-' + n, [n], 'recognition', [3, 7], {
    exerciseType: 'balloon-pop', prompt: { instruction: 'Read the ticket. Pop that balloon.', text: numberWord(n) }, visual: none, task: numeral(n),
  })),
  ...numbers.slice(10).map(n => {
    const scene = cargo([n]);
    return authored('listen-count-' + n, [n], 'listening', [11, 17], {
      exerciseType: 'listen-and-count', prompt: { instruction: 'Listen, then count.' }, visual: scene,
      audio: required(countAudio.id), task: count(scene),
    });
  }),
  ...numbers.map(n => {
    const scene = cargo([n], n % 2 ? 'crate' : 'apple');
    return authored('cargo-' + n, [n], 'counting', [11, 17], { exerciseType: 'count-and-match',
      prompt: { instruction: 'Count the ' + (n % 2 ? 'crates.' : 'apples.') }, visual: scene, task: count(scene) });
  }),
  ...[...numbers.slice(0, 14), 15].map(start => {
    const group = windowOfNumbers(start, start === 15 ? 6 : 4);
    return authored('order-' + start, group, 'ordering', [3], { exerciseType: 'number-ordering',
      prompt: { instruction: 'Build your train from the smallest number to the largest.' }, visual: none, task: order(group) });
  }),
  ...[12, 14, 16, 18].map(n => authored('gap-' + n, [n - 1, n, n + 1], 'ordering', [3], { exerciseType: 'fill-in-the-blank',
    prompt: { instruction: 'Find the missing carriage.', text: (n - 1) + ', ___, ' + (n + 1) }, visual: none,
    task: { kind: 'text', accepted: [String(n)], rule: 'exact', slots: String(n).length },
  })),
  ...numberAdditions.map(([a, b]) => authored('addition-' + a + '-' + b, [a, b, a + b], 'addition', [9],
    { exerciseType: 'fill-in-the-blank', prompt: { instruction: 'Add both loads.', text: a + ' + ' + b + ' = ___' }, visual: cargo([a, b]),
      task: { kind: 'text', accepted: [String(a + b)], rule: 'exact', slots: String(a + b).length } })),
  ...[8, 11, 14, 17, 20].map((n, i) => authored('verify-' + n, [n], 'recognition', [3, 7],
    { exerciseType: 'yes-or-no', prompt: { instruction: 'Does the number match the word?',
      text: n + ' — ' + numberWord(i === 1 || i === 4 ? n - 1 : n) }, visual: none,
      task: choices(i === 1 || i === 4 ? 'No' : 'Yes', [i === 1 || i === 4 ? 'Yes' : 'No']) })),
  ...[11, 13, 15, 17, 19].map(n => {
    const scene = cargo([n]);
    const ticket = numeral(n + 1);
    return authored('treasure-' + n, [n - 1, n, n + 1], 'counting', [3, 11, 17], {
      exerciseType: 'treasure-hunt', prompt: { instruction: 'Visit three stations and find the treasure.' }, visual: none,
      task: { kind: 'sequence', steps: [
        { id: 'cargo', instruction: 'Cargo station: count the crates.', challenge: { ...count(scene), visual: scene } },
        { id: 'tickets', instruction: 'Ticket station: find ' + numberWord(n + 1) + '.', options: ticket.options, correctIds: ticket.correctIds },
        { id: 'train', instruction: 'Engine shed: put the carriages in order.', challenge: order([n - 1, n, n + 1]) },
      ] },
    });
  }),
];

export const numberScope = {
  curriculumId: 'curriculum-fixture', lessonId: id, lessonVersionId: versionId, status: 'in-review', activityIds: [],
  exercises: [...new Set(numberQuestions.map(q => q.exerciseType))], skills: numberLesson.exercise.skillIds,
  vocabulary: numberLesson.vocabulary, grammar: numberLesson.grammar,
  verifiedSources: [{ documentId, slides: [3, 5, 7, 9, 11, 13, 15, 17] }],
} as const;
export const numberReviewContext: ValidationContext = { lessons: [numberScope], assets: [], audioAssets: [] };
export const numberQA = validateBank(numberQuestions, numberReviewContext);
const inputs = [
  ['number-recognition', 'recognition', 3], ['number-word-recognition', 'recognition', 3], ['number-word-matching', 'recognition', 3],
  ['number-name-listening', 'listening', 3], ['counting', 'counting', 17], ['number-ordering', 'ordering', 3],
  ['basic-addition', 'addition', 9], ['missing-numbers', 'ordering', 3], ['fictional-age', 'patterns', 5],
] as const;
export const numberGenerationReport = inputs.map(([generator, primarySkill, slide]) => ({ generator, ...generateQuestions({
  scope: numberScope, generator, source: { documentId, slides: [slide] }, grammarTags: generator === 'fictional-age' ? ['age'] : [],
  pools: { numbers, additions: numberAdditions }, primarySkill, classification: 'core', origin: 'generated',
} satisfies GenerationInput, numberReviewContext, versionId) }));
export const numberGenerated = numberGenerationReport.flatMap(row => row.questions);
export const numberSandboxScope = { ...numberScope, status: 'published' as const };
export const numberSandboxContext = { ...numberReviewContext, lessons: [numberSandboxScope] };
export const numberSandboxBank = numberQA.questions.map(q => ({ ...q, status: 'published' as const }));
export const numberTemplate: Template = {
  id: id + '-starter', version, title: 'Number Express starter', scope: { kind: 'lesson', id }, status: 'in-review',
  completion: 'flexible', allowRetakes: true, challenges: [
    { id: 'balloons', exercise: 'balloon-pop', count: 10 }, { id: 'cargo', exercise: 'count-and-match', count: 5 },
    { id: 'train-builder', exercise: 'number-ordering', count: 5 },
  ],
};
export const numberSample: Assignment = {
  ...numberTemplate, status: 'published', orgId: 'number-review', classId: 'number-review', createdAt: 0,
  createdBy: 'local-preview', lessonVersionIds: [versionId], bank: numberSandboxBank,
};
