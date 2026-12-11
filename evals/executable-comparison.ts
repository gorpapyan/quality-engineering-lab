import { performance } from 'node:perf_hooks';
import { z } from 'zod';
import { declarativePlanSchema } from './executable-plan.ts';
import type { DeclarativePlan, DeclarativeStep, DefectName } from './executable-plan.ts';
import { scoreTestEvidence } from './quality-score.ts';
import type { Outcome } from './quality-score.ts';

export type ExecutionArm = 'single' | 'role-separated';
export type ExecutableRequest = {
  role: 'baseline' | 'analyst' | 'planner' | 'reviewer';
  requirement: { id: string; text: string };
  analysis?: { requirementId: string; risk: string };
  plan?: DeclarativePlan;
};
export type ExecutableProvider = {
  mode: 'scripted' | 'injected';
  modelId: string;
  propose(request: ExecutableRequest, signal: AbortSignal): Promise<unknown>;
};
export type ExecutionRunner = (
  plan: DeclarativePlan,
  defect: DefectName | undefined,
  signal: AbortSignal,
) => Promise<Outcome>;

type Case = {
  requirement: ExecutableRequest['requirement'];
  rubric: {
    defect: DefectName;
    expectedFailureId: 'replay-id' | 'payment-effects' | 'order-status';
    actions: DeclarativeStep[];
  };
};

// The provider sees requirement text only. Defect selection and assertion attribution stay host-side.
const cases: Case[] = [
  {
    requirement: {
      id: 'ORD-1',
      text: 'A replay of the same order request must return the original order ID.',
    },
    rubric: {
      defect: 'order-replay-creates-duplicate',
      expectedFailureId: 'replay-id',
      actions: [
        { action: 'create-order' },
        { action: 'replay-order' },
        { action: 'assert-replay-id' },
      ],
    },
  },
  {
    requirement: {
      id: 'PAY-1',
      text: 'Replaying the same successful payment notification creates exactly one payment effect in the order.',
    },
    rubric: {
      defect: 'duplicate-payment-effect',
      expectedFailureId: 'payment-effects',
      actions: [
        { action: 'create-order' },
        { action: 'deliver-payment', status: 'paid' },
        { action: 'replay-payment' },
        { action: 'read-order' },
        { action: 'assert-payment-effects', expected: 1 },
      ],
    },
  },
  {
    requirement: {
      id: 'PAY-2',
      text: 'A failed payment notification puts the order in the terminal failed state.',
    },
    rubric: {
      defect: 'pending-after-failed-payment',
      expectedFailureId: 'order-status',
      actions: [
        { action: 'create-order' },
        { action: 'deliver-payment', status: 'failed' },
        { action: 'read-order' },
        { action: 'assert-status', expected: 'failed' },
      ],
    },
  },
];

const analysisSchema = z.strictObject({
  requirementId: z.string(),
  risk: z.string().trim().min(1).max(500),
});
const reviewSchema = z.strictObject({ accepted: z.boolean() });
const outcomeSchema = z.discriminatedUnion('status', [
  z.strictObject({ status: z.literal('passed') }),
  z.strictObject({ status: z.literal('skipped') }),
  z.strictObject({
    status: z.literal('failed'),
    observedFailureId: z
      .enum(['replay-id', 'payment-effects', 'order-status', 'db-payment'])
      .optional(),
  }),
]);
const limitsSchema = z.strictObject({
  deadlineMs: z.int().positive().max(180_000),
  providerCalls: z.int().min(1).max(3),
  outputBytes: z.int().positive().max(64_000),
});
type Limits = z.infer<typeof limitsSchema>;
const defaults: Limits = { deadlineMs: 60_000, providerCalls: 3, outputBytes: 16_000 };

export type ExecutionRow = {
  taskId: string;
  arm: ExecutionArm;
  candidate: 'valid' | 'rejected' | 'not-produced';
  knownGood: Outcome | null;
  repetitions: Outcome[];
  seededDefect: Outcome | null;
  passed: boolean;
  preciseDetection: boolean;
  note: string | null;
  elapsedMs: number;
  providerCalls: number;
  runnerCalls: number;
};
type ExecutionAggregate = {
  arm: ExecutionArm;
  tasks: number;
  validCandidates: number;
  fullyPassed: number;
  preciseDetections: number;
  providerCalls: number;
  runnerCalls: number;
};
export type ExecutableReport = {
  mode: ExecutableProvider['mode'];
  modelId: string;
  dataset: 'executable-lab-v1';
  limits: Limits;
  rows: ExecutionRow[];
  aggregate: ExecutionAggregate[];
};

function containsRequiredActions(plan: DeclarativePlan, required: DeclarativeStep[]): boolean {
  let cursor = 0;
  for (const action of plan.steps) {
    const target = required[cursor];
    if (target && JSON.stringify(action) === JSON.stringify(target)) cursor += 1;
  }
  return cursor === required.length;
}

