import { test, expect } from '@playwright/test';
import { createInventory, verifyInventory } from '../../scripts/test-inventory.ts';

const a = { id: 'a', project: 'api' };
const b = { id: 'b', project: 'ui' };

test('discovery inventory includes nested suites and separates projects', () => {
  expect(
    createInventory({
      errors: [],
      suites: [
        {
          specs: [{ id: 'a', tests: [{ projectName: 'api' }, { projectName: 'ui' }] }],
          suites: [{ specs: [{ id: 'b', tests: [{ projectName: 'ui' }] }] }],
        },
      ],
    }).tests,
  ).toEqual([{ id: 'a', project: 'api' }, { id: 'a', project: 'ui' }, b]);
});

test('merged shard order does not affect exact inventory coverage', () => {
  expect(verifyInventory([a, b], [b, a])).toEqual({ missing: [], unexpected: [] });
});

test('missing and unexpected identities cannot produce a green merge', () => {
  expect(verifyInventory([a, b], [a, { id: 'c', project: 'ui' }])).toEqual({
    missing: ['ui/b'],
    unexpected: ['ui/c'],
  });
});

test('duplicate identities and empty or errored discovery are rejected', () => {
  expect(() => verifyInventory([a, b], [a, a])).toThrow('Duplicate test identity');
  expect(() => createInventory({ errors: [], suites: [] })).toThrow('Test inventory is empty');
  expect(() => createInventory({ errors: [{}], suites: [] })).toThrow(
    'Test discovery reported errors',
  );
});
