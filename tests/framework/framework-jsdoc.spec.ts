import { fileURLToPath } from 'node:url';

import { expect, test } from '@playwright/test';
import { ESLint } from 'eslint';

const root = fileURLToPath(new URL('../../', import.meta.url));
const config = fileURLToPath(new URL('../../lint/framework-jsdoc.mjs', import.meta.url));
const lint = new ESLint({ cwd: root, overrideConfigFile: config });

async function messageIds(source: string): Promise<Array<string | undefined>> {
  const [result] = await lint.lintText(source, { filePath: 'src/core/resource.ts' });
  expect(result?.messages.every((message) => message.ruleId === 'qe-docs/framework-boundary')).toBe(
    true,
  );
  return result?.messages.map((message) => message.messageId) ?? [];
}

test('enforces summaries for direct, default and aliased public declarations', async () => {
  const source = [
    'export function scoped(): void {}',
    'const close = (): void => {};',
    'export { close as teardown };',
    'export default class Resource {',
    '  constructor() {}',
    '  close(): void {}',
    '  private helper(): void {}',
    '  protected readiness(): void {}',
    '  get ready(): boolean { return true; }',
    '}',
    'export type Consumer = () => void;',
    "export { expect } from '@playwright/test';",
  ].join('\n');

  expect(await messageIds(source)).toEqual(['summary', 'summary', 'summary', 'summary']);
});

test('rejects tag-only and placeholder comments and inaccurate parameter tags', async () => {
  const source = [
    '/** @param resource - A value. */',
    'export function first(resource: string): void {}',
    '/** TODO explain how resource cleanup works. */',
    'export function second(): void {}',
    '/** This is a function. */',
    'export function boilerplate(): void {}',
    '/**',
    ' * Release the resource after consumption.',
    ' * @param wrong - A value.',
    ' * @param {string} resource - The resource.',
    ' * @param resource - The resource.',
    ' * @param resource - Duplicate name.',
    ' */',
    'export function third(resource: string): void {}',
  ].join('\n');

  expect(await messageIds(source)).toEqual([
    'summary',
    'summary',
    'summary',
    'param',
    'tagType',
    'param',
  ]);
});

test('accepts useful summaries and correctly named parameters without type repetition', async () => {
  const source = [
    '/** Consume the provided resource and release ownership before returning. */',
    'export class Resource {',
    '  /** Read the current fixture state and propagate the primary failure. */',
    '  read(): void {}',
    '}',
    '/**',
    ' * Use configured limits and preserve the primary error.',
    ' * @param [timeoutMs=25] - Maximum duration for each scoped observation.',
    ' * @param listeners - Observers invoked after successful completion.',
    ' */',
    'const release = (timeoutMs = 25, ...listeners: Array<() => void>): void => {};',
    'export { release };',
    '/** Build a named data scope for test reuse. */',
    'export const scope = createScope();',
  ].join('\n');

  expect(await messageIds(source)).toEqual([]);
});

test('does not require blanket comments on unrelated framework files', async () => {
  const [result] = await lint.lintText('export function unrelated(): void {}', {
    filePath: 'src/workflows/unrelated.ts',
  });

  expect(
    result?.messages.filter((message) => message.ruleId === 'qe-docs/framework-boundary'),
  ).toEqual([]);
});
