import test, { after, before, describe } from 'node:test';
import assert from 'node:assert/strict';
import { Client } from 'pg';
import { ApplicationError } from '@/common/errors/application.error';
import type { AuthedRequest } from '@/common/http/authed-request';
import type { AppConfig } from '@/config/app-config.service';
import { ConnectionRegistry } from '@/db/tenant/connection-registry.service';
import { runInTenantContext } from '@/db/tenant/tenant-context';
import { TenantDatabaseService } from '@/db/tenant/tenant-database.service';
import { SqlService } from '@/sql/sql.service';

/**
 * Limits on tenant queries, against a real PostgreSQL: whether a hostile query is
 * actually stopped cannot be shown with a stub. Needs a disposable server, e.g.
 *
 *   docker run --rm -e POSTGRES_PASSWORD=test -p 55499:5432 postgres:16-alpine
 *   TEST_DATABASE_URL=postgres://postgres:test@localhost:55499/postgres npm test
 */
const url = process.env['TEST_DATABASE_URL'];

const STATEMENT_TIMEOUT_MS = 3000;
const MAX_BYTES = 100_000;

describe('tenant query limits', { skip: url ? false : 'TEST_DATABASE_URL is not set' }, () => {
  let registry: ConnectionRegistry;
  let db: TenantDatabaseService;
  let sql: SqlService;
  let observer: Client;
  let managed: SqlService;

  const inTenant = <T>(work: () => Promise<T>): Promise<T> => new Promise((resolve, reject) => {
    const request = { params: { projectId: 'p1' }, user: { userId: 'u1', email: '' } };
    runInTenantContext(request as unknown as AuthedRequest, () => { work().then(resolve, reject); });
  });
  const run = (query: string) => inTenant(() => sql.run(query));

  /** Waits for every backend running a marked query to be gone from the server. */
  async function assertStopped(marker: string): Promise<void> {
    for (let attempt = 0; attempt < 30; attempt += 1) {
      const { rows } = await observer.query(
        "SELECT 1 FROM pg_stat_activity WHERE state = 'active' AND pid <> pg_backend_pid() AND query LIKE $1",
        [`%${marker}%`],
      );
      if (rows.length === 0) return;
      await new Promise((resolve) => setTimeout(resolve, 100));
    }
    assert.fail(`query ${marker} is still running on the server`);
  }

  const isTooLarge = (error: unknown) => error instanceof ApplicationError && error.code === 'payload_too_large';

  before(async () => {
    const target = new URL(url!);
    const config = {
      postgres: {
        host: target.hostname, port: Number(target.port), user: target.username,
        password: target.password, database: target.pathname.slice(1), max: 1,
      },
      tenantPools: {
        maxPools: 5, maxConnectionsPerPool: 1, connectionBudget: 5, poolIdleTtlMs: 60_000,
        sweepIntervalMs: 60_000, connectionTimeoutMs: 3000, connectionIdleTimeoutMs: 30_000,
      },
      tenantStatementTimeoutMs: STATEMENT_TIMEOUT_MS,
      sqlMaxRows: 10,
      sqlMaxResponseBytes: MAX_BYTES,
    } as AppConfig;
    registry = new ConnectionRegistry(config);
    db = new TenantDatabaseService(registry, {
      getConnectionInfo: async () => ({
        id: 'p1', host: target.hostname, port: Number(target.port), database: target.pathname.slice(1),
        dbUser: target.username, dbPassword: target.password, isManaged: false,
      }),
    }, config);
    sql = new SqlService(db, config);
    observer = new Client({ connectionString: url });
    await observer.connect();

    await observer.query("CREATE ROLE limits_tenant LOGIN PASSWORD 'original'");
    await observer.query('CREATE DATABASE limits_tenant OWNER limits_tenant');
    managed = new SqlService(new TenantDatabaseService(registry, {
      getConnectionInfo: async () => ({
        id: 'p2', host: target.hostname, port: Number(target.port), database: 'limits_tenant',
        dbUser: 'limits_tenant', dbPassword: 'original', isManaged: true,
      }),
    }, config), config);
  });

  after(async () => {
    await registry?.onModuleDestroy();
    await observer?.query('DROP DATABASE IF EXISTS limits_tenant WITH (FORCE)');
    await observer?.query('DROP ROLE IF EXISTS limits_tenant');
    await observer?.end();
  });

  test('a query returning too many rows is cut off instead of being read to the end', async () => {
    const before = process.memoryUsage().rss;
    await assert.rejects(() => run('SELECT g FROM generate_series(1, 3000000) g /* many-rows */'), isTooLarge);
    assert.ok(process.memoryUsage().rss - before < 50_000_000, 'the result was buffered in memory');
    await assertStopped('many-rows');
  });

  test('a single enormous row is cut off before it is buffered', async () => {
    // This message comes only from the limit applied while the reply is arriving.
    await assert.rejects(() => run("SELECT repeat('x', 20000000)"), /too much data/);
  });

  test('work queued after an oversized result is stopped on the server too', async () => {
    await assert.rejects(
      () => run("SET statement_timeout = 0; SELECT repeat('x', 210000); SELECT pg_sleep(12) /* after-oversized */"),
      isTooLarge,
    );
    await assertStopped('after-oversized');
  });

  test('table browsing is protected from enormous values too', async () => {
    await assert.rejects(() => inTenant(() => db.query("SELECT repeat('x', 20000000)")), isTooLarge);
    await assert.rejects(
      () => inTenant(() => db.transaction((tx) => tx.query("SELECT repeat('x', 20000000)"))),
      isTooLarge,
    );
  });

  test('disabling statement_timeout does not outlast the limit', async () => {
    const started = Date.now();
    await assert.rejects(
      () => run('SET statement_timeout = 0; SELECT pg_sleep(12) /* disabled-timeout */'),
      /time limit/,
    );
    assert.ok(Date.now() - started < 7000);
    await assertStopped('disabled-timeout');
  });

  test('a query that swallows cancellation is still stopped on the server', async () => {
    await assert.rejects(() => run(`SET statement_timeout = 0; DO $$ BEGIN
      FOR i IN 1..12 LOOP
        BEGIN PERFORM pg_sleep(1); EXCEPTION WHEN query_canceled THEN NULL; END;
      END LOOP; END $$ /* swallows-cancel */`), /time limit/);
    await assertStopped('swallows-cancel');
  });

  test('changing the project password does not protect a query from being stopped', async () => {
    // COMMIT makes the new password take effect before the query is due to be stopped.
    await assert.rejects(() => inTenant(() => managed.run(`SET statement_timeout = 0;
      ALTER ROLE limits_tenant PASSWORD 'changed'; COMMIT;
      SELECT pg_sleep(12) /* password-changed */`)), /time limit/);
    await assertStopped('password-changed');
  });

  test('settings changed in the SQL editor do not reach later queries', async () => {
    await run('SET statement_timeout = 0');
    assert.deepEqual((await run('SHOW statement_timeout')).rows, [{ statement_timeout: '3s' }]);
    const { rows } = await inTenant(() => db.query('SHOW statement_timeout'));
    assert.deepEqual(rows, [{ statement_timeout: '3s' }]);
  });

  test('a transaction left open in the SQL editor is rolled back', async () => {
    await run('BEGIN; CREATE TABLE left_open (id int)');
    assert.deepEqual((await run("SELECT to_regclass('left_open') AS found")).rows, [{ found: null }]);
  });

  test('a multi-statement script returns the last result', async () => {
    assert.deepEqual(await run('SELECT 1 AS a; SELECT 2 AS b'), { rows: [{ b: 2 }], fields: ['b'], rowCount: 1 });
  });

  test('ordinary queries still work after others were cut off', async () => {
    const { rows } = await inTenant(() => db.query('SELECT $1::int AS n', [7]));
    assert.deepEqual(rows, [{ n: 7 }]);
    await assert.rejects(() => run('SELCT 1'), /syntax error/);
    await assert.rejects(() => run('SELECT pg_sleep(12)'), /statement timeout/);
  });
});
