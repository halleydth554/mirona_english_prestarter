import { useState } from 'react';
import type { FormEvent } from 'react';
import { rpc } from '../auth/client';
import type { Connection } from '../auth/client';
import { useSchoolData } from './workspace-data';

type School = { connection: Connection; org: string };
type LessonVersion = { id: string; title: string; summary: string; version: number; status: string };
const pageSize = 40;
const labels = (value: string) => value.replaceAll('_', ' ').replaceAll('-', ' ');

function PageControls({ page, count, onPage }: { page: number; count?: number; onPage: (page: number) => void }) {
  return <div className="beta-tools">
    {page > 0 && <button type="button" onClick={() => onPage(page - 1)}>Previous page</button>}
    {count === pageSize && <button type="button" onClick={() => onPage(page + 1)}>Next page</button>}
  </div>;
}

export function AdminCatalog({ connection, org }: School) {
  const [page, setPage] = useState(0);
  const lessons = useSchoolData<LessonVersion[]>(`${org}:${page}`, async signal => connection.client.schema('mirona_v2')
    .from('lesson_versions').select('id,title,summary,version,status').eq('org_id', org).order('title').order('version', { ascending: false })
    .order('id').range(page * pageSize, (page + 1) * pageSize - 1).abortSignal(signal));
  return <section className="beta-panel">
    {lessons.error ? <p role="alert">Curriculum could not be loaded. <button onClick={lessons.reload}>Try again</button></p> :
      !lessons.data ? <p role="status">Loading curriculum…</p> : lessons.data.length ?
        <ul className="beta-reading">{lessons.data.map(row => <LessonRow key={row.id + row.status} row={row} org={org} connection={connection} refresh={lessons.reload} />)}</ul> :
        <p>No lesson versions are visible to this account.</p>}
    <PageControls page={page} count={lessons.data?.length} onPage={setPage} />
  </section>;
}

function LessonRow({ row, connection, org, refresh }: School & { row: LessonVersion; refresh: () => void }) {
  const [pending, setPending] = useState(false);
  const [failure, setFailure] = useState('');
  const scope = { p_org: org, p_version: row.id };
  async function change(action: 'edit' | 'submit' | 'return' | 'publish' | 'archive', event?: FormEvent<HTMLFormElement>) {
    event?.preventDefault();
    const form = event ? new FormData(event.currentTarget) : undefined;
    if (action === 'publish' && !window.confirm('Publish this version to the school catalog?')) return;
    if (action === 'archive' && !window.confirm('Remove this published version from the school catalog?')) return;
    setPending(true); setFailure('');
    try {
      const result = await (action === 'edit' && form ? rpc(connection).rpc('edit_draft', {
        ...scope, p_title: form.get('title'), p_summary: form.get('summary'),
      }) : rpc(connection).rpc('release_lesson', { ...scope, p_action: action }));
      if (!result.error) { refresh(); return; }
      setFailure(result.error.code === '42501' ? 'This action requires a curriculum permission.' :
        action === 'publish' && result.error.code === '22023' ? 'Check the lesson review, placement and approved assets before publishing.' :
        'The lesson version could not be updated. Check its current status.');
    } catch { setFailure('The lesson version could not be updated. Try again.'); }
    finally { setPending(false); }
  }
  return <li><strong>{row.title}</strong> · v{row.version} · {labels(row.status)}<p>{row.summary}</p>
    {row.status === 'draft' && <details><summary>Edit draft</summary><form onSubmit={event => void change('edit', event)}>
      <fieldset disabled={pending}>
        <label>Title<input name="title" required maxLength={80} defaultValue={row.title} /></label>
        <label>Summary<textarea name="summary" required maxLength={400} defaultValue={row.summary} /></label>
        <button>Save draft</button>
      </fieldset>
    </form></details>}
    <div className="beta-tools">
      {row.status === 'draft' && <button disabled={pending} onClick={() => void change('submit')}>Submit for review</button>}
      {row.status === 'in_review' && <><button disabled={pending} onClick={() => void change('return')}>Return to draft</button>
        <button disabled={pending} onClick={() => void change('publish')}>Publish lesson</button></>}
      {row.status === 'published' && <button disabled={pending} onClick={() => void change('archive')}>Archive lesson</button>}
    </div>
    {failure && <p role="alert">{failure}</p>}
  </li>;
}

const recordViews = {
  teachers: { table: 'teachers', columns: 'id,profiles!inner(display_name,status)', order: 'id', headers: ['Teacher', 'Status'] },
  questions: { table: 'question_versions', columns: 'id,registry_key,skill_key,difficulty,version,status', order: 'registry_key',
    headers: ['Exercise', 'Skill', 'Difficulty', 'Version', 'Status'] },
  media: { table: 'media_assets', columns: 'id,kind,object_key,license,status', order: 'kind', headers: ['Type', 'Asset', 'License', 'Status'] },
  audit: { table: 'audit_events', columns: 'id,action,resource_type,happened_at', order: 'happened_at', headers: ['Action', 'Resource', 'Date'] },
};
type RecordView = keyof typeof recordViews;
type RecordRow = { id: string; profiles?: { display_name: string; status: string }; registry_key?: string; skill_key?: string; difficulty?: string;
  version?: number; status?: string; kind?: string; object_key?: string; license?: string; action?: string; resource_type?: string; happened_at?: string };

function cells(view: RecordView, row: RecordRow) {
  if (view === 'teachers') return [row.profiles?.display_name, row.profiles?.status];
  if (view === 'questions') return [labels(row.registry_key ?? ''), labels(row.skill_key ?? ''), row.difficulty, row.version, row.status];
  if (view === 'media') return [row.kind, row.object_key?.split('/').at(-1), row.license, row.status];
  return [labels(row.action ?? ''), labels(row.resource_type ?? ''), row.happened_at && new Date(row.happened_at).toLocaleString()];
}

export function AdminRecords({ connection, org, view, revision = 0 }: School & { view: RecordView; revision?: number }) {
  const [page, setPage] = useState(0);
  const { table, columns, order, headers } = recordViews[view];
  const records = useSchoolData<RecordRow[]>(`${org}:${view}:${page}:${revision}`, async signal => connection.client.schema('mirona_v2')
    .from(table).select(columns).eq('org_id', org).order(order, { ascending: view !== 'audit' })
    .order('id').range(page * pageSize, (page + 1) * pageSize - 1).abortSignal(signal));
  return <section className="beta-panel">
    {records.error ? <p role="alert">Records could not be loaded. <button onClick={records.reload}>Try again</button></p> :
      !records.data ? <p role="status">Loading records…</p> : records.data.length ?
        <div className="live-staff-table"><table><thead><tr>{headers.map(header => <th scope="col" key={header}>{header}</th>)}</tr></thead>
          <tbody>{records.data.map(row => <tr key={row.id}>{cells(view, row).map((cell, index) => <td key={headers[index]}>{cell}</td>)}</tr>)}</tbody>
        </table></div> : <p>No records are visible to this account.</p>}
    <PageControls page={page} count={records.data?.length} onPage={setPage} />
  </section>;
}
