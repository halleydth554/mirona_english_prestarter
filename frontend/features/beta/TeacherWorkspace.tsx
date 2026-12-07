import { useEffect, useState } from 'react';
import type { ReactNode } from 'react';
import { csv } from '../../domain/administration';
import { rpc } from '../auth/client';
import type { Connection } from '../auth/client';
import { GuardianConsent, VideoAdmin, VideoAssignmentEditor, VideoResults } from '../video/StaffVideo';
import { useSchoolData } from './workspace-data';
import type { SchoolWorld, SchoolWorkspaceProps } from './workspace-data';
import { AdminCatalog, AdminRecords, AssignmentQuestionBank } from './AdminWorkspace';
import { AssignmentQuestionPicker, SelectedQuestionPreview } from './AssignmentQuestionPicker';
import './staff-workspace.css';

type StaffClass = { id: string; title: string; public_student_login: boolean };
type Learner = { id: string; display_name: string; student_code: string | null; status: string; enrollment_id: string; login_name: string | null };
type Challenge = { exercise: string; count: number; question_ids?: string[]; attempt_limit?: number | null };
type PreviewQuestion = { id: string; prompt: string; options: { id: string; label: string }[] };
type Version = { revision: number; published: boolean; lesson_version_id: string; challenges: Challenge[] };
type Teaching = { available: Record<string, number>; can_publish: boolean; can_select_questions?: boolean; versions: Version[] };
type Result = { session_id: string; display_name: string; lesson: string; started_at: string; completed_at: string | null;
  attempts: number; first_correct: number; assignment_revision?: number; challenge?: number; challenge_attempt?: number; retries?: number };
const maxAttemptLimit = 2_147_483_647;
const exerciseName = (value: string) => value === 'choice' ? 'Multiple choice' : value.replaceAll('-', ' ').replace(/^./, letter => letter.toUpperCase());

const commonPages = [['overview', 'Overview'], ['classes', 'My Class'], ['lessons', 'Lessons'],
  ['assignments', 'Assignments'], ['results', 'Student Results'], ['reports', 'Reports'], ['settings', 'Settings']] as const;
const adminPages = [['overview', 'Overview'], ['classes', 'Classes'], ['students', 'Students'], ['teachers', 'Teachers'],
  ['curriculum', 'Curriculum'], ['questions', 'Question Bank'], ['media', 'Media Library'], ['results', 'Student Results'],
  ['reports', 'Reports'], ['audit', 'Audit Log'], ['settings', 'Settings']] as const;

const legacyPages: Record<string, string> = {
  'admin/lessons': 'curriculum', 'admin/bank-editor': 'questions', 'admin/system': 'audit',
  'teacher/assignment-builder': 'assignments', 'teacher/assignment-results': 'results', 'teacher/account': 'settings',
};

