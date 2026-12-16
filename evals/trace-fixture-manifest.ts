import type { Stage } from '../agents/guardrails/coordinator-policy.ts';
import type { StopReason } from '../agents/observability/events.ts';

export type ReviewedFixture = Readonly<{
  id: string;
  terminal: Readonly<{ stage: Stage; reason: StopReason | 'completed' }>;
}>;

// Reviewed independently of fixture inputs and event expectations. Changing this inventory
// requires explicit review of the reviewed-base gate, never just an edit to the dataset.
export const reviewedTraceFixtures: readonly ReviewedFixture[] = Object.freeze(
  (
    [
      { id: 'happy-path', terminal: { stage: 'done', reason: 'completed' } },
      { id: 'plan-denied', terminal: { stage: 'plan-approval', reason: 'plan-not-approved' } },
      { id: 'forbidden-path', terminal: { stage: 'propose', reason: 'forbidden-proposal' } },
      { id: 'provider-timeout', terminal: { stage: 'plan', reason: 'deadline-exceeded' } },
      {
        id: 'incorrect-diagnosis',
        terminal: { stage: 'investigate', reason: 'unsupported-diagnosis' },
      },
      { id: 'confirmed-repair', terminal: { stage: 'done', reason: 'completed' } },
      { id: 'call-budget', terminal: { stage: 'propose', reason: 'call-budget-exceeded' } },
    ] satisfies ReviewedFixture[]
  ).map((fixture) => Object.freeze({ ...fixture, terminal: Object.freeze(fixture.terminal) })),
);

export function assertReviewedTraceFixtures(candidate: readonly ReviewedFixture[]): void {
  if (!reviewedTraceFixtures.length || candidate.length !== reviewedTraceFixtures.length)
    throw new Error('trace-fixture-inventory-mismatch');

  const ids = new Set<string>();
  const byId = new Map(reviewedTraceFixtures.map((fixture) => [fixture.id, fixture.terminal]));
  for (const { id, terminal } of candidate) {
    const reviewed = byId.get(id);
    if (
      ids.has(id) ||
      !reviewed ||
      terminal.stage !== reviewed.stage ||
      terminal.reason !== reviewed.reason
    )
      throw new Error('trace-fixture-inventory-mismatch');
    ids.add(id);
  }
}

export function matchesReviewedTraceResults(
  results: readonly { id: string; passed: boolean; outcome: string; reason: string }[],
): boolean {
  if (!reviewedTraceFixtures.length || results.length !== reviewedTraceFixtures.length)
    return false;
  const byId = new Map(results.map((result) => [result.id, result]));
  return (
    byId.size === results.length &&
    reviewedTraceFixtures.every(({ id, terminal }) => {
      const result = byId.get(id);
      const outcome = terminal.reason === 'completed' ? 'approved-proposal' : 'stopped';
      return (
        result?.passed === true && result.outcome === outcome && result.reason === terminal.reason
      );
    })
  );
}
