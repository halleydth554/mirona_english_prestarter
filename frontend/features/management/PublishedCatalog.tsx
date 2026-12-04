import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router';
import { lessonEntries, lessonPath } from '../../domain/catalog';
import type { Curriculum } from '../../domain/catalog';
import { Empty, Panel } from './components';
import { previewStudentCatalog } from './state';

const base = '/student-catalog';

export function PublishedCatalog() {
  const { '*': trail } = useParams();
  const [catalog, setCatalog] = useState<Curriculum[]>();
  const [error, setError] = useState(false);
  useEffect(() => {
    let subscribed = true;
    void previewStudentCatalog().then(items => { if (subscribed) setCatalog(items); },
      () => { if (subscribed) setError(true); });
    return () => { subscribed = false; };
  }, []);
  const entries = catalog ? lessonEntries(catalog) : [];
  const selected = entries.find(({ course, unit, lesson }) => lessonPath(course, unit, lesson) === '/' + trail);
  return <main className="staff-main">
    <p><span className="preview-tag">Development preview</span> <span className="demo-label">Synthetic data</span></p>
    <h1>{selected?.lesson.title ?? 'Student catalog preview'}</h1>
    {error ? <p role="alert">The published catalog could not load.</p> : !catalog ? <p role="status">Loading lessons…</p> :
      selected ? <Panel title={'Lesson · v' + selected.lesson.version}>
        <p>{selected.lesson.summary}</p><ul>{selected.lesson.objectives.map(objective => <li key={objective}>{objective}</li>)}</ul>
        <Link to={base}>All published lessons</Link>
      </Panel> : trail ? <Empty title="This lesson is unavailable." /> : entries.length ? <Panel title="Published lessons">
        <ul className="manage-list">{entries.map(({ course, unit, lesson }) => <li key={lesson.id}>
          <div><Link className="record-link" to={base + lessonPath(course, unit, lesson)}>{lesson.title}</Link>
            <small>{course.title} / {unit.title}</small></div><span>v{lesson.version}</span>
        </li>)}</ul>
      </Panel> : <Empty title="No published lessons." />}
  </main>;
}
