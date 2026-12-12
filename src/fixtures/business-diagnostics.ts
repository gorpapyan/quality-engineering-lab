import type { TestInfo } from '@playwright/test';
import { z } from 'zod';

import type { TestIdentity } from './test-identity.js';

const identitySchema = z.strictObject({
  runId: z.string().uuid(),
  workerIndex: z.int().min(0).max(1_000_000),
  testId: z.string().regex(/^[a-f0-9]{64}$/u),
  attemptId: z.string().regex(/^[a-f0-9]{64}$/u),
});
const statusSchema = z.enum(['failed', 'timedOut', 'interrupted']);
const evidenceSchema = z.strictObject({
  schemaVersion: z.literal(1),
  identity: identitySchema,
  status: statusSchema,
  errorCount: z.int().min(0).max(32),
});

type DiagnosticInfo = Pick<
  TestInfo,
  'status' | 'expectedStatus' | 'errors' | 'annotations' | 'attach'
>;

/** Publish opaque attempt identity to the private reporter, without test titles or resource IDs. */
export function annotateBusinessAttempt(
  info: Pick<TestInfo, 'annotations'>,
  identity: TestIdentity,
): void {
  const validated = identitySchema.safeParse(identity);
  if (!validated.success) return;
  info.annotations.push({
    type: 'qe-attempt',
    description: JSON.stringify({ schemaVersion: 1, ...validated.data }),
  });
}

/** Retain bounded, allowlisted evidence only; never copy an error message, stack or artifact. */
export async function attachBusinessFailure(
  info: DiagnosticInfo,
  identity: TestIdentity,
): Promise<void> {
  const status = statusSchema.safeParse(info.status);
  if (!status.success || status.data === info.expectedStatus) return;
  const payload = evidenceSchema.safeParse({
    schemaVersion: 1,
    identity,
    status: status.data,
    errorCount: Math.min(info.errors.length, 32),
  });
  if (!payload.success) return;
  try {
    await info.attach('qe-failure-diagnostics', {
      contentType: 'application/json',
      body: JSON.stringify(payload.data),
    });
  } catch {
    // Diagnostic I/O must not replace a test or fixture failure.
    info.annotations.push({ type: 'qe-diagnostics-unavailable' });
  }
}
