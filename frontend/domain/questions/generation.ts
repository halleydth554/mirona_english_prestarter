import { compare, contentKey, seeded, shuffle } from './keys';
import type { Classification, CurriculumSource, Difficulty, ExerciseType, Label, LessonScope, Question, ValidationContext } from './schema';
import { validateBank } from './validation';
import { colorActivityCandidates } from './color-generation';
import type { LearningColor } from './colors';

const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';
export const numberWords = ['one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten',
  'eleven', 'twelve', 'thirteen', 'fourteen', 'fifteen', 'sixteen', 'seventeen', 'eighteen', 'nineteen', 'twenty'];

export interface VerifiedPools {
  letters?: readonly string[];
  numbers?: readonly number[];
  additions?: readonly (readonly [number, number])[];
  numberAudio?: Readonly<Record<number, { id: string; clipId: string }>>;
  colors?: readonly string[];
  colorExercises?: readonly ExerciseType[];
  colorAudio?: Partial<Record<LearningColor, { id: string; clipId: string }>>;
  paintBoards?: readonly { sceneId: string; regions: readonly Label[] }[];
  coloring?: readonly { object: string; color: string }[];
  shapes?: readonly string[];
  nouns?: readonly { singular: string; plural: string; article: 'a' | 'an' }[];
}

export type Draft = {
  [E in ExerciseType]: Pick<Question<E>, 'exerciseType' | 'task'> & {
    variantKey: string; prompt: Question['prompt']; vocabularyTags: readonly string[];
    visual?: Question['visual']; audio?: Question['audio']; difficulty?: Difficulty; classification?: Classification;
  }
}[ExerciseType];

type Template = (pools: VerifiedPools) => Draft[];
const cleanWords = (values: readonly string[] = []) => [...new Set(values.filter(name => /^[a-z]+(?:-[a-z]+)*$/.test(name)))].sort(compare).slice(0, 32);
const letters = (p: VerifiedPools) => [...new Set(p.letters?.filter(letter => /^[A-Z]$/.test(letter)))].sort(compare);
const numbers = (p: VerifiedPools) => [...new Set(p.numbers?.filter(n => Number.isInteger(n) && n > 0 && n <= 20))].sort((a, b) => a - b);
const labels = (names: readonly string[], prefix = 'item'): Label[] => names.map((label, index) => ({ id: prefix + '-' + (index + 1), label }));
const numberTag = (n: number) => 'number.' + n;
const letterTag = (letter: string) => 'letter.' + letter.toLowerCase();
const tag = (category: string, term: string) => category + '.' + term;
const windows = <T>(items: readonly T[], width: number, consecutive: (a: T, b: T) => boolean) =>
  items.flatMap((_, index) => {
    const segment = items.slice(index, index + width);
    return segment.length === width && segment.slice(1).every((item, i) => consecutive(segment[i]!, item)) ? [segment] : [];
  });

function choice(candidates: readonly string[], correct: string, variant: string, width = 4) {
  const others = [...new Set(candidates)].filter(label => label.toLowerCase() !== correct.toLowerCase()).sort(compare);
  const options = labels([correct, ...shuffle(others, seeded('distractors:' + variant)).slice(0, width - 1)].sort(compare), 'option');
  return { kind: 'choice' as const, selection: 'single' as const, options, correctIds: options.filter(option => option.label === correct).map(o => o.id) };
}

const scene = (items: readonly string[]) => ({ kind: 'scene' as const, items: labels(items, 'object') });
const increasingLetters = (a: string, b: string) => alphabet.indexOf(b) - alphabet.indexOf(a) === 1;
const increasingNumbers = (a: number, b: number) => b - a === 1;

