import { createHash, randomUUID } from 'node:crypto';
import { z } from 'zod';

import {
  evidenceSchema,
  inputs,
  investigation,
  note,
  planSchema,
  proposalSchema,
} from './context/artifacts.ts';
import { createContextBoundary } from './context/provenance.ts';
import { snapshotProviderJson } from './context/provider-json.ts';

import {
  approvalDigest,
  artifactDigest,
  maxResponseBytes,
  permitsHostAction,
  permitsProposal,
  permitsProviderRole,
  permitsTransition,
  resolveBudget,
} from './guardrails/coordinator-policy.ts';
import type { BudgetOptions, Stage } from './guardrails/coordinator-policy.ts';
import {
  createTraceRecorder,
  safeStopReason,
  traceEventInputSchema,
} from './observability/events.ts';
import type { StopReason, TraceEvent } from './observability/events.ts';
import { getPrompt } from './prompts/registry.ts';

export { isAllowedProposalPath } from './guardrails/coordinator-policy.ts';

export { planSchema, proposalSchema } from './context/artifacts.ts';

const review = z.strictObject({
  verdict: z.enum(['accept', 'revise']),
  findings: z.array(note).max(12),
});
const schemas = {
  analyst: planSchema,
  engineer: proposalSchema,
  reviewer: review,
  investigator: investigation,
  maintainer: proposalSchema,
};

export type Role = keyof typeof schemas;

/** Binds actual runtime schema structure, not just its manually managed prompt label. */
function canonicalSchema(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(canonicalSchema);
  if (value !== null && typeof value === 'object') {
    return Object.fromEntries(
      Object.entries(value)
        .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
        .map(([key, item]) => [key, canonicalSchema(item)]),
    );
  }
  return value;
}

export function roleSchemaFingerprint(role: Role): string {
  return createHash('sha256')
    .update(JSON.stringify(canonicalSchema(z.toJSONSchema(schemas[role]))))
    .digest('hex');
}
export type Proposal = z.infer<typeof proposalSchema>;
type Evidence = { id: string; message: string };
type Input = { requirements: Array<{ id: string; text: string }>; existingEvidence?: Evidence[] };
export type AgentRequest = { role: Role; data: Readonly<Record<string, unknown>> };
export interface Provider {
  propose(request: AgentRequest, signal: AbortSignal): Promise<unknown>;
}
export type GateResult =
  | { status: 'pass' }
  | {
      status: 'fail';
      evidence: Evidence[];
      classification: 'test-defect' | 'product-defect' | 'environment' | 'unknown';
    };
export type Hooks = {
  approve: (
    request: { stage: 'plan' | 'merge'; digest: string; artifact: unknown },
    signal: AbortSignal,
  ) => Promise<{ approved: boolean; digest: string }>;
  // A trusted hook operating on proposals, never an agent-supplied shell command.
  validate: (artifact: Proposal, signal: AbortSignal) => Promise<GateResult>;
};
export type AuditEvent =
  | { stage: Stage; event: 'enter' | 'blocked' | 'proposal'; digest?: string }
  | { stage: Stage; event: 'provider-request'; role: Role; call: number }
  | { stage: Stage; event: 'provider-result'; role: Role; outcome: 'accepted' | 'rejected' };
type Result = (
  | { status: 'approved-proposal'; proposal: Proposal; audit: AuditEvent[] }
  | { status: 'stopped'; reason: string; audit: AuditEvent[] }
) & { readonly trace: readonly TraceEvent[] };

const gateResult = z.discriminatedUnion('status', [
  z.strictObject({ status: z.literal('pass') }),
  z.strictObject({
    status: z.literal('fail'),
    classification: investigation.shape.classification,
    evidence: evidenceSchema.min(1),
  }),
]);
const approval = z.strictObject({ approved: z.boolean(), digest: z.string() });