export default function TeacherWorkspace({ connection, identity, rosterVersion, onLearnerAdded, accounts }: SchoolWorkspaceProps & {
  rosterVersion: number; onLearnerAdded: () => void; accounts?: (mode: 'student' | 'teacher') => ReactNode;
}) {
  const org = identity.org_id;
  const admin = identity.role === 'admin';
  const pages = admin ? adminPages : commonPages;
  const [path, setPath] = useState(() => location.hash);
  const section = path.replace(/^#\/?/, '').split('/').slice(0, 2).join('/');
  const panel = pages.find(([key]) => section === `${identity.role}/${key}` || legacyPages[section] === key)?.[0] ?? 'overview';
  const classPage = panel === 'classes' || panel === 'students' || panel === 'curriculum' || panel === 'lessons' ||
    panel === 'assignments' || panel === 'results' || panel === 'reports';
  const [classId, setClass] = useState('');
  const [lessonId, setLesson] = useState('');
  const classes = useSchoolData<StaffClass[]>(classPage || panel === 'overview' ? org : '', async signal => {
    const table = connection.client.schema('mirona_v2').from('classes');
    const list = admin ? table.select('id,title,public_student_login') :
      table.select('id,title,public_student_login,teacher_class_assignments!inner(teacher_id)');
    if (!admin) {
      const now = new Date().toISOString();
      list.eq('teacher_class_assignments.teacher_id', identity.profile_id)
        .lte('teacher_class_assignments.started_at', now)
        .or(`ended_at.is.null,ended_at.gt.${now}`, { referencedTable: 'teacher_class_assignments' });
    }
    return list.eq('org_id', org).eq('status', 'active').order('title').abortSignal(signal);
  });
  const actualClass = classes.data?.find(row => row.id === classId) ?? classes.data?.[0];
  const catalog = useSchoolData<SchoolWorld[]>(actualClass && (panel === 'lessons' || panel === 'assignments') ? org + ':' + actualClass.id : '', async signal =>
    rpc(connection).rpc('staff_class_worlds', { p_org: org, p_class: actualClass?.id }).abortSignal(signal));
  const actualLesson = catalog.data?.find(row => row.lesson_id === lessonId) ?? catalog.data?.[0];
  const showRoster = panel === 'students' || (panel === 'classes' && !admin);
  const roster = useSchoolData<Learner[]>(showRoster && actualClass ? actualClass.id + ':' + rosterVersion : '',
    async signal => rpc(connection).rpc('beta_roster', { p_org: org, p_class: actualClass?.id }).abortSignal(signal));
  useEffect(() => {
    const sync = () => setPath(location.hash);
    window.addEventListener('hashchange', sync);
    return () => window.removeEventListener('hashchange', sync);
  }, []);
  return <div className="beta-workspace live-staff">
    <nav className="live-staff-nav" aria-label={admin ? 'Administrator navigation' : 'Teacher navigation'}>
      {pages.map(([key, label]) => <button type="button" key={key} aria-current={panel === key ? 'page' : undefined}
        onClick={() => { location.hash = `${identity.role}/${key}`; }}>{label}</button>)}
    </nav>
    <div className="live-staff-content">
    <h1>{admin ? 'Administrator workspace' : 'Teacher workspace'}</h1>
    {panel !== 'overview' && <h2 className="live-staff-title">{pages.find(([key]) => key === panel)?.[1]}</h2>}
    {classPage && <label>Class<select disabled={!actualClass} value={actualClass?.id ?? ''} onChange={event => setClass(event.target.value)}>
      {!actualClass && <option value="">{!classes.data && !classes.error ? 'Loading classes…' : 'No class available'}</option>}
      {classes.data?.map(row => <option key={row.id} value={row.id}>{row.title}</option>)}</select></label>
    }
    {classes.error ? <p role="alert">The class list could not be loaded. <button type="button" onClick={classes.reload}>Try again</button></p> :
      classPage && classes.data?.length === 0 && <p>{admin ? 'Create a class under Classes to get started.' : 'Ask an administrator to assign you to a class.'}</p>}
    {panel === 'overview' && (classes.data ? <>
      <p>{actualClass ? (admin ? `${classes.data.length} active classes.` : 'Open My Class to see the current roster.') :
        'No classes are available for this account.'}</p>
      <ul className="beta-reading">{classes.data.map(row => <li key={row.id}>
        <button type="button" onClick={() => { setClass(row.id); location.hash = `${identity.role}/classes`; }}>{row.title}</button>
        {admin && <small> {row.public_student_login ? 'Listed for Basic Practice' : 'Hidden from student sign-in'}</small>}
      </li>)}</ul>
    </> : !classes.error && <p role="status">Loading classes…</p>)}
    {showRoster && actualClass && <section className="beta-panel"><h2>{actualClass.title}</h2>
      {roster.error ? <p role="alert">Could not load this roster. <button type="button" onClick={roster.reload}>Try again</button></p> :
        !roster.data ? <p role="status">Loading roster…</p> : roster.data.length === 0 && <p>No learners are enrolled in this class.</p>}
      <ul className="beta-reading">{roster.data?.map(row => <LearnerName key={row.id} row={row} org={org} connection={connection} refresh={roster.reload} transfer={identity.role === 'admin' ? { from: actualClass.id, classes: classes.data ?? [] } : undefined} />)}</ul>
      <AddLearner key={actualClass.id} org={org} group={actualClass.id} connection={connection}
        refresh={onLearnerAdded} admin={identity.role === 'admin'} />
    </section>}
    {panel === 'students' && accounts?.('student')}
    {panel === 'classes' && admin &&
      <ClassSettings org={org} connection={connection} group={actualClass} refresh={classes.reload} select={setClass} />}
    {panel === 'teachers' && <><AdminRecords org={org} connection={connection} view="teachers" revision={rosterVersion} />{accounts?.('teacher')}</>}
    {panel === 'curriculum' && actualClass &&
      <AdminCatalog key={actualClass.id} org={org} connection={connection} group={actualClass} />}
    {panel === 'questions' && <AssignmentQuestionBank org={org} connection={connection} />}
    {(panel === 'media' || panel === 'audit') && <AdminRecords key={panel} org={org} connection={connection} view={panel} />}
    {(panel === 'lessons' || panel === 'assignments') && actualClass && (catalog.error ? <p role="alert">The lesson catalog could not be loaded. <button type="button" onClick={catalog.reload}>Try again</button></p> :
      !catalog.data ? <p role="status">Loading lessons…</p> : catalog.data.length === 0 && <p>No lessons are in this class curriculum. Ask an administrator to add a lesson.</p>)}
    {panel === 'lessons' && <ul className="beta-reading">{catalog.data?.map(row => <li key={row.lesson_id}>
      <strong>{row.title}</strong> · v{row.version}<p>{row.summary}</p></li>)}</ul>}
    {panel === 'assignments' && actualClass && actualLesson && <section className="beta-panel"><h2>Assignment Builder</h2>
      <label>Lesson<select value={actualLesson?.lesson_id ?? ''} onChange={event => setLesson(event.target.value)}>
        {catalog.data?.map(row => <option key={row.lesson_id} value={row.lesson_id}>{row.title}</option>)}</select></label>
      <AssignmentEditor key={actualClass.id + ':' + actualLesson.version_id} org={org}
        connection={connection} group={actualClass.id} world={actualLesson} />
      <VideoAssignmentEditor key={'video:' + actualClass.id + ':' + actualLesson.version_id} org={org}
        connection={connection} group={actualClass.id} version={actualLesson.version_id} />
    </section>}
    {(panel === 'results' || panel === 'reports') && actualClass &&
      <ClassResults key={panel + actualClass.id} connection={connection} org={org} group={actualClass.id} exportReport={panel === 'reports'} />}
    {panel === 'results' && actualClass && <VideoResults key={'video:' + actualClass.id} connection={connection} org={org} group={actualClass.id} />}
    {panel === 'settings' && admin && <VideoAdmin connection={connection} org={org} />}
    {panel === 'settings' && !admin && <p>Ask your school administrator for account or class access changes.</p>}
    </div>
  </div>;
}

function ClassSettings({ org, connection, group, refresh, select }: {
  org: string; connection: Connection; group?: StaffClass; refresh: () => void; select: (id: string) => void;
}) {
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  async function save(action: 'create_class' | 'set_class_public_practice', args: object) {
    setBusy(true); setMessage('');
    try {
      const reply = await rpc(connection).rpc(action, { ...args, p_org: org });
      if (reply.error) {
        if (reply.error.code === '23505') {
          setMessage('That class code is already in use.');
          return;
        }
        if (action === 'set_class_public_practice' && reply.error.code === '22023') {
          setMessage('Confirm the class is active, its roster has active learners, and the school has approved its public catalog.');
          return;
        }
        throw reply.error;
      }
      if (action === 'create_class') select(reply.data);
      refresh();
      setMessage(action === 'create_class' ? 'Class created.' : 'Student practice setting saved.');
    } catch { setMessage('Could not save the class settings.'); } finally { setBusy(false); }
  }
  return <section className="beta-panel"><h2>Class management</h2>
    {group && <ClassTeachers key={group.id} org={org} connection={connection} group={group} />}
    <details><summary>Create class</summary><form onSubmit={event => {
      event.preventDefault();
      const values = new FormData(event.currentTarget);
      void save('create_class', { p_title: values.get('title'), p_code: values.get('code') });
    }}><label>Class name<input name="title" required maxLength={80} /></label>
      <label>Class code<input name="code" required maxLength={16} pattern="[A-Za-z0-9\-]+" /></label>
      <button disabled={busy}>Create class</button></form></details>
    {group && <details key={group.id + ':' + group.public_student_login}><summary>Public student practice</summary>
      <p>Listing this class lets enrolled learners open Basic Practice with their name and class. Assigned schoolwork requires a private activation link.</p>
      <form onSubmit={event => {
        event.preventDefault();
        void save('set_class_public_practice', { p_class: group.id, p_enabled: !group.public_student_login });
      }}>
        {group.public_student_login ? <p>This class is listed on the student sign-in page.</p> :
          <label className="beta-remember"><input type="checkbox" required /> I have verified the roster and approve listing this class for Basic Practice.</label>}
        <button disabled={busy}>{group.public_student_login ? 'Hide class' : 'List class for Basic Practice'}</button>
      </form>
    </details>}
    {message && <p role="status">{message}</p>}
  </section>;
}

function ClassTeachers({ org, connection, group }: { org: string; connection: Connection; group: StaffClass }) {
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const scope = { p_org: org, p_class: group.id };
  const assignments = useSchoolData<{ assignment_id: string; teacher_id: string; display_name: string }[]>(
    group.id, async signal => rpc(connection).rpc('class_teacher_assignments', scope).abortSignal(signal),
  );
  const staff = useSchoolData<{ id: string; display_name: string }[]>(org, async signal => {
    const school = connection.client.schema('mirona_v2');
    const teachers = await school.from('teachers').select('id').eq('org_id', org).abortSignal(signal);
    if (teachers.error || !teachers.data?.length) return { error: teachers.error, data: [] };
    return school.from('profiles').select('id,display_name').eq('org_id', org).eq('status', 'active')
      .in('id', teachers.data.map(row => row.id)).order('display_name').abortSignal(signal);
  });
  const assigned = new Set(assignments.data?.map(row => row.teacher_id));
  const available = staff.data?.filter(person => !assigned.has(person.id)) ?? [];

  async function save(teacher: FormDataEntryValue | null, assignment?: string) {
    setBusy(true); setMessage('');
    try {
      const api = rpc(connection);
      const reply = assignment
        ? await api.rpc('change_teacher_assignment', { ...scope, p_assignment: assignment, p_replacement: teacher })
        : await api.rpc('assign_teacher', { ...scope, p_teacher: teacher });
      if (reply.error) {
        if (reply.error.code === '23505' || reply.error.code === '22023') {
          setMessage('The teacher or assignment has changed. Check the refreshed list and try again.');
          return;
        }
        throw reply.error;
      }
      setMessage(assignment ? (teacher ? 'Teacher replaced.' : 'Teacher removed from this class.') : 'Teacher assigned.');
    } catch { setMessage('Could not update teachers for this class.'); }
    finally { assignments.reload(); staff.reload(); setBusy(false); }
  }

  const teacherOptions = available.map(person => <option key={person.id} value={person.id}>
    {person.display_name}{staff.data?.some(other => other.id !== person.id && other.display_name === person.display_name)
      ? ' · ' + person.id.slice(-8) : ''}
  </option>);
  return <details open>
    <summary>Teachers assigned to {group.title}</summary>
    {assignments.error ? <p role="alert">Teacher assignments could not be loaded.</p> :
      !assignments.data ? <p role="status">Loading teacher assignments…</p> :
      assignments.data.length === 0 ? <p>No teachers assigned.</p> :
      <ul className="beta-reading">{assignments.data.map(row => <li key={row.assignment_id}>
        <strong>{row.display_name}</strong>
        {available.length > 0 && <form onSubmit={event => {
          event.preventDefault();
          void save(new FormData(event.currentTarget).get('teacher'), row.assignment_id);
        }}>
          <label>Replacement for {row.display_name}<select name="teacher" required defaultValue="">
            <option value="">Choose a teacher</option>{teacherOptions}
          </select></label>
          <button disabled={busy}>Replace teacher</button>
        </form>}
        <div className="beta-tools"><button type="button" disabled={busy} onClick={() => {
          if (window.confirm('Remove this teacher from the selected class?')) void save(null, row.assignment_id);
        }}>Remove teacher</button></div>
      </li>)}</ul>}
    {staff.error ? <p role="alert">Available teachers could not be loaded.</p> :
      assignments.data && staff.data && (available.length ? <form onSubmit={event => {
        event.preventDefault();
        void save(new FormData(event.currentTarget).get('teacher'));
      }}>
        <label>Add teacher<select name="teacher" required defaultValue="">
          <option value="">Choose a teacher</option>{teacherOptions}
        </select></label>
        <button disabled={busy}>Assign teacher</button>
      </form> : <p>{staff.data.length ? 'All available teachers are assigned.' :
        'Create a teacher profile under Connect an account. If invited, the teacher must accept before being assigned.'}</p>)}
    {message && <p role="status">{message}</p>}
  </details>;
}

function AddLearner({ org, group, connection, refresh, admin }: {
  org: string; group: string; connection: Connection; refresh: () => void; admin: boolean;
}) {
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState(false);
  return <details><summary>Add learner</summary><form onSubmit={event => {
    event.preventDefault();
    const form = event.currentTarget;
    const values = new FormData(form);
    setBusy(true); setNotice('');
    void rpc(connection).rpc('beta_add_student', { p_org: org, p_class: group, p_name: values.get('name'), p_code: values.get('code') })
      .then(reply => {
        if (reply.error) setNotice(reply.error.code === '23505' ? 'This student code is already in use.' : 'Could not add this learner.');
        else {
          form.reset();
          refresh();
          setNotice(admin ? 'Learner added. Use Connect an account → Learner without email to activate their account.' :
            'Learner added. Ask your administrator to connect a sign-in account.');
        }
        setBusy(false);
      }, () => { setNotice('Could not add this learner.'); setBusy(false); });
  }}><fieldset disabled={busy}>
    <label>Display name<input name="name" required maxLength={80} /></label>
    <label>Roster code<input name="code" required minLength={4} maxLength={16} autoComplete="off" /></label>
    <button type="submit">Add learner</button></fieldset>
    {notice && <p role="status">{notice}</p>}
  </form></details>;
}

function ClassResults({ group, org, connection, exportReport }: { group: string; org: string; connection: Connection; exportReport: boolean }) {
  const [exporting, setExporting] = useState(false);
  const [exportError, setExportError] = useState('');
  const results = useSchoolData<Result[]>(group, async signal => rpc(connection).rpc('beta_results', { p_org: org, p_class: group }).abortSignal(signal));
  const percent = (row: Result) => row.attempts ? Math.round(row.first_correct * 100 / row.attempts) + '%' : '—';
  function download(rows: string[][], filename: string) {
    const url = URL.createObjectURL(new Blob([csv(rows)], { type: 'text/csv;charset=utf-8' }));
    const anchor = document.createElement('a'); anchor.href = url; anchor.download = filename; anchor.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 0);
  }
  async function exportRoster() {
    setExporting(true); setExportError('');
    try {
      const result = await rpc(connection).rpc('export_roster', { p_org: org, p_class: group });
      if (result.error) {
        setExportError(result.error.code === '42501' ? 'Your account needs permission to export this roster.' : 'Could not export the class roster.');
        return;
      }
      const rows = result.data as { display_name: string; status: string }[];
      download([['Learner', 'Status'], ...rows.map(row => [row.display_name, row.status])], 'mirona-class-roster.csv');
    } catch { setExportError('Could not export the class roster.'); }
    finally { setExporting(false); }
  }
  return <section className="beta-panel"><h2>{exportReport ? 'Reports' : 'Student Results'}</h2>
    {exportReport && <button type="button" disabled={exporting} onClick={() => void exportRoster()}>Download class roster CSV</button>}
    {exportError && <p role="alert">{exportError}</p>}
    {results.error ? <p role="alert">Class results could not be loaded. <button type="button" onClick={results.reload}>Try again</button></p> : !results.data ? <p role="status">Opening results…</p> :
      results.data.length ? <>
        {exportReport && <button type="button" onClick={() => download([
          ['Learner', 'Lesson', 'Assignment version', 'Challenge', 'Attempt', 'First try', 'Retries', 'Started'],
          ...(results.data ?? []).map(row => [row.display_name, row.lesson, String(row.assignment_revision ?? ''), String(row.challenge ?? ''),
            String(row.challenge_attempt ?? ''), percent(row), String(row.retries ?? ''), row.started_at]),
        ], 'mirona-class-results.csv')}>Download results CSV</button>}
        <ul className="beta-reading">{results.data.map(row => <li key={row.session_id}>
          <strong>{row.display_name}</strong> · {row.lesson}<p>{row.completed_at ? 'Completed' : 'In progress'} · First try {percent(row)}</p>
          {row.assignment_revision && <p>Assignment v{row.assignment_revision} · Challenge {row.challenge} · Attempt {row.challenge_attempt ?? 1} · {row.retries} retries</p>}
          <small>{new Date(row.started_at).toLocaleDateString()}</small>
        </li>)}</ul>
      </> : <p>No reviewed school results are available for this class.</p>}
  </section>;
}

