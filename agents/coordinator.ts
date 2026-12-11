import { createHash, randomUUID } from 'node:crypto';
import { z } from 'zod';

const note = z.string().trim().min(1).max(500);
const riskId = z.string().regex(/^R-[1-9]\d*$/);
const requirementId = z.string().regex(/^REQ-[A-Z0-9-]+$/);

export const planSchema = z.strictObject({
  risks: z
    .array(z.strictObject({ id: riskId, requirement: requirementId, claim: note }))
    .min(1)
    .max(12),
  questions: z.array(note).max(12),
});
export const proposalSchema = z.strictObject({
  edits: z
    .array(z.strictObject({ path: z.string().max(180), content: z.string().min(1).max(24_000) }))
    .min(1)
    .max(8),
  riskIds: z.array(riskId).min(1).max(12),
});
const review = z.strictObject({
  verdict: z.enum(['accept', 'revise']),
  findings: z.array(note).max(12),
});
const investigation = z.strictObject({
  classification: z.enum(['test-defect', 'product-defect', 'environment', 'unknown']),
  evidenceIds: z.array(z.string().regex(/^E-[1-9]\d*$/)).max(12),
  confidence: z.enum(['confirmed', 'tentative', 'insufficient']),
  rationale: note,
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
type Stage =
  | 'plan'
  | 'plan-approval'
  | 'propose'
  | 'validate'
  | 'investigate'
  | 'repair'
  | 'review'
  | 'merge-approval'
  | 'done'
  | 'stopped';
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

const transitions: Record<Stage, readonly Stage[]> = {
  plan: ['plan-approval'],
  'plan-approval': ['propose'],
  propose: ['validate'],
  validate: ['review', 'investigate'],
  investigate: ['repair'],
  repair: ['validate'],
  review: ['merge-approval'],
  'merge-approval': ['done'],
  done: [],
  stopped: [],
};

const digest = (value: unknown): string =>
  createHash('sha256').update(JSON.stringify(value)).digest('hex');

export const isAllowedProposalPath = (path: string, role: 'engineer' | 'maintainer'): boolean => {
  if (
    !/^[a-z0-9][a-z0-9./-]*$/.test(path) ||
    path.split('/').some((part) => !part || part.startsWith('.'))
  )
    return false;
  if (/^tests\/(api|ui|journeys)\/[a-z0-9./-]+\.spec\.ts$/.test(path)) return true;
  return role === 'engineer'
    ? /^src\/fixtures\/[a-z0-9./-]+\.fixture\.ts$/.test(path)
    : /^src\/(core|fixtures|data)\/[a-z0-9./-]+\.ts$/.test(path);
};

const inputs = z.strictObject({
  requirements: z
    .array(z.strictObject({ id: requirementId, text: z.string().min(1).max(2500) }))
    .min(1)
    .max(12),
  existingEvidence: z
    .array(z.strictObject({ id: z.string().regex(/^E-[1-9]\d*$/), message: note }))
    .max(12)
    .optional(),
});
const gateResult = z.discriminatedUnion('status', [
  z.strictObject({ status: z.literal('pass') }),
  z.strictObject({
    status: z.literal('fail'),
    classification: investigation.shape.classification,
    evidence: z
      .array(z.strictObject({ id: z.string().regex(/^E-[1-9]\d*$/), message: note }))
      .min(1)
      .max(12),
  }),
]);
const approval = z.strictObject({ approved: z.boolean(), digest: z.string() });

export async function coordinate(
  input: Input,
  provider: Provider,
  hooks: Hooks,
  options: { timeoutMs?: number; maxCalls?: number; maxTotalOutputBytes?: number } = {},
): Promise<Result> {
  const runId = randomUUID();
  const audit: AuditEvent[] = [{ stage: 'plan', event: 'enter' }];
  let stage: Stage = 'plan';
  let calls = 0;
  let outputBytes = 0;
  const timeoutMs = Math.min(options.timeoutMs ?? 25_000, 60_000);
  const maxCalls = Math.min(options.maxCalls ?? 5, 5);
  const maxTotalOutputBytes = Math.min(options.maxTotalOutputBytes ?? 192_000, 192_000);
  const abort = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => {
      abort.abort();
      reject(new Error('deadline-exceeded'));
    }, timeoutMs);
  });
  const advance = (next: Stage): void => {
    if (!transitions[stage].includes(next)) throw new Error('illegal-transition');
    stage = next;
    audit.push({ stage, event: 'enter' });
  };
  const stop = (reason: string): Result => {
    abort.abort();
    audit.push({ stage, event: 'blocked' });
    return { status: 'stopped', reason, audit };
  };
  const invoke = async <T>(
    role: Role,
    schema: z.ZodType<T>,
    data: AgentRequest['data'],
  ): Promise<T> => {
    if (++calls > maxCalls) throw new Error('call-budget-exceeded');
    audit.push({ stage, event: 'provider-request', role, call: calls });
    try {
      const raw = await Promise.race([
        provider.propose({ role, data: structuredClone(data) }, abort.signal),
        timeout,
      ]);
      const rawBytes = Buffer.byteLength(JSON.stringify(raw) ?? '', 'utf8');
      outputBytes += rawBytes;
      if (rawBytes > 96_000 || outputBytes > maxTotalOutputBytes)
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
    const hash = digest({ runId, step, artifact });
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
    if ([timeoutMs, maxCalls, maxTotalOutputBytes].some((n) => !Number.isSafeInteger(n) || n < 1))
      return stop('invalid-workflow-budget');
    const context = inputs.parse(input);
    const requirementSet = new Set(context.requirements.map((requirement) => requirement.id));
    if (requirementSet.size !== context.requirements.length)
      return stop('duplicate-requirement-ids');
    const proposedPlan = await invoke('analyst', schemas.analyst, {
      context: { requirements: context.requirements },
    });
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
    const checkProposal = (candidate: Proposal, role: 'engineer' | 'maintainer'): boolean =>
      candidate.edits.every((edit) => isAllowedProposalPath(edit.path, role)) &&
      new Set(candidate.edits.map((edit) => edit.path)).size === candidate.edits.length &&
      new Set(candidate.riskIds).size === candidate.riskIds.length &&
      candidate.riskIds.every((id) => ids.has(id));
    let candidate = await invoke('engineer', schemas.engineer, { plan: proposedPlan });
    if (!checkProposal(candidate, 'engineer')) return stop('forbidden-proposal');
    audit.push({ stage, event: 'proposal', digest: digest(candidate) });
    advance('validate');
    const validate = async (artifact: Proposal): Promise<GateResult> =>
      gateResult.parse(
        await Promise.race([hooks.validate(structuredClone(artifact), abort.signal), timeout]),
      );
    let gate = await validate(candidate);
    if (gate.status === 'fail') {
      advance('investigate');
      const finding = await invoke('investigator', schemas.investigator, {
        evidence: gate.evidence,
      });
      const evidenceIds = new Set(gate.evidence.map((item) => item.id));
      if (
        finding.evidenceIds.length === 0 ||
        new Set(finding.evidenceIds).size !== finding.evidenceIds.length ||
        evidenceIds.size !== gate.evidence.length ||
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
      candidate = await invoke('maintainer', schemas.maintainer, {
        proposal: candidate,
        finding,
        plan: proposedPlan,
      });
      if (!checkProposal(candidate, 'maintainer')) return stop('forbidden-proposal');
      audit.push({ stage, event: 'proposal', digest: digest(candidate) });
      advance('validate');
      gate = await validate(candidate);
      if (gate.status === 'fail') return stop('repair-did-not-pass');
    }
    advance('review');
    const verdict = await invoke('reviewer', schemas.reviewer, {
      proposal: candidate,
      plan: proposedPlan,
    });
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
