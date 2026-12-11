import { appendFile, mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createServer } from 'node:net';
import EmbeddedPostgres from 'embedded-postgres';
import pg from 'pg';
import { createApp } from '../apps/api/app.ts';

async function freePort(): Promise<number> {
  const server = createServer();
  await new Promise<void>((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', resolve);
  });
  const address = server.address();
  if (!address || typeof address === 'string') throw new Error('Could not reserve a database port');
  await new Promise<void>((resolve, reject) =>
    server.close((error) => (error ? reject(error) : resolve())),
  );
  return address.port;
}
export interface Lab {
  close(): Promise<void>;
  remainingRows(): Promise<number>;
  readonly verifierUrl: string;
}
export async function startLab(env: NodeJS.ProcessEnv = process.env): Promise<Lab> {
  const controlToken = env.QE_CONTROL_TOKEN ?? 'qe-local-control-token';
  const providerToken = env.QE_PROVIDER_TOKEN ?? 'qe-local-provider-token';
  const baseUrl = new URL(env.QE_BASE_URL ?? 'http://127.0.0.1:3100');
  if (
    baseUrl.protocol !== 'http:' ||
    baseUrl.hostname !== '127.0.0.1' ||
    baseUrl.pathname !== '/' ||
    baseUrl.username ||
    baseUrl.password ||
    baseUrl.hash ||
    baseUrl.search
  ) {
    throw new Error('Local lab requires a literal loopback HTTP origin');
  }
  const port = Number(baseUrl.port || '80');
  if (!Number.isInteger(port) || port < 1024 || port > 65535)
    throw new Error('Lab requires an unprivileged port');
  const defect = env.QE_DEFECT || undefined;
  if (
    defect !== undefined &&
    defect !== 'price-not-persisted' &&
    defect !== 'authorization-status-drift' &&
    defect !== 'duplicate-payment-effect'
  )
    throw new Error('Unknown controlled defect variant');
  let cluster: EmbeddedPostgres | undefined;
  let directory: string | undefined;
  let app: Awaited<ReturnType<typeof createApp>> | undefined;
  let closed = false;
  async function close(): Promise<void> {
    if (closed) return;
    closed = true;
    try {
      await app?.close();
    } finally {
      try {
        await cluster?.stop();
      } finally {
        if (directory) await rm(directory, { recursive: true, force: true });
      }
    }
  }
  try {
    let databaseUrl = env.DATABASE_URL;
    if (databaseUrl) {
      const db = new URL(databaseUrl);
      if (
        !['127.0.0.1', 'localhost'].includes(db.hostname) ||
        db.pathname !== '/qe' ||
        env.QE_DISPOSABLE_DATABASE !== '1'
      )
        throw new Error(
          'Refusing unmanaged database: use an isolated /qe DB and explicit QE_DISPOSABLE_DATABASE=1',
        );
    } else {
      directory = await mkdtemp(join(tmpdir(), 'qe-lab-'));
      const dbPort = await freePort();
      cluster = new EmbeddedPostgres({
        databaseDir: join(directory, 'pgdata'),
        user: 'qe',
        password: 'qe',
        port: dbPort,
        persistent: true,
        autoRehydrateSymlinks: true,
        onLog: () => {},
        onError: () => {},
      });
      await cluster.initialise();
      await appendFile(
        join(directory, 'pgdata', 'postgresql.conf'),
        "\nunix_socket_directories = ''\nlisten_addresses = '127.0.0.1'\n",
      );
      await cluster.start();
      await cluster.createDatabase('qe');
      databaseUrl = `postgres://qe:qe@127.0.0.1:${dbPort}/qe`;
    }
    app = await createApp({
      databaseUrl,
      controlToken,
      providerToken,
      ...(defect ? { defect } : {}),
    });
    await app.listen({ host: '127.0.0.1', port });
    console.log('Quality Engineering Lab ready on loopback');
    const ownedDatabaseUrl = databaseUrl;
    async function remainingRows(): Promise<number> {
      const client = new pg.Client({
        connectionString: ownedDatabaseUrl,
        connectionTimeoutMillis: 5000,
      });
      await client.connect();
      try {
        const result = await client.query<{ count: number }>(
          'SELECT ((SELECT count(*) FROM tenants) + (SELECT count(*) FROM principals) + (SELECT count(*) FROM products) + (SELECT count(*) FROM orders) + (SELECT count(*) FROM payment_events))::int AS count',
        );
        const count = result.rows[0]?.count;
        if (count === undefined) throw new Error('Cleanup audit did not return a count');
        return count;
      } finally {
        await client.end();
      }
    }
    if ((await remainingRows()) !== 0) throw new Error('Disposable database must start empty');
    return { close, remainingRows, verifierUrl: ownedDatabaseUrl };
  } catch (error) {
    await close();
    throw error;
  }
}
