import { useState } from 'react';
import { Link, useParams } from 'react-router';
import type { AccountStatus, ClassRecord, StudentRecord } from '../../domain/administration';
import { Badge, CommandForm, dateLabel, DataTable, Empty, Modal, PageHeader, Panel, value } from './components';
import { useManagement } from './state';

const accountStatus = (form: FormData) => value(form, 'status') as AccountStatus;
function StatusOptions() {
  return <><option value="active">Active</option><option value="inactive">Inactive</option></>;
}

export function Students({ teacherView = false }: { teacherView?: boolean }) {
  const { data, change, actor, repository } = useManagement();
  const [create, setCreate] = useState(false);
  const [status, setStatus] = useState('');
  const [classId, setClassId] = useState('');
  const activeClass = (studentId: string) => {
    const enrollment = data.enrollments.find(row => row.studentId === studentId && !row.endedAt);
    return data.classes.find(row => row.id === enrollment?.classId);
  };
  const rows = data.students.filter(student => (!status || student.status === status) && (!classId || activeClass(student.id)?.id === classId)
    && (!teacherView || Boolean(activeClass(student.id))));
  return <>
    <PageHeader title="Students" detail={teacherView ? 'Learners currently enrolled in your assigned classes.' :
      'Manage learner profiles, class placement and enrollment history.'}
      action={!teacherView && <button className="manage-primary" onClick={() => setCreate(true)}>Add student</button>} />
    <DataTable title="Students" rows={rows} id={row => row.id} search={row => row.displayName} filters={<>
      <label>Class<select value={classId} onChange={event => setClassId(event.target.value)}>
        <option value="">All classes</option>{data.classes.map(row => <option key={row.id} value={row.id}>{row.title}</option>)}
      </select></label>
      <label>Status<select value={status} onChange={event => setStatus(event.target.value)}><option value="">All statuses</option><StatusOptions /></select></label>
    </>} columns={[
      { title: 'Student', cell: row => <div><Link className="record-link" to={row.id}>{row.displayName}</Link>
        {data.students.filter(item => item.displayName === row.displayName).length > 1 && <small className="roster-reference">Ref {row.id.slice(-8)}</small>}
      </div>, orderBy: row => row.displayName },
      { title: 'Current class', cell: row => activeClass(row.id)?.title ?? 'Unassigned', orderBy: row => activeClass(row.id)?.title ?? '' },
      { title: 'Status', cell: row => <Badge value={row.status} />, orderBy: row => row.status },
    ]} />
    {create && <StudentForm close={() => setCreate(false)} save={(form) => change(repository.saveStudent(actor, {
      displayName: value(form, 'name'), status: accountStatus(form),
    }))} />}
  </>;
}

function StudentForm({ record, close, save }: {
  record?: StudentRecord; close: () => void; save: (form: FormData) => Promise<unknown>;
}) {
  return <Modal title={record ? 'Edit student' : 'Add student'} close={close}>
    <CommandForm label={record ? 'Save student' : 'Create student'} commit={save} done={close} cancel={close}>
      <label>Display name<input name="name" defaultValue={record?.displayName} required maxLength={80} autoComplete="off" /></label>
      <label>Status<select name="status" defaultValue={record?.status ?? 'active'}><StatusOptions /></select></label>
    </CommandForm>
  </Modal>;
}

