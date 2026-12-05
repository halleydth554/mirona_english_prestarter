import { useEffect, useState, useSyncExternalStore } from 'react';
import type { Label } from '../../domain/questions/schema';
import { learningColors } from '../../domain/questions/colors';
import type { LearningColor } from '../../domain/questions/colors';
import type { AudioCue, AudioSpeed } from '../../domain/audio';
import type { Preferences } from '../../domain/learning';
import type { browserAudio } from '../../services/audio';
import { AudioControl } from '../../design/audio-button';
import { LabelArt } from '../exercises/primitives';
import './studio-review.css';

export type ColorCard = { id: string; color: LearningColor; example: Label; word: AudioCue; answer: AudioCue; preference: AudioCue };
export function StudioExploreView({ audio, preferences, cards, preferenceQuestion, groupLabel, colorQuestion }: {
  audio: ReturnType<typeof browserAudio>; preferences: Preferences; cards: readonly ColorCard[]; colorQuestion: AudioCue;
  preferenceQuestion?: AudioCue; groupLabel?: string;
}) {
  const [index, setIndex] = useState(0);
  const [speed, setSpeed] = useState<AudioSpeed>(preferences.speed);
  const [failed, setFailed] = useState(false);
  const [favorite, setFavorite] = useState<ColorCard>();
  const card = cards[index]!;
  useSyncExternalStore(audio.subscribe, audio.changeCount);
  useEffect(() => audio.stop, [audio]);
  const select = (i: number) => { audio.stop(); setIndex(i); setFailed(false); };
  const play = async (cues: readonly AudioCue[], onStart?: (index: number) => void) => {
    setFailed(false);
    const result = await audio.playAll(cues, speed, { rates: preferences.speechRates, onStart });
    if (result === 'unavailable') setFailed(true);
  };
  const settings = { ...preferences, speed };
  return <div className="studio-explore">
    <section className="studio-panel" aria-labelledby="explore-colors">
      <header className="studio-row"><h2 id="explore-colors">{groupLabel ?? 'Explore Colors'}</h2>
        <label>Audio speed <select value={speed} onChange={event => {
          audio.stop(); setSpeed(event.target.value as AudioSpeed);
        }}><option value="normal">Normal</option><option value="slow">Slow</option></select></label></header>
      <div className="studio-color-tabs" role="group" aria-label="Colors">
        {cards.map((row, i) => <button type="button" key={row.id} aria-pressed={i === index} onClick={() => select(i)}>
          <span style={{ backgroundColor: learningColors[row.color] }} aria-hidden="true" />{row.color}
        </button>)}
      </div>
      <div className="studio-color-card">
        <div className="studio-large-swatch" role="img" aria-label={card.color} style={{ backgroundColor: learningColors[card.color] }} />
        <div className="studio-color-example"><LabelArt item={card.example} /><div><h3>{card.color}</h3>
          <AudioControl cue={card.word} audio={audio} preferences={settings} /><p>{card.answer.text}</p></div></div>
      </div>
      <div className="actions">
        <button type="button" disabled={index === 0} onClick={() => select(index - 1)}>Previous</button>
        <button type="button" disabled={index === cards.length - 1} onClick={() => select(index + 1)}>Next</button>
        <button type="button" onClick={() => void play(cards.map(item => item.word), setIndex)}>Play All</button>
        <button type="button" disabled={audio.snapshot() !== 'speaking'} onClick={audio.stop}>Stop</button>
      </div>
      {failed && <p role="status">Audio is unavailable. You can still look at the colors and read the words.</p>}
    </section>
    <section className="studio-panel" aria-labelledby="studio-patterns">
      <h2 id="studio-patterns">Sentence Patterns</h2>
      <div className="studio-dialogue">
        <LabelArt item={card.example} />
        <div><h3>{colorQuestion.text}</h3><p>{card.answer.text}</p>
          <div className="actions">
            <AudioControl cue={colorQuestion} audio={audio} preferences={settings} label="Listen to the question" />
            <AudioControl cue={card.answer} audio={audio} preferences={settings} label="Listen to the answer" />
            <button type="button" onClick={() => void play([colorQuestion, card.answer])}>Play dialogue</button>
          </div>
        </div>
      </div>
      {preferenceQuestion ? <div className="studio-dialogue favorite-color">
        <div><h3>{preferenceQuestion.text}</h3>
          <AudioControl cue={preferenceQuestion} audio={audio} preferences={settings} label="Listen to the favorite-color question" />
          <div className="studio-color-tabs" role="group" aria-label="Choose a favorite color">
            {cards.map(row => <button key={row.id} type="button" aria-pressed={favorite?.id === row.id} onClick={() => {
              setFavorite(row); void play([row.preference]);
            }}><span style={{ backgroundColor: learningColors[row.color] }} aria-hidden="true" />{row.color}</button>)}
          </div>
          <p aria-live="polite">{favorite?.preference.text ?? 'Choose any color.'}</p>
          {favorite && <AudioControl cue={favorite.preference} audio={audio} preferences={settings} label="Replay favorite-color answer" />}
        </div>
      </div> : <div className="studio-dialogue">
        <span><strong>Read Aloud</strong> {card.preference.text}</span>
        <AudioControl cue={card.preference} audio={audio} preferences={settings} label="Listen to the example" />
      </div>}
    </section>
  </div>;
}
