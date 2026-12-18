import {
  digestInventory,
  type RunProvenance,
  type RunnerEvidence,
} from '../../scripts/evidence-provenance.ts';
import { mergeSummaries, type ShardSummary } from '../../scripts/report-metrics.ts';
import type { TestIdentity } from '../../scripts/test-inventory.ts';

export const observedRunner: RunnerEvidence = {
  platform: 'linux',
  architecture: 'x64',
  osRelease: '6.8.0',
  imageOS: 'ubuntu24',
  imageVersion: '20261218.1.0',
  nodeVersion: '24.24.0',
  playwrightVersion: '1.66.0',
  chromiumVersion: '150.0.0.0',
};

export function observedRun(
  tests: readonly TestIdentity[],
  runId = '101',
  attempt = '1',
): RunProvenance {
  return {
    execution: { kind: 'github', repositoryId: '42', runId, attempt },
    sourceCommit: 'a'.repeat(40),
    sourceTree: 'b'.repeat(40),
    inventorySha256: digestInventory(tests),
  };
}

export function mergeFixtureSummaries<T extends ShardSummary>(
  inventory: { tests: TestIdentity[] },
  shards: T[],
  runId?: string,
  attempt?: string,
): ReturnType<typeof mergeSummaries> {
  const run = observedRun(inventory.tests, runId, attempt);
  return mergeSummaries(
    inventory,
    shards.map((shard) => ({
      ...shard,
      provenance: { run, runner: observedRunner },
    })),
  );
}