type Transfer = { from: string; classes: StaffClass[] };

function LearnerName({ row, org, connection, refresh, transfer }: {
  row: Learner; org: string; connection: Connection; refresh: () => void; transfer?: Transfer;
}) {
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  async function change(action: string, args: object) {
    setBusy(true); setMessage('');
    try {
      const reply = await rpc(connection).rpc(action, { p_org: org, ...args });
      if (!reply.error) refresh();
      else if (reply.error.code === '23505') setMessage('Choose a unique login name for this class.');
      else if (action === 'student_account_settings' && reply.error.message === 'Learner settings unavailable') {
        setMessage(transfer ? 'Check the login name. For a new learner, first use Connect an account → Learner without email.' :
          'Check the login name. For a new learner, ask your administrator to connect a sign-in account first.');
      } else if (reply.error.code === '42501') setMessage('Check that you have permission and the learner is still enrolled in this class.');
      else if (action === 'remove_student_from_class' && (reply.error.code === '40001' || reply.error.code === '22023')) {
        setMessage('The enrollment changed. Reload this class before trying again.');
      }
      else setMessage('Could not update this learner.');
    } catch { setMessage('Could not update this learner.'); } finally { setBusy(false); }
  }
  return <li><strong>{row.display_name}</strong> <small>{row.student_code ? row.student_code + ' · ' : ''}{row.status}</small>
    <details><summary>Edit display name</summary><form onSubmit={event => {
      event.preventDefault();
      void change('beta_rename_student', { p_student: row.id, p_name: new FormData(event.currentTarget).get('name') });
    }}><label>Display name<input name="name" required maxLength={80} defaultValue={row.display_name} /></label>
      <button disabled={busy}>Save name</button></form></details>
    <details><summary>Login name and account</summary>
      {row.status === 'inactive' && <p>{transfer ?
        'If this learner is new, create their sign-in account under Connect an account → Learner without email.' :
        'If this learner is new, ask your administrator to connect a sign-in account.'}</p>}
      <form onSubmit={event => {
      event.preventDefault();
      const data = new FormData(event.currentTarget);
      void change('student_account_settings', { p_enrollment: row.enrollment_id, p_login_name: data.get('login'),
        p_active: data.get('status') === 'active' });
    }}><label>Login name<input name="login" required maxLength={80} defaultValue={row.login_name ?? row.display_name} /></label>
      <label>Account status<select name="status" defaultValue={row.status}>
        <option value="active">Active</option><option value="inactive">Inactive</option>
      </select></label><button disabled={busy}>Save account settings</button></form></details>
    {transfer && transfer.classes.length > 1 && <details><summary>Move to another class</summary><form onSubmit={event => {
      event.preventDefault();
      void change('place_student', { p_student: row.id, p_class: new FormData(event.currentTarget).get('class'),
        p_expected_class: transfer.from });
    }}><label>New class<select name="class" required><option value="">Choose a class</option>
      {transfer.classes.filter(group => group.id !== transfer.from).map(group =>
        <option key={group.id} value={group.id}>{group.title}</option>)}</select></label>
      <button disabled={busy}>Move learner</button></form></details>}
    {transfer && <details><summary>Remove from this class</summary>
      <p>The learner will lose access to this class. Their account and previous results will stay on record.</p>
      <button type="button" disabled={busy} onClick={() => {
        if (window.confirm('Remove this learner from the selected class?')) {
          void change('remove_student_from_class', { p_class: transfer.from, p_enrollment: row.enrollment_id });
        }
      }}>Remove learner</button>
    </details>}
    {row.status === 'active' && <DeviceSettings key={row.enrollment_id} org={org} enrollment={row.enrollment_id} connection={connection} />}
    {transfer && row.status === 'active' && <GuardianConsent connection={connection} org={org} student={row.id} />}
    {message && <p role="alert">{message}</p>}
  </li>;
}

