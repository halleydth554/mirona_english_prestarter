import { useEffect, useRef, useState } from 'react';
import type { FormEvent } from 'react';
import { rpc } from '../auth/client';
import type { Connection } from '../auth/client';
import { useSchoolData } from '../beta/workspace-data';
import { videoRequest, videoStatus } from './client';
import type { Submission, VideoAssignment } from './client';
import './video.css';

type Scope = { connection: Connection; org: string };
type VideoReadiness = 'policy_required' | 'drive_required' | 'ready';
const readinessMessage = {
  policy_required: 'Ask an administrator to save the guardian consent policy in Settings → Video homework setup.',
  drive_required: 'Ask an administrator to verify the private Google Drive in Settings → Video homework setup.',
  ready: 'Video homework is ready to publish for this class.',
};
function value(form: FormData, name: string) { return String(form.get(name) ?? '').trim(); }
function optionalNumber(form: FormData, name: string) {
  const input = value(form,name);
  return input ? Number(input) : null;
}
const noticeTemplate = 'A parent or guardian must give permission before a video is recorded or uploaded. Video and voice are stored in the school owner’s private Google Drive. Staff assigned to the class and authorized administrators can access submissions. Videos are kept until authorized staff move them to Trash. Contact the school for deletion or to withdraw permission.';

type VideoSetup = { can_manage: false } | { can_manage: true; version: string | null; notice: string | null;
  drive_ready: boolean; current_permission: boolean; can_withdraw: boolean };

function useVideoSetup({ connection, org }: Scope, open: boolean, student?: string) {
  return useSchoolData<VideoSetup>(open ? org + ':' + (student ?? '') : '', async signal =>
    rpc(connection).rpc('video_admin_setup_status', { p_org:org, ...(student && { p_student:student }) }).abortSignal(signal));
}

export function VideoAssignmentEditor({ connection, org, group, version }: Scope & { group: string; version: string }) {
  const [open, setOpen] = useState(false);
  const result = useSchoolData<VideoAssignment | null>(group+version, async signal => rpc(connection).rpc('video_assignment_editor',
    { p_org:org,p_class:group,p_version:version }).abortSignal(signal));
  const readiness = useSchoolData<VideoReadiness>(open ? group : '', async signal => rpc(connection).rpc('video_assignment_readiness',
    { p_org:org,p_class:group }).abortSignal(signal));
  const latest = result.data;
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const publish = (event.nativeEvent as SubmitEvent).submitter?.getAttribute('value') === 'publish';
    const due = value(form,'due');
    if (!form.has('camera') && !form.has('upload')) {
      setMessage('Choose at least one way for learners to submit a video.');
      return;
    }
    if (publish && due && new Date(due).getTime() <= Date.now()) {
      setMessage('Choose a future due date or leave it blank.');
      return;
    }
    setBusy(true); setMessage('');
    try {
      const reply = await rpc(connection).rpc('video_save_assignment', {
        p_org:org,p_class:group,p_version:version,p_expected:latest?.revision ?? 0,p_publish:publish,
        p_title:value(form,'title'),p_instructions:value(form,'instructions'),p_reference:value(form,'reference') || null,
        p_camera:form.has('camera'),p_upload:form.has('upload'),p_retakes:form.has('retakes'),
        p_max_seconds:optionalNumber(form,'duration'),p_max_bytes:optionalNumber(form,'bytes'),p_due:due ? new Date(due).toISOString() : null,
      });
      if (reply.error?.code === '42501' && publish) {
        readiness.reload();
        setMessage('Publishing was blocked. Check the updated setup status and your access to this class.');
        return;
      }
      if (reply.error?.code === '40001') {
        setMessage('This assignment changed in another tab. Copy your edits, then reopen the assignment before saving.');
        return;
      }
      if (reply.error) throw reply.error;
      setMessage(publish ? 'Video assignment published.' : 'Video draft saved.');
      result.reload();
    } catch { setMessage(publish ? 'Could not publish. Check Drive setup, consent policy, and assignment settings.' :
      'Could not save this video draft. Check the assignment settings.'); } finally { setBusy(false); }
  }
  return <details className="video-panel" onToggle={event => setOpen(event.currentTarget.open)}><summary>Video Submission activity</summary>
    {open && <div className="video-readiness">
      <p role="status">{readiness.error ? 'Could not check whether the class can publish video homework.' :
        readiness.data ? readinessMessage[readiness.data] : 'Checking video homework setup…'}</p>
      {(readiness.error || readiness.data && readiness.data !== 'ready') &&
        <button type="button" onClick={readiness.reload}>Check setup again</button>}
    </div>}
    {result.error ? <p role="alert">Video assignment settings are unavailable.</p> :
      result.data === undefined ? <p>Loading video settings…</p> :
      <form key={latest?.revision ?? 0} onSubmit={event => void submit(event)}>
        <fieldset disabled={busy}>
          <label>Activity title<input name="title" required maxLength={120} defaultValue={latest?.title} /></label>
          <label>Instructions<textarea name="instructions" required maxLength={4000} defaultValue={latest?.instructions} /></label>
          <label>Reference video or sample audio URL<input name="reference" type="url" pattern="https://.+" maxLength={1000} defaultValue={latest?.reference_url ?? ''} /></label>
          <label className="video-check"><input name="camera" type="checkbox" defaultChecked={latest?.camera ?? false} />Allow camera recording</label>
          <label className="video-check"><input name="upload" type="checkbox" defaultChecked={latest?.upload ?? true} />Allow existing videos</label>
          <label className="video-check"><input name="retakes" type="checkbox" defaultChecked={latest?.retakes ?? true} />Allow retakes before submitting</label>
          <label>Maximum duration in seconds (optional)<input name="duration" type="number" min={1} step={1} defaultValue={latest?.max_seconds ?? ''} /></label>
          <label>Maximum size in bytes (optional)<input name="bytes" type="number" min={1} step={1} defaultValue={latest?.max_bytes ?? ''} /></label>
          <label>Due date (optional)<input name="due" type="datetime-local" defaultValue={latest?.due_at ? localDate(latest.due_at) : ''} /></label>
          <div className="beta-tools"><button value="draft">Save video draft</button>
            <button value="publish" disabled={readiness.data !== 'ready'}>Publish video assignment</button></div>
        </fieldset>
        {latest?.published && <p>Learners open the lesson on an activated device and look for Video homework.</p>}
        {latest && <p>Version {latest.revision} · {latest.published ? 'Published' : 'Draft'}</p>}
      </form>}
    {message && <p role="status">{message}</p>}
  </details>;
}

