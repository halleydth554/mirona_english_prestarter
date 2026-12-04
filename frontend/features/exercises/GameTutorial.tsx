import { useEffect, useRef, useState } from 'react';
import type { AudioSpeed, PlaybackResult } from '../../domain/audio';
import type { Tutorial } from '../../domain/tutorials';
import { ExerciseGame } from './ExerciseGame';
import type { AudioPlayer, ExerciseTheme } from './ExerciseGame';
import { LabelArt, Shape } from './primitives';
import './tutorial.css';

interface Props {
  tutorial: Tutorial; audio: AudioPlayer; theme: ExerciseTheme; profile: string; speed?: AudioSpeed;
  help: boolean; returning: boolean; onClose: () => void; onBack?: () => void;
}

export function GameTutorial({ tutorial, audio, theme, profile, speed: preference, help, returning, onClose, onBack }: Props) {
  const dialog = useRef<HTMLDialogElement>(null);
  const playback = useRef(0);
  const [speed, setSpeed] = useState<AudioSpeed>(preference ?? 'normal');
  const [practice, setPractice] = useState<number>();
  const [playing, setPlaying] = useState(false);
  const [unavailable, setUnavailable] = useState(false);
  const [finished, setFinished] = useState(false);
  useEffect(() => {
    const element = dialog.current;
    element?.showModal();
    return () => { element?.close(); playback.current++; audio.stop(); };
  }, [audio]);
  function stop() { playback.current++; audio.stop(); setPlaying(false); }
  async function listen() {
    if (playing) { stop(); return; }
    const token = ++playback.current;
    setPlaying(true);
    setUnavailable(false);
    let result: PlaybackResult = 'unavailable';
    try { result = await audio.listen(tutorial.audio, speed); } catch { /* text and demonstration remain usable */ }
    if (playback.current !== token) return;
    setPlaying(false);
    setUnavailable(result === 'unavailable');
  }
  function trySample() { stop(); setFinished(false); setPractice((practice ?? 0) + 1); }
  const picture = tutorial.picture;
  const art = picture && theme.objects?.[picture.object];

  return <dialog ref={dialog} className="game-tutorial" aria-labelledby="tutorial-heading"
    data-concept={theme.concept} onCancel={event => { event.preventDefault(); if (help) onClose(); }}>
    <header><div><p>How to Play</p><h2 id="tutorial-heading">{tutorial.title}</h2></div>
      {theme.mascot?.ready && <img src={theme.mascot.ready.src} alt="" />}</header>
    <div className="tutorial-body">
      <ol>{tutorial.steps.map(step => <li key={step}>{step}</li>)}</ol>
      <figure className="tutorial-demo" data-exercise={tutorial.exercise} aria-label="Example">
        {tutorial.exercise === 'number-ordering' && theme.leadPiece && <img className="tutorial-locomotive" src={theme.leadPiece.src} alt="" />}
        <span className="tutorial-demo-before">{tutorial.colorDemo && <LabelArt item={tutorial.colorDemo[0]} />}{picture
          ? <span className="tutorial-illustration" role="img" aria-label={tutorial.demonstration[0]}>
            {picture.groups.map((count, group) => <span key={group}>
              {group > 0 && <span aria-hidden="true">+</span>}
              {Array.from({ length: count }, (_, index) => art
                ? <img key={index} src={art} alt="" /> : <Shape key={index} name={picture.object} />)}
            </span>)}
          </span> : tutorial.demonstration[0]}</span><span aria-hidden="true">→</span>
        <span className="tutorial-demo-after">{tutorial.colorDemo && <LabelArt item={tutorial.colorDemo[1]} />}{tutorial.demonstration[1]}</span>
      </figure>
      <div className="tutorial-controls">
        <button type="button" onClick={() => void listen()}>{playing ? 'Stop instructions' : 'Listen to instructions'}</button>
        <label>Speed<select value={speed} onChange={event => { stop(); setSpeed(event.target.value as AudioSpeed); }}>
          <option value="normal">Normal</option><option value="slow">Slow</option>
        </select></label>
        {unavailable && <p role="status">Audio is unavailable. Follow the example above.</p>}
      </div>
      <div className="tutorial-controls">
        {tutorial.sample && <button type="button" onClick={trySample}>
          {practice ? 'Reset sample' : returning ? 'Try It Again' : 'Try It'}</button>}
        {tutorial.sample && practice !== undefined && <button type="button" onClick={() => {
          stop(); setPractice(undefined); setFinished(false);
        }}>Skip Practice</button>}
        {onBack && !help && <button type="button" onClick={onBack}>Back to Lesson</button>}
        <button type="button" className="tutorial-start" onClick={onClose}>{help ? 'Close Help' : 'Let’s Play'}</button>
      </div>
      {practice !== undefined && tutorial.sample && <section className="tutorial-sample" aria-label="Unscored practice sample">
        <h3>Try It</h3>
        <ExerciseGame question={tutorial.sample} seed={tutorial.id} runId={tutorial.id + ':' + practice} profileKey={profile}
          hosted theme={theme} audioPlayer={audio} resolveCue={() => undefined} resolveAsset={() => undefined}
          onSnapshot={snapshot => setFinished(snapshot.phase === 'completed')} />
        {finished && <p role="status">Nice work! Ready to play?</p>}
      </section>}
    </div>
  </dialog>;
}
