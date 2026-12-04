import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { Link, Outlet, useOutletContext, useParams } from 'react-router';
import { catalog } from '../../content/catalog';
import { exploreGroups, lessonEntries, lessonPath } from '../../domain/catalog';
import type { Lesson } from '../../domain/catalog';
import type { Assignment } from '../../domain/assignments';
import { ActionLink, Button, GameShell, LessonHeader, Picture } from '../../design/components';
import { AudioControl } from '../../design/audio-button';
import type { Preferences } from '../../domain/learning';
import type { browserAudio } from '../../services/audio';
import { EmptyState } from '../../design/states';
import { MissingPage } from '../worlds/Worlds';
import { useStudent } from '../../app/student-state';
import { cue } from '../../domain/audio';

const entries = lessonEntries(catalog);
type Entry = typeof entries[number];
export const useLesson = () => useOutletContext<Entry>();

export function LessonLayout() {
  const { courseSlug, unitSlug, lessonSlug } = useParams();
  const entry = entries.find(({ course, unit, lesson }) =>
    course.slug === courseSlug && unit.slug === unitSlug && lesson.slug === lessonSlug);
  if (!entry) return <MissingPage />;
  const { course, unit, lesson } = entry;
  return <>
    <nav className="breadcrumbs" aria-label="Lesson trail">
      <Link to={'/courses/' + course.slug + '/units/' + unit.slug}>{unit.title}</Link>
      <span aria-hidden="true">›</span><Link to={lessonPath(course, unit, lesson)}>{lesson.title}</Link>
    </nav>
    <Outlet context={entry} />
  </>;
}

export function LessonPage() {
  const { course, unit, lesson } = useLesson();
  const path = lessonPath(course, unit, lesson);
  const [available, setAvailable] = useState<{ id: string; assignment?: Assignment }>();
  useEffect(() => {
    if (!lesson.practice) return;
    let attached = true;
    void import('../../content/practice').then(content => {
      if (attached) setAvailable({ id: lesson.id, assignment: content.publicPractice(lesson.id) });
    }, () => { if (attached) setAvailable({ id: lesson.id }); });
    return () => { attached = false; };
  }, [lesson.id, lesson.version, lesson.practice]);
  const assignment = available?.id === lesson.id ? available.assignment : undefined;
  return <><LessonHeader tag="LESSON" title={lesson.title} detail={lesson.summary}/>
    <section className="objectives"><h2>In this lesson</h2><ul>{lesson.objectives.map(item => <li key={item}>{item}</li>)}</ul></section>
    <div className="activity-grid">
      <section className="activity-card"><h2>Explore &amp; Learn</h2>
        {exploreGroups(lesson).length ? <ActionLink to={path + '/explore'} secondary>Open Explore &amp; Learn</ActionLink> :
          <p>Explore content is being prepared.</p>}</section>
      <section className="activity-card"><h2>Assigned Practice Challenges</h2>
        {assignment ? <ChallengeLinks assignment={assignment} path={path} /> :
          <p>{lesson.practice && available?.id !== lesson.id ? 'Opening challenges…' : 'Challenges will appear when ready.'}</p>}
      </section>
      {lesson.practice && <>
        <section className="activity-card"><h2>Lesson Progress</h2><ActionLink to={path + '/progress'} secondary>See progress</ActionLink></section>
        <section className="activity-card"><h2>My Collection</h2><ActionLink to={path + '/collection'} secondary>Open collection</ActionLink></section>
      </>}
    </div></>;
}

export function ChallengeLinks({ assignment, path }: { assignment: Assignment; path: string }) {
  return <div className="actions">{assignment.challenges.map((row, index) => <ActionLink key={row.id}
    to={path + '/practice?challenge=' + encodeURIComponent(row.id)}>Start Challenge {index + 1}</ActionLink>)}</div>;
}

export function ExplorePage() {
  const { lesson } = useLesson();
  const { audio, preferences } = useStudent();
  return <ExploreContent key={lesson.id + ':' + lesson.version} lesson={lesson} audio={audio} preferences={preferences} />;
}

export function ExploreContent({ lesson, audio, preferences, resolveArt }: {
  lesson: Lesson; audio: ReturnType<typeof browserAudio>; preferences: Preferences; resolveArt?: (id: string) => string | undefined;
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
          item.visual && <Picture asset={item.visual} />}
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
            if (resolveArt && event.detail > 0 && window.matchMedia('(max-width: 640px)').matches)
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

export function PendingActivity({ title }: { title: string }) {
  const { course, unit, lesson } = useLesson();
  return <EmptyState title={title + ' is coming later'}><p>This lesson currently offers the activities listed on its lesson page.</p>
    <ActionLink to={lessonPath(course, unit, lesson)}>Back to lesson</ActionLink></EmptyState>;
}
