import { cue, defaultSpeakingRates } from '../domain/audio';
import type { AudioManifestEntry } from '../domain/audio';
import type { Assignment, Template } from '../domain/assignments';
import type { Lesson } from '../domain/catalog';
import { studioColorIds } from '../domain/questions/colors';
import type { LearningColor } from '../domain/questions/colors';
import { contentKey } from '../domain/questions/keys';
import { generateQuestions } from '../domain/questions/generation';
import type { ExerciseType, Label, Question, Task, ValidationContext } from '../domain/questions/schema';
import { validateBank } from '../domain/questions/validation';
import { studioScenes } from './studio-scenes';

const id = 'little-artist-studio';
const version = 1;
const versionId = id + '.v' + version;
const documentId = 'lesson-03-colors';
const source = { documentId, slides: [1, 3, 5, 7, 9, 11, 13, 15, 17, 19, 21, 23, 25, 27] } as const;
const colorTag = (color: LearningColor) => 'color.' + color;
const at = (index: number) => studioColorIds[index % studioColorIds.length]!;
type Mark = NonNullable<Label['paint']>['mark'];
type SceneName = keyof typeof studioScenes;
export const studioSceneId = (scene: SceneName) => 'studio-scene.' + scene + '.v' + version;
const painted = (id: string, label: string, color: LearningColor, mark: Mark = 'swatch'): Label => ({ id, label, paint: { color, mark } });
const none = { kind: 'none' } as const;
const scene = (items: readonly Label[]) => ({ kind: 'scene', items }) as const;
const band = (start: number, size: number) => Array.from({ length: size }, (_, index) => at(start + index));
const words = (colors: readonly LearningColor[]): Label[] => colors.map((color, index) => ({ id: 'word-' + index, label: color }));
const swatches = (colors: readonly LearningColor[], mark: Mark = 'swatch') => colors.map((color, index) =>
  painted('tile-' + index, color, color, mark));
const palette = studioColorIds.map(color => painted(color, color, color));
const marks = ['star', 'circle', 'diamond', 'heart', 'square'] as const;
const shapes = ['paper star', 'paper circle', 'paper diamond', 'paper heart', 'paper square'] as const;
export const studioColors = studioColorIds.map((color, index) => ({
  id: colorTag(color), color, example: painted('example-' + color, shapes[index]!, color, marks[index]!),
  version, reviewStatus: 'in-review' as const, source: { documentId, slides: [1, 3, 17, 19] },
  word: cue('studio-word-' + color, color, 'word', version),
  answer: cue('studio-answer-' + color, "It's " + color + '.', 'sentence', version),
  preference: cue('studio-preference-' + color, 'I like ' + color + '.', 'sentence', version),
}));
export const studioColorQuestion = cue('studio-color-question', 'What color is it?', 'sentence', version);

