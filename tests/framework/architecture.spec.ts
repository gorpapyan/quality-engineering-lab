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
