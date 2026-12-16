import { randomUUID } from 'node:crypto';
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
type Result =
  | { status: 'approved-proposal'; proposal: Proposal; audit: AuditEvent[] }
  | { status: 'stopped'; reason: string; audit: AuditEvent[] };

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
  const budget = resolveBudget(options);
  if (!budget) {
    audit.push({ stage, event: 'blocked' });
    return { status: 'stopped', reason: 'invalid-workflow-budget', audit };
  }
  const { timeoutMs, maxCalls, maxTotalOutputBytes } = budget;
  const abort = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => {
      abort.abort();
      reject(new Error('deadline-exceeded'));
    }, timeoutMs);
  });
  const advance = (next: Stage): void => {
    if (!permitsTransition(stage, next)) throw new Error('illegal-transition');
    stage = next;
    audit.push({ stage, event: 'enter' });
  };
  const stop = (reason: string): Result => {
    abort.abort();
    audit.push({ stage, event: 'blocked' });
    return { status: 'stopped', reason, audit };
  };
  const invoke = async <T>(role: Role, schema: z.ZodType<T>, envelopes: unknown): Promise<T> => {
    if (!permitsProviderRole(stage, role)) throw new Error('unauthorized-provider-role');
    const data = admitContext(role, envelopes);
    if (++calls > maxCalls) throw new Error('call-budget-exceeded');
    audit.push({ stage, event: 'provider-request', role, call: calls });
    try {
      const raw = await Promise.race([provider.propose({ role, data }, abort.signal), timeout]);
      const rawBytes = Buffer.byteLength(JSON.stringify(raw) ?? '', 'utf8');
      outputBytes += rawBytes;
      if (rawBytes > maxResponseBytes || outputBytes > maxTotalOutputBytes)
        throw new Error('output-budget-exceeded');
      const parsed = schema.safeParse(raw);
      if (!parsed.success) throw new Error('invalid-agent-output');
      audit.push({ stage, event: 'provider-result', role, outcome: 'accepted' });
      return parsed.data;
    } catch (error: unknown) {
      audit.push({ stage, event: 'provider-result', role, outcome: 'rejected' });
      throw error;
    }
  };
  const approved = async (step: 'plan' | 'merge', artifact: unknown): Promise<boolean> => {
    if (!permitsHostAction(stage, `approve-${step}`)) throw new Error('unauthorized-host-action');
    const hash = approvalDigest(runId, step, artifact);
    const response = approval.safeParse(
      await Promise.race([
        hooks.approve(
          { stage: step, digest: hash, artifact: structuredClone(artifact) },
          abort.signal,
        ),
        timeout,
      ]),
    );
    return response.success && response.data.approved && response.data.digest === hash;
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
      ids.size !== proposedPlan.risks.length ||
      proposedPlan.risks.some((risk) => !requirementSet.has(risk.requirement))
    ) {
      return stop('ungrounded-risk-plan');
    }
    advance('plan-approval');
    if (!(await approved('plan', proposedPlan))) return stop('plan-not-approved');
    advance('propose');
    let candidate = await invoke('engineer', schemas.engineer, [
      issueContext('engineer', 'plan', proposedPlan),
    ]);
    if (!permitsProposal(candidate, 'engineer', ids)) return stop('forbidden-proposal');
    audit.push({ stage, event: 'proposal', digest: artifactDigest(candidate) });
    advance('validate');
    const validate = async (artifact: Proposal): Promise<GateResult> => {
      if (!permitsHostAction(stage, 'validate-proposal'))
        throw new Error('unauthorized-host-action');
      return gateResult.parse(
        await Promise.race([hooks.validate(structuredClone(artifact), abort.signal), timeout]),
      );
    };
    let gate = await validate(candidate);
    if (gate.status === 'fail') {
      const evidenceIds = new Set(gate.evidence.map((item) => item.id));
      if (evidenceIds.size !== gate.evidence.length) return stop('unsupported-diagnosis');
      advance('investigate');
      const finding = await invoke('investigator', schemas.investigator, [
        issueContext('investigator', 'evidence', gate.evidence),
      ]);
      if (
        finding.evidenceIds.length === 0 ||
        new Set(finding.evidenceIds).size !== finding.evidenceIds.length ||
        finding.evidenceIds.some((id) => !evidenceIds.has(id))
      )
        return stop('unsupported-diagnosis');
      if (
        gate.classification !== 'test-defect' ||
        finding.classification !== 'test-defect' ||
        finding.confidence !== 'confirmed'
      )
        return stop('repair-not-authorized');
      advance('repair');
      candidate = await invoke('maintainer', schemas.maintainer, [
        issueContext('maintainer', 'proposal', candidate),
        issueContext('maintainer', 'finding', finding),
        issueContext('maintainer', 'plan', proposedPlan),
      ]);
      if (!permitsProposal(candidate, 'maintainer', ids)) return stop('forbidden-proposal');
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
    if (verdict.verdict !== 'accept' || verdict.findings.length > 0)
      return stop('review-not-approved');
    advance('merge-approval');
    if (!(await approved('merge', candidate))) return stop('merge-not-approved');
    advance('done');
    return { status: 'approved-proposal', proposal: candidate, audit };
  } catch (error: unknown) {
    const safeErrors = [
      'illegal-transition',
      'deadline-exceeded',
      'call-budget-exceeded',
      'output-budget-exceeded',
      'invalid-agent-output',
      'invalid-agent-context',
      'unauthorized-provider-role',
      'unauthorized-host-action',
    ];
    return stop(
      error instanceof Error && safeErrors.includes(error.message)
        ? error.message
        : 'workflow-error',
    );
  } finally {
    if (timer) clearTimeout(timer);
  }
}
