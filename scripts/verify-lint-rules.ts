import { spawnSync } from 'node:child_process';
import { resolve } from 'node:path';

import { ESLint } from 'eslint';
import ts from 'typescript';

const eslint = new ESLint();
const filePath = 'tests/framework/architecture.spec.ts';
const probes = [
  {
    rule: '@typescript-eslint/no-explicit-any',
    body: 'const unsafe: any = {}; expect(unsafe).toBeTruthy();',
  },
  {
    rule: '@typescript-eslint/no-unsafe-type-assertion',
    body: "const external: unknown = 'text'; expect((external as { id: string }).id).toBeDefined();",
  },
  {
    rule: '@typescript-eslint/no-floating-promises',
    body: 'Promise.resolve(42);',
  },
  {
    rule: '@typescript-eslint/no-floating-promises',
    body: 'void Promise.resolve(42);',
  },
  {
    rule: 'no-eval',
    body: "eval('1 + 1');",
  },
  {
    rule: 'no-new-func',
    body: "new Function('return 42');",
  },
  {
    rule: 'playwright/missing-playwright-await',
    body: "expect(page.getByRole('button')).toBeVisible();",
  },
  {
    rule: 'playwright/no-wait-for-timeout',
    body: 'await page.waitForTimeout(1000);',
  },
  {
    rule: 'playwright/no-focused-test',
    body: 'expect(true).toBeTruthy();',
    focused: true,
  },
];

for (const probe of probes) {
  const [report] = await eslint.lintText(
    `import { test, expect } from '@playwright/test';
    ${probe.focused ? 'test.only' : 'test'}('lint probe', async ({ page }) => {
      ${probe.body}
    });`,
    { filePath },
  );
  if (
    !report?.messages.some((message) => message.ruleId === probe.rule && message.severity === 2)
  ) {
    throw new Error(`Missing negative-lint evidence for: ${probe.rule}`);
  }
}
const nativeProbes = [
  { rule: 'no-debugger', source: 'debugger;' },
  { rule: 'no-eval', source: "eval('1 + 1');" },
  { rule: 'no-new-func', source: "new Function('return 42');" },
  { rule: 'no-unused-vars', source: 'const unused = 42;' },
  { rule: 'no-unreachable', source: 'function run() { return; console.log(42); } run();' },
  { rule: 'valid-typeof', source: "console.log(typeof 1 === 'numeric');" },
  { rule: null, source: '/* eslint-disable no-debugger */ console.log(42);' },
];
for (const probe of nativeProbes) {
  const [report] = await eslint.lintText(probe.source, { filePath: 'eslint.config.mjs' });
  if (
    !report?.messages.some(
      (message) =>
        message.ruleId === probe.rule &&
        message.severity === 2 &&
        (probe.rule !== null || message.message.includes('Unused eslint-disable directive')),
    )
  )
    throw new Error(`Missing native-lint evidence for: ${probe.rule ?? 'unused disable'}`);
}

const supportProbes = [
  { rule: 'playwright/no-wait-for-timeout', source: 'await page.waitForTimeout(1000);' },
  { rule: '@typescript-eslint/no-floating-promises', source: "page.getByRole('button').click();" },
  { rule: 'playwright/no-networkidle', source: "await page.waitForLoadState('networkidle');" },
  { rule: 'playwright/no-element-handle', source: "await page.$('button');" },
];
for (const probe of supportProbes) {
  const [report] = await eslint.lintText(
    `import type { Page } from '@playwright/test';
    export async function interact(page: Page): Promise<void> { ${probe.source} }`,
    { filePath: 'src/domains/catalog/catalog.page.ts' },
  );
  if (!report?.messages.some((message) => message.ruleId === probe.rule && message.severity === 2))
    throw new Error(`Missing support-lint evidence for: ${probe.rule}`);
}

const [docReport] = await eslint.lintText('export function example(): void {}', {
  filePath: 'src/core/resource.ts',
});
if (
  !docReport?.messages.some(
    (message) => message.ruleId === 'qe-docs/framework-boundary' && message.severity === 2,
  )
)
  throw new Error('Missing enabled framework documentation gate');

const positive = [
  {
    path: filePath,
    source: `import { test, expect } from '@playwright/test';

      test('supervised cancellation', () => {
        Promise.reject(new Error('synthetic')).catch(() => undefined);
        expect(true).toBe(true);
      });`,
  },
  { path: 'eslint.config.mjs', source: 'const value = 42; console.log(value);' },
];
for (const probe of positive) {
  const [report] = await eslint.lintText(probe.source, { filePath: probe.path });
  if (!report || report.messages.length)
    throw new Error(
      `Positive style control failed: ${probe.path} (${report?.messages.map((m) => m.ruleId).join(', ')})`,
    );
}

console.log(
  `All ${probes.length + nativeProbes.length + supportProbes.length + 1} seeded code-style violations detected; ${positive.length} positive controls passed`,
);

// Run real-file typed probes in a fresh process; TS project service caches in-memory text.
const assertionVerifier = spawnSync(
  process.execPath,
  ['--import', 'tsx', 'scripts/verify-assertion-rules.ts'],
  { stdio: 'inherit' },
);
if (assertionVerifier.status !== 0) throw new Error('Typed assertion verification failed');

// Compile only an in-memory fixture with the real project options. No fixture is emitted or run.
const configPath = resolve('tsconfig.json');
const fixturePath = resolve('.qe/compiler-style-probe.ts');
const config = ts.readConfigFile(configPath, (path) => ts.sys.readFile(path));
if (config.error) throw new Error('Unable to read compiler options');
const parsed = ts.parseJsonConfigFileContent(config.config, ts.sys, process.cwd());
if (parsed.errors.length) throw new Error('Invalid compiler options');
const host = ts.createCompilerHost(parsed.options);
const originalSource = host.getSourceFile.bind(host);
const fixture = `
export function incomplete(flag: boolean, unusedParameter: number): number | undefined {
  const unusedLocal = 42;
  if (flag) return 1;
}
export function unreachable(): void {
  return;
  console.log('unreachable');
}
`;
host.getSourceFile = (file, languageVersion, onError, shouldCreateNewSourceFile) =>
  file === fixturePath
    ? ts.createSourceFile(file, fixture, languageVersion, true)
    : originalSource(file, languageVersion, onError, shouldCreateNewSourceFile);
const diagnostics = ts
  .getPreEmitDiagnostics(ts.createProgram([fixturePath], parsed.options, host))
  .filter((diagnostic) => diagnostic.file?.fileName === fixturePath);
const expectedCodes = [6133, 6133, 7030, 7027];
for (const code of expectedCodes) {
  const index = diagnostics.findIndex((diagnostic) => diagnostic.code === code);
  if (index < 0) throw new Error(`Missing compiler-style diagnostic ${code}`);
  diagnostics.splice(index, 1);
}
if (diagnostics.length) throw new Error('Unexpected compiler-style diagnoses');
console.log('All 4 seeded compiler-style diagnostics detected');
