import island from '../assets/alphabet-review/world.jpg';
import station from '../assets/number-review/station.svg';
import studio from '../assets/game/studio.svg';
import garden from '../assets/game/butterfly-garden.svg';
import safari from '../assets/game/rainbow-safari.svg';

export const reviewWorlds = [
  { slug: 'alphabet-island', title: 'Alphabet Island', detail: 'Letters A–Z', image: island },
  { slug: 'number-express', title: 'Number Express', detail: 'Numbers 1–20', image: station },
  { slug: 'little-artist-studio', title: 'Little Artist Studio', detail: 'Five colors', image: studio },
  { slug: 'butterfly-garden', title: 'Butterfly Garden', detail: 'Six new colors', image: garden },
  { slug: 'rainbow-safari', title: 'Rainbow Safari', detail: 'Review all eleven colors', image: safari },
] as const;
