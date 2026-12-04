import { useRef, useState, useSyncExternalStore } from 'react';
import type { ReactNode } from 'react';
import { useStudent } from '../app/student-state';
import { canAnswerListening, defaultSpeakingRates } from '../domain/audio';
import type { AudioCue, AudioSpeed, PlaybackResult, SpeakingRates } from '../domain/audio';
import type { Preferences } from '../domain/learning';
import type { browserAudio } from '../services/audio';
import { Button } from './components';

interface AudioButtonProps {
  cue: AudioCue; label?: string; replayLabel?: string; assessment?: boolean; onPlayback?: (result: PlaybackResult) => void;
  preview?: { speed: AudioSpeed; rates: SpeakingRates };
}
export function AudioButton(props: AudioButtonProps) {
  const { audio, preferences, active } = useStudent();
  return <AudioControl {...props} audio={audio} preferences={preferences} profileId={active?.id} />;
}
export function AudioControl({ cue, label = 'Listen', replayLabel = 'Replay', assessment = false, onPlayback, preview, audio, preferences, profileId }:
  AudioButtonProps & { audio: ReturnType<typeof browserAudio>; preferences: Preferences; profileId?: string }) {
  const speed = preview?.speed ?? preferences.speed;
  const rates = preview?.rates ?? preferences.speechRates ?? defaultSpeakingRates;
  useSyncExternalStore(audio.subscribe, audio.changeCount);
  const status = audio.snapshot();
  const key = JSON.stringify([profileId, cue.id, cue.text, cue.contentVersion, speed, rates[speed]]);
  const currentKey = useRef(key);
  currentKey.current = key;
  const [last, setLast] = useState<{ key: string; result: PlaybackResult }>();
  const available = audio.canPlay(cue, speed);
  const feedback = assessment ? 'Audio unavailable. Try again or leave this question.' :
    preview ? 'No approved voice is available on this device.' : 'Audio unavailable. Follow the words on screen.';
  if (!available) return <p className="audio-fallback" role="status">{assessment ? 'Audio unavailable. You can leave this question.' : feedback}</p>;
  const failed = last?.key === key && last.result === 'unavailable';
  const playing = status === 'speaking';
  return <div className="audio-control">
    <Button className="audio" onClick={() => {
      if (playing) { audio.stop(); return; }
      onPlayback?.('stopped');
      void audio.listen(cue, speed, rates).then(result => {
        if (currentKey.current !== key) return;
        setLast({ key, result });
        onPlayback?.(result);
      });
    }}>
      <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true">
        <path d="M4 10v4h4l5 4V6l-5 4zm12-1a4.2 4.2 0 0 1 0 6m2-8a7 7 0 0 1 0 10" strokeLinecap="round" strokeLinejoin="round"/>
      </svg>
      {playing ? 'Stop audio' : failed ? 'Try audio again' : last?.key === key && last.result === 'completed' ? replayLabel : label}
    </Button>
    {failed && !playing && <p className="audio-fallback" role="status">{feedback}</p>}
  </div>;
}

// Listening exercises supply only their answer controls, never a visible transcript.
export function ListeningAudioGate({ cue, choices, onLeave }: { cue: AudioCue; choices: ReactNode; onLeave: () => void }) {
  const { active, preferences } = useStudent();
  const rate = (preferences.speechRates ?? defaultSpeakingRates)[preferences.speed];
  return <ListeningQuestion key={JSON.stringify([active?.id, cue.id, cue.contentVersion, cue.text, preferences.speed, rate])}
    cue={cue} choices={choices} onLeave={onLeave} />;
}

function ListeningQuestion({ cue, choices, onLeave }: { cue: AudioCue; choices: ReactNode; onLeave: () => void }) {
  const { audio } = useStudent();
  const [playback, setPlayback] = useState<PlaybackResult>();
  const heard = canAnswerListening(playback);
  return <div>
    <AudioButton cue={cue} assessment onPlayback={setPlayback} />
    {heard ? choices : <p>Listen before answering.</p>}
    <Button className="secondary" onClick={() => { audio.stop(); onLeave(); }}>Leave question</Button>
  </div>;
}
