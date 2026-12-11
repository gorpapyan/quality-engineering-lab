import { expect, test } from '@playwright/test';
import { z } from 'zod';

import { pathSegment, Transport } from '../../src/core/transport.js';

const REQUEST = { method: 'GET', route: '/products/:id', path: '/products/private-id' } as const;
const responseSchema = z.object({ priceInCents: z.number() });

test('validates JSON and disposes the response without following redirects', async () => {
  let disposed = false;
  let outgoing: unknown;
  const fake = new Transport(
    {
      fetch: (path, options) => {
        outgoing = { path, ...options };
        return Promise.resolve({
          status: () => 200,
          json: () => Promise.resolve({ priceInCents: 2500 }),
          dispose: () => {
            disposed = true;
            return Promise.resolve();
          },
        });
      },
    },
    250,
  );

  await expect(fake.json(REQUEST, [200], responseSchema)).resolves.toEqual({ priceInCents: 2500 });
  expect(disposed).toBe(true);
  expect(outgoing).toMatchObject({
    path: REQUEST.path,
    method: 'GET',
    maxRedirects: 0,
    maxRetries: 0,
    timeout: 250,
  });
});

test('reports static route and status without body, credential, or resource value', async () => {
  const fake = new Transport(
    {
      fetch: () =>
        Promise.resolve({
          status: () => 200,
          json: () => Promise.resolve({ priceInCents: 'secret-value' }),
          dispose: () => Promise.resolve(),
        }),
    },
    250,
  );

  await expect(fake.json(REQUEST, [200], responseSchema)).rejects.toThrow(
    /^GET \/products\/:id: invalid-contract status=200 requestId=[a-f\d-]+ runId=[a-f\d-]+ payload=none$/,
  );
});

test('sanitizes transport errors before reporting', async () => {
  const fake = new Transport(
    {
      fetch: () => Promise.reject(new Error('Authorization: Bearer private-token-value')),
    },
    250,
  );
  await expect(fake.status(REQUEST)).rejects.toThrow(
    /^GET \/products\/:id: network requestId=[a-f\d-]+ runId=[a-f\d-]+ payload=none$/,
  );
});

test('reports unexpected status while allowing explicit negative status assertions', async () => {
  let jsonReads = 0;
  const fake = new Transport(
    {
      fetch: () =>
        Promise.resolve({
          status: () => 403,
          json: () => {
            jsonReads += 1;
            return Promise.resolve({});
          },
          dispose: () => Promise.resolve(),
        }),
    },
    250,
  );
  await expect(fake.status(REQUEST)).resolves.toBe(403);
  await expect(fake.json(REQUEST, [200], responseSchema)).rejects.toThrow('unexpected-status');
  expect(jsonReads).toBe(0);
});

test('rejects absolute, protocol-relative, and traversal requests', async () => {
  let requests = 0;
  const fake = new Transport(
    {
      fetch: () => {
        requests += 1;
        return Promise.reject(new Error('not expected'));
      },
    },
    250,
  );
  for (const path of ['https://example.com', '//example.com', '/products/../payments']) {
    await expect(fake.status({ ...REQUEST, path })).rejects.toThrow('same-origin');
  }
  expect(() => pathSegment('product/a')).toThrow('Invalid resource identifier');
  expect(requests).toBe(0);
});

test('rejects unclassified diagnostic labels without leaking path, body, or transport messages', async () => {
  const fake = new Transport(
    {
      fetch: () => Promise.reject(new Error('private upstream failure')),
    },
    250,
  );
  await expect(
    fake.status({
      method: 'POST',
      route: '/leaked-token',
      path: '/private-resource',
      data: { password: 'private-payload' },
    }),
  ).rejects.toThrow(
    /^POST \(unclassified\): network requestId=[a-f\d-]+ runId=[a-f\d-]+ payload=object$/,
  );
});

test('distinguishes response cleanup failure without exposing the error', async () => {
  const fake = new Transport(
    {
      fetch: () =>
        Promise.resolve({
          status: () => 200,
          json: () => Promise.resolve({}),
          dispose: () => Promise.reject(new Error('private cleanup details')),
        }),
    },
    250,
  );
  await expect(fake.status(REQUEST)).rejects.toThrow(
    /^GET \/products\/:id: cleanup requestId=[a-f\d-]+ runId=[a-f\d-]+ payload=none$/,
  );
});
