import { useEffect, useState } from 'react';
import { Link, Outlet, useOutletContext, useParams } from 'react-router';
import { catalog } from '../../content/catalog';
import { exploreGroups, lessonEntries, lessonPath } from '../../domain/catalog';
import type { Assignment } from '../../domain/assignments';
import { ActionLink, LessonHeader } from '../../design/components';
import { EmptyState } from '../../design/states';
import { MissingPage } from '../worlds/Worlds';
import { useStudent } from '../../app/student-state';
import { ExploreContent } from './ExploreContent';
export { ExploreContent } from './ExploreContent';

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

export function PendingActivity({ title }: { title: string }) {
  const { course, unit, lesson } = useLesson();
  return <EmptyState title={title + ' is coming later'}><p>This lesson currently offers the activities listed on its lesson page.</p>
    <ActionLink to={lessonPath(course, unit, lesson)}>Back to lesson</ActionLink></EmptyState>;
}
