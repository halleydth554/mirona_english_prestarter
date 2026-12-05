import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import type { ReactNode } from 'react';
import { exploreGroups } from '../../domain/catalog';
import type { Lesson } from '../../domain/catalog';
import { Button, GameShell, LessonHeader, Picture } from '../../design/components';
import { AudioControl } from '../../design/audio-button';
import type { Preferences } from '../../domain/learning';
import type { browserAudio } from '../../services/audio';
import { EmptyState } from '../../design/states';
import { cue } from '../../domain/audio';

export function ExploreContent({ lesson, audio, preferences, resolveArt, renderArt }: {
  lesson: Lesson; audio: ReturnType<typeof browserAudio>; preferences: Preferences; resolveArt?: (id: string) => string | undefined;
  renderArt?: (id: string, alt: string) => ReactNode;
}) {
  const groups = exploreGroups(lesson);
  const items = groups.flatMap(group => group.items);
  const [selected, setSelected] = useState(0);
  const stage = useRef<HTMLDivElement>(null);
  const [sequenceFailed, setSequenceFailed] = useState(false);
  const [speed, setSpeed] = useState(preferences.speed);
  useSyncExternalStore(audio.subscribe, audio.changeCount);
  useEffect(() => audio.stop, [audio]);
  const item = items[selected];
  if (!item) return <EmptyState title="Explore content is being prepared" />;
  const readable = items.flatMap((item, index) => item.audio && !item.answerAudio ? [{ index,
    cue: cue(item.audio.id, item.audio.text, item.audio.kind, lesson.version) }] : []);
  const name = item.audio && cue(item.audio.id, item.audio.text, item.audio.kind, lesson.version);
  const answer = item.answerAudio && cue(item.answerAudio.id, item.answerAudio.text, item.answerAudio.kind, lesson.version);
  const word = item.wordAudio && cue(item.wordAudio.id, item.wordAudio.text, item.wordAudio.kind, lesson.version);
  const art = item.visual && resolveArt?.(item.visual.id);
  const playing = audio.snapshot() === 'speaking';
  const sequenceAvailable = readable.length > 0 && readable.every(row => audio.canPlay(row.cue, speed));
  function select(index: number) { audio.stop(); setSequenceFailed(false); setSelected(index); }
  return <><LessonHeader tag="EXPLORE" title={groups[0]?.title ?? 'Explore & Learn'} />
    <GameShell theme={lesson.theme}>
      <div className="alphabet-stage" ref={stage}>{item.lower && <span className="literacy-letter">{item.text} {item.lower}</span>}
        {art ? <img className="explore-vocabulary" src={art} alt={item.visual?.alt ?? ''} /> :
          item.visual && (renderArt?.(item.visual.id, item.visual.alt) ?? <Picture asset={item.visual} />)}
        <div><h2>{item.title}</h2>{item.text && !item.lower && <p>{item.text}</p>}
          {item.note && <p>{item.note}</p>}
          {name && <AudioControl cue={name} audio={audio} preferences={{ ...preferences, speed }}
            label={answer ? 'Listen to the question' : name.kind === 'letter-name' ? 'Listen to letter name' : 'Listen'}
            replayLabel={answer ? 'Replay the question' : undefined} />}
          {answer && <AudioControl cue={answer} audio={audio} preferences={{ ...preferences, speed }}
            label="Listen to the answer" replayLabel="Replay the answer" />}
          {word && <AudioControl cue={word} audio={audio} preferences={{ ...preferences, speed }} label="Listen to the word" />}</div></div>
      {readable.length > 0 && <label className="explore-speed">Audio speed<select value={speed} onChange={event => {
        audio.stop(); setSpeed(event.target.value === 'slow' ? 'slow' : 'normal');
      }}><option value="normal">Normal</option><option value="slow">Slow</option></select></label>}
      <div className="actions"><Button disabled={selected === 0} onClick={() => select(selected - 1)}>Previous</Button>
        <Button disabled={selected + 1 === items.length} onClick={() => select(selected + 1)}>Next</Button></div>
      {groups.map(group => <div className="letter-options" role="group" aria-label={group.title} key={group.id}>
        {group.items.map(row => { const index = items.indexOf(row); return <Button className={row.lower ? 'letter-choice' : 'secondary'}
          key={row.id} aria-pressed={selected === index} onClick={event => {
            select(index);
            if ((resolveArt || renderArt) && event.detail > 0 && window.matchMedia('(max-width: 640px)').matches)
              stage.current?.scrollIntoView({ block: 'start' });
          }}>{row.lower ? row.text : row.title}</Button>; })}
      </div>)}
      {sequenceAvailable && <Button className="secondary" onClick={() => {
        if (playing) { audio.stop(); return; }
        setSequenceFailed(false);
        void audio.playAll(readable.map(row => row.cue), speed, { onStart: index => setSelected(readable[index]!.index),
          rates: preferences.speechRates }).then(result => {
          if (result === 'unavailable') setSequenceFailed(true);
        });
      }}>{playing ? 'Stop audio' : readable.every(row => row.cue.kind === 'letter-name') ? 'Play all letter names' : 'Play all'}</Button>}
      {sequenceFailed && <p className="audio-fallback" role="status">Play All paused because audio could not be played. Try again.</p>}
    </GameShell>
  </>;
}