export function AdminStudent() {
  const { studentId } = useParams();
  const { data, actor, repository, change } = useManagement();
  const [dialog, setDialog] = useState<'edit' | 'placement'>();
  const close = () => setDialog(undefined);
  const student = data.students.find(row => row.id === studentId);
  if (!student) return <><PageHeader title="Student unavailable" /><Empty title="This student could not be found." /></>;
  const enrollments = data.enrollments.filter(row => row.studentId === student.id);
  const current = enrollments.find(row => !row.endedAt);
  const destination = data.classes.filter(row => row.status === 'active' && row.id !== current?.classId);
  return <>
    <PageHeader title={student.displayName} parent={{ to: '../students', label: 'Students' }}
      action={<button onClick={() => setDialog('edit')}>Edit student</button>} />
    <Panel title="Current placement">
      <div className="manage-split">
        <p>{data.classes.find(row => row.id === current?.classId)?.title ?? 'Unassigned'} <Badge value={student.status} /></p>
        <button className="manage-primary" disabled={!destination.length || student.status !== 'active'}
          onClick={() => setDialog('placement')}>{current ? 'Transfer student' : 'Assign to class'}</button>
      </div>
    </Panel>
    <h2>Enrollment history</h2>
    <DataTable title="Enrollment history" rows={enrollments} id={row => row.id} empty="No enrollment history." columns={[
      { title: 'Class', cell: row => data.classes.find(record => record.id === row.classId)?.title ?? 'Unavailable class' },
      { title: 'Start', cell: row => dateLabel(row.startedAt), orderBy: row => row.startedAt },
      { title: 'End', cell: row => row.endedAt ? dateLabel(row.endedAt) : <Badge value="active" /> },
    ]} />
    {dialog === 'edit' && <StudentForm record={student} close={close} save={form => change(repository.saveStudent(actor, {
      displayName: value(form, 'name'), status: accountStatus(form),
    }, student.id))} />}
    {dialog === 'placement' && <Modal title={current ? 'Transfer student' : 'Assign to class'} close={close}>
      <CommandForm label={current ? 'Confirm transfer' : 'Confirm enrollment'} done={close} cancel={close}
        commit={form => change(repository.placeStudent(actor, student.id, value(form, 'classId'), current?.classId))}>
        {current && <p>This closes the current enrollment and keeps its dates in the learner’s history.</p>}
        <label>Destination class<select required name="classId"><option value="">Select a class</option>
          {destination.map(group => <option key={group.id} value={group.id}>{group.title}</option>)}</select></label>
      </CommandForm>
    </Modal>}
  </>;
}

export function Classes({ teacherView = false }: { teacherView?: boolean }) {
  const { data, repository, actor, change } = useManagement();
  const [create, setCreate] = useState(false);
  const [status, setStatus] = useState('');
  return <>
    <PageHeader title={teacherView ? 'My Classes' : 'Classes'} detail="Open a class to review its roster and staff assignments."
      action={!teacherView && <button className="manage-primary" onClick={() => setCreate(true)}>Add class</button>} />
    <DataTable title="Classes" rows={data.classes.filter(row => !status || row.status === status)}
      id={row => row.id} search={row => row.title + ' ' + row.code}
      filters={<label>Status<select value={status} onChange={event => setStatus(event.target.value)}><option value="">All statuses</option><StatusOptions /></select></label>}
      columns={[
        { title: 'Class', cell: row => <Link className="record-link" to={row.id}>{row.title}</Link>, orderBy: row => row.title },
        { title: 'Code', cell: row => row.code, orderBy: row => row.code },
        { title: 'Enrolled', cell: row => data.enrollments.filter(e => e.classId === row.id && !e.endedAt).length },
        { title: 'Status', cell: row => <Badge value={row.status} />, orderBy: row => row.status },
      ]} />
    {create && <ClassForm close={() => setCreate(false)} save={form => change(repository.saveClass(actor, {
      title: value(form, 'name'), code: value(form, 'code'), status: accountStatus(form),
    }))} />}
  </>;
}

function ClassForm({ record, close, save }: { record?: ClassRecord; close: () => void; save: (form: FormData) => Promise<unknown> }) {
  return <Modal title={record ? 'Edit class' : 'Add class'} close={close}>
    <CommandForm label={record ? 'Save class' : 'Create class'} commit={save} done={close} cancel={close}>
      <label>Class name<input name="name" defaultValue={record?.title} required maxLength={80} /></label>
      <label>Class code<input name="code" defaultValue={record?.code} required maxLength={16} pattern="[A-Za-z0-9\-]+" /></label>
      <label>Status<select name="status" defaultValue={record?.status}><StatusOptions /></select></label>
    </CommandForm>
  </Modal>;
}

