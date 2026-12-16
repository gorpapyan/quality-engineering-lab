import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { test, expect } from '@playwright/test';
import ts from 'typescript';

import { inspectModuleSource, violations } from '../../scripts/check-architecture.ts';

test('architecture guard rejects reverse dependencies and domain cycles', () => {
  expect(
    violations([{ from: 'src/core/transport.ts', to: 'src/domains/catalog/catalog.client.ts' }]),
  ).toContain(
    'Forbidden dependency: src/core/transport.ts -> src/domains/catalog/catalog.client.ts',
  );
  expect(
    violations([
      { from: 'src/domains/catalog/a.ts', to: 'src/domains/catalog/b.ts' },
      { from: 'src/domains/catalog/b.ts', to: 'src/domains/catalog/a.ts' },
    ]).join('\n'),
  ).toContain('Dependency cycle');
  expect(violations([{ from: 'src/domains/catalog/a.ts', to: 'src/core/transport.ts' }])).toEqual(
    [],
  );
});

test('selector modules may flow into UI owners but never transport or other domains', () => {
  const shared = 'src/ui/common.selectors.ts';
  const catalog = 'src/domains/catalog/catalog.selectors.ts';
  const buyer = 'src/domains/orders/buyer.page.ts';
  expect(
    violations([
      { from: buyer, to: shared },
      { from: 'src/domains/catalog/catalog.page.ts', to: catalog },
      { from: 'src/domains/catalog/catalog.page.ts', to: shared },
      { from: 'tests/ui/catalog.spec.ts', to: shared },
    ]),
  ).toEqual([]);
  expect(violations([{ from: buyer, to: catalog }])).toContain(
    `Cross-domain dependency: ${buyer} -> ${catalog}`,
  );
  expect(violations([{ from: 'src/domains/catalog/catalog.client.ts', to: catalog }])).toContain(
    `Selector dependency outside the UI boundary: src/domains/catalog/catalog.client.ts -> ${catalog}`,
  );
  expect(violations([{ from: 'src/core/transport.ts', to: shared }])).toContain(
    `Forbidden dependency: src/core/transport.ts -> ${shared}`,
  );
  expect(violations([{ from: catalog, to: 'src/domains/catalog/catalog.client.ts' }])).toContain(
    `Selector module must not depend on framework behavior: ${catalog} -> src/domains/catalog/catalog.client.ts`,
  );
  expect(violations([{ from: 'tests/api/catalog.spec.ts', to: catalog }])).toContain(
    `Selector dependency outside the UI boundary: tests/api/catalog.spec.ts -> ${catalog}`,
  );
});

test('resolves relative ESM and TS aliases before enforcing dependency direction', () => {
  const root = fileURLToPath(new URL('../../', import.meta.url));
  const file = resolve(root, 'src/core/config.ts');
  const paths = [
    'src/core/config.ts',
    'src/core/transport.ts',
    'src/domains/catalog/catalog.page.ts',
  ];
  const source = ts.createSourceFile(
    file,
    [
      "import type { Transport } from './transport.js';",
      "type PageAlias = import('@lab/catalog/catalog.page.js').CatalogPage;",
      "export { CatalogPage } from '@lab/catalog/catalog.page.js';",
      "await import('@lab/catalog/catalog.page.js');",
    ].join('\n'),
    ts.ScriptTarget.Latest,
    true,
  );
  const inspected = inspectModuleSource(
    source,
    root,
    new Set(paths.map((path) => resolve(root, path))),
    {
      module: ts.ModuleKind.NodeNext,
      moduleResolution: ts.ModuleResolutionKind.NodeNext,
      paths: { '@lab/*': [resolve(root, 'src/domains/*')] },
    },
  );
  expect(inspected.problems).toEqual([]);
  expect(inspected.edges.filter(({ to }) => to === 'src/core/transport.ts')).toHaveLength(1);
  expect(
    inspected.edges.filter(({ to }) => to === 'src/domains/catalog/catalog.page.ts'),
  ).toHaveLength(3);
  expect(violations(inspected.edges)).toContain(
    'Forbidden dependency: src/core/config.ts -> src/domains/catalog/catalog.page.ts',
  );
});

