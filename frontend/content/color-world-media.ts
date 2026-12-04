import garden from '../assets/game/butterfly-garden.svg';
import safari from '../assets/game/rainbow-safari.svg';
import milo from '../assets/mascot/milo.svg';
import type { ExerciseTheme } from '../features/exercises/ExerciseGame';
import { colorWorldSceneId, colorWorldScenes } from './color-world-scenes';
import type { ColorWorldScene } from './color-world-scenes';

const paintings = Object.fromEntries(Object.entries(colorWorldScenes).map(([name, board]) =>
  [colorWorldSceneId(name as ColorWorldScene), board]));

export const colorWorldThemes: Readonly<Record<string, ExerciseTheme>> = {
  'butterfly-garden': {
    concept: 'butterfly-garden', layout: 'studio', skin: 'forest', motion: 'gentle', backdrop: garden, paintings,
    colors: { accent: '#296150', surface: '#e9f1dc', panel: '#fffdf2' }, mascot: { ready: { src: milo, alt: 'Milo the Garden Explorer' } },
    stageLabel: 'Garden stop', sequenceReward: { src: garden, alt: 'The butterfly garden is open' },
  },
  'rainbow-safari': {
    concept: 'rainbow-safari', layout: 'trail', skin: 'forest', motion: 'gentle', backdrop: safari, paintings,
    colors: { accent: '#79482a', surface: '#f9ecd2', panel: '#fffdf4' }, mascot: { ready: { src: milo, alt: 'Milo the Safari Explorer' } },
    stageLabel: 'Safari station', sequenceReward: { src: safari, alt: 'You reached the rainbow treasure' },
  },
};
