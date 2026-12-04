import { createContext, useCallback, useContext, useEffect, useState } from 'react';
import type { ReactNode } from 'react';
import type { LocalProfile, Preferences } from '../domain/learning';
import { browserAudio } from '../services/audio';
import { openLearningStorage } from '../services/storage';
import type { LearningStorage, ProfileUpdate } from '../services/storage';
import { ErrorState, LoadingState } from '../design/states';

const activeKey = 'mirona-v2:active-profile';
const defaults: Preferences = { speed: 'normal', effects: true };
function tabProfile() {
  try { return sessionStorage.getItem(activeKey) ?? ''; } catch { return ''; }
}
function setTabProfile(id: string) {
  try { sessionStorage.setItem(activeKey, id); } catch { /* The active profile lasts for this page. */ }
}

interface StudentState {
  storage: LearningStorage;
  profiles: LocalProfile[];
  active: LocalProfile | undefined;
  preferences: Preferences;
  audio: ReturnType<typeof browserAudio>;
  profileWarning: number;
  create(name: string): Promise<void>;
  edit(profile: LocalProfile, changes: ProfileUpdate): Promise<void>;
  select(id: string): void;
  refresh(): Promise<void>;
}

const Student = createContext<StudentState | null>(null);

export function useStudent() {
  const context = useContext(Student);
  if (!context) throw new Error('Student provider is required.');
  return context;
}

export function StudentProvider({ children }: { children: ReactNode }) {
  const [database, setDatabase] = useState<LearningStorage>();
  const [error, setError] = useState('');
  const [version, setVersion] = useState(0);
  useEffect(() => {
    let active = true;
    Promise.resolve().then(() => openLearningStorage(window.indexedDB)).then(storage => { if (active) setDatabase(storage); },
      () => { if (active) setError('Storage is unavailable. Check your browser settings and try again.'); });
    return () => { active = false; };
  }, [version]);
  if (error) return <main className="shell"><ErrorState message={error} retry={() => {
    setError(''); setVersion(x => x + 1);
  }} /></main>;
  if (!database) return <main className="shell"><LoadingState /></main>;
  return <ReadyStudent storage={database}>{children}</ReadyStudent>;
}

function ReadyStudent({ storage, children }: { storage: LearningStorage; children: ReactNode }) {
  const [activeId, setActiveId] = useState(tabProfile);
  const [profiles, setProfiles] = useState<LocalProfile[]>();
  const [profileWarning, setProfileWarning] = useState(0);
  const [error, setError] = useState('');
  const [audio] = useState(browserAudio);
  const [channel, setChannel] = useState<BroadcastChannel>();

  const refresh = useCallback(async () => {
    const result = await storage.profiles();
    setProfiles(result.items);
    setProfileWarning(result.skipped);
    setError('');
  }, [storage]);

  useEffect(() => {
    const fail = () => setError('The profiles could not be loaded.');
    void refresh().catch(fail);
    if (typeof BroadcastChannel === 'undefined') return;
    const next = new BroadcastChannel('mirona-v2:profiles');
    setChannel(next);
    next.onmessage = () => { void refresh().catch(fail); };
    return () => next.close();
  }, [refresh]);

  function select(id: string) {
    audio.stop();
    setActiveId(id);
    setTabProfile(id);
  }
  if (error) return <main className="shell"><ErrorState message={error} retry={() => void refresh().catch(() => setError('The profiles could not be loaded.'))} /></main>;
  if (!profiles) return <main className="shell"><LoadingState /></main>;
  const active = profiles.find(profile => profile.id === activeId);
  return <Student.Provider value={{
    storage, profiles, active, audio, profileWarning, refresh, select,
    preferences: active?.preferences ?? defaults,
    async create(name) {
      const newProfile = await storage.createProfile(name);
      await refresh();
      if (!active) select(newProfile.id);
      channel?.postMessage('updated');
    },
    async edit(profile, changes) {
      await storage.updateProfile(profile, changes);
      await refresh();
      channel?.postMessage('updated');
    },
  }}>{children}</Student.Provider>;
}