async function runArm(
  arm: ExecutionArm,
  task: Case,
  provider: ExecutableProvider,
  runner: ExecutionRunner,
  limits: Limits,
): Promise<ExecutionRow> {
  const start = performance.now();
  const control = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => {
      control.abort();
      reject(new Error('deadline'));
    }, limits.deadlineMs);
  });
  const row: ExecutionRow = {
    taskId: task.requirement.id,
    arm,
    candidate: 'not-produced',
    knownGood: null,
    repetitions: [],
    seededDefect: null,
    passed: false,
    preciseDetection: false,
    note: null,
    elapsedMs: 0,
    providerCalls: 0,
    runnerCalls: 0,
  };

  let outputBytes = 0;
  const invoke = async (request: Omit<ExecutableRequest, 'requirement'>): Promise<unknown> => {
    if (row.providerCalls >= limits.providerCalls) throw new Error('provider-call-budget');
    row.providerCalls += 1;
    const result = await Promise.race([
      provider.propose(
        structuredClone({ requirement: task.requirement, ...request }),
        control.signal,
      ),
      timeout,
    ]);
    outputBytes += Buffer.byteLength(JSON.stringify(result) ?? '', 'utf8');
    if (outputBytes > limits.outputBytes) throw new Error('provider-output-budget');
    return result;
  };
  try {
    let analysis: z.infer<typeof analysisSchema> | undefined;
    if (arm === 'role-separated') {
      const analyzed = analysisSchema.safeParse(await invoke({ role: 'analyst' }));
      if (!analyzed.success || analyzed.data.requirementId !== task.requirement.id) {
        row.candidate = 'rejected';
        row.note = 'ungrounded-analysis';
        return row;
      }
      analysis = analyzed.data;
    }
    const raw = await invoke(analysis ? { role: 'planner', analysis } : { role: 'baseline' });
    const parsed = declarativePlanSchema.safeParse(raw);
    if (!parsed.success || !containsRequiredActions(parsed.data, task.rubric.actions)) {
      row.candidate = 'rejected';
      row.note = parsed.success ? 'required-behavior-missing' : 'invalid-plan';
      return row;
    }
    const plan = parsed.data;
    if (arm === 'role-separated') {
      const reviewed = reviewSchema.safeParse(await invoke({ role: 'reviewer', plan }));
      if (!reviewed.success || !reviewed.data.accepted) {
        row.candidate = 'rejected';
        row.note = 'candidate-not-reviewed';
        return row;
      }
    }
    row.candidate = 'valid';
    const run = async (defect?: DefectName): Promise<Outcome> => {
      row.runnerCalls += 1;
      const outcome = outcomeSchema.safeParse(
        await Promise.race([runner(structuredClone(plan), defect, control.signal), timeout]),
      );
      if (!outcome.success) throw new Error('invalid-runner-outcome');
      if (outcome.data.status !== 'failed') return outcome.data;
      return outcome.data.observedFailureId === undefined
        ? { status: 'failed' }
        : { status: 'failed', observedFailureId: outcome.data.observedFailureId };
    };

    row.knownGood = await run();
    row.repetitions.push(await run(), await run());
    row.seededDefect = await run(task.rubric.defect);
    const score = scoreTestEvidence({
      knownGood: row.knownGood,
      repetitions: row.repetitions,
      seededDefect: row.seededDefect,
      expectedFailureId: task.rubric.expectedFailureId,
    });
    row.passed = score.accepted;
    row.preciseDetection = score.correct && score.defectDetected;
    if (!row.passed) row.note = 'execution-evidence-incomplete';
    return row;
  } catch (error: unknown) {
    const allowed = [
      'deadline',
      'provider-call-budget',
      'provider-output-budget',
      'invalid-runner-outcome',
    ];
    row.note =
      error instanceof Error && allowed.includes(error.message) ? error.message : 'execution-error';
    return row;
  } finally {
    if (timer !== undefined) clearTimeout(timer);
    control.abort();
    row.elapsedMs = Math.round(performance.now() - start);
  }
}

function aggregate(arm: ExecutionArm, rows: ExecutionRow[]): ExecutionAggregate {
  const matching = rows.filter((row) => row.arm === arm);
  const sum = (read: (row: ExecutionRow) => number): number =>
    matching.reduce((total, row) => total + read(row), 0);
  return {
    arm,
    tasks: matching.length,
    validCandidates: sum((row) => Number(row.candidate === 'valid')),
    fullyPassed: sum((row) => Number(row.passed)),
    preciseDetections: sum((row) => Number(row.preciseDetection)),
    providerCalls: sum((row) => row.providerCalls),
    runnerCalls: sum((row) => row.runnerCalls),
  };
}

export async function runExecutionComparison(
  provider: ExecutableProvider,
  runner: ExecutionRunner,
  options: Limits = defaults,
): Promise<ExecutableReport> {
  const limits = limitsSchema.parse(options);
  const rows: ExecutionRow[] = [];
  for (const [index, task] of cases.entries()) {
    const arms: ExecutionArm[] =
      index % 2 === 0 ? ['single', 'role-separated'] : ['role-separated', 'single'];
    for (const arm of arms) rows.push(await runArm(arm, task, provider, runner, limits));
  }
  return {
    mode: provider.mode,
    modelId: provider.modelId,
    dataset: 'executable-lab-v1',
    limits,
    rows,
    aggregate: [aggregate('single', rows), aggregate('role-separated', rows)],
  };
}
