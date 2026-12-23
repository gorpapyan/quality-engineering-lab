import { createHash } from 'node:crypto';
import { z } from 'zod';
import type { TestIdentity } from './test-inventory.ts';

const gitObject = z.string().regex(/^[0-9a-f]{40}$/u);
const numericId = z.string().regex(/^[1-9][0-9]{0,19}$/u);
const digest = z.string().regex(/^[0-9a-f]{64}$/u);
const version = z.string().regex(/^[0-9]{1,6}(\.[0-9]{1,6}){1,4}$/u);
export const executionIdentitySchema = z.discriminatedUnion('kind', [
  z.strictObject({
    kind: z.literal('github'),
    repositoryId: numericId,
    runId: numericId,
    attempt: numericId,
  }),
  z.strictObject({
    kind: z.literal('local'),
    runId: z.uuidv4(),
  }),
]);
export const runProvenanceSchema = z.strictObject({
  execution: executionIdentitySchema,
  sourceCommit: gitObject,
  sourceTree: gitObject,
  inventorySha256: digest,
});
export const runnerEvidenceSchema = z.strictObject({
  platform: z.enum(['linux', 'darwin', 'win32']),
  architecture: z.enum(['x64', 'arm64']),
  osRelease: version,
  imageOS: z.enum(['ubuntu22', 'ubuntu24', 'ubuntu26']).nullable(),
  imageVersion: z
    .string()
    .regex(/^[0-9]{4,8}(\.[0-9]{1,6}){1,3}$/u)
    .nullable(),
  nodeVersion: version,
  playwrightVersion: version,
  chromiumVersion: version.nullable(),
});
export type RunProvenance = z.infer<typeof runProvenanceSchema>;
export type RunnerEvidence = z.infer<typeof runnerEvidenceSchema>;

/** Hash the independently discovered identities, regardless of their JSON order and whitespace. */
export function digestInventory(tests: readonly TestIdentity[]): string {
  const rows = tests.map(({ project, id }) => JSON.stringify([project, id])).sort();
  return createHash('sha256').update(JSON.stringify(rows)).digest('hex');
}

export function executionKey(execution: RunProvenance['execution']): string {
  return execution.kind === 'github'
    ? `github/${execution.repositoryId}/${execution.runId}/${execution.attempt}`
    : `local/${execution.runId}`;
}

/** Render only schema-validated reporting fields; do not accept arbitrary labels or annotations. */
export function runnerDescription(input: unknown): string {
  const runner = runnerEvidenceSchema.parse(input);
  const image =
    runner.imageOS && runner.imageVersion ? `; ${runner.imageOS} ${runner.imageVersion}` : '';
  const browser = runner.chromiumVersion ? `; Chromium ${runner.chromiumVersion}` : '';
  return `${runner.platform}/${runner.architecture} kernel ${runner.osRelease}${image}; Node ${runner.nodeVersion}; Playwright ${runner.playwrightVersion}${browser}`;
}
