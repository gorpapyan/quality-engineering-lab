import { expect, test } from '@playwright/test';
import { ESLint } from 'eslint';

const path = 'src/core/resource.ts';

type Diagnostic = Readonly<{ ruleId: string | null; messageId: string | undefined }>;

async function diagnostics(source: string, filePath = path): Promise<Diagnostic[]> {
  const [result] = await new ESLint().lintText(source, { filePath });
  if (!result || result.fatalErrorCount) throw new Error('Cannot parse conventions probe');
  return result.messages
    .filter((message) => message.ruleId?.startsWith('qe-conventions/'))
    .map(({ ruleId, messageId }) => ({ ruleId, messageId }));
}

test('naming accepts local declarations and fixed constants without renaming foreign keys', async () => {
  const source = [
    'import type { Page } from "@playwright/test";',
    '',
    'export class ExampleAdapter {}',
    'type ApiResult = { External_ID: string };',
    'const MAX_ATTEMPTS = 3;',
    'const FIXED_LABELS = { MAIN_TITLE: "Example" } as const;',
    'function parseResult({ External_ID }: ApiResult): string { return External_ID; }',
    'const testData = { Env_KEY: process.env.DB_NAME };',
    'const { Env_KEY } = testData;',
    'type AdapterPage = Page;',
  ].join('\n');
  expect(await diagnostics(source)).toEqual([]);
});

test('naming rejects incorrectly cased declarations and mutable or computed uppercase bindings', async () => {
  const source = [
    'class badAdapter {}',
    'type apiResult = number;',
    'function ReadResult(): number { return 0; }',
    'let CurrentState = 0;',
    'let MUTABLE_STATE = 0;',
    'const COMPUTED_VALUE = Date.now();',
    'const MUTABLE_BAG = { value: 1 };',
    'function sample(): void { const LOCAL_COMPUTED = 1; }',
  ].join('\n');
  expect((await diagnostics(source)).map(({ messageId }) => messageId)).toEqual([
    'type',
    'type',
    'value',
    'value',
    'fixed',
    'fixed',
    'fixed',
    'fixed',
  ]);
});

test('import conventions report out-of-order groups without rearranging value imports', async () => {
  const source = [
    'import { releaseAfter } from "./resource.js";',
    '',
    'import { randomUUID } from "node:crypto";',
    '',
    'import type { Page } from "@playwright/test";',
  ].join('\n');
  expect((await diagnostics(source)).map(({ messageId }) => messageId)).toEqual(['order', 'order']);
});

test('the import fixer only adjusts whitespace and treats bare setup imports as boundaries', async () => {
  const source = [
    'import { randomUUID } from "node:crypto";',
    'import type { Page } from "@playwright/test";',
    'import "./setup.js";',
    'import { releaseAfter } from "./resource.js";',
    '',
    'import type { FrameworkConfig } from "./config.js";',
  ].join('\n');
  const lint = new ESLint({
    fix: (message) => message.ruleId === 'qe-conventions/imports',
  });
  const [result] = await lint.lintText(source, { filePath: path });
  expect(result?.output).toBe(
    [
      'import { randomUUID } from "node:crypto";',
      '',
      'import type { Page } from "@playwright/test";',
      'import "./setup.js";',
      'import { releaseAfter } from "./resource.js";',
      'import type { FrameworkConfig } from "./config.js";',
    ].join('\n'),
  );
});

async function fileLint(): Promise<ESLint> {
  const config = await new ESLint().calculateConfigForFile(path);
  const plugin = config?.plugins?.['qe-conventions'];
  if (!plugin) throw new Error('Conventions rule is not registered');
  return new ESLint({
    overrideConfigFile: true,
    overrideConfig: [
      {
        files: ['**/*.ts'],
        plugins: { 'qe-conventions': plugin },
        rules: { 'qe-conventions/names': 'error' },
      },
    ],
  });
}

test('file convention checks domain suffixes, kebab case, and business spec names', async () => {
  const lint = await fileLint();
  for (const [filePath, expected] of [
    ['src/domains/catalog/price-editor.component.ts', []],
    ['src/domains/catalog/catalog.endpoints.ts', []],
    ['src/domains/catalog/Catalog.client.ts', ['file']],
    ['src/domains/catalog/catalog.ts', ['file']],
    ['src/workflows/payment.ts', ['file']],
    ['tests/ui/catalog.spec.ts', []],
    ['tests/ui/catalog.test.ts', ['file']],
  ] as const) {
    const [result] = await lint.lintText('export const sample = 1;', { filePath });
    expect(result?.messages.map(({ messageId }) => messageId)).toEqual(expected);
  }
});
