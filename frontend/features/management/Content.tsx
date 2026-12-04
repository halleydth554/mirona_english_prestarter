import { useState } from 'react';
import { Link, useParams } from 'react-router';
import { audioManifest } from '../../content/audio';
import { csv } from '../../domain/administration';
import type { LessonRevision } from '../../domain/administration';
import type { ReleaseStatus } from '../../domain/catalog';
import type { ReleaseAction } from '../../services/administration';
import { Badge, CommandForm, Confirm, DataTable, dateLabel, downloadCsv, Empty, Modal, PageHeader, Panel, value } from './components';
import { useManagement } from './state';

const statuses: readonly ReleaseStatus[] = ['draft', 'in-review', 'published', 'archived'];
const actionLabels: Record<ReleaseAction, string> = {
  submit: 'Send to review', return: 'Return to draft', publish: 'Publish in preview',
  archive: 'Archive', revise: 'Create new version',
};
const actionsByStatus: Record<ReleaseStatus, readonly ReleaseAction[]> = {
  draft: ['submit'], 'in-review': ['return', 'publish'], published: ['revise', 'archive'], archived: ['revise'],
};

function ReleaseControls({ status, commit }: { status: ReleaseStatus; commit: (action: ReleaseAction) => Promise<void> }) {
  const [action, setAction] = useState<ReleaseAction>();
  return <div className="manage-actions">{actionsByStatus[status].map(item =>
    <button key={item} className={item === 'publish' ? 'manage-primary' : undefined} onClick={() => setAction(item)}>{actionLabels[item]}</button>)}
    {action && <Confirm title={actionLabels[action]} close={() => setAction(undefined)} commit={() => commit(action)}
      detail={action === 'archive' ? 'This version is retained for historical records.' : 'This change applies only to this synthetic preview.'} />}</div>;
}

export function CurriculumPage() {
  const { data, actor, repository, change } = useManagement();
  const [showCreate, setShowCreate] = useState(false);
  const [selectedUnit, setSelectedUnit] = useState('');
  const [stage, setStage] = useState('');
  const units = data.curriculum.flatMap(curriculum => curriculum.courses.flatMap(course => course.units.map(unit =>
    ({ id: unit.id, label: unit.title, course: course.title, curriculum: curriculum.title, order: unit.order }))));
  const lessonRows = data.lessons.flatMap(track => {
    const latest = data.lessonVersions.filter(row => row.lessonId === track.id).sort((a, b) => b.version - a.version)[0];
    return latest ? [{ track, latest }] : [];
  }).filter(({ track, latest }) => (!selectedUnit || selectedUnit === track.unitId) && (!stage || latest.status === stage))
    .sort((a, b) => a.track.order - b.track.order);
  return <>
    <PageHeader title="Curriculum" detail="Review the course hierarchy and manage lesson versions."
      action={<div className="manage-actions"><Link to="/student-catalog">Student catalog preview</Link>
        <button className="manage-primary" onClick={() => setShowCreate(true)}>New lesson draft</button></div>} />
    <Panel title="Course structure"><div className="structure">
      {data.curriculum.map(curriculum => <div key={curriculum.id}><strong>{curriculum.title}</strong>
        {curriculum.courses.map(course => <div key={course.id}><p>{course.title}</p><div className="manage-actions">
          {course.units.map(unit => <button aria-pressed={selectedUnit === unit.id} onClick={() =>
            setSelectedUnit(selectedUnit === unit.id ? '' : unit.id)} key={unit.id}>{unit.title}</button>)}
        </div></div>)}</div>)}
    </div></Panel>
    <h2>Lesson catalog</h2>
    <DataTable title="Lessons" rows={lessonRows} id={({ track }) => track.id}
      search={({ track, latest }) => latest.content.title + ' ' + track.slug}
      filters={<><label>Unit<select value={selectedUnit} onChange={event => setSelectedUnit(event.target.value)}><option value="">All units</option>
        {units.map(unit => <option value={unit.id} key={unit.id}>{unit.label}</option>)}</select></label>
        <label>Latest status<select value={stage} onChange={event => setStage(event.target.value)}><option value="">All statuses</option>
          {statuses.map(stage => <option key={stage} value={stage}>{stage.replace('-', ' ')}</option>)}</select></label></>}
      columns={[
        { title: 'Lesson', cell: ({ track, latest }) => <Link className="record-link" to={track.id}>{latest.content.title}</Link>, orderBy: ({ latest }) => latest.content.title },
        { title: 'Unit', cell: ({ track }) => units.find(unit => unit.id === track.unitId)?.label },
        { title: 'Order', cell: ({ track }) => track.order, orderBy: ({ track }) => track.order },
        { title: 'Latest version', cell: ({ latest }) => <>v{latest.version} <Badge value={latest.status} /></> },
        { title: 'Live version', cell: ({ track }) => {
          const live = data.lessonVersions.find(row => row.id === track.publishedVersionId);
          return live ? 'v' + live.version : '—';
        } },
      ]} />
    {showCreate && <Modal title="New lesson draft" close={() => setShowCreate(false)}>
      <CommandForm label="Create draft" done={() => setShowCreate(false)} cancel={() => setShowCreate(false)} commit={form => change(repository.createLesson(actor, {
        title: value(form, 'title'), summary: value(form, 'summary'), slug: value(form, 'slug'), unitId: value(form, 'unit'), order: Number(value(form, 'order')),
      }))}>
        <label>Lesson title<input name="title" required maxLength={80} /></label>
        <label>Slug<input name="slug" required maxLength={64} placeholder="lesson-name" /></label>
        <label>Unit<select name="unit" defaultValue={selectedUnit} required><option value="">Choose a unit</option>
          {units.map(unit => <option key={unit.id} value={unit.id}>{unit.course} / {unit.label}</option>)}</select></label>
        <label>Display order<input name="order" type="number" required min="1" step="1" /></label>
        <label>Lesson summary<textarea name="summary" required maxLength={400} /></label>
      </CommandForm>
    </Modal>}
  </>;
}

