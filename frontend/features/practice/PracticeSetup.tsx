import { modeLabels, modes } from '../../domain/session';
import type { Mode, PracticeConfig } from '../../domain/session';
import type { ExerciseType } from '../../domain/questions/schema';

export const formatLabel = (value: string) => value.split(/[-.]/).map(word => word.charAt(0).toUpperCase() + word.slice(1)).join(' ');

export function PracticeSetup({ settings, onChange, skills, types }: {
  settings: PracticeConfig; onChange: (value: PracticeConfig) => void; skills: readonly string[]; types: readonly ExerciseType[];
}) {
  return <div className="journey-fields">
    <label>Practice mode<select name="mode" value={settings.mode}
      onChange={event => onChange({ ...settings, mode: event.target.value as Mode })}>
      {modes.map(mode => <option key={mode} value={mode}>{modeLabels[mode]}</option>)}</select></label>
    <label>Difficulty<select name="difficulty" value={settings.difficulty}
      onChange={event => onChange({ ...settings, difficulty: event.target.value as PracticeConfig['difficulty'] })}>
      {['mixed', 'easy', 'medium', 'hard'].map(item => <option key={item} value={item}>{formatLabel(item)}</option>)}</select></label>
    <label>Skill<select name="skill" value={settings.skill ?? ''} onChange={event => onChange({ ...settings, skill: event.target.value || undefined })}>
      <option value="">Any skill</option>{skills.map(item => <option key={item} value={item}>{formatLabel(item)}</option>)}</select></label>
    <label>Exercise<select name="exercise" value={settings.exercise ?? ''}
      onChange={event => onChange({ ...settings, exercise: (event.target.value || undefined) as ExerciseType | undefined })}>
      <option value="">Any exercise</option>{types.map(item => <option key={item} value={item}>{formatLabel(item)}</option>)}</select></label>
  </div>;
}
