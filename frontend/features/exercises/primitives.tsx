import { useId } from 'react';
import type { ReactNode } from 'react';
import type { Label } from '../../domain/questions/schema';
import { learningColors } from '../../domain/questions/colors';

export function Tile({ label, selected, click, children, className = '', test }: {
  label: string; selected?: boolean; click: () => void; children?: ReactNode; className?: string; test?: string;
}) {
  return <button type="button" className={'exercise-tile ' + className} aria-pressed={selected} aria-label={label}
    data-control={test} onClick={click}>{children ?? label}</button>;
}

export function Shape({ name, fill = 'currentColor', outline = false }: { name: string; fill?: string; outline?: boolean }) {
  const artwork = shapePath(name);
  return <svg viewBox="0 0 64 64" aria-hidden="true" fill={outline ? 'none' : fill}
    stroke="currentColor" strokeWidth="2.5" strokeLinejoin="round">{artwork}</svg>;
}

export function shapePath(name: string) {
  switch (name.toLowerCase()) {
    case 'triangle': return <path d="M32 7 58 55H6Z" />;
    case 'square': return <rect x="11" y="11" width="42" height="42" rx="3" />;
    case 'rectangle': return <rect x="5" y="16" width="54" height="32" rx="3" />;
    case 'star': return <path d="m32 5 7 18 20 1-15 13 5 20-17-11-17 11 5-20L5 24l20-1Z" />;
    case 'heart': return <path d="M32 55C4 36 5 16 17 13c7-2 12 2 15 7 4-5 9-9 16-7 12 3 13 23-16 42Z" />;
    case 'oval': return <ellipse cx="32" cy="32" rx="26" ry="17" />;
    case 'diamond': return <path d="M32 5 56 32 32 59 8 32Z" />;
    case 'balloon': return <path d="M32 4c-29 0-28 35-3 43l-3 6h12l-3-6C60 39 61 4 32 4Zm0 49q10 5-2 10" />;
    case 'basket': return <path d="M5 28h54l-8 28H13Zm13 0Q22 9 32 9t14 19M25 35v13m14-13v13" />;
    case 'butterfly': return <><path d="M30 31C21 2 4 4 5 19q0 10 12 15C1 44 13 64 30 44Zm4 0C43 2 60 4 59 19q0 10-12 15c16 10 4 30-13 10Z" /><path fill="none" d="M32 52V26l-6-9m6 9 6-9" /></>;
    case 'flower': return <><path d="M26 32C8 36 8 18 22 19c-4-15 20-15 20 0 15-3 17 17 2 17 6 14-14 21-20 10Z" /><circle cx="32" cy="30" r="6" fill="none" /><path d="M32 48v12m0-4 12-5" /></>;
    case 'bird': return <><path d="M6 31 23 37c12-9 8-25 23-24 8 1 12 6 11 12l6 3-7 5c-1 22-28 29-42 12Z" /><path fill="none" d="M24 43q11 1 19-9M32 54l-4 6m15-7-2 7" /><circle cx="49" cy="23" r="1" /></>;
    case 'fish': return <><path d="M5 14 19 25C34 8 52 16 60 32c-8 16-26 24-41 7L5 50Z" /><path fill="none" d="M40 21q-8 11 0 22" /><circle cx="47" cy="29" r="1" /></>;
    case 'frog': return <><path d="M16 26C9 10 28 6 31 18h3c6-13 23-6 17 8 15 10 12 27-4 27H17C1 53 0 36 16 26Z" /><path fill="none" d="M15 40q17 14 34 0" /><circle cx="22" cy="20" r="1.5" /><circle cx="43" cy="20" r="1.5" /></>;
    case 'jeep': return <><path d="M6 32h9l9-15h23l9 16h4v15H6Z" /><path fill="none" d="M22 32h27M35 18v14" /><circle cx="18" cy="49" r="7" fill="#f8f8f0" /><circle cx="48" cy="49" r="7" fill="#f8f8f0" /></>;
    case 'apple': return <><path d="M32 22C11 5 3 31 13 48c6 12 15 10 19 7 8 6 16 2 21-8C65 25 48 9 32 22Z" /><path fill="none" d="M32 21Q30 10 38 5m-6 11q6-9 16-6" /></>;
    case 'duck': return <><path d="m7 34 11 4c9 1 13-5 13-13-1-14 20-16 23-2l8 3-8 7c0 15-8 22-25 22Q9 55 7 34Z" /><circle cx="46" cy="24" r="1" /><path fill="none" d="M23 45q10 6 20-3" /></>;
    case 'cat': return <><path d="m10 8 15 12h15L54 8v24c10 24-11 26-22 26S1 54 10 31Z" /><path fill="none" d="m29 42 3 3 3-3M20 35h4m16 0h4M5 40l13 5m41-5-13 5" /></>;
    case 'horse': return <><path d="M11 53q3-23 13-33l5-13 7 11 9-8 3 15 13 17-8 10-16-5-3 9Z" /><path fill="none" d="M23 27q-6 11-7 19m30-11h2m9 12-9-3" /></>;
    case 'dog': return <><path d="M18 17h26c17-8 18 12 7 27h-5c-3 10-25 10-29 0h-5C-1 30 6 8 18 17Z" /><path fill="none" d="M17 23v18m29-18v18M22 33h3m14 0h3m-13 9h6l-3 4Z" /></>;
    case 'sheep': return <><path d="M10 40c-12-3-8-17 2-17-1-15 17-18 22-9 12-9 25 1 22 11 12 8 1 22-11 21H14Z" /><path d="M43 31q17-10 17 4 0 14-13 11-9-2-4-15Z" /><path fill="none" d="M16 46v10m18-10v10m16-21h2" /></>;
    default: return <circle cx="32" cy="32" r="22" />;
  }
}

