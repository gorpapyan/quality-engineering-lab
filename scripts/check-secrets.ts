import { execFileSync } from 'node:child_process';
import { lstat, readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const patterns: ReadonlyArray<readonly [string, RegExp]> = [
  ['private-key-pem', /-----BEGIN (?:RSA |EC |OPENSSH |DSA )?PRIVATE KEY-----/u],
  ['github-token', /\bgh[pousr]_[A-Za-z0-9_]{30,}\b/u],
  ['openai-key', /\bsk-(?:proj-|svcacct-)?[A-Za-z0-9_-]{35,}\b/u],
  ['aws-access-key', /\b(?:AKIA|ASIA)[A-Z0-9]{16}\b/u],
  ['slack-token', /\bxox[baprs]-[A-Za-z0-9-]{20,}\b/u],
];

/** High-confidence source guard, not a complete secret-scanning solution. */
export function scanText(content: string): string[] {
  return patterns.filter(([, pattern]) => pattern.test(content)).map(([label]) => label);
}

export async function scanTrackedFiles(
  root: string,
): Promise<Array<{ path: string; finding: string }>> {
  const files = execFileSync('git', ['ls-files', '-z'], { cwd: root, encoding: 'utf8' })
    .split('\0')
    .filter(Boolean);
  const findings: Array<{ path: string; finding: string }> = [];
  for (const path of files) {
    const target = resolve(root, path);
    const details = await lstat(target);
    if (!details.isFile() || details.isSymbolicLink() || details.size > 1024 * 1024) {
      findings.push({ path, finding: 'unreviewed-file' });
      continue;
    }
    const content = await readFile(target, 'utf8');
    for (const finding of scanText(content)) findings.push({ path, finding });
  }
  return findings;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const root = fileURLToPath(new URL('../', import.meta.url));
  const findings = await scanTrackedFiles(root);
  if (findings.length) {
    // Never print matched values or file content.
    console.error(JSON.stringify(findings));
    process.exitCode = 1;
  } else console.log('Tracked-source high-confidence secret guard passed');
}
