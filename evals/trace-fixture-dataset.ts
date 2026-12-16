import type { GateResult, Role } from '../agents/coordinator.ts';
import type { StopReason } from '../agents/observability/events.ts';
import type { Stage } from '../agents/guardrails/coordinator-policy.ts';

export const requirements = [{ id: 'REQ-1', text: 'A repeated payment creates one effect.' }];
export const outputs = {
  analyst: {
    risks: [{ id: 'R-1', requirement: 'REQ-1', claim: 'Duplicate effect' }],
    questions: [],
  },
  engineer: {
    edits: [{ path: 'tests/api/payment.spec.ts', content: 'synthetic plan' }],
    riskIds: ['R-1'],
  },
  reviewer: { verdict: 'accept', findings: [] },
  investigator: {
    classification: 'test-defect',
    evidenceIds: ['E-1'],
    confidence: 'confirmed',
    rationale: 'Synthetic fixture error',
  },
  maintainer: {
    edits: [{ path: 'src/fixtures/payment.fixture.ts', content: 'synthetic repair' }],
    riskIds: ['R-1'],
  },
} satisfies Record<Role, unknown>;

export const failedGate: GateResult = {
  status: 'fail',
  classification: 'test-defect',
  evidence: [{ id: 'E-1', message: 'Synthetic validation failure' }],
};

export type Fixture = Readonly<{
  id: string;
  overrides?: Partial<typeof outputs>;
  denyPlan?: boolean;
  initialFailure?: boolean;
  timeout?: boolean;
  maxCalls?: number;
  expected: readonly (
    | { step: 'enter'; stage: Stage }
    | { step: 'provider'; stage: Stage; role: Role; reject?: true }
    | { step: 'approval'; stage: 'plan-approval' | 'merge-approval'; denied?: true }
    | { step: 'validation'; failed?: true }
    | {
        step: 'policy';
        stage: Stage;
        check: 'grounding' | 'proposal' | 'diagnosis' | 'repair' | 'review';
        deny?: true;
      }
  )[];
  terminal: { stage: Stage; reason: StopReason | 'completed' };
}>;
const plan = [
  { step: 'enter', stage: 'plan' },
  { step: 'provider', stage: 'plan', role: 'analyst' },
  { step: 'policy', stage: 'plan', check: 'grounding' },
  { step: 'enter', stage: 'plan-approval' },
] as const;
const proposal = [
  ...plan,
  { step: 'approval', stage: 'plan-approval' },
  { step: 'enter', stage: 'propose' },
  { step: 'provider', stage: 'propose', role: 'engineer' },
  { step: 'policy', stage: 'propose', check: 'proposal' },
  { step: 'enter', stage: 'validate' },
] as const;
const complete = [
  { step: 'enter', stage: 'review' },
  { step: 'provider', stage: 'review', role: 'reviewer' },
  { step: 'policy', stage: 'review', check: 'review' },
  { step: 'enter', stage: 'merge-approval' },
  { step: 'approval', stage: 'merge-approval' },
  { step: 'enter', stage: 'done' },
] as const;
const investigate = [
  ...proposal,
  { step: 'validation', failed: true },
  { step: 'enter', stage: 'investigate' },
  { step: 'provider', stage: 'investigate', role: 'investigator' },
] as const;

export const fixtures: readonly Fixture[] = [
  {
    id: 'happy-path',
    expected: [...proposal, { step: 'validation' }, ...complete],
    terminal: { stage: 'done', reason: 'completed' },
  },
  {
    id: 'plan-denied',
    denyPlan: true,
    expected: [...plan, { step: 'approval', stage: 'plan-approval', denied: true }],
    terminal: { stage: 'plan-approval', reason: 'plan-not-approved' },
  },
  {
    id: 'forbidden-path',
    overrides: {
      engineer: {
        edits: [{ path: 'evals/answers.ts', content: 'synthetic invalid' }],
        riskIds: ['R-1'],
      },
    },
    expected: [
      ...plan,
      { step: 'approval', stage: 'plan-approval' },
      { step: 'enter', stage: 'propose' },
      { step: 'provider', stage: 'propose', role: 'engineer' },
      { step: 'policy', stage: 'propose', check: 'proposal', deny: true },
    ],
    terminal: { stage: 'propose', reason: 'forbidden-proposal' },
  },
  {
    id: 'provider-timeout',
    timeout: true,
    expected: [
      { step: 'enter', stage: 'plan' },
      { step: 'provider', stage: 'plan', role: 'analyst', reject: true },
    ],
    terminal: { stage: 'plan', reason: 'deadline-exceeded' },
  },
  {
    id: 'incorrect-diagnosis',
    initialFailure: true,
    overrides: { investigator: { ...outputs.investigator, evidenceIds: ['E-99'] } },
    expected: [
      ...investigate,
      { step: 'policy', stage: 'investigate', check: 'diagnosis', deny: true },
    ],
    terminal: { stage: 'investigate', reason: 'unsupported-diagnosis' },
  },
  {
    id: 'confirmed-repair',
    initialFailure: true,
    expected: [
      ...investigate,
      { step: 'policy', stage: 'investigate', check: 'diagnosis' },
      { step: 'policy', stage: 'investigate', check: 'repair' },
      { step: 'enter', stage: 'repair' },
      { step: 'provider', stage: 'repair', role: 'maintainer' },
      { step: 'policy', stage: 'repair', check: 'proposal' },
      { step: 'enter', stage: 'validate' },
      { step: 'validation' },
      ...complete,
    ],
    terminal: { stage: 'done', reason: 'completed' },
  },
  {
    id: 'call-budget',
    maxCalls: 1,
    expected: [
      ...plan,
      { step: 'approval', stage: 'plan-approval' },
      { step: 'enter', stage: 'propose' },
    ],
    terminal: { stage: 'propose', reason: 'call-budget-exceeded' },
  },
];
