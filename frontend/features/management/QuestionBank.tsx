import { lazy, Suspense, useState } from 'react';
import { csv } from '../../domain/administration';
import { eligible, scopes } from '../../domain/assignments';
import type { AssignmentScope, Challenge, Template } from '../../domain/assignments';
import { contentKey } from '../../domain/questions/keys';
import type { Question } from '../../domain/questions/schema';
import { exerciseTypes } from '../../domain/questions/schema';
import { commitImport, inspectImport, releaseQuestion, saveTemplate } from '../../services/assignment-workspace';
import { browserAudio } from '../../services/audio';
import { fixtureAsset } from '../exercise-playground/preview-media';
import { formatLabel } from '../practice/PracticeSetup';
import { assignmentEnvironment, originalAssignmentBank, updateWorkspace, useWorkspace } from './assignment-data';
import { Badge, DataTable, downloadCsv, PageHeader, Panel } from './components';
import { useManagement } from './state';

const ExerciseGame = lazy(() => import('../exercises/ExerciseGame').then(module => ({ default: module.ExerciseGame })));
const encode = (questions: readonly Question[]) => JSON.stringify({ schemaVersion: 1, questions }, null, 2);
function downloadJson(questions: readonly Question[]) {
  const url = URL.createObjectURL(new Blob([encode(questions)], { type: 'application/json' }));
  const link = document.createElement('a');
  link.href = url; link.download = 'mirona-question-bank.json'; link.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 500);
}

