import { execFileSync } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import { release } from 'node:os';
import { chromium } from '@playwright/test';
import { z } from 'zod';
import {
  digestInventory,
  runProvenanceSchema,
  runnerEvidenceSchema,
  type RunnerEvidence,
  type RunProvenance,
} from './evidence-provenance.ts';
import { inventorySchema } from './test-inventory.ts';

function gitObject(ref: 'HEAD' | 'HEAD^{tree}'): string {
  return execFileSync('git', ['rev-parse', '--verify', ref], {
    encoding: 'utf8',
    timeout: 5000,
    stdio: ['ignore', 'pipe', 'ignore'],
  }).trim();
}

/** Bind artifacts to the checked-out commit, not to a caller's claim about what CI tested. */
export function captureRunProvenance(inventoryInput: unknown): RunProvenance {
  const inventory = inventorySchema.parse(inventoryInput);
  const hosted = process.env.GITHUB_ACTIONS === 'true';
  if (!hosted) {
    execFileSync('git', ['diff', 'HEAD', '--quiet', '--'], {
      timeout: 5000,
      stdio: 'ignore',
    });
  }
  return runProvenanceSchema.parse({
    execution: hosted
      ? {
          kind: 'github',
          repositoryId: process.env.GITHUB_REPOSITORY_ID,
          runId: process.env.GITHUB_RUN_ID,
          attempt: process.env.GITHUB_RUN_ATTEMPT,
        }
      : { kind: 'local', runId: process.env.QE_EVIDENCE_RUN_ID },
    sourceCommit: gitObject('HEAD'),
    sourceTree: gitObject('HEAD^{tree}'),
    inventorySha256: digestInventory(inventory.tests),
  });
}

/** Observe the toolchain without publishing arbitrary environment variables or executable paths. */
export async function captureRunnerEvidence(
  lane: 'integration' | 'offline' = 'integration',
): Promise<RunnerEvidence> {
  const hosted = process.env.GITHUB_ACTIONS === 'true';
  const playwright = z
    .object({ version: runnerEvidenceSchema.shape.playwrightVersion })
    .parse(
      JSON.parse(
        await readFile(
          new URL('../node_modules/@playwright/test/package.json', import.meta.url),
          'utf8',
        ),
      ),
    );
  // Chromium is installed for the hosted integration job. Local reproduction may be API-only.
  const chromiumVersion =
    hosted && lane === 'integration'
      ? execFileSync(chromium.executablePath(), ['--version'], {
          encoding: 'utf8',
          timeout: 5000,
          maxBuffer: 4096,
          stdio: ['ignore', 'pipe', 'ignore'],
        }).match(/\b([0-9]{1,6}(?:\.[0-9]{1,6}){2,3})\b/u)?.[1]
      : null;
  return runnerEvidenceSchema.parse({
    platform: process.platform,
    architecture: process.arch,
    osRelease: release().match(/^[0-9]{1,6}(?:\.[0-9]{1,6}){1,4}/u)?.[0],
    imageOS: hosted ? process.env.ImageOS : null,
    imageVersion: hosted ? process.env.ImageVersion : null,
    nodeVersion: process.versions.node,
    playwrightVersion: playwright.version,
    chromiumVersion,
  });
}