export const generatorRegistry = {
  'color-activities': colorActivityCandidates,
  'alphabet-recognition': p => letters(p).flatMap(letter => {
    const bank = letters(p).map(value => value.toLowerCase());
    const variant = 'letter-' + letter.toLowerCase();
    return bank.length < 2 ? [] : [{ exerciseType: 'look-and-choose', variantKey: variant,
      prompt: { instruction: 'Choose the lowercase letter that matches.', text: letter },
      task: choice(bank, letter.toLowerCase(), variant), vocabularyTags: [letterTag(letter)] }];
  }),
  'uppercase-lowercase': p => windows(letters(p), 3, increasingLetters).map(group => {
    const left = labels(group, 'upper'), right = labels(group.map(letter => letter.toLowerCase()), 'lower');
    return { exerciseType: 'matching-pairs', variantKey: 'pairs-' + group.join('').toLowerCase(),
      prompt: { instruction: 'Match each uppercase letter to its lowercase letter.' },
      task: { kind: 'pairing', left, right, pairs: Object.fromEntries(left.map((item, i) => [item.id, right[i]!.id])) },
      vocabularyTags: group.map(letterTag), difficulty: 'medium' };
  }),
  'alphabet-ordering': p => windows(letters(p), 4, increasingLetters).map(group => {
    const tokens = labels(group, 'letter');
    return { exerciseType: 'alphabet-ordering', variantKey: 'order-' + group.join('').toLowerCase(),
      prompt: { instruction: 'Put the letters in alphabet order.' },
      task: { kind: 'ordering', tokens, orders: [tokens.map(item => item.id)] }, vocabularyTags: group.map(letterTag), difficulty: 'medium' };
  }),
  'missing-letters': p => windows(letters(p), 3, increasingLetters).map(([before, missing, after]) => ({
    exerciseType: 'missing-letters', variantKey: 'gap-' + (before! + missing! + after!).toLowerCase(),
    prompt: { instruction: 'Write the missing uppercase letter.', text: before + ' · ___ · ' + after },
    task: { kind: 'text', rule: 'exact', accepted: [missing!] }, vocabularyTags: [before!, missing!, after!].map(letterTag), difficulty: 'hard',
  })),
  'number-recognition': p => {
    const pool = numbers(p);
    return pool.flatMap(n => {
      const options = pool.filter(candidate => (candidate > 10) === (n > 10)).map(value => numberWords[value - 1]!);
      return options.length < 2 ? [] : [{ exerciseType: 'read-and-find', variantKey: 'numeral-' + n,
        prompt: { instruction: 'Choose the number word.', text: String(n) },
        task: choice(options, numberWords[n - 1]!, 'recognize-' + n), vocabularyTags: [numberTag(n)],
        classification: n <= 10 ? 'review' : 'core' }];
    });
  },
  'number-word-recognition': p => {
    const pool = numbers(p);
    return pool.length < 2 ? [] : pool.map(n => ({ exerciseType: 'read-and-find', variantKey: 'word-' + n,
      prompt: { instruction: 'Read the number word. Choose its numeral.', text: numberWords[n - 1]! },
      task: choice(pool.map(String), String(n), 'word-' + n), vocabularyTags: [numberTag(n)],
      classification: n <= 10 ? 'review' : 'core' }));
  },
  'number-word-matching': p => windows(numbers(p), 3, increasingNumbers).flatMap(group =>
    [false, true].map(reversed => {
      const digits = labels(group.map(String), 'number'), words = labels(group.map(n => numberWords[n - 1]!), 'word');
      const [left, right] = reversed ? [words, digits] : [digits, words];
      return { exerciseType: 'matching-pairs', variantKey: (reversed ? 'word-first-' : 'number-first-') + group.join('-'),
        prompt: { instruction: reversed ? 'Match each word to its numeral.' : 'Match each numeral to its word.' },
        task: { kind: 'pairing', left, right, pairs: Object.fromEntries(left.map((item, i) => [item.id, right[i]!.id])) },
        vocabularyTags: group.map(numberTag), classification: group.at(-1)! <= 10 ? 'review' : 'core' };
    })),
  'number-name-listening': p => {
    const pool = numbers(p);
    return pool.length < 2 ? [] : pool.flatMap(n => {
      const audio = p.numberAudio?.[n];
      if (!audio) return [];
      return [{ exerciseType: 'listen-and-choose', variantKey: 'hear-' + n, prompt: { instruction: 'Listen and choose the number.' },
        audio: { id: audio.id, approvedAssetId: audio.clipId, required: true, locale: 'en-US',
          modes: ['normal', 'slow'], failure: 'skip', replay: true },
        task: choice(pool.map(String), String(n), 'hear-' + n), vocabularyTags: [numberTag(n)],
        classification: n <= 10 ? 'review' : 'core' }];
    });
  },
  'missing-numbers': p => windows(numbers(p), 3, increasingNumbers).map(([before, gap, after]) => ({
    exerciseType: 'fill-in-the-blank', variantKey: 'gap-' + gap, prompt: { instruction: 'Enter the missing number.',
      text: before + ', ___, ' + after },
    task: { kind: 'text', rule: 'exact', accepted: [String(gap)], slots: String(gap).length },
    vocabularyTags: [before!, gap!, after!].map(numberTag), classification: after! <= 10 ? 'review' : 'core',
  })),
  'fictional-age': p => {
    const pool = numbers(p);
    return pool.length < 2 ? [] : pool.filter(n => n >= 11).map(n => ({
      exerciseType: 'read-and-find', variantKey: 'age-' + n,
      prompt: { instruction: 'How old is the conductor on this card?', text: "I'm " + numberWords[n - 1]! + ' years old.' },
      task: choice(pool.map(String), String(n), 'age-' + n), vocabularyTags: [numberTag(n)],
    }));
  },
  counting: p => numbers(p).map(total => ({
    exerciseType: 'count-and-match', variantKey: 'dots-' + total, prompt: { instruction: 'How many dots are there?' },
    visual: scene(Array.from({ length: total }, () => 'dot')),
    task: { kind: 'counting', target: 'dot', total }, vocabularyTags: [numberTag(total)], difficulty: total > 10 ? 'medium' : 'easy',
  })),
  'number-ordering': p => windows(numbers(p), 4, increasingNumbers).map(group => {
    const tokens = labels(group.map(String), 'number');
    return { exerciseType: 'number-ordering', variantKey: 'order-' + group.join('-'),
      prompt: { instruction: 'Put the numbers in order from smallest to largest.' },
      task: { kind: 'ordering', tokens, orders: [tokens.map(item => item.id)] }, vocabularyTags: group.map(numberTag), difficulty: 'medium' };
  }),
  'basic-addition': p => {
    const allowed = new Set(numbers(p));
    const seen = new Set<string>();
    return (p.additions ?? []).slice(0, 64).flatMap(pair => {
      const a = Math.min(...pair), b = Math.max(...pair), total = a + b;
      const variant = 'sum-' + a + '-' + b;
      if (pair.length !== 2 || ![a, b, total].every(n => allowed.has(n)) || total < 10 || seen.has(variant)) return [];
      seen.add(variant);
      const visual = scene(Array.from({ length: total }, () => 'dot'));
      return [{ exerciseType: 'count-and-match', variantKey: variant,
        prompt: { instruction: 'Count both groups. How many dots are there altogether?', text: a + ' + ' + b },
        visual: { ...visual, groups: [{ label: 'First group', itemIds: visual.items.slice(0, a).map(item => item.id) },
          { label: 'Second group', itemIds: visual.items.slice(a).map(item => item.id) }] },
        task: { kind: 'counting', target: 'dot', total }, vocabularyTags: [...new Set([a, b, total].map(numberTag))], difficulty: 'hard' }];
    });
  },
  'color-recognition': p => cleanWords(p.colors).flatMap(color => {
    const bank = cleanWords(p.colors);
    return bank.length < 2 ? [] : [{ exerciseType: 'look-and-choose', variantKey: 'swatch-' + color,
      prompt: { instruction: 'Choose the word that names this color.' }, visual: { kind: 'asset', assetId: 'swatch-' + color, alt: 'Color swatch' },
      task: choice(bank, color, 'swatch-' + color), vocabularyTags: [tag('color', color)] }];
  }),
  'coloring-instructions': p => {
    const colors = cleanWords(p.colors);
    const palette = labels(colors, 'swatch');
    return (p.coloring ?? []).slice(0, 64).flatMap(({ object, color }) => {
      const selected = palette.find(item => item.label === color);
      if (palette.length < 2 || !selected || !cleanWords(p.shapes).includes(object)) return [];
      const visual = scene([object]);
      const target = visual.items[0]!.id;
      return [{ exerciseType: 'coloring-game', variantKey: 'paint-' + object + '-' + color, visual,
        prompt: { instruction: 'Color the ' + object + ' ' + color + '.' },
        task: { kind: 'coloring', targetIds: [target], palette, colors: { [target]: selected.id } },
        vocabularyTags: [tag('shape', object), tag('color', color)], difficulty: 'medium' }];
    });
  },
  'shape-recognition': p => cleanWords(p.shapes).flatMap(shape => {
    const bank = cleanWords(p.shapes);
    return bank.length < 2 ? [] : [{ exerciseType: 'look-and-choose', variantKey: 'shape-' + shape,
      prompt: { instruction: 'What shape is it?' }, visual: { kind: 'asset', assetId: 'shape-' + shape, alt: 'Shape outline' },
      task: choice(bank, shape, 'shape-' + shape), vocabularyTags: [tag('shape', shape)] }];
  }),
  'shape-counting': p => cleanWords(p.shapes).flatMap(shape => numbers(p).filter(total => total <= 6).map(total => {
    const other = cleanWords(p.shapes).find(item => item !== shape);
    return { exerciseType: 'count-and-match', variantKey: 'count-' + shape + '-' + total,
      prompt: { instruction: 'Count only the ' + shape + ' shapes.' }, visual: scene([...Array.from({ length: total }, () => shape), ...(other ? [other] : [])]),
      task: { kind: 'counting', target: shape, total }, vocabularyTags: [tag('shape', shape), numberTag(total)], difficulty: 'medium' };
  })),
  'a-an': p => (p.nouns ?? []).slice(0, 32).map(noun => ({
    exerciseType: 'fill-in-the-blank', variantKey: 'article-' + noun.singular,
    prompt: { instruction: 'Write a or an.', text: 'It is ___ ' + noun.singular + '.' },
    task: { kind: 'text', rule: 'case-insensitive', accepted: [noun.article] },
    vocabularyTags: [tag('noun', noun.singular)], difficulty: 'medium',
  })),
  'singular-plural': p => (p.nouns ?? []).slice(0, 32).flatMap(noun => [false, true].map(plural => ({
    exerciseType: 'fill-in-the-blank', variantKey: 'noun-' + noun.singular + (plural ? '-plural' : '-singular'),
    prompt: { instruction: 'Write the correct form of ' + noun.singular + '.', text: (plural ? 'two' : 'one') + ' ___' },
    task: { kind: 'text', rule: 'case-insensitive', accepted: [plural ? noun.plural : noun.singular] },
    vocabularyTags: [tag('noun', noun.singular)], difficulty: 'medium',
  }))),
  'there-is-there-are': p => (p.nouns ?? []).slice(0, 32).flatMap(noun => [false, true].map(plural => ({
    exerciseType: 'fill-in-the-blank', variantKey: 'there-' + noun.singular + (plural ? '-plural' : '-singular'),
    prompt: { instruction: 'Write There is or There are.', text: '___ ' + (plural ? 'two ' + noun.plural : noun.article + ' ' + noun.singular) + '.' },
    task: { kind: 'text', rule: 'case-insensitive', accepted: [plural ? 'There are' : 'There is'] },
    vocabularyTags: [tag('noun', noun.singular)], difficulty: 'hard',
  }))),
} satisfies Record<string, Template>;

