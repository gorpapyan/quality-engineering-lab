import { once } from 'node:events';
import { createServer, type Server } from 'node:http';

import { expect, test } from '@playwright/test';
import { z } from 'zod';

import { readConfig } from '../../src/core/config.js';
import { defineEndpoint } from '../../src/core/endpoint.js';
import { withTransport } from '../../src/core/context.js';

const diagnostics = z.object({
  authorization: z.string(),
  cookie: z.string(),
  requestId: z.string().uuid(),
});

function createDiagnosticServer(): Server {
  return createServer((request, response) => {
    if (request.url === '/seed-cookie') {
      response.setHeader('set-cookie', 'qe-cookie=owned; Path=/');
    }
    response.setHeader('content-type', 'application/json');
    response.end(
      JSON.stringify({
        authorization: request.headers.authorization ?? '',
        cookie: request.headers.cookie ?? '',
        requestId: request.headers['x-request-id'],
      }),
    );
  });
}

function listeningOrigin(server: Server): string {
  const address = server.address();
  if (address === null || typeof address === 'string') {
    throw new Error('Diagnostic service has no loopback port');
  }
  return `http://127.0.0.1:${address.port}`;
}

test('isolates cookie jars and immutable bearer headers for concurrent roles', async ({
  playwright,
}) => {
  const server = createDiagnosticServer().listen(0, '127.0.0.1');
  await once(server, 'listening');

  const config = readConfig({ QE_BASE_URL: listeningOrigin(server) });
  const seed = defineEndpoint('GET', '/seed-cookie').request({});
  const check = defineEndpoint('GET', '/echo').request({});

  try {
    await withTransport(playwright.request, config, 'merchant-synthetic', async (merchant) => {
      const first = await merchant.json(seed, [200], diagnostics);

      await withTransport(playwright.request, config, 'buyer-synthetic', async (buyer) => {
        const [merchantEcho, buyerEcho] = await Promise.all([
          merchant.json(check, [200], diagnostics),
          buyer.json(check, [200], diagnostics),
        ]);

        expect(first.requestId).not.toBe(merchantEcho.requestId);
        expect(merchantEcho).toMatchObject({
          authorization: 'Bearer merchant-synthetic',
          cookie: 'qe-cookie=owned',
        });
        expect(buyerEcho).toMatchObject({
          authorization: 'Bearer buyer-synthetic',
          cookie: '',
        });
      });
    });
  } finally {
    const closed = once(server, 'close');
    server.close();
    server.closeAllConnections();
    await closed;
  }
});