function localDate(value: string) {
  const local = new Date(value);
  return new Date(local.getTime() - local.getTimezoneOffset()*60_000).toISOString().slice(0,16);
}

export function VideoAdmin({ connection, org }: Scope) {
  const [open, setOpen] = useState(false);
  const setup = useVideoSetup({ connection, org }, open);
  const policy = setup.data?.can_manage ? setup.data : undefined;
  const [notice, setNotice] = useState('');
  const [pending, setPending] = useState(false);
  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    setPending(true); setNotice('');
    try {
      const result = await rpc(connection).rpc('video_set_policy', { p_org:org,p_version:value(form,'version'),p_notice:value(form,'notice') });
      if (result.error) throw result.error;
      setNotice('Video consent policy saved.');
      setup.reload();
    } catch { setNotice('Could not save the policy. Use a new version when the notice changes.'); }
    finally { setPending(false); }
  }
  return <details className="video-panel" onToggle={event => setOpen(event.currentTarget.open)}><summary>Video homework setup</summary>
    {open && (setup.error ? <p role="alert">Could not load video settings. <button onClick={setup.reload}>Try again</button></p> :
      !setup.data ? <p role="status">Loading video settings…</p> :
      !policy ? <p>Video setup requires an administrator with account management access and MFA.</p> : <>
    <p>{policy.version ? 'Current consent policy: ' + policy.version : 'Save the guardian consent policy before recording permission or verifying Drive.'}</p>
    <form key={policy.version ?? ''} onSubmit={event => void save(event)}><fieldset disabled={pending}>
      <label>Consent version<input name="version" required maxLength={60} defaultValue={policy.version ?? ''} placeholder="For example: v1" /></label>
      <label>Guardian notice<textarea name="notice" required maxLength={4000} defaultValue={policy.notice ?? noticeTemplate} /></label>
      <button>Save video consent policy</button>
    </fieldset></form>
    <p>{policy.drive_ready ? 'Private Google Drive has been verified.' :
      'Configure the school owner’s Google OAuth credentials in Supabase Edge Function Secrets, then verify the private folder.'}</p>
    <button type="button" disabled={pending || !policy.version} onClick={() => {
      setPending(true); setNotice('');
      void videoRequest(connection,org,'setup').then(() => {
        setNotice('Private Drive folder verified.');
        setup.reload();
      }, (error: unknown) => setNotice(error instanceof Error ? error.message : 'Could not verify Drive.'))
        .finally(() => setPending(false));
    }}>Verify private Google Drive</button>
    </>)}
    {notice && <p role="status">{notice}</p>}
  </details>;
}

