import { createHash } from 'node:crypto';
import { performance } from 'node:perf_hooks';
import { z } from 'zod';
import { declarativePlanSchema, declarativeStepSchema } from './executable-plan.ts';
import type { DeclarativePlan, DeclarativeStep, DefectName } from './executable-plan.ts';
import { scoreTestEvidence } from './quality-score.ts';
import { executionOutcomeSchema, incomplete } from './executable-outcome.ts';
import type { ExecutionOutcome } from './executable-outcome.ts';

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
) => Promise<ExecutionOutcome>;

const caseSchema = z
  .strictObject({
    requirement: z.strictObject({
      id: z.string().regex(/^[A-Z][A-Z0-9-]{0,63}$/u),
      text: z.string().trim().min(1).max(4_000),
    }),
    rubric: z.strictObject({
      defect: z.enum([
        'order-replay-creates-duplicate',
        'duplicate-payment-effect',
        'pending-after-failed-payment',
      ]),
      expectedFailureId: z.enum(['replay-id', 'payment-effects', 'order-status', 'db-payment']),
      actions: z.array(declarativeStepSchema).min(2).max(16),
    }),
  })
  .superRefine(({ rubric }, context) => {
    const candidate = declarativePlanSchema.safeParse({ steps: rubric.actions });
    const matches =
      rubric.defect === 'order-replay-creates-duplicate'
        ? rubric.expectedFailureId === 'replay-id' &&
          rubric.actions.some(({ action }) => action === 'assert-replay-id')
        : rubric.defect === 'duplicate-payment-effect'
          ? (rubric.expectedFailureId === 'payment-effects' &&
              rubric.actions.some(
                (step) => step.action === 'assert-payment-effects' && step.expected === 1,
              )) ||
            (rubric.expectedFailureId === 'db-payment' &&
              rubric.actions.some(
                (step) => step.action === 'assert-db-payment' && step.expected.effects === 1,
              ))
          : (rubric.expectedFailureId === 'order-status' &&
              rubric.actions.some(
                (step) => step.action === 'assert-status' && step.expected === 'failed',
              )) ||
            (rubric.expectedFailureId === 'db-payment' &&
              rubric.actions.some(
                (step) => step.action === 'assert-db-payment' && step.expected.status === 'failed',
              ));
    const exercisesFault =
      rubric.defect === 'order-replay-creates-duplicate'
        ? rubric.actions.some(({ action }) => action === 'replay-order')
        : rubric.defect === 'duplicate-payment-effect'
          ? rubric.actions.some(({ action }) => action === 'replay-payment') &&
            rubric.actions.some(
              (step) => step.action === 'deliver-payment' && step.status === 'paid',
            )
          : rubric.actions.some(
              (step) => step.action === 'deliver-payment' && step.status === 'failed',
            );
    if (!candidate.success || !matches || !exercisesFault)
      context.addIssue({ code: 'custom', message: 'Invalid or incompatible evaluator rubric' });
  });
type Case = z.infer<typeof caseSchema>;
const externalDatasetSchema = z
  .strictObject({
    schemaVersion: z.literal(1),
    cases: z.array(caseSchema).min(3).max(12),
  })
  .superRefine(({ cases: rows }, context) => {
    if (
      new Set(rows.map(({ requirement }) => requirement.id)).size !== rows.length ||
      new Set(rows.map(({ rubric }) => rubric.defect)).size !== 3
    )
      context.addIssue({
        code: 'custom',
        message: 'Require unique task IDs and all three controlled defects',
      });
  });

/** Validate host-owned held-out data separately from the provider request. */
export function parseExternalDataset(input: unknown): z.infer<typeof externalDatasetSchema> {
  const parsed = externalDatasetSchema.safeParse(input);
  if (!parsed.success) throw new Error('invalid-external-dataset');
  return parsed.data;
}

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
const limitsSchema = z.strictObject({
  deadlineMs: z.int().positive().max(180_000),
  providerCalls: z.int().min(1).max(3),
  outputBytes: z.int().positive().max(64_000),
});
type Limits = z.infer<typeof limitsSchema>;
const defaults: Limits = { deadlineMs: 60_000, providerCalls: 3, outputBytes: 16_000 };

type RowNote =
  | 'deadline'
  | 'provider-call-budget'
  | 'provider-output-budget'
  | 'provider-error'
  | 'invalid-provider-output'
  | 'ungrounded-analysis'
  | 'required-behavior-missing'
  | 'invalid-plan'
  | 'invalid-review'
  | 'candidate-not-reviewed'
  | 'execution-evidence-incomplete'
  | 'execution-error';
