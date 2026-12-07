import { useState } from 'react';
import type { FormEvent } from 'react';
import { rpc } from '../auth/client';
import type { Connection } from '../auth/client';
import { useSchoolData } from './workspace-data';
import type { SchoolWorld } from './workspace-data';

type School = { connection: Connection; org: string };
type LessonVersion = { id: string; title: string; summary: string; version: number; status: string };
type RepublishStatus = 'available' | 'active_version' | 'no_release_history' | 'permission_required';
const republishReasons = {
  active_version: 'Another version of this lesson is already published.',
  no_release_history: 'This version has no recorded publication or archive event.',
  permission_required: 'Your account needs permission to publish lessons.',
};
const pageSize = 40;
const labels = (value: string) => value.replaceAll('_', ' ').replaceAll('-', ' ');

type ReviewQuestion = { id: string; payload: { prompt: string | { instruction: string; text?: string };
  correctOption: string; options: { id: string; label: string }[] } };
const questionPrompt = (prompt: ReviewQuestion['payload']['prompt']) => typeof prompt === 'string' ? prompt :
  [prompt.instruction, prompt.text].filter(Boolean).join(' ');

export function AssignmentQuestionBank({ connection, org }: School) {
  const [version, setVersion] = useState('');
  const [pending, setPending] = useState(false);
  const [revision, setRevision] = useState(0);
  const [approvedPage, setApprovedPage] = useState(0);
  const [message, setMessage] = useState('');
  const lessons = useSchoolData<SchoolWorld[]>(org, async signal => rpc(connection).rpc('beta_worlds', { p_org: org }).abortSignal(signal));
  const review = useSchoolData<ReviewQuestion[]>(version ? `${org}:${version}:${revision}` : '', async signal => connection.client.schema('mirona_v2')
    .from('question_versions').select('id,payload').eq('org_id', org).eq('status', 'in_review').eq('registry_key', 'choice')
    .eq('payload->>targetVersion', version).order('id').limit(pageSize).abortSignal(signal));
  const approved = useSchoolData<ReviewQuestion[]>(version ? `${org}:${version}:${revision}:${approvedPage}` : '',
    async signal => connection.client.schema('mirona_v2').from('question_versions').select('id,payload')
      .eq('org_id', org).eq('status', 'published').eq('payload->>targetVersion', version)
      .order('id').range(approvedPage * pageSize, (approvedPage + 1) * pageSize - 1).abortSignal(signal));

  async function save(event: FormEvent<HTMLFormElement> | undefined, id?: string) {
    event?.preventDefault();
    if (pending) return;
    const form = event?.currentTarget;
    const input = form && new FormData(form);
    if (id && !window.confirm('Approve this question for class assignment drafts?')) return;
    setPending(true); setMessage('');
    try {
      const result = id ? await rpc(connection).rpc('publish_assignment_question', { p_org: org, p_question: id }) :
        await rpc(connection).rpc('submit_assignment_question', { p_org: org, p_version: version, p_prompt: input?.get('prompt'),
          p_options: input?.getAll('option'), p_correct: Number(input?.get('correct')) });
      if (result.error) {
        setMessage(result.error.code === '42501' ? 'Your account needs the required curriculum permissions.' :
          result.error.code === '22023' ? (id ? 'The question or its lesson version is no longer available.' :
            'Check the published lesson, prompt and four distinct answer choices.') : 'Could not save the question. Try again.');
        return;
      }
      form?.reset();
      setMessage(id ? 'Question approved. Teachers can now use it in assignment drafts.' : 'Question submitted for review.');
      setRevision(value => value + 1);
    } catch { setMessage('Could not save the question. Try again.'); }
    finally { setPending(false); }
  }

  return <>
    <section className="beta-panel"><h3>Assignment questions</h3>
      <label>Published lesson<select value={version} onChange={event => { setVersion(event.target.value); setApprovedPage(0); setMessage(''); }} disabled={pending || !lessons.data?.length}>
        <option value="">{lessons.data?.length === 0 ? 'No reviewed lessons' : 'Choose a lesson'}</option>
        {lessons.data?.map(lesson => <option key={lesson.version_id} value={lesson.version_id}>{lesson.title} · v{lesson.version}</option>)}
      </select></label>
      {lessons.error && <p role="alert">Could not load lessons. <button type="button" onClick={lessons.reload}>Try again</button></p>}
      {version && <><form key={version} onSubmit={event => void save(event)}>
        <fieldset disabled={pending}>
          <label>Question prompt<textarea name="prompt" required maxLength={480} /></label>
          {[1, 2, 3, 4].map(number => <label key={number}>Option {number}<input name="option" required maxLength={160} /></label>)}
          <label>Correct option<select name="correct" required defaultValue=""><option value="">Choose an option</option>
            {[1, 2, 3, 4].map(number => <option key={number} value={number}>Option {number}</option>)}
          </select></label>
          <button type="submit">Submit question for review</button>
        </fieldset>
      </form>
      <h3>Questions awaiting review</h3>
      {review.error ? <p role="alert">Could not load the review queue. <button onClick={review.reload}>Try again</button></p> :
        !review.data ? <p role="status">Loading questions…</p> : review.data.length ? <ul className="beta-reading">
          {review.data.map(question => <li key={question.id}><strong>{questionPrompt(question.payload.prompt)}</strong>
            <ol>{question.payload.options.map(option => <li key={option.id}>{option.label}{option.id === question.payload.correctOption && ' (correct)'}</li>)}</ol>
            <button type="button" disabled={pending} onClick={() => void save(undefined, question.id)}>Approve question</button>
          </li>)}
        </ul> : <p>No questions awaiting review for this lesson.</p>}
      <h3>Approved questions for this version</h3>
      {approved.error ? <p role="alert">Could not load approved questions. <button onClick={approved.reload}>Try again</button></p> :
        !approved.data ? <p role="status">Loading approved questions…</p> : approved.data.length ?
          <ul className="beta-reading">{approved.data.map(question => <li key={question.id}>
            <strong>{questionPrompt(question.payload.prompt)}</strong>
            <p>Correct answer: {question.payload.options.find(option => option.id === question.payload.correctOption)?.label}</p>
          </li>)}</ul> : <p>No approved questions on this page.</p>}
      <PageControls page={approvedPage} count={approved.data?.length} onPage={setApprovedPage} />
      </>}
      {message && <p role="status">{message}</p>}
    </section>
    <AdminRecords connection={connection} org={org} view="questions" revision={revision} />
  </>;
}

