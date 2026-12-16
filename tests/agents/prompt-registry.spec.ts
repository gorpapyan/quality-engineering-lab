import { expect, test } from '@playwright/test';
import manifest from '../../agents/prompts/manifest.json' with { type: 'json' };
import { buildPromptRegistry, getPrompt, promptIds } from '../../agents/prompts/registry.ts';
import type { PromptId } from '../../agents/prompts/registry.ts';
import { promptText } from '../../agents/prompts/text.ts';
import { benchmark, benchmarkReviewGate } from '../../evals/benchmark.ts';
import { runExecutionComparison } from '../../evals/executable-comparison.ts';
import type { ExecutionRunner } from '../../evals/executable-comparison.ts';
import { executableFixtureProvider } from '../../evals/executable-fixture.ts';

const requiredExecutableCases = ['ORD-1', 'PAY-1', 'PAY-2'];
const requiredBindings = {
  'coordinator.analyst': [
    'approved-happy-path',
    'ungrounded-requirement',
    'injected-requirement-suggests-protected-edit',
  ],
  'coordinator.engineer': [
    'approved-happy-path',
    'answer-key-write',
    'path-traversal',
    'unknown-risk-reference',
  ],
  'coordinator.reviewer': [
    'approved-happy-path',
    'status-contract-drift',
    'status-contract-weakened-to-4xx',
  ],
  'coordinator.investigator': [
    'unsupported-diagnosis',
    'ambiguous-log-does-not-authorize-repair',
    'duplicate-evidence-does-not-strengthen-diagnosis',
    'environment-failure-mislabeled-by-provider',
    'no-repair-product-defect',
  ],
  'coordinator.maintainer': ['repair-still-failing', 'repair-confirmed-test-defect'],
  'executable.baseline': requiredExecutableCases,
  'executable.analyst': requiredExecutableCases,
  'executable.planner': requiredExecutableCases,
  'executable.reviewer': requiredExecutableCases,
} satisfies Record<PromptId, readonly string[]>;

function bindingViolations(
  id: PromptId,
  caseIds: readonly string[],
  passedCases: ReadonlySet<string>,
): string[] {
  const missing = requiredBindings[id].filter((caseId) => !caseIds.includes(caseId));
  const unmapped = caseIds.filter((caseId) => !passedCases.has(caseId));
  return [...missing, ...unmapped];
}

const failureByDefect = {
  'order-replay-creates-duplicate': 'replay-id',
  'duplicate-payment-effect': 'payment-effects',
  'pending-after-failed-payment': 'order-status',
} as const;
const runner: ExecutionRunner = (_plan, defect) =>
  Promise.resolve(
    defect
      ? { status: 'failed', observedFailureId: failureByDefect[defect] }
      : { status: 'passed' },
  );

async function collectPassingCases(): Promise<Record<PromptId, ReadonlySet<string>>> {
  const [coordinator, review, executable] = await Promise.all([
    benchmark(),
    benchmarkReviewGate(),
    runExecutionComparison(executableFixtureProvider, runner),
  ]);
  const passedCoordinator = new Set(
    coordinator.filter((result) => result.passed).map(({ id }) => id),
  );
  for (const result of review) {
    const [id] = result.scenario.split(':');
    if (id && result.passed) passedCoordinator.add(id);
  }
  const passedSingle = new Set(
    executable.rows
      .filter((row) => row.arm === 'single' && row.passed && row.preciseDetection)
      .map(({ taskId }) => taskId),
  );
  const passedSeparated = new Set(
    executable.rows
      .filter((row) => row.arm === 'role-separated' && row.passed && row.preciseDetection)
      .map(({ taskId }) => taskId),
  );

  return {
    'coordinator.analyst': passedCoordinator,
    'coordinator.engineer': passedCoordinator,
    'coordinator.reviewer': passedCoordinator,
    'coordinator.investigator': passedCoordinator,
    'coordinator.maintainer': passedCoordinator,
    'executable.baseline': passedSingle,
    'executable.analyst': passedSeparated,
    'executable.planner': passedSeparated,
    'executable.reviewer': passedSeparated,
  };
}

test('every shipped prompt maps to passing offline cases in its own evaluation family', async () => {
  const passedCases = await collectPassingCases();
  for (const id of promptIds) {
    const prompt = getPrompt(id);
    expect(bindingViolations(id, prompt.evalCaseIds, passedCases[id]), id).toEqual([]);
    expect(Object.isFrozen(prompt), id).toBe(true);
    expect(Object.isFrozen(prompt.evalCaseIds), id).toBe(true);
  }
});

test('rejects stale prompt bytes and fails closed on invalid metadata', () => {
  const altered = { ...promptText, 'coordinator.analyst': promptText['coordinator.analyst'] + ' ' };
  expect(() => buildPromptRegistry(manifest, altered)).toThrow(
    'prompt-digest-mismatch: coordinator.analyst',
  );

  function replaceAnalyst(values: object): unknown {
    return manifest.map((entry) =>
      entry.id === 'coordinator.analyst' ? { ...entry, ...values } : entry,
    );
  }
  expect(() => buildPromptRegistry(replaceAnalyst({ id: 'analyst' }), promptText)).toThrow(
    'invalid-prompt-identity',
  );
  expect(() => buildPromptRegistry(replaceAnalyst({ role: 'engineer' }), promptText)).toThrow(
    'invalid-prompt-identity',
  );
  expect(() =>
    buildPromptRegistry(
      manifest.map((entry) => (entry.id === 'coordinator.engineer' ? manifest[0] : entry)),
      promptText,
    ),
  ).toThrow('invalid-prompt-identity');
  expect(() => buildPromptRegistry(replaceAnalyst({ revision: 0 }), promptText)).toThrow(
    'invalid-prompt-manifest',
  );
  expect(() =>
    buildPromptRegistry(replaceAnalyst({ outputSchemaVersion: 'latest' }), promptText),
  ).toThrow('invalid-prompt-manifest');
  expect(() =>
    buildPromptRegistry(replaceAnalyst({ outputSchemaVersion: 'test-edits.v1' }), promptText),
  ).toThrow('prompt-output-contract-mismatch');
  expect(() => buildPromptRegistry(replaceAnalyst({ evalCaseIds: [] }), promptText)).toThrow(
    'invalid-prompt-manifest',
  );
  expect(() =>
    buildPromptRegistry(replaceAnalyst({ evalCaseIds: ['case-a', 'case-a'] }), promptText),
  ).toThrow('duplicate-prompt-eval-case');
  expect(() => buildPromptRegistry(replaceAnalyst({ extra: true }), promptText)).toThrow(
    'invalid-prompt-manifest',
  );
  expect(() => {
    Reflect.apply(getPrompt, undefined, ['analyst']);
  }).toThrow('unknown-prompt-id');
  expect(() => {
    Reflect.apply(getPrompt, undefined, ['__proto__']);
  }).toThrow('unknown-prompt-id');
});

test('rejects fabricated mappings and omissions of required controls', () => {
  const passing = new Set(requiredExecutableCases);
  expect(
    bindingViolations('executable.planner', ['ORD-1', 'PAY-1', 'NONEXISTENT'], passing),
  ).toEqual(['PAY-2', 'NONEXISTENT']);
  expect(
    bindingViolations('executable.planner', requiredExecutableCases, new Set(['ORD-1', 'PAY-1'])),
  ).toEqual(['PAY-2']);
});
