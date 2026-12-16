import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';

import {
  createTraceRecorder,
  safeStopReason,
  traceEventSchema,
} from '../../agents/observability/events.ts';

test('trace records only ordered, frozen, run-bound observations', () => {
  const runId = randomUUID();
  const recorder = createTraceRecorder(runId);
  recorder.record({ event: 'enter', stage: 'plan' });
  const firstSnapshot = recorder.snapshot();
  recorder.record({
    event: 'terminal',
    stage: 'plan',
    outcome: 'stopped',
    reason: 'invalid-workflow-budget',
    calls: 0,
    outputBytes: 0,
  });
  const events = recorder.snapshot();
  expect(firstSnapshot).toHaveLength(1);
  expect(events.map(({ runId: id, sequence }) => [id, sequence])).toEqual([
    [runId, 1],
    [runId, 2],
  ]);
  expect(
    events.every((event) => Object.isFrozen(event) && traceEventSchema.safeParse(event).success),
  ).toBe(true);
  expect(Object.isFrozen(events)).toBe(true);
  expect(() => recorder.record({ event: 'enter', stage: 'plan' })).toThrow(
    'trace-already-terminal',
  );
});

test('recorder rejects extra data before recording or advancing the sequence', () => {
  const recorder = createTraceRecorder(randomUUID());
  const untrusted = { event: 'enter' as const, stage: 'plan' as const, content: 'secret-canary' };
  expect(() => recorder.record(untrusted)).toThrow();
  recorder.record({ event: 'enter', stage: 'plan' });
  const event = recorder.snapshot()[0];
  expect(event?.sequence).toBe(1);
  expect(traceEventSchema.safeParse({ ...event, durationMs: Infinity }).success).toBe(false);
  expect(traceEventSchema.safeParse({ ...event, version: 2 }).success).toBe(false);
  expect(JSON.stringify(recorder.snapshot())).not.toContain('secret-canary');
  expect(safeStopReason(new Error('secret-canary'))).toBe('workflow-error');
  expect(safeStopReason(new Error('deadline-exceeded'))).toBe('deadline-exceeded');
});
