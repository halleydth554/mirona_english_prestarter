import station from '../assets/number-review/station.svg';
import crate from '../assets/number-review/cargo.svg';
import apple from '../assets/number-review/apple.svg';
import locomotive from '../assets/number-review/locomotive.svg';
import treasure from '../assets/number-review/treasure.svg';
import { assets } from './assets';
import type { ExerciseTheme } from '../features/exercises/ExerciseGame';

export const numberArt = { station, crate, apple, locomotive };
export const numberExerciseTheme: ExerciseTheme = {
  concept: 'number-express', layout: 'trail', skin: 'blueprint', motion: 'gentle', backdrop: station,
  mascot: assets.milo ? { ready: { src: assets.milo.url, alt: 'Milo' } } : undefined,
  leadPiece: { src: locomotive, alt: 'Locomotive at the front of the train' },
  sequenceReward: { src: treasure, alt: 'Railway treasure found' }, stageLabel: 'Station', countRange: [1, 20],
  colors: { accent: '#315477', surface: '#ecf2e7', panel: '#fff8e6' }, objects: { crate, apple },
};