export function LessonDetails() {
  const { lessonId } = useParams();
  const { data, actor, repository, change } = useManagement();
  const [selected, setSelected] = useState('');
  const [dialog, setDialog] = useState<'preview' | 'edit'>();
  const track = data.lessons.find(row => row.id === lessonId);
  const history = data.lessonVersions.filter(row => row.lessonId === lessonId).sort((a, b) => b.version - a.version);
  const revision = history.find(row => row.id === selected) ?? history[0];
  if (!revision || !track) return <><PageHeader title="Lesson unavailable" /><Empty title="This lesson could not be found." /></>;
  const publications = data.audit.filter(event => ['Lesson · publish', 'Lesson · archive'].includes(event.action) &&
    history.some(row => row.id === event.resourceId));
  const close = () => setDialog(undefined);
  return <>
    <PageHeader title={revision.content.title} detail={'/' + track.slug} parent={{ to: '../curriculum', label: 'Curriculum' }}
      action={<button onClick={() => setDialog('preview')}>Preview version</button>} />
    <Panel title="Version workspace"><div className="manage-split">
      <label>Lesson version<select value={revision.id} onChange={event => setSelected(event.target.value)}>
        {history.map(row => <option key={row.id} value={row.id}>Version {row.version} · {row.status}</option>)}</select></label>
      <div><Badge value={revision.status} /> <span className="manage-muted">Updated {dateLabel(revision.updatedAt)}</span></div>
    </div>
      <p>{revision.content.summary}</p>
      <div className="manage-actions">{revision.status === 'draft' && <button onClick={() => setDialog('edit')}>Edit draft</button>}
        <ReleaseControls key={revision.id} status={revision.status} commit={action =>
          change(repository.releaseLesson(actor, revision.id, action)).then(() => { if (action === 'revise') setSelected(''); })} /></div>
    </Panel>
    <Panel title="Learning content">
      <dl className="manage-details">
        <dt>Objectives</dt><dd>{revision.content.objectives.join(', ') || 'None yet'}</dd>
        <dt>Vocabulary</dt><dd>{revision.content.vocabulary.join(', ') || 'None yet'}</dd>
        <dt>Grammar</dt><dd>{revision.content.grammar.join(', ') || 'None yet'}</dd>
        <dt>Exercises</dt><dd>{revision.content.exercise.kinds.join(', ') || 'None yet'}</dd>
        <dt>Question versions</dt><dd>{revision.questionVersionIds.length}</dd>
        <dt>Asset references</dt><dd>{revision.content.assets.length}</dd>
      </dl>
    </Panel>
    <Panel title="Publication history">
      {publications.length ? <ul className="manage-list">{publications.map(event =>
        <li key={event.id}><span>v{history.find(row => row.id === event.resourceId)?.version} · {event.action.split(' · ')[1]}</span>
          <span>{dateLabel(event.happenedAt)}</span></li>)}</ul> : <Empty title="No publication events recorded." />}
    </Panel>
    {dialog === 'preview' && <Modal title={'Preview · v' + revision.version} close={close}>
      <p>{revision.content.title}</p><p>{revision.content.summary}</p>
      {revision.content.activities.length ? <ul>{revision.content.activities.map(row =>
        <li key={row.id}>{row.title} · {row.kind === 'explore' ? row.letters.map(letter => letter.glyph + ' — ' + letter.word).join(', ') :
          row.questions.map(question => question.prompt).join(' / ')}</li>)}</ul> : <Empty title="There are no activities to preview yet." />}
      <div className="manage-actions"><button onClick={close}>Close preview</button></div>
    </Modal>}
    {dialog === 'edit' && <DraftEdit revision={revision} close={close} />}
  </>;
}

