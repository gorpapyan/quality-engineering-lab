export type Outcome = { status: 'passed' | 'failed' | 'skipped'; observedFailureId?: string };

export type CaseEvidence = {
  expectedFailureId: string;
  knownGood: Outcome;
  seededDefect: Outcome;
  repetitions: Outcome[];
};

export function scoreTestEvidence(evidence: CaseEvidence): {
  correct: boolean;
  defectDetected: boolean;
  stable: boolean;
  accepted: boolean;
} {
  const correct = evidence.knownGood.status === 'passed';
  const defectDetected =
    evidence.seededDefect.status === 'failed' &&
    evidence.seededDefect.observedFailureId === evidence.expectedFailureId;
  const stable =
    evidence.repetitions.length >= 2 &&
    evidence.repetitions.every((run) => run.status === 'passed');
  return { correct, defectDetected, stable, accepted: correct && defectDetected && stable };
}
