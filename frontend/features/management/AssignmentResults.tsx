import { useEffect, useMemo, useState } from 'react';
import { completedChallenge, objectiveEvidence, teacherRow } from '../../domain/practice-progress';
import { challengeAvailability } from '../../domain/assignments';
import { scopedAssignments } from '../../services/assignment-workspace';
import { practiceStorage } from '../../services/practice-storage';
import type { Session } from '../../domain/session';
import { assignmentEnvironment, assignmentProfile, useWorkspace } from './assignment-data';
import { DataTable, PageHeader, Panel } from './components';
import { formatLabel } from '../practice/PracticeSetup';
import { useManagement } from './state';

const percent = (value: number | null | undefined) => value == null ? '—' : Math.round(value * 100) + '%';
const assignmentKey = (row: { id: string; version: number }) => row.id + ':' + row.version;

export function AssignmentResults() {
  const { actor, data } = useManagement();
  const workspace = useWorkspace();
  const environment = useMemo(() => assignmentEnvironment(workspace), [workspace]);
  const assignments = scopedAssignments(actor, data, workspace).filter(row => row.publishedAt !== undefined).slice().reverse();
  const [selected, setSelected] = useState('');
  const [results, setResults] = useState<{ id: string; rows?: Session[] }>();
  const [student, setStudent] = useState('');
  const selection = assignments.find(row => assignmentKey(row) === selected) ?? assignments[0];
  const key = selection && assignmentKey(selection);
  const roster = selection ? data.students.filter(row =>
    (!selection.studentId || selection.studentId === row.id) && data.enrollments.some(enrollment =>
      enrollment.classId === selection.classId && enrollment.studentId === row.id &&
      (!enrollment.endedAt || Date.parse(enrollment.endedAt) >= (selection.publishedAt ?? 0)))) : [];
  useEffect(() => {
    if (!selection || !key) return;
    let active = true;
    const repository = practiceStorage(environment.context, 'lab');
    void Promise.all(roster.map(student => repository.list(assignmentProfile(student.id)))).then(rows => {
      if (active) setResults({ id: key, rows: rows.flatMap(row => row.items.map(item => item.session)).filter(row =>
        row.header.assignment?.id === selection.id && row.header.assignment.version === selection.version) });
    }, () => { if (active) setResults({ id: key }); });
    return () => { active = false; };
  }, [key, environment.context, data]);
  const sessions = results?.id === key ? results?.rows : undefined;
  const rows = roster.map(row => {
    const attempts = sessions?.filter(session => session.header.profileId === assignmentProfile(row.id)) ?? [];
    const completed = attempts.filter(session => session.status === 'completed');
    const accepted = new Set(completed.filter(completedChallenge)
      .map(session => session.header.assignment?.challengeId));
    const latest = completed[0] && teacherRow(completed[0]);
    const best = completed.map(teacherRow).reduce<ReturnType<typeof teacherRow>>((best, sample) =>
      !best || (sample?.metrics.completionRate ?? -1) > (best.metrics.completionRate ?? -1) ? sample : best, undefined);
    return { row, attempts, accepted: accepted.size, latest, best };
  });
  const detail = rows.find(row => row.row.id === student);
  return <><PageHeader title="Assignment Results" detail="Synthetic local-practice evidence. Official assessment is disabled." />
    {!selection ? <Panel><p>No assignments published yet.</p></Panel> : <>
      <Panel><label>Assignment version<select name="report-assignment" value={key} onChange={event => { setSelected(event.target.value); setStudent(''); }}>
        {assignments.map(row => <option key={assignmentKey(row)} value={assignmentKey(row)}>{row.title} · {row.classId} · v{row.version}</option>)}</select></label>
        <details><summary>Challenge configuration</summary><ol>
          {selection.challenges.map(row => <li key={row.id}>{formatLabel(row.exercise)} · {row.count} assigned · {challengeAvailability(selection.bank, row)} eligible</li>)}
        </ol></details></Panel>
      {!sessions ? <p role="status">{results?.id === key ? 'Results could not be opened.' : 'Opening local results…'}</p> :
        <DataTable title="Assignment progress" rows={rows} id={row => row.row.id} columns={[
          { title: 'Learner', cell: value => <button type="button" onClick={() => setStudent(value.row.id)}>{value.row.displayName}</button> },
          { title: 'Status', cell: value => value.accepted === selection.challenges.length ? 'Completed' :
            value.attempts.some(row => row.rounds.some(round => round.technical.length)) ? 'Technical issue' :
              value.attempts.length ? 'In progress' : 'Not started' },
          { title: 'Challenges', cell: value => value.accepted + ' / ' + selection.challenges.length },
          { title: 'Attempts', cell: value => value.attempts.length },
          { title: 'Latest first try', cell: value => percent(value.latest?.metrics.firstAccuracy) },
          { title: 'Best completion', cell: value => percent(value.best?.metrics.completionRate) },
        ]} />}
      {detail && <Panel title={detail.row.displayName + ' · Attempt history'}>
        {detail.attempts.map(session => {
          const report = teacherRow(session);
          const objectives = (session.header.pinnedContext ?? environment.context).lessons
            .find(scope => scope.lessonVersionId === session.header.lessonVersionId)?.mixedReview;
          return <details key={session.header.id}><summary>{session.header.assignment?.challengeId} · {session.status} · {new Date(session.updatedAt).toLocaleDateString()}</summary>
            <p>{report ? report.metrics.completed + ' activities solved · First try ' + percent(report.metrics.firstAccuracy) +
              ' · Eventual completion ' + percent(report.metrics.eventualCorrectness) +
              ' · ' + report.metrics.retries + ' retries · ' + report.metrics.hints + ' hints · ' + Math.round(report.metrics.activeMs / 1000) +
              ' seconds · ' + report.metrics.technical + ' technical events' : 'This attempt has not finished.'}</p>
            {report && <ul>{report.topics.map(topic => <li key={topic.key}>{topic.key} · {topic.missedFirst} missed of {topic.practiced}</li>)}</ul>}
            {objectives && <section aria-label="Curriculum coverage"><h3>Curriculum coverage</h3>
              <ul>{objectiveEvidence(session, objectives).map(row => <li key={row.topic}>{formatLabel(row.topic.replace(':', ' · '))} · {
                row.correct || row.incorrect ? row.correct + ' correct / ' + row.incorrect + ' incorrect on the first try' :
                  !row.selected ? 'Not assessed' : row.technical ? 'Technical failure' : 'Insufficient evidence'
              }{row.technical > 0 && (row.correct > 0 || row.incorrect > 0) ? ' · ' + row.technical + ' technical issues' : ''}</li>)}</ul></section>}
            <ul>{session.rounds.flatMap((round, index) => round.attempts.map(attempt =>
              <li key={attempt.id}>Activity {index + 1} · {attempt.unit} · Try {attempt.number} · {attempt.correct ? 'Correct' : 'Incorrect'}</li>))}</ul>
          </details>;
        })}
        {!detail.attempts.length && <p>No attempts for this assignment.</p>}
      </Panel>}
    </>}
  </>;
}
