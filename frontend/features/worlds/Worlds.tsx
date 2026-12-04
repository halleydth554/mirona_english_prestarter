import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router';
import { useStudent } from '../../app/student-state';
import { catalog } from '../../content/catalog';
import { asset } from '../../content/assets';
import { lessonEntries, lessonPath } from '../../domain/catalog';
import { completedRounds } from '../../domain/learning';
import { ActionLink, LessonCard, LessonHeader, Picture, ProgressBar, Reward, WorldCard } from '../../design/components';
import { EmptyState, ErrorState, LoadingState } from '../../design/states';
import type { LearningStorage } from '../../services/storage';
import type { Session } from '../../domain/session';

const entries = lessonEntries(catalog);
const courses = catalog.flatMap(program => program.courses);
const homeCourses = courses.filter(course => course.showOnHome !== false);
type Overview = Awaited<ReturnType<LearningStorage['overview']>>;

function useOverview() {
  const { active, storage } = useStudent();
  const id = active?.id;
  const [loaded, setLoaded] = useState<{ id: string; data?: Overview; error?: string }>();
  const [revision, setRevision] = useState(0);
  useEffect(() => {
    if (!id) return;
    let live = true;
    storage.overview(id).then(data => { if (live) setLoaded({ id, data }); },
      () => { if (live) setLoaded({ id, error: 'The saved progress could not be opened.' }); });
    return () => { live = false; };
  }, [id, storage, revision]);
  return { data: loaded?.id === id ? loaded?.data : undefined, error: loaded?.id === id ? loaded?.error : undefined,
    retry: () => { setLoaded(undefined); setRevision(value => value + 1); } };
}

export function Home() {
  const { active } = useStudent();
  const { data, error, retry } = useOverview();
  const [trail, setTrail] = useState<Session>();
  useEffect(() => {
    if (!active) return;
    let mounted = true;
    void Promise.all([import('../../content/practice'), import('../../services/practice-storage')]).then(async ([content, service]) => {
      const local = await service.practiceStorage(content.publishedPractice.context, 'published').list(active.id);
      if (mounted) setTrail(local.items.find(row => ['in-progress', 'feedback', 'paused', 'interrupted'].includes(row.session.status))?.session);
    }).catch(() => { if (mounted) setTrail(undefined); });
    return () => { mounted = false; };
  }, [active?.id]);
  const currentTrail = trail?.header.profileId === active?.id ? trail : undefined;
  const recent = data?.sessions.slice().sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)).find(session =>
    entries.some(({ lesson }) => lesson.id === session.lessonId && lesson.version === session.lessonVersion &&
      lesson.activities.some(activity => activity.id === session.activityId)));
  const useTrail = currentTrail && (!recent || currentTrail.updatedAt >= Date.parse(recent.updatedAt));
  const next = entries.find(({ lesson }) => lesson.id === (useTrail ? currentTrail.header.lessonId : recent?.lessonId));
  const activity = next?.lesson.activities.find(item => item.id === recent?.activityId);
  const done = useTrail ? currentTrail.rounds.filter(round => round.outcome).length : recent ? completedRounds(recent) : 0;
  const total = useTrail ? currentTrail.header.questions.length : recent?.activitySize ?? 0;
  const complete = !useTrail && recent && done === recent.activitySize;
  const path = next ? lessonPath(next.course, next.unit, next.lesson) : '';
  const heading = complete ? 'Last activity' : 'Continue learning';
  return <>
    <section className="welcome">
      <Picture asset={asset('landscape', 'world')} className="welcome-art" />
      <div><p className="eyebrow">YOUR LEARNING TRAIL</p><h1>{active ? 'Hello, ' + active.displayName + '!' : 'Hello, explorer!'}</h1></div>
      <Picture asset={asset('milo', 'mascot')} className="welcome-milo" />
    </section>
    {error ? <ErrorState message={error} retry={retry} /> :
      active && !data ? <LoadingState /> :
      next ? <section className="continue">
        <div className="continue-copy">
          <p className="eyebrow">{heading}</p><h2>{next.lesson.title}</h2>
          {total ? <><p>{done} of {total} {useTrail ? 'activities visited' : 'matched'}</p><ProgressBar value={done} total={total} label="Activity progress" /></> :
            <p>{next.lesson.summary}</p>}
          <ActionLink to={!active ? '/profile' : path + (useTrail && currentTrail.header.assignment ?
            '/practice?challenge=' + encodeURIComponent(currentTrail.header.assignment.challengeId) :
            useTrail ? '/practice-results' : complete ? '/results' : activity ? '/mixed' : '')}>
            {!active ? 'Choose a profile' : useTrail ? 'Continue trail' : complete ? 'See results' : activity ? 'Continue activity' : 'Open lesson'}
          </ActionLink>
        </div>
        <Picture asset={next.lesson.theme.world} className="continue-art" />
      </section> : <div className="actions"><a className="button primary" href="./#student">School sign-in</a></div>}
    {Boolean(data?.skipped) && <p role="status" className="warning">Some saved activity records could not be read.</p>}
    {homeCourses.length > 0 && <section aria-labelledby="worlds-title" className="worlds-section"><h2 id="worlds-title">Learning Worlds</h2>
      {catalog.flatMap(program => {
        const visibleCourses = program.courses.filter(course => course.showOnHome !== false);
        return visibleCourses.length ? [<section className="course-group" key={program.id}>
        {visibleCourses.map(course => <div key={course.id}>
          <div className="section-row">
            <h3><Link to={'/courses/' + course.slug}>{course.title}</Link></h3>
            <span>{course.units.length} {course.units.length === 1 ? 'world' : 'worlds'}</span>
          </div>
          <div className="world-grid">{course.units.map(unit => {
            const completed = unit.lessons.filter(lesson => data?.progress.some(item =>
              item.lessonId === lesson.id && item.lessonVersion === lesson.version)).length;
            return <WorldCard key={unit.id} title={unit.title}
              detail={active && data && completed ? completed + ' of ' + unit.lessons.length + ' lessons practiced' : unit.lessons.length + (unit.lessons.length === 1 ? ' lesson' : ' lessons')}
              art={unit.theme.world} to={'/courses/' + course.slug + '/units/' + unit.slug} />;
          })}</div>
        </div>)}
      </section>] : [];
      })}
    </section>}
  </>;
}

