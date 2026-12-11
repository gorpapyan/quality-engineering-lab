import { execFileSync } from 'node:child_process';
import { constants } from 'node:fs';
import { lstat, open, realpath } from 'node:fs/promises';
import { basename, dirname, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { isAllowedPublicArtifact } from './artifact-policy.ts';

const maxBytes = 1024 * 1024;
const patterns: ReadonlyArray<readonly [string, RegExp]> = [
  ['private-key-pem', /-----BEGIN (?:(?:RSA|EC|OPENSSH|DSA|ENCRYPTED) )?PRIVATE KEY-----/u],
  ['pgp-private-key', /-----BEGIN (?:PGP) PRIVATE KEY BLOCK-----/u],
  ['github-token', /\b(?:gh[pousr]_[A-Za-z0-9_]{30,}|github_pat_[A-Za-z0-9_]{30,})\b/u],
  ['openai-key', /\bsk-(?:proj-|svcacct-)?[A-Za-z0-9_-]{35,}\b/u],
  ['aws-access-key', /\b(?:AKIA|ASIA)[A-Z0-9]{16}\b/u],
  ['slack-token', /\bxox[baprs]-[A-Za-z0-9-]{20,}\b/u],
  [
    'slack-webhook',
    /https:\/\/hooks\.slack(?:-gov)?\.com\/services\/[A-Z0-9]{6,}\/[A-Z0-9]{6,}\/[A-Za-z0-9]{12,}/u,
  ],
  ['npm-token', /\bnpm_[A-Za-z0-9]{30,}\b/u],
  ['gitlab-token', /\bglpat-[A-Za-z0-9_-]{20,}\b/u],
];

export type Finding = {
  path: string;
  finding: string;
  source: 'index' | 'worktree' | 'history' | 'artifact';
};
type Entry = { mode: string; oid: string; stage: string; path: string };

function sensitiveName(path: string): boolean {
  const name = basename(path).toLowerCase();
  return (
    (/^\.env(?:\.|$)/u.test(name) && name !== '.env.example') ||
    /^(?:\.netrc|\.npmrc|\.pypirc|id_(?:rsa|dsa|ecdsa|ed25519))$/u.test(name) ||
    /\.(?:key|p12|pfx|keystore|jks)$/u.test(name)
  );
}

function safeName(path: string): string {
  return scanText(path).length > 0 ||
    Array.from(path).some((char) => char.charCodeAt(0) < 32 || char.charCodeAt(0) === 127)
    ? '[redacted path]'
    : path;
}

/** High-confidence source guard; deliberately not generic credential or PII detection. */
export function scanText(content: string): string[] {
  return patterns.filter(([, pattern]) => pattern.test(content)).map(([label]) => label);
}

function decode(bytes: Buffer): string {
  const text = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  if (text.includes('\0')) throw new Error('binary');
  return text;
}

function git(root: string, args: string[]): Buffer {
  return execFileSync('git', args, {
    cwd: root,
    stdio: ['ignore', 'pipe', 'pipe'],
    maxBuffer: 16 * maxBytes,
    env: {
      PATH: process.env.PATH,
      LANG: 'C',
      GIT_NO_REPLACE_OBJECTS: '1',
      GIT_NO_LAZY_FETCH: '1',
      GIT_TERMINAL_PROMPT: '0',
      GIT_CONFIG_NOSYSTEM: '1',
      GIT_CONFIG_GLOBAL: '/dev/null',
    },
  });
}

function parseEntries(bytes: Buffer, tree: boolean): Entry[] {
  return new TextDecoder('utf-8', { fatal: true })
    .decode(bytes)
    .split('\0')
    .filter(Boolean)
    .map((record) => {
      const format = tree
        ? /^(\d{6}) (?:blob|commit) ([a-f0-9]{40,64})\t([\s\S]+)$/u
        : /^(\d{6}) ([a-f0-9]{40,64}) ([0-3])\t([\s\S]+)$/u;
      const parts = format.exec(record);
      const mode = parts?.[1];
      const oid = parts?.[2];
      const stage = tree ? '0' : parts?.[3];
      const path = parts?.[tree ? 3 : 4];
      if (mode === undefined || oid === undefined || stage === undefined || path === undefined) {
        throw new Error('malformed Git entry');
      }
      return { mode, oid, stage, path };
    });
}

function validEntry(entry: Entry): boolean {
  return (
    ['100644', '100755'].includes(entry.mode) &&
    entry.stage === '0' &&
    !entry.path.split('/').some((part) => !part || part === '.' || part === '..')
  );
}

function scanBlob(root: string, oid: string, cache: Map<string, string[]>): string[] {
  const cached = cache.get(oid);
  if (cached) return cached;
  let labels: string[];
  try {
    const byteCount = Number(git(root, ['cat-file', '-s', oid]).toString('ascii').trim());
    if (!Number.isSafeInteger(byteCount) || byteCount < 0 || byteCount > maxBytes) {
      labels = ['unreviewed-file'];
    } else {
      labels = scanText(decode(git(root, ['cat-file', 'blob', oid])));
    }
  } catch {
    labels = ['unreviewed-file'];
  }
  cache.set(oid, labels);
  return labels;
}

async function scanWorktreeFile(root: string, path: string, json = false): Promise<string[]> {
  const target = resolve(root, path);
  try {
    if (!target.startsWith(root + sep) || (await realpath(dirname(target))) !== dirname(target)) {
      return ['unreviewed-file'];
    }
    const details = await lstat(target);
    if (!details.isFile() || details.size > maxBytes) return ['unreviewed-file'];
    const descriptor = await open(
      target,
      constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK,
    );
    try {
      const current = await descriptor.stat();
      if (!current.isFile() || current.size > maxBytes) return ['unreviewed-file'];
      const bounded = Buffer.alloc(maxBytes + 1);
      let length = 0;
      while (length < bounded.length) {
        const { bytesRead } = await descriptor.read(bounded, length, bounded.length - length, null);
        if (bytesRead === 0) break;
        length += bytesRead;
      }
      if (length > maxBytes) return ['unreviewed-file'];
      const content = decode(bounded.subarray(0, length));
      if (!json) return scanText(content);
      // Check both source and normalized JSON, including escaped characters in string values.
      const parsed: unknown = JSON.parse(content);
      const compact = JSON.stringify(parsed);
      const pretty = JSON.stringify(parsed, null, 2);
      const canonical = [compact, `${compact}\n`, pretty, `${pretty}\n`].includes(content);
      return [
        ...new Set([...scanText(content), ...scanText(compact)]),
        ...(isAllowedPublicArtifact(parsed) ? [] : ['unreviewed-artifact-schema']),
        ...(canonical ? [] : ['noncanonical-artifact-json']),
      ];
    } finally {
      await descriptor.close();
    }
  } catch {
    return ['unreviewed-file'];
  }
}

function entryFindings(entry: Entry): string[] {
  return [
    ...scanText(entry.path).map((label) => `path:${label}`),
    ...(sensitiveName(entry.path) ? ['sensitive-filename'] : []),
    ...(!validEntry(entry) ? ['unreviewed-file'] : []),
  ];
}

export async function scanTrackedFiles(root: string): Promise<Finding[]> {
  const base = await realpath(root);
  const entries = parseEntries(git(base, ['ls-files', '--stage', '-z']), false);
  const findings: Finding[] = [];
  const cache = new Map<string, string[]>();
  for (const entry of entries) {
    const path = safeName(entry.path);
    for (const finding of entryFindings(entry)) findings.push({ path, finding, source: 'index' });
    if (!validEntry(entry)) continue;
    for (const finding of scanBlob(base, entry.oid, cache)) {
      findings.push({ path, finding, source: 'index' });
    }
    for (const finding of await scanWorktreeFile(base, entry.path)) {
      findings.push({ path, finding, source: 'worktree' });
    }
  }
  return findings;
}

export async function scanReachableHistory(root: string): Promise<Finding[]> {
  const base = await realpath(root);
  if (git(base, ['rev-parse', '--is-shallow-repository']).toString('ascii').trim() !== 'false') {
    throw new Error('History scanning requires a full clone');
  }
  const trees = new Set(
    git(base, ['log', '--all', 'HEAD', '--format=%T'])
      .toString('ascii')
      .split('\n')
      .filter(Boolean),
  );
  const findings: Finding[] = [];
  const seen = new Set<string>();
  const cache = new Map<string, string[]>();
  for (const tree of trees) {
    if (!/^[a-f0-9]{40,64}$/u.test(tree)) throw new Error('malformed commit tree');
    for (const entry of parseEntries(git(base, ['ls-tree', '-rz', tree]), true)) {
      const fingerprint = `${entry.oid}\0${entry.path}\0${entry.mode}`;
      if (seen.has(fingerprint)) continue;
      seen.add(fingerprint);
      for (const finding of [
        ...entryFindings(entry),
        ...(validEntry(entry) ? scanBlob(base, entry.oid, cache) : []),
      ]) {
        findings.push({ path: safeName(entry.path), finding, source: 'history' });
      }
    }
  }
  return findings;
}

export async function scanArtifacts(root: string, paths: string[]): Promise<Finding[]> {
  const base = await realpath(root);
  const findings: Finding[] = [];
  for (const path of paths) {
    const labels = [
      ...scanText(path).map((label) => `path:${label}`),
      ...(path.endsWith('.json') &&
      !path.split('/').some((part) => !part || part === '.' || part === '..')
        ? await scanWorktreeFile(base, path, true)
        : ['unreviewed-file']),
    ];
    for (const finding of labels)
      findings.push({ path: safeName(path), finding, source: 'artifact' });
  }
  return findings;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const root = fileURLToPath(new URL('../', import.meta.url));
  try {
    const [mode, ...paths] = process.argv.slice(2);
    let findings: Finding[];
    if (mode === undefined) findings = await scanTrackedFiles(root);
    else if (mode === '--history' && paths.length === 0)
      findings = await scanReachableHistory(root);
    else if (mode === '--artifacts' && paths.length > 0)
      findings = await scanArtifacts(root, paths);
    else throw new Error('Unsupported scanner arguments');
    if (findings.length) {
      // Never print worktree, index or artifact content, matching values, or Git error stderr.
      console.error(JSON.stringify(findings));
      process.exitCode = 1;
    } else console.log('High-confidence secret screening passed');
  } catch {
    console.error(
      'Secret screening could not finish. Verify the clone, input paths, and scanner arguments.',
    );
    process.exitCode = 1;
  }
}