export function GuardianConsent({ connection, org, student }: Scope & { student: string }) {
  const [open, setOpen] = useState(false);
  const setup = useVideoSetup({ connection, org }, open, student);
  const policy = setup.data?.can_manage ? setup.data : undefined;
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  async function record(granted: boolean) {
    if (!policy?.version) return;
    if (!window.confirm(granted ? 'Have you verified permission from this learner’s parent or legal guardian for video policy ' + policy.version + '?' :
      'Withdraw guardian permission for video homework?')) return;
    setBusy(true); setMessage('');
    try {
      const api = rpc(connection);
      const result = granted ? await api.rpc('video_record_verified_consent', { p_org:org,p_student:student,p_version:policy.version }) :
        await api.rpc('video_consent', { p_org:org,p_student:student,p_granted:false });
      if (result.error?.code === '22023' && granted) {
        setMessage('The consent policy changed. Review the current policy and verify permission again.');
        return;
      }
      if (result.error) throw result.error;
      setMessage(granted ? 'Guardian permission recorded.' : 'Guardian permission withdrawn.');
    } catch { setMessage('Could not update permission. Check the current video policy and administrator access.'); }
    finally { setup.reload(); setBusy(false); }
  }
  return <details onToggle={event => setOpen(event.currentTarget.open)}><summary>Guardian video permission</summary>
    {open && (setup.error ? <p role="alert">Could not load permission status. <button onClick={setup.reload}>Try again</button></p> :
      !setup.data ? <p role="status">Loading permission status…</p> :
      !policy ? <p>Recording permission requires an administrator with account management access and MFA.</p> :
      !policy.version ? <p><a href="#admin/settings">Save the guardian consent policy in Settings</a> to record permission.</p> : <>
        <p>{policy.current_permission ? 'Permission recorded for ' : 'Permission has yet to be recorded for '}{policy.version}.</p>
        <div className="beta-tools">
          <button type="button" disabled={busy || policy.current_permission} onClick={() => void record(true)}>Record verified permission</button>
          <button type="button" disabled={busy || !policy.can_withdraw} onClick={() => void record(false)}>Withdraw permission</button>
        </div>
      </>)}
    {message && <p role="status">{message}</p>}
  </details>;
}

type StaffSubmission = Submission & { student: string; lesson: string; assignment: string; revision: number; created_at: string; can_manage: boolean };
const optionsFor = (items: StaffSubmission[], key: 'student_id'|'lesson_id'|'assignment_id', label: (row: StaffSubmission) => string) =>
  [...new Map(items.map(row => [row[key],label(row)]))];

export function VideoResults({ connection, org, group }: Scope & { group: string }) {
  const [open, setOpen] = useState(false);
  const [filter, setFilter] = useState({ student_id:'',lesson_id:'',assignment_id:'' });
  const [older, setOlder] = useState<string>();
  const result = useSchoolData<StaffSubmission[]>(open ? group + (older ?? '') : '',async signal =>
    rpc(connection).rpc('video_staff_list', { p_org:org,p_class:group,...(older && {p_after:older}) }).abortSignal(signal));
  const rows = result.data ?? [];
  return <details className="video-panel" onToggle={event => setOpen(event.currentTarget.open)}>
    <summary>Video submissions</summary>
    {result.error ? <p role="alert">Could not open class video submissions.</p> : <>
      <div className="beta-tools">
        {(['student_id','lesson_id','assignment_id'] as const).map((field,index) =>
          <label key={field}>{['Student','Lesson','Assignment'][index]}
            <select value={filter[field]} onChange={event => setFilter({...filter,[field]:event.target.value})}>
              <option value="">All</option>
              {optionsFor(rows,field,row => field==='student_id' ? row.student : field==='lesson_id' ? row.lesson :
                row.assignment+' · v'+row.revision).map(([id,label]) => <option value={id} key={id}>{label}</option>)}
            </select></label>)}
      </div>
      <ul className="beta-reading">{rows.filter(row => Object.entries(filter).every(([field,id]) => !id || row[field as keyof typeof filter]===id))
        .map(row => <VideoResult key={row.id} row={row} connection={connection} org={org} refresh={result.reload} />)}</ul>
      {result.data && !rows.length && <p>No video submissions on this page.</p>}
      {rows.length===100 && <button type="button" onClick={() => {
        setFilter({student_id:'',lesson_id:'',assignment_id:''}); setOlder(rows[99]?.created_at);
      }}>Show older submissions</button>}
      {older && <button type="button" onClick={() => { setFilter({student_id:'',lesson_id:'',assignment_id:''}); setOlder(undefined); }}>Show newest submissions</button>}
    </>}
  </details>;
}