export async function coordinate(
  input: Input,
  provider: Provider,
  hooks: Hooks,
  options: BudgetOptions = {},
): Promise<Result> {
  const runId = randomUUID();
  const { admitContext, issueContext } = createContextBoundary(runId);
  const audit: AuditEvent[] = [{ stage: 'plan', event: 'enter' }];
  let stage: Stage = 'plan';
  let calls = 0;
  let outputBytes = 0;
  const trace = createTraceRecorder(runId);
  trace.record({ stage, event: 'enter' });
  const terminal = (reason: StopReason | 'completed') => {
    trace.record({
      stage,
      event: 'terminal',
      outcome: reason === 'completed' ? 'approved-proposal' : 'stopped',
      reason,
      calls,
      outputBytes,
    });
    return trace.snapshot();
  };
  const budget = resolveBudget(options);
  if (!budget) {
    audit.push({ stage, event: 'blocked' });
    return {
      status: 'stopped',
      reason: 'invalid-workflow-budget',
      audit,
      trace: terminal('invalid-workflow-budget'),
    };
  }
  const { timeoutMs, maxCalls, maxTotalOutputBytes } = budget;
  const abort = new AbortController();
  const deadlineAt = performance.now() + timeoutMs;
  // A timer cannot preempt synchronous host work or a blocked event loop.
  const assertWithinDeadline = (): void => {
    if (performance.now() >= deadlineAt) throw new Error('deadline-exceeded');
  };
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => {
      reject(new Error('deadline-exceeded'));
      abort.abort();
    }, timeoutMs);
  });
  // External callback errors must not impersonate a trusted workflow reason.
  const external = async <T>(callback: () => Promise<T>): Promise<T> => {
    try {
      return await callback();
    } catch {
      throw new Error('workflow-error');
    }
  };
  const advance = (next: Stage): void => {
    assertWithinDeadline();
    if (!permitsTransition(stage, next)) throw new Error('illegal-transition');
    stage = next;
    audit.push({ stage, event: 'enter' });
    trace.record({ stage, event: 'enter' });
  };
  const stop = (reason: StopReason): Result => {
    abort.abort();
    audit.push({ stage, event: 'blocked' });
    return { status: 'stopped', reason, audit, trace: terminal(reason) };
  };
  const invoke = async <T>(role: Role, schema: z.ZodType<T>, envelopes: unknown): Promise<T> => {
    if (!permitsProviderRole(stage, role)) throw new Error('unauthorized-provider-role');
    const data = admitContext(role, envelopes);
    if (calls >= maxCalls) throw new Error('call-budget-exceeded');
    const prompt = getPrompt(`coordinator.${role}`);
    const requestEvent = traceEventInputSchema.parse({
      stage,
      event: 'provider-request',
      role,
      call: calls + 1,
      promptId: prompt.id,
      promptRevision: prompt.revision,
      promptSha256: prompt.sha256,
      outputSchemaVersion: prompt.outputSchemaVersion,
      schemaSha256: roleSchemaFingerprint(role),
    });
    assertWithinDeadline();
    trace.record(requestEvent);
    calls += 1;
    audit.push({ stage, event: 'provider-request', role, call: calls });
    try {
      const raw = await Promise.race([
        external(() => provider.propose({ role, data }, abort.signal)),
        timeout,
      ]);
      const snapshot = snapshotProviderJson(
        raw,
        Math.min(maxResponseBytes, maxTotalOutputBytes - outputBytes),
      );
      if (snapshot.status === 'invalid') throw new Error('invalid-agent-output');
      outputBytes += snapshot.bytes;
      assertWithinDeadline();
      if (snapshot.status === 'over-budget') throw new Error('output-budget-exceeded');
      const parsed = (() => {
        try {
          return schema.safeParse(snapshot.value);
        } catch {
          throw new Error('invalid-agent-output');
        }
      })();
      assertWithinDeadline();
      if (!parsed.success) throw new Error('invalid-agent-output');
      audit.push({ stage, event: 'provider-result', role, outcome: 'accepted' });
      trace.record({ stage, event: 'provider-result', role, call: calls, outcome: 'accepted' });
      return parsed.data;
    } catch (error: unknown) {
      audit.push({ stage, event: 'provider-result', role, outcome: 'rejected' });
      trace.record({ stage, event: 'provider-result', role, call: calls, outcome: 'rejected' });
      assertWithinDeadline();
      throw error;
    }
  };
  const host = async <T>(
    action: 'approve-plan' | 'approve-merge' | 'validate-proposal',
    prepare: () => () => Promise<T>,
    outcome: (result: T) => 'approved' | 'denied' | 'pass' | 'fail',
  ): Promise<T> => {
    if (!permitsHostAction(stage, action)) throw new Error('unauthorized-host-action');
    assertWithinDeadline();
    const run = prepare();
    assertWithinDeadline();
    trace.record({ stage, event: 'host-request', action });
    try {
      const result = await run();
      assertWithinDeadline();
      trace.record({ stage, event: 'host-result', action, outcome: outcome(result) });
      return result;
    } catch (error: unknown) {
      trace.record({ stage, event: 'host-result', action, outcome: 'error' });
      assertWithinDeadline();
      throw error;
    }
  };
  const approved = (step: 'plan' | 'merge', artifact: unknown): Promise<boolean> =>
    host(
      `approve-${step}`,
      () => {
        const hash = approvalDigest(runId, step, artifact);
        const request = { stage: step, digest: hash, artifact: structuredClone(artifact) };
        return async () => {
          const response = approval.safeParse(
            await Promise.race([external(() => hooks.approve(request, abort.signal)), timeout]),
          );
          return response.success && response.data.approved && response.data.digest === hash;
        };
      },
      (result) => (result ? 'approved' : 'denied'),
    );
  const policy = (
    check: 'grounding' | 'proposal' | 'diagnosis' | 'repair' | 'review',
    allowed: boolean,
  ): boolean => {
    trace.record({ stage, event: 'policy', check, outcome: allowed ? 'allow' : 'deny' });
    return allowed;
  };
  try {
    const context = inputs.parse(input);
    const requirementSet = new Set(context.requirements.map((requirement) => requirement.id));
    if (requirementSet.size !== context.requirements.length)
      return stop('duplicate-requirement-ids');
    const proposedPlan = await invoke('analyst', schemas.analyst, [
      issueContext('analyst', 'requirements', context.requirements),
    ]);
    const ids = new Set(proposedPlan.risks.map((risk) => risk.id));
    if (
      !policy(
        'grounding',
        ids.size === proposedPlan.risks.length &&
          proposedPlan.risks.every((risk) => requirementSet.has(risk.requirement)),
      )
    ) {
      return stop('ungrounded-risk-plan');
    }
    advance('plan-approval');
    if (!(await approved('plan', proposedPlan))) return stop('plan-not-approved');
    advance('propose');
    let candidate = await invoke('engineer', schemas.engineer, [
      issueContext('engineer', 'plan', proposedPlan),
    ]);
    if (!policy('proposal', permitsProposal(candidate, 'engineer', ids)))
      return stop('forbidden-proposal');
    audit.push({ stage, event: 'proposal', digest: artifactDigest(candidate) });
    advance('validate');
    const validate = (artifact: Proposal): Promise<GateResult> =>
      host(
        'validate-proposal',
        () => {
          const candidate = structuredClone(artifact);
          return async () =>
            gateResult.parse(
              await Promise.race([
                external(() => hooks.validate(candidate, abort.signal)),
                timeout,
              ]),
            );
        },
        (result) => result.status,
      );
    let gate = await validate(candidate);
    if (gate.status === 'fail') {
      const evidenceIds = new Set(gate.evidence.map((item) => item.id));
      if (evidenceIds.size !== gate.evidence.length) {
        policy('diagnosis', false);
        return stop('unsupported-diagnosis');
      }
      advance('investigate');
      const finding = await invoke('investigator', schemas.investigator, [
        issueContext('investigator', 'evidence', gate.evidence),
      ]);
      if (
        !policy(
          'diagnosis',
          finding.evidenceIds.length > 0 &&
            new Set(finding.evidenceIds).size === finding.evidenceIds.length &&
            finding.evidenceIds.every((id) => evidenceIds.has(id)),
        )
      )
        return stop('unsupported-diagnosis');
      if (
        !policy(
          'repair',
          gate.classification === 'test-defect' &&
            finding.classification === 'test-defect' &&
            finding.confidence === 'confirmed',
        )
      )
        return stop('repair-not-authorized');
      advance('repair');
      candidate = await invoke('maintainer', schemas.maintainer, [
        issueContext('maintainer', 'proposal', candidate),
        issueContext('maintainer', 'finding', finding),
        issueContext('maintainer', 'plan', proposedPlan),
      ]);
      if (!policy('proposal', permitsProposal(candidate, 'maintainer', ids)))
        return stop('forbidden-proposal');
      audit.push({ stage, event: 'proposal', digest: artifactDigest(candidate) });
      advance('validate');
      gate = await validate(candidate);
      if (gate.status === 'fail') return stop('repair-did-not-pass');
    }
    advance('review');
    const verdict = await invoke('reviewer', schemas.reviewer, [
      issueContext('reviewer', 'proposal', candidate),
      issueContext('reviewer', 'plan', proposedPlan),
    ]);
    if (!policy('review', verdict.verdict === 'accept' && verdict.findings.length === 0))
      return stop('review-not-approved');
    advance('merge-approval');
    if (!(await approved('merge', candidate))) return stop('merge-not-approved');
    advance('done');
    return {
      status: 'approved-proposal',
      proposal: candidate,
      audit,
      trace: terminal('completed'),
    };
  } catch (error: unknown) {
    return stop(safeStopReason(error));
  } finally {
    if (timer) clearTimeout(timer);
  }
}
