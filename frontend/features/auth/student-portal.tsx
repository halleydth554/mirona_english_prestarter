import { useCallback, useEffect, useState } from 'react';
import type { FormEvent } from 'react';
import { createRoot } from 'react-dom/client';
import mark from '../../assets/branding/mark.svg';
import milo from '../../assets/mascot/milo.svg';
import { closeSession, connect, installStudentSession, publicStudentRequest, rpc, studentAuthRequest } from './client';
import type { Connection, Identity } from './client';
import StudentWorkspace from '../beta/StudentWorkspace';
import type { BasicLearner } from '../beta/StudentWorkspace';
import './styles.css';
import '../beta/beta.css';
import './student.css';

type Group = BasicLearner['group'];
type PortalSession = { status: 'checking' | 'unidentified' | 'expired' | 'revoked' | 'unavailable' | 'logged-out' } |
  { status: 'active'; identity: Identity; expiresAt: number };
const rememberKey = 'mirona-v2:basic-learner';
const generic = 'Please check your name and class, or ask your teacher for help.';
const day = 86_400_000;
const activationHash = '#activate/';
function takeActivationLink() {
  if (!location.hash.startsWith(activationHash)) return undefined;
  const token = location.hash.slice(activationHash.length);
  history.replaceState(null, '', location.pathname + location.search);
  return token;
}
const incoming = takeActivationLink();

function readBasic(): BasicLearner | undefined {
  try {
    const stored = JSON.parse(sessionStorage.getItem(rememberKey) ?? localStorage.getItem(rememberKey) ?? 'null');
    if (typeof stored?.id === 'string' && typeof stored.name === 'string' && typeof stored.group?.id === 'string' &&
      typeof stored.group?.title === 'string' && stored.expiresAt > Date.now()) return stored;
    saveBasic(undefined);
  } catch { /* The browser may have discarded the saved choice. */ }
}

function saveBasic(learner: BasicLearner | undefined, remember = false) {
  try {
    sessionStorage.removeItem(rememberKey);
    localStorage.removeItem(rememberKey);
    if (learner) (remember ? localStorage : sessionStorage).setItem(rememberKey, JSON.stringify(learner));
  } catch { /* The choice remains available for this page. */ }
}

