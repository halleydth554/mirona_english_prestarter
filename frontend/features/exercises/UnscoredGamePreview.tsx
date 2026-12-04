import { useState } from 'react';
import type { AudioCue, AudioSpeed } from '../../domain/audio';
import type { Question } from '../../domain/questions/schema';
import { resolveTutorial } from '../../domain/tutorials';
import { ExerciseGame } from './ExerciseGame';
import type { AudioPlayer, ExerciseTheme } from './ExerciseGame';
import { GameTutorial } from './GameTutorial';
import type { AssetResolver } from './renderers';

export function UnscoredGamePreview({ question, theme, audio, speed, resolveCue, resolveAsset, close }: {
  question: Question; theme: ExerciseTheme; audio: AudioPlayer; speed?: AudioSpeed;
  resolveCue: (id: string, assetId: string | undefined, version: number) => AudioCue | undefined;
  resolveAsset: AssetResolver; close: () => void;
}) {
  const [started, setStarted] = useState(false);
  const [help, setHelp] = useState(false);
  const tutorial = resolveTutorial(question.exerciseType, theme.concept, question);
  return <section className="journey-panel" aria-label="Unscored game preview">
    <p className="journey-kicker">Teacher review · Unscored sample</p>
    {question.audio?.required && <p>Try this activity with your selected browser voice.</p>}
    {started && <><h2>{tutorial.title}</h2>
      <ExerciseGame question={question} runId="teacher-preview" profileKey="teacher-preview" seed={question.questionId} theme={theme}
        audioPlayer={audio} initialSpeed={speed} resolveCue={resolveCue} resolveAsset={resolveAsset} hosted suspended={help} />
      <div className="actions"><button type="button" onClick={() => { audio.stop(); setHelp(true); }}>How to Play</button>
        <button type="button" onClick={close}>Close preview</button></div></>}
    {(!started || help) && <GameTutorial tutorial={tutorial} theme={theme} audio={audio} profile="teacher-preview" speed={speed} help={help}
      returning={started} onBack={close} onClose={() => { audio.stop(); setStarted(true); setHelp(false); }} />}
  </section>;
}
