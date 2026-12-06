import { useEffect, useRef, useState } from 'react';
import { rpc } from '../auth/client';
import type { Connection } from '../auth/client';
import { useSchoolData } from '../beta/workspace-data';
import { acceptedVideo, videoBlock, videoRequest, videoStatus } from './client';
import type { Source, Submission, VideoAssignment, VideoState } from './client';
import { discardVideoDraft, loadVideoDraft, saveVideoDraft } from './drafts';
import type { VideoDraft } from './drafts';
import './video.css';

type Assigned = { assignment: VideoAssignment; consent: boolean; drive_ready: boolean; notice: string; submission: Submission | null };
type Props = { connection: Connection; org: string; student: string; lesson: string };
type Progress = { id: string; offset: number; status: VideoState };

export default function StudentVideo(props: Props) {
  const lesson = useSchoolData<Assigned | null>(props.lesson, async signal =>
    rpc(props.connection).rpc('video_student_assignment', { p_org: props.org, p_lesson: props.lesson }).abortSignal(signal));
  if (lesson.error) return <section className="video-panel"><h3>Video homework</h3>
    <p role="alert">Could not check for video homework. <button type="button" onClick={lesson.reload}>Try again</button></p>
  </section>;
  if (!lesson.data) return null;
  const { assignment, consent, drive_ready: driveReady, submission } = lesson.data;
  const submitted = submission?.status === 'submitted' || submission?.status === 'reviewed';
  const method = assignment.camera && assignment.upload ? 'Record a video or choose a video file.' :
    assignment.camera ? 'Record a video using your camera.' : 'Choose a video file from this device.';
  return <section className="video-panel">
    <h3>Video homework</h3>
    <h4>{assignment.title}</h4>
    <p className="video-notice">{assignment.instructions}</p>
    {assignment.reference_url?.startsWith('https://') &&
      <a href={assignment.reference_url} target="_blank" rel="noreferrer">Open example</a>}
    <details><summary>Information for parents and guardians</summary><p className="video-notice">{lesson.data.notice}</p></details>
    {assignment.due_at && <p>Due {new Date(assignment.due_at).toLocaleString()}</p>}
    {submission && <p role="status">{submitted ? 'Your video was sent to your teacher.' : videoStatus[submission.status]}</p>}
    {submission?.feedback && <p className="video-notice">Teacher feedback · {submission.feedback}</p>}
    {!submitted && submission?.status !== 'delete_pending' && (!consent ?
      <p>Ask your parent or guardian to contact the school about video permission.</p> :
      !driveReady ? <p>Ask your teacher to check the school video connection.</p> :
      <>
        <p>{method} Watch your preview, then press <strong>Submit video</strong>.</p>
        <Capture key={assignment.id} {...props} assigned={lesson.data} refresh={lesson.reload} />
      </>)}
  </section>;
}

