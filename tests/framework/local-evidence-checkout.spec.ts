import { execFileSync } from 'node:child_process';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, test } from '@playwright/test';
import { assertCleanLocalEvidenceCheckout } from '../../scripts/capture-evidence-provenance.ts';

test('local evidence rejects uncommitted source while allowing ignored report output', async () => {
  const cwd = await mkdtemp(join(tmpdir(), 'qe-evidence-checkout-'));
  const git = (...args: string[]): void => {
    execFileSync('git', args, { cwd, timeout: 5000, stdio: 'ignore' });
  };

  try {
    git('init', '--quiet');
    await writeFile(join(cwd, '.gitignore'), '/.qe/\n/tests/ignored.txt\n');
    git('add', '.gitignore');
    git(
      '-c',
      'user.name=QE Fixture',
      '-c',
      'user.email=fixture@example.invalid',
      '-c',
      'commit.gpgsign=false',
      'commit',
      '--quiet',
      '-m',
      'Initialize fixture',
    );

    await mkdir(join(cwd, '.qe'));
    await writeFile(join(cwd, '.qe', 'report.json'), '{}');
    expect(() => assertCleanLocalEvidenceCheckout(cwd)).not.toThrow();

    await mkdir(join(cwd, 'tests'));
    await writeFile(join(cwd, 'tests', 'untracked.txt'), 'uncommitted fixture\n');
    expect(() => assertCleanLocalEvidenceCheckout(cwd)).toThrow(
      'without untracked source or files',
    );
    await rm(join(cwd, 'tests', 'untracked.txt'));

    await writeFile(join(cwd, 'tests', 'ignored.txt'), 'ignored uncommitted fixture\n');
    expect(() => assertCleanLocalEvidenceCheckout(cwd)).toThrow(
      'without untracked source or files',
    );
    await rm(join(cwd, 'tests', 'ignored.txt'));

    await writeFile(join(cwd, '.gitignore'), '/.qe/\n');
    expect(() => assertCleanLocalEvidenceCheckout(cwd)).toThrow('unchanged committed checkout');
  } finally {
    await rm(cwd, { recursive: true, force: true });
  }
});
