import { useEffect, useRef } from 'react';
import type { ButtonHTMLAttributes, ReactNode } from 'react';
import { Link } from 'react-router';
import type { AssetRef, Theme } from '../domain/catalog';
import { studentAsset } from '../content/assets';

export function Button({ className = 'primary', type = 'button', ...props }: ButtonHTMLAttributes<HTMLButtonElement>) {
  return <button {...props} className={'button ' + className} type={type} />;
}

export function ActionLink({ to, children, secondary = false }: { to: string; children: ReactNode; secondary?: boolean }) {
  return <Link className={'button ' + (secondary ? 'secondary' : 'primary')} to={to}>{children}</Link>;
}

export function Picture({ asset, className, alt }: { asset?: AssetRef; className?: string; alt?: string }) {
  const picture = studentAsset(asset);
  return picture ? <img className={className} src={picture.url} alt={alt ?? picture.alt} /> : null;
}

export function ProgressBar({ value, total, label }: { value: number; total: number; label: string }) {
  return <progress className="progress" aria-label={label} value={value} max={Math.max(1, total)}>{value} / {total}</progress>;
}

export function FeedbackPanel({ message, tone = 'hint' }: { message: string; tone?: 'hint' | 'success' | 'retry' }) {
  return <div className={'feedback ' + tone} role="status">{message}</div>;
}

export function LessonHeader({ tag, title, detail, action }: { tag: string; title: string; detail?: string; action?: ReactNode }) {
  return <header className="lesson-header">
    <div><p className="eyebrow">{tag}</p><h1>{title}</h1>{detail && <p className="intro">{detail}</p>}</div>
    {action && <div>{action}</div>}
  </header>;
}

export function LessonCard({ title, detail, to, status }: { title: string; detail: string; to: string; status: string }) {
  return <article className="lesson-card"><div><h3>{title}</h3><p>{detail}</p><p className="card-status">{status}</p></div>
    <ActionLink to={to} secondary>Open lesson</ActionLink></article>;
}

export function WorldCard({ title, detail, to, art }: { title: string; detail: string; to: string; art?: AssetRef }) {
  return <article className="world-card">
    <Picture asset={art} className="world-picture" />
    <div className="world-copy"><h3>{title}</h3><p>{detail}</p><Link to={to}>Visit world <span aria-hidden="true">›</span></Link></div>
  </article>;
}

export function GameShell({ theme, children }: { theme: Theme; children: ReactNode }) {
  return <section className={'game-shell layout-' + theme.layout} data-skin={theme.skin} data-motion={theme.motion}>
    {theme.scene && <Picture asset={theme.scene} className="game-scene" alt="" />}{children}
  </section>;
}

export function Reward({ title, detail, art }: { title: string; detail: string; art?: AssetRef }) {
  return <article className="reward"><span className="reward-icon">
    {art ? <Picture asset={art} alt="" /> :
      <svg viewBox="0 0 36 36" aria-hidden="true"><path d="m18 3 4.7 9.5 10.5 1.6-7.6 7.4 1.8 10.5-9.4-5-9.4 5 1.8-10.5-7.6-7.4 10.5-1.6Z" fill="currentColor"/></svg>}
  </span><div><h3>{title}</h3><p>{detail}</p></div></article>;
}

export function Modal({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const node = dialog.current;
    const before = document.activeElement;
    node?.showModal();
    return () => {
      node?.close();
      if (before instanceof HTMLElement && before.isConnected) before.focus();
    };
  }, []);
  return <dialog ref={dialog} aria-labelledby="modal-heading" onCancel={event => { event.preventDefault(); onClose(); }}>
    <h2 id="modal-heading">{title}</h2>{children}
  </dialog>;
}
