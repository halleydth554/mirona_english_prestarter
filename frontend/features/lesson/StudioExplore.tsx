import { studioColorQuestion, studioColors } from '../../content/little-artist-studio';
import { StudioExploreView } from './StudioExploreView';
import type { ComponentProps } from 'react';

type Props = Omit<ComponentProps<typeof StudioExploreView>, 'cards' | 'colorQuestion'> &
  Partial<Pick<ComponentProps<typeof StudioExploreView>, 'cards'>>;

export function StudioExplore({ cards = studioColors, ...props }: Props) {
  return <StudioExploreView {...props} cards={cards} colorQuestion={studioColorQuestion} />;
}