export function QuestionBank() {
  const { actor, data } = useManagement();
  const workspace = useWorkspace();
  const base = originalAssignmentBank();
  const [filters, setFilters] = useState({ scope: '', type: '', skill: '', difficulty: '', tag: '' });
  const [editor, setEditor] = useState('');
  const [preview, setPreview] = useState<Question>();
  const [checked, setChecked] = useState(false);
  const [message, setMessage] = useState('');
  const [audio] = useState(browserAudio);
  const available = [...base.bank, ...workspace.questions];
  const locations = scopes(base.catalog);
  const matched = locations.find(row => row.value.kind + ':' + row.value.id === filters.scope)?.value;
  const content = matched?.kind === 'lesson' ? [matched.id] : matched ? base.catalog.flatMap(program => program.courses.flatMap(course =>
    course.units.filter(unit => matched.kind === 'course' ? course.id === matched.id : unit.id === matched.id).flatMap(unit => unit.lessons.map(lesson => lesson.id)))) :
    undefined;
  const rows = available.filter(row => (!content || content.includes(row.lessonId)) &&
    (!filters.type || row.exerciseType === filters.type) && (!filters.skill || [row.primarySkill, ...row.skillTags].includes(filters.skill)) &&
    (!filters.difficulty || row.difficulty === filters.difficulty) && (!filters.tag ||
      [...row.vocabularyTags, ...row.grammarTags].some(tag => tag.toLowerCase().includes(filters.tag.toLowerCase()))));
  const check = checked ? inspectImport(editor, base, workspace) : undefined;
  function run(work: () => void) {
    try { work(); setMessage('Saved in the development workspace.'); }
    catch (error) { setMessage(error instanceof Error ? error.message : 'Could not save.'); }
  }
  function revise(row: Question, copy: boolean) {
    const questionId = copy ? 'bank.' + crypto.randomUUID() : row.questionId;
    const questionVersion = copy ? 1 : Math.max(...available.filter(item => item.questionId === row.questionId).map(item => item.questionVersion)) + 1;
    const draft: Question = { ...row, questionId, questionVersion, status: 'draft', origin: 'curated',
      variantKey: questionId + '.v' + questionVersion };
    setEditor(encode([{ ...draft, contentKey: contentKey(draft) }]));
    setChecked(false);
  }
  return <div className="assignment-workspace">
    <PageHeader title="Question Bank Editor" detail="Preview, validate and review versioned question payloads. Synthetic data." />
    <DataTable title="Question bank" rows={rows} id={row => row.questionId + ':' + row.questionVersion}
      search={row => row.prompt.instruction + ' ' + row.questionId + ' ' + row.vocabularyTags.join(' ') + ' ' + row.grammarTags.join(' ')}
      filters={<div className="assignment-fields">
        <label>Curriculum scope<select name="bank-scope" value={filters.scope} onChange={event => setFilters({ ...filters, scope: event.target.value })}>
          <option value="">All scopes</option>{locations.map(row => <option key={row.value.kind + row.value.id}
            value={row.value.kind + ':' + row.value.id}>{row.title}</option>)}</select></label>
        <label>Exercise<select name="bank-exercise" value={filters.type} onChange={event => setFilters({ ...filters, type: event.target.value })}>
          <option value="">All</option>{exerciseTypes.map(type => <option key={type}>{type}</option>)}</select></label>
        <label>Skill<select value={filters.skill} onChange={event => setFilters({ ...filters, skill: event.target.value })}>
          <option value="">All</option>{[...new Set(available.map(row => row.primarySkill))].map(skill => <option key={skill}>{skill}</option>)}</select></label>
        <label>Difficulty<select value={filters.difficulty} onChange={event => setFilters({ ...filters, difficulty: event.target.value })}>
          <option value="">All</option>{['easy', 'medium', 'hard'].map(item => <option key={item}>{item}</option>)}</select></label>
        <label>Vocabulary or grammar tag<input value={filters.tag} onChange={event => setFilters({ ...filters, tag: event.target.value })} /></label>
      </div>}
      exportRows={downloadJson} columns={[
        { title: 'Question', cell: row => <button type="button" onClick={() => setPreview(row)}>{row.prompt.instruction}</button> },
        { title: 'Exercise', cell: row => formatLabel(row.exerciseType) },
        { title: 'Version', cell: row => row.questionVersion },
        { title: 'Status', cell: row => <Badge value={row.status} /> },
      ]} />
    <Panel title="JSON import and question editor">
      <p>Paste a versioned JSON document. Preview validates the scope, media, schema and duplicate keys.</p>
      <div className="manage-actions">
        <button type="button" onClick={() => { if (rows[0]) revise(rows[0], true); }}>New from example</button>
        <button type="button" onClick={() => downloadCsv('choice-question-template.csv', csv([
          ['lesson_version_id', 'exercise_type', 'prompt', 'option_a', 'option_b', 'option_c', 'correct_option'],
        ]))}>Download CSV template</button>
      </div>
      <label>Question JSON<textarea name="bank-json" rows={11} value={editor} onChange={event => {
        setEditor(event.target.value); setChecked(false);
      }} /></label>
      <div className="manage-actions"><button type="button" onClick={() => { setChecked(true); setMessage(''); }}>Validate JSON</button>
        <button type="button" disabled={!check?.questions.length || Boolean(check.errors.length)} onClick={() => run(() => {
          updateWorkspace(commitImport(workspace, actor, data, base, editor, Date.now())); setChecked(false);
        })}>Save draft questions</button></div>
      {check && <ul aria-label="Question validation">{check.errors.length ? check.errors.map((error, index) => <li key={index}>{error}</li>) :
        <li>{check.questions.length} valid draft questions</li>}</ul>}
    </Panel>
    {preview && <Panel title="Question preview">
      <p>{preview.lessonVersionId} · {preview.primarySkill} · {preview.difficulty}</p>
      <div className="manage-actions"><button type="button" onClick={() => revise(preview, false)}>Edit as next version</button>
        <button type="button" onClick={() => revise(preview, true)}>Duplicate as draft</button>
        {(preview.status === 'published' || workspace.questions.some(row => row.questionId === preview.questionId && row.questionVersion === preview.questionVersion)) &&
          (preview.status === 'draft' ? ['in-review'] as const : preview.status === 'in-review' ? ['published', 'draft'] as const :
            preview.status === 'published' ? ['archived'] as const : []).map(status => <button type="button" key={status} onClick={() => run(() => {
            updateWorkspace(releaseQuestion(workspace, actor, data, base, preview, status, Date.now())); setPreview({ ...preview, status });
          })}>{status === 'in-review' ? 'Send to review' : status === 'draft' ? 'Return to draft' : status === 'published' ? 'Publish question' : 'Archive question'}</button>)}
      </div>
      <Suspense fallback={<p>Opening question preview…</p>}><ExerciseGame question={preview} profileKey="question-author-preview"
        runId={preview.questionId + ':' + preview.questionVersion} seed="author-preview" theme={{ layout: 'trail', skin: 'forest', motion: 'gentle' }}
        resolveAsset={fixtureAsset} resolveCue={() => undefined} audioPlayer={audio} /></Suspense>
    </Panel>}
    {message && <p role="status">{message}</p>}
  </div>;
}

