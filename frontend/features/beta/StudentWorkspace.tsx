import { lazy, Suspense, useEffect, useState } from 'react';
import { publicStudentRequest, rpc } from '../auth/client';
import type { Connection } from '../auth/client';
import milo from '../../assets/mascot/milo.svg';
import { AudioControl } from '../../design/audio-button';
import { cue } from '../../domain/audio';
import { browserAudio } from '../../services/audio';
import { useSchoolData } from './workspace-data';
import type { SchoolWorld, SchoolWorkspaceProps } from './workspace-data';
import type { ExploreLayout } from './PublishedExplore';

type StudentHome = { class_name: string | null; worlds: SchoolWorld[]; assignments_enabled: boolean };
type Reading = { id: string; text: string; example?: string; explore?: ExploreLayout };
const study = { speed: 'normal' as const, effects: true };
const LocalReview = import.meta.env.DEV && import.meta.env.MODE !== 'release-preview'
  ? lazy(() => import('./LocalReview')) : undefined;
const LocalAssignmentPractice = import.meta.env.DEV ? lazy(() => import('./AssignedPractice')) : undefined;
const StudentVideo = lazy(() => import('../video/StudentVideo'));
const PublishedExplore = lazy(() => import('./PublishedExplore'));

export type BasicLearner = { id: string; name: string; group: { id: string; title: string }; expiresAt: number; lessonSlug?: string };

async function publicContent(connection: Connection | undefined, classId: string, version: string | undefined, signal: AbortSignal) {
  const key = 'mirona-v2:public-reading:' + classId + ':' + (version ?? 'catalog');
  if (!navigator.onLine) {
    const saved = localStorage.getItem(key);
    if (saved) return { data: JSON.parse(saved), error: null };
  }
  if (!connection) return { data: null, error: true };
  const response = await publicStudentRequest(connection, version ? 'public_student_explore' : 'public_student_worlds',
    { p_class: classId, ...(version && { p_version: version }) }, signal);
  if (!response.ok) return { data: null, error: true };
  const data: unknown = await response.json();
  if (!Array.isArray(data)) return { data: null, error: true };
  if (!signal.aborted) {
    try { localStorage.setItem(key, JSON.stringify(data)); } catch { /* This browser may disable storage. */ }
  }
  return { data, error: null };
}

function Cover({ connection, world }: { connection: Connection; world: SchoolWorld }) {
  const { cover_bucket: bucket, cover_key: key } = world;
  const [cover, setCover] = useState<{ key: string; url: string }>();
  useEffect(() => {
    if (!bucket || !key) return;
    const request = new AbortController();
    let url: string | undefined;
    void connection.client.storage.from(bucket).download(key, {}, { signal: request.signal, cache: 'no-store' }).then(result => {
      if (!request.signal.aborted && result.data) {
        url = URL.createObjectURL(result.data);
        setCover({ key, url });
      }
    }, () => {});
    return () => { request.abort(); if (url) URL.revokeObjectURL(url); };
  }, [connection, bucket, key]);
  return <div className="beta-cover">{cover && cover.key === key ?
    <img src={cover.url} alt="" loading="lazy" /> : <span aria-hidden="true">{world.lesson_number}</span>}</div>;
}

type Access = ({ kind: 'trusted' } & SchoolWorkspaceProps) |
  { kind: 'basic'; learner: BasicLearner; connection: Connection | undefined };

