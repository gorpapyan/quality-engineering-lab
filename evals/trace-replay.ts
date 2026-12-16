import { z } from 'zod';

import { roleSchemaFingerprint } from '../agents/coordinator.ts';
import {
  artifactDigest,
  coordinatorPolicyRevision,
  permitsHostAction,
  permitsProviderRole,
  permitsTransition,
} from '../agents/guardrails/coordinator-policy.ts';
import { traceEventSchema } from '../agents/observability/events.ts';
import type { TraceEvent } from '../agents/observability/events.ts';
import { getPrompt, promptIds } from '../agents/prompts/registry.ts';

const sha256 = z.string().regex(/^[a-f0-9]{64}$/u);
const role = z.enum(['analyst', 'engineer', 'reviewer', 'investigator', 'maintainer']);

export const traceManifestSchema = z.strictObject({
  version: z.literal(1),
  sourceRevision: z.string().regex(/^[a-f0-9]{40}$/u),
  datasetSha256: sha256,
  policyRevision: z.literal(coordinatorPolicyRevision),
  promptManifestSha256: sha256,
  schemaSha256ByRole: z.record(role, sha256),
  runnerSha256: sha256,
  rubricSha256: sha256,
});

export const tracePromptManifestSha256 = artifactDigest(
  promptIds
    .filter((id) => id.startsWith('coordinator.'))
    .sort()
    .map((id) => {
      const { revision, sha256, outputSchemaVersion } = getPrompt(id);
      return { id, revision, sha256, outputSchemaVersion };
    }),
);

type TraceManifest = z.infer<typeof traceManifestSchema>;
type Terminal = Extract<TraceEvent, { event: 'terminal' }>;
const traceSchema = z.array(traceEventSchema).min(2).max(128);

function validate(events: TraceEvent[], manifest: TraceManifest): Terminal {
  const first = events[0];
  const last = events.at(-1);
  if (first?.event !== 'enter' || first.stage !== 'plan' || last?.event !== 'terminal')
    throw new Error('trace-invalid-boundary');

  let stage = first.stage as TraceEvent['stage'];
  let duration = 0;
  let calls = 0;
  let pending: Extract<TraceEvent, { event: 'provider-request' | 'host-request' }> | undefined;
  let repaired = false;
  const policyChecks = new Map<string, 'allow' | 'deny'>();
  const policyStages: Record<string, readonly TraceEvent['stage'][]> = {
    grounding: ['plan'],
    proposal: ['propose', 'repair'],
    diagnosis: ['validate', 'investigate'],
    repair: ['investigate'],
    review: ['review'],
  };
  let providerOutcome: 'accepted' | 'rejected' | undefined;
  let hostOutcome: 'approved' | 'denied' | 'pass' | 'fail' | 'error' | undefined;
  const canAdvance = (next: TraceEvent['stage']): boolean => {
    if ([...policyChecks.values()].includes('deny')) return false;
    switch (stage) {
      case 'plan':
        return providerOutcome === 'accepted' && policyChecks.get('grounding') === 'allow';
      case 'propose':
      case 'repair':
        return providerOutcome === 'accepted' && policyChecks.get('proposal') === 'allow';
      case 'review':
        return providerOutcome === 'accepted' && policyChecks.get('review') === 'allow';
      case 'investigate':
        return (
          providerOutcome === 'accepted' &&
          policyChecks.get('diagnosis') === 'allow' &&
          policyChecks.get('repair') === 'allow'
        );
      case 'plan-approval':
      case 'merge-approval':
        return hostOutcome === 'approved';
      case 'validate':
        return next === 'review' ? hostOutcome === 'pass' : hostOutcome === 'fail' && !repaired;
      default:
        return false;
    }
  };

  for (const [index, event] of events.entries()) {
    if (
      event.runId !== first.runId ||
      event.sequence !== index + 1 ||
      event.durationMs < duration ||
      event.policyRevision !== manifest.policyRevision
    )
      throw new Error('trace-invalid-envelope');
    duration = event.durationMs;

    if (pending && event.event !== 'provider-result' && event.event !== 'host-result')
      throw new Error('trace-missing-result');
    if (event.event === 'enter') {
      if (index === 0) continue;
      if (
        !permitsTransition(stage, event.stage) ||
        !canAdvance(event.stage) ||
        (event.stage === 'repair' && repaired)
      )
        throw new Error('trace-illegal-transition');
      if (event.stage === 'repair') repaired = true;
      stage = event.stage;
      policyChecks.clear();
      providerOutcome = undefined;
      hostOutcome = undefined;
      continue;
    }
    if (event.stage !== stage) throw new Error('trace-stage-mismatch');

    switch (event.event) {
      case 'provider-request': {
        if (
          providerOutcome !== undefined ||
          !permitsProviderRole(stage, event.role) ||
          event.call !== ++calls
        )
          throw new Error('trace-invalid-provider-request');
        const id = `coordinator.${event.role}` as const;
        const prompt = getPrompt(id);
        if (
          event.promptId !== id ||
          event.promptRevision !== prompt.revision ||
          event.promptSha256 !== prompt.sha256 ||
          event.outputSchemaVersion !== prompt.outputSchemaVersion ||
          event.schemaSha256 !== manifest.schemaSha256ByRole[event.role]
        )
          throw new Error('trace-prompt-schema-mismatch');
        pending = event;
        break;
      }
      case 'provider-result':
        if (
          pending?.event !== 'provider-request' ||
          pending.role !== event.role ||
          pending.call !== event.call
        )
          throw new Error('trace-unmatched-provider-result');
        providerOutcome = event.outcome;
        pending = undefined;
        break;
      case 'host-request':
        if (hostOutcome !== undefined || !permitsHostAction(stage, event.action))
          throw new Error('trace-invalid-host-request');
        pending = event;
        break;
      case 'host-result': {
        const allowedOutcomes =
          event.action === 'validate-proposal'
            ? ['pass', 'fail', 'error']
            : ['approved', 'denied', 'error'];
        if (
          pending?.event !== 'host-request' ||
          pending.action !== event.action ||
          !allowedOutcomes.includes(event.outcome)
        )
          throw new Error('trace-unmatched-host-result');
        hostOutcome = event.outcome;
        pending = undefined;
        break;
      }
      case 'policy':
        if (
          policyChecks.has(event.check) ||
          (event.check === 'repair' && policyChecks.get('diagnosis') !== 'allow') ||
          (event.check === 'diagnosis' && stage === 'validate' && event.outcome !== 'deny') ||
          !policyStages[event.check]?.includes(stage) ||
          (event.check === 'diagnosis' && stage === 'validate'
            ? hostOutcome !== 'fail'
            : providerOutcome !== 'accepted')
        )
          throw new Error('trace-invalid-policy-check');
        policyChecks.set(event.check, event.outcome);
        break;
      case 'terminal':
        if (
          index !== events.length - 1 ||
          calls !== event.calls ||
          (event.outcome === 'approved-proposal') !== (stage === 'done') ||
          (event.outcome === 'approved-proposal') !== (event.reason === 'completed') ||
          (calls === 0 && event.outputBytes !== 0)
        )
          throw new Error('trace-invalid-terminal');
        break;
    }
  }
  return last;
}