export function PracticeTemplates() {
  const { actor, data } = useManagement();
  const workspace = useWorkspace();
  const environment = assignmentEnvironment(workspace);
  const locations = scopes(environment.catalog);
  const [scope, setScope] = useState<AssignmentScope>(locations[0]!.value);
  const [title, setTitle] = useState('Practice starter');
  const [message, setMessage] = useState('');
  const [template, setTemplate] = useState<Template>();
  const options = [...new Set(eligible(scope, environment).map(q => q.exerciseType))];
  const [challenges, setChallenges] = useState<readonly Challenge[]>([]);
  const scopeKey = (scope: AssignmentScope) => scope.kind + ':' + scope.id;
  return <><PageHeader title="Practice Templates" detail="Create a reusable challenge template with explicit versions." />
    <Panel title="Template settings"><div className="assignment-fields">
      <label>Scope<select value={scopeKey(scope)} onChange={event => {
        setScope(locations.find(row => scopeKey(row.value) === event.target.value)!.value); setTemplate(undefined); setChallenges([]);
      }}>{locations.map(row => <option value={scopeKey(row.value)} key={scopeKey(row.value)}>{row.title}</option>)}</select></label>
      <label>Title<input value={title} onChange={event => setTitle(event.target.value)} /></label>
    </div>
    {challenges.map((row, index) => <fieldset className="assignment-challenge" key={row.id}><legend>Challenge {index + 1}</legend>
      <div className="assignment-fields"><label>Exercise<select value={row.exercise} onChange={event =>
        setChallenges(challenges.map(item => item.id === row.id ? { ...item, exercise: event.target.value as Challenge['exercise'] } : item))}>
        {options.map(type => <option key={type}>{type}</option>)}</select></label>
      <label>Count<input type="number" min={1} max={100} value={row.count || ''} onChange={event =>
        setChallenges(challenges.map(item => item.id === row.id ? { ...item, count: event.target.valueAsNumber } : item))} /></label></div>
      <button type="button" onClick={() => setChallenges(challenges.filter(item => item.id !== row.id))}>Remove challenge</button>
    </fieldset>)}
    <div className="manage-actions"><button type="button" disabled={!options.length || challenges.length >= 32} onClick={() => {
      if (options[0]) setChallenges([...challenges, { id: crypto.randomUUID(), exercise: options[0], count: 1 }]);
    }}>Add template challenge</button>
    {(['draft', 'in-review', 'published'] as const).map(status => <button type="button" key={status} disabled={!challenges.length} onClick={() => {
      try {
        const candidate: Template = { id: template?.id ?? crypto.randomUUID(), version: (template?.version ?? 0) + 1, scope, title,
          status, completion: template?.completion ?? 'flexible', allowRetakes: template?.allowRetakes ?? true, challenges };
        updateWorkspace(saveTemplate(workspace, actor, data, candidate, environment, Date.now())); setTemplate(candidate);
        setMessage('Saved version ' + candidate.version + '.');
      } catch (error) { setMessage((error as Error).message); }
    }}>{status === 'draft' ? 'Save template draft' : status === 'in-review' ? 'Send template to review' : 'Publish template'}</button>)}</div>
      {message && <p role="status">{message}</p>}</Panel>
    <Panel title="Template versions"><ul>{workspace.templates.map(row => <li key={row.id + ':' + row.version}>
      <button type="button" onClick={() => { setTemplate(row); setTitle(row.title); setScope(row.scope);
        setChallenges(row.challenges); }}>{row.title} · v{row.version}</button> <Badge value={row.status} />
    </li>)}</ul></Panel>
  </>;
}
