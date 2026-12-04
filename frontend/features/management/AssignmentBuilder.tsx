import { useMemo, useState } from 'react';
import { Link } from 'react-router';
import type { Assignment, AssignmentInput, AssignmentScope, Challenge } from '../../domain/assignments';
import { cloneTemplate, reviewAssignment, scopeLessons, scopes } from '../../domain/assignments';
import { archiveAssignment, saveAssignment, scopedAssignments } from '../../services/assignment-workspace';
import { formatLabel } from '../practice/PracticeSetup';
import { assignmentEnvironment, reviewLessonIds, updateWorkspace, useWorkspace } from './assignment-data';
import { Badge, PageHeader, Panel } from './components';
import { useManagement } from './state';

export function AssignmentBuilder() {
  const workspace = useWorkspace();
  const { actor, data } = useManagement();
  const environment = useMemo(() => assignmentEnvironment(workspace), [workspace]);
  const locations = scopes(environment.catalog);
  const classes = data.classes.filter(row => row.status === 'active');
  const [input, setInput] = useState<AssignmentInput>(() => ({ classId: classes[0]?.id ?? '',
    scope: locations.find(row => row.value.kind === 'lesson')!.value, title: 'Class practice', challenges: [],
    completion: 'flexible', allowRetakes: true }));
  const [edit, setEdit] = useState<Assignment>();
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');
  const [preview, setPreview] = useState(false);
  const review = reviewAssignment(input, environment);
  const pool = review.choices;
  const reviewLessons = scopeLessons(input.scope, environment).filter(row => reviewLessonIds.has(row.lesson.id));
  const reviewPath = (slug: string) => './#/review/' + slug;
  const types: Challenge['exercise'][] = [...new Set(pool.map(q => q.exerciseType))];
  if (review.versions.length === 1 && review.versions[0]?.mixedReview?.length) types.push('mixed-review');
  const templates = workspace.templates.filter(row => row.status === 'published' && row.scope.id === input.scope.id &&
    row.scope.kind === input.scope.kind && !workspace.templates.some(other => other.id === row.id && other.version > row.version &&
      (other.status === 'published' || other.status === 'archived')));
  const rows = scopedAssignments(actor, data, workspace).slice().reverse();
  const update = (next: Partial<AssignmentInput>) => { setInput({ ...input, ...next }); setNotice(''); setError(''); };
  function updateChallenge(id: string, patch: Partial<Challenge>) {
    update({ challenges: input.challenges.map(item => item.id === id ? { ...item, ...patch } : item) });
  }
  function move(index: number, offset: number) {
    const reordered = [...input.challenges];
    [reordered[index], reordered[index + offset]] = [reordered[index + offset]!, reordered[index]!];
    update({ challenges: reordered });
  }
  function save(action: 'draft' | 'publish') {
    setError(''); setNotice('');
    try {
      const result = saveAssignment(workspace, actor, data, environment, input, Date.now(), action, edit);
      updateWorkspace(result.state);
      setEdit(result.value);
      setNotice(action === 'publish' ? 'Assignment published in preview.' : 'Draft saved in preview.');
    } catch (error) { setError(error instanceof Error ? error.message : 'Could not save this assignment.'); }
  }
  const scopeKey = (scope: AssignmentScope) => scope.kind + ':' + scope.id;
  return <div className="assignment-workspace"><PageHeader title="Assignment Builder"
    detail="Pick the class, learning content and challenges. The learner opens the assignment and plays."
    action={<Link to="/teacher/assignment-student">Open Assignment Lab</Link>} />
    <Panel title="Learning scope">
      <div className="assignment-fields">
        <label>Class<select name="assignment-class" value={input.classId} disabled={Boolean(edit)}
          onChange={event => update({ classId: event.target.value, studentId: undefined })}>
          {classes.map(row => <option key={row.id} value={row.id}>{row.title}</option>)}</select></label>
        <label>Course, unit or lesson<select name="assignment-scope" value={scopeKey(input.scope)}
          onChange={event => update({ scope: locations.find(row => scopeKey(row.value) === event.target.value)!.value, challenges: [], template: undefined })}>
          {locations.map(row => <option key={scopeKey(row.value)} value={scopeKey(row.value)}>
            {formatLabel(row.value.kind)} · {row.title}</option>)}</select></label>
      </div>
      {templates.map(template => <button key={template.id} type="button" onClick={() => update({
        challenges: cloneTemplate(template), template: { id: template.id, version: template.version },
        completion: template.completion, allowRetakes: template.allowRetakes,
      })}>Use {template.title} template</button>)}
    </Panel>
    <Panel title="Practice challenges">
      {input.challenges.map((row, index) => <fieldset className="assignment-challenge" key={row.id}>
        <legend>Challenge {index + 1}</legend>
        <div className="assignment-fields">
          <label>Exercise type<select name={'challenge-exercise-' + index} value={row.exercise}
            onChange={event => updateChallenge(row.id, { exercise: event.target.value as Challenge['exercise'] })}>
            {!types.includes(row.exercise) && <option value={row.exercise}>Unavailable · {formatLabel(row.exercise)}</option>}
            {types.map(type => <option key={type} value={type}>{formatLabel(type)}</option>)}</select></label>
          <label>Questions<input name={'challenge-count-' + index} type="number" min={1} max={100} value={row.count || ''}
            onChange={event => updateChallenge(row.id, { count: event.target.valueAsNumber })} /></label>
        </div>
        <p>{review.rows[index]?.available ?? 0} unique questions available</p>
        {review.rows[index]?.coverage && <p>Coverage estimate: {review.rows[index].coverage.covered.length} of {
          review.rows[index].coverage.required.length} objectives. {review.rows[index].coverage.uncovered.length > 0 &&
          'Not covered in this sample: ' + review.rows[index].coverage.uncovered.map(formatLabel).join(', ')}</p>}
      {reviewLessons.filter(({ lesson }) => pool.some(q => q.lessonId === lesson.id && q.exerciseType === row.exercise &&
        (!row.skill || q.primarySkill === row.skill))).map(({ lesson }) => <p key={lesson.id}>
          <a target="_blank" rel="noopener" href={reviewPath(lesson.slug) + '?view=game&exercise=' + row.exercise +
            (row.skill ? '&skill=' + encodeURIComponent(row.skill) : '')}>Preview {lesson.title.split(' · ')[0]} game</a></p>)}
        <div className="manage-actions">
          <button type="button" disabled={index === 0} onClick={() => move(index, -1)}>Move up</button>
          <button type="button" disabled={index === input.challenges.length - 1} onClick={() => move(index, 1)}>Move down</button>
          <button type="button" onClick={() => update({ challenges: [...input.challenges, { ...row, id: crypto.randomUUID() }] })}>Duplicate</button>
          <button type="button" onClick={() => update({ challenges: input.challenges.filter(item => item.id !== row.id) })}>Remove</button>
        </div>
        <details><summary>Challenge options</summary><div className="assignment-fields">
          <label>Difficulty<select value={row.difficulty ?? ''} onChange={event => updateChallenge(row.id, {
            difficulty: (event.target.value || undefined) as Challenge['difficulty'],
          })}><option value="">Any</option>{['easy', 'medium', 'hard'].map(value => <option key={value}>{value}</option>)}</select></label>
          <label>Skill<select value={row.skill ?? ''} onChange={event => updateChallenge(row.id, { skill: event.target.value || undefined })}>
            <option value="">Any</option>{[...new Set(pool.filter(q => row.exercise === 'mixed-review' || q.exerciseType === row.exercise).flatMap(q => [q.primarySkill, ...q.skillTags]))]
              .map(skill => <option key={skill} value={skill}>{formatLabel(skill)}</option>)}</select></label>
          <label>Question selection<select value={row.selection ?? 'adaptive'} onChange={event => updateChallenge(row.id, {
            selection: event.target.value === 'balanced' ? 'balanced' : 'adaptive',
          })}><option value="adaptive">Adaptive</option><option value="balanced">Seeded baseline</option></select></label>
        </div></details>
      </fieldset>)}
      <button type="button" disabled={!types.length || input.challenges.length >= 32} onClick={() => {
        if (types[0]) update({ challenges: [...input.challenges, { id: crypto.randomUUID(), exercise: types[0], count: 1 }] });
      }}>Add challenge</button>
      {!types.length && <p>No compatible published question pools.</p>}
    </Panel>
    <Panel><details><summary>Assignment options</summary><div className="assignment-fields">
      <label>Title<input value={input.title} maxLength={100} onChange={event => update({ title: event.target.value })} /></label>
      <label>Due date<input type="date" value={input.dueDate ?? ''} onChange={event => update({ dueDate: event.target.value || undefined })} /></label>
      <label>Student target<select value={input.studentId ?? ''} onChange={event => update({ studentId: event.target.value || undefined })}>
        <option value="">Whole class</option>{data.students.filter(row => data.enrollments.some(enrollment =>
          enrollment.classId === input.classId && enrollment.studentId === row.id && !enrollment.endedAt))
          .map(row => <option key={row.id} value={row.id}>{row.displayName}</option>)}</select></label>
      <label>Completion<select value={input.completion} onChange={event => update({ completion: event.target.value === 'sequential' ? 'sequential' : 'flexible' })}>
        <option value="flexible">Any order</option><option value="sequential">In challenge order</option></select></label>
      <label><input type="checkbox" checked={input.allowRetakes} onChange={event => update({ allowRetakes: event.target.checked })} /> Allow retakes</label>
    </div></details>
    <div className="manage-actions">
      <button type="button" onClick={() => setPreview(!preview)}>Preview student view</button>
      <button type="button" onClick={() => save('draft')}>Save draft</button>
      <button type="button" className="manage-primary" disabled={Boolean(review.errors.length)} onClick={() => save('publish')}>Publish assignment</button>
    </div>
    {review.errors.length > 0 && <ul aria-label="Validation issues">{review.errors.map((message, i) => <li key={i}>{message}</li>)}</ul>}
    {notice && <p role="status">{notice}</p>}{error && <p role="alert">{error}</p>}</Panel>
    {preview && <Panel title="Student view preview">
      <p>Explore & Learn · {scopeLessons(input.scope, environment).map(row => row.lesson.title).join(', ')}</p>
      {reviewLessons.map(({ lesson }) => <p key={lesson.id}>
        <a target="_blank" rel="noopener" href={reviewPath(lesson.slug) + '?view=explore'}>Preview {lesson.title.split(' · ')[0]} Explore</a></p>)}
      <ol>{input.challenges.map((row, i) => <li key={row.id}>Challenge {i + 1} · {row.count} activities</li>)}</ol>
    </Panel>}
    <Panel title="Assignment versions">{rows.length ? <ul className="assignment-versions">{rows.map(row => <li key={row.id + row.version}>
      <strong>{row.title} · v{row.version}</strong> <Badge value={row.status} /> <span>{row.classId}</span>
      {row.status !== 'archived' && !rows.some(other => other.id === row.id && other.version > row.version) &&
        <button type="button" onClick={() => { setEdit(row); setInput(row); setNotice(''); }}>Edit version {row.version}</button>}
      {row.status === 'published' && !rows.some(other => other.id === row.id && other.version > row.version && other.status !== 'draft') &&
        <button type="button" onClick={() => { try { updateWorkspace(archiveAssignment(workspace, actor, data, row, Date.now())); }
          catch (error) { setError((error as Error).message); } }}>Archive version {row.version}</button>}
    </li>)}</ul> : <p>No challenge assignments yet.</p>}
    <button type="button" onClick={() => { setEdit(undefined); update({ title: 'Class practice', challenges: [], template: undefined }); }}>New assignment</button>
    <Link to="/teacher/assignment-results">View assignment results</Link></Panel>
  </div>;
}
