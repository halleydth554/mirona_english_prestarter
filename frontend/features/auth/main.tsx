import { lazy, Suspense, useEffect, useState } from 'react';
import type { FormEvent, ReactNode } from 'react';
import { createRoot } from 'react-dom/client';
import mark from '../../assets/branding/mark.svg';
import { authURL, closeSession, connect, label, rpc } from './client';
import type { Connection, Identity } from './client';
import { useSchoolData } from '../beta/workspace-data';
import './styles.css';
import '../beta/beta.css';

const SchoolWorkspace = lazy(() => import('../beta/TeacherWorkspace'));

const roles = ['teacher', 'admin'] as const;
type StaffRole = typeof roles[number];
const title = { teacher: 'Teacher', admin: 'Administrator' };
function entryRole(): StaffRole {
  return /^#\/?admin(?:\/|$)/.test(location.hash) ? 'admin' : 'teacher';
}
const callbackType = new URLSearchParams(location.hash.slice(1)).get('type');
const recoveryLink = callbackType === 'recovery' || callbackType === 'invite';

class StaffFormError extends Error {}

function Form({ action, text, children, disabled = false }: {
  action: (form: FormData) => Promise<void>; text: string; children: ReactNode; disabled?: boolean;
}) {
  const [pending, setPending] = useState(false);
  const [failure, setFailure] = useState('');
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending || disabled) return;
    const form = new FormData(event.currentTarget);
    setPending(true); setFailure('');
    try { await action(form); }
    catch (error) { setFailure(error instanceof StaffFormError ? error.message : 'This request could not be completed. Check the details and try again.'); }
    finally { setPending(false); }
  }
  return <form onSubmit={event => void submit(event)}><fieldset disabled={pending || disabled}>{children}</fieldset>
    {failure && <p className="auth-error" role="alert">{failure}</p>}
    <button className="auth-primary" disabled={pending || disabled}>{pending ? 'Please wait…' : text}</button>
  </form>;
}
const formValue = (form: FormData, name: string) => String(form.get(name) ?? '');
const requireOk = (result: { error: unknown }) => { if (result.error) throw new Error('Request unsuccessful.'); };

function Start() {
  const [connection, setConnection] = useState<Connection>();
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let alive = true;
    void connect('management').then(value => { if (alive) setConnection(value); }, () => { if (alive) setFailed(true); });
    return () => { alive = false; };
  }, []);
  return <section className="auth-card beta-card">
    <header className="auth-brand"><img src={mark} alt="" width="46" height="46" /><span>Mirona English Pre-starter</span>
      {connection && <small>{label(connection.environment)}</small>}</header>
    {!connection && <><h1>{title[entryRole()]} Login</h1>{failed ?
      <p role="alert">School sign-in is temporarily unavailable. Ask your teacher for help.</p> :
      <p role="status">Checking the school connection…</p>}</>}
    {connection && <Suspense fallback={<p role="status">Opening your school workspace…</p>}><Portal connection={connection} /></Suspense>}
  </section>;
}

