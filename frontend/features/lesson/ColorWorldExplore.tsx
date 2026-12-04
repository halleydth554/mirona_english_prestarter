import { useEffect, useState } from 'react';
import { safariAppleAnswers, safariAppleQuestion, safariPairs, safariPhrase, safariSeeQuestion, safariStory, safariStoryCues } from '../../content/color-worlds';
import type { ColorWorld } from '../../content/color-worlds';
import { AudioControl } from '../../design/audio-button';
import type { Preferences } from '../../domain/learning';
import { studioColorIds } from '../../domain/questions/colors';
import type { browserAudio } from '../../services/audio';
import { LabelArt } from '../exercises/primitives';
import { StudioExplore } from './StudioExplore';

export function ColorWorldExplore({ world, audio, preferences }: {
  world: ColorWorld; audio: ReturnType<typeof browserAudio>; preferences: Preferences;
}) {
  const safari = world.lesson.slug === 'rainbow-safari';
  const groups = safari ? ['All Colors', 'Colors I', 'Colors II'] : ['Six New Colors', 'Review Colors'];
  const [group, setGroup] = useState(groups[0]!);
  const [pair, setPair] = useState(0);
  const [page, setPage] = useState(0);
  useEffect(() => audio.stop, [audio]);
  const [first, second] = safariPairs[pair]!;
  const story = safariStory[page]!;
  const cards = group === 'All Colors' ? world.cards : world.cards.filter(row =>
    studioColorIds.some(color => color === row.color) === (group === 'Colors I' || group === 'Review Colors'));
  const example = world.questions.find(row => row.exerciseType === 'read-and-find' && row.task.kind === 'choice');
  const phrase = example?.prompt.text ?? '';
  return <>
    <nav className="color-world-tabs" aria-label="Color groups">
      {groups.map(item => <button key={item} type="button" aria-pressed={group === item} onClick={() => {
        audio.stop(); setGroup(item);
      }}>{item}</button>)}
    </nav>
    <StudioExplore key={group} audio={audio} preferences={preferences} cards={cards} preferenceQuestion={world.preferenceQuestion} />
    {safari && <>
      <section className="studio-panel color-world-field" aria-labelledby="color-descriptions">
        <div>
          <h2 id="color-descriptions">One picture, two colors</h2>
          <p>What color is the apple?</p><p><strong>It's {first} and {second}.</strong></p>
          <div className="actions">
            <AudioControl cue={safariAppleQuestion} audio={audio} preferences={preferences} label="Listen to the apple question" />
            <AudioControl cue={safariAppleAnswers[pair]!}
              audio={audio} preferences={preferences} label="Listen to the two colors" />
            <button type="button" onClick={() => { audio.stop(); setPair((pair + 1) % safariPairs.length); }}>Next picture</button>
          </div>
        </div>
        <LabelArt item={{ id: 'example-apple', label: 'Apple', paint: { color: first, secondary: second, mark: 'apple' } }} />
      </section>
      {example?.task.kind === 'choice' && <section className="studio-panel color-world-field" aria-labelledby="safari-phrases">
        <div><h2 id="safari-phrases">Color and animal words</h2><p>{safariSeeQuestion.text}</p><p><strong>I see a {phrase}.</strong></p>
          <AudioControl cue={safariSeeQuestion} audio={audio} preferences={preferences} label="Listen to the question" />
          <AudioControl cue={safariPhrase} audio={audio} preferences={preferences} label="Listen to the animal phrase" /></div>
        <LabelArt item={example.task.options[0]!} />
      </section>}
      <section className="studio-panel color-world-field" aria-labelledby="safari-story">
        <div><h2 id="safari-story">Story Corner</h2><p>Milo’s Field Notes · {page + 1} of {safariStory.length}</p><p>{story.text}</p>
          <div className="actions">
            <AudioControl cue={safariStoryCues[page]!} audio={audio} preferences={preferences} />
            <button type="button" disabled={page === 0} onClick={() => { audio.stop(); setPage(page - 1); }}>Previous page</button>
            <button type="button" disabled={page === safariStory.length - 1} onClick={() => { audio.stop(); setPage(page + 1); }}>Next page</button>
          </div>
        </div>
        <LabelArt item={{ id: story.id, label: story.mark, paint: { mark: story.mark, color: story.color } }} />
      </section>
    </>}
  </>;
}
