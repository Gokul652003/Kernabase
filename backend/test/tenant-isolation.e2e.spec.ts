import test, { after, before, describe } from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';
import { Client } from 'pg';
import { Test } from '@nestjs/testing';
import type { INestApplication } from '@nestjs/common';
import type { AppModule as AppModuleType } from '@/app.module';
import { configureApp } from '@/bootstrap';
import { AppConfig } from '@/config/app-config.service';

/**
 * Proves one user cannot reach another's project, through every way in: the REST API, the
 * SQL editor, MCP, connecting a database, and PostgreSQL directly.
 *
 * Runs the real application against a real, disposable PostgreSQL; see
 * tenant-limits.e2e.spec.ts for how to start one.
 */
const url = process.env['TEST_DATABASE_URL'];

/** A metadata database of its own, as in production, so `postgres` is a separate target. */
const STUDIO_DATABASE = 'isolation_studio';

interface Tenant {
  token: string;
  mcpToken: string;
  projectId: string;
  database: string;
  role: string;
  password: string;
  secret: string;
}

type Method = 'get' | 'post' | 'put' | 'patch' | 'delete';

/**
 * A valid body for every route under a project. Validation runs before the ownership
 * check, so an invalid one would be refused for the wrong reason.
 */
const PROJECT_ROUTES: Record<string, object | undefined> = {
  'GET /api/projects/:projectId': undefined,
  'PATCH /api/projects/:projectId': { name: 'stolen' },
  'DELETE /api/projects/:projectId': undefined,
  'POST /api/projects/:projectId/regenerate-password': undefined,
  'POST /api/projects/:projectId/mcp-token': undefined,
  'DELETE /api/projects/:projectId/mcp-token': undefined,
  'PUT /api/projects/:projectId/mcp-permissions': { allowWrite: true, allowSchema: true },
  'GET /api/projects/:projectId/overview': undefined,
  'GET /api/projects/:projectId/tables': undefined,
  'POST /api/projects/:projectId/tables': { name: 'planted', columns: [{ name: 'id', type: 'integer' }] },
  'DELETE /api/projects/:projectId/tables/:table': undefined,
  'PATCH /api/projects/:projectId/tables/:table': { name: 'renamed' },
  'POST /api/projects/:projectId/tables/:table/columns': { name: 'planted', type: 'text' },
  'PATCH /api/projects/:projectId/tables/:table/columns/:column': { name: 'renamed' },
  'DELETE /api/projects/:projectId/tables/:table/columns/:column': undefined,
  'GET /api/projects/:projectId/tables/:table/schema': undefined,
  'GET /api/projects/:projectId/tables/:table/rows': undefined,
  'POST /api/projects/:projectId/tables/:table/rows': { body: 'planted' },
  'PUT /api/projects/:projectId/tables/:table/rows': { pk: { id: 1 }, values: { body: 'overwritten' } },
  'DELETE /api/projects/:projectId/tables/:table/rows': { pk: { id: 1 } },
  'GET /api/projects/:projectId/tables/:table/rls': undefined,
  'PUT /api/projects/:projectId/tables/:table/rls': { enabled: true },
  'GET /api/projects/:projectId/tables/:table/policies': undefined,
  'POST /api/projects/:projectId/tables/:table/policies': { name: 'planted', command: 'ALL' },
  'DELETE /api/projects/:projectId/tables/:table/policies/:name': undefined,
  'GET /api/projects/:projectId/schemas': undefined,
  'POST /api/projects/:projectId/schemas': { name: 'planted' },
  'DELETE /api/projects/:projectId/schemas/:name': undefined,
  'POST /api/projects/:projectId/sql': { query: 'SELECT * FROM notes' },
};