const skills = ['recognition', 'listening', 'sorting', 'painting', 'matching', 'color-search', 'pattern'] as const;
export const studioLesson: Lesson = {
  id, slug: id, version, contentVersionId: versionId, order: 3, status: 'in-review', title: 'Little Artist Studio',
  summary: 'Pick up your brush, explore five colors and fill a gallery with paintings.',
  objectives: ['Recognize five colors', 'Match each color to its word', 'Read what to paint', 'Answer What color is it?'],
  vocabulary: studioColorIds.map(colorTag), grammar: ['color-question', 'color-preference'],
  exercise: { kinds: [], skillIds: skills }, theme: { layout: 'studio', skin: 'clay', motion: 'gentle' }, assets: [], activities: [],
};
type Spec = { [K in ExerciseType]: Pick<Question<K>, 'exerciseType' | 'task' | 'prompt' | 'visual' | 'audio'> }[ExerciseType];
function authored(key: string, colors: readonly LearningColor[], skill: typeof skills[number], slides: readonly number[], spec: Spec, grammar: string[] = []): Question {
  const q = { ...spec, schemaVersion: 1, questionId: id + '.' + key, questionVersion: version, lessonId: id, lessonVersionId: versionId,
    primarySkill: skill, skillTags: [skill], vocabularyTags: [...new Set(colors.map(colorTag))], grammarTags: grammar,
    source: { documentId, slides }, classification: spec.exerciseType === 'treasure-hunt' || spec.exerciseType === 'sorting-game' ? 'extension' : 'core',
    difficulty: colors.length > 2 ? 'medium' : 'easy', variantKey: key, contentKey: '', status: 'in-review', origin: 'curated',
    feedback: { correct: 'Lovely work, artist!', retry: 'Look carefully at the colors. You can try again.' },
  } as const;
  return { ...q, contentKey: contentKey(q) };
}
function choose(options: readonly Label[], color: LearningColor): Task<'choice'> {
  return { kind: 'choice', options, correctIds: options.filter(row => (row.paint?.color ?? row.label) === color).map(row => row.id), selection: 'single' };
}
function painting(name: SceneName, colors: readonly LearningColor[]) {
  const { regions } = studioScenes[name];
  const visual = { ...scene(regions.map(({ id, label }) => ({ id, label }))), sceneId: studioSceneId(name) };
  const targets = regions.slice(0, colors.length);
  const task = { kind: 'coloring', targetIds: targets.map(region => region.id), palette,
    colors: Object.fromEntries(targets.map((region, index) => [region.id, colors[index]!])) } satisfies Task<'coloring'>;
  return { visual, task, instruction: targets.map(({ label }, index) => 'Paint the ' + label + ' ' + colors[index] + '.').join(' ') };
}
const paintPlans: readonly (readonly [SceneName, readonly LearningColor[]])[] = [
  ['kite', ['yellow', 'purple']], ['flower', ['red', 'yellow']], ['butterfly', ['blue', 'purple']], ['balloon', ['red']],
  ['umbrella', ['green', 'yellow', 'green']], ['car', ['blue']], ['boat', ['purple', 'blue']], ['apple', ['red', 'green']],
  ['tree', ['green']], ['garden', ['yellow', 'green']], ['kite', ['blue']], ['flower', ['purple']], ['boat', ['yellow']],
  ['umbrella', ['red', 'blue', 'purple']], ['balloon', ['yellow']],
];
function sorting(index: number) {
  const colors = band(index, index < 5 ? 3 : 4);
  const items = colors.map((color, i) => painted('paper-' + i, 'Paper ' + (i + 1) + ' · ' + color, color, marks[(i + index) % marks.length]));
  const bins = colors.map(color => painted('basket-' + color, color + ' basket', color, 'basket'));
  return { colors, task: { kind: 'sorting', items, bins, destinations: Object.fromEntries(items.map(item =>
    [item.id, bins.find(bin => bin.paint!.color === item.paint!.color)!.id])) } satisfies Task<'sorting'> };
}
function detective(color: LearningColor, index: number) {
  const location = index < 5 ? 'Paint shelf' : 'Art table';
  const colors = [color, at(index + 2), at(index + 3), index < 5 ? at(index + 1) : color];
  const items = colors.map((paint, i) => painted('supply-' + i, shapes[(i + index) % shapes.length]!, paint, marks[(i + index) % marks.length]));
  const correctIds = items.filter(item => item.paint!.color === color).map(item => item.id);
  return { visual: { ...scene(items), groups: [{ label: location, itemIds: items.map(item => item.id) }] },
    task: { kind: 'objects', correctIds, count: correctIds.length } satisfies Task<'objects'>,
    instruction: correctIds.length === 1 ? 'Find the ' + color + ' paper shape.' : 'Find both ' + color + ' paper shapes.' };
}
function pairing(index: number, memory = false) {
  const colors = band(index, 3);
  const left = swatches(colors);
  const right = memory || index % 2 === 0 ? words(colors) : colors.map((color, i) => painted('object-' + i, shapes[i]!, color, marks[i]!));
  return { colors, task: { kind: 'pairing', left, right, pairs: Object.fromEntries(left.map((item, i) => [item.id, right[i]!.id])) } satisfies Task<'pairing'> };
}
const needAudio = (id: string) => ({ id, locale: 'en-US', required: true, modes: ['normal', 'slow'], replay: true, failure: 'skip' } as const);
export const studioQuestions: readonly Question[] = [
  ...paintPlans.map(([name, colors], index) => {
    const { visual, task, instruction } = painting(name, colors);
    return authored('paint-' + name + '-' + index, colors, 'painting', [9, 11, 23],
      { exerciseType: 'coloring-game', task, visual, prompt: { instruction }, audio: { ...needAudio('studio-paint-' + index), required: false, failure: 'show-prompt' } });
  }),
  ...Array.from({ length: 8 }, (_, index) => {
    const { colors, task } = sorting(index);
    return authored('sort-' + index, colors, 'sorting', [3, 15], { exerciseType: 'sorting-game', task, visual: none,
      prompt: { instruction: 'Put each paper shape in the basket with the same color.' } });
  }),
  ...Array.from({ length: 8 }, (_, index) => {
    const color = at(index), { visual, task, instruction } = detective(color, index);
    return authored('find-' + index, [color], 'color-search', [3, 17], { exerciseType: 'hidden-objects', task, visual, prompt: { instruction } });
  }),
  ...Array.from({ length: 10 }, (_, index) => {
    const color = at(index), visual = scene([painted('sample', 'Color sample', color, index < 5 ? 'swatch' : 'star')]);
    return authored('look-' + index, [color], 'recognition', [3, 5, 17], { exerciseType: 'look-and-choose', visual,
      task: choose(words(studioColorIds), color), prompt: { instruction: index < 5 ? 'What color is this paint?' : 'What color is the star?' } }, ['color-question']);
  }),
  ...Array.from({ length: 10 }, (_, index) => {
    const row = studioColors[index % studioColors.length]!, mark = index < 5 ? 'swatch' : 'circle';
    return authored('listen-' + index, [row.color], 'listening', [3], { exerciseType: 'listen-and-choose', visual: none,
      audio: needAudio(row.word.id), task: choose(swatches(studioColorIds, mark), row.color),
      prompt: { instruction: index < 5 ? 'Listen and choose a paint tile.' : 'Listen and choose a painted circle.' } });
  }),
  ...Array.from({ length: 8 }, (_, index) => {
    const color = at(index), row = studioColors[index % studioColors.length]!;
    return authored('balloon-' + index, [color], index < 5 ? 'recognition' : 'listening', [3, 17], { exerciseType: 'balloon-pop', visual: none,
      audio: index < 5 ? undefined : needAudio(row.word.id), task: choose(swatches(studioColorIds, 'balloon'), color),
      prompt: index < 5 ? { instruction: 'Read the color. Pop the matching balloon.', text: color } : { instruction: 'Listen. Pop the matching balloon.' } });
  }),
  ...studioColorIds.flatMap((_, index) => ([false, true] as const).map(memory => {
    const { colors, task } = pairing(index, memory);
    return authored((memory ? 'memory-' : 'pairs-') + index, colors, 'matching', [15, 17], {
      exerciseType: memory ? 'memory-cards' : 'matching-pairs', task, visual: none,
      prompt: { instruction: memory ? 'Flip two cards. Find the color and its word.' :
        task.right[0]?.paint ? 'Match the paint to a paper shape with the same color.' : 'Match each paint color to its word.' },
    });
  })),
  ...Array.from({ length: 7 }, (_, index) => {
    const color = at(index), mark = index < 5 ? 'balloon' : 'heart';
    return authored('sentence-' + index, [color], 'pattern', [5, 17, 27], { exerciseType: 'fill-in-the-blank',
      visual: scene([painted('sample', 'Color sample', color, mark)]), prompt: { instruction: 'What color is it?', text: "It's ___." },
      task: { kind: 'text', rule: 'case-insensitive', accepted: [color] } }, ['color-question']);
  }),
  ...Array.from({ length: 4 }, (_, index) => {
    const color = at(index), find = detective(color, index);
    const sort = sorting(index + 4), paint = painting(index % 2 ? 'flower' : 'kite', [at(index + 1), at(index + 2)]);
    return authored('gallery-' + index, [color, ...sort.colors, at(index + 1), at(index + 2)], 'painting', [11, 15, 17, 23], {
      exerciseType: 'treasure-hunt', visual: none, prompt: { instruction: 'Finish three art missions to open the gallery.' },
      task: { kind: 'sequence', steps: [
        { id: 'shelf', instruction: find.instruction, challenge: { ...find.task, visual: find.visual } },
        { id: 'table', instruction: 'Sort the paper by color.', challenge: sort.task },
        { id: 'easel', instruction: paint.instruction, challenge: { ...paint.task, visual: paint.visual } },
      ] },
    });
  }),
];
export const studioCues = [studioColorQuestion, ...studioColors.flatMap(row => [row.word, row.answer, row.preference]),
  ...paintPlans.map(([name, colors], index) => cue('studio-paint-' + index, painting(name, colors).instruction)),
  cue('studio-feedback', 'Lovely work, artist!')];
