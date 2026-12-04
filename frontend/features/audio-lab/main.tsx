import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import type { ChangeEvent, FormEvent } from 'react';
import { createRoot } from 'react-dom/client';
import { browserAudio, browserSpeech, localEnglishVoices } from '../../services/audio';
import type { AuditionOptions } from '../../services/audio';
import type { AudioCue, AudioSpeed } from '../../domain/audio';
import { pronunciationSamples, neuralCandidates, piperCandidate, recordingCandidate } from './fixtures';
import type { Candidate } from './fixtures';
import { Button, LessonHeader } from '../../design/components';
import '../../design/styles.css';
import './styles.css';

const speech = browserSpeech();
const audio = browserAudio(speech);
const rates = ['normal', 'slow'] as const;
const reviewKey = 'mirona-v2:audio-lab:reviews';
const samplesById = new Map(pronunciationSamples.map(sample => [sample.cue.id, sample]));
type Rating = 'clear' | 'review' | 'reject';
interface Review { candidate: Candidate; audioId: string; speed: AudioSpeed; rating: Rating; notes: string }
const sampleKey = (candidate: Candidate, id: string, speed: AudioSpeed) => JSON.stringify([candidate.id, id, speed]);

function readReviews(): Record<string, Review> {
  try {
    const value: unknown = JSON.parse(localStorage.getItem(reviewKey) ?? '{}');
    return typeof value === 'object' && value !== null && !Array.isArray(value) ? value as Record<string, Review> : {};
  } catch { return {}; }
}