export function CoursePage() {
  const { courseSlug } = useParams();
  const course = courses.find(item => item.slug === courseSlug);
  if (!course) return <MissingPage />;
  return <><LessonHeader tag="COURSE" title={course.title} />
    <div className="world-grid">{course.units.map(unit => <WorldCard key={unit.id} title={unit.title}
      detail={unit.lessons.length + (unit.lessons.length === 1 ? ' lesson' : ' lessons')} art={unit.theme.world}
      to={'/courses/' + course.slug + '/units/' + unit.slug} />)}</div></>;
}

export function UnitPage() {
  const { courseSlug, unitSlug } = useParams();
  const course = courses.find(item => item.slug === courseSlug);
  const unit = course?.units.find(item => item.slug === unitSlug);
  const { data, error, retry } = useOverview();
  if (!course || !unit) return <MissingPage />;
  return <><LessonHeader tag={course.title} title={unit.title} />
    {error && <ErrorState message={error} retry={retry} />}
    <div className="lesson-list">{unit.lessons.map(lesson => {
      const complete = data?.progress.some(item => item.lessonId === lesson.id && item.lessonVersion === lesson.version);
      const started = data?.sessions.some(item => item.lessonId === lesson.id && item.lessonVersion === lesson.version);
      return <LessonCard key={lesson.id} title={lesson.title} detail={lesson.summary} to={lessonPath(course, unit, lesson)}
        status={complete ? 'Activity practiced' : started ? 'In progress' : ''} />;
    })}</div></>;
}

export function RewardsPage() {
  const { active } = useStudent();
  const { data, error, retry } = useOverview();
  const earned = entries.filter(({ lesson }) => data?.progress.some(item => item.lessonId === lesson.id && item.lessonVersion === lesson.version));
  return <><LessonHeader tag="COLLECTION" title="Your rewards" />
    {active && <div className="actions">{entries.filter(({ lesson }) => lesson.practice).map(({ course, unit, lesson }) =>
      <ActionLink key={lesson.id} to={lessonPath(course, unit, lesson) + '/collection'} secondary>{lesson.title} collection</ActionLink>)}</div>}
    {!active ? <EmptyState title="Choose a profile"><ActionLink to="/profile">Open profiles</ActionLink></EmptyState> :
      error ? <ErrorState message={error} retry={retry} /> : !data ? <LoadingState /> :
        earned.length ? <div className="lesson-list">{earned.map(({ lesson }) => <Reward key={lesson.id} title={lesson.title} detail="Activity finished" art={lesson.theme.reward} />)}</div> :
          <EmptyState title="No rewards yet"><p>Complete an activity to earn a trail star.</p><ActionLink to="/">Find an activity</ActionLink></EmptyState>}
  </>;
}

export function MissingPage() {
  return <EmptyState title="This trail isn’t available"><p>Choose a published lesson from Learning Worlds.</p><ActionLink to="/">Back to Learning Worlds</ActionLink></EmptyState>;
}