function PageControls({ page, count, onPage }: { page: number; count?: number; onPage: (page: number) => void }) {
  return <div className="beta-tools">
    {page > 0 && <button type="button" onClick={() => onPage(page - 1)}>Previous page</button>}
    {count === pageSize && <button type="button" onClick={() => onPage(page + 1)}>Next page</button>}
  </div>;
}

export function AdminCatalog({ connection, org, group }: School & { group: { id: string; title: string } }) {
  const lessons = useSchoolData<(SchoolWorld & { included: boolean })[]>(org + ':' + group.id, async signal =>
    rpc(connection).rpc('class_curriculum', { p_org: org, p_class: group.id }).abortSignal(signal));
  const [pending, setPending] = useState<string>();
  const [message, setMessage] = useState('');
  const [libraryOpen, setLibraryOpen] = useState(false);

  async function setIncluded(lesson: SchoolWorld & { included: boolean }) {
    if (lesson.included && !window.confirm('Remove this lesson and its active assignments from ' + group.title + '?')) return;
    setPending(lesson.version_id);
    setMessage('');
    try {
      const reply = await rpc(connection).rpc('set_class_curriculum_lesson', {
        p_org: org, p_class: group.id, p_version: lesson.version_id, p_included: !lesson.included,
      });
      if (reply.error) {
        setMessage(reply.error.code === '42501' ? 'Your account needs permission to publish to a class curriculum.' :
          'Could not update this lesson. Refresh the curriculum and try again.');
        return;
      }
      setMessage(lesson.included ? 'Lesson removed from ' + group.title + '.' : 'Lesson added to ' + group.title + '.');
      lessons.reload();
    } catch { setMessage('Could not update this class curriculum. Try again.'); }
    finally { setPending(undefined); }
  }

  return <>
    <section className="beta-panel"><h3>{group.title} curriculum</h3>
      {lessons.error ? <p role="alert">Could not load this class curriculum. <button type="button" onClick={lessons.reload}>Try again</button></p> :
        !lessons.data ? <p role="status">Loading curriculum…</p> : !lessons.data.length ? <p>No reviewed lessons are available to add.</p> :
        <ul className="beta-reading">{lessons.data.map(lesson => <li key={lesson.version_id}>
          <strong>{lesson.title}</strong> · v{lesson.version} · {lesson.included ? 'In this class' : 'Available to add'}
          <p>{lesson.summary}</p>
          <button type="button" disabled={!!pending} onClick={() => void setIncluded(lesson)}>
            {lesson.included ? 'Remove from class' : 'Add to class'}</button>
        </li>)}</ul>}
      {message && <p role="status">{message}</p>}
    </section>
    <details className="beta-panel" onToggle={event => setLibraryOpen(event.currentTarget.open)}><summary>School lesson library</summary>
      <p>Manage approved lesson versions that are available to add to a class.</p>
      {libraryOpen && <SchoolLessonLibrary connection={connection} org={org} />}
    </details>
  </>;
}

