import backdrop from '../assets/game/studio.svg';
import milo from '../assets/mascot/milo.svg';
import type { ExerciseTheme } from '../features/exercises/ExerciseGame';
import type { CollectionDefinition } from '../domain/practice-progress';
import { learningColors } from '../domain/questions/colors';
import type { LearningColor } from '../domain/questions/colors';
import { studioSceneId } from './little-artist-studio';
import { studioScenes } from './studio-scenes';

export const studioWorldArt = backdrop;
type SceneName = keyof typeof studioScenes;
const art = (name: SceneName, colors: readonly LearningColor[]) => {
  const scene = studioScenes[name];
  const regions = scene.regions.map((region, index) => '<path fill="' +
    learningColors[colors[index % colors.length]!] + '" d="' + region.path + '" />');
  return 'data:image/svg+xml,' + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 160 125"><rect width="160" height="125" fill="#fff3dc"/>' +
    '<g fill-rule="evenodd" stroke="#443543" stroke-width="2.5" stroke-linejoin="round">' + regions.join('') +
    '<path fill="none" d="' + scene.lines + '"/></g></svg>');
};
export const studioArtCollection: CollectionDefinition = {
  id: 'little-artist-studio', title: 'My Art Gallery',
  items: [
    { id: 'kite', title: 'Kite painting', mark: 'Kite', art: art('kite', ['yellow', 'purple']) },
    { id: 'bloom', title: 'Flower painting', mark: 'Bloom', art: art('flower', ['red', 'yellow']) },
    { id: 'moon', title: 'Night painting', mark: 'Moon', art: art('garden', ['yellow', 'blue']) },
    { id: 'apple', title: 'Red apple', mark: 'Apple', art: art('apple', ['red', 'green']) },
    { id: 'tree', title: 'Green tree', mark: 'Tree', art: art('tree', ['green']) },
    { id: 'wing', title: 'Purple butterfly', mark: 'Wing', art: art('butterfly', ['purple', 'purple']) },
    { id: 'balloon', title: 'Red balloon', mark: 'Balloon', art: art('balloon', ['red']) },
    { id: 'umbrella', title: 'Rainbow umbrella', mark: 'Umbrella', art: art('umbrella', ['red', 'yellow', 'blue']) },
    { id: 'boat', title: 'Blue sailboat', mark: 'Boat', art: art('boat', ['blue', 'purple']) },
    { id: 'milo', title: 'Milo’s masterpiece', mark: 'Milo', art: art('garden', ['yellow', 'green']) },
  ].map(item => ({ ...item, id: 'little-artist-studio:' + item.id })),
};
export const studioExerciseTheme: ExerciseTheme = {
  layout: 'studio', skin: 'clay', motion: 'gentle', concept: 'little-artist-studio', backdrop,
  mascot: { ready: { src: milo, alt: 'Milo' } },
  colors: { accent: '#793a67', surface: '#f7e8d6', panel: '#fffaf0' },
  paintings: Object.fromEntries((Object.keys(studioScenes) as SceneName[]).map(name => [studioSceneId(name), studioScenes[name]])),
  stageLabel: 'Mission', sequenceReward: { src: art('kite', ['yellow', 'purple']), alt: 'Art gallery opened' },
};