class ComparisonStop extends Error {
  constructor(readonly reason: RowNote) {
    super(reason);
  }
}

export type ExecutionRow = {
  taskId: string;
  arm: ExecutionArm;
  candidate: 'valid' | 'rejected' | 'not-produced';
  knownGood: ExecutionOutcome | null;
  repetitions: ExecutionOutcome[];
  seededDefect: ExecutionOutcome | null;
  passed: boolean;
  preciseDetection: boolean;
  note: RowNote | null;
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
  dataset: string;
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
  const deadlineAt = start + limits.deadlineMs;
  const assertWithinDeadline = (): void => {
    if (performance.now() >= deadlineAt) throw new ComparisonStop('deadline');
  };
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => {
      reject(new ComparisonStop('deadline'));
      control.abort();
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
    if (row.providerCalls >= limits.providerCalls) throw new ComparisonStop('provider-call-budget');
    const scopedRequest = structuredClone({ requirement: task.requirement, ...request });
    assertWithinDeadline();
    row.providerCalls += 1;
    const proposed = (async (): Promise<unknown> => {
      try {
        return await provider.propose(scopedRequest, control.signal);
      } catch {
        throw new ComparisonStop('provider-error');
      }
    })();
    const result = await Promise.race([proposed, timeout]);
    try {
      outputBytes += Buffer.byteLength(JSON.stringify(result) ?? '', 'utf8');
    } catch {
      throw new ComparisonStop('invalid-provider-output');
    }
    assertWithinDeadline();
    if (outputBytes > limits.outputBytes) throw new ComparisonStop('provider-output-budget');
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
        row.note = reviewed.success ? 'candidate-not-reviewed' : 'invalid-review';
        return row;
      }
    }
    row.candidate = 'valid';
    const run = async (defect?: DefectName): Promise<ExecutionOutcome> => {
      const candidate = structuredClone(plan);
      assertWithinDeadline();
      row.runnerCalls += 1;
      try {
        const raw = await Promise.race([runner(candidate, defect, control.signal), timeout]);
        if (performance.now() >= deadlineAt) return incomplete('deadline');
        const outcome = executionOutcomeSchema.safeParse(raw);
        return outcome.success ? outcome.data : incomplete('invalid-evidence');
      } catch {
        return incomplete(performance.now() >= deadlineAt ? 'deadline' : 'infrastructure');
      }
    };

    row.knownGood = await run();
    row.repetitions.push(await run());
    row.repetitions.push(await run());
    row.seededDefect = await run(task.rubric.defect);
    const score = scoreTestEvidence({
      knownGood: row.knownGood,
      repetitions: row.repetitions,
      seededDefect: row.seededDefect,
      expectedFailureId: task.rubric.expectedFailureId,
    });
    assertWithinDeadline();
    row.passed = score.accepted;
    row.preciseDetection = score.correct && score.defectDetected;
    if (!row.passed) row.note = 'execution-evidence-incomplete';
    return row;
  } catch (error: unknown) {
    row.note =
      performance.now() >= deadlineAt
        ? 'deadline'
        : error instanceof ComparisonStop
          ? error.reason
          : 'execution-error';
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
  externalDataset?: unknown,
  startOrder: 'single-first' | 'role-separated-first' = 'single-first',
): Promise<ExecutableReport> {
  const limits = limitsSchema.parse(options);
  const external =
    externalDataset === undefined ? undefined : parseExternalDataset(externalDataset);
  const tasks = external?.cases ?? cases;
  const dataset = external
    ? `host-dataset-v1:${createHash('sha256').update(JSON.stringify(external)).digest('hex')}`
    : 'executable-lab-v1';
  const rows: ExecutionRow[] = [];
  for (const [index, task] of tasks.entries()) {
    const singleFirst = (index % 2 === 0) === (startOrder === 'single-first');
    const arms: ExecutionArm[] = singleFirst
      ? ['single', 'role-separated']
      : ['role-separated', 'single'];
    for (const arm of arms) rows.push(await runArm(arm, task, provider, runner, limits));
  }
  return {
    mode: provider.mode,
    modelId: provider.modelId,
    dataset,
    limits,
    rows,
    aggregate: [aggregate('single', rows), aggregate('role-separated', rows)],
  };
}
