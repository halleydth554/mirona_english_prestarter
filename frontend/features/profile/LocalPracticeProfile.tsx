import { useState } from 'react';
import type { FormEvent } from 'react';
import { useStudent } from '../../app/student-state';
import { Button } from '../../design/components';

export function LocalPracticeProfile() {
  const { profiles, select, create } = useStudent();
  const [name, setName] = useState('');
  const [pending, setPending] = useState(false);
  const [failed, setFailed] = useState(false);
  async function start(event: FormEvent) {
    event.preventDefault();
    if (!name.trim() || pending) return;
    setPending(true);
    setFailed(false);
    try { await create(name.trim()); }
    catch { setFailed(true); setPending(false); }
  }
  return <>
    <h2>Who’s practising?</h2>
    {profiles.length > 0 && <div className="actions" aria-label="Saved profiles">{profiles.map(profile =>
      <Button key={profile.id} className="secondary" disabled={pending} onClick={() => select(profile.id)}>{profile.displayName}</Button>)}</div>}
    <form onSubmit={event => void start(event)}>
      <p>Your practice is saved on this device.</p>
      <label htmlFor="practice-nickname">{profiles.length ? 'New nickname' : 'Your nickname'}</label>
      <input id="practice-nickname" value={name} maxLength={40} autoComplete="off" required
        onChange={event => setName(event.target.value)} />
      <Button type="submit" disabled={pending || !name.trim()}>Continue to the activity</Button>
      {failed && <p role="alert">Your profile could not be saved. Try again.</p>}
    </form>
  </>;
}
