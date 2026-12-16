import { createHash } from 'node:crypto';

const transitions = {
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
} as const;

export type Stage = keyof typeof transitions;
export const coordinatorPolicyRevision = 'coordinator-v1';
export const maxResponseBytes = 96_000;

function isStage(stage: string): stage is Stage {
  return Object.hasOwn(transitions, stage);
}

export function permitsTransition(from: string, to: string): boolean {
  if (!isStage(from)) return false;
  const targets: readonly string[] = transitions[from];
  return targets.includes(to);
}

export function permitsProviderRole(stage: string, role: string): boolean {
  switch (stage) {
    case 'plan':
      return role === 'analyst';
    case 'propose':
      return role === 'engineer';
    case 'investigate':
      return role === 'investigator';
    case 'repair':
      return role === 'maintainer';
    case 'review':
      return role === 'reviewer';
    default:
      return false;
  }
}

export function permitsHostAction(stage: string, action: string): boolean {
  switch (stage) {
    case 'plan-approval':
      return action === 'approve-plan';
    case 'validate':
      return action === 'validate-proposal';
    case 'merge-approval':
      return action === 'approve-merge';
    default:
      return false;
  }
}

export const artifactDigest = (value: unknown): string =>
  createHash('sha256').update(JSON.stringify(value)).digest('hex');

export function approvalDigest(
  runId: string,
  step: 'plan' | 'merge',
  artifact: unknown,
  policyRevision = coordinatorPolicyRevision,
): string {
  return artifactDigest({ policyRevision, runId, step, artifact });
}

export function isAllowedProposalPath(path: string, role: string): boolean {
  if (role !== 'engineer' && role !== 'maintainer') return false;
  if (!/^[a-z0-9]/u.test(path) || /[^a-z0-9./-]/u.test(path)) return false;
  if (path.split('/').some((part) => !part || part.startsWith('.'))) return false;

  if (/^tests\/(api|ui|journeys)\/[a-z0-9./-]+\.spec\.ts$/u.test(path)) return true;
  return role === 'engineer'
    ? /^src\/fixtures\/[a-z0-9./-]+\.fixture\.ts$/u.test(path)
    : /^src\/(core|fixtures|data)\/[a-z0-9./-]+\.ts$/u.test(path);
}

export function permitsProposal(
  candidate: Readonly<{ edits: readonly { path: string }[]; riskIds: readonly string[] }>,
  role: string,
  approvedRiskIds: ReadonlySet<string>,
): boolean {
  return (
    candidate.edits.length > 0 &&
    candidate.riskIds.length > 0 &&
    candidate.edits.every(({ path }) => isAllowedProposalPath(path, role)) &&
    new Set(candidate.edits.map(({ path }) => path)).size === candidate.edits.length &&
    new Set(candidate.riskIds).size === candidate.riskIds.length &&
    candidate.riskIds.every((id) => approvedRiskIds.has(id))
  );
}

export type BudgetOptions = {
  timeoutMs?: number;
  maxCalls?: number;
  maxTotalOutputBytes?: number;
};

export function resolveBudget(options: BudgetOptions): Required<BudgetOptions> | null {
  const requested = {
    timeoutMs: options.timeoutMs ?? 25_000,
    maxCalls: options.maxCalls ?? 5,
    maxTotalOutputBytes: options.maxTotalOutputBytes ?? 192_000,
  };
  if (Object.values(requested).some((n) => !Number.isSafeInteger(n) || n < 1)) return null;
  return {
    timeoutMs: Math.min(requested.timeoutMs, 60_000),
    maxCalls: Math.min(requested.maxCalls, 5),
    maxTotalOutputBytes: Math.min(requested.maxTotalOutputBytes, 192_000),
  };
}
