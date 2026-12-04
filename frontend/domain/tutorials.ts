import { cue } from './audio';
import { contentKey } from './questions/keys';
import { exerciseRegistry } from './questions/schema';
import type { ExerciseType, Label, Primitive, Question, Task, Visual } from './questions/schema';
import type { LearningColor } from './questions/colors';

export type TutorialVariant = 'default' | 'letter-case' | 'picture-word' | 'railway' | 'addition' | 'listening' |
  'studio' | 'studio-words' | 'studio-objects' | 'studio-listening';
export interface Tutorial {
  id: string;
  version: number;
  exercise: ExerciseType;
  variant: TutorialVariant;
  title: string;
  steps: readonly string[];
  audio: ReturnType<typeof cue>;
  demonstration: readonly [string, string];
  picture?: { object: string; groups: readonly number[] };
  colorDemo?: readonly [Label, Label];
  sample?: Question;
  input: readonly ['touch', 'keyboard'];
  status: 'in-review' | 'published';
}

const defaults = {
  'look-and-choose': ['Look and Choose', 'Look at the picture or number.', 'Tap your answer.'],
  'read-and-find': ['Read and Find', 'Read what is on the card.', 'Tap the matching answer.'],
  'matching-pairs': ['Matching Pairs', 'Tap a card, then tap its partner.', 'Check your matches.'],
  'memory-cards': ['Memory Cards', 'Flip two cards.', 'Find their matching partners.'],
  'listen-and-choose': ['Listen and Choose', 'Tap Play audio and listen.', 'Tap the answer you heard.'],
  'balloon-pop': ['Balloon Pop', 'Look at the clue.', 'Tap the matching balloon and check it.'],
  'listen-and-count': ['Listen and Count', 'Tap Play audio and listen.', 'Count the objects and check your answer.'],
  'listen-and-do': ['Listen and Do', 'Tap Play audio and listen.', 'Tap the objects you hear.'],
  'missing-letters': ['Missing Letters', 'Look for a gap.', 'Find the letter that belongs there.'],
  'unscramble-words': ['Unscramble Words', 'Look at the picture.', 'Tap the letters in the order that spells the word.'],
  'fill-in-the-blank': ['Fill in the Blank', 'Look for a gap.', 'Fill it with the missing answer.'],
  'sentence-builder': ['Sentence Builder', 'Read the words.', 'Tap the words in order.'],
  'yes-or-no': ['Yes or No', 'Look closely at the clue.', 'Choose Yes if it is right or No if it is wrong.'],
  'find-the-mistake': ['Find the Mistake', 'Read the clue.', 'Tap the part that needs to change.'],
  'coloring-game': ['Coloring Game', 'Choose a color.', 'Tap an area to color it.'],
  'sorting-game': ['Sorting Game', 'Tap an object.', 'Tap the group where it belongs.'],
  'hidden-objects': ['Hidden Objects', 'Look across the scene.', 'Tap the object named in the clue.'],
  'odd-one-out': ['Odd One Out', 'Compare the choices.', 'Tap the one that is different.'],
  'build-something': ['Build Something', 'Choose a piece.', 'Tap a slot where it fits.'],
  'treasure-hunt': ['Treasure Hunt', 'Solve a clue and check it.', 'Go to the next clue to find the treasure.'],
  'alphabet-ordering': ['Alphabet Ordering', 'Start with the earliest letter in the alphabet.', 'Tap the other letters in ABC order.'],
  'number-ordering': ['Number Ordering', 'Start with the smallest number.', 'Tap the other numbers in order.'],
  'count-and-match': ['Count and Match', 'Count the objects.', 'Choose the total and check.'],
} satisfies Record<ExerciseType, readonly [string, string, string]>;

