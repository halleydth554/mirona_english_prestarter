import { useApprovedImage } from './approved-image';
import type { AudioCue } from '../../domain/audio';
import type { Lesson } from '../../domain/catalog';
import type { browserAudio } from '../../services/audio';
import type { Connection } from '../auth/client';
import { ExploreContent } from '../lesson/ExploreContent';
import { NumberExploreView } from '../lesson/NumberExploreView';
import type { NumberExploreContent } from '../lesson/NumberExploreView';
import { StudioExploreView } from '../lesson/StudioExploreView';
import type { ColorCard } from '../lesson/StudioExploreView';
import { ColorWorldExploreView } from '../lesson/ColorWorldExploreView';
import type { ColorWorldExploreContent } from '../lesson/ColorWorldExploreView';
import './published-explore.css';

export type ExploreLayout = {
  schema: 'mirona-explore-1';
  assets?: Readonly<Record<string, string>>;
} & (
  { kind: 'alphabet'; lesson: Lesson } |
  { kind: 'numbers'; content: NumberExploreContent } |
  { kind: 'studio'; cards: readonly ColorCard[]; colorQuestion: AudioCue } |
  { kind: 'color-world'; content: ColorWorldExploreContent }
);

const preferences = { speed: 'normal' as const, effects: true };

function ExploreImage({ connection, file, alt }: { connection: Connection; file: string; alt: string }) {
  const url = useApprovedImage(connection, file);
  return url ? <img className="explore-vocabulary" src={url} alt={alt} /> : null;
}

export default function PublishedExplore({ layout, connection, audio }: {
  layout: ExploreLayout; connection: Connection; audio: ReturnType<typeof browserAudio>;
}) {
  const crate = useApprovedImage(connection, layout.kind === 'numbers' ? layout.assets?.crate : undefined);
  switch (layout.kind) {
    case 'alphabet':
      return <div className="published-alphabet"><ExploreContent lesson={layout.lesson} audio={audio} preferences={preferences}
        renderArt={(id, alt) => {
          const file = layout.assets?.[id];
          return file ? <ExploreImage connection={connection} file={file} alt={alt} /> : undefined;
        }} /></div>;
    case 'numbers':
      return <NumberExploreView content={layout.content} crate={crate} audio={audio} preferences={preferences} />;
    case 'studio':
      return <StudioExploreView cards={layout.cards} colorQuestion={layout.colorQuestion} audio={audio} preferences={preferences} />;
    case 'color-world':
      return <ColorWorldExploreView content={layout.content} audio={audio} preferences={preferences} />;
  }
}
