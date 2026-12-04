import { useState } from 'react';
import { createRoot } from 'react-dom/client';
import { generateQuestions } from '../../domain/questions/generation';
import { contentKey } from '../../domain/questions/keys';
import { difficulties } from '../../domain/questions/schema';
import type { Question } from '../../domain/questions/schema';
import { selectQuestions } from '../../domain/questions/selection';
import type { HistoryEntry } from '../../domain/questions/selection';
import { curatedBank } from '../../domain/questions/validation';
import { contractScope, curatedFixtures, fixtureContext, lessonFixtures } from './fixtures';
import './styles.css';

const scopes = [...lessonFixtures, { title: 'All 23 exercise contracts', scope: contractScope, inputs: [] }];
const label = (value: string) => value.replaceAll('-', ' ');
const profileId = 'qa-profile';

function exportFixture(questions: readonly Question[]) {
  const file = new Blob([JSON.stringify({ source: 'synthetic-question-lab', questions }, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(file);
  const link = document.createElement('a');
  link.href = url;
  link.download = 'mirona-question-fixture.json';
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function QuestionLab() {
  const [lessonId, setLessonId] = useState(lessonFixtures[0]!.scope.lessonId);
  const [exercise, setExercise] = useState('');
  const [difficulty, setDifficulty] = useState('');
  const [seed, setSeed] = useState('milo-3a');
  const [scenario, setScenario] = useState('');
  const [historyMode, setHistoryMode] = useState('demo');
  const [report, setReport] = useState<ReturnType<typeof curatedBank>>();
  const [selection, setSelection] = useState<ReturnType<typeof selectQuestions>>();
  const [questionId, setQuestionId] = useState('');
  const scope = scopes.find(item => item.scope.lessonId === lessonId) ?? scopes[0]!;
  const question = report?.questions.find(item => item.questionId === questionId) ?? report?.questions[0];

  function clear() {
    setReport(undefined); setSelection(undefined); setQuestionId('');
  }
  function generate() {
    const results = scope.inputs.map(input => generateQuestions(input, fixtureContext, seed));
    const candidates = (scope.scope === contractScope ? curatedFixtures : results.flatMap(item => item.questions))
      .filter(item => (!exercise || item.exerciseType === exercise) && (!difficulty || item.difficulty === difficulty));
    const sample = candidates[0];
    if (sample && scenario === 'duplicate') candidates.push({ ...sample, questionId: sample.questionId + '.duplicate' });
    if (sample && scenario === 'asset') {
      const invalid = { ...sample, questionId: sample.questionId + '.invalid',
        visual: { kind: 'asset' as const, assetId: 'missing-reference', alt: 'Unregistered asset' } };
      candidates.push({ ...invalid, contentKey: contentKey(invalid) });
    }
    const next = curatedBank(candidates, fixtureContext);
    setReport({ ...next, errors: [...next.errors, ...results.flatMap(value => value.errors)],
      warnings: [...next.warnings, ...results.flatMap(value => value.warnings)] });
    setQuestionId(''); setSelection(undefined);
  }
  function select() {
    if (!report) return;
    const history: HistoryEntry[] = historyMode === 'demo' ? report.questions.slice(0, 12).map((item, index) => ({
      profileId, sessionId: 'synthetic-' + Math.floor(index / 3), occurredAt: index + 1,
      firstAttemptCorrect: index % 2 === 0, contentKey: item.contentKey,
    })) : [];
    setSelection(selectQuestions(report.questions, fixtureContext, { mode: { mode: 'quick' },
      seed, profileId, now: 100, history, source: 'lab' }));
  }
  return <main className="question-lab">
    <header className="lab-header">
      <div><p className="lab-brand">Mirona English</p><h1>Question Lab</h1>
        <p>Inspect seeded questions, validation and selection.</p></div>
      <span className="lab-badge">Development only · Synthetic data</span>
    </header>
    <section className="lab-panel" aria-labelledby="inputs">
      <h2 id="inputs">Question pool</h2>
      <form onSubmit={event => { event.preventDefault(); generate(); }}>
        <div className="lab-fields">
          <label>Lesson fixture<select name="lesson" value={lessonId} onChange={event => { setLessonId(event.target.value); setExercise(''); clear(); }}>
            {scopes.map(item => <option key={item.scope.lessonId} value={item.scope.lessonId}>{item.title}</option>)}
          </select></label>
          <label>Exercise type<select name="exercise" value={exercise} onChange={event => { setExercise(event.target.value); clear(); }}>
            <option value="">All exercise types</option>
            {[...new Set(scope.scope.exercises)].map(item => <option key={item} value={item}>{label(item)}</option>)}
          </select></label>
          <label>Difficulty<select value={difficulty} onChange={event => { setDifficulty(event.target.value); clear(); }}>
            <option value="">Mixed</option>{difficulties.map(item => <option key={item}>{item}</option>)}
          </select></label>
          <label>Seed<input value={seed} onChange={event => { setSeed(event.target.value); clear(); }} required maxLength={64} /></label>
          <label>Validation scenario<select name="scenario" value={scenario} onChange={event => { setScenario(event.target.value); clear(); }}>
            <option value="">Standard pool</option><option value="duplicate">Duplicate content</option><option value="asset">Missing asset</option>
          </select></label>
        </div>
        <div className="lab-actions">
          <button className="lab-primary" type="submit">Generate candidates</button>
          <button type="button" disabled={!report?.questions.length || Boolean(report.errors.length)} onClick={() => exportFixture(report?.questions ?? [])}>
            Export validated JSON
          </button>
        </div>
      </form>
    </section>
    {report && <>
      <div className="lab-grid">
        <section className="lab-panel" aria-labelledby="validation">
          <h2 id="validation">Validation</h2>
          <p role="status">{report.questions.length} validated · {report.errors.length} blocking · {report.warnings.length} warnings</p>
          {report.errors.length + report.warnings.length > 0 && <ul className="lab-issues">{[...report.errors, ...report.warnings].map((issue, i) =>
            <li key={i}><strong>{issue.code}</strong><span>{issue.questionId ?? 'Payload'} · {issue.path}</span><p>{issue.message}</p></li>)}</ul>}
          {report.questions.length === 0 && <p>No candidates match these filters.</p>}
        </section>
        <section className="lab-panel" aria-labelledby="adaptive">
          <h2 id="adaptive">Adaptive selector</h2>
          <div className="lab-actions">
            <label>History<select value={historyMode} onChange={event => { setHistoryMode(event.target.value); setSelection(undefined); }}>
              <option value="demo">Synthetic history</option><option value="cold">Cold start</option>
            </select></label>
            <button type="button" onClick={select}>Run Quick 10</button>
          </div>
          {selection && <>
            <p role="status">{selection.entries.length} of {selection.requested} selected · {label(selection.reason)}</p>
            <dl className="lab-buckets">
              {(['unseen', 'weak', 'review'] as const).map(bucket => <div key={bucket}><dt>{bucket}</dt>
                <dd>{selection.selected[bucket]} / {selection.target[bucket]}</dd></div>)}
            </dl>
            <p>{selection.entries.filter(item => item.reason === 'redistributed').length} redistributed · {selection.entries.filter(item => item.recent).length} recent</p>
          </>}
        </section>
      </div>
      {question && <section className="lab-panel" aria-labelledby="inspect">
        <h2 id="inspect">Inspect a candidate</h2>
        <label>Candidate<select value={question.questionId} onChange={event => setQuestionId(event.target.value)}>
          {report.questions.map(item => <option key={item.questionId} value={item.questionId}>{item.variantKey} · {label(item.exerciseType)}</option>)}
        </select></label>
        <dl className="lab-meta">
          <dt>Prompt</dt><dd>{question.prompt.instruction} {question.prompt.text}</dd>
          <dt>Version</dt><dd>{question.lessonVersionId} · question v{question.questionVersion}</dd>
          <dt>Curriculum source</dt><dd>{question.source.documentId} · {question.source.slides.join(', ')}</dd>
          <dt>Semantic key</dt><dd><code>{question.contentKey}</code></dd>
        </dl>
        <details><summary>Question JSON</summary><pre>{JSON.stringify(question, null, 2)}</pre></details>
      </section>}
    </>}
  </main>;
}

const root = document.getElementById('question-lab');
if (root && import.meta.env.DEV) createRoot(root).render(<QuestionLab />);