const railway = {
  'matching-pairs': ['Ticket Match', 'Tap a number ticket, then tap its word.', 'Check the pairs.'],
  'memory-cards': ['Number Memory', 'Flip two cards.', 'Match a number to its word.'],
  'listen-and-choose': ['Find the Station', 'Tap Play audio to hear a number.', 'Choose the station with that number.'],
  'balloon-pop': ['Balloon Pop', 'Read the number word on the ticket.', 'Tap the matching balloon and check it.'],
  'count-and-match': ['Cargo Train', 'Count the objects in the cargo.', 'Choose the total and check.'],
  'number-ordering': ['Train Builder', 'Tap the carriage with the smallest number.', 'Tap the other carriages in order, then check.'],
  'treasure-hunt': ['Railway Treasure Hunt', 'Do the job at the first station.', 'Solve the other clues to reach the treasure.'],
} as const satisfies Partial<typeof defaults>;
const island = {
  'matching-pairs': ['Matching Pairs', 'Tap a big letter, then tap its little letter.', 'Check the pairs.'],
  'memory-cards': ['Memory Cards', 'Flip two cards.', 'Match a big letter to its little letter.'],
  'balloon-pop': ['Balloon Pop', 'Look at the big letter.', 'Tap the balloon with its little letter and check.'],
  'odd-one-out': ['Odd One Out', 'Look at the big and little letters.', 'Tap the only little letter.'],
} as const satisfies Partial<typeof defaults>;
const studio = {
  'coloring-game': ['Magic Paintbrush', 'Choose a paint color and tap the right part of the picture.', 'Paint all the parts in the clue, then check your picture.'],
  'sorting-game': ['Color Baskets', 'Tap a paper shape, then tap the basket with the same color.', 'Sort all the shapes, then check.'],
  'hidden-objects': ['Color Detective', 'Read the clue to see which color and how many shapes to find.', 'Tap those shapes, then check.'],
  'look-and-choose': ['Look and Choose', 'Look at the color in the picture.', 'Tap its word, then check.'],
  'listen-and-choose': ['Listen and Choose', 'Tap Play audio to hear a color.', 'Tap the paint with that color and check.'],
  'balloon-pop': ['Balloon Pop', 'Read the color word.', 'Tap the balloon with that color and check.'],
  'matching-pairs': ['Paint Pairs', 'Tap a paint color, then tap its word.', 'Match all the pairs and check.'],
  'memory-cards': ['Color Memory', 'Flip two cards.', 'Find the color and its word.'],
  'fill-in-the-blank': ['Finish the Sentence', 'Look at the color in the picture.', 'Type the color word to finish the sentence, then check.'],
  'treasure-hunt': ['Art Gallery Adventure', 'Find the colors and sort the paper.', 'Finish the picture to open the gallery.'],
} as const satisfies Partial<typeof defaults>;
const garden = {
  'listen-and-choose': ['Butterfly Catch', 'Play the audio to hear a color.', 'Tap the butterfly with that color, then check.'],
  'coloring-game': ['Paint the Butterfly', 'Choose a paint color.', 'Tap each part named in the clue, then check.'],
  'matching-pairs': ['Find My Flower', 'Tap a garden picture, then tap the flower with the same color.', 'Match the rest, then check.'],
  'hidden-objects': ['Garden Detective', 'Read the color in the clue.', 'Tap the matching picture, then check.'],
  'memory-cards': ['Butterfly Twins', 'Flip two cards.', 'Keep the pair when the colors match.'],
  'sentence-builder': ['Favorite Color', 'Look at the color Milo likes.', 'Tap his words in order, then check.'],
  'treasure-hunt': ['Garden Trail', 'Finish the clue at each garden stop.', 'Complete all the stops to open the garden.'],
} as const satisfies Partial<typeof defaults>;
const safari = {
  'look-and-choose': ['Safari Flash Quiz', 'Look at the picture or read the field note.', 'Tap your answer, then check.'],
  'listen-and-choose': ['Safari Listening', 'Play the audio to hear about a color.', 'Tap the matching picture, then check.'],
  'listen-and-do': ['Listen and Find', 'Play the clue.', 'Tap each picture you hear about, then check.'],
  'unscramble-words': ['Color Spelling', 'Look at the color.', 'Put its letters in order, then check.'],
  'sentence-builder': ['Grammar Forest', 'Look at the picture and read the clue.', 'Put the words in order, then check.'],
  'coloring-game': ['Paint the Safari', 'Choose your paint.', 'Tap the parts named in the clue, then check.'],
  'sorting-game': ['Animal Rescue', 'Tap a picture, then tap its matching color basket.', 'Sort all the pictures, then check.'],
  'hidden-objects': ['Rainbow Detective', 'Read the clue to see what color to find.', 'Tap all the matching pictures, then check.'],
  'treasure-hunt': ['Rainbow Treasure Hunt', 'Finish the activity at each safari station.', 'Complete all the stations to find the rainbow treasure.'],
} as const satisfies Partial<typeof defaults>;