function Portal({ connection }: { connection: Connection }) {
  const [role, setRole] = useState(entryRole);
  const [stage, setStage] = useState<'login' | 'forgot' | 'sent' | 'password'>(recoveryLink ? 'password' : 'login');
  const [status, setStatus] = useState<'checking' | 'guest' | 'authenticated' | 'unavailable'>('checking');
  const [reason, setReason] = useState(location.hash === '#locked' ? 'This device was locked. Confirm the previous session with school staff before using a shared device.' :
    location.hash === '#expired' ? 'Your session expired. Sign in again.' : '');
  const [identities, setIdentities] = useState<Identity[]>([]);
  const [selectedOrg, setSelectedOrg] = useState('');
  const [refresh, setRefresh] = useState(0);
  const [rosterVersion, setRosterVersion] = useState(0);
  const rosterChanged = () => setRosterVersion(version => version + 1);
  useEffect(() => {
    let live = true;
    let generation = 0;
    const load = async (hasSession: boolean) => {
      const attempt = ++generation;
      if (!hasSession) {
        if (live) { setIdentities([]); setStatus('guest'); }
        return;
      }
      try {
        const reply = await rpc(connection).rpc('me');
        if (!live || generation !== attempt) return;
        requireOk(reply);
        setIdentities(Array.isArray(reply.data) ? reply.data : []);
        setStatus('authenticated');
      } catch {
        if (live && generation === attempt) { setIdentities([]); setStatus('unavailable'); }
      }
    };
    const { data: { subscription } } = connection.client.auth.onAuthStateChange((event, session) => {
      if (event === 'SIGNED_OUT') setReason('Your session has ended.');
      if (event === 'PASSWORD_RECOVERY') setStage('password');
      setTimeout(() => { if (live) void load(Boolean(session)); }, 0);
    });
    const check = () => { void connection.client.auth.getSession().then(result => {
      if (live) void load(Boolean(result.data.session));
    }); };
    check();
    window.addEventListener('focus', check);
    return () => { live = false; subscription.unsubscribe(); window.removeEventListener('focus', check); };
  }, [connection, refresh]);

  async function logout() {
    setStatus('checking');
    setIdentities([]);
    await connection.client.auth.stopAutoRefresh();
    const closed = await closeSession(connection).catch(() => false);
    history.replaceState(null, '', closed ? '#' + role : '#locked');
    window.location.reload();
  }
  if (status === 'checking') return <p role="status">Checking your session…</p>;
  if (status === 'unavailable') return <><h1>Session unavailable</h1><p role="alert">School access could not be verified.</p>
    <button type="button" onClick={() => void logout()}>Lock this device</button></>;
  if (stage === 'password') return status === 'authenticated' ? <>
    <h1>Set your password</h1>
    <Form text="Save password" action={async form => {
      requireOk(await connection.client.auth.updateUser({ password: formValue(form, 'password') }));
      if (callbackType === 'invite') requireOk(await rpc(connection).rpc('accept_teacher_invitation'));
      setRole(callbackType === 'invite' ? 'teacher' : identities.some(row => row.role === role) ? role :
        identities.some(row => row.role === 'admin') ? 'admin' : 'teacher');
      setStage('login');
      setRefresh(n => n + 1);
    }}><label>New password<input name="password" type="password" minLength={12} required autoComplete="new-password" /></label></Form>
  </> : <><h1>Link unavailable</h1><p>Request another link to continue.</p><button onClick={() => setStage('login')}>Back to sign-in</button></>;
  if (status === 'authenticated') {
    const allowed = identities.filter(row => row.role === role);
    const identity = allowed.find(row => row.org_id === selectedOrg) ?? allowed[0];
    return <>
      {allowed.length > 1 && <label>School<select value={identity?.org_id} onChange={event => setSelectedOrg(event.target.value)}>
        {allowed.map((row, index) => <option key={row.org_id} value={row.org_id}>School {index + 1}</option>)}</select></label>}
      {!identity ? <><h1>Access denied</h1><p>This account is unavailable for the selected portal.</p></> :
        identity.status === 'mfa-required' ? <Mfa connection={connection} done={() => setRefresh(n => n + 1)} /> :
        identity.status === 'active' ? <div key={identity.org_id + ':' + identity.profile_id + ':' + identity.role}>
          <SchoolWorkspace identity={identity} connection={connection} rosterVersion={rosterVersion} onLearnerAdded={rosterChanged}
            accounts={identity.role === 'admin' ? mode => <ProvisionAccount key={mode} identity={identity} connection={connection}
              initialMode={mode} rosterVersion={rosterVersion} onAccountChanged={rosterChanged} /> : undefined} />
        </div> :
        <><h1>{identity.status === 'disabled' ? 'Account disabled' : 'Session expired'}</h1>
          <p>{identity.status === 'disabled' ? 'Contact your school to restore access.' : 'Sign out and sign in again to continue.'}</p></>}
      <button className="auth-logout" type="button" onClick={() => void logout()}>Sign out</button>
      {identities.some(row => row.role !== role && (row.status === 'active' || row.status === 'mfa-required')) &&
        <button className="auth-text" type="button" onClick={() => {
          const next = role === 'teacher' ? 'admin' : 'teacher';
          history.replaceState(null, '', '#' + next);
          setRole(next);
        }}>Open {role === 'teacher' ? 'Administrator' : 'Teacher'} portal</button>}
    </>;
  }
  if (stage === 'sent') return <><h1>Check your inbox</h1><p>If the account can reset its password, a link will arrive shortly.</p>
    <button onClick={() => setStage('login')}>Back to sign-in</button></>;
  if (stage === 'forgot') return <><h1>Reset your password</h1>
    <Form text="Send reset link" action={async form => {
      await connection.client.auth.resetPasswordForEmail(formValue(form, 'email').trim(), { redirectTo: authURL().split('#')[0] });
      setStage('sent');
    }}><label>Email<input name="email" type="email" maxLength={254} required autoComplete="email" /></label></Form>
    <button onClick={() => setStage('login')}>Back to sign-in</button>
  </>;
  return <>
    <nav className="auth-role" aria-label="Sign-in type">{roles.map(item =>
      <button type="button" key={item} aria-pressed={role === item} onClick={() => {
        setRole(item); setReason(''); history.replaceState(null, '', '#' + item);
      }}>{title[item]}</button>)}</nav>
    <h1>{title[role]} sign-in</h1>
    <p>Use the account issued by your school.</p>
    {reason && <p role="status">{reason}</p>}
    <Form key={role} text="Sign in" action={async form => requireOk(await connection.client.auth.signInWithPassword({
      email: formValue(form, 'email').trim(), password: formValue(form, 'password'),
    }))}>
      <label>Email<input name="email" type="email" required maxLength={254} autoComplete="username" /></label>
      <label>Password<input name="password" type="password" required maxLength={128} autoComplete="current-password" /></label>
    </Form><button className="auth-text" type="button" onClick={() => setStage('forgot')}>Forgot password?</button>
  </>;
}

