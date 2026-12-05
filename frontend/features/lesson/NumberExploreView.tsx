import { useEffect, useState, useSyncExternalStore } from 'react';
import type { AudioCue, AudioSpeed } from '../../domain/audio';
import type { Preferences } from '../../domain/learning';
import type { browserAudio } from '../../services/audio';
import { AudioControl } from '../../design/audio-button';
import './number-review.css';

export type NumberExploreContent = {
  cards: readonly { id: string; n: number; word: string; audio: AudioCue }[];
  patterns: readonly { id: string; question: AudioCue; answer: AudioCue; number: number; visual: string }[];
  additions: readonly (readonly [number, number])[];
  additionAudio: readonly AudioCue[];
};

function Cargo({ quantities, crate }: { quantities: readonly number[]; crate?: string }) {
  return <div className="number-cargo">{quantities.map((count, index) => {
    const label = quantities.length === 1 ? 'Cargo' : index === 0 ? 'First load' : 'Second load';
    return <div key={label}><h3>{label}</h3>
      <div className="number-load" role="group" aria-label={label + ': ' + count + ' crates'}>
        {Array.from({ length: count }, (_, i) => crate ? <img key={i} src={crate} alt="" /> : <span key={i} aria-hidden="true">?</span>)}
      </div>
    </div>;
  })}</div>;
}

export function NumberExploreView({ audio, preferences, content, crate }: {
  audio: ReturnType<typeof browserAudio>; preferences: Preferences; content: NumberExploreContent; crate?: string;
}) {
  const { cards: numberCards, patterns: numberPatterns, additions: numberAdditions, additionAudio } = content;
  const [selected, setSelected] = useState(10);
  const [speed, setSpeed] = useState<AudioSpeed>(preferences.speed);
  const [addition, setAddition] = useState(0);
  const [failed, setFailed] = useState(false);
  useSyncExternalStore(audio.subscribe, audio.changeCount);
  useEffect(() => audio.stop, [audio]);
  const card = numberCards[selected]!;
  const [a, b] = numberAdditions[addition]!;
  const playing = audio.snapshot() === 'speaking';
  const settings = { ...preferences, speed };
  const sequence = async (cues: Parameters<typeof audio.playAll>[0], onStart?: (i: number) => void) => {
    setFailed(false);
    const outcome = await audio.playAll(cues, speed, { rates: preferences.speechRates, onStart });
    setFailed(outcome === 'unavailable');
  };
  const select = (index: number) => { audio.stop(); setSelected(index); };
  return <div className="number-explore">
    <section className="number-panel" aria-labelledby="number-library">
      <header><h2 id="number-library">Number Library</h2>
        <label>Speed<select value={speed} onChange={event => { audio.stop(); setSpeed(event.target.value as AudioSpeed); }}>
          <option value="normal">Normal</option><option value="slow">Slow</option>
        </select></label></header>
      {[numberCards.slice(10), numberCards.slice(0, 10)].map((group, index) => <div className="number-picker" key={group[0]!.id}>
        <h3>{index ? 'Review 1–10' : 'Learn 11–20'}</h3>
        <div>{group.map(row => <button type="button" key={row.id} aria-pressed={row.n === card.n}
          onClick={() => select(row.n - 1)}>{row.n}</button>)}</div>
      </div>)}
      <div className="number-ticket-layout">
        <div className="number-ticket">
          <span className="number-numeral" aria-hidden="true">{card.n}</span><strong>{card.word}</strong>
          <AudioControl cue={card.audio} audio={audio} preferences={settings} />
        </div>
        <div className="number-counting"><h3>Count the Cargo</h3><Cargo quantities={[card.n]} crate={crate} /></div>
      </div>
      <div className="actions">
        <button type="button" disabled={selected === 0} onClick={() => select(selected - 1)}>Previous</button>
        <button type="button" disabled={selected === numberCards.length - 1} onClick={() => select(selected + 1)}>Next</button>
        <button type="button" onClick={() => void sequence(numberCards.map(row => row.audio), setSelected)}>Play All</button>
        <button type="button" disabled={!playing} onClick={audio.stop}>Stop</button>
      </div>
      {failed && <p role="status">Audio is unavailable. You can still read the numbers and count the cargo.</p>}
    </section>
    <section className="number-panel number-patterns" aria-label="Sentence Patterns">
      <h2>Sentence Patterns</h2>
      <div>{numberPatterns.map(row => <article key={row.id}>
        <span className="number-example" aria-hidden="true">{row.number}</span><p>{row.visual}</p>
        <h3>{row.question.text}</h3><p>{row.answer.text}</p>
        <div className="actions">
          <AudioControl cue={row.question} audio={audio} preferences={settings} label="Listen to the question" />
          <AudioControl cue={row.answer} audio={audio} preferences={settings} label="Listen to the answer" />
          <button type="button" onClick={() => void sequence([row.question, row.answer])}>Play dialogue</button>
        </div>
      </article>)}</div>
    </section>
    <section className="number-panel" aria-label="Addition Explorer">
      <header><h2>Addition Train</h2><label>Example<select value={addition} onChange={event => {
        audio.stop(); setAddition(Number(event.target.value));
      }}>{numberAdditions.map(([left, right], i) => <option key={i} value={i}>{left} + {right}</option>)}</select></label></header>
      <Cargo quantities={[a, b]} crate={crate} />
      <p className="number-equation">{a} + {b} = {a + b}</p>
      <p>{additionAudio[addition]!.text}</p>
      <AudioControl cue={additionAudio[addition]!} audio={audio} preferences={settings} label="Listen to the addition" />
    </section>
  </div>;
}