type Demo = { task: Task; prompt: Question['prompt']; visual?: Visual };
const rows = (values: readonly string[], prefix = 'tile'): Label[] => values.map((label, i) => ({ id: prefix + '-' + i, label }));
const choose = (values: readonly string[]): Task<'choice'> => {
  const options = rows(values);
  return { kind: 'choice', selection: 'single', options, correctIds: [options[0]!.id] };
};
const sequence = (values: readonly string[]): Task<'ordering'> => {
  const tokens = rows(values);
  return { kind: 'ordering', tokens, orders: [tokens.map(item => item.id)] };
};
const practiceCargo = { kind: 'scene', items: rows(['crate', 'crate', 'crate']) } as const;
const markCount = { kind: 'counting', total: 3, target: 'crate' } as const;
const samples = {
  'matching-pairs': 'pairing', 'memory-cards': 'pairing', 'alphabet-ordering': 'ordering', 'number-ordering': 'ordering', 'count-and-match': 'counting',
  'balloon-pop': 'choice', 'missing-letters': 'text', 'unscramble-words': 'ordering', 'treasure-hunt': 'sequence',
} as const satisfies Partial<typeof exerciseRegistry>;
const studioSampleKinds = ['coloring-game', 'sorting-game', 'hidden-objects'] as const;
const studioArt = (id: string, label: string, color: LearningColor, mark: NonNullable<Label['paint']>['mark']): Label =>
  ({ id, label, paint: { color, mark } });

function studioDemo(type: ExerciseType, variant: TutorialVariant): Demo | undefined {
  const colors = [studioArt('teaching-green', 'green', 'green', 'swatch'), studioArt('teaching-blue', 'blue', 'blue', 'swatch')];
  const objects = [studioArt('teaching-star', 'paper star', 'green', 'star'), studioArt('teaching-heart', 'paper heart', 'blue', 'heart')];
  const visual = { kind: 'scene', items: objects } as const;
  const bins = [studioArt('teaching-basket-green', 'green basket', 'green', 'basket'), studioArt('teaching-basket-blue', 'blue basket', 'blue', 'basket')];
  const sort: Task<'sorting'> = { kind: 'sorting', items: objects, bins, destinations: {
    'teaching-star': 'teaching-basket-green', 'teaching-heart': 'teaching-basket-blue',
  } };
  const find: Task<'objects'> = { kind: 'objects', count: 1, correctIds: ['teaching-star'] };
  switch (type) {
    case 'sentence-builder': return { prompt: { instruction: 'Put Milo’s practice sentence in order.' },
      task: sequence(['I', 'like', 'blue']) };
    case 'coloring-game': return { prompt: { instruction: 'Paint the practice moon blue.' },
      visual: { kind: 'scene', items: [{ id: 'practice-moon', label: 'moon' }] },
      task: { kind: 'coloring', targetIds: ['practice-moon'], palette: colors, colors: { 'practice-moon': 'teaching-blue' } } };
    case 'sorting-game': return { prompt: { instruction: 'Sort the practice shapes.' }, task: sort };
    case 'hidden-objects': return { prompt: { instruction: 'Find the green paper shape.' }, visual, task: find };
    case 'treasure-hunt': return { prompt: { instruction: 'Try two gallery missions.' }, task: { kind: 'sequence', steps: [
      { id: 'find', instruction: 'Find the green paper shape.', challenge: { ...find, visual } },
      { id: 'sort', instruction: 'Sort the practice shapes.', challenge: sort },
    ] } };
    case 'matching-pairs': case 'memory-cards': {
      const right = variant === 'studio-objects' ? objects : rows(['green', 'blue'], 'name');
      return { prompt: { instruction: variant === 'studio-objects' ? 'Match the shapes by color.' : 'Match each color to its word.' },
        task: { kind: 'pairing', left: colors, right, pairs: { [colors[0]!.id]: right[0]!.id, [colors[1]!.id]: right[1]!.id } } };
    }
    case 'balloon-pop': {
      if (variant === 'studio-listening') return undefined;
      const options = colors.map(item => ({ ...item, paint: { ...item.paint!, mark: 'balloon' as const } }));
      return { prompt: { instruction: 'Pop the practice balloon.', text: 'green' },
        task: { kind: 'choice', options, correctIds: [options[0]!.id], selection: 'single' } };
    }
    default: return undefined;
  }
}

