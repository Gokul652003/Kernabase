import test from 'node:test';
import assert from 'node:assert/strict';
import { displayCell, formatBytes, formatRowCount, shortType } from './format.ts';

test('sizes use the largest unit that keeps the number readable', () => {
  assert.equal(formatBytes(0), '0 B');
  assert.equal(formatBytes(8192), '8 KB');
  assert.equal(formatBytes(7_654_321), '7.3 MB');
  assert.equal(formatBytes(1024 ** 2 - 1), '1 MB');
  assert.equal(formatBytes(3 * 1024 ** 4), '3 TB');
});

test('row counts are marked as estimates', () => {
  assert.equal(formatRowCount(0), '0 rows');
  assert.equal(formatRowCount(1), '~1 row');
  assert.equal(formatRowCount(12_840), '~12,840 rows');
});

test('long PostgreSQL type names use their usual short form', () => {
  assert.equal(shortType('timestamp with time zone'), 'timestamptz');
  assert.equal(shortType('timestamp without time zone'), 'timestamp');
  assert.equal(shortType('character varying'), 'varchar');
  assert.equal(shortType('numeric'), 'numeric');
});

test('timestamps are readable without changing the moment they describe', () => {
  assert.equal(displayCell('2026-11-02T10:00:00.000Z', 'timestamp with time zone'), '2026-11-02 10:00:00 UTC');
  assert.equal(displayCell('2026-11-02T10:00:00.250Z', 'timestamp with time zone'), '2026-11-02 10:00:00.250 UTC');
});

test('a date hides its time only when there is none', () => {
  assert.equal(displayCell('2026-11-02T00:00:00.000Z', 'date'), '2026-11-02');
  assert.equal(displayCell('2026-11-01T18:30:00.000Z', 'date'), '2026-11-01 18:30:00 UTC');
});

test('text that merely looks like a timestamp is left alone', () => {
  assert.equal(displayCell('2026-11-02T10:00:00.000Z', 'text'), '2026-11-02T10:00:00.000Z');
  assert.equal(displayCell({ a: 1 }, 'jsonb'), '{"a":1}');
});