function VideoResult({ row, connection, org, refresh }: Scope & { row: StaffSubmission; refresh: () => void }) {
  const [preview,setPreview]=useState('');
  const [message,setMessage]=useState('');
  const [busy,setBusy]=useState(false);
  const active=useRef<AbortController|undefined>(undefined);
  useEffect(() => () => { active.current?.abort(); },[]);
  useEffect(() => () => { if (preview) URL.revokeObjectURL(preview); },[preview]);
  const viewable=['submitted','reviewed'].includes(row.status);
  async function openVideo(download: boolean) {
    setBusy(true); setMessage('');
    const controller = new AbortController();
    active.current = controller;
    try {
      const response = await videoRequest(connection,org,download ? 'download' : 'read',{id:row.id, signal:controller.signal});
      const blob = await response.blob();
      if (controller.signal.aborted) return;
      const url=URL.createObjectURL(blob);
      if (!download) { setPreview(url); return; }
      const link=document.createElement('a');
      link.href=url;
      link.download=response.headers.get('Content-Type')?.includes('webm') ? 'submission.webm' :
        response.headers.get('Content-Type')?.includes('quicktime') ? 'submission.mov' : 'submission.mp4';
      document.body.append(link); link.click(); link.remove(); window.setTimeout(() => URL.revokeObjectURL(url),1000);
    } catch (error) { if (!controller.signal.aborted) setMessage(error instanceof Error ? error.message : 'Video is unavailable.'); }
    finally { active.current=undefined; setBusy(false); }
  }
  return <li>
    <strong>{row.student} · {row.lesson}</strong><p>{row.assignment} · v{row.revision} · {videoStatus[row.status]}</p>
    {row.submitted_at && <p>Submitted {new Date(row.submitted_at).toLocaleString()}</p>}
    {preview && viewable && <video src={preview} controls playsInline preload="metadata" aria-label="Private student video" />}
    {row.feedback && <p className="video-notice">{row.feedback}</p>}
    {viewable && <div className="beta-tools">
      <button type="button" disabled={busy} onClick={() => void openVideo(false)}>Play video</button>
      <button type="button" disabled={busy} onClick={() => void openVideo(true)}>Download video</button>
      {preview && <button type="button" onClick={() => setPreview('')}>Close video</button>}
    </div>}
    {viewable && row.can_manage && <form onSubmit={event => {
      event.preventDefault();
      const feedback=value(new FormData(event.currentTarget),'feedback');
      setBusy(true);
      void Promise.resolve(rpc(connection).rpc('video_review',{p_org:org,p_id:row.id,p_feedback:feedback})).then(result => {
        if (result.error) setMessage('Could not save feedback.');
        else refresh();
      }, () => setMessage('Could not save feedback.')).finally(() => setBusy(false));
    }}><label>Teacher feedback<textarea name="feedback" maxLength={4000} defaultValue={row.feedback ?? ''} /></label>
      <button disabled={busy}>Mark reviewed</button>
    </form>}
    {row.can_manage && row.status!=='deleted' && <button type="button" disabled={busy} onClick={() => {
      if (!window.confirm('Move this video to Google Drive Trash and remove its playback access?')) return;
      setPreview(''); setBusy(true);
      void videoRequest(connection,org,'delete',{id:row.id}).catch(error => {
        setMessage(error instanceof Error ? error.message : 'Deletion is pending. Try again.');
      }).finally(() => { refresh(); setBusy(false); });
    }}>{row.status==='delete_pending' ? 'Retry deletion' : 'Delete video submission'}</button>}
    {message && <p role="alert">{message}</p>}
  </li>;
}