function demo(type: ExerciseType, variant: TutorialVariant, isIsland: boolean): Demo | undefined {
  const isRailway = variant === 'railway';
  const kind: Primitive | undefined = (samples as Partial<Record<ExerciseType, Primitive>>)[type];
  switch (kind) {
    case 'pairing': {
      const left = rows(isRailway ? ['2', '9'] : ['A', 'Z'], 'a');
      const right = rows(isRailway ? ['two', 'nine'] : isIsland ? ['a', 'z'] : ['apple', 'zoo'], 'b');
      return { prompt: { instruction: 'Match the practice cards.' },
        task: { kind, left, right, pairs: { [left[0]!.id]: right[0]!.id, [left[1]!.id]: right[1]!.id } } };
    }
    case 'ordering': return { prompt: { instruction: 'Put the practice tiles in order.' },
      task: sequence(isRailway ? ['1', '3', '5'] : type === 'unscramble-words' ? ['t', 'o', 'y'] : ['A', 'D', 'H']) };
    case 'counting': return { prompt: { instruction: 'Count the practice cargo.' }, task: markCount, visual: practiceCargo };
    case 'choice': return isRailway ? { prompt: { instruction: 'Pop the matching balloon.', text: 'one' }, task: choose(['1', '4', '8']) } :
      { prompt: { instruction: 'Pop the little letter.', text: 'A' }, task: choose(['a', 'q', 'b']) };
    case 'text': return { prompt: { instruction: 'Find the missing letter.', text: 'X · ___ · Z' },
      task: { kind, rule: 'exact', accepted: ['Y'], letters: rows(['Y', 'A', 'L']), slots: 1 } };
    case 'sequence': {
      const first = choose(isRailway ? ['9', '3', '7'] : ['z', 'q', 'g']);
      return { prompt: { instruction: 'Try two practice clues.' }, task: { kind, steps: [
        { id: 'start', instruction: isRailway ? 'Find the ticket for nine.' : 'Find the little Z.', options: first.options, correctIds: first.correctIds },
        { id: 'finish', instruction: 'Put the practice tiles in order.', challenge: sequence(isRailway ? ['2', '5', '8'] : ['C', 'F', 'J']) },
      ] } };
    }
    default: return undefined;
  }
}