function DraftEdit({ revision, close }: { revision: LessonRevision; close: () => void }) {
  const { repository, change, actor } = useManagement();
  const starter = !revision.content.activities.length;
  return <Modal title="Edit draft" close={close}>
    <CommandForm label="Save draft" done={close} cancel={close} commit={form => {
      const objective = value(form, 'objective'), glyph = value(form, 'glyph'), word = value(form, 'word');
      return change(repository.editLesson(actor, revision.id, {
        title: value(form, 'title'), summary: value(form, 'summary'),
        starter: starter && (objective || glyph || word) ? { objective, glyph, word } : undefined,
      }));
    }}>
      <label>Lesson title<input name="title" required maxLength={80} defaultValue={revision.content.title} /></label>
      <label>Lesson summary<textarea name="summary" required maxLength={400} defaultValue={revision.content.summary} /></label>
      {starter && <>
        <p>Add a starter letter activity to make this draft ready for review.</p>
        <label>Learning objective<input name="objective" maxLength={160} /></label>
        <label>Letter<input name="glyph" maxLength={1} /></label>
        <label>Vocabulary word<input name="word" maxLength={32} /></label>
      </>}
    </CommandForm>
  </Modal>;
}

export function Questions() {
  const { data, repository, change, actor } = useManagement();
  const [lesson, setLesson] = useState('');
  const [exercise, setExercise] = useState('');
  const [skill, setSkill] = useState('');
  const [difficulty, setDifficulty] = useState('');
  const [selected, setSelected] = useState('');
  const row = data.questions.find(item => item.id === selected);
  const lessonName = (id: string) => data.lessonVersions.find(row => row.lessonId === id)?.content.title ?? 'Unavailable';
  const rows = data.questions.filter(row => (!lesson || row.lessonId === lesson) && (!exercise || row.exercise === exercise) &&
    (!skill || row.skill === skill) && (!difficulty || row.difficulty === difficulty));
  return <>
    <PageHeader title="Question bank" detail="Filter questions and review individual versions before publication." />
    <DataTable title="Questions" id={row => row.id} rows={rows} search={row => row.prompt + ' ' + lessonName(row.lessonId)}
      exportRows={matches => downloadCsv('mirona-preview-questions.csv', csv([
        ['Preview', 'Lesson', 'Question ID', 'Version', 'Exercise', 'Skill', 'Difficulty', 'Status', 'Prompt'],
        ...matches.map(row => ['Synthetic data', lessonName(row.lessonId), row.questionId, row.version, row.exercise, row.skill,
          row.difficulty, row.status, row.prompt]),
      ]))} filters={<>
      <label>Lesson<select value={lesson} onChange={event => setLesson(event.target.value)}><option value="">All lessons</option>
        {data.lessons.map(track => <option key={track.id} value={track.id}>{lessonName(track.id)}</option>)}</select></label>
      <label>Exercise<select value={exercise} onChange={event => setExercise(event.target.value)}><option value="">All types</option>
        {['choice', 'match', 'listen'].map(type => <option key={type}>{type}</option>)}</select></label>
      <label>Skill<select value={skill} onChange={event => setSkill(event.target.value)}><option value="">All skills</option>
        {[...new Set(data.questions.map(row => row.skill))].sort().map(skill => <option key={skill}>{skill}</option>)}</select></label>
      <label>Difficulty<select value={difficulty} onChange={event => setDifficulty(event.target.value)}><option value="">All levels</option>
        {['starter', 'practice', 'challenge'].map(level => <option key={level}>{level}</option>)}</select></label>
    </>} columns={[
      { title: 'Prompt', cell: row => <button className="text-button" onClick={() => setSelected(row.id)}>{row.prompt}</button>, orderBy: row => row.prompt },
      { title: 'Lesson', cell: row => lessonName(row.lessonId), orderBy: row => lessonName(row.lessonId) },
      { title: 'Exercise', cell: row => row.exercise },
      { title: 'Skill / difficulty', cell: row => row.skill + ' / ' + row.difficulty },
      { title: 'Version', cell: row => <>v{row.version} <Badge value={row.status} /></> },
    ]} />
    {row && <Panel title={'Question preview · v' + row.version}>
      <p>{row.prompt}</p><ul>{row.options.map(option => <li key={option}>{option}{option === row.answer ? ' (expected)' : ''}</li>)}</ul>
      <div className="manage-actions"><ReleaseControls status={row.status} commit={action => change(repository.releaseQuestion(actor, row.id, action))} />
        <button onClick={() => setSelected('')}>Close preview</button></div>
    </Panel>}
  </>;
}