function StudentPortal() {
  const [connection, setConnection] = useState<Connection>();
  const [online, setOnline] = useState(navigator.onLine);
  const [retry, setRetry] = useState(0);
  const [connecting, setConnecting] = useState(true);
  const [session, setSession] = useState<PortalSession>({ status: 'checking' });
  const [basic, setBasic] = useState(readBasic);
  const [token, setToken] = useState(incoming);
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState('');
  const [groups, setGroups] = useState<Group[] | null>();
  const [remember, setRemember] = useState(true);
  const saveLesson = useCallback((slug: string) => {
    setBasic(previous => previous && previous.lessonSlug !== slug ? { ...previous, lessonSlug: slug } : previous);
  }, []);

  useEffect(() => {
    if (!basic?.lessonSlug) return;
    try {
      const storage = sessionStorage.getItem(rememberKey) ? sessionStorage : localStorage;
      const previous = JSON.parse(storage.getItem(rememberKey) ?? 'null');
      if (previous?.id === basic.id) storage.setItem(rememberKey, JSON.stringify(basic));
    } catch { /* The current lesson remains available for this page. */ }
  }, [basic]);

  useEffect(() => {
    const readLink = () => {
      const next = takeActivationLink();
      if (next !== undefined) { setToken(next); setFailure(''); }
    };
    window.addEventListener('hashchange', readLink);
    return () => window.removeEventListener('hashchange', readLink);
  }, []);

  useEffect(() => {
    const change = () => {
      setOnline(navigator.onLine);
      setSession(previous => previous.status === 'active' ? { status: 'checking' } : previous);
    };
    window.addEventListener('online', change);
    window.addEventListener('offline', change);
    return () => { window.removeEventListener('online', change); window.removeEventListener('offline', change); };
  }, []);

  useEffect(() => {
    if (!online || connection) return;
    const controller = new AbortController();
    setConnecting(true);
    void connect('student', controller.signal).then(setConnection, () => {
      if (!controller.signal.aborted) setSession({ status: 'unavailable' });
    }).finally(() => { if (!controller.signal.aborted) setConnecting(false); });
    return () => controller.abort();
  }, [online, retry, connection]);

  useEffect(() => {
    if (!connection || !online) return;
    const controller = new AbortController();
    setGroups(undefined);
    void publicStudentRequest(connection, 'student_login_classes', {}, controller.signal).then(async response => {
      if (!response.ok) throw new Error('Could not open the class list.');
      const rows: unknown = await response.json();
      if (!Array.isArray(rows)) throw new Error('Invalid class list.');
      if (!controller.signal.aborted) setGroups(rows.filter((row): row is Group =>
        typeof row?.id === 'string' && typeof row?.title === 'string'));
    }).catch(() => { if (!controller.signal.aborted) setGroups(null); });
    return () => controller.abort();
  }, [connection, online, retry]);

  useEffect(() => {
    if (!connection || !online || busy || token !== undefined) return;
    let live = true;
    let current: AbortController | undefined;
    let deadline: number | undefined;
    const check = async () => {
      current?.abort();
      const request = new AbortController();
      current = request;
      try {
        const saved = await connection.client.auth.getSession();
        if (!live || request.signal.aborted) return;
        if (!saved.data.session) {
          setSession(previous => ['active', 'expired', 'revoked'].includes(previous.status) ?
            { status: previous.status === 'revoked' ? 'revoked' : 'expired' } : { status: 'unidentified' });
          return;
        }
        const result = await rpc(connection).rpc('student_portal_session').abortSignal(request.signal);
        if (!live || request.signal.aborted) return;
        if (result.error) throw result.error;
        const state = result.data?.status;
        const expiresAt = Date.parse(result.data?.expires_at);
        if (state === 'active' && result.data.identity?.role === 'student' && expiresAt > Date.now()) {
          setSession({ status: 'active', identity: result.data.identity, expiresAt });
          window.clearTimeout(deadline);
          deadline = window.setTimeout(() => setSession({ status: 'expired' }), Math.min(expiresAt - Date.now(), 2_147_483_647));
        } else {
          setSession({ status: state === 'revoked' ? 'revoked' : 'expired' });
        }
      } catch {
        if (live && !request.signal.aborted) setSession({ status: 'unavailable' });
      }
    };
    const { data: { subscription } } = connection.client.auth.onAuthStateChange(event => {
      if (event !== 'SIGNED_IN') window.setTimeout(() => { if (live) void check(); }, 0);
    });
    const refresh = () => { void check(); };
    refresh();
    window.addEventListener('focus', refresh);
    const timer = window.setInterval(refresh, 30_000);
    return () => {
      live = false; current?.abort(); subscription.unsubscribe();
      window.removeEventListener('focus', refresh); window.clearInterval(timer); window.clearTimeout(deadline);
    };
  }, [connection, online, busy, token, retry]);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy || !connection || !online) return;
    const fields = new FormData(event.currentTarget);
    const name = String(fields.get('name') ?? '').normalize('NFKC').replace(/\s+/gu, ' ').trim();
    const group = groups?.find(row => row.id === fields.get('class'));
    if (!group || name.length === 0 || name.length > 80) { setFailure(generic); return; }
    setBusy(true); setFailure('');
    try {
      const reply = await studentAuthRequest(connection, { action: 'identify-student', name, classId: group.id });
      if (!reply.ok) throw new Error('Could not start practice.');
      const learner = { id: crypto.randomUUID(), name, group, expiresAt: Date.now() + 90 * day };
      saveBasic(learner, remember); setBasic(learner);
    } catch { setFailure(generic); } finally { setBusy(false); }
  }

  async function activate() {
    if (!connection || busy || !token || !online) return;
    setBusy(true); setFailure('');
    try {
      await closeSession(connection);
      saveBasic(undefined); setBasic(undefined);
      await installStudentSession(connection, await studentAuthRequest(connection, { action: 'activate-device', token }), remember);
      setSession({ status: 'checking' });
      history.replaceState(null, '', '#student');
    } catch {
      setSession({ status: 'unidentified' });
      setFailure('This link could not be opened. Please ask your teacher for a new link.');
    } finally { setToken(undefined); setBusy(false); }
  }

  async function logout() {
    setBusy(true); setFailure(''); setSession({ status: 'logged-out' }); setBasic(undefined); saveBasic(undefined);
    history.replaceState(null, '', location.pathname + location.search);
    try {
      if (connection && !await closeSession(connection))
        setFailure('Signed out on this device. Ask your teacher to close school access if this is a shared device.');
    } finally { setBusy(false); }
  }

  const trusted = online && !busy && session.status === 'active' && session.expiresAt > Date.now() ? session.identity : undefined;
  const waitingForClasses = token === undefined && connection &&
    (session.status === 'checking' || groups === undefined);
  return <section className="auth-card beta-card student-portal">
    <header className="auth-brand"><img src={mark} width="46" height="46" alt="" /><span>Mirona English Pre-starter</span>
      <a className="staff-sign-in" href={import.meta.env.DEV ? './management.html#teacher' : './auth.html#teacher'}>Teacher / Admin Login</a></header>
    {token === undefined && trusted ? <StudentWorkspace key={trusted.profile_id} online={online}
      access={{ kind: 'trusted', identity: trusted, connection: connection! }} logout={() => void logout()} /> :
      token === undefined && basic && !busy && (session.status !== 'checking' || !online) ?
        <StudentWorkspace key={basic.id} online={online} access={{ kind: 'basic', learner: basic, connection }} saveLesson={saveLesson}
          logout={() => void logout()} /> :
      <div className="student-entry">
        <img className="student-milo" src={milo} alt="Milo" />
        <div>
          <h1>{token !== undefined ? 'Set up this device' : 'Ready to learn?'}</h1>
          {token !== undefined ? <>
            <p>Ask a grown-up to open schoolwork on this device using the link from your teacher.</p>
            <label className="beta-remember"><input type="checkbox" checked={remember} onChange={event => setRemember(event.target.checked)} disabled={busy} /> Remember this device</label>
            <button className="auth-primary" disabled={!online || !connection || busy || !/^[a-f0-9]{64}$/.test(token)}
              onClick={() => void activate()}>{busy ? 'Opening…' : 'Open schoolwork'}</button>
            <button type="button" disabled={busy} onClick={() => setToken(undefined)}>Back to sign-in</button>
          </> : <>
            <p>Tell Milo your name and class to start learning.</p>
            <form onSubmit={event => void submit(event)}>
              <fieldset disabled={!online || busy || !groups?.length || session.status === 'checking'}>
                <label>Your name <span lang="vi">Tên của con</span><input autoComplete="off" name="name" required maxLength={80} /></label>
                <label>Your class <span lang="vi">Lớp của con</span><select name="class" required key={groups?.length ?? 0}>
                  {groups?.length !== 1 && <option value="">Choose your class</option>}
                  {groups?.map(group => <option key={group.id} value={group.id}>{group.title}</option>)}</select></label>
                <label className="beta-remember"><input type="checkbox" checked={remember} onChange={event => setRemember(event.target.checked)} /> Remember me</label>
              </fieldset>
              <button className="auth-primary" disabled={!online || busy || !groups?.length || session.status === 'checking'}>
                {busy ? 'Opening…' : 'Let’s Go'}</button>
            </form>
            <p className="student-help">Need help? Ask your teacher or a grown-up.</p>
          </>}
          {failure && <p role="alert">{failure}</p>}
          {!online ? <p role="status">You’re offline. Connect to the internet to open schoolwork.</p> :
            session.status === 'expired' || session.status === 'revoked' ?
              <p role="status">School access on this device has ended. Ask your teacher for a new link.</p> :
              connecting || waitingForClasses ?
                <p role="status">Opening Mirona English Pre-starter…</p> :
                !connection ? <p role="status">School sign-in is unavailable. <button onClick={() => setRetry(n => n + 1)}>Try again</button></p> :
                  token === undefined && groups === null ?
                    <p role="status">The class list could not be loaded. <button onClick={() => setRetry(n => n + 1)}>Try again</button></p> :
                    token === undefined && groups?.length === 0 ?
                      <p role="status">No classes are open for Basic Practice yet. Ask your teacher to open your class.
                        {' '}<button onClick={() => setRetry(n => n + 1)}>Check again</button>
                      </p> : null}
        </div>
      </div>}
  </section>;
}

const root = document.getElementById('student-root');
if (root) createRoot(root).render(<StudentPortal />);