export function resolveTutorial(exercise: ExerciseType | 'mixed-review', concept?: string, question?: Question): Tutorial {
  if (exercise === 'mixed-review') {
    const id = 'tutorial.mixed-review';
    const steps = ['Try a different activity at each stop.', 'Read the short instruction, or open How to Play if you need help.'];
    return { id, version: 1, exercise: 'treasure-hunt', variant: 'default', title: 'Mixed Review', steps,
      audio: cue(id, steps.join(' ')), demonstration: ['Try a color activity', 'Go to the next activity'],
      input: ['touch', 'keyboard'], status: 'in-review' };
  }
  const isRailway = concept === 'number-express';
  const isIsland = concept === 'alphabet-island';
  const isStudio = !import.meta.env.PROD && concept === 'little-artist-studio';
  const colorWorld = !import.meta.env.PROD && (concept === 'butterfly-garden' || concept === 'rainbow-safari');
  const variant: TutorialVariant = isStudio
    ? (question?.audio?.required || exercise === 'listen-and-choose') ? 'studio-listening'
      : exercise === 'matching-pairs' && question?.task.kind === 'pairing'
        ? question.task.right[0]?.paint ? 'studio-objects' : 'studio-words' : 'studio'
    : isRailway
    ? question?.primarySkill === 'addition' ? 'addition' : 'railway'
    : isIsland && exercise === 'read-and-find' && question?.visual.kind === 'asset' ? 'picture-word'
      : isIsland && exercise === 'read-and-find' ? 'letter-case' : question?.audio?.required ? 'listening' : 'default';
  const overrides = isRailway ? railway : isIsland ? island : isStudio ? studio :
    colorWorld ? (concept === 'butterfly-garden' ? garden : safari) : {};
  const [title, a, b] = variant === 'studio-objects' ? ['Paint Pairs', 'Tap a paint color, then tap a paper shape with that color.', 'Match each pair and check.'] :
    variant === 'studio-listening' && exercise === 'balloon-pop' ? ['Balloon Pop', 'Tap Play audio to hear a color.', 'Tap the balloon with that color, then check.'] :
    variant === 'addition' ? ['Addition Train', 'Count the first load and the second load.', 'Add them together and fill the gap.'] :
    variant === 'picture-word' ? ['Read and Find', 'Look at the picture.', 'Choose the word that names it.'] :
      variant === 'letter-case' ? ['Read and Find', 'Look at the big letter.', 'Find its little letter.'] :
        (overrides as Partial<typeof defaults>)[exercise] ?? defaults[exercise];
  const id = ['tutorial', isRailway || isIsland || isStudio || colorWorld ? concept : 'shared', exercise, variant].join('.');
  const example = colorWorld ? (question?.audio?.required ? undefined : studioDemo(exercise, 'studio') ?? demo(exercise, variant, false)) :
    isStudio ? studioDemo(exercise, variant) : demo(exercise, variant, isIsland);
  const sample: Question | undefined = example && (() => {
    const q = {
      schemaVersion: 1, questionId: id + '.sample', questionVersion: 1, lessonId: 'tutorial', lessonVersionId: 'tutorial.v1', exerciseType: exercise,
      primarySkill: 'tutorial', skillTags: [], difficulty: 'easy', vocabularyTags: [], grammarTags: [], source: { documentId: 'tutorial', slides: [] },
      classification: 'extension', variantKey: 'sample', prompt: example.prompt, visual: example.visual ?? { kind: 'none' },
      task: example.task, feedback: { correct: 'You did it!', retry: 'Give it another try.' }, status: 'in-review', origin: 'fixture', contentKey: '',
    } as Question;
    return { ...q, contentKey: contentKey(q) };
  })();
  const demonstration: readonly [string, string] = colorWorld ? [a, b] :
    isStudio ? studioDemonstration(exercise, variant) : tutorialPicture(exercise, variant, isIsland);
  const colorDemo: Tutorial['colorDemo'] = isStudio || colorWorld ? [
    studioArt('demo-pot', 'Blue paint', 'blue', 'swatch'),
    studioArt('demo-art', 'Blue picture', 'blue', exercise === 'sorting-game' ? 'basket' : exercise === 'balloon-pop' ? 'balloon' :
      colorWorld ? concept === 'butterfly-garden' ? 'butterfly' : 'bird' : 'star'),
  ] : undefined;
  const picture = variant === 'addition' ? { object: 'crate', groups: [2, 3] } :
    exercise === 'count-and-match' || exercise === 'listen-and-count' ? { object: 'crate', groups: [3] } :
      variant === 'picture-word' ? { object: 'hat', groups: [1] } :
        isIsland && exercise === 'look-and-choose' ? { object: 'ball', groups: [1] } : undefined;
  return { id, version: 1, exercise, variant, title, steps: [a, b], audio: cue(id, a + ' ' + b), demonstration,
    picture, colorDemo, sample, input: ['touch', 'keyboard'], status: 'in-review' };
}

function studioDemonstration(exercise: ExerciseType, variant: TutorialVariant): readonly [string, string] {
  switch (exercise) {
    case 'coloring-game': return ['Choose blue paint', 'Paint the picture and check'];
    case 'sorting-game': return ['Tap the blue paper', 'Tap the blue basket'];
    case 'hidden-objects': return ['Read the color in the clue', 'Tap the matching shape'];
    case 'listen-and-choose': return ['Play the recording', 'Choose the color you hear'];
    case 'balloon-pop': return [variant === 'studio-listening' ? 'Play the recording' : 'Read the color', 'Pop the balloon'];
    case 'matching-pairs': return ['Tap the blue tile', variant === 'studio-objects' ? 'Tap a blue shape' : 'Match the word blue'];
    case 'memory-cards': return ['Flip a paint tile', 'Find the word blue'];
    case 'fill-in-the-blank': return ['Look at the blue shape', 'Type blue to finish'];
    case 'treasure-hunt': return ['Find, sort and paint', 'Open the gallery'];
    default: return ['Look at the blue shape', 'Choose blue'];
  }
}