test('fails closed on unresolved and computed modules and CommonJS entry points', () => {
  const root = fileURLToPath(new URL('../../', import.meta.url));
  const file = resolve(root, 'src/core/config.ts');
  const source = ts.createSourceFile(
    file,
    [
      "import { createRequire as load } from 'node:module';",
      "import type { Missing } from '@lab/absent.js';",
      'await import(variable);',
      "require('./transport.js');",
      "module['require']('./transport.js');",
      "import Legacy = require('./transport.js');",
    ].join('\n'),
    ts.ScriptTarget.Latest,
    true,
  );
  const inspected = inspectModuleSource(source, root, new Set([file]), {
    module: ts.ModuleKind.NodeNext,
    moduleResolution: ts.ModuleResolutionKind.NodeNext,
  });
  expect(inspected.edges).toEqual([]);
  expect(inspected.problems).toEqual([
    'CommonJS loading is not allowed: src/core/config.ts',
    'Unresolved module: src/core/config.ts -> @lab/absent.js',
    'Nonliteral dynamic import: src/core/config.ts',
    'CommonJS loading is not allowed: src/core/config.ts',
    'CommonJS loading is not allowed: src/core/config.ts',
    'CommonJS import is not allowed: src/core/config.ts',
  ]);
});

test('domain clients use the transport surface rather than the context constructor', () => {
  const from = 'src/domains/catalog/catalog.client.ts';
  expect(violations([{ from, to: 'src/core/context.ts' }])).toContain(
    `Domain client must acquire requests through Transport: ${from} -> src/core/context.ts`,
  );
  expect(violations([{ from, to: 'src/core/transport.ts' }])).toEqual([]);
  expect(violations([{ from, to: 'src/domains/catalog/catalog.endpoints.ts' }])).toEqual([]);
});

test('only framework tests can import workflow implementations directly', () => {
  const to = 'src/workflows/payment-delivery.workflow.ts';
  expect(violations([{ from: 'tests/framework/payment-delivery.spec.ts', to }])).toEqual([]);
  expect(violations([{ from: 'tests/api/orders.spec.ts', to }])).toContain(
    `Adapter or workflow dependency must be injected via fixtures: tests/api/orders.spec.ts -> ${to}`,
  );
});

test('agent modules cannot import host capabilities, evaluator keys or unreviewed dependencies', () => {
  const root = fileURLToPath(new URL('../../', import.meta.url));
  const file = resolve(root, 'agents/coordinator.ts');
  const source = ts.createSourceFile(
    file,
    [
      "import { createHash } from 'node:crypto';",
      "import { z } from 'zod';",
      "import { readFile } from 'node:fs/promises';",
      "await import('node:child_process');",
      "import { Client } from 'pg';",
      "import type { Role } from './role-prompts.ts';",
      "import { benchmark } from '../evals/benchmark.ts';",
    ].join('\n'),
    ts.ScriptTarget.Latest,
    true,
  );
  const inspected = inspectModuleSource(
    source,
    root,
    new Set([file, resolve(root, 'agents/role-prompts.ts'), resolve(root, 'evals/benchmark.ts')]),
    { module: ts.ModuleKind.NodeNext, moduleResolution: ts.ModuleResolutionKind.NodeNext },
  );
  expect(inspected.problems).toEqual([
    'Forbidden agent builtin: agents/coordinator.ts -> node:fs/promises',
    'Forbidden agent builtin: agents/coordinator.ts -> node:child_process',
    'Forbidden agent package: agents/coordinator.ts -> pg',
  ]);
  expect(violations(inspected.edges)).toContain(
    'Forbidden dependency: agents/coordinator.ts -> evals/benchmark.ts',
  );
});

test('only the prompt registry and its independent registry test may import the manifest directly', () => {
  const root = fileURLToPath(new URL('../../', import.meta.url));
  const accepted = [
    { file: 'agents/prompts/registry.ts', specifier: './manifest.json' },
    {
      file: 'tests/agents/prompt-registry.spec.ts',
      specifier: '../../agents/prompts/manifest.json',
    },
  ];
  const forbidden = { file: 'agents/coordinator.ts', specifier: './prompts/manifest.json' };
  for (const { file, specifier } of accepted) {
    const location = resolve(root, file);
    const source = ts.createSourceFile(
      location,
      `import metadata from '${specifier}' with { type: 'json' };`,
      ts.ScriptTarget.Latest,
      true,
    );
    const result = inspectModuleSource(source, root, new Set([location]), {
      module: ts.ModuleKind.NodeNext,
      moduleResolution: ts.ModuleResolutionKind.NodeNext,
    });
    expect(result.problems).toEqual([]);
    expect(result.edges).toEqual([{ from: file, to: 'agents/prompts/manifest.json' }]);
  }
  const location = resolve(root, forbidden.file);
  const source = ts.createSourceFile(
    location,
    `import metadata from '${forbidden.specifier}' with { type: 'json' };`,
    ts.ScriptTarget.Latest,
    true,
  );
  const result = inspectModuleSource(source, root, new Set([location]), {
    module: ts.ModuleKind.NodeNext,
    moduleResolution: ts.ModuleResolutionKind.NodeNext,
  });
  expect(result.problems).toEqual([
    'Prompt manifest must be consumed through the registry: agents/coordinator.ts',
  ]);
  expect(result.edges).toEqual([]);
});
