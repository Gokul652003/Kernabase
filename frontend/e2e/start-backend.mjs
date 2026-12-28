// Starts the built backend on a fresh metadata database in the server TEST_DATABASE_URL names.
import { createRequire } from 'node:module';

const DATABASE = 'kernabase_e2e';
const backend = createRequire(new URL('../../backend/package.json', import.meta.url));

const url = process.env.TEST_DATABASE_URL;
if (!url) throw new Error('Set TEST_DATABASE_URL to a disposable PostgreSQL server, never a real one');
const target = new URL(url);

const { Client } = backend('pg');
const admin = new Client({ connectionString: url });
await admin.connect();
await admin.query(`DROP DATABASE IF EXISTS ${DATABASE} WITH (FORCE)`);
await admin.query(`CREATE DATABASE ${DATABASE}`);
await admin.end();

Object.assign(process.env, {
  PGHOST: target.hostname,
  PGPORT: target.port || '5432',
  PGUSER: decodeURIComponent(target.username),
  PGPASSWORD: decodeURIComponent(target.password),
  PGDATABASE: DATABASE,
  TENANT_POOL_CONNECTION_BUDGET: '60',
  // Every test signs up from one address.
  RATE_LIMIT_MAX: '100000',
  AUTH_RATE_LIMIT_MAX: '100000',
});
backend('./dist/main.js');
