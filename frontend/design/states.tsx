import type { ReactNode } from 'react';

export function EmptyState({ title, children }: { title: string; children?: ReactNode }) {
  return <section className="state-panel"><h2>{title}</h2>{children}</section>;
}

export function LoadingState() {
  return <div className="state-panel" role="status">Getting your learning space ready…</div>;
}

export function ErrorState({ message, retry }: { message: string; retry?: () => void }) {
  return <section className="state-panel warning">
    <h2>Let’s try again</h2><p role="alert">{message}</p>
    {retry && <button className="button primary" type="button" onClick={retry}>Retry</button>}
  </section>;
}
