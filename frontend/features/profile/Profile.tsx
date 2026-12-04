import { useState, useSyncExternalStore } from 'react';
import type { FormEvent } from 'react';
import { useStudent } from '../../app/student-state';
import type { LocalProfile } from '../../domain/learning';
import { cue, defaultSpeakingRates, speechRateLimits, validSpeakingRates } from '../../domain/audio';
import { preferredVoiceLocale } from '../../content/audio';
import { Button, LessonHeader, Modal } from '../../design/components';
import { AudioButton } from '../../design/audio-button';

const voiceSample = cue('profile-voice-preview', 'It is a red book.');

export function ProfilePage() {
  const { profiles, active, create, edit, select, profileWarning, refresh } = useStudent();
  const [newName, setNewName] = useState('');
  const [target, setTarget] = useState<LocalProfile>();
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState('');
  async function submit(event: FormEvent<HTMLFormElement>, operation: () => Promise<void>, success: string) {
    event.preventDefault();
    if (busy) return;
    setBusy(true); setError(''); setNotice('');
    try { await operation(); setNotice(success); }
    catch (failure) { setError(failure instanceof Error ? failure.message : 'This change could not be saved.'); }
    finally { setBusy(false); }
  }
  return <>
    <LessonHeader tag="ON THIS DEVICE" title="Learning profiles" detail="Choose a profile to keep each learner’s practice separate. Use a nickname." />
    <p><a href={import.meta.env.BASE_URL + '#student'}>School sign-in</a></p>
    {profileWarning > 0 && <p className="warning" role="status">Some saved profiles could not be read.</p>}
    {error && <div className="warning"><p role="alert">{error}</p><Button className="secondary" onClick={() => {
      void refresh().then(() => setError(''), () => setError('The saved profiles could not be reloaded.'));
    }}>Reload profiles</Button></div>}
    {notice && <p role="status" className="feedback success">{notice}</p>}
    <div className="profile-grid">
      <section className="panel"><h2>Saved profiles</h2>
        {profiles.length ? <ul className="profile-list">{profiles.map(profile => <li key={profile.id}>
          <strong>{profile.displayName}</strong>
          {profile.id === active?.id ? <span className="current">Active</span> :
            <Button className="secondary" disabled={busy} onClick={() => active ? setTarget(profile) : select(profile.id)}>Switch</Button>}
        </li>)}</ul> : <p>No profiles yet.</p>}
        <form onSubmit={event => void submit(event, async () => { await create(newName); setNewName(''); }, 'Profile created.')}>
          <label htmlFor="new-name">New profile name</label>
          <input id="new-name" value={newName} onChange={event => setNewName(event.target.value)} maxLength={40} required autoComplete="off"/>
          <Button type="submit" disabled={busy}>Create profile</Button>
        </form>
      </section>
      {active && <ProfileSettings key={active.id + ':' + active.revision} profile={active} busy={busy} save={(event, changes) =>
        void submit(event, () => edit(active, changes), 'Profile settings saved.')} />}
    </div>
    {target && <Modal title="Switch learning profile?" onClose={() => setTarget(undefined)}>
      <p>Your saved work stays with {active?.displayName}. Continue as {target.displayName}?</p>
      <div className="actions"><Button className="secondary" onClick={() => setTarget(undefined)}>Keep current profile</Button>
        <Button onClick={() => { select(target.id); setTarget(undefined); setNotice('Active profile changed.'); }}>Switch profile</Button></div>
    </Modal>}
  </>;
}

type Changes = Pick<LocalProfile, 'displayName' | 'preferences'>;
function ProfileSettings({ profile, save, busy }: {
  profile: LocalProfile; busy: boolean; save: (event: FormEvent<HTMLFormElement>, changes: Changes) => void;
}) {
  const { audio } = useStudent();
  useSyncExternalStore(audio.subscribe, audio.changeCount);
  const deviceVoice = audio.availableBrowserVoice(preferredVoiceLocale);
  const [name, setName] = useState(profile.displayName);
  const [speed, setSpeed] = useState(profile.preferences.speed);
  const [effects, setEffects] = useState(profile.preferences.effects);
  const savedRates = profile.preferences.speechRates ?? defaultSpeakingRates;
  const [normal, setNormal] = useState(String(savedRates.normal));
  const [slow, setSlow] = useState(String(savedRates.slow));
  const speechRates = { normal: Number(normal), slow: Number(slow) };
  const validRates = validSpeakingRates(speechRates.normal, speechRates.slow);
  return <section className="panel"><h2>Your settings</h2>
    <form onSubmit={event => {
      audio.stop();
      save(event, { displayName: name, preferences: { speed, effects, speechRates } });
    }}>
      <label htmlFor="edit-name">Display name</label>
      <input id="edit-name" value={name} onChange={event => setName(event.target.value)} maxLength={40} required />
      <label htmlFor="speech-speed">Reading speed</label>
      <select id="speech-speed" value={speed} onChange={event => {
        audio.stop();
        setSpeed(event.target.value === 'slow' ? 'slow' : 'normal');
      }}>
        <option value="normal">Normal</option><option value="slow">Slow</option>
      </select>
      <label htmlFor="speech-normal">Normal rate</label>
      <input id="speech-normal" type="number" {...speechRateLimits} value={normal} required onChange={event => {
        audio.stop();
        setNormal(event.target.value);
      }} />
      <label htmlFor="speech-slow">Slow rate</label>
      <input id="speech-slow" type="number" {...speechRateLimits} value={slow} required onChange={event => {
        audio.stop();
        setSlow(event.target.value);
      }} />
      {!validRates && <p role="status">Use rates from 0.50 to 1.20. Slow must be at or below Normal.</p>}
      {deviceVoice && <p>Voice on this device: {deviceVoice.name}</p>}
      {validRates && <AudioButton cue={voiceSample} label="Preview voice" preview={{ speed, rates: speechRates }} />}
      <label className="check"><input type="checkbox" checked={effects} onChange={event => setEffects(event.target.checked)} /> Play sound effects</label>
      <Button type="submit" disabled={busy || !validRates}>Save settings</Button>
    </form>
  </section>;
}