function tutorialPicture(exercise: ExerciseType, variant: TutorialVariant, isIsland: boolean): readonly [string, string] {
  switch (exercise) {
    case 'number-ordering': return ['5   1   3', '1   3   5'];
    case 'alphabet-ordering': return ['D   H   A', 'A   D   H'];
    case 'memory-cards': return ['▣   ▣', variant === 'railway' ? '2   two' : 'A   a'];
    case 'matching-pairs': return variant === 'railway' ? ['2   nine', '2  →  two'] : isIsland ? ['A   z', 'A  →  a'] : ['A   zoo', 'A  →  apple'];
    case 'count-and-match': return ['■ ■ ■', '3'];
    case 'listen-and-count': return ['Listen   ♪', '■ ■ ■   →   3'];
    case 'listen-and-choose': return ['Listen   ♪', variant === 'railway' ? 'Station 7' : 'M'];
    case 'balloon-pop': return variant === 'railway' ? ['one', '1'] : isIsland ? ['A', 'a'] : ['B', 'B'];
    case 'missing-letters': return ['X   __   Z', 'X   Y   Z'];
    case 'fill-in-the-blank': return variant === 'addition' ? ['2 + 3 = __', '2 + 3 = 5'] : ['2   __   4', '2   3   4'];
    case 'unscramble-words': return ['o   y   t', 't   o   y'];
    case 'read-and-find': return variant === 'railway' ? ['seven', '7'] : variant === 'letter-case' ? ['A', 'a'] : ['Picture of a hat', 'hat'];
    case 'look-and-choose': return variant === 'railway' ? ['7', 'seven'] : ['Picture of a ball', 'ball'];
    case 'hidden-objects': return ['Find the star', '☆   ○   △'];
    case 'odd-one-out': return isIsland ? ['A   z   B', 'z'] : ['○   △   ○', '△'];
    case 'yes-or-no': return ['3   three', 'Yes'];
    case 'treasure-hunt': return variant === 'railway' ? ['Cargo station', 'Ticket station'] : ['First clue', 'Next clue'];
    default: return ['Tap to choose', 'Check your answer'];
  }
}

export function validateTutorial(tutorial: Tutorial, exercise: ExerciseType, requirePublished = false) {
  const errors: string[] = [];
  if (tutorial.exercise !== exercise || !exerciseRegistry[exercise]) errors.push('Invalid exercise reference');
  if (!tutorial.id || !Number.isInteger(tutorial.version) || tutorial.version < 1) errors.push('Invalid identity');
  if (!tutorial.title.trim() || !tutorial.steps.length || tutorial.steps.length > 3 || tutorial.steps.some(step => !step.trim()))
    errors.push('Missing instructions');
  if (tutorial.audio.id !== tutorial.id || tutorial.audio.text !== tutorial.steps.join(' ') ||
    tutorial.audio.contentVersion !== tutorial.version || tutorial.audio.locale !== 'en-US') errors.push('Invalid audio cue');
  if (tutorial.demonstration.length !== 2 || tutorial.demonstration.some(step => !step.trim())) errors.push('Missing demonstration');
  if (tutorial.picture && (!/^[a-z-]+$/.test(tutorial.picture.object) || !tutorial.picture.groups.length ||
    tutorial.picture.groups.some(count => !Number.isInteger(count) || count < 1 || count > 5))) errors.push('Invalid illustration');
  if (!tutorial.input.includes('touch') || !tutorial.input.includes('keyboard')) errors.push('Unsupported input method');
  const sampleRequired = (samples as Partial<Record<ExerciseType, Primitive>>)[exercise] && tutorial.variant !== 'studio-listening' ||
    tutorial.variant === 'studio' && studioSampleKinds.some(kind => kind === exercise);
  if (sampleRequired && (!tutorial.sample ||
    tutorial.sample.exerciseType !== exercise || tutorial.sample.task.kind !== exerciseRegistry[exercise] ||
    tutorial.sample.lessonId !== 'tutorial' || tutorial.sample.audio?.required)) errors.push('Incompatible practice sample');
  const warnings = tutorial.status !== 'published' ? ['Teacher review pending'] : [];
  return { errors: requirePublished ? [...errors, ...warnings] : errors, warnings };
}
