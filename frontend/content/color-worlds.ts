import { cue, defaultSpeakingRates } from '../domain/audio';
import type { AudioCue, AudioManifestEntry } from '../domain/audio';
import type { Assignment, Template } from '../domain/assignments';
import type { Lesson } from '../domain/catalog';
import { gardenColorIds, learningColorIds, studioColorIds } from '../domain/questions/colors';
import type { LearningColor } from '../domain/questions/colors';
import { generateQuestions } from '../domain/questions/generation';
import { contentKey } from '../domain/questions/keys';
import type { ExerciseType, Label, LessonScope, Question, Task, ValidationContext, Visual } from '../domain/questions/schema';
import { validateBank } from '../domain/questions/validation';
import { colorWorldSceneId, colorWorldScenes } from './color-world-scenes';
import type { ColorWorldScene } from './color-world-scenes';
import { studioColorQuestion, studioColors, studioCues } from './little-artist-studio';

type Color = LearningColor;
type Mark = NonNullable<Label['paint']>['mark'];
type Scene = Extract<Visual, { kind: 'scene' }>;
type QuestionSpec = { [K in ExerciseType]: Pick<Question<K>, 'exerciseType' | 'task' | 'prompt' | 'visual' | 'audio'> }[ExerciseType];
const preferenceQuestion = cue('color-worlds-preference', 'What color do you like?', 'sentence');
export const safariSeeQuestion = cue('safari-see-question', 'What do you see?', 'sentence');
export const safariAppleQuestion = cue('safari-apple-question', 'What color is the apple?', 'sentence');
const tag = (color: Color) => 'color.' + color;
const none = { kind: 'none' } as const;
const paint = (id: string, color: Color, mark: Mark, label: string = mark): Label => ({ id, label, paint: { color, mark } });
const scene = (items: readonly Label[], label?: string): Scene => ({ kind: 'scene', items,
  ...(label ? { groups: [{ label, itemIds: items.map(item => item.id) }] } : {}) });
const words = (values: readonly string[]) => values.map((label, index): Label => ({ id: 'word-' + index, label }));
const choose = (options: readonly Label[], index = 0): Task<'choice'> => ({
  kind: 'choice', selection: 'single', options, correctIds: [options[index]!.id],
});
const order = (values: readonly string[], alternatives: readonly (readonly string[])[] = [values]): Task<'ordering'> => {
  const tokens = words(values);
  return { kind: 'ordering', tokens, orders: alternatives.map(alternative => {
    const unused = [...tokens];
    return alternative.map(label => {
      const index = unused.findIndex(token => token.label === label);
      return unused.splice(index, 1)[0]!.id;
    });
  }) };
};
const audioSpec = (row: AudioCue) => ({ id: row.id, locale: row.locale, required: true, modes: ['normal', 'slow'], replay: true, failure: 'skip' } as const);

const gardenColors = gardenColorIds.map(color => ({
  id: tag(color), color, example: paint('example-' + color, color, 'butterfly'),
  word: cue('garden-word-' + color, color, 'word'),
  answer: cue('garden-answer-' + color, "It's " + color + '.', 'sentence'),
  preference: cue('garden-preference-' + color, 'I like ' + color + '.', 'sentence'),
}));
const allCards = [...studioColors, ...gardenColors];
const cardFor = (color: Color) => allCards.find(row => row.color === color)!;
const gardenMarks = ['butterfly', 'flower', 'basket', 'heart'] as const;
const safariMarks = ['bird', 'fish', 'frog', 'jeep', 'duck', 'cat', 'horse', 'dog', 'sheep', 'apple'] as const;
const reviewGrammar = ['color-question', 'color-preference', 'color-noun', 'two-colors', 'i-see', 'reading-detail'];
const recognition = 'recognition', reading = 'reading', listening = 'listening', pattern = 'pattern';
const pairing = 'matching', drawing = 'painting', search = 'color-search', sorting = 'sorting', spelling = 'spelling';
const skills = [recognition, reading, listening, pattern, pairing, drawing, search, sorting, spelling];
const assetRows = Object.entries(colorWorldScenes).map(([name, board]) => ({
  id: colorWorldSceneId(name as ColorWorldScene), approved: true, regions: board.regions.map(region => region.id),
}));