export type GeneratorId = keyof typeof generatorRegistry;
export interface GenerationInput {
  generator: GeneratorId;
  scope: LessonScope;
  source: CurriculumSource;
  primarySkill: string;
  grammarTags?: readonly string[];
  classification: Classification;
  pools: VerifiedPools;
  origin?: 'fixture' | 'generated';
}

export function generateQuestions(input: GenerationInput, context: ValidationContext, seed: string, limit = 100) {
  const cap = Number.isSafeInteger(limit) && limit > 0 ? Math.min(100, limit) : 0;
  const candidates: Draft[] = generatorRegistry[input.generator](input.pools);
  candidates.sort((a, b) => compare(a.variantKey, b.variantKey));
  const queue = shuffle(candidates, seeded(JSON.stringify([seed, input.generator]))).slice(0, cap);
  const questions = queue.map((draft): Question => {
    const q: Question = {
      ...draft, schemaVersion: 1, questionVersion: 1, lessonId: input.scope.lessonId,
      lessonVersionId: input.scope.lessonVersionId,
      questionId: ['gen', input.scope.lessonVersionId, input.generator, draft.variantKey].join('.'),
      primarySkill: input.primarySkill, skillTags: [], grammarTags: input.grammarTags ?? [],
      source: input.source, classification: draft.classification ?? input.classification, contentKey: '',
      visual: draft.visual ?? { kind: 'none' }, difficulty: draft.difficulty ?? 'easy',
      feedback: { correct: 'Well done.', retry: 'Try again.' }, status: 'draft', origin: input.origin ?? 'fixture',
    };
    return { ...q, contentKey: contentKey(q) };
  });
  return { ...validateBank(questions, context), considered: queue.length, poolSize: candidates.length,
    truncated: candidates.length > queue.length };
}
