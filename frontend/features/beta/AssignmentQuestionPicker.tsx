import { useState } from 'react';
import { rpc } from '../auth/client';
import type { Connection } from '../auth/client';
import { useSchoolData } from './workspace-data';

type Question = { id: string; prompt: string; options: { id: string; label: string }[] };
type BankProps = { connection: Connection; org: string; group: string; version: string; exercise: string; selected: string[] };
const pageSize = 25;

function useBank({ connection, org, group, version, exercise, selected }: BankProps, page?: number) {
  const key = page === undefined ? selected.join(':') : String(page);
  return useSchoolData<Question[]>(key ? `${version}:${exercise}:${key}` : '', async signal => rpc(connection)
    .rpc('assignment_bank_questions', { p_org: org, p_class: group, p_version: version, p_exercise: exercise,
      ...(page === undefined ? { p_selected: selected } : { p_offset: page * pageSize }),
    }).abortSignal(signal));
}

export function AssignmentQuestionPicker(props: BankProps & { onSelect: (ids: string[]) => void }) {
  const { selected, onSelect } = props;
  const [page, setPage] = useState(0);
  const bank = useBank(props, page);
  return <div className="assignment-bank-picker">
    <div className="beta-tools"><p role="status">{selected.length} {selected.length === 1 ? 'question' : 'questions'} selected</p>
      {selected.length > 0 && <button type="button" onClick={() => onSelect([])}>Clear selection</button>}</div>
    {bank.error ? <p role="alert">Could not load the question bank. <button type="button" onClick={bank.reload}>Try again</button></p> :
      !bank.data ? <p role="status">Loading questions…</p> : bank.data.length === 0 ? <p>No eligible questions on this page.</p> :
      <ul className="beta-reading">{bank.data.slice(0, pageSize).map(question => {
        const position = selected.indexOf(question.id);
        return <li key={question.id}>
          <label className="beta-remember">
            <input type="checkbox" checked={position >= 0} disabled={position < 0 && selected.length >= 100}
              onChange={event => onSelect(event.target.checked ? [...selected, question.id] : selected.filter(id => id !== question.id))} />
            {position >= 0 && `${position + 1}. `}{question.prompt}
          </label>
          <small>{question.options?.map(option => option.label).join(' · ')}</small>
        </li>;
      })}</ul>}
    {(page > 0 || (bank.data?.length ?? 0) > pageSize) && <div className="beta-tools">
      <button type="button" disabled={page === 0} onClick={() => setPage(value => value - 1)}>Previous questions</button>
      <button type="button" disabled={(bank.data?.length ?? 0) <= pageSize} onClick={() => setPage(value => value + 1)}>Next questions</button>
    </div>}
  </div>;
}

export function SelectedQuestionPreview(props: BankProps) {
  const bank = useBank(props);
  if (!props.selected.length) return <p>No questions selected.</p>;
  if (bank.error) return <p role="alert">Could not preview the selected questions. <button type="button" onClick={bank.reload}>Try again</button></p>;
  if (!bank.data) return <p role="status">Loading selected questions…</p>;
  return <>
    {bank.data.length !== props.selected.length && <p role="alert">Some selected questions are no longer available in the bank.</p>}
    <ol>{bank.data.map(question => <li key={question.id}>
      <strong>{question.prompt}</strong><ul>{question.options?.map(option => <li key={option.id}>{option.label}</li>)}</ul>
    </li>)}</ol>
  </>;
}
