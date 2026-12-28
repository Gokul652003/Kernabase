import test, { after, before, describe } from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';
import jwt from 'jsonwebtoken';
import { Client } from 'pg';
import { Test } from '@nestjs/testing';
import type { INestApplication } from '@nestjs/common';
import type { AppModule as AppModuleType } from '@/app.module';
import { configureApp } from '@/bootstrap';
import { AppConfig } from '@/config/app-config.service';

/** Passwords, sessions and signup against a real PostgreSQL; see tenant-limits.e2e.spec.ts. */
const url = process.env['TEST_DATABASE_URL'];
const STUDIO_DATABASE = 'account_studio';

describe('account security', { skip: url ? false : 'TEST_DATABASE_URL is not set' }, () => {
  let app: INestApplication;
  let config: { allowSignup: boolean };
  let accounts = 0;
  const target = new URL(url ?? 'postgres://unused');

  const post = (path: string, body: object, token?: string) => {
    const pending = request(app.getHttpServer()).post(`/api/auth/${path}`);
    if (token) pending.set('Authorization', `Bearer ${token}`);
    return pending.send(body);
  };
  const statusOf = async (token: string, path = '/api/auth/me') =>
    (await request(app.getHttpServer()).get(path).set('Authorization', `Bearer ${token}`)).status;
  const login = (email: string, password: string) => post('login', { email, password });
  async function account(): Promise<{ email: string; first: string; second: string }> {
    const email = `user${accounts += 1}@example.com`;
    const first = (await post('signup', { email, password: 'old-password' }).expect(201)).body.token;
    const second = (await login(email, 'old-password').expect(201)).body.token;
    return { email, first, second };
  }
  async function asAdmin(database: string, ...statements: string[]): Promise<void> {
    const admin = new Client({
      host: target.hostname, port: Number(target.port), user: target.username, password: target.password, database,
    });
    await admin.connect();
    try {
      for (const statement of statements) await admin.query(statement);
    } finally {
      await admin.end();
    }
  }

  before(async () => {
    await asAdmin('postgres', `DROP DATABASE IF EXISTS ${STUDIO_DATABASE} WITH (FORCE)`, `CREATE DATABASE ${STUDIO_DATABASE}`);
    Object.assign(process.env, {
      PGHOST: target.hostname, PGPORT: target.port, PGUSER: target.username, PGPASSWORD: target.password,
      PGDATABASE: STUDIO_DATABASE, TENANT_POOL_CONNECTION_BUDGET: '5', AUTH_RATE_LIMIT_MAX: '1000',
    });
    const { AppModule } = await import('@/app.module') as { AppModule: typeof AppModuleType };
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = moduleRef.createNestApplication({ bodyParser: false, logger: false });
    config = app.get(AppConfig) as unknown as { allowSignup: boolean };
    configureApp(app, app.get(AppConfig));
    await app.init();
  });

  after(async () => {
    await app?.close();
    await asAdmin('postgres', `DROP DATABASE IF EXISTS ${STUDIO_DATABASE} WITH (FORCE)`);
  });

  test('changing the password replaces it, and signs out every other device', async () => {
    const { email, first, second } = await account();
    const changed = await post('password', { currentPassword: 'old-password', newPassword: 'new-password' }, first).expect(200);

    assert.equal(await statusOf(changed.body.token), 200, 'this device continues with its new token');
    assert.equal(await statusOf(first), 401);
    assert.equal(await statusOf(second), 401);
    assert.equal(await statusOf(second, '/api/projects'), 401, 'refused by every guarded route, not only /me');
    await login(email, 'old-password').expect(401);
    await login(email, 'new-password').expect(201);
  });

  test('a wrong current password changes nothing', async () => {
    const { email, first, second } = await account();
    const refused = await post('password', { currentPassword: 'guess', newPassword: 'new-password' }, first).expect(400);
    // 401 would make the browser drop a session that is still good.
    assert.match(refused.body.message, /current password/i);
    assert.equal(await statusOf(second), 200);
    await login(email, 'old-password').expect(201);
  });

  test('a new password must meet the signup rules', async () => {
    const { first } = await account();
    await post('password', { currentPassword: 'old-password', newPassword: 'short' }, first).expect(400);
  });

  test('of two simultaneous password changes, only one succeeds', async () => {
    const { email, first } = await account();
    const results = await Promise.all(['new-password-a', 'new-password-b'].map(async (newPassword) => ({
      newPassword,
      status: (await post('password', { currentPassword: 'old-password', newPassword }, first)).status,
    })));
    const winners = results.filter((result) => result.status === 200);
    assert.equal(winners.length, 1);
    await login(email, winners[0]!.newPassword).expect(201);
  });

  test('logging out everywhere ends every session, and only that user’s', async () => {
    const { email, first, second } = await account();
    const other = await account();
    await post('logout-all', {}, first).expect(204);
    assert.equal(await statusOf(first), 401);
    assert.equal(await statusOf(second), 401);
    assert.equal(await statusOf(other.first), 200);
    const again = await login(email, 'old-password').expect(201);
    assert.equal(await statusOf(again.body.token), 200);
  });

  test('sessions from before this feature keep working until they are revoked', async () => {
    const { first } = await account();
    const { userId, email } = jwt.decode(first) as { userId: string; email: string };
    const legacy = jwt.sign({ userId, email }, app.get(AppConfig).jwtSecret, { expiresIn: '1h' });
    assert.equal(await statusOf(legacy), 200);
    await post('logout-all', {}, legacy).expect(204);
    assert.equal(await statusOf(legacy), 401);
  });

  test('a deleted account’s session stops working', async () => {
    const { email, first } = await account();
    await asAdmin(STUDIO_DATABASE, `DELETE FROM _studio.users WHERE email = '${email}'`);
    assert.equal(await statusOf(first, '/api/projects'), 401);
  });

  test('both actions need a login', async () => {
    await post('password', { currentPassword: 'old-password', newPassword: 'new-password' }).expect(401);
    await post('logout-all', {}).expect(401);
  });

  test('guessing the current password is limited like login', async () => {
    const response = await post('password', {});
    assert.equal(Number(response.headers['ratelimit-limit']), 1000);
  });

  test('signup can be turned off without affecting existing accounts', async () => {
    const { email } = await account();
    const offered = async () => (await request(app.getHttpServer()).get('/api/auth/config').expect(200)).body;
    assert.deepEqual(await offered(), { signupEnabled: true });
    config.allowSignup = false;
    try {
      assert.deepEqual(await offered(), { signupEnabled: false });
      await post('signup', { email: 'late@example.com', password: 'old-password' }).expect(403);
      // The same answer for a registered address, so it cannot be used to look accounts up.
      await post('signup', { email, password: 'old-password' }).expect(403);
      await login(email, 'old-password').expect(201);
    } finally {
      config.allowSignup = true;
    }
  });
});
