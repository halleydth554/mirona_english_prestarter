import { alphabetCards, islandWorld } from './alphabet-island';
import type { ExerciseTheme } from '../features/exercises/ExerciseGame';
import milo from '../assets/mascot/milo.svg';

const files = import.meta.glob<string>('../assets/alphabet-review/*.jpg', { eager: true, import: 'default', query: '?url' });
const art = Object.fromEntries(alphabetCards.map(card => [card.asset.id, files['../assets/alphabet-review/' + card.word + '.jpg']]));
art[islandWorld.id] = files['../assets/alphabet-review/world.jpg'];
export const reviewArt = (id: string) => art[id];
export const islandExerciseTheme: ExerciseTheme = {
  layout: 'trail', skin: 'forest', motion: 'gentle', concept: 'alphabet-island',
  backdrop: reviewArt(islandWorld.id),
  colors: { accent: '#165d50', surface: '#e9f6e7', panel: '#fff9ea' },
  mascot: { ready: { src: milo, alt: '' }, completed: { src: milo, alt: '' } },
  objects: Object.fromEntries(alphabetCards.flatMap(card => {
    const url = reviewArt(card.asset.id);
    return url ? [[card.word, url]] : [];
  })),
};