export const studioAudioManifest: readonly AudioManifestEntry[] = studioCues.map(row => ({
  ...row, voiceId: '', source: 'teacher-recording', speakingRate: { ...defaultSpeakingRates }, normalPath: null, slowPath: null,
  reviewStatus: 'draft', license: { name: '', reference: '', classroomUse: false },
}));
export const studioScope = {
  curriculumId: 'curriculum-fixture', lessonId: id, lessonVersionId: versionId, status: 'in-review', activityIds: [],
  exercises: [...new Set<ExerciseType>([...studioQuestions.map(row => row.exerciseType), 'read-and-find'])], skills, vocabulary: studioLesson.vocabulary,
  grammar: studioLesson.grammar, verifiedSources: [source],
} as const;
export const studioReviewContext: ValidationContext = { lessons: [studioScope], audioAssets: [],
  assets: (Object.keys(studioScenes) as SceneName[]).map(name => ({
    id: studioSceneId(name), approved: true, regions: studioScenes[name].regions.map(row => row.id),
  })),
};
export const studioQA = validateBank(studioQuestions, studioReviewContext);
const studioGeneration = [
  ['look-and-choose', 'recognition', 17], ['read-and-find', 'recognition', 19], ['listen-and-choose', 'listening', 3],
  ['matching-pairs', 'matching', 15], ['sorting-game', 'sorting', 15], ['coloring-game', 'painting', 11],
  ['hidden-objects', 'color-search', 17], ['fill-in-the-blank', 'pattern', 27], ['treasure-hunt', 'painting', 23],
] as const;
export const studioGenerationReport = studioGeneration.map(([exercise, primarySkill, slide]) => ({
  exercise, ...generateQuestions({ generator: 'color-activities', scope: studioScope, source: { documentId, slides: [slide] },
    primarySkill, classification: 'core', origin: 'generated',
    grammarTags: exercise === 'fill-in-the-blank' ? ['color-question'] : [],
    pools: { colors: studioColorIds, colorExercises: [exercise], paintBoards: (Object.keys(studioScenes) as SceneName[]).map(name => ({
      sceneId: studioSceneId(name), regions: studioScenes[name].regions,
    })) },
  }, studioReviewContext, versionId),
}));
export const studioSandboxScope = { ...studioScope, status: 'published' as const };
export const studioSandboxContext = { ...studioReviewContext, lessons: [studioSandboxScope] };
export const studioSandboxBank = studioQA.questions.map(row => ({ ...row, status: 'published' as const }));
export const studioLocalPracticeContext: ValidationContext = {
  ...studioSandboxContext,
  localSpeech: studioColors.map(({ word }) => ({ lessonVersionId: versionId, audioId: word.id, locale: word.locale })),
};
const localListening = validateBank(studioQuestions.filter(row => row.exerciseType === 'listen-and-choose'),
  studioLocalPracticeContext, 'lab').questions;
export const studioTemplate: Template = {
  id: 'studio-starter', version, title: 'Little Artist Studio starter', scope: { kind: 'lesson', id }, status: 'in-review',
  completion: 'flexible', allowRetakes: true, challenges: [
    { id: 'paint', exercise: 'coloring-game', count: 5 }, { id: 'detective', exercise: 'hidden-objects', count: 5 },
    { id: 'listening', exercise: 'listen-and-choose', count: 10 },
  ],
};
export const studioSample: Assignment = {
  ...studioTemplate, status: 'published', orgId: 'studio-review', classId: 'studio-review', createdAt: 0,
  createdBy: 'local-preview', lessonVersionIds: [versionId], bank: [...studioSandboxBank, ...localListening],
};
