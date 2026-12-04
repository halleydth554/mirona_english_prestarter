import type { assessmentSubmission, assessmentView } from './questions/evaluation';

export type OfficialQuestion = NonNullable<ReturnType<typeof assessmentView>>;
export type OfficialSubmission = NonNullable<ReturnType<typeof assessmentSubmission>>;
export interface VerifiedReceipt {
  source: 'server-verified'; sessionId: string; submissionId: string; questionVersion: number;
  ordinal: number; unitId: string; outcome: 'correct' | 'incorrect' | 'technical-skip';
}

// Reserved for an authenticated server adapter after the staging acceptance gate.
export const officialAssessment = { status: 'disabled', reason: 'staging-security-pending' } as const;