const starters: Record<'garden' | 'safari', Template['challenges']> = {
  garden: [
    { id: 'catch', exercise: 'listen-and-choose', count: 10 },
    { id: 'paint', exercise: 'coloring-game', count: 5 },
    { id: 'flower', exercise: 'matching-pairs', count: 5 },
    { id: 'favorite', exercise: 'sentence-builder', count: 5, skill: pattern },
  ],
  safari: [
    { id: 'flash', exercise: 'look-and-choose', count: 10 },
    { id: 'listen', exercise: 'listen-and-choose', count: 10 },
    { id: 'paint', exercise: 'coloring-game', count: 5 },
    { id: 'sentences', exercise: 'sentence-builder', count: 5 },
    { id: 'detective', exercise: 'hidden-objects', count: 5 },
    { id: 'mixed', exercise: 'mixed-review', count: 15 },
  ],
};

export const safariStory = [
  { id: 'river', text: 'Milo stops by the river. A green frog jumps onto a rock.', color: 'green', mark: 'frog' },
  { id: 'camp', text: 'At camp, Milo spots a red bird beside the tent.', color: 'red', mark: 'bird' },
  { id: 'bridge', text: 'By the bridge, a blue fish swims under the leaves.', color: 'blue', mark: 'fish' },
] as const;
export const safariPairs = [['red', 'green'], ['blue', 'orange'], ['black', 'white'], ['purple', 'yellow'],
  ['pink', 'brown'], ['gray', 'red'], ['green', 'yellow'], ['white', 'blue']] as const;
export const safariAppleAnswers = safariPairs.map(([first, second], index) =>
  cue('safari-apple-answer-' + index, "It's " + first + ' and ' + second + '.', 'sentence'));
export const safariStoryCues = safariStory.map(page => cue('safari-story-' + page.id, page.text, 'sentence'));
export const safariPhrase = cue('safari-see-example', 'I see a red bird.', 'sentence');

