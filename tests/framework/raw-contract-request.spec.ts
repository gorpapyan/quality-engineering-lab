import { once } from 'node:events';
import { createServer, type Server } from 'node:http';

import { expect, test } from '@playwright/test';

import { readConfig } from '../../src/core/config.js';
import { rawContractRequester } from '../../src/fixtures/raw-contract-request.js';

const token = 'synthetic-contract-bearer';
const operation = {
  kind: 'readProduct',
  productId: '00000000-0000-4000-8000-000000000001',
} as const;
const config = readConfig({ QE_BASE_URL: 'http://127.0.0.1:3122', QE_REQUEST_TIMEOUT_MS: '250' });

function fakeFactory(failure?: 'fetch' | 'json') {
  const calls: Array<{ step: string; detail?: unknown }> = [];
  const leaked = new Error(`Unfiltered Authorization: Bearer ${token}`);
  const request = rawContractRequester(
    {
      newContext: (options) => {
        calls.push({ step: 'initialize', detail: options });
        return Promise.resolve({
          fetch: (url, fetchOptions) => {
            calls.push({ step: 'fetch', detail: { url, ...fetchOptions } });
            if (failure === 'fetch') return Promise.reject(leaked);
            return Promise.resolve({
              status: () => 200,
              json: () => {
                calls.push({ step: 'read' });
                if (failure === 'json') return Promise.reject(leaked);
                return Promise.resolve({ result: 'expected' });
              },
              dispose: () => {
                calls.push({ step: 'response cleanup' });
                return Promise.resolve();
              },
            });
          },
          dispose: () => {
            calls.push({ step: 'context cleanup' });
            return Promise.resolve();
          },
        });
      },
    },
    config,
  );
  return { request, calls };
}

test('raw wire oracle uses an isolated, bounded, non-following session and returns only observations', async () => {
  const { request, calls } = fakeFactory();
  await expect(request(token, operation)).resolves.toEqual({
    status: 200,
    body: { result: 'expected' },
  });
  expect(calls).toEqual([
    {
      step: 'initialize',
      detail: {
        timeout: 250,
        ignoreHTTPSErrors: false,
        extraHTTPHeaders: { authorization: `Bearer ${token}` },
      },
    },
    {
      step: 'fetch',
      detail: expect.objectContaining({
        url: `http://127.0.0.1:3122/products/${operation.productId}`,
        method: 'GET',
        timeout: 250,
        maxRedirects: 0,
        maxRetries: 0,
        failOnStatusCode: false,
      }),
    },
    { step: 'read' },
    { step: 'response cleanup' },
    { step: 'context cleanup' },
  ]);
});

test('disposes owned resources and hides underlying request and parsing errors', async () => {
  const fetchFailure = fakeFactory('fetch');
  await expect(fetchFailure.request(token, operation)).rejects.toThrow(
    /^Raw contract request failed$/u,
  );
  expect(fetchFailure.calls.map(({ step }) => step)).toEqual([
    'initialize',
    'fetch',
    'context cleanup',
  ]);

  const jsonFailure = fakeFactory('json');
  await expect(jsonFailure.request(token, operation)).rejects.toThrow(
    /^Could not read raw contract response$/u,
  );
  expect(jsonFailure.calls.map(({ step }) => step)).toEqual([
    'initialize',
    'fetch',
    'read',
    'response cleanup',
    'context cleanup',
  ]);
});

test('rejects noncanonical or unauthorized targets and malformed identifiers before context creation', async () => {
  let created = 0;
  const spy = {
    newContext: (): Promise<never> => {
      created += 1;
      return Promise.reject(new Error('Context must not be created'));
    },
  };
  for (const baseURL of [
    'https://example.invalid',
    'http://localhost:3122',
    'http://127.1:3122',
    'http://127.0.0.1:3122/wrong-path',
    'http://127.0.0.1:3122/?wrong',
  ]) {
    await expect(
      rawContractRequester(spy, { ...config, baseURL })(token, operation),
    ).rejects.toThrow('canonical literal loopback');
  }
  await expect(
    rawContractRequester(spy, { ...config, local: false })(token, operation),
  ).rejects.toThrow('canonical literal loopback');

  const request = rawContractRequester(spy, config);
  for (const productId of ['../orders', '//example.invalid', '%2F', 'product?id=1']) {
    await expect(request(token, { ...operation, productId })).rejects.toThrow('UUID identifier');
  }
  await expect(request('header\r\nvalue', operation)).rejects.toThrow('valid bearer token');
  expect(created).toBe(0);
});

function originOf(server: Server): string {
  const address = server.address();
  if (address === null || typeof address === 'string') throw new Error('Probe should be listening');
  return `http://127.0.0.1:${address.port}`;
}

async function stop(server: Server): Promise<void> {
  const closed = once(server, 'close');
  server.close();
  server.closeAllConnections();
  await closed;
}

test('does not follow a loopback redirect or share contract cookies between operations', async ({
  playwright,
}) => {
  let redirected = 0;
  const receiver = createServer((_request, response) => {
    redirected += 1;
    response.end();
  }).listen(0, '127.0.0.1');
  await once(receiver, 'listening');

  let attempts = 0;
  let authorized = 0;
  let carriedCookie = false;
  const source = createServer((request, response) => {
    attempts += 1;
    if (request.headers.authorization === `Bearer ${token}`) authorized += 1;
    carriedCookie ||= request.headers.cookie !== undefined;
    response
      .writeHead(302, {
        location: originOf(receiver),
        'set-cookie': 'qe-cookie=private; Path=/',
      })
      .end();
  }).listen(0, '127.0.0.1');

  try {
    await once(source, 'listening');
    const request = rawContractRequester(
      playwright.request,
      readConfig({ QE_BASE_URL: originOf(source) }),
    );
    await expect(request(token, operation, false)).resolves.toEqual({
      status: 302,
      body: undefined,
    });
    await expect(request(token, operation, false)).resolves.toEqual({
      status: 302,
      body: undefined,
    });
    expect(attempts).toBe(2);
    expect(authorized).toBe(2);
    expect(redirected).toBe(0);
    expect(carriedCookie).toBe(false);
  } finally {
    await Promise.all([stop(source), stop(receiver)]);
  }
});

test('public callback raw oracle targets only the reviewed webhook and preserves rejected input', async () => {
  const { request, calls } = fakeFactory();
  const eventId = '00000000-0000-4000-8000-000000000002';
  await expect(
    request(token, {
      kind: 'deliverWebhook',
      eventId,
      orderId: operation.productId,
      status: 'pending',
    }),
  ).resolves.toEqual({ status: 200, body: { result: 'expected' } });
  expect(calls[1]).toEqual({
    step: 'fetch',
    detail: {
      url: 'http://127.0.0.1:3122/webhooks/payments',
      method: 'POST',
      data: { eventId, orderId: operation.productId, status: 'pending' },
      timeout: 250,
      maxRedirects: 0,
      maxRetries: 0,
      failOnStatusCode: false,
    },
  });
});