type Device = { id: string; issued_at: string; expires_at: string; status: 'active' | 'pending' | 'used' };

function DeviceSettings({ org, enrollment, connection }: { org: string; enrollment: string; connection: Connection }) {
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [link, setLink] = useState<{ url: string; expires: string; id: string }>();
  const target = { p_org: org, p_enrollment: enrollment };
  const devices = useSchoolData<Device[]>(open ? enrollment : '', async signal =>
    rpc(connection).rpc('student_devices', target).abortSignal(signal));

  async function issue() {
    setBusy(true); setLink(undefined); setMessage('');
    try {
      const reply = await rpc(connection).rpc('issue_student_device', target);
      if (reply.error || !/^[a-f0-9]{64}$/.test(reply.data?.token)) throw new Error('Link unavailable.');
      const url = new URL('./', location.href);
      url.hash = 'activate/' + reply.data.token;
      setLink({ url: url.href, expires: reply.data.expires_at, id: reply.data.id });
      devices.reload();
    } catch { setMessage('Could not create a private link. Check the learner account and your access.'); } finally { setBusy(false); }
  }

  async function revoke(id: string) {
    setBusy(true); setMessage('');
    try {
      const reply = await rpc(connection).rpc('revoke_student_device', { ...target, p_device: id });
      if (reply.error) throw reply.error;
      if (link?.id === id) setLink(undefined);
      devices.reload();
    } catch { setMessage('Could not revoke device access.'); } finally { setBusy(false); }
  }

  return <details onToggle={event => {
    const expanded = event.currentTarget.open;
    setOpen(expanded);
    if (!expanded) setLink(undefined);
  }}><summary>Device access</summary>
    <p>Share a private link with the learner’s parent or guardian.</p>
    <button type="button" disabled={busy} onClick={() => void issue()}>Create private activation link</button>
    {link && <div className="auth-codes">
      <label>Private activation link<input readOnly value={link.url} onFocus={event => event.currentTarget.select()} /></label>
      <p>Expires {new Date(link.expires).toLocaleString()}.</p>
      <button type="button" onClick={() => setLink(undefined)}>Hide link</button>
    </div>}
    {devices.error ? <p role="alert">Device access could not be loaded.</p> :
      devices.data?.map(device => <div key={device.id} className="beta-tools">
        <span>{device.status === 'active' ? 'Authorized device' : device.status === 'pending' ? 'Pending link' : 'Used link'} ?
          Issued {new Date(device.issued_at).toLocaleString()} ? Expires {new Date(device.expires_at).toLocaleString()}</span>
        <button type="button" disabled={busy} onClick={() => void revoke(device.id)}>Revoke access</button>
      </div>)}
    {message && <p role="alert">{message}</p>}
  </details>;
}

