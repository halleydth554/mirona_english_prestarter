import { useEffect, useId, useRef, useState } from 'react';
import type { FormEvent, ReactNode } from 'react';
import { Link, useLocation } from 'react-router';

export function PageHeader({ title, detail, action, parent }: {
  title: string; detail?: string; action?: ReactNode; parent?: { to: string; label: string };
}) {
  const { pathname } = useLocation();
  const portal = '/' + pathname.split('/')[1];
  const isOverview = pathname === portal;
  return <>
    {!isOverview && <nav className="breadcrumbs" aria-label="Breadcrumb">
      <Link to={portal}>Overview</Link>
      {parent && <><span aria-hidden="true">/</span><Link to={parent.to}>{parent.label}</Link></>}
      <span aria-hidden="true">/</span><span aria-current="page">{title}</span>
    </nav>}
    <header className="manage-heading"><div><h1>{title}</h1>{detail && <p>{detail}</p>}</div>{action}</header>
  </>;
}

export function Panel({ title, children }: { title?: string; children: ReactNode }) {
  return <section className="manage-panel">{title && <h2>{title}</h2>}{children}</section>;
}
export function Empty({ title, detail }: { title: string; detail?: string }) {
  return <div className="manage-empty"><strong>{title}</strong>{detail && <p>{detail}</p>}</div>;
}
export function Badge({ value }: { value: string }) {
  return <span className="manage-badge" data-status={value}>{value.replaceAll('-', ' ')}</span>;
}
export function dateLabel(value: string) {
  return new Intl.DateTimeFormat('en', { dateStyle: 'medium', timeZone: 'UTC' }).format(new Date(value));
}

export interface Column<T> {
  title: string; cell(row: T): ReactNode; orderBy?(row: T): string | number;
}
export function DataTable<T>({ title, rows, columns, id, search, filters, exportRows, empty = 'No records match your filters.' }: {
  title: string; rows: readonly T[]; columns: readonly Column<T>[]; id: (row: T) => string;
  search?: (row: T) => string; filters?: ReactNode; exportRows?: (rows: readonly T[]) => void; empty?: string;
}) {
  const [query, setQuery] = useState('');
  const [sort, setSort] = useState<{ index: number; descending: boolean }>();
  const [page, setPage] = useState(0);
  const count = 8;
  const q = query.trim().toLocaleLowerCase();
  const matches = search && q ? rows.filter(row => search(row).toLocaleLowerCase().includes(q)) : [...rows];
  const sortBy = sort && columns[sort.index]?.orderBy;
  if (sortBy && sort) matches.sort((a, b) => {
    const one = sortBy(a), two = sortBy(b);
    return (typeof one === 'number' && typeof two === 'number' ? one - two :
      String(one).localeCompare(String(two), undefined, { numeric: true })) * (sort.descending ? -1 : 1);
  });
  const pages = Math.max(1, Math.ceil(matches.length / count));
  const currentPage = Math.min(page, pages - 1);
  return <Panel>
    {(search || filters || exportRows) && <div className="table-controls" onChange={() => setPage(0)}>
      {search && <label>Search {title.toLowerCase()}<input type="search" value={query} onChange={event => setQuery(event.target.value)} /></label>}
      {filters}
      {exportRows && <button disabled={!matches.length} onClick={() => exportRows(matches)}>Export filtered list</button>}
    </div>}
    {matches.length ? <div className="table-scroll" tabIndex={0} role="region" aria-label={title}>
      <table><thead><tr>{columns.map((column, index) => <th key={column.title} scope="col"
        aria-sort={sort?.index === index ? sort.descending ? 'descending' : 'ascending' : undefined}>
        {column.orderBy ? <button className="sort-button" type="button" onClick={() => {
          setSort({ index, descending: sort?.index === index && !sort.descending });
          setPage(0);
        }}>{column.title} <span aria-hidden="true">{sort?.index === index ? sort.descending ? '▾' : '▴' : '↕'}</span></button> : column.title}
      </th>)}</tr></thead><tbody>
        {matches.slice(currentPage * count, (currentPage + 1) * count).map(row => <tr key={id(row)}>
          {columns.map(column => <td key={column.title}>{column.cell(row)}</td>)}
        </tr>)}
      </tbody></table>
    </div> : <Empty title={empty} />}
    <div className="table-footer">
      <span role="status">{matches.length ? currentPage * count + 1 : 0}–{Math.min(matches.length, (currentPage + 1) * count)} of {matches.length}</span>
      {pages > 1 && <div className="manage-actions">
        <button disabled={currentPage === 0} onClick={() => setPage(currentPage - 1)}>Previous</button>
        <button disabled={currentPage + 1 === pages} onClick={() => setPage(currentPage + 1)}>Next</button>
      </div>}
    </div>
  </Panel>;
}

export function Modal({ title, children, close }: { title: string; children: ReactNode; close: () => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  useEffect(() => {
    const dialog = ref.current;
    dialog?.showModal();
    return () => dialog?.close();
  }, []);
  return <dialog ref={ref} className="manage-dialog" aria-labelledby={titleId} onCancel={event => { event.preventDefault(); close(); }}>
    <h2 id={titleId}>{title}</h2>{children}
  </dialog>;
}

export function CommandForm({ children, commit, label, done, cancel, reset = true, success = 'Saved in this preview.' }: {
  children: ReactNode; commit: (data: FormData) => Promise<unknown>; label: string; done?: () => void; cancel?: () => void;
  reset?: boolean; success?: string;
}) {
  const [pending, setPending] = useState(false);
  const [error, setError] = useState('');
  const [saved, setSaved] = useState(false);
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending) return;
    const form = event.currentTarget;
    const data = new FormData(form);
    setPending(true); setError(''); setSaved(false);
    try { await commit(data); setSaved(true); if (reset) form.reset(); done?.(); }
    catch (failure) { setError(failure instanceof Error ? failure.message : 'The operation could not be completed.'); }
    finally { setPending(false); }
  }
  return <form className="manage-form" onSubmit={event => void submit(event)}>
    <fieldset disabled={pending}>{children}</fieldset>
    {error && <p role="alert" className="manage-error">{error}</p>}
    {saved && success && <p role="status">{success}</p>}
    <div className="manage-actions">
      {cancel && <button type="button" onClick={cancel} disabled={pending}>Cancel</button>}
      <button className="manage-primary" type="submit" disabled={pending}>{pending ? 'Working…' : label}</button>
    </div>
  </form>;
}

export function Confirm({ title, detail, commit, close }: {
  title: string; detail: string; commit: () => Promise<unknown>; close: () => void;
}) {
  return <Modal title={title} close={close}><CommandForm label="Confirm" commit={commit} done={close} cancel={close}>
    <p>{detail}</p>
  </CommandForm></Modal>;
}

export function value(input: FormData, key: string) { return String(input.get(key) ?? ''); }
export function downloadCsv(filename: string, contents: string) {
  const url = URL.createObjectURL(new Blob(['\ufeff', contents], { type: 'text/csv;charset=utf-8' }));
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  anchor.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
