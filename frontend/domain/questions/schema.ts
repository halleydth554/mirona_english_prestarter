import type { AudioSpeed } from '../audio';
import type { ReleaseStatus } from '../catalog';
import type { LearningColor } from './colors';

export const colorMarks = ['swatch', 'circle', 'star', 'square', 'diamond', 'triangle', 'heart', 'balloon', 'basket',
  'butterfly', 'flower', 'bird', 'fish', 'frog', 'jeep', 'apple', 'duck', 'cat', 'horse', 'dog', 'sheep'] as const;
export interface Label { id: string; label: string; paint?: { color: LearningColor; secondary?: LearningColor; mark: typeof colorMarks[number] } }
export interface ShapeLabel extends Label { shape: string }
export type TextRule = 'exact' | 'case-insensitive' | 'sentence';
export type Mapping = Readonly<Record<string, string>>;
type TextTask = { rule: TextRule; accepted: readonly string[]; slots?: number; letters?: readonly Label[] };
type OrderTask = { tokens: readonly Label[]; orders: readonly (readonly string[])[] };
type CountTask = { target: string; total: number };
export type StageChallenge = Task<'text' | 'ordering' | 'sorting'> |
  Task<'counting' | 'coloring' | 'objects'> & { visual: Extract<Visual, { kind: 'scene' }> };
export type Step = { id: string; instruction: string; title?: string } & (
  { options: readonly Label[]; correctIds: readonly string[]; challenge?: never } |
  { challenge: StageChallenge; options?: never; correctIds?: never }
);

export interface TaskMap {
  choice: { options: readonly Label[]; selection: 'single' | 'multiple'; correctIds: readonly string[] };
  text: TextTask;
  pairing: { left: readonly Label[]; right: readonly Label[]; pairs: Mapping };
  ordering: OrderTask;
  sorting: { items: readonly Label[]; bins: readonly Label[]; destinations: Mapping };
  counting: CountTask;
  coloring: { targetIds: readonly string[]; palette: readonly Label[]; colors: Mapping };
  objects: { correctIds: readonly string[]; count: number };
  placement: { slots: readonly ShapeLabel[]; pieces: readonly ShapeLabel[] };
  sequence: { steps: readonly Step[] };
}

export type Primitive = keyof TaskMap;
export type Task<P extends Primitive = Primitive> = { [K in P]: { kind: K } & TaskMap[K] }[P];

export const exerciseRegistry = {
  'look-and-choose': 'choice',
  'read-and-find': 'choice',
  'matching-pairs': 'pairing',
  'memory-cards': 'pairing',
  'listen-and-choose': 'choice',
  'balloon-pop': 'choice',
  'listen-and-count': 'counting',
  'listen-and-do': 'objects',
  'missing-letters': 'text',
  'unscramble-words': 'ordering',
  'fill-in-the-blank': 'text',
  'sentence-builder': 'ordering',
  'yes-or-no': 'choice',
  'find-the-mistake': 'choice',
  'coloring-game': 'coloring',
  'sorting-game': 'sorting',
  'hidden-objects': 'objects',
  'odd-one-out': 'choice',
  'build-something': 'placement',
  'treasure-hunt': 'sequence',
  'alphabet-ordering': 'ordering',
  'number-ordering': 'ordering',
  'count-and-match': 'counting',
} as const satisfies Record<string, Primitive>;

export type ExerciseType = keyof typeof exerciseRegistry;
export const exerciseTypes = Object.keys(exerciseRegistry) as ExerciseType[];
export const listeningExercises: readonly ExerciseType[] = ['listen-and-choose', 'listen-and-count', 'listen-and-do'];
export const difficulties = ['easy', 'medium', 'hard'] as const;
export type Difficulty = typeof difficulties[number];
export const classifications = ['core', 'review', 'extension'] as const;
export type Classification = typeof classifications[number];
export type Visual = { kind: 'none' } | { kind: 'asset'; assetId: string; alt: string } |
  { kind: 'scene'; sceneId?: string; items: readonly Label[]; groups?: readonly { label: string; itemIds: readonly string[] }[] };

export interface QuestionAudio {
  id: string;
  approvedAssetId?: string;
  locale: string;
  required: boolean;
  modes: readonly AudioSpeed[];
  replay: boolean;
  failure: 'skip' | 'show-prompt';
}

export interface CurriculumSource { documentId: string; slides: readonly number[] }
export interface QuestionFields {
  schemaVersion: 1;
  questionId: string;
  questionVersion: number;
  lessonId: string;
  lessonVersionId: string;
  activityId?: string;
  primarySkill: string;
  skillTags: readonly string[];
  difficulty: Difficulty;
  vocabularyTags: readonly string[];
  grammarTags: readonly string[];
  source: CurriculumSource;
  classification: Classification;
  contentKey: string;
  variantKey: string;
  prompt: { instruction: string; text?: string };
  visual: Visual;
  audio?: QuestionAudio;
  feedback: { correct: string; retry: string };
  hint?: string;
  status: ReleaseStatus;
  origin: 'fixture' | 'curated' | 'generated';
}

type QuestionVariants = {
  [K in ExerciseType]: QuestionFields & { exerciseType: K; task: Task<typeof exerciseRegistry[K]> }
}[ExerciseType];
export type Question<E extends ExerciseType = ExerciseType> = Extract<QuestionVariants, { exerciseType: E }>;

export interface LessonScope {
  curriculumId: string;
  lessonId: string;
  lessonVersionId: string;
  status?: ReleaseStatus;
  activityIds: readonly string[];
  exercises: readonly ExerciseType[];
  skills: readonly string[];
  vocabulary: readonly string[];
  grammar: readonly string[];
  verifiedSources: readonly CurriculumSource[];
  mixedReview?: readonly string[];
}

export interface ValidationContext {
  lessons: readonly LessonScope[];
  assets: readonly { id: string; approved: boolean; regions?: readonly string[] }[];
  audioAssets: readonly { id: string; audioId: string; locale: string; modes: readonly AudioSpeed[]; approved: boolean }[];
  localSpeech?: readonly { lessonVersionId: string; audioId: string; locale: string }[];
}
