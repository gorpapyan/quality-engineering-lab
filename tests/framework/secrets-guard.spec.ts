import { execFileSync } from 'node:child_process';
import { mkdir, mkdtemp, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, test as base } from '@playwright/test';
import {
  scanArtifacts,
  scanReachableHistory,
  scanText,
  scanTrackedFiles,
} from '../../scripts/check-secrets.ts';

function git(repo: string, ...args: string[]): void {
  execFileSync(
    'git',
    ['-c', 'user.name=Scanner Fixture', '-c', 'user.email=fixture@example.test', ...args],
    { cwd: repo, stdio: 'ignore' },
  );
}

const test = base.extend<{ repo: string }>({
  repo: async ({}, use) => {
    const repo = await mkdtemp(join(tmpdir(), 'qe-secret-guard-'));
    try {
      git(repo, 'init', '-q');
      await use(repo);
    } finally {
      await rm(repo, { recursive: true, force: true });
    }
  },
});

const syntheticToken = 'github_pat_' + 'X'.repeat(40);
const syntheticInventory = {
  tests: [{ id: 'a'.repeat(20) + '-' + 'b'.repeat(20), project: 'api' }],
};

test('recognizes encrypted private keys and scoped package tokens without returning values', () => {
  expect(scanText('-----BEGIN ' + 'ENCRYPTED PRIVATE KEY-----')).toEqual(['private-key-pem']);
  expect(scanText('npm_' + 'Z'.repeat(36))).toEqual(['npm-token']);
  expect(scanText('postgres://qe:qe@127.0.0.1:55432/qe')).toEqual([]);
});

test('detects staged secrets even when working text has been repaired', async ({ repo }) => {
  await writeFile(join(repo, 'config.txt'), syntheticToken);
  git(repo, 'add', 'config.txt');
  await writeFile(join(repo, 'config.txt'), 'safe');
  const findings = await scanTrackedFiles(repo);
  expect(findings).toEqual([{ path: 'config.txt', finding: 'github-token', source: 'index' }]);
  expect(JSON.stringify(findings)).not.toContain(syntheticToken);
});

test('history catches an earlier secret after it is removed from the tree', async ({ repo }) => {
  await writeFile(join(repo, 'temporary.txt'), syntheticToken);
  git(repo, 'add', 'temporary.txt');
  git(repo, 'commit', '-m', 'Synthetic positive fixture');
  git(repo, 'rm', 'temporary.txt');
  git(repo, 'commit', '-m', 'Remove synthetic positive fixture');
  expect(await scanTrackedFiles(repo)).toEqual([]);
  expect(await scanReachableHistory(repo)).toEqual([
    { path: 'temporary.txt', finding: 'github-token', source: 'history' },
  ]);
});

test('fails closed on binary files and private configuration even with benign content', async ({
  repo,
}) => {
  await writeFile(join(repo, 'payload.bin'), Buffer.from([0, 0xff, 1]));
  await writeFile(join(repo, '.env.production'), '# benign comment');
  await writeFile(join(repo, '.env.example'), '# allowed example');
  git(repo, 'add', '.');
  expect(await scanTrackedFiles(repo)).toEqual([
    { path: '.env.production', finding: 'sensitive-filename', source: 'index' },
    { path: 'payload.bin', finding: 'unreviewed-file', source: 'index' },
    { path: 'payload.bin', finding: 'unreviewed-file', source: 'worktree' },
  ]);
});

test('rejects symlink artifacts and refuses non-JSON files and paths outside the root', async ({
  repo,
}) => {
  await mkdir(join(repo, 'out'));
  await writeFile(join(repo, 'out', 'summary.json'), JSON.stringify(syntheticInventory));
  await symlink('summary.json', join(repo, 'out', 'linked.json'));
  expect(
    await scanArtifacts(repo, [
      'out/summary.json',
      'out/linked.json',
      '../unknown.json',
      'out/raw.zip',
    ]),
  ).toEqual([
    { path: 'out/linked.json', finding: 'unreviewed-file', source: 'artifact' },
    { path: '../unknown.json', finding: 'unreviewed-file', source: 'artifact' },
    { path: 'out/raw.zip', finding: 'unreviewed-file', source: 'artifact' },
  ]);
});

test('redacts tracked filenames that contain secrets', async ({ repo }) => {
  await writeFile(join(repo, syntheticToken), 'safe content');
  git(repo, 'add', '.');
  expect(await scanTrackedFiles(repo)).toEqual([
    { path: '[redacted path]', finding: 'path:github-token', source: 'index' },
  ]);
});

test('screens normalized JSON and refuses malformed artifact metadata', async ({ repo }) => {
  await writeFile(join(repo, 'encoded.json'), '{"value":"\\u0067' + syntheticToken.slice(1) + '"}');
  await writeFile(join(repo, 'broken.json'), '{broken');
  const findings = await scanArtifacts(repo, ['encoded.json', 'broken.json']);
  expect(findings).toEqual([
    { path: 'encoded.json', finding: 'github-token', source: 'artifact' },
    { path: 'encoded.json', finding: 'unreviewed-artifact-schema', source: 'artifact' },
    { path: 'encoded.json', finding: 'noncanonical-artifact-json', source: 'artifact' },
    { path: 'broken.json', finding: 'unreviewed-file', source: 'artifact' },
  ]);
  expect(JSON.stringify(findings)).not.toContain(syntheticToken);
});

test('rejects valid JSON that adds raw metadata or replaces an opaque ID with free text', async ({
  repo,
}) => {
  await writeFile(
    join(repo, 'raw.json'),
    JSON.stringify({ ...syntheticInventory, responseBody: 'Raw fields are prohibited' }),
  );
  await writeFile(
    join(repo, 'id.json'),
    JSON.stringify({ tests: [{ id: 'arbitrary text', project: 'api' }] }),
  );
  await writeFile(
    join(repo, 'nested.json'),
    JSON.stringify({ tests: [{ ...syntheticInventory.tests[0], attachment: 'raw log' }] }),
  );
  expect(await scanArtifacts(repo, ['raw.json', 'id.json', 'nested.json'])).toEqual([
    { path: 'raw.json', finding: 'unreviewed-artifact-schema', source: 'artifact' },
    { path: 'id.json', finding: 'unreviewed-artifact-schema', source: 'artifact' },
    { path: 'nested.json', finding: 'unreviewed-artifact-schema', source: 'artifact' },
  ]);
});

test('rejects duplicate JSON keys that would hide an earlier raw payload from schema validation', async ({
  repo,
}) => {
  const canonical = JSON.stringify(syntheticInventory);
  await writeFile(
    join(repo, 'duplicate.json'),
    '{"tests":[{"raw":"private data"}],' + canonical.slice(1),
  );
  expect(await scanArtifacts(repo, ['duplicate.json'])).toEqual([
    { path: 'duplicate.json', finding: 'noncanonical-artifact-json', source: 'artifact' },
  ]);
});
