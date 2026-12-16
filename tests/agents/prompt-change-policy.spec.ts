import { expect, test } from '@playwright/test';

import {
  comparePromptManifests,
  validateInitialPromptManifest,
} from '../../evals/prompt-change-policy.ts';

const analyst = {
  id: 'coordinator.analyst',
  role: 'analyst',
  revision: 1,
  sha256: 'a'.repeat(64),
  outputSchemaVersion: 'analyst.v1',
  evalCaseIds: ['grounding', 'ambiguity'],
};
const reviewer = {
  id: 'coordinator.reviewer',
  role: 'reviewer',
  revision: 1,
  sha256: 'b'.repeat(64),
  outputSchemaVersion: 'reviewer.v1',
  evalCaseIds: ['independent-review'],
};

test('manifest revision gate allows an unchanged digest or one reviewed version increment', () => {
  expect(
    comparePromptManifests(
      [analyst],
      [{ ...analyst, evalCaseIds: [...analyst.evalCaseIds].reverse() }],
    ),
  ).toEqual([]);
  expect(
    comparePromptManifests([analyst], [{ ...analyst, revision: 2, sha256: 'c'.repeat(64) }]),
  ).toEqual([]);
  expect(comparePromptManifests([analyst], [analyst, reviewer])).toEqual([]);
});

test('manifest revision gate denies stale digest, output contract and evaluation bindings', () => {
  for (const changed of [
    { ...analyst, sha256: 'c'.repeat(64) },
    { ...analyst, outputSchemaVersion: 'analyst.v2' },
    { ...analyst, evalCaseIds: ['grounding'] },
  ])
    expect(comparePromptManifests([analyst], [changed])).toEqual([
      'Invalid revision transition: coordinator.analyst',
    ]);
  expect(comparePromptManifests([analyst], [{ ...analyst, revision: 2 }])).toEqual([
    'Invalid revision transition: coordinator.analyst',
  ]);
  expect(comparePromptManifests([analyst, reviewer], [analyst])).toEqual([
    'Removed prompt ID: coordinator.reviewer',
  ]);
});

test('manifest revision gate fails closed for malformed and duplicate entries', () => {
  expect(() => comparePromptManifests([analyst], [analyst, analyst])).toThrow();
  expect(() => comparePromptManifests([analyst], [{ ...analyst, evalCaseIds: [] }])).toThrow();
  expect(() => comparePromptManifests([analyst], [{ ...analyst, role: 'reviewer' }])).toThrow();
  expect(validateInitialPromptManifest([{ ...analyst, revision: 2 }])).toEqual([
    'Initial prompt must start at revision 1: coordinator.analyst',
  ]);
  expect(validateInitialPromptManifest([analyst, reviewer])).toEqual([]);
});