function Mfa({ connection, done }: { connection: Connection; done: () => void }) {
  const [factor, setFactor] = useState('');
  const [secret, setSecret] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(false);
  useEffect(() => {
    let alive = true;
    void connection.client.auth.mfa.listFactors().then(result => {
      if (!alive) return;
      if (result.error) setError(true);
      else setFactor(result.data.totp[0]?.id ?? '');
      setLoading(false);
    });
    return () => { alive = false; };
  }, [connection]);
  return <><h1>Administrator verification</h1>
    {loading ? <p role="status">Checking your authenticator…</p> : error ? <p role="alert">Verification could not be started.</p> :
      factor ? <Form text="Verify code" action={async form => {
        requireOk(await connection.client.auth.mfa.challengeAndVerify({ factorId: factor, code: formValue(form, 'totp') }));
        setSecret(''); done();
      }}>
        {secret && <p>Enter this setup key in your authenticator app <code className="auth-code">{secret}</code></p>}
        <label>Authenticator code<input name="totp" required pattern="[0-9]{6}" inputMode="numeric" autoComplete="one-time-code" /></label>
      </Form> : <Form text="Set up authenticator" action={async () => {
        const result = await connection.client.auth.mfa.enroll({ factorType: 'totp' });
        if (result.error) throw result.error;
        setFactor(result.data.id); setSecret(result.data.totp.secret);
      }}><p>Set up a personal authenticator with your school administrator.</p></Form>}
  </>;
}