function authorWorld(kind: 'garden' | 'safari') {
  const safari = kind === 'safari';
  const id = safari ? 'rainbow-safari' : 'butterfly-garden';
  const version = 1, versionId = id + '.v1';
  const title = safari ? 'Rainbow Safari' : 'Butterfly Garden';
  const documentId = safari ? 'lesson-05-colors' : 'lesson-04-colors';
  const vocabulary = learningColorIds.map(tag);
  const grammar = safari ? reviewGrammar : reviewGrammar.slice(0, 2);
  const colors: readonly Color[] = safari ? learningColorIds : gardenColorIds;
  const at = (index: number) => colors[index % colors.length]!;
  const marks: readonly Mark[] = safari ? safariMarks : gardenMarks;
  const forms = safari ? [18, 10, 12, 8, 18, 11, 12, 12, 11, 11, 14, 10, 10, 16, 8, 10, 6] :
    [11, 6, 8, 6, 12, 11, 4, 8, 0, 0, 8, 6, 0, 8, 4, 5, 3];
  const agenda = [
    'look-and-choose', 'read-and-find', 'matching-pairs', 'memory-cards', 'listen-and-choose', 'balloon-pop',
    'listen-and-do', 'fill-in-the-blank', 'missing-letters', 'unscramble-words', 'sentence-builder', 'yes-or-no',
    'find-the-mistake', 'coloring-game', 'sorting-game', 'hidden-objects', 'treasure-hunt',
  ] as const;
  const lessonsSource = [
    { documentId, slides: safari ? [1, 3, 4, 6, 7, 8, 11, 12, 13, 15, 17, 19, 21, 22, 23, 24, 25] : [1, 3, 5, 7, 9, 11, 13, 15, 17, 19, 21, 23, 25, 27] },
    { documentId: 'lesson-04-colors', slides: [5, 7, 25, 27] },
    { documentId: 'lesson-03-colors', slides: [3, 5, 7, 17, 27] },
  ];
  const cues: AudioCue[] = [preferenceQuestion, studioColorQuestion, ...studioCues.filter(row => allCards.some(card =>
    [card.word.id, card.answer.id, card.preference.id].includes(row.id))),
    ...gardenColors.flatMap(row => [row.word, row.answer, row.preference])];
  if (safari) cues.push(safariSeeQuestion, safariAppleQuestion, safariPhrase, ...safariAppleAnswers, ...safariStoryCues);
  const addCue = (key: string, text: string) => {
    const row = cue(id + '-' + key, text, 'sentence');
    cues.push(row);
    return row;
  };
  const questions: Question[] = [];
  const append = (key: string, skill: string, assessed: readonly Color[], notes: readonly string[], sourceSlides: readonly number[],
    spec: QuestionSpec, options: { extension?: boolean; sourceId?: string; difficulty?: Question['difficulty'] } = {}) => {
    const question = { ...spec, schemaVersion: 1, questionId: id + '.' + key, questionVersion: version, lessonId: id, lessonVersionId: versionId,
      primarySkill: skill, skillTags: [skill], difficulty: options.difficulty ?? 'easy', vocabularyTags: [...new Set(assessed.map(tag))],
      grammarTags: notes, source: { documentId: options.sourceId ?? documentId, slides: sourceSlides },
      classification: options.extension ? 'extension' : safari || assessed.every(color => studioColorIds.some(row => row === color)) ? 'review' : 'core',
      variantKey: key, contentKey: '', status: 'in-review', origin: 'curated',
      feedback: { correct: safari ? 'You found it, explorer!' : 'Lovely work in the garden!', retry: 'Take another look and try again.' },
    } as const;
    questions.push({ ...question, contentKey: contentKey(question) });
  };
  const boardNames: readonly ColorWorldScene[] = safari ? ['safari-bird', 'safari-jeep', 'safari-ball'] : ['garden-wings', 'garden-bloom'];
  const palette = colors.map(color => paint(color, color, 'swatch', color));
  const painting = (name: ColorWorldScene, target: readonly Color[], rightOnly = false) => {
    const regions = colorWorldScenes[name].regions;
    const active = rightOnly ? regions.slice(1, 2) : regions.slice(0, target.length);
    return {
      visual: { ...scene(regions.map(({ id, label }) => ({ id, label }))), sceneId: colorWorldSceneId(name) },
      task: { kind: 'coloring', targetIds: active.map(row => row.id), palette,
        colors: Object.fromEntries(active.map((row, i) => [row.id, target[i]!])) } satisfies Task<'coloring'>,
      instruction: active.map((row, i) => 'Paint the ' + row.label + ' ' + target[i] + '.').join(' '),
    };
  };
  const sort = (target: readonly Color[], offset: number) => {
    const items = target.map((color, i) => {
      const mark = marks[(offset + i) % marks.length]!;
      return paint('animal-' + i, color, mark, color + ' ' + mark);
    });
    const bins = target.map(color => paint('bin-' + color, color, 'basket', color + ' basket'));
    return { kind: 'sorting', items, bins, destinations: Object.fromEntries(items.map((item, i) => [item.id, bins[i]!.id])) } satisfies Task<'sorting'>;
  };
  const locate = (color: Color, other: Color, third: Color, index: number, multiple: boolean) => {
    const items = [color, other, third, multiple ? color : at(index + 3)].map((value, slot) =>
      paint('scene-' + slot, value, marks[(index + slot) % marks.length]!));
    const correctIds = items.filter(item => item.paint!.color === color).map(item => item.id);
    return { visual: scene(items, safari ? 'Safari clearing' : 'Pond path'),
      task: { kind: 'objects', correctIds, count: correctIds.length } satisfies Task<'objects'>,
      instruction: (multiple ? 'Find both ' : 'Find the ') + color + (multiple ? ' pictures.' : ' picture.') };
  };
  const pair = (target: readonly Color[], byWord: boolean, from: Mark) => {
    const left = target.map((color, i) => paint('left-' + i, color, from, color + ' ' + from));
    const right = byWord ? words(target) : target.map((color, i) => paint('right-' + i, color, safari ? 'fish' : 'flower', color + (safari ? ' fish' : ' flower')));
    return { kind: 'pairing', left, right, pairs: Object.fromEntries(left.map((row, i) => [row.id, right[i]!.id])) } satisfies Task<'pairing'>;
  };
  const chooseColors = (color: Color, others: readonly Color[], mark: Mark) =>
    choose([color, ...others].map((value, i) => paint('color-' + i, value, mark, value + ' ' + mark)));
  const definitions = [
    (i: number, color: Color, other: Color, third: Color) => {
      const mark = marks[(i + Math.floor(i / colors.length)) % marks.length]!;
      return { visual: scene([paint('subject', color, mark)]), prompt: { instruction: 'What color is it?' },
        task: choose(words([color, other, third])) };
    },
    (i: number, color: Color, other: Color, third: Color) => {
      const mark = marks[i % marks.length]!;
      return { visual: none, prompt: { instruction: 'Read and find the picture.', text: safari ? color + ' ' + mark : color },
        task: safari ? choose([paint('match', color, mark, color + ' ' + mark),
          paint('same-color', color, marks[(i + 1) % marks.length]!, color + ' ' + marks[(i + 1) % marks.length]!),
          paint('same-animal', other, mark, other + ' ' + mark)]) : chooseColors(color, [other, third], mark) };
    },
  ] as const;

  for (const [typeIndex, exerciseType] of agenda.entries()) for (let i = 0; i < forms[typeIndex]!; i++) {
    const color = at(i), other = at(i + 1), third = at(i + 2);
    const mark = marks[i % marks.length]!;
    const visual = scene([paint('subject', color, mark)]);
    const key = exerciseType + '-' + (i + 1);
    const core = safari ? [1, 3, 4] : [1, 3];
    const colors3 = [color, other, third];
    switch (exerciseType) {
      case 'look-and-choose': {
        const review = !safari && i >= colors.length;
        const target = review ? studioColorIds[i - colors.length]! : color;
        append(key, recognition, [target], ['color-question'], safari ? [6] : [27], {
          exerciseType, ...definitions[0](i, target, other, third),
        }, { sourceId: review ? 'lesson-03-colors' : documentId });
        break;
      }
      case 'read-and-find':
        append(key, reading, [color], safari ? ['color-noun'] : [], safari ? [17, 19] : [19], { exerciseType, ...definitions[1](i, color, other, third) });
        break;
      case 'matching-pairs':
      case 'memory-cards': {
        const memory = exerciseType === 'memory-cards';
        const byWord = memory ? i % 2 === 0 : safari && i % 3 === 2;
        const target = i < colors.length ? colors3 : [color, at(i + 2), at(i + 4)];
        const from = safari ? mark : i < colors.length ? 'butterfly' : 'basket';
        const task = pair(target, byWord, memory ? 'circle' : from);
        append(key, pairing, target, [], safari ? [7, 17] : [15, 19], { exerciseType, visual: none, task,
          prompt: { instruction: memory ? 'Turn over cards to find matching colors.' : byWord ?
            'Match each picture to its color word.' : safari ? 'Match each animal to a fish of the same color.' :
              'Match each picture to a flower of the same color.' } }, { difficulty: 'medium' });
        break;
      }
      case 'listen-and-choose': {
        const word = cardFor(color);
        const firstRound = i < colors.length;
        const preference = !safari && !firstRound && i % 2 === 0;
        const audio = firstRound ? word.word : safari ? addCue(key, 'I see a ' + color + ' ' + mark + '.') :
          preference ? word.preference : word.answer;
        const targetMark = !safari ? 'butterfly' : mark;
        append(key, listening, [color], firstRound ? [] : [safari ? 'i-see' : preference ? 'color-preference' : 'color-question'],
          firstRound ? core : safari ? [17, 21] : [7],
          { exerciseType, visual: none, audio: audioSpec(audio),
            task: chooseColors(color, [other, third], targetMark),
            prompt: { instruction: safari ? 'Listen and find the picture.' : preference ?
              'Listen to Milo. Tap the butterfly he likes.' : 'Listen and tap the butterfly.' } });
        break;
      }
      case 'balloon-pop': {
        const target = i < colors.length ? color : studioColorIds[(i - colors.length) % studioColorIds.length]!;
        const distractors = colors.filter(value => value !== target).slice(0, 2);
        append(key, recognition, [target], [], core, { exerciseType, visual: none, task: chooseColors(target, distractors, 'balloon'),
          prompt: { instruction: 'Read the word. Tap the matching balloon.', text: target } });
        break;
      }
      case 'listen-and-do': {
        const target = locate(color, other, third, i, i >= colors.length);
        append(key, listening, [color], [], core, { exerciseType, ...target,
          audio: audioSpec(addCue(key, target.instruction)), prompt: { instruction: 'Listen and touch the matching picture.' } });
        break;
      }
      case 'fill-in-the-blank': {
        const preference = i >= (safari ? 6 : 4);
        const speaker = i % 2 === 0 ? 'Milo' : 'Ada';
        append(key, pattern, [color], [preference ? 'color-preference' : 'color-question'], preference ? [7] : safari ? [6] : [27], {
          exerciseType, visual, prompt: preference ? { instruction: speaker + ' likes the color shown. Finish the line.', text: 'I like ___.' } :
            { instruction: 'What color is it?', text: "It's ___." },
          task: { kind: 'text', rule: 'case-insensitive', accepted: [color] },
        }, { sourceId: safari && preference ? 'lesson-04-colors' : documentId, difficulty: 'medium' });
        break;
      }
      case 'missing-letters':
      case 'unscramble-words': {
        const offset = i < colors.length ? 0 : 1;
        const letters = [...color];
        const missing = (i + offset) % letters.length;
        const isMissing = exerciseType === 'missing-letters';
        append(key, spelling, [color], [], [25], {
          exerciseType, visual, prompt: { instruction: isMissing ? 'Look at the picture. Choose the missing letter.' :
            'Look at the picture. Put the letters of its color in order.', text: isMissing ? letters.map((value, index) => index === missing ? '_' : value).join(' ') : undefined },
          task: isMissing ? { kind: 'text', rule: 'exact', accepted: [letters[missing]!],
            slots: 1, letters: words([...new Set([letters[missing]!, other[0]!, third[0]!])]) } : order(letters),
        } as QuestionSpec, { extension: true, sourceId: 'lesson-04-colors', difficulty: 'medium' });
        break;
      }
      case 'sentence-builder': {
        const paired = safari && i >= 10;
        const describe = safari && i >= 6 && !paired;
        const preferred = !paired && !describe && (!safari || i >= 3);
        const [first, second] = safariPairs[i - 10] ?? safariPairs[0];
        const tokens = paired ? ["It's", first, 'and', second] : describe ? ['I', 'see', 'a', color, mark] :
          preferred ? ['I', 'like', color] : ["It's", color];
        const picture = paired ? scene([{ id: 'two-color-apple', label: 'Apple with two colors',
          paint: { color: first, secondary: second, mark: 'apple' } }]) : visual;
        append(key, pattern, paired ? [first, second] : [color],
          paired ? ['two-colors'] : describe ? ['i-see', 'color-noun'] : [preferred ? 'color-preference' : 'color-question'],
          paired ? [6, 15] : describe ? [17, 21] : preferred ? [5, 7] : safari ? [6] : [27], {
            exerciseType, visual: picture,
            prompt: { instruction: paired ? 'Use both colors to finish the description.' : preferred ?
              'This is the color Milo likes. Put his words in order.' : 'Put the words in order to describe the picture.' },
            task: order(tokens, paired ? [tokens, ["It's", second, 'and', first]] : [tokens]),
          }, { sourceId: safari && preferred ? 'lesson-04-colors' : documentId, difficulty: 'medium' });
        break;
      }
      case 'yes-or-no': {
        const yes = i % 2 === 0;
        append(key, reading, [color], ['color-question'], safari ? [8, 11] : [21], { exerciseType, visual,
          prompt: { instruction: 'Does the sentence match the picture?', text: "It's " + (yes ? color : other) + '.' },
          task: choose(words(['Yes', 'No']), yes ? 0 : 1) });
        break;
      }
      case 'find-the-mistake': {
        append(key, reading, [color, other], ['color-noun'], [11, 13, 17], { exerciseType, visual,
          prompt: { instruction: 'One word gives the wrong color. Tap that word.' },
          task: choose(words(['a', other, mark]), 1) }, { difficulty: 'medium' });
        break;
      }
      case 'coloring-game': {
        const name = boardNames[i % boardNames.length]!;
        const picked = safari && i >= 11 ? safariPairs[i - 11]! : !safari && i === 6 ? ['black', 'white'] as const :
          [i >= colors.length ? at(i + 1) : color];
        const result = painting(name, picked, picked.length === 1 && i >= colors.length);
        append(key, drawing, picked, safari && picked.length > 1 ? ['two-colors'] : [], safari ? [6, 15] : [9, 11, 13, 23], {
          exerciseType, ...result, prompt: { instruction: result.instruction },
        }, { difficulty: picked.length > 1 ? 'medium' : 'easy' });
        break;
      }
      case 'sorting-game':
        append(key, sorting, colors3, [], safari ? [3, 4, 17] : [3, 15], { exerciseType, visual: none,
          prompt: { instruction: safari ? 'Put each animal or vehicle into the basket with its color.' : 'Move each garden picture to the basket with the same color.' },
          task: sort(colors3, i) }, { difficulty: 'medium' });
        break;
      case 'hidden-objects': {
        const target = locate(color, other, third, i, safari && i >= 6);
        append(key, search, [color], [], safari ? [11, 13, 17] : [9, 15], { exerciseType, ...target, prompt: { instruction: target.instruction } });
        break;
      }
      case 'treasure-hunt': {
        const target = locate(color, other, third, i, false);
        const board = painting(boardNames[i % boardNames.length]!, [other]);
        const recognitionStage = choose(words(colors3));
        const steps: Task<'sequence'>['steps'] = [
          { id: 'color-valley', title: safari ? 'Color Valley' : 'Pond Gate', instruction: 'Find the word ' + color + '.',
            options: recognitionStage.options, correctIds: recognitionStage.correctIds },
          { id: 'lookout', title: safari ? 'River Lookout' : 'Flower Path', instruction: target.instruction,
            challenge: { ...target.task, visual: target.visual } },
          ...(safari ? [{ id: 'grammar-forest', title: 'Grammar Forest', instruction: 'Milo likes ' + third + '. Put his sentence in order.',
            challenge: order(['I', 'like', third]) }] : []),
          { id: 'painting-camp', title: safari ? 'Painting Camp' : 'Butterfly Bed', instruction: board.instruction,
            challenge: { ...board.task, visual: board.visual } },
          ...(safari ? [{ id: 'review-mountain', title: 'Review Mountain', instruction: 'Sort the pictures by color.',
            challenge: sort(colors3, i) }] : []),
        ];
        append(key, search, safari ? colors3 : [color, other], safari ? ['color-preference'] : [], safari ? [3, 6, 17] : [9, 15], {
          exerciseType, visual: none, prompt: { instruction: safari ? 'Visit each station to reach the rainbow treasure.' : 'Follow the clues to open the butterfly garden.' },
          task: { kind: 'sequence', steps },
        }, { difficulty: 'hard' });
        break;
      }
    }
  }
  if (safari) safariStory.forEach((page, i) => {
    const other = at(i + 7);
    append('story-' + page.id, reading, [page.color], ['reading-detail'], [15], {
      exerciseType: 'look-and-choose', visual: none, prompt: { instruction: 'Read the field note. What color was the ' + page.mark + '?', text: page.text },
      task: choose(words([page.color, other, at(i + 8)])),
    }, { extension: true, difficulty: 'medium' });
  });
  const lesson: Lesson = {
    id, slug: id, version, contentVersionId: versionId, order: safari ? 5 : 4, status: 'in-review', title,
    summary: safari ? 'Follow the river, cross the forest and find the rainbow treasure in a review of all eleven colors.' :
      'Meet six new colors as Milo catches butterflies and matches them to the flowers by the pond.',
    vocabulary, grammar, objectives: safari ? ['Recognize all eleven colors', 'Describe one or two colors', 'Read color and animal phrases'] :
      ['Recognize six new colors', 'Ask what color it is', 'Ask and answer which color someone likes'],
    exercise: { kinds: [], skillIds: skills }, theme: { layout: 'studio', skin: 'forest', motion: 'gentle' }, assets: [], activities: [],
  };
  const scope: LessonScope = {
    curriculumId: 'curriculum-fixture', lessonId: id, lessonVersionId: versionId, status: 'in-review', activityIds: [],
    exercises: [...new Set(questions.map(row => row.exerciseType))], skills, vocabulary, grammar, verifiedSources: lessonsSource,
    mixedReview: safari ? [...vocabulary.map(key => 'vocabulary:' + key),
      ...grammar.filter(key => key !== 'reading-detail').map(key => 'grammar:' + key), 'skill:listening', 'skill:reading', 'skill:painting'] : undefined,
  };
  const labScope = { ...scope, status: 'published' as const };
  const labContext: ValidationContext = { lessons: [labScope], assets: assetRows, audioAssets: [] };
  const localContext: ValidationContext = { ...labContext, localSpeech: cues.map(row => ({ lessonVersionId: versionId, audioId: row.id, locale: row.locale })) };
  const checked = validateBank(questions, localContext, 'lab');
  const labBank = validateBank(questions, labContext).questions.map(row => ({ ...row, status: 'published' as const }));
  const template: Template = { id: id + '-starter', title: title + ' starter', scope: { kind: 'lesson', id }, status: 'in-review',
    version, completion: 'flexible', allowRetakes: true, challenges: starters[kind] };
  const sample: Assignment = { ...template, status: 'published', orgId: id + '-review', classId: id + '-review', createdAt: 0,
    createdBy: 'local-preview', lessonVersionIds: [versionId], bank: checked.questions.map(row => ({ ...row, status: 'published' as const })) };
  const manifest: AudioManifestEntry[] = [...new Map(cues.map(row => [row.id, row])).values()].map(row => ({
    ...row, source: 'teacher-recording', voiceId: '', speakingRate: { ...defaultSpeakingRates }, normalPath: null, slowPath: null,
    reviewStatus: 'draft', license: { name: '', reference: '', classroomUse: false },
  }));
  const generatorSpecs = [
    ['look-and-choose', recognition], ['read-and-find', reading], ['matching-pairs', pairing], ['sorting-game', sorting],
    ['hidden-objects', search], ['coloring-game', drawing], ['fill-in-the-blank', pattern], ['listen-and-choose', listening],
    ['treasure-hunt', search],
  ] as const;
  const seen = new Set(questions.map(row => row.contentKey));
  const generated = generatorSpecs.map(([exercise, primarySkill]) => {
    const batch = generateQuestions({ generator: 'color-activities', scope, source: { documentId, slides: safari ? [3, 4] : [3] },
      primarySkill, grammarTags: exercise === 'fill-in-the-blank' ? ['color-question'] : [], classification: safari ? 'review' : 'core',
      origin: 'generated', pools: { colors, colorExercises: [exercise], paintBoards: boardNames.map(name => ({
        sceneId: colorWorldSceneId(name), regions: colorWorldScenes[name].regions,
      })) },
    }, labContext, versionId);
    const unique = batch.questions.filter(row => {
      if (seen.has(row.contentKey)) return false;
      seen.add(row.contentKey);
      return true;
    });
    return { ...batch, exercise, questions: unique, overlaps: batch.questions.length - unique.length };
  });
  return { lesson, scope, labScope, labContext, localContext, labBank, sample, template, questions, checked, manifest, generated,
    cues, cards: allCards.map(row => ({ ...row, example: paint(row.example.id, row.color, safari ? 'bird' : 'butterfly'),
      source: { documentId: studioColorIds.some(color => color === row.color) ? 'lesson-03-colors' : 'lesson-04-colors', slides: [1, 3] },
      version, reviewStatus: 'in-review' as const })), preferenceQuestion, colorQuestion: studioColorQuestion };
}
export const butterflyGarden = authorWorld('garden');
export const rainbowSafari = authorWorld('safari');
export const colorWorlds = [butterflyGarden, rainbowSafari] as const;
export type ColorWorld = typeof colorWorlds[number];
export const colorWorldFor = (lessonId: string | undefined) => colorWorlds.find(world => world.lesson.id === lessonId);
export const colorWorldCue = (id: string) => colorWorlds.flatMap(world => world.cues).find(row => row.id === id);
