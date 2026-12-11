import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { z } from 'zod';

export function runtimeTypeMismatch(runtime: string, types: string): boolean {
  const runtimeMajor = Number(runtime.split('.')[0]);
  const typesMajor = Number(types.split('.')[0]);
  return (
    !Number.isInteger(runtimeMajor) || !Number.isInteger(typesMajor) || runtimeMajor !== typesMajor
  );
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const versionSchema = z.object({ version: z.string().regex(/^\d+\.\d+\.\d+/u) });
  const manifest = versionSchema.parse(
    JSON.parse(
      await readFile(new URL('../node_modules/@types/node/package.json', import.meta.url), 'utf8'),
    ),
  );
  if (runtimeTypeMismatch(process.versions.node, manifest.version)) {
    console.error('Node runtime and @types/node major versions must match');
    process.exitCode = 1;
  } else console.log('Node runtime and @types/node major versions match');
}
