import test, { beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { clearHistory, deleteSaved, loadQueries, recordRun, saveQuery, starterQuery } from './queries.ts';

const store = new Map<string, string>();
beforeEach(() => {
  store.clear();
  (globalThis as unknown as { window: unknown }).window = {
    localStorage: {
      getItem: (key: string) => store.get(key) ?? null,
      setItem: (key: string, value: string) => void store.set(key, value),
    },
  };
});

test('the starter query names a real table, quoted only when it must be', () => {
  assert.equal(starterQuery('public', 'customers'), 'SELECT * FROM customers LIMIT 100;');
  assert.equal(starterQuery('reports', 'daily'), 'SELECT * FROM reports.daily LIMIT 100;');
  assert.equal(starterQuery('public', 'Order "x"'), 'SELECT * FROM "Order ""x""" LIMIT 100;');
  assert.equal(starterQuery('public', 'user'), 'SELECT * FROM "user" LIMIT 100;');
  assert.equal(starterQuery('public', null), 'SELECT now();');
});

test('running a query again moves it to the top instead of repeating it', () => {
  recordRun('p1', 'SELECT 1');
  recordRun('p1', 'SELECT 2');
  recordRun('p1', ' SELECT 1 ');
  assert.deepEqual(loadQueries('p1').history, ['SELECT 1', 'SELECT 2']);
});

test('history keeps only the latest 30', () => {
  for (let i = 0; i < 35; i++) recordRun('p1', `SELECT ${i}`);
  const { history } = loadQueries('p1');
  assert.equal(history.length, 30);
  assert.equal(history[0], 'SELECT 34');
});

test('each project has its own queries', () => {
  recordRun('p1', 'SELECT 1');
  assert.deepEqual(loadQueries('p2'), { history: [], saved: [] });
});

test('saving under an existing name replaces it, and clearing history keeps saved queries', () => {
  saveQuery('p1', 'Report', 'SELECT 1');
  saveQuery('p1', 'Report', 'SELECT 2');
  recordRun('p1', 'SELECT 3');
  clearHistory('p1');
  assert.deepEqual(loadQueries('p1'), { history: [], saved: [{ name: 'Report', sql: 'SELECT 2' }] });
  assert.deepEqual(deleteSaved('p1', 'Report').saved, []);
});

test('damaged storage is treated as empty', () => {
  store.set('kernabase-queries:p1', '{"history":"nope"');
  assert.deepEqual(loadQueries('p1'), { history: [], saved: [] });
  store.set('kernabase-queries:p1', '{"history":"nope","saved":[1]}');
  assert.deepEqual(loadQueries('p1'), { history: [], saved: [] });
});