function AudioLab() {
  useSyncExternalStore(audio.subscribe, audio.changeCount);
  const playing = audio.snapshot() === 'speaking';
  const browserCandidates = localEnglishVoices(speech).map(voice => ({
    id: 'browser:' + voice.voiceURI, provider: 'Browser' as const, voiceId: voice.voiceURI, locale: voice.lang.replaceAll('_', '-'),
  }));
  const localCandidates = [...browserCandidates, recordingCandidate, piperCandidate];
  const [compareExternal, setCompareExternal] = useState(false);
  const candidates = compareExternal ? [...localCandidates, ...neuralCandidates] : localCandidates;
  const [candidateId, setCandidateId] = useState(recordingCandidate.id);
  const [sampleId, setSampleId] = useState('cat');
  const [speed, setSpeed] = useState<AudioSpeed>('normal');
  const [clips, setClips] = useState<Record<string, string>>({});
  const ownedUrls = useRef(new Set<string>());
  const [heard, setHeard] = useState<ReadonlySet<string>>(new Set);
  const [reviews, setReviews] = useState(readReviews);
  const [notice, setNotice] = useState('');
  const candidate = candidates.find(item => item.id === candidateId);
  const sample = samplesById.get(sampleId);
  const key = candidate && sample ? sampleKey(candidate, sample.cue.id, speed) : '';

  useEffect(() => {
    const urls = ownedUrls.current;
    window.addEventListener('pagehide', audio.stop);
    return () => {
      window.removeEventListener('pagehide', audio.stop);
      audio.stop();
      urls.forEach(url => URL.revokeObjectURL(url));
    };
  }, []);

  function optionsFor(voice: Candidate, cue: AudioCue): AuditionOptions {
    return voice.provider === 'Browser' ? { voice: { voiceId: voice.voiceId, locale: voice.locale } } :
      { clipPath: clips[sampleKey(voice, cue.id, speed)] };
  }

  function toggleExternal(checked: boolean) {
    setCompareExternal(checked);
    if (!checked && neuralCandidates.some(voice => voice.id === candidateId)) {
      setCandidateId(recordingCandidate.id);
      setNotice('');
    }
  }

  function importFiles(event: ChangeEvent<HTMLInputElement>) {
    if (!candidate || candidate.provider === 'Browser') return;
    audio.stop();
    const updates: Record<string, string> = {};
    let skipped = 0;
    for (const file of Array.from(event.target.files ?? [])) {
      const match = /^([a-z\d-]+)\.(normal|slow)\.(mp3|wav|ogg|m4a|webm)$/i.exec(file.name);
      if (!match || !samplesById.has(match[1] ?? '') || !file.size) { skipped++; continue; }
      const id = sampleKey(candidate, match[1]!, match[2]!.toLowerCase() as AudioSpeed);
      if (clips[id] || updates[id]) { skipped++; continue; }
      const url = URL.createObjectURL(file);
      ownedUrls.current.add(url);
      updates[id] = url;
    }
    setClips(current => ({ ...current, ...updates }));
    event.target.value = '';
    setNotice('Đã nạp ' + Object.keys(updates).length + ' mẫu. ' + skipped + ' tệp trùng, rỗng hoặc sai tên.');
  }

  function markHeard(keys: readonly string[]) {
    setHeard(current => new Set([...current, ...keys]));
  }

  async function audition(voice: Candidate) {
    if (!sample) return;
    setCandidateId(voice.id);
    setNotice('');
    const cue = { ...sample.cue, locale: voice.locale };
    const id = sampleKey(voice, cue.id, speed);
    const result = await audio.playAll([cue], speed, { audition: () => optionsFor(voice, cue) });
    if (result === 'completed') {
      markHeard([id]);
      setNotice('Mẫu đã phát xong. Bạn có thể ghi đánh giá.');
    }
    if (result === 'unavailable') setNotice('Không phát được mẫu này. Kiểm tra tệp hoặc giọng cài trên máy.');
  }

  async function playAll() {
    if (!candidate) return;
    const voice = candidate;
    setNotice('');
    const cues = pronunciationSamples.map(sample => ({ ...sample.cue, locale: voice.locale }));
    const completed: string[] = [];
    const result = await audio.playAll(cues, speed, { audition: item => optionsFor(voice, item), onStart: index => {
      const previous = cues[index - 1];
      if (previous) completed.push(sampleKey(voice, previous.id, speed));
      const current = cues[index];
      if (current) setSampleId(current.id);
    } });
    const last = cues.at(-1);
    if (result === 'completed' && last) completed.push(sampleKey(voice, last.id, speed));
    markHeard(completed);
    if (result === 'unavailable') setNotice('Chuỗi dừng ở mẫu chưa phát được.');
  }

  function saveReview(rating: Rating, notes: string) {
    if (!candidate || !sample || !heard.has(key)) return;
    const next = { ...reviews, [key]: { candidate, audioId: sample.cue.id, speed, rating, notes } };
    setReviews(next);
    try {
      localStorage.setItem(reviewKey, JSON.stringify(next));
      setNotice('Đã lưu đánh giá trên thiết bị.');
    } catch {
      setNotice('Trình duyệt chặn lưu trữ. Xuất JSON để giữ đánh giá.');
    }
  }

  function downloadReviews() {
    const url = URL.createObjectURL(new Blob([JSON.stringify(Object.values(reviews), null, 2)], { type: 'application/json' }));
    const link = document.createElement('a');
    link.href = url;
    link.download = 'mirona-audio-reviews.json';
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  const canSequence = candidate && pronunciationSamples.every(sample => {
    const options = optionsFor(candidate, sample.cue);
    return options.clipPath || options.voice;
  });

  return <main className="shell page lab">
    <LessonHeader tag="PHASE 2C · LOCAL REVIEW" title="Audio Lab" detail="Nghe giọng English cài sẵn hoặc mở tệp tại máy. Miễn phí, không cần tài khoản hay API key." />
    <section className="panel lab-controls" aria-labelledby="sample-heading">
      <h2 id="sample-heading">Mẫu phát âm</h2>
      <label>Mẫu <select value={sampleId} disabled={playing} onChange={event => setSampleId(event.target.value)}>
        {pronunciationSamples.map(sample => <option key={sample.cue.id} value={sample.cue.id}>{sample.cue.text}</option>)}
      </select></label>
      <label>Tốc độ <select value={speed} disabled={playing} onChange={event => setSpeed(event.target.value as AudioSpeed)}>
        {rates.map(rate => <option key={rate} value={rate}>{rate === 'normal' ? 'Normal' : 'Slow'}</option>)}
      </select></label>
      <p>{sample?.listenFor}</p>
    </section>
    <div className="lab-grid">
      <section className="panel"><h2>So sánh giọng</h2>
        <div className="lab-voices">{candidates.map(voice => {
          const options = sample ? optionsFor(voice, sample.cue) : {};
          const available = Boolean(options.clipPath || options.voice);
          return <div className="lab-voice" key={voice.id}>
            <div><strong>{voice.provider} · {voice.voiceId}</strong>
              <span>{voice.locale} · {available ? 'Có mẫu' : 'Chưa nạp mẫu'}</span></div>
            <Button className="secondary" aria-label={'Nghe ' + voice.voiceId} disabled={!available} onClick={() => void audition(voice)}>Nghe</Button>
          </div>;
        })}</div>
        {!browserCandidates.length && <p>Trình duyệt chưa thấy giọng English cục bộ. Bạn vẫn có thể mở tệp WAV hoặc MP3.</p>}
        <label><input type="checkbox" checked={compareExternal} disabled={playing} onChange={event => toggleExternal(event.target.checked)} /> So sánh thêm với tệp Microsoft hoặc Google đã có</label>
      </section>
      <section className="panel lab-controls"><h2>Nạp mẫu và đánh giá</h2>
        <label>Giọng đang xem <select value={candidateId} disabled={playing} onChange={event => setCandidateId(event.target.value)}>
          {candidates.map(voice => <option key={voice.id} value={voice.id}>{voice.provider} · {voice.voiceId}</option>)}
        </select></label>
        {candidate?.provider !== 'Browser' && <>
          <label>Chọn file mẫu đã có <input type="file" multiple accept=".mp3,.wav,.ogg,.m4a,.webm" disabled={playing} onChange={importFiles} /></label>
          <p>Đặt tên theo mẫu <code>{sampleId}.{speed}.mp3</code>. Tệp được mở tại máy.</p>
        </>}
        <div className="actions">
          <Button disabled={!canSequence || playing} onClick={() => void playAll()}>Play All</Button>
          <Button className="secondary" disabled={!playing} onClick={() => audio.stop()}>Stop</Button>
        </div>
        <p role="status">{notice}</p>
        <ReviewForm key={key} saved={reviews[key]} disabled={!heard.has(key) || playing} onSave={saveReview} />
        <Button className="secondary" disabled={!Object.keys(reviews).length} onClick={downloadReviews}>Xuất đánh giá JSON</Button>
      </section>
    </div>
  </main>;
}

function ReviewForm({ saved, disabled, onSave }: { saved?: Review; disabled: boolean; onSave: (rating: Rating, notes: string) => void }) {
  const [rating, setRating] = useState<Rating>(saved?.rating ?? 'review');
  const [notes, setNotes] = useState(saved?.notes ?? '');
  function submit(event: FormEvent) { event.preventDefault(); onSave(rating, notes.trim()); }
  return <form className="lab-controls" onSubmit={submit}>
    <p>Nghe hết mẫu trước khi lưu. Ghi rõ âm cuối, cụm âm, số âm tiết, trọng âm, nối âm và ngữ điệu cần sửa.</p>
    <label>Đánh giá <select value={rating} disabled={disabled} onChange={event => setRating(event.target.value as Rating)}>
      <option value="clear">Rõ và tự nhiên</option><option value="review">Cần xem lại</option><option value="reject">Không đạt</option>
    </select></label>
    <label>Ghi chú <textarea value={notes} disabled={disabled} onChange={event => setNotes(event.target.value)} maxLength={500} /></label>
    <Button type="submit" disabled={disabled}>Lưu đánh giá</Button>
  </form>;
}

const root = document.getElementById('root');
if (root && import.meta.env.DEV) createRoot(root).render(<AudioLab />);
