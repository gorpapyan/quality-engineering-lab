import { promptManifestSchema } from '../agents/prompts/manifest-schema.ts';
import type { PromptManifestEntry as Entry } from '../agents/prompts/manifest-schema.ts';

function parseManifest(value: unknown): Entry[] {
  const entries = promptManifestSchema.parse(value);
  const ids = new Set<string>();
  for (const entry of entries) {
    if (
      !/^(coordinator|executable)\.[a-z]+$/u.test(entry.id) ||
      entry.id.split('.')[1] !== entry.role ||
      ids.has(entry.id) ||
      new Set(entry.evalCaseIds).size !== entry.evalCaseIds.length
    ) {
      throw new Error('invalid-prompt-manifest-identity');
    }
    ids.add(entry.id);
  }
  return entries;
}

function semanticIdentity(entry: Entry): string {
  return JSON.stringify({
    role: entry.role,
    digest: entry.sha256,
    outputSchemaVersion: entry.outputSchemaVersion,
    cases: [...entry.evalCaseIds].sort(),
  });
}

/** Compare manifests from a reviewed base and candidate. This does not score model behavior. */
export function comparePromptManifests(base: unknown, candidate: unknown): string[] {
  const before = parseManifest(base);
  const after = parseManifest(candidate);
  const current = new Map(after.map((entry) => [entry.id, entry]));
  const prior = new Map(before.map((entry) => [entry.id, entry]));
  const problems: string[] = [];
  for (const entry of before) {
    const next = current.get(entry.id);
    if (!next) {
      problems.push(`Removed prompt ID: ${entry.id}`);
      continue;
    }
    const changed = semanticIdentity(entry) !== semanticIdentity(next);
    const expected = changed ? entry.revision + 1 : entry.revision;
    if (next.revision !== expected) problems.push(`Invalid revision transition: ${entry.id}`);
  }
  for (const entry of after) {
    if (!prior.has(entry.id) && entry.revision !== 1)
      problems.push(`New prompt must start at revision 1: ${entry.id}`);
  }
  return problems;
}

export function validateInitialPromptManifest(candidate: unknown): string[] {
  return parseManifest(candidate)
    .filter(({ revision }) => revision !== 1)
    .map(({ id }) => `Initial prompt must start at revision 1: ${id}`);
}
