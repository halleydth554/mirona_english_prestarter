import { Link } from 'react-router';
import { Badge, DataTable, dateLabel, Empty, PageHeader, Panel } from './components';
import { useManagement } from './state';

export function Overview({ teacherView = false }: { teacherView?: boolean }) {
  const { data } = useManagement();
  const activeClasses = data.classes.filter(row => row.status === 'active').length;
  const users = data.students.filter(row => row.status === 'active' && (!teacherView ||
    data.enrollments.some(enrollment => enrollment.studentId === row.id && !enrollment.endedAt))).length;
  return <>
    <PageHeader title={teacherView ? 'Teacher overview' : 'Organization overview'} detail={teacherView ?
      'Start with one of your classes or prepare a lesson assignment.' : 'Manage classes, staff and learning content for your organization.'}
      action={<Link className="manage-primary" to={teacherView ? 'assignments' : 'students'}>{teacherView ? 'Assign a lesson' : 'Open student roster'}</Link>} />
    <div className="summary-bar">
      <div><small>Workspace</small><strong>{data.organization.name}</strong></div>
      <div><small>Active classes</small><strong>{activeClasses}</strong></div>
      <div><small>{teacherView ? 'Learners in my classes' : 'Active students'}</small><strong>{users}</strong></div>
      <div><small>{teacherView ? 'Assignments' : 'Active teachers'}</small>
        <strong>{teacherView ? data.assignments.length : data.teachers.filter(row => row.status === 'active').length}</strong></div>
    </div>
    <div className="manage-columns overview-columns">
      <Panel title={teacherView ? 'My Classes' : 'Classes'}><ul className="manage-list">
        {data.classes.map(row => <li key={row.id}>
          <div><Link className="record-link" to={'classes/' + row.id}>{row.title}</Link><small>{row.code} · {
            data.enrollments.filter(enrollment => enrollment.classId === row.id && !enrollment.endedAt).length} enrolled</small></div>
          <Badge value={row.status} />
        </li>)}
      </ul>{!data.classes.length && <Empty title="No classes assigned." />}</Panel>
      {teacherView ? <Panel title="Learning results">
        <Empty title="No verified learning events yet." detail="Review results by lesson or skill when data becomes available." />
        <Link to="analytics">Open learning analytics</Link>
      </Panel> : <Panel title="Lesson versions"><ul className="manage-list">
        {['draft', 'in-review', 'published', 'archived'].map(stage => <li key={stage}>
          <Badge value={stage} /><strong>{data.lessonVersions.filter(row => row.status === stage).length}</strong>
        </li>)}
      </ul><Link to="curriculum">Open curriculum</Link></Panel>}
    </div>
    {!teacherView && <><h2>Recent administration activity</h2><AuditTable recent /></>}
  </>;
}

function AuditTable({ recent = false }: { recent?: boolean }) {
  const { data } = useManagement();
  return <DataTable title="Audit events" rows={recent ? data.audit.slice(0, 5) : data.audit} id={row => row.id}
    search={recent ? undefined : row => row.action + ' ' + row.actorId} empty="No administrative events recorded." columns={[
      { title: 'Event', cell: row => row.action, orderBy: row => row.action },
      { title: 'Actor', cell: row => row.actorId, orderBy: row => row.actorId },
      { title: 'Recorded', cell: row => dateLabel(row.happenedAt), orderBy: row => row.happenedAt },
    ]} />;
}

export function System({ page = 'audit' }: { page?: 'audit' | 'security' | 'data' | 'settings' }) {
  const { data } = useManagement();
  const titles = { audit: 'Audit log', security: 'Security overview', data: 'Data management', settings: 'System settings' };
  return <>
    <PageHeader title={titles[page]} detail="Review operational settings and records for the staff preview." />
    <nav className="system-tabs manage-actions" aria-label="System management">
      <Link to="/admin/system" aria-current={page === 'audit' ? 'page' : undefined}>Audit log</Link>
      {(['security', 'data', 'settings'] as const).map(section => <Link key={section} to={'/admin/system/' + section}
        aria-current={page === section ? 'page' : undefined}>{titles[section]}</Link>)}
    </nav>
    {page === 'audit' && <AuditTable />}
    {page === 'security' && <Panel title="Authorization status"><p>Development preview with fixed synthetic roles and local scope checks.</p>
      <Empty title="Phase 2E" detail="Authenticated sessions, role enforcement, row-level security and protected media access are pending." /></Panel>}
    {page === 'data' && <Panel title="Preview data"><p>All records are synthetic. Reload the page to reset this session’s changes.</p>
      <p>Production imports, backups and retention controls require authenticated operations.</p></Panel>}
    {page === 'settings' && <Panel title="Organization"><dl className="manage-details">
      <dt>Name</dt><dd>{data.organization.name}</dd><dt>Locale</dt><dd>{data.organization.locale}</dd>
      <dt>Mode</dt><dd>Development preview</dd>
    </dl></Panel>}
  </>;
}
