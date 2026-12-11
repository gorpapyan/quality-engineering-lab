import { expect, test } from '@playwright/test';

import { TenantFactory } from '../../src/data/tenant.factory.js';

function makeTenant(tenantId: string) {
  return {
    tenantId,
    merchantToken: 'synthetic-merchant',
    buyerToken: 'synthetic-buyer',
    productId: 'synthetic-product',
    priceInCents: 1000,
  };
}

function rejectOneDeletion(id: string): Promise<void> {
  return id === 'tenant-2' ? Promise.reject(new Error('unsafe diagnostic')) : Promise.resolve();
}

test('cleans all owned resources even when one deletion fails', async () => {
  let count = 0;
  const deleted: string[] = [];
  const factory = new TenantFactory({
    createTenant: () => Promise.resolve(makeTenant(`tenant-${++count}`)),
    deleteTenant: (id) => {
      deleted.push(id);
      return rejectOneDeletion(id);
    },
  });

  await factory.createTenant();
  await factory.createTenant();
  await expect(factory.cleanup()).rejects.toThrow(/^Test data cleanup failed for 1 tenant/);
  expect(deleted).toEqual(['tenant-2', 'tenant-1']);
  await expect(factory.createTenant()).rejects.toThrow('already closing');
});

test('waits for in-flight data setup before cleanup', async () => {
  const deleted: string[] = [];
  const factory = new TenantFactory({
    createTenant: async () => {
      await Promise.resolve();
      return makeTenant('late-tenant');
    },
    deleteTenant: (id) => {
      deleted.push(id);
      return Promise.resolve();
    },
  });

  const creating = factory.createTenant();
  const cleaning = factory.cleanup();
  await expect(creating).resolves.toMatchObject({ tenantId: 'late-tenant' });
  await cleaning;
  expect(deleted).toEqual(['late-tenant']);
});
