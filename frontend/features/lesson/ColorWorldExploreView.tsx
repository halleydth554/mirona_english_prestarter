import { useEffect, useState } from 'react';
import { AudioControl } from '../../design/audio-button';
import type { AudioCue } from '../../domain/audio';
import type { Preferences } from '../../domain/learning';
import { studioColorIds } from '../../domain/questions/colors';
import type { LearningColor } from '../../domain/questions/colors';
import type { Label } from '../../domain/questions/schema';
import type { browserAudio } from '../../services/audio';
import { LabelArt } from '../exercises/primitives';
import { StudioExploreView } from './StudioExploreView';
import type { ColorCard } from './StudioExploreView';
import './color-world-review.css';

export type ColorWorldExploreContent = {
  cards: readonly ColorCard[];
  colorQuestion: AudioCue;
  preferenceQuestion: AudioCue;
  safari?: {
    pairs: readonly (readonly [LearningColor, LearningColor])[];
    appleQuestion: AudioCue;
    appleAnswers: readonly AudioCue[];
    phrase: string;
    phraseArt?: Label;
    seeQuestion: AudioCue;
    phraseCue: AudioCue;
    story: readonly {id: string; text: string; color: LearningColor; mark: NonNullable<Label['paint']>['mark']}[];
    storyCues: readonly AudioCue[];
  };
};

export function ColorWorldExploreView({ content, audio, preferences }: {
  content: ColorWorldExploreContent; audio: ReturnType<typeof browserAudio>; preferences: Preferences;
}) {
  const { safari } = content;
  const groups = safari ? ['All Colors', 'Colors I', 'Colors II'] : ['Six New Colors', 'Review Colors'];
  const [group, setGroup] = useState(groups[0]!);
  const [pair, setPair] = useState(0);
  const [page, setPage] = useState(0);
  useEffect(() => audio.stop, [audio]);
  const colors = safari?.pairs[pair];
  const story = safari?.story[page];
  const cards = group === 'All Colors' ? content.cards : content.cards.filter(row =>
    studioColorIds.some(color => color === row.color) === (group === 'Colors I' || group === 'Review Colors'));
  return <>
    <nav className="color-world-tabs" aria-label="Color groups">
      {groups.map(item => <button key={item} type="button" aria-pressed={group === item} onClick={() => {
        audio.stop(); setGroup(item);
      }}>{item}</button>)}
    </nav>
    <StudioExploreView key={group} audio={audio} preferences={preferences} cards={cards}
      preferenceQuestion={content.preferenceQuestion} colorQuestion={content.colorQuestion} />
    {safari && colors && story && <>
      <section className="studio-panel color-world-field" aria-labelledby="color-descriptions">
        <div>
          <h2 id="color-descriptions">One picture, two colors</h2>
          <p>What color is the apple?</p><p><strong>It's {colors[0]} and {colors[1]}.</strong></p>
          <div className="actions">
            <AudioControl cue={safari.appleQuestion} audio={audio} preferences={preferences} label="Listen to the apple question" />
            <AudioControl cue={safari.appleAnswers[pair]!}
              audio={audio} preferences={preferences} label="Listen to the two colors" />
            <button type="button" onClick={() => { audio.stop(); setPair((pair + 1) % safari.pairs.length); }}>Next picture</button>
          </div>
        </div>
        <LabelArt item={{ id: 'example-apple', label: 'Apple', paint: { color: colors[0], secondary: colors[1], mark: 'apple' } }} />
      </section>
      {safari.phraseArt && <section className="studio-panel color-world-field" aria-labelledby="safari-phrases">
        <div><h2 id="safari-phrases">Color and animal words</h2><p>{safari.seeQuestion.text}</p><p><strong>I see a {safari.phrase}.</strong></p>
          <AudioControl cue={safari.seeQuestion} audio={audio} preferences={preferences} label="Listen to the question" />
          <AudioControl cue={safari.phraseCue} audio={audio} preferences={preferences} label="Listen to the animal phrase" /></div>
        <LabelArt item={safari.phraseArt} />
      </section>}
      <section className="studio-panel color-world-field" aria-labelledby="safari-story">
        <div><h2 id="safari-story">Story Corner</h2><p>Milo’s Field Notes · {page + 1} of {safari.story.length}</p><p>{story.text}</p>
          <div className="actions">
            <AudioControl cue={safari.storyCues[page]!} audio={audio} preferences={preferences} />
            <button type="button" disabled={page === 0} onClick={() => { audio.stop(); setPage(page - 1); }}>Previous page</button>
            <button type="button" disabled={page === safari.story.length - 1} onClick={() => { audio.stop(); setPage(page + 1); }}>Next page</button>
          </div>
        </div>
        <LabelArt item={{ id: story.id, label: story.mark, paint: { mark: story.mark, color: story.color } }} />
      </section>
    </>}
  </>;
}
