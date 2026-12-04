import { useEffect, useState } from 'react';
import { Link, useParams, useSearchParams } from 'react-router';
import type { StudentReport } from '../../domain/administration';
import { lessonEntries } from '../../domain/catalog';
import { Badge, CommandForm, DataTable, dateLabel, downloadCsv, Empty, PageHeader, Panel, value } from './components';
import { useManagement } from './state';

export function Assignments() {
  const { actor, change, data, repository } = useManagement();
  const [classId, setClassId] = useState('');
  const lessons = lessonEntries(data.curriculum);
  const active = data.classes.filter(row => row.status === 'active');
  return <>
    <PageHeader title="Assignments" detail="Assign a published lesson and review existing assignments." action={<Link to="/teacher/assignment-builder">Open Assignment Builder</Link>} />
    <div className="manage-columns">
      <Panel title="Assign a lesson">
        {active.length && lessons.length ? <CommandForm label="Assign lesson" commit={form => change(repository.assignLesson(
          actor, value(form, 'class'), value(form, 'lesson'), value(form, 'due'),
        ))}>
          <label>Class<select name="class" required><option value="">Select a class</option>
            {active.map(row => <option key={row.id} value={row.id}>{row.title}</option>)}</select></label>
          <label>Published lesson<select name="lesson" required><option value="">Select a lesson</option>
            {lessons.map(({ lesson }) => <option key={lesson.id} value={lesson.id}>{lesson.title} · v{lesson.version}</option>)}</select></label>
          <label>Due date <span className="manage-muted">(optional)</span><input name="due" type="date" /></label>
        </CommandForm> : <Empty title="No active class or published lesson available." />}
      </Panel>
      <Panel title="Assignment scope">
        <p>This preview shows lessons assigned to your classes. Each assignment keeps the activity IDs and the exact lesson version used when it was created.</p>
        <Link to="../classes">View my classes</Link>
      </Panel>
    </div>
    <h2>Assigned lessons</h2>
    <DataTable title="Assignments" id={row => row.id} rows={data.assignments.filter(row => !classId || row.classId === classId)}
      search={row => row.title} empty="No assignments for the selected class." filters={<label>Class<select value={classId}
        onChange={event => setClassId(event.target.value)}><option value="">All my classes</option>
        {data.classes.map(row => <option key={row.id} value={row.id}>{row.title}</option>)}</select></label>}
      columns={[
        { title: 'Lesson', cell: row => row.title, orderBy: row => row.title },
        { title: 'Class', cell: row => data.classes.find(group => group.id === row.classId)?.title },
        { title: 'Activities', cell: row => row.activityIds.length },
        { title: 'Created', cell: row => dateLabel(row.createdAt), orderBy: row => row.createdAt },
        { title: 'Due', cell: row => row.dueDate ? dateLabel(row.dueDate) : '—' },
      ]} />
  </>;
}

export function TeacherStudent() {
  const { studentId } = useParams();
  const [query] = useSearchParams();
  const { data } = useManagement();
  const student = data.students.find(row => row.id === studentId);
  const placements = data.enrollments.filter(row => row.studentId === studentId);
  const requested = query.get('class');
  const current = requested ? placements.find(row => row.classId === requested) :
    placements.find(row => !row.endedAt) ?? placements[0];
  if (!student || !current) return <><PageHeader title="Student unavailable" /><Empty title="This student could not be found in your classes." /></>;
  return <TeacherStudentReport key={student.id + ':' + current.classId} studentId={student.id} classId={current.classId} />;
}