function SchoolLessonLibrary({ connection, org }: School) {
  const [page, setPage] = useState(0);
  const lessons = useSchoolData<LessonVersion[]>(`${org}:${page}`, async signal => connection.client.schema('mirona_v2')
    .from('lesson_versions').select('id,title,summary,version,status')
    .eq('org_id', org).order('title').order('version', { ascending: false })
    .order('id').range(page * pageSize, (page + 1) * pageSize - 1).abortSignal(signal));
  const archived = lessons.data?.filter(row => row.status === 'archived').map(row => row.id) ?? [];
  const eligibility = useSchoolData<{ version_id: string; republish_status: RepublishStatus }[]>(archived.join(':'), async signal =>
    rpc(connection).rpc('lesson_republish_status', { p_org: org, p_versions: archived }).abortSignal(signal));
  const statuses = new Map(eligibility.data?.map(row => [row.version_id, row.republish_status]));
  return <section className="beta-panel">
    {lessons.error ? <p role="alert">Curriculum could not be loaded. <button onClick={lessons.reload}>Try again</button></p> :
      !lessons.data ? <p role="status">Loading curriculum…</p> : lessons.data.length ?
        <ul className="beta-reading">{lessons.data.map(row => <LessonRow key={row.id + row.status} row={row} org={org}
          republishStatus={statuses.get(row.id)} connection={connection} refresh={lessons.reload} />)}</ul> :
        <p>No lesson versions are visible to this account.</p>}
    {eligibility.error && <p role="alert">Could not check whether archived lessons can be republished. <button onClick={eligibility.reload}>Try again</button></p>}
    <PageControls page={page} count={lessons.data?.length} onPage={setPage} />
  </section>;
}

function LessonRow({ row, connection, org, refresh, republishStatus }: School & {
  row: LessonVersion; refresh: () => void; republishStatus?: RepublishStatus;
}) {
  const [pending, setPending] = useState(false);
  const [failure, setFailure] = useState('');
  const scope = { p_org: org, p_version: row.id };
  async function change(action: 'edit' | 'submit' | 'return' | 'publish' | 'archive' | 'republish', event?: FormEvent<HTMLFormElement>) {
    event?.preventDefault();
    const form = event ? new FormData(event.currentTarget) : undefined;
    if (action === 'publish' && !window.confirm('Publish this version to the school catalog?')) return;
    if (action === 'republish' && !window.confirm('Restore this archived version to the school catalog?')) return;
    if (action === 'archive' && !window.confirm('Remove this published version from the school catalog?')) return;
    setPending(true); setFailure('');
    try {
      const result = await (action === 'edit' && form ? rpc(connection).rpc('edit_draft', {
        ...scope, p_title: form.get('title'), p_summary: form.get('summary'),
      }) : rpc(connection).rpc('release_lesson', { ...scope, p_action: action }));
      if (!result.error) { refresh(); return; }
      setFailure(result.error.code === '42501' ? 'This action requires a curriculum permission.' :
        result.error.code === '55006' ? 'This version is still in a class curriculum. Manage its availability from the class curriculum.' :
        (action === 'publish' || action === 'republish') && result.error.message === 'Review required before publishing' ?
          'Check the lesson review, placement and approved assets before publishing.' :
        action === 'republish' && result.error.message === 'Another version is active' ? republishReasons.active_version :
        action === 'republish' && result.error.message === 'No release history for this version' ? republishReasons.no_release_history :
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
      {row.status === 'archived' && republishStatus === 'available' &&
        <button disabled={pending} onClick={() => void change('republish')}>Republish lesson</button>}
    </div>
    {row.status === 'archived' && republishStatus && republishStatus !== 'available' && <small>{republishReasons[republishStatus]}</small>}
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