function AssignmentEditor({ connection, org, group, world }: { connection: Connection; org: string; group: string; world: SchoolWorld }) {
  const [saved, setSaved] = useState('');
  const data = useSchoolData<Teaching>(group + world.version_id, async () =>
    rpc(connection).rpc('beta_assignment_editor', { p_org: org, p_class: group, p_version: world.version_id }));
  return <>{saved && <p role="status">{saved}</p>}{data.error ? <p role="alert">Assignment configuration is unavailable.</p> : !data.data ?
    <p role="status">Opening assignment configuration…</p> :
    <AssignmentForm data={data.data} connection={connection} org={org} group={group} world={world} onSave={(revision, publish) => {
      setSaved(publish ? `Version ${revision} published to this class.` : `Version ${revision} saved as a draft.`);
      data.reload();
    }} />}</>;
}

function AssignmentForm({ data, connection, org, group, world, onSave }: {
  data: Teaching; connection: Connection; org: string; group: string; world: SchoolWorld; onSave: (revision: number, publish: boolean) => void;
}) {
  const latest = data.versions[0];
  const compatible = latest?.lesson_version_id === world.version_id;
  const [rows, setRows] = useState<Challenge[]>(compatible ? latest.challenges : []);
  const [message, setMessage] = useState('');
  const [preview, setPreview] = useState(false);
  const [pending, setPending] = useState(false);
  const localPreview = import.meta.env.DEV && connection.environment.environment === 'local';
  const manualBank = data.can_select_questions === true;
  const types = Object.keys(data.available);
  const valid = rows.length > 0 && rows.every(row => Number.isInteger(row.count) && row.count > 0 && row.count <= 100 &&
    row.count <= (data.available[row.exercise] ?? 0) && (!row.question_ids || row.question_ids.length === row.count) &&
    (row.attempt_limit == null || Number.isInteger(row.attempt_limit) && row.attempt_limit >= 1 && row.attempt_limit <= maxAttemptLimit));
  const previewCount = Math.max(0, ...rows.filter(row => row.exercise === 'choice' && !row.question_ids).map(row => row.count));
  const sampleCount = localPreview && preview && valid ? previewCount : 0;
  const sample = useSchoolData<PreviewQuestion[]>(sampleCount ? String(sampleCount) : '', async signal => rpc(connection)
    .rpc('preview_assignment_questions', { p_org: org, p_class: group, p_version: world.version_id, p_count: sampleCount }).abortSignal(signal));
  const update = (index: number, patch: Partial<Challenge>) => setRows(rows.map((row, i) => i === index ? { ...row, ...patch } : row));
  const chooseQuestions = (index: number, ids: string[]) => update(index, { question_ids: ids, count: ids.length });
  async function save(publish: boolean) {
    setPending(true); setMessage('');
    try {
      const reply = await rpc(connection).rpc('beta_save_assignment', { p_org: org, p_class: group, p_version: world.version_id,
        p_expected: latest?.revision ?? 0, p_challenges: rows, p_publish: publish });
      if (reply.error) setMessage('Changes could not be saved. Reload the configuration and check availability.');
      else onSave(reply.data, publish);
    } catch { setMessage('Could not reach the assignment service. Try again.'); }
    finally { setPending(false); }
  }
  return <><fieldset data-lesson={world.lesson_id} disabled={pending}>
    {manualBank && <fieldset className="assignment-sources"><legend>Question source</legend>
      <label className="beta-remember"><input type="radio" name="question-source" checked readOnly />Choose from Question Bank</label>
      <label className="beta-remember"><input type="radio" name="question-source" disabled />Create my own questions (planned)</label>
    </fieldset>}
    {rows.map((row, index) => <fieldset key={index}><legend>Challenge {index + 1}</legend>
      <label>Exercise<select value={row.exercise} onChange={event => update(index, row.question_ids ?
        { exercise: event.target.value, count: 0, question_ids: [] } : { exercise: event.target.value })}>
        {[...new Set([row.exercise, ...types])].map(type => <option key={type} value={type}>{exerciseName(type)}</option>)}</select></label>
      <label>Attempts allowed<select name="attempt-policy" value={row.attempt_limit === null ? 'unlimited' : 'limit'}
        onChange={event => update(index, { attempt_limit: event.target.value === 'unlimited' ? null : 1 })}>
        <option value="limit">Set a limit</option><option value="unlimited">Unlimited</option>
      </select></label>
      {row.attempt_limit !== null && <label>Maximum attempts<input type="number" name="attempt-limit" min={1} max={maxAttemptLimit} step={1}
        value={row.attempt_limit === 0 ? '' : row.attempt_limit ?? 1}
        onChange={event => update(index, { attempt_limit: Number(event.target.value) })} /></label>}
      {row.question_ids ? <AssignmentQuestionPicker key={row.exercise} connection={connection} org={org} group={group}
        version={world.version_id} exercise={row.exercise} selected={row.question_ids} onSelect={ids => chooseQuestions(index, ids)} /> : <>
        <label>Questions<input type="number" name="question-count" min={1} max={100} value={row.count || ''} onChange={event => update(index, { count: Number(event.target.value) })} /></label>
        <p>{data.available[row.exercise] ?? 0} eligible questions</p>
        {manualBank && <button type="button" onClick={() => chooseQuestions(index, [])}>Choose specific questions</button>}
      </>}
      <div className="beta-tools"><button type="button" onClick={() => setRows(rows.filter((_, i) => i !== index))}>Remove</button>
        <button type="button" disabled={rows.length >= 32} onClick={() => setRows([...rows.slice(0, index + 1), { ...row }, ...rows.slice(index + 1)])}>Duplicate</button>
        <button type="button" disabled={index === 0} onClick={() => setRows([...rows.slice(0, index - 1), row, rows[index - 1]!, ...rows.slice(index + 1)])}>Move up</button></div>
    </fieldset>)}
    <div className="beta-tools">
      <button type="button" disabled={!types.length || rows.length >= 32} onClick={() =>
        setRows([...rows, manualBank ? { exercise: types[0]!, count: 0, question_ids: [] } : { exercise: types[0]!, count: 1 }])}>Add challenge</button>
      <button type="button" onClick={() => setPreview(!preview)}>Preview as student</button>
      <button type="button" disabled={!valid} onClick={() => void save(false)}>Save Draft</button>
      <button type="button" disabled={!valid || !data.can_publish} onClick={() => void save(true)}>Publish Changes</button>
    </div>
  </fieldset>{!types.length && <p>Ask an administrator to approve a question for this lesson in Question Bank. Then reopen this assignment to build a draft.</p>}
    {!data.can_publish && connection.environment.environment !== 'local' && <p>Online publishing for scored assignments is awaiting school release.
      You can save a draft now. Once an assignment is published, learners open it from a device activated with their private link.</p>}
    {!data.can_publish && connection.environment.environment === 'local' && types.length > 0 &&
      <p>This lesson isn’t enabled for publishing in the local setup.</p>}
    {message && <p role="alert">{message}</p>}
    {preview && <section className="beta-panel"><h3>Assignment preview</h3>
      <ol>{rows.map((row, i) => <li key={i}>{exerciseName(row.exercise)} · {row.count} {row.count === 1 ? 'question' : 'questions'} · {
        row.attempt_limit === null ? 'Unlimited attempts' : (row.attempt_limit ?? 1) + ((row.attempt_limit ?? 1) === 1 ? ' attempt' : ' attempts')}
        {row.question_ids && <SelectedQuestionPreview connection={connection} org={org} group={group} version={world.version_id}
          exercise={row.exercise} selected={row.question_ids} />}
      </li>)}</ol>
      {sampleCount > 0 && (sample.error ? <p role="alert">Could not load the question preview. <button onClick={sample.reload}>Try again</button></p> :
        !sample.data ? <p role="status">Loading sample questions…</p> : <ol>{sample.data.map(question => <li key={question.id}>
          <strong>{question.prompt}</strong><ul>{question.options.map(option => <li key={option.id}>{option.label}</li>)}</ul>
        </li>)}</ol>)}
    </section>}
    <details><summary>Assignment history</summary><ul>{data.versions.map(row => <li key={row.revision}>
      Version {row.revision} · {row.published ? 'Published' : 'Draft'}
      {row.lesson_version_id === world.version_id && <button type="button" onClick={() => setRows(row.challenges)}>Use this configuration</button>}
    </li>)}</ul></details>
  </>;
}