export function ClassDetails({ teacherView = false }: { teacherView?: boolean }) {
  const { classId } = useParams();
  const { data, repository, actor, change } = useManagement();
  const [dialog, setDialog] = useState<'edit' | 'assign'>();
  const close = () => setDialog(undefined);
  const group = data.classes.find(row => row.id === classId);
  if (!group) return <><PageHeader title="Class unavailable" /><Empty title="This class could not be found in your workspace." /></>;
  const enrollments = data.enrollments.filter(row => row.classId === group.id);
  const staff = data.teacherAssignments.filter(row => row.classId === group.id && !row.endedAt);
  const alternatives = data.teachers.filter(row => row.status === 'active' && !staff.some(a => a.teacherId === row.id));
  return <>
    <PageHeader title={group.title} detail={group.code} parent={{ to: '../classes', label: teacherView ? 'My Classes' : 'Classes' }}
      action={!teacherView && <button onClick={() => setDialog('edit')}>Edit class</button>} />
    <Panel title="Assigned teachers">
      <div className="manage-split"><div>
        {staff.length ? <ul className="manage-inline">{staff.map(row => <li key={row.teacherId}>
          {data.teachers.find(record => record.id === row.teacherId)?.displayName ?? 'Assigned teacher'}
        </li>)}</ul> : <p>No teacher assigned.</p>}
        <Badge value={group.status} />
      </div>{!teacherView && <button disabled={!alternatives.length || group.status !== 'active'} onClick={() => setDialog('assign')}>Assign teacher</button>}</div>
    </Panel>
    <h2>Class roster</h2>
    <DataTable title="Class roster" rows={enrollments} id={row => row.id} empty="No enrollments in this class." columns={[
      { title: 'Student', cell: row => <Link className="record-link" to={'../students/' + row.studentId + (teacherView ? '?class=' + group.id : '')}>
        {data.students.find(record => record.id === row.studentId)?.displayName ?? 'Unavailable student'}</Link> },
      { title: 'Joined', cell: row => dateLabel(row.startedAt), orderBy: row => row.startedAt },
      { title: 'Enrollment', cell: row => <Badge value={row.endedAt ? 'ended' : 'active'} /> },
    ]} />
    {dialog === 'edit' && <ClassForm record={group} close={close} save={form => change(repository.saveClass(actor, {
      title: value(form, 'name'), code: value(form, 'code'), status: accountStatus(form),
    }, group.id))} />}
    {dialog === 'assign' && <Modal title="Assign teacher" close={close}>
      <CommandForm label="Confirm assignment" done={close} cancel={close} commit={form => change(repository.assignTeacher(actor, value(form, 'teacherId'), group.id))}>
        <label>Teacher<select name="teacherId" required><option value="">Select a teacher</option>
          {alternatives.map(person => <option key={person.id} value={person.id}>{person.displayName}</option>)}</select></label>
      </CommandForm>
    </Modal>}
  </>;
}

export function Teachers() {
  const { data } = useManagement();
  return <><PageHeader title="Teachers" detail="Review staff status and class assignments." />
    <DataTable title="Teachers" rows={data.teachers} id={row => row.id} search={row => row.displayName} columns={[
      { title: 'Teacher', cell: row => <Link className="record-link" to={row.id}>{row.displayName}</Link>, orderBy: row => row.displayName },
      { title: 'Assigned classes', cell: row => data.teacherAssignments.filter(a => a.teacherId === row.id && !a.endedAt).length },
      { title: 'Account', cell: row => <Badge value={row.status} />, orderBy: row => row.status },
    ]} /></>;
}

export function TeacherDetails() {
  const { teacherId } = useParams();
  const { data } = useManagement();
  const teacher = data.teachers.find(row => row.id === teacherId);
  if (!teacher) return <><PageHeader title="Teacher unavailable" /><Empty title="This teacher could not be found." /></>;
  const classes = data.classes.filter(row => data.teacherAssignments.some(a => a.classId === row.id && a.teacherId === teacher.id && !a.endedAt));
  return <><PageHeader title={teacher.displayName} parent={{ to: '../teachers', label: 'Teachers' }} />
    <Panel title="Role and access"><p><strong>Teacher</strong> <Badge value={teacher.status} /></p>
      <p>Roster, assignments, comments and reports are scoped to current class assignments.</p></Panel>
    <Panel title="Assigned classes">{classes.length ? <ul className="manage-list">{classes.map(row =>
      <li key={row.id}><Link to={'../classes/' + row.id}>{row.title}</Link><Badge value={row.status} /></li>)}</ul> :
      <Empty title="No current class assignments." />}</Panel></>;
}
