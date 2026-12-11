import { test, expect } from '@playwright/test';
import { violations } from '../../scripts/check-architecture.ts';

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
