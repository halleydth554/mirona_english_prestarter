import type { Question } from './catalog';
import type { AudioSpeed, SpeakingRates } from './audio';

export const RECORD_VERSION = 1 as const;
export interface Preferences { speed: AudioSpeed; effects: boolean; speechRates?: SpeakingRates }
export interface LocalProfile {
  schema: typeof RECORD_VERSION;
  id: string;
  displayName: string;
  preferences: Preferences;
  revision: number;
}
export interface Answer { questionId: string; selected: string; correct: boolean }
export interface Round { answers: readonly Answer[] }
export interface SessionSnapshot {
  schema: typeof RECORD_VERSION;
  id: string;
  profileId: string;
  lessonId: string;
  lessonVersion: number;
  activityId: string;
  activitySize: number;
  revision: number;
  rounds: readonly Round[];
  updatedAt: string;
}
export interface Attempt {
  schema: typeof RECORD_VERSION;
  id: string;
  profileId: string;
  lessonId: string;
  lessonVersion: number;
  activityId: string;
  firstCorrect: number;
  total: number;
  rounds: readonly Round[];
  completedAt: string;
}
export interface ProgressRecord {
  schema: typeof RECORD_VERSION;
  profileId: string;
  lessonId: string;
  lessonVersion: number;
  activityId: string;
  firstCorrect: number;
  total: number;
  updatedAt: string;
}

export function displayName(value: string): string {
  const trimmed = value.trim().replace(/\s+/gu, ' ');
  if (!trimmed || [...trimmed].length > 40 || /[\p{Cc}\p{Cf}]/u.test(trimmed)) throw new Error('Enter a name of 1 to 40 characters.');
  return trimmed;
}

export function completedRounds(snapshot: Pick<SessionSnapshot, 'rounds'>) {
  return snapshot.rounds.filter(round => round.answers.at(-1)?.correct).length;
}

export function answerQuestion(snapshot: SessionSnapshot, questions: readonly Question[], selected: string, updatedAt: string) {
  const index = completedRounds(snapshot);
  const question = questions[index];
  if (!question?.options.includes(selected)) return snapshot;
  const rounds = [...snapshot.rounds];
  const answers = rounds[index]?.answers ?? [];
  rounds[index] = { answers: [...answers, { questionId: question.id, selected, correct: selected === question.answer }] };
  return { ...snapshot, rounds, updatedAt };
}

export function firstCorrect(rounds: readonly Round[]) {
  return rounds.filter(round => round.answers[0]?.correct).length;
}