export function LabelArt({ item }: { item: Label }) {
  const clip = useId();
  if (!item.paint) return item.label;
  const { color, secondary, mark } = item.paint;
  return <span className="educational-mark" aria-hidden="true">
    {secondary ? <svg viewBox="0 0 64 64" stroke="currentColor" strokeWidth="2.5" strokeLinejoin="round">
      <defs><clipPath id={clip}><path d="M32 0h32v64H32Z" /></clipPath></defs>
      <g fill={learningColors[color]}>{shapePath(mark)}</g>
      <g fill={learningColors[secondary]} clipPath={'url(#' + clip + ')'}>{shapePath(mark)}</g>
    </svg> : mark === 'swatch' ? <span style={{ backgroundColor: learningColors[color] }} /> :
      <Shape name={mark} fill={learningColors[color]} />}
  </span>;
}

export const colorOf = (color: string) => ({
  red: '#c94959', blue: '#316ec3', green: '#328466', yellow: '#e4aa2d', purple: '#795ba7', pink: '#d9769a',
  black: '#20272c', brown: '#985e37', white: '#fff', gray: '#778390', orange: '#d67530',
}[color.toLowerCase()] ?? '#d8e6dc');

export function TokenBoard({ items, order, selected, add, remove, move, slots, mode, leadPiece }: {
  items: readonly Label[]; order: readonly string[]; selected: readonly string[];
  add: (id: string) => void; remove: (id: string) => void; move: (id: string, offset: -1 | 1) => void;
  slots: number; mode: string;
  leadPiece?: { src: string; alt: string };
}) {
  const available = order.flatMap(id => items.find(item => item.id === id) ?? []);
  return <div className={'token-board ' + mode}>
    {leadPiece && <img className="token-lead-piece" src={leadPiece.src} alt={leadPiece.alt} />}
    <ol className="token-slots" aria-label="Answer slots">
      {Array.from({ length: slots }, (_, index) => {
        const id = selected[index];
        const token = items.find(item => item.id === id);
        return <li key={index} className="token-slot">
          {token && id ? <>
            <Tile label={'Remove ' + token.label + ' from slot ' + (index + 1)} test={'remove-' + id} click={() => remove(id)}>
              {token.label}
            </Tile>
            <span className="token-move">
              <button type="button" aria-label={'Move ' + token.label + ' earlier'} disabled={index === 0} onClick={() => move(id, -1)}>←</button>
              <button type="button" aria-label={'Move ' + token.label + ' later'} disabled={index + 1 === selected.length} onClick={() => move(id, 1)}>→</button>
            </span>
          </> : <span aria-label={'Empty slot ' + (index + 1)} className="empty-slot">·</span>}
        </li>;
      })}
    </ol>
    <div className="tile-tray" role="group" aria-label="Available tokens">{available.map(token =>
      selected.includes(token.id) ? null : <Tile key={token.id} label={token.label} test={'add-' + token.id} click={() => add(token.id)} />)}
    </div>
  </div>;
}