function TeacherStudentReport({ studentId, classId }: { studentId: string; classId: string }) {
  const { actor, data, repository, change } = useManagement();
  const [report, setReport] = useState<StudentReport>();
  const [error, setError] = useState('');
  const lessons = lessonEntries(data.curriculum);
  const enrollment = data.enrollments.find(row => row.studentId === studentId && row.classId === classId && !row.endedAt);
  useEffect(() => {
    let active = true;
    void repository.studentReport(actor, { classId, studentId }).then(result => { if (active) setReport(result); },
      () => { if (active) setError('The student report is unavailable.'); });
    return () => { active = false; };
  }, [actor, repository, studentId, classId]);
  if (error) return <p className="manage-error" role="alert">{error}</p>;
  if (!report) return <p role="status">Loading student report…</p>;
  return <>
    <PageHeader title={report.student.displayName} detail={data.classes.find(row => row.id === classId)?.title}
      parent={{ to: '../students', label: 'Students' }} action={<Badge value={report.student.status} />} />
    <Panel title="Learning progress">
      <CommandForm label="Apply filters" reset={false} success="Filters applied." commit={async form => setReport(await repository.studentReport(actor, {
        classId, studentId, lessonId: value(form, 'lesson') || undefined, from: value(form, 'from'), to: value(form, 'to'),
      }))}>
        <div className="table-controls">
          <label>Lesson<select name="lesson"><option value="">All lessons</option>
            {lessons.map(({ lesson }) => <option key={lesson.id} value={lesson.id}>{lesson.title}</option>)}</select></label>
          <label>From<input name="from" type="date" /></label><label>Through<input name="to" type="date" /></label>
        </div>
      </CommandForm>
      <Empty title="No learning results available." detail="Progress, accuracy and skill breakdowns appear when verified learning events are available." />
    </Panel>
    <div className="manage-columns">
      <Panel title="Enrollment history">{report.enrollmentHistory.length ? <ul className="manage-list">{report.enrollmentHistory.map(row =>
        <li key={row.id}><span>{data.classes.find(group => group.id === row.classId)?.title}</span>
          <span>{dateLabel(row.startedAt)} – {row.endedAt ? dateLabel(row.endedAt) : 'Present'}</span></li>)}</ul> : <Empty title="No enrollment history." />}</Panel>
      <Panel title="Teacher comments">
        {report.comments.length ? <ul className="manage-list comment-list">{report.comments.map(row =>
          <li key={row.id}><p>{row.body}</p><small>{dateLabel(row.createdAt)}</small></li>)}</ul> : <Empty title="No comments for this view." />}
        {enrollment && <CommandForm label="Add comment" commit={async form => {
          await change(repository.addComment(actor, classId, studentId, value(form, 'comment')));
          setReport(await repository.studentReport(actor, { classId, studentId }));
        }}>
          <label>Comment<textarea name="comment" required maxLength={500} placeholder="Use synthetic notes only." /></label>
        </CommandForm>}
      </Panel>
    </div>
  </>;
}

export function Analytics({ byQuestion = false }: { byQuestion?: boolean }) {
  const { data } = useManagement();
  const [classId, setClassId] = useState('');
  return <>
    <PageHeader title={byQuestion ? 'Question Performance' : 'Learning Analytics'} detail={byQuestion ?
      'Review first responses and retry patterns by question version when results are available.' :
      'Review lesson completion, first-attempt accuracy and skills across your classes.'} />
    <Panel title="Scope"><div className="table-controls">
      <label>Class<select value={classId} onChange={event => setClassId(event.target.value)}>
        <option value="">Select a class</option>{data.classes.map(row => <option value={row.id} key={row.id}>{row.title}</option>)}</select></label>
    </div><Empty title={classId ? 'No verified learning events for this class.' : 'Choose one of your classes.'}
      detail={classId ? 'The preview has roster and assignment data only.' : undefined} /></Panel>
  </>;
}

export function Reports() {
  const { data, repository, actor } = useManagement();
  return <>
    <PageHeader title="Reports" detail="Prepare a class roster for end-of-course review." />
    <Panel title="Class roster export">
      <CommandForm label="Export roster CSV" reset={false} success="CSV prepared." commit={async form => {
        const contents = await repository.rosterCsv(actor, value(form, 'class'));
        downloadCsv('mirona-preview-roster.csv', contents);
      }}>
        <label>Class<select required name="class"><option value="">Select a class</option>
          {data.classes.map(row => <option key={row.id} value={row.id}>{row.title}</option>)}</select></label>
        <p>Learning results are unavailable in this preview. For a progress report, open a learner’s profile.</p>
        <Link to="../students">View students</Link>
      </CommandForm>
    </Panel>
  </>;
}

export function Account() {
  const { data, actor } = useManagement();
  const self = data.teachers.find(row => row.id === actor.id);
  return <><PageHeader title="Account Settings" detail="View the role configured for this teacher preview." />
    <Panel title="Profile"><dl className="manage-details"><dt>Display name</dt><dd>{self?.displayName ?? 'Teacher preview'}</dd>
      <dt>Role</dt><dd>Teacher</dd><dt>Status</dt><dd><Badge value={self?.status ?? 'inactive'} /></dd>
      <dt>Class scope</dt><dd>{data.classes.length} assigned {data.classes.length === 1 ? 'class' : 'classes'}</dd></dl></Panel>
  </>;
}