describe('tenant isolation', { skip: url ? false : 'TEST_DATABASE_URL is not set' }, () => {
  let app: INestApplication;
  let alice: Tenant;
  let bob: Tenant;
  const target = new URL(url ?? 'postgres://unused');

  const send = (method: Method, path: string, token?: string, body?: object) => {
    const pending = request(app.getHttpServer())[method](path);
    if (token) pending.set('Authorization', `Bearer ${token}`);
    return body ? pending.send(body) : pending;
  };
  const sql = (as: Tenant, query: string, projectId = as.projectId) =>
    send('post', `/api/projects/${projectId}/sql`, as.token, { query });
  const mcp = (projectId: string, token: string, method: string, params: object = {}) =>
    send('post', `/api/projects/${projectId}/mcp`, token, { jsonrpc: '2.0', id: 1, method, params })
      .set('Accept', 'application/json, text/event-stream');
  const fill = (path: string, tenant: Tenant) => path
    .replace(':projectId', tenant.projectId).replace(':table', 'notes')
    .replace(':column', 'body').replace(':name', 'public');

  /** Every route the running application serves, as "METHOD /path". */
  function servedRoutes(): string[] {
    const server = app.getHttpAdapter().getInstance();
    const { stack } = (server._router ?? server.router) as {
      stack: { route?: { path: string; methods: Record<string, boolean> } }[];
    };
    return stack.flatMap(({ route }) => (route
      ? Object.keys(route.methods).map((method) => `${method.toUpperCase()} ${route.path}`)
      : []));
  }

  async function createTenant(name: string): Promise<Tenant> {
    const signup = await send('post', '/api/auth/signup', undefined, {
      email: `${name}-${Date.now()}@example.com`, password: 'correct-horse',
    }).expect(201);
    const { token } = signup.body;
    const created = await send('post', '/api/projects/managed', token, { name }).expect(201);
    const { project, password } = created.body;
    const mcpToken = (await send('post', `/api/projects/${project.id}/mcp-token`, token).expect(201)).body.token;
    const tenant: Tenant = {
      token, mcpToken, projectId: project.id, database: project.database, role: project.dbUser, password,
      secret: `${name}-secret`,
    };
    await sql(tenant, `CREATE TABLE notes (id serial PRIMARY KEY, body text);
      INSERT INTO notes (body) VALUES ('${tenant.secret}')`).expect(201);
    return tenant;
  }

  async function assertUntouched(tenant: Tenant): Promise<void> {
    const rows = await send('get', `/api/projects/${tenant.projectId}/tables/notes/rows`, tenant.token).expect(200);
    assert.deepEqual(rows.body.rows, [{ id: 1, body: tenant.secret }]);
    const tables = await send('get', `/api/projects/${tenant.projectId}/tables`, tenant.token).expect(200);
    assert.deepEqual(tables.body.map((table: { name: string }) => table.name), ['notes']);
  }

  const connectAs = async (tenant: Tenant, database: string): Promise<Client> => {
    const client = new Client({
      host: target.hostname, port: Number(target.port), user: tenant.role, password: tenant.password, database,
    });
    client.on('error', () => {});
    await client.connect();
    return client;
  };

  async function asAdmin(...statements: string[]): Promise<void> {
    const admin = new Client({ connectionString: url });
    await admin.connect();
    try {
      for (const statement of statements) await admin.query(statement);
    } finally {
      await admin.end();
    }
  }

  before(async () => {
    await asAdmin(`DROP DATABASE IF EXISTS ${STUDIO_DATABASE} WITH (FORCE)`, `CREATE DATABASE ${STUDIO_DATABASE}`);
    Object.assign(process.env, {
      PGHOST: target.hostname, PGPORT: target.port, PGUSER: target.username, PGPASSWORD: target.password,
      PGDATABASE: STUDIO_DATABASE, TENANT_POOL_CONNECTION_BUDGET: '20',
      RATE_LIMIT_MAX: '100000', AUTH_RATE_LIMIT_MAX: '1000',
      // The most permissive setting, so nothing below passes merely because localhost is private.
      ALLOW_PRIVATE_DATABASE_HOSTS: 'true',
    });
    const { AppModule } = await import('@/app.module') as { AppModule: typeof AppModuleType };
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = moduleRef.createNestApplication({ bodyParser: false, logger: false });
    configureApp(app, app.get(AppConfig));
    await app.listen(0);
    alice = await createTenant('alice');
    bob = await createTenant('bob');
  });

  after(async () => {
    for (const tenant of [alice, bob]) {
      if (tenant) await send('delete', `/api/projects/${tenant.projectId}`, tenant.token);
    }
    await app?.close();
    await asAdmin(`DROP DATABASE IF EXISTS ${STUDIO_DATABASE} WITH (FORCE)`);
  });

  test('every project route is covered here', () => {
    const served = servedRoutes().filter((route) => route.includes(':projectId') && !route.endsWith('/mcp'));
    assert.deepEqual(served.sort(), Object.keys(PROJECT_ROUTES).sort());
  });

  for (const [route, body] of Object.entries(PROJECT_ROUTES)) {
    test(`another user is refused: ${route}`, async () => {
      const [method, path] = route.split(' ') as [string, string];
      const response = await send(method.toLowerCase() as Method, fill(path, alice), bob.token, body);
      // Reported as missing, so project ids cannot be probed.
      assert.equal(response.status, 404);
      assert.equal(response.body.message, 'Project not found');
      await assertUntouched(alice);
    });

    test(`an anonymous caller is refused: ${route}`, async () => {
      const [method, path] = route.split(' ') as [string, string];
      await send(method.toLowerCase() as Method, fill(path, alice), undefined, body).expect(401);
    });
  }

  test('a user sees only their own projects', async () => {
    const response = await send('get', '/api/projects', bob.token).expect(200);
    assert.deepEqual(response.body.map((project: { id: string }) => project.id), [bob.projectId]);
  });

  test('the overview describes only the project’s own tables', async () => {
    const overview = (tenant: Tenant) =>
      send('get', `/api/projects/${tenant.projectId}/overview`, tenant.token).expect(200);
    await sql(bob, 'CREATE SCHEMA extra; CREATE TABLE extra.logs AS SELECT generate_series(1, 5000) AS n; ANALYZE extra.logs')
      .expect(201);
    try {
      const { body } = await overview(bob);
      assert.equal(body.tableCount, 2);
      assert.ok(body.databaseBytes > 0);
      // Largest first, across every schema.
      assert.deepEqual(body.tables.map((t: { schema: string; name: string }) => `${t.schema}.${t.name}`),
        ['extra.logs', 'public.notes']);
      assert.equal(body.tables[0].estimatedRows, 5000);
      assert.ok(body.tables[0].bytes > body.tables[1].bytes);
    } finally {
      await sql(bob, 'DROP SCHEMA extra CASCADE');
    }
    assert.deepEqual((await overview(alice)).body.tables.map((t: { name: string }) => t.name), ['notes']);
  });

  test('the overview of an empty database has a size and no tables', async () => {
    const created = await send('post', '/api/projects/managed', bob.token, { name: 'empty' }).expect(201);
    const path = `/api/projects/${created.body.project.id}`;
    try {
      const { body } = await send('get', `${path}/overview`, bob.token).expect(200);
      assert.deepEqual({ ...body, databaseBytes: 0 }, { databaseBytes: 0, tableCount: 0, tables: [] });
      assert.ok(body.databaseBytes > 0);
    } finally {
      await send('delete', path, bob.token).expect(200);
    }
  });

  test('stored credentials are never included in a project', async () => {
    const response = await send('get', `/api/projects/${alice.projectId}`, alice.token).expect(200);
    assert.ok(!response.text.includes(alice.password));
    assert.ok(!/password|hash/i.test(Object.keys(response.body).join()));
  });

  test('simultaneous requests never cross into each other’s database', async () => {
    // Browsing rows, not the SQL editor: it looks up the current project several times per
    // request, with other requests running in between, which is where a mix-up would show.
    const answers = await Promise.all(Array.from({ length: 40 }, async (_, index) => {
      const tenant = index % 2 ? alice : bob;
      const response = await send('get', `/api/projects/${tenant.projectId}/tables/notes/rows`, tenant.token);
      return { expected: tenant.secret, actual: response.body.rows?.[0]?.body };
    }));
    for (const { expected, actual } of answers) assert.equal(actual, expected);
  });

  test('an MCP token works only for its own project', async () => {
    const call = { name: 'query_rows', arguments: { table: 'notes' } };
    const own = await mcp(alice.projectId, alice.mcpToken, 'tools/call', call).expect(200);
    assert.ok(own.text.includes(alice.secret), 'control: the token works for its own project');

    await mcp(alice.projectId, bob.mcpToken, 'tools/call', call).expect(401);
    await mcp(bob.projectId, alice.mcpToken, 'tools/call', call).expect(401);
  });

  test('login tokens and MCP tokens are not interchangeable', async () => {
    await mcp(alice.projectId, alice.token, 'tools/list').expect(401);
    await send('get', `/api/projects/${alice.projectId}`, alice.mcpToken).expect(401);
  });

  test('a revoked MCP token stops working', async () => {
    const path = `/api/projects/${bob.projectId}/mcp-token`;
    const { token } = (await send('post', path, bob.token).expect(201)).body;
    await mcp(bob.projectId, token, 'tools/list').expect(200);
    await send('delete', path, bob.token).expect(200);
    await mcp(bob.projectId, token, 'tools/list').expect(401);
  });

  test('the SQL editor cannot reach another project or the server', async () => {
    await assertUntouched(alice); // leaves a live session of Alice's to attack
    const attacks = [
      `SET ROLE ${alice.role}`,
      `SET SESSION AUTHORIZATION ${alice.role}`,
      `GRANT ${alice.role} TO ${bob.role}`,
      `ALTER ROLE ${alice.role} PASSWORD 'stolen'`,
      `ALTER ROLE ${bob.role} SUPERUSER`,
      'CREATE ROLE planted',
      `ALTER DATABASE ${alice.database} OWNER TO ${bob.role}`,
      `DROP DATABASE ${alice.database}`,
      `SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE datname = '${alice.database}'`,
      'SELECT * FROM pg_authid',
      "SELECT pg_read_file('/etc/passwd')",
      "COPY (SELECT 1) TO PROGRAM 'true'",
      'CREATE EXTENSION dblink',
      'CREATE EXTENSION postgres_fdw',
    ];
    for (const attack of attacks) {
      const response = await sql(bob, attack);
      assert.equal(response.status, 400, `was allowed: ${attack}`);
      assert.match(response.body.message, /permission denied|must be|only roles with|cannot be/i, attack);
    }
    await assertUntouched(alice);
  });

  test('another project’s running SQL is hidden', async () => {
    const response = await sql(bob, `SELECT query FROM pg_stat_activity WHERE datname = '${alice.database}'`).expect(201);
    assert.ok(response.body.rows.length > 0, 'control: Alice has a session to look at');
    for (const row of response.body.rows) assert.equal(row.query, '<insufficient privilege>');
  });

  test('another user’s database, or the studio’s own, cannot be added as a project', async () => {
    const connect = (database: string) => send('post', '/api/projects', bob.token, {
      name: 'sneaky', host: target.hostname, port: Number(target.port), database,
      dbUser: bob.role, dbPassword: bob.password,
    });
    assert.match((await connect(alice.database).expect(400)).body.message, /permission denied/);
    assert.match((await connect(STUDIO_DATABASE).expect(400)).body.message, /own metadata database/);
  });

  test('a project’s own login cannot open another project’s database', async () => {
    const own = await connectAs(bob, bob.database);
    // PostgreSQL accepts this with a warning, but it must not grant anything.
    await own.query(`GRANT CONNECT ON DATABASE ${alice.database} TO ${bob.role}`);
    await own.end();
    await assert.rejects(() => connectAs(bob, alice.database), /permission denied for database/);
  });

  // An open session on template1 would also block CREATE DATABASE, and so new projects.
  for (const database of [STUDIO_DATABASE, 'postgres', 'template1']) {
    test(`a project’s own login cannot open the shared database ${database}`, async () => {
      await assert.rejects(async () => {
        const client = await connectAs(bob, database);
        await client.end();
      }, /permission denied for database/);
    });
  }

  test('a project’s own login has no rights on the studio’s metadata, even once connected', async () => {
    // Asked as the administrator, since that login cannot connect to ask for itself.
    const studio = new Client({
      host: target.hostname, port: Number(target.port), user: target.username, password: target.password,
      database: STUDIO_DATABASE,
    });
    await studio.connect();
    try {
      const { rows } = await studio.query(
        "SELECT has_schema_privilege($1, '_studio', 'USAGE') AS studio, has_schema_privilege($1, 'public', 'CREATE') AS public",
        [bob.role],
      );
      assert.deepEqual(rows, [{ studio: false, public: false }]);
    } finally {
      await studio.end();
    }
  });
});