function ProvisionAccount({ identity, connection, initialMode, rosterVersion, onAccountChanged }: {
  identity: Identity; connection: Connection; initialMode: 'teacher' | 'student'; rosterVersion: number; onAccountChanged: () => void;
}) {
  const [mode, setMode] = useState(initialMode);
  const [profile, setProfile] = useState('');
  const [saved, setSaved] = useState(false);
  const profiles = useSchoolData<{ profile_id: string; display_name: string; roster_code: string | null }[]>(
    identity.org_id + ':' + mode + ':' + rosterVersion, async signal => rpc(connection).rpc('account_connection_profiles', {
      p_org: identity.org_id, p_role: mode,
    }).abortSignal(signal),
  );
  return <section className="beta-panel"><h2>Connect an account</h2>
    <details><summary>Create teacher profile</summary>
      <Form text="Create teacher profile" action={async form => {
        const result = await rpc(connection).rpc('create_teacher_profile', {
          p_org: identity.org_id, p_name: formValue(form, 'name'),
        });
        if (result.error?.code === '42501') throw new StaffFormError('Your administrator account needs permission to manage accounts.');
        requireOk(result);
        setSaved(false);
        setMode('teacher');
        setProfile(result.data);
        onAccountChanged();
      }}><label>Teacher name<input name="name" required maxLength={80} autoComplete="off" /></label></Form>
    </details>
    <label>Account type<select value={mode} onChange={event => {
      setSaved(false);
      setProfile('');
      setMode(event.target.value === 'student' ? 'student' : 'teacher');
    }}>
      <option value="teacher">Teacher invitation</option><option value="student">Learner without email</option>
    </select></label>
    {profiles.error && <p role="alert">Could not load eligible profiles. <button type="button" onClick={profiles.reload}>Try again</button></p>}
    <Form key={mode} disabled={!profiles.data?.length}
      text={mode === 'teacher' ? 'Send staff invitation' : 'Create learner account'} action={async form => {
      setSaved(false);
      const result = await connection.client.functions.invoke('mirona-auth', { body: {
        action: mode === 'teacher' ? 'invite-teacher' : 'provision-student',
        orgId: identity.org_id, profileId: formValue(form, 'profile').trim(), email: formValue(form, 'email').trim(),
      } });
      if (result.error) {
        const response: unknown = result.error.context;
        const details = response instanceof Response ? await response.clone().json().catch(() => null) : null;
        if (details?.error === 'Email domain unavailable') throw new StaffFormError('This email domain is not on the school invitation list.');
        if (response instanceof Response && response.status === 403) throw new StaffFormError('The account could not be linked. Check your permissions and select an unconnected profile.');
        if (response instanceof Response && response.status === 409) throw new StaffFormError(mode === 'teacher' ?
          'The invitation could not be sent or linked. Check whether the email already has a school account, then ask the operator to check the Auth logs.' :
          'The learner account could not be linked. Refresh the profiles and try again.');
        throw new StaffFormError('The school account service is unavailable. Try again.');
      }
      setProfile('');
      setSaved(true);
      onAccountChanged();
    }}>
      <label>{mode === 'teacher' ? 'Teacher profile' : 'Learner profile'}<select name="profile" required
        value={profiles.data?.some(item => item.profile_id === profile) ? profile : ''}
        onChange={event => setProfile(event.target.value)}>
        <option value="">{profiles.error ? 'Profiles could not be loaded' :
          profiles.data?.length === 0 ? 'No unconnected profiles' : 'Choose a profile'}</option>
        {profiles.data?.map(item => <option key={item.profile_id} value={item.profile_id}>
          {item.display_name}{item.roster_code ? ' · ' + item.roster_code :
            profiles.data?.some(other => other.profile_id !== item.profile_id && other.display_name === item.display_name)
              ? ' · ' + item.profile_id.slice(-8) : ''}
        </option>)}
      </select></label>
      {mode === 'teacher' && <label>School email<input name="email" type="email" required maxLength={254} autoComplete="off" /></label>}
    </Form>
    {saved && <p role="status">{mode === 'student' ? 'Learner account created and activated.' : 'Invitation sent. The teacher must accept before they can be assigned to a class.'}</p>}
  </section>;
}

const root = document.getElementById('auth-root');
if (root && /^#student(?:\/|$)/.test(location.hash))
  location.replace(new URL('./' + location.hash, location.href));
else if (root) createRoot(root).render(<Start />);