function Capture({ connection, org, student, lesson, assigned, refresh }: Props & { assigned: Assigned; refresh: () => void }) {
  const { assignment } = assigned;
  const key = [connection.environment.url, org, student, assignment.id].join(':');
  const [draft, setDraft] = useState<VideoDraft>();
  const [ready, setReady] = useState(false);
  const [recordedOnce, setRecordedOnce] = useState(false);
  const [recording, setRecording] = useState<'inactive'|'recording'|'paused'>('inactive');
  const [preparing, setPreparing] = useState(false);
  const [seconds, setSeconds] = useState(0);
  const [duration, setDuration] = useState<number>();
  const [message, setMessage] = useState('');
  const [preview, setPreview] = useState('');
  const [working, setWorking] = useState(false);
  const [progress, setProgress] = useState<number>();
  const [status, setStatus] = useState<VideoState>();
  const capture = useRef<MediaRecorder | undefined>(undefined);
  const mounted = useRef(false);
  const sending = useRef<AbortController | undefined>(undefined);
  const livePreview = useRef<HTMLVideoElement | null>(null);

  useEffect(() => {
    mounted.current = true;
    let live = true;
    void loadVideoDraft(key).then(value => {
      if (live) { setDraft(value); setRecordedOnce(value?.source === 'camera'); setReady(true); }
    }, () => { if (live) setMessage('This browser could not open private draft storage. Try another browser.'); });
    return () => {
      live = false; mounted.current = false; sending.current?.abort();
      const device = capture.current;
      if (device && device.state !== 'inactive') { device.onstop = null; device.stop(); }
      device?.stream.getTracks().forEach(track => track.stop());
    };
  }, [key]);
  useEffect(() => {
    if (!draft) { setPreview(''); return; }
    const url = URL.createObjectURL(draft.file);
    setPreview(url);
    return () => URL.revokeObjectURL(url);
  }, [draft?.file]);
  useEffect(() => {
    if (recording !== 'recording') return;
    const timer = window.setInterval(() => setSeconds(value => value + 1), 1000);
    return () => window.clearInterval(timer);
  }, [recording]);

  async function keep(file: Blob, source: Source) {
    const mime = file.type.split(';')[0]?.toLowerCase();
    if (!file.size || !acceptedVideo.some(type => type === mime)) {
      if (mounted.current) setMessage('Choose a WebM, MP4, or MOV video.'); return;
    }
    if (assignment.max_bytes && file.size > assignment.max_bytes) {
      if (mounted.current) setMessage('This video is too large for this assignment. Choose a smaller file.'); return;
    }
    const next = { file, source, key: crypto.randomUUID() };
    if (mounted.current) { setDuration(undefined); setDraft(next); }
    try { await saveVideoDraft(key, next); }
    catch { if (mounted.current) setMessage('Video is available in this tab but could not be saved locally. Keep this tab open.'); }
  }

  async function record() {
    if (!assignment.camera || !ready || preparing || working || draft || (recordedOnce && !assignment.retakes)) return;
    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') {
      setMessage('This browser cannot record here. Ask a grown-up to help.'); return;
    }
    setPreparing(true); setMessage(''); setSeconds(0);
    let stream: MediaStream | undefined;
    try {
      const check = await rpc(connection).rpc('video_student_assignment', { p_org: org, p_lesson: lesson });
      if (check.error || !check.data?.consent || !check.data.drive_ready || check.data.assignment?.id !== assignment.id) {
        setMessage('Ask your parent or teacher to check video homework access.'); return;
      }
      if (!mounted.current) return;
      stream = await navigator.mediaDevices.getUserMedia({ video: true, audio: true });
      if (!mounted.current) { stream.getTracks().forEach(track => track.stop()); return; }
      const mimeType = ['video/webm;codecs=vp8,opus','video/webm','video/mp4'].find(type => MediaRecorder.isTypeSupported(type));
      const device = new MediaRecorder(stream, mimeType ? { mimeType } : undefined);
      const pieces: Blob[] = [];
      device.ondataavailable = event => { if (event.data.size) pieces.push(event.data); };
      device.onstop = () => {
        device.stream.getTracks().forEach(track => track.stop());
        setRecording('inactive');
        setRecordedOnce(true);
        const mime = (device.mimeType || pieces[0]?.type || '').split(';')[0]!;
        void keep(new Blob(pieces, { type: mime }), 'camera');
      };
      device.onerror = () => {
        device.stream.getTracks().forEach(track => track.stop());
        setRecording('inactive'); setMessage('The recording stopped unexpectedly. Check the camera and microphone.');
      };
      capture.current = device;
      if (livePreview.current) {
        livePreview.current.srcObject = stream;
        void livePreview.current.play().catch(() => {});
      }
      device.start(1000); setRecording('recording');
    } catch (error) {
      stream?.getTracks().forEach(track => track.stop());
      setMessage(error instanceof DOMException && error.name === 'NotAllowedError' ?
        'Camera or microphone permission was denied. Ask a grown-up to allow it, or choose a video file.' :
        'Could not start the camera and microphone. Check that both are available.');
    } finally { setPreparing(false); }
  }

  async function send() {
    if (!draft || sending.current || recording !== 'inactive') return;
    const controller = new AbortController();
    sending.current = controller; setWorking(true); setMessage(''); setStatus('uploading');
    let current = draft;
    try {
      const call = async (action: string, id?: string, body?: BodyInit, offset?: number): Promise<Progress> =>
        (await videoRequest(connection, org, action, { id, body, offset, key: current.key, signal: controller.signal })).json();
      if (!current.id) {
        const reserved = await call('begin', undefined, JSON.stringify({ assignment: assignment.id, source: current.source,
          mime: current.file.type.split(';')[0], size: current.file.size }));
        current = { ...current, id: reserved.id };
        setDraft(current);
        await saveVideoDraft(key, current).catch(() => {});
      }
      let state = await call('resume', current.id);
      while (state.status === 'uploading' && state.offset < current.file.size) {
        const offset = state.offset;
        setProgress(offset / current.file.size);
        state = await call('chunk', current.id, current.file.slice(offset, offset + videoBlock), offset);
        if (state.status === 'uploading' && state.offset <= offset) throw new Error('Drive made no upload progress. Retry to continue.');
      }
      setStatus(state.status);
      setProgress(state.offset / current.file.size);
      if (state.status === 'submitted') {
        await discardVideoDraft(key).catch(() => {});
        setDraft(undefined); refresh();
      } else {
        setMessage('Drive is checking the file. Keep this draft and check again shortly.');
      }
    } catch (error) {
      if (!controller.signal.aborted) {
        const check = await Promise.resolve(rpc(connection).rpc('video_student_assignment', { p_org: org, p_lesson: lesson })).catch(() => undefined);
        if (check && !check.error && current.id && check.data?.submission?.id === current.id &&
          ['submitted','reviewed'].includes(check.data.submission.status)) {
          await discardVideoDraft(key).catch(() => {});
          setDraft(undefined); refresh(); return;
        }
        setStatus('failed');
        setMessage(error instanceof Error ? error.message : 'Upload interrupted. Retry when you are online.');
      }
    } finally { if (sending.current === controller) sending.current = undefined; setWorking(false); }
  }

  async function cancel() {
    if (sending.current || working) return;
    const id = draft?.id ?? assigned.submission?.id;
    if (!id || !window.confirm('Cancel this upload? Your local preview can be kept for another try.')) return;
    setWorking(true); setMessage('');
    try {
      await videoRequest(connection, org, 'cancel', { id });
      if (draft) {
        const next = { file:draft.file, source:draft.source, key:crypto.randomUUID() };
        await saveVideoDraft(key,next); setDraft(next);
      }
      setProgress(undefined); setStatus('deleted'); refresh();
    } catch (error) { setStatus('cancel_pending'); setMessage(error instanceof Error ? error.message : 'Try cancelling again.'); }
    finally { setWorking(false); }
  }

  const ended = assignment.due_at && Date.parse(assignment.due_at) < Date.now();
  const tooLong = assignment.max_seconds !== null && duration !== undefined && duration > assignment.max_seconds;
  const pending = assigned.submission && ['pending','uploading','failed','cancel_pending'].includes(assigned.submission.status);
  return <>
    <video ref={livePreview} hidden={recording==='inactive'} muted playsInline aria-label="Camera preview" />
    {recording !== 'inactive' && <div className="beta-tools">
      <output>{seconds} seconds</output>
      <button type="button" onClick={() => {
        const device = capture.current;
        if (!device) return;
        if (device.state === 'recording' && typeof device.pause === 'function') { device.pause(); setRecording('paused'); }
        else if (device.state === 'paused') { device.resume(); setRecording('recording'); }
      }}>{recording === 'paused' ? 'Resume recording' : 'Pause recording'}</button>
      <button type="button" onClick={() => capture.current?.stop()}>Stop recording</button>
    </div>}
    {recording === 'inactive' && !draft && !ended && !pending && ready && <div className="beta-tools">
      {assignment.camera && <button type="button" disabled={preparing || (recordedOnce && !assignment.retakes)} onClick={() => void record()}>Start recording</button>}
      {assignment.upload && <label>Choose a video<input type="file" accept={acceptedVideo.join(',')+',.mp4,.mov,.webm'}
        disabled={preparing} onChange={event => { const file=event.target.files?.[0]; if (file) { setMessage(''); void keep(file,'upload'); } }} /></label>}
    </div>}
    {draft && preview && <section aria-label="Your private video preview">
      <video src={preview} controls playsInline preload="metadata" aria-label="Your video preview"
        onLoadedMetadata={event => setDuration(Number.isFinite(event.currentTarget.duration) ? event.currentTarget.duration : undefined)} />
      {tooLong && <p role="alert">This video is longer than your teacher allows.</p>}
      <div className="beta-tools">
        <button type="button" className="auth-primary" disabled={working || !!ended || tooLong || status==='cancel_pending'}
          onClick={() => void send()}>{status==='verifying' ? 'Check submission' : draft.id ? 'Retry or continue upload' : 'Submit video'}</button>
        {!draft.id && <button type="button" disabled={working}
          onClick={() => {
            if (!window.confirm('Discard this video draft?')) return;
            void discardVideoDraft(key).then(() => { setDraft(undefined); setDuration(undefined); setMessage(''); },
              () => setMessage('The draft could not be removed from this device.'));
          }}>{draft.source==='camera' && assignment.retakes ? 'Discard and record again' : 'Discard draft'}</button>}
      </div>
    </section>}
    {working && sending.current && <button type="button" onClick={() => sending.current?.abort()}>Pause upload</button>}
    {(draft?.id || pending) && <button type="button" disabled={working} onClick={() => void cancel()}>Cancel upload</button>}
    {typeof progress === 'number' && <label>Upload progress<progress max={1} value={progress} /></label>}
    {status && <p role="status">{videoStatus[status]}</p>}
    {ended && <p>This assignment is past its due date.</p>}
    {message && <p role="status">{message}</p>}
  </>;
}
