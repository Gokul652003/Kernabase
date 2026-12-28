import test, { beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { endSession, getToken, SESSION_ENDED, setToken } from './auth.ts';

let ended = 0;
beforeEach(() => {
  const store = new Map<string, string>();
  ended = 0;
  const page = Object.assign(new EventTarget(), {
    localStorage: {
      getItem: (key: string) => store.get(key) ?? null,
      setItem: (key: string, value: string) => void store.set(key, value),
      removeItem: (key: string) => void store.delete(key),
    },
  });
  page.addEventListener(SESSION_ENDED, () => (ended += 1));
  (globalThis as unknown as { window: unknown }).window = page;
});

test('a refused login is dropped and announced', () => {
  setToken('old');
  endSession('old');
  assert.equal(getToken(), null);
  assert.equal(ended, 1);
});

test('a late refusal of an old login does not drop the new one', () => {
  setToken('new');
  endSession('old');
  assert.equal(getToken(), 'new');
  assert.equal(ended, 0);
});