export default function StudentWorkspace({ access, logout, online, saveLesson }: {
  access: Access; logout: () => void; online: boolean; saveLesson?: (slug: string) => void;
}) {
  const { connection } = access;
  const org = access.kind === 'trusted' ? access.identity.org_id : '';
  const [slug, setSlug] = useState(() => location.hash.split('/')[2] ?? '');
  const [audio] = useState(browserAudio);
  const key = access.kind === 'trusted' ? access.identity.profile_id : access.learner.group.id + ':' + online + ':' + Boolean(connection);
  const home = useSchoolData<StudentHome>(key, async signal => {
    if (access.kind === 'trusted') return rpc(access.connection).rpc('beta_student_home', { p_org: org }).abortSignal(signal);
    const result = await publicContent(connection, access.learner.group.id, undefined, signal);
    return { error: result.error, data: { class_name: access.learner.group.title, worlds: result.data, assignments_enabled: false } };
  });
  const world = home.data?.worlds.find(row => row.lesson_slug === slug);
  const localReview = LocalReview && connection?.environment.environment === 'local' && world?.local_review_key;
  const items = useSchoolData<Reading[]>(world ? key + ':' + world.version_id : '', async signal => access.kind === 'trusted' ?
    rpc(access.connection).rpc('beta_explore', { p_org: org, p_version: world?.version_id }).abortSignal(signal) :
    publicContent(connection, access.learner.group.id, world?.version_id, signal));
  const openedLesson = items.data?.length ? world?.lesson_slug : undefined;
  const exploreLayout = items.data?.[0]?.explore;
  const resume = access.kind === 'basic' && home.data?.worlds.find(row => row.lesson_slug === access.learner.lessonSlug);
  useEffect(() => {
    if (openedLesson) saveLesson?.(openedLesson);
  }, [openedLesson, saveLesson]);
  useEffect(() => {
    const navigate = () => { audio.stop(); setSlug(location.hash.split('/')[2] ?? ''); };
    window.addEventListener('hashchange', navigate);
    return () => { window.removeEventListener('hashchange', navigate); audio.stop(); };
  }, [audio]);
  return <div className="beta-workspace">
    <header className="beta-welcome"><div><h1>Hello, {access.kind === 'trusted' ? access.identity.display_name : access.learner.name}!</h1>
      <p>{access.kind === 'basic' ? 'Class: ' + access.learner.group.title : home.data?.class_name && 'Class: ' + home.data.class_name}</p></div>
      <details><summary><img src={milo} alt="" /> My account</summary>
        <a href="#student">Home</a>{' '}
        <button type="button" onClick={() => { audio.stop(); logout(); }}>Switch Student</button>{' '}
        <button type="button" onClick={() => { audio.stop(); logout(); }}>Log out</button>
      </details></header>
    {!online && <p role="status">You’re offline. You can open lessons saved on this device.</p>}
    {access.kind === 'basic' && online && <p>Ask your teacher for a private link to open schoolwork on this device.</p>}
    {home.error ? <p role="alert">We could not load your learning worlds. <button onClick={home.reload}>Try again</button></p> :
      !home.data ? <p role="status">Opening your learning worlds…</p> :
      slug ? world ? <section className="beta-panel"><a href="#student">Back to My Learning Worlds</a>
        <h2>{world.title}</h2><h3>Explore &amp; Learn</h3>
        {localReview ? <Suspense fallback={<p role="status">Opening Explore…</p>}>
          <LocalReview mode="explore" world={world} audio={audio} />
        </Suspense> : items.error ? <p role="alert">This lesson could not be opened.</p> :
          !items.data ? <p role="status">Opening the lesson…</p> :
            connection && exploreLayout?.schema === 'mirona-explore-1' ? <Suspense fallback={<p role="status">Opening Explore…</p>}>
              <PublishedExplore key={world.version_id} layout={exploreLayout} connection={connection} audio={audio} />
            </Suspense> : <ul className="beta-reading">{items.data.map(item =>
            <li key={item.id}><strong>{item.text}</strong>{item.example && <p>{item.example}</p>}
              <AudioControl cue={cue(item.id, item.text)} audio={audio} preferences={study} /></li>)}</ul>}
        {access.kind === 'trusted' && (localReview ? <Suspense fallback={<p role="status">Opening challenges…</p>}>
          <LocalReview mode="practice" world={world} audio={audio} connection={access.connection} org={org} />
        </Suspense> : LocalAssignmentPractice && access.connection.environment.environment === 'local' ?
          <Suspense fallback={<p role="status">Opening challenges…</p>}><LocalAssignmentPractice key={world.version_id}
            world={world} org={org} connection={access.connection} /></Suspense> : <><h3>Assigned Practice Challenges</h3><p>{home.data.assignments_enabled ?
          'This lesson has ' + (world.assigned ?? 0) + ' assigned challenges.' :
          'Practice challenges will open after school setup is complete.'}</p></>)}
        {access.kind === 'trusted' && <Suspense fallback={null}><StudentVideo key={world.lesson_id}
          connection={access.connection} org={org} student={access.identity.profile_id} lesson={world.lesson_id} /></Suspense>}
      </section> : <p role="status">This learning world is unavailable. <a href="#student">Back to My Learning Worlds</a></p> :
        <section><h2>My Learning Worlds</h2>
          {resume && <p><a className="auth-primary" href={'#student/lessons/' + resume.lesson_slug}>Continue {resume.title}</a></p>}
          {home.data.worlds.length ? <div className="beta-worlds">{home.data.worlds.map(row =>
            <article key={row.lesson_id}>{LocalReview && connection?.environment.environment === 'local' && row.local_review_key ?
              <Suspense fallback={null}><LocalReview mode="cover" world={row} /></Suspense> :
              connection && (access.kind === 'trusted' || row.cover_bucket === 'mirona-approved-v2' && row.cover_key) &&
                <Cover connection={connection} world={row} />}<div>
              <small>Lesson {row.lesson_number}</small><h3>{row.title}</h3><p>{row.summary}</p>
              {row.assigned !== undefined && row.completed !== undefined && <p>{row.completed} of {row.assigned} challenges completed</p>}
              <a className="auth-primary" href={'#student/lessons/' + row.lesson_slug}>Open lesson</a>
            </div></article>)}</div> : <p>Your teacher will let you know when your learning worlds are ready.</p>}
        </section>}
  </div>;
}