export function Media() {
  const { assetId } = useParams();
  const { data } = useManagement();
  const [kind, setKind] = useState('');
  const asset = data.assets.find(row => row.id === assetId);
  if (assetId && !asset) return <><PageHeader title="Asset unavailable" /><Empty title="This asset could not be found." /></>;
  if (asset) {
    const usage = data.lessonVersions.filter(row => [row.content.theme.world, row.content.theme.scene, row.content.theme.reward,
      ...Object.values(row.content.theme.mascot ?? {}), ...row.content.assets].some(ref => ref?.id === asset.id));
    const audioRows = audioManifest.filter(row => row.id === asset.audioId);
    return <><PageHeader title={asset.title} parent={{ to: '../media', label: 'Media library' }} />
      <Panel title="Asset metadata"><dl className="manage-details">
        <dt>Type</dt><dd>{asset.kind}</dd><dt>Source</dt><dd>{asset.source}</dd><dt>License</dt><dd>{asset.license}</dd>
        <dt>Review</dt><dd><Badge value={asset.status} /></dd>
        {asset.audioId && <><dt>Audio manifest</dt><dd>{audioRows.length ? audioRows.map(row => row.id + ' v' + row.contentVersion).join(', ') :
          'No published audio entry for ' + asset.audioId}</dd></>}
      </dl></Panel>
      <Panel title="Lesson version usage">{usage.length ? <ul>{usage.map(row =>
        <li key={row.id}>{row.content.title} · v{row.version}</li>)}</ul> : <Empty title="No lesson version references this asset." />}</Panel>
    </>;
  }
  return <>
    <PageHeader title="Media library" detail="Review image and audio metadata, licensing and lesson usage." />
    <DataTable title="Assets" id={row => row.id} rows={data.assets.filter(row => !kind || row.kind === kind)} search={row => row.title} filters={
      <label>Type<select value={kind} onChange={event => setKind(event.target.value)}>
        <option value="">All formats</option><option value="image">Image</option><option value="audio">Audio</option>
      </select></label>
    } columns={[
      { title: 'Asset', cell: row => <Link className="record-link" to={row.id}>{row.title}</Link>, orderBy: row => row.title },
      { title: 'Type', cell: row => row.kind, orderBy: row => row.kind },
      { title: 'License', cell: row => row.license },
      { title: 'Review', cell: row => <Badge value={row.status} />, orderBy: row => row.status },
    ]} />
  </>;
}
