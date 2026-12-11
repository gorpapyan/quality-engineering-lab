import { readFile, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { z } from 'zod';

const suiteSchema = z.object({
  specs: z
    .array(
      z.object({
        id: z.string().min(1),
        tests: z.array(z.object({ projectName: z.string().min(1) })),
      }),
    )
    .optional(),
  suites: z.array(z.unknown()).optional(),
});

export const identitySchema = z.object({ id: z.string().min(1), project: z.string().min(1) });
export type TestIdentity = z.infer<typeof identitySchema>;
export const inventorySchema = z.object({ tests: z.array(identitySchema).min(1) });

function identities(suites: unknown[]): TestIdentity[] {
  return suites.flatMap((raw) => {
    const suite = suiteSchema.parse(raw);
    return [
      ...(suite.specs ?? []).flatMap((spec) =>
        spec.tests.map((test) => ({ id: spec.id, project: test.projectName })),
      ),
      ...identities(suite.suites ?? []),
    ];
  });
}
function key(test: TestIdentity): string {
  return `${test.project}/${test.id}`;
}
function uniqueKeys(tests: TestIdentity[], label: string): Set<string> {
  const keys = new Set(tests.map(key));
  if (keys.size !== tests.length) throw new Error(`Duplicate test identity in ${label}`);
  return keys;
}

export function createInventory(report: unknown): { tests: TestIdentity[] } {
  const parsed = z
    .object({ suites: z.array(z.unknown()), errors: z.array(z.unknown()) })
    .parse(report);
  if (parsed.errors.length) throw new Error('Test discovery reported errors');
  const tests = identities(parsed.suites);
  if (!tests.length) throw new Error('Test inventory is empty');
  uniqueKeys(tests, 'discovery');
  return { tests: tests.sort((a, b) => key(a).localeCompare(key(b))) };
}

export function verifyInventory(
  expected: TestIdentity[],
  actual: TestIdentity[],
): { missing: string[]; unexpected: string[] } {
  if (!expected.length) throw new Error('Expected test inventory is empty');
  const e = uniqueKeys(expected, 'inventory'),
    a = uniqueKeys(actual, 'merged result');
  return {
    missing: [...e].filter((x) => !a.has(x)).sort(),
    unexpected: [...a].filter((x) => !e.has(x)).sort(),
  };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const [input, output] = process.argv.slice(2);
  if (!input || !output) throw new Error('Provide discovery JSON input and inventory output');
  const inventory = createInventory(JSON.parse(await readFile(input, 'utf8')));
  await writeFile(output, JSON.stringify(inventory, null, 2) + '\n');
  console.log(`Discovered ${inventory.tests.length} expected test identities`);
}
