import { createContext, useCallback, useContext, useEffect, useState } from 'react';
import type { ReactNode } from 'react';
import type { ManagementSnapshot, Principal } from '../../domain/administration';
import { rolePermissions } from '../../domain/administration';
import { createMemoryAdministration } from '../../services/administration';
import { admin, demoData } from './fixtures';
import { Empty } from './components';

const repository = createMemoryAdministration(demoData);
const learner: Principal = { id: 'catalog-preview', role: 'student', orgId: demoData.organization.id, permissions: rolePermissions.student };
export const previewStudentCatalog = () => repository.publishedCatalog(learner);
export const previewDirectory = () => repository.snapshot(admin);
interface Scope {
  actor: Principal; data: ManagementSnapshot; repository: typeof repository;
  change<T>(command: Promise<T>): Promise<T>;
}
const Context = createContext<Scope | undefined>(undefined);
export function useManagement() {
  const scope = useContext(Context);
  if (!scope) throw new Error('A staff preview context is required.');
  return scope;
}
export function ManagementScope({ actor, children }: { actor: Principal; children: ReactNode }) {
  const [data, setData] = useState<ManagementSnapshot>();
  const [error, setError] = useState(false);
  const refresh = useCallback(async () => { setData(await repository.snapshot(actor)); }, [actor]);
  useEffect(() => { void refresh().catch(() => setError(true)); }, [refresh]);
  if (error) return <div role="alert"><Empty title="The staff workspace could not load." />
    <button onClick={() => { setError(false); void refresh().catch(() => setError(true)); }}>Try again</button></div>;
  if (!data) return <p role="status">Loading staff preview…</p>;
  const change: Scope['change'] = async command => {
    const result = await command;
    await refresh();
    return result;
  };
  return <Context.Provider value={{ actor, data, repository, change }}>{children}</Context.Provider>;
}
