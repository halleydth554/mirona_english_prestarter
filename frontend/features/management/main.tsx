import { StrictMode, useEffect, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { HashRouter, Link, NavLink, Outlet, Route, Routes, useLocation } from 'react-router';
import mark from '../../assets/branding/mark.svg';
import { rolePermissions } from '../../domain/administration';
import type { Permission, Principal } from '../../domain/administration';
import { Empty, PageHeader } from './components';
import { CurriculumPage, LessonDetails, Media, Questions } from './Content';
import { admin, teacher } from './fixtures';
import { Overview, System } from './Overview';
import { PublishedCatalog } from './PublishedCatalog';
import { AdminStudent, ClassDetails, Classes, Students, TeacherDetails, Teachers } from './Roster';
import { ManagementScope } from './state';
import { Account, Analytics, Assignments, Reports, TeacherStudent } from './Teaching';
import { AssignmentBuilder } from './AssignmentBuilder';
import { AssignmentStudent } from './AssignmentStudent';
import { AssignmentResults } from './AssignmentResults';
import { PracticeTemplates, QuestionBank } from './QuestionBank';
import './styles.css';

const links = {
  admin: [['', 'Overview', 'roster:read'], ['students', 'Students', 'roster:read'], ['classes', 'Classes', 'roster:read'],
    ['teachers', 'Teachers', 'roster:read'], ['curriculum', 'Curriculum', 'content:read'], ['questions', 'Question bank', 'content:read'],
    ['bank-editor', 'Question Bank Editor', 'content:edit'], ['practice-templates', 'Practice Templates', 'content:edit'],
    ['media', 'Media library', 'content:read'], ['system', 'System', 'audit:read']],
  teacher: [['', 'Overview', 'roster:read'], ['classes', 'My Classes', 'roster:read'], ['students', 'Students', 'roster:read'],
    ['assignment-builder', 'Assignment Builder', 'assignment:write'], ['assignment-results', 'Assignment Results', 'assignment:write'],
    ['assignments', 'Assignments', 'assignment:write'], ['analytics', 'Learning Analytics', 'learning:read'],
    ['question-performance', 'Question Performance', 'learning:read'], ['reports', 'Reports', 'report:export'],
    ['account', 'Account Settings', 'roster:read']],
} as const satisfies Record<'admin' | 'teacher', readonly (readonly [string, string, Permission])[]>;

function StaffShell({ actor, portal }: { actor: Principal; portal: 'admin' | 'teacher' }) {
  const [open, setOpen] = useState(false);
  const main = useRef<HTMLElement>(null);
  const { pathname, search } = useLocation();
  const label = portal === 'admin' ? 'Admin' : 'Teacher';
  const visible = links[portal].filter(([, , permission]) =>
    rolePermissions[actor.role].includes(permission) && actor.permissions.includes(permission));
  useEffect(() => { setOpen(false); main.current?.focus({ preventScroll: true }); window.scrollTo(0, 0); }, [pathname, search]);
  return <div className="staff-layout">
    <a className="staff-skip" href="#staff-main" onClick={event => { event.preventDefault(); main.current?.focus(); }}>Skip to content</a>
    <aside className="staff-sidebar">
      <div className="staff-brand"><img src={mark} width="36" height="36" alt="" /><div><strong>Mirona English</strong><span>{label} portal</span></div></div>
      <button className="staff-menu" aria-expanded={open} aria-controls="staff-navigation" onClick={() => setOpen(!open)}>Menu</button>
      <nav className="staff-nav" id="staff-navigation" aria-label={label + ' navigation'} data-open={open}>
        {visible.map(([path, title]) =>
          <NavLink end={!path} key={path} to={'/' + portal + (path ? '/' + path : '')}>{title}</NavLink>)}
      </nav>
    </aside>
    <div className="staff-body">
      <header className="staff-topbar"><div><span className="preview-tag">Development preview</span><span className="demo-label">Synthetic data</span></div>
        <Link to={portal === 'admin' ? '/teacher' : '/admin'}>Open {portal === 'admin' ? 'Teacher' : 'Admin'} preview</Link>
      </header>
      <main id="staff-main" className="staff-main" tabIndex={-1}>
        <ManagementScope actor={actor}><Outlet /></ManagementScope>
      </main>
    </div>
  </div>;
}

function Missing() {
  return <><PageHeader title="Page unavailable" /><Empty title="Use the staff navigation to open a workspace page." /></>;
}
function Entry() {
  return <main className="staff-entry"><div className="staff-entry-panel">
    <img src={mark} width="44" height="44" alt="" /><h1>Mirona English staff preview</h1>
    <p>Explore the administration and teaching workflows with synthetic data.</p>
    <div className="manage-actions"><Link className="manage-primary" to="/admin">Admin preview</Link>
      <Link to="/teacher">Teacher preview</Link></div>
  </div></main>;
}

const root = document.getElementById('management');
if (root && import.meta.env.DEV) createRoot(root).render(<StrictMode><HashRouter><Routes>
  <Route index element={<Entry />} />
  <Route path="student-catalog/*" element={<PublishedCatalog />} />
  <Route path="teacher/assignment-student" element={<AssignmentStudent />} />
  <Route path="admin" element={<StaffShell key="admin" actor={admin} portal="admin" />}>
    <Route index element={<Overview />} />
    <Route path="students" element={<Students />} /><Route path="students/:studentId" element={<AdminStudent />} />
    <Route path="classes" element={<Classes />} /><Route path="classes/:classId" element={<ClassDetails />} />
    <Route path="teachers" element={<Teachers />} /><Route path="teachers/:teacherId" element={<TeacherDetails />} />
    <Route path="curriculum" element={<CurriculumPage />} /><Route path="curriculum/:lessonId" element={<LessonDetails />} />
    <Route path="questions" element={<Questions />} />
    <Route path="bank-editor" element={<QuestionBank />} />
    <Route path="practice-templates" element={<PracticeTemplates />} />
    <Route path="media" element={<Media />} /><Route path="media/:assetId" element={<Media />} />
    <Route path="system" element={<System />} /><Route path="system/security" element={<System page="security" />} />
    <Route path="system/data" element={<System page="data" />} /><Route path="system/settings" element={<System page="settings" />} />
    <Route path="*" element={<Missing />} />
  </Route>
  <Route path="teacher" element={<StaffShell key="teacher" actor={teacher} portal="teacher" />}>
    <Route index element={<Overview teacherView />} />
    <Route path="classes" element={<Classes teacherView />} /><Route path="classes/:classId" element={<ClassDetails teacherView />} />
    <Route path="students" element={<Students teacherView />} /><Route path="students/:studentId" element={<TeacherStudent />} />
    <Route path="assignments" element={<Assignments />} />
    <Route path="assignment-builder" element={<AssignmentBuilder />} />
    <Route path="assignment-results" element={<AssignmentResults />} />
    <Route path="analytics" element={<Analytics />} /><Route path="question-performance" element={<Analytics byQuestion />} />
    <Route path="reports" element={<Reports />} /><Route path="account" element={<Account />} />
    <Route path="*" element={<Missing />} />
  </Route>
  <Route path="*" element={<Entry />} />
</Routes></HashRouter></StrictMode>);
