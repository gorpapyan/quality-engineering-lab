import { appendFile, mkdtemp, rm } from 'node:fs/promises';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import EmbeddedPostgres from 'embedded-postgres';
import pg from 'pg';
import { expect, test } from '@playwright/test';

import { MarketplaceDbVerifier } from '../../src/adapters/marketplace-db.js';
import { releaseAfter } from '../../src/core/resource.js';

test('database verifier rejects alternate targets and URL options overriding owned query policy', () => {
  const origin = 'postgres://127.0.0.1:5432';
  expect(() => new MarketplaceDbVerifier(`${origin}/qe`)).not.toThrow();
  for (const invalidUrl of [
    `${origin}/other`,
    `${origin}/qe?statement_timeout=0`,
    `${origin}/qe?options=-c%20default_transaction_read_only%3Doff`,
    'postgres://example.test:5432/qe',
  ]) {
    expect(() => new MarketplaceDbVerifier(invalidUrl)).toThrow(
      'Database verification is restricted to the disposable local lab',
    );
  }
});

const MAX_QUERY_ELAPSED_MS = 5_000;

async function findLoopbackPort(): Promise<number> {
  const socket = createServer();
  await new Promise<void>((resolve, reject) => {
    socket.once('error', reject);
    socket.listen(0, '127.0.0.1', resolve);
  });
  const address = socket.address();
  await new Promise<void>((resolve, reject) =>
    socket.close((error) => (error ? reject(error) : resolve())),
  );
  if (!address || typeof address === 'string') throw new Error('Loopback port was not assigned');
  return address.port;
}

async function withIsolatedDatabase(use: (url: string) => Promise<void>): Promise<void> {
  // The lock never touches a shared integration database or another parallel worker.
  const port = await findLoopbackPort();
  const directory = await mkdtemp(join(tmpdir(), 'qe-verifier-timeout-'));
  const databaseDir = join(directory, 'pgdata');
  const cluster = new EmbeddedPostgres({
    databaseDir,
    user: 'qe',
    password: 'qe',
    port,
    persistent: true,
    autoRehydrateSymlinks: true,
    onLog: () => {},
    onError: () => {},
  });
  let started = false;
  try {
    await cluster.initialise();
    await appendFile(
      join(databaseDir, 'postgresql.conf'),
      "\nunix_socket_directories = ''\nlisten_addresses = '127.0.0.1'\n",
    );
    await cluster.start();
    started = true;
    await cluster.createDatabase('qe');

    const url = `postgres://qe:qe@127.0.0.1:${port}/qe`;
    await use(url);
  } finally {
    try {
      if (started) await cluster.stop();
    } finally {
      await rm(directory, { recursive: true, force: true });
    }
  }
}

test('a blocked price lookup stays bounded and its error survives a failed cleanup', async () => {
  await withIsolatedDatabase(async (url) => {
    const owner = new pg.Client({ connectionString: url, connectionTimeoutMillis: 5_000 });
    try {
      await owner.connect();
      await owner.query(
        'CREATE TABLE orders (id text PRIMARY KEY, tenant_id text NOT NULL, price_in_cents int NOT NULL)',
      );
      await owner.query('INSERT INTO orders VALUES ($1, $2, $3)', [
        'test-order',
        'test-tenant',
        1299,
      ]);
      await owner.query('BEGIN');
      await owner.query('LOCK TABLE orders IN ACCESS EXCLUSIVE MODE');

      const verifier = new MarketplaceDbVerifier(url);
      let elapsed = 0;
      const result: unknown = await releaseAfter(
        async () => {
          await verifier.connect();
          const start = performance.now();
          try {
            return await verifier.orderPrice('test-tenant', 'test-order');
          } finally {
            elapsed = performance.now() - start;
          }
        },
        async () => {
          // Close the real connection before synthesizing the teardown failure.
          await verifier.close();
          throw new Error('internal fixture cleanup detail');
        },
        () => new Error('Database verifier cleanup failed'),
      ).catch((error: unknown) => error);

      expect(elapsed).toBeLessThan(MAX_QUERY_ELAPSED_MS);
      expect(result).toBeInstanceOf(AggregateError);
      expect(result).toMatchObject({
        errors: [
          new Error('Database verification query timed out or was cancelled'),
          new Error('Database verifier cleanup failed'),
        ],
      });

      await owner.query('ROLLBACK');
      const recovered = new MarketplaceDbVerifier(url);
      const price = await releaseAfter(
        async () => {
          await recovered.connect();
          return recovered.orderPrice('test-tenant', 'test-order');
        },
        () => recovered.close(),
        () => new Error('Database verifier cleanup failed'),
      );
      expect(price).toBe(1299);
    } finally {
      await owner.end();
    }
  });
});
