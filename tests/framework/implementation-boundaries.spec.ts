import { expect, test } from '@playwright/test';
import { ESLint } from 'eslint';

const eslint = new ESLint();
async function boundaryMessages(source: string, filePath: string): Promise<string[]> {
  const [result] = await eslint.lintText(source, { filePath });
  if (!result || result.fatalErrorCount) throw new Error('Boundary probe did not parse');
  return result.messages
    .filter((message) => message.messageId && message.ruleId?.startsWith('qe-boundary/'))
    .map((message) => `${message.messageId}:${message.severity}`);
}

test('business tests require the real scoped fixture not base or locally assigned tests', async () => {
  const acceptable = `
import type { Page } from '@playwright/test';
import { test as run, expect } from '../../src/fixtures/test.fixture.js';
run('fixture scope', async ({ catalogPage }) => { await expect(catalogPage.error).toBeHidden(); });
`;
  const invalid = `
/* eslint-disable qe-boundary/business-fixture */
import { test as raw } from '@playwright/test';
import { test as scoped } from '../../src/fixtures/test.fixture.js';
raw('raw', () => {});
const alias = scoped;
alias('copied', () => {});
`;
  expect(await boundaryMessages(acceptable, 'tests/ui/catalog.spec.ts')).toEqual([]);
  expect(await boundaryMessages(invalid, 'tests/ui/catalog.spec.ts')).toEqual([
    'import:2',
    'registration:2',
    'registration:2',
  ]);
  expect(await boundaryMessages(invalid, 'tests/framework/architecture.spec.ts')).toEqual([]);
});

test('domain clients accept injected transport but reject native and Playwright request bypasses', async () => {
  const acceptable = `
import type { Transport } from '../../core/transport.js';
export class Client {
  constructor(private readonly transport: Transport) {}
  read(request: Parameters<Transport['status']>[0]) { return this.transport.status(request); }
}
const helper = { fetch(): string { return 'unrelated'; } };
helper.fetch();
`;
  const invalid = `
import type { APIRequest } from '@playwright/test';
import { request } from 'node:https';
const captured = fetch;
globalThis.fetch('/local');
function raw(api: APIRequest) { return api.newContext(); }
`;
  expect(await boundaryMessages(acceptable, 'src/domains/catalog/catalog.client.ts')).toEqual([]);
  const errors = await boundaryMessages(invalid, 'src/domains/catalog/catalog.client.ts');
  expect(errors.filter((message) => message === 'module:2')).toHaveLength(2);
  expect(errors.filter((message) => message === 'operation:2').length).toBeGreaterThanOrEqual(3);
});

test('pages and workflows reject hidden assertions but preserve domain prerequisites', async () => {
  const invalid = `
import { expect as verify } from '@playwright/test';
import { strictEqual } from 'node:assert/strict';
verify(true).toBe(true);
strictEqual(1, 1);
`;
  const valid = `
export function assertReady(ready: boolean): void {
  if (!ready) throw new Error('Resource is not initialized');
}
function expect(value: number): number { return value; }
expect(3);
`;
  for (const filePath of [
    'src/domains/catalog/catalog.page.ts',
    'src/workflows/checkout.workflow.ts',
  ]) {
    expect(await boundaryMessages(invalid, filePath)).toContain('assertion:2');
    expect(await boundaryMessages(valid, filePath)).toEqual([]);
  }
  expect(await boundaryMessages(invalid, 'tests/ui/catalog.spec.ts')).not.toContain('assertion:2');
});

test('endpoint declarations require owning modules and static values', async () => {
  const input = `
import { defineEndpoint as endpoint } from '../../core/endpoint.js';
const route = '/products/:id';
export const read = endpoint('GET', route);
`;
  const dynamic = `
import { defineEndpoint } from '../../core/endpoint.js';
function route(): string { return '/products/:id'; }
const create = defineEndpoint;
defineEndpoint('GET', route());
`;
  const owner = 'src/domains/catalog/catalog.endpoints.ts';
  expect(await boundaryMessages(input, owner)).toEqual([]);
  expect(await boundaryMessages(dynamic, owner)).toEqual(['declaration:2', 'declaration:2']);
  expect(await boundaryMessages(input, 'src/domains/catalog/catalog.client.ts')).toEqual([
    'owner:2',
    'owner:2',
  ]);
});