// Schema parsing puts fields in canonical order. Only run identity and observed timing vary.
function normalized(events: TraceEvent[]): string {
  return JSON.stringify(events.map((event) => ({ ...event, runId: null, durationMs: null })));
}

/** Replays checked-in fixture evidence only. Expected evidence comes from an independent fixture,
 * never from the candidate trace. This checks consistency, not cryptographic authenticity. */
export function replayFixtureTrace(
  observed: { manifest: unknown; events: unknown },
  expected: { manifest: unknown; events: unknown },
): Pick<Terminal, 'outcome' | 'reason' | 'calls' | 'outputBytes'> {
  const actualManifest = traceManifestSchema.safeParse(observed.manifest);
  const expectedManifest = traceManifestSchema.safeParse(expected.manifest);
  if (!actualManifest.success || !expectedManifest.success)
    throw new Error('trace-invalid-manifest');
  const actual = actualManifest.data;
  const trusted = expectedManifest.data;
  if (
    actual.sourceRevision !== trusted.sourceRevision ||
    actual.datasetSha256 !== trusted.datasetSha256 ||
    actual.policyRevision !== trusted.policyRevision ||
    actual.promptManifestSha256 !== tracePromptManifestSha256 ||
    actual.promptManifestSha256 !== trusted.promptManifestSha256 ||
    actual.runnerSha256 !== trusted.runnerSha256 ||
    actual.rubricSha256 !== trusted.rubricSha256 ||
    role.options.some(
      (name) =>
        actual.schemaSha256ByRole[name] !== trusted.schemaSha256ByRole[name] ||
        actual.schemaSha256ByRole[name] !== roleSchemaFingerprint(name),
    )
  )
    throw new Error('trace-manifest-mismatch');
  const observedEvents = traceSchema.safeParse(observed.events);
  const expectedEvents = traceSchema.safeParse(expected.events);
  if (!observedEvents.success || !expectedEvents.success) throw new Error('trace-invalid-events');
  const terminal = validate(observedEvents.data, actual);
  validate(expectedEvents.data, trusted);
  if (normalized(observedEvents.data) !== normalized(expectedEvents.data))
    throw new Error('trace-fixture-mismatch');
  const { outcome, reason, calls, outputBytes } = terminal;
  return { outcome, reason, calls, outputBytes };
}
