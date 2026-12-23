import { expect, test } from '@playwright/test';
import { coordinate } from '../../agents/coordinator.ts';

const input = { requirements: [{ id: 'REQ-1', text: 'Preserve the original receipt.' }] };
const plan = {
  risks: [{ id: 'R-1', requirement: 'REQ-1', claim: 'Receipt changed: "հին" 🧾' }],
  questions: [],
};
const planBytes = Buffer.byteLength(JSON.stringify(plan), 'utf8');

test('the exact UTF-8 budget admits the measured JSON into plan approval', async () => {
  const artifacts: unknown[] = [];
  const result = await coordinate(
    input,
    { propose: () => Promise.resolve(plan) },
    {
      approve: ({ digest, artifact }) => {
        artifacts.push(artifact);
        return Promise.resolve({ approved: false, digest });
      },
      validate: () => Promise.reject(new Error('validation must not run')),
    },
    { maxTotalOutputBytes: planBytes },
  );

  expect(artifacts).toEqual([plan]);
  expect(result).toMatchObject({ status: 'stopped', reason: 'plan-not-approved' });
  expect(result.trace.at(-1)).toMatchObject({ calls: 1, outputBytes: planBytes });
});

for (const example of [
  { title: 'one byte above the remaining budget', value: plan, limit: planBytes - 1 },
  {
    title: 'above the individual response limit',
    value: { ...plan, questions: ['x'.repeat(100_000)] },
    limit: 192_000,
  },
]) {
  test(`the coordinator rejects JSON ${example.title} before approval`, async () => {
    const hooks: string[] = [];
    const result = await coordinate(
      input,
      { propose: () => Promise.resolve(example.value) },
      {
        approve: ({ digest }) => {
          hooks.push('approval');
          return Promise.resolve({ approved: true, digest });
        },
        validate: () => {
          hooks.push('validation');
          return Promise.resolve({ status: 'pass' });
        },
      },
      { maxTotalOutputBytes: example.limit },
    );

    expect(hooks).toEqual([]);
    expect(result).toMatchObject({ status: 'stopped', reason: 'output-budget-exceeded' });
    expect(result.trace.at(-1)).toMatchObject({ calls: 1 });
  });
}

test('non-JSON adapter data does not invoke a getter or any protected stage', async () => {
  const calls: string[] = [];
  const value = {
    ...plan,
    get questions(): never {
      calls.push('getter');
      throw new Error('adapter getter must not run');
    },
  };
  const result = await coordinate(
    input,
    { propose: () => Promise.resolve(value) },
    {
      approve: ({ digest }) => {
        calls.push('approval');
        return Promise.resolve({ approved: true, digest });
      },
      validate: () => {
        calls.push('validation');
        return Promise.resolve({ status: 'pass' });
      },
    },
  );

  expect(calls).toEqual([]);
  expect(result).toMatchObject({ status: 'stopped', reason: 'invalid-agent-output' });
  expect(result.trace.at(-1)).toMatchObject({ calls: 1, outputBytes: 0 });
});
