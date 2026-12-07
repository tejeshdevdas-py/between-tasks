import assert from 'node:assert/strict';
import { setImmediate } from 'node:timers/promises';
import test from 'node:test';
import { createCounter } from '../src/core.js';

const clock = () => new Date(2026, 11, 7, 23, 59, 59, 999);

function makeStorage(entries) {
  const data = new Map(entries);
  return {
    data,
    async getItem(key) { await setImmediate(); return data.get(key) ?? null; },
    async setItem(key, value) { await setImmediate(); data.set(key, value); },
    async getAllKeys() { await setImmediate(); return [...data.keys()]; },
    async removeItem(key) { await setImmediate(); data.delete(key); }
  };
}

test('reads existing counts and shows seven local calendar dates across midnight', async () => {
  let date = clock();
  const storage = makeStorage([
    ['between-tasks:day:2026-12-01', '4'],
    ['between-tasks:day:2026-12-07', '3']
  ]);
  const counter = createCounter({ storage, now: () => date });
  const before = await counter.getSnapshot();
  assert.equal(before.today, 3);
  assert.deepEqual(before.days.map(({ date, count }) => [date, count]), [
    ['2026-12-07', 3], ['2026-12-06', 0], ['2026-12-05', 0], ['2026-12-04', 0],
    ['2026-12-03', 0], ['2026-12-02', 0], ['2026-12-01', 4]
  ]);
  assert.equal(storage.data.get('between-tasks:day:2026-12-01'), '4');

  const pendingLog = counter.logSwitch();
  date = new Date(2026, 11, 8, 0, 0, 0);
  const after = await pendingLog;
  assert.equal(after.today, 0);
  assert.deepEqual(after.days[1], { date: '2026-12-07', count: 4 });
  assert.equal(after.days.at(-1).date, '2026-12-02');
  assert.equal(storage.data.has('between-tasks:day:2026-12-01'), false);
  assert.equal((await counter.logSwitch()).today, 1);
});

test('prunes expired counts on first load and preserves unrelated data and in-window counts', async () => {
  const kept = [
    ['host-app:day:2026-12-01', '4'],
    ['host-app:day:2026-12-07', '3'],
    ['host-app:day:2026-12-08', '2'],
    ['host-app:day:2026-02-31', 'invalid date'],
    ['host-app:day:2026-11-30:note', 'metadata'],
    ['host-app:theme', 'light'],
    ['other-app:day:2026-11-30', '2']
  ];
  const storage = makeStorage([
    ...kept, ['host-app:day:2026-11-30', '6'], ['host-app:day:2025-12-01', '2']
  ]);
  const counter = createCounter({ storage, namespace: 'host-app', now: clock });
  await counter.getSnapshot();
  assert.deepEqual([...storage.data], kept);
});

test('retries a failed expiry while preserving normal counting', async () => {
  const failingKey = 'between-tasks:day:2026-11-29';
  const otherKey = 'between-tasks:day:2026-11-30';
  const storage = makeStorage([[failingKey, '8'], [otherKey, '3']]);
  const remove = storage.removeItem;
  let blocked = true;
  storage.removeItem = async (key) => {
    if (key === failingKey && blocked) throw new Error('Try again later');
    await remove(key);
  };
  const counter = createCounter({ storage, now: clock });
  assert.equal((await counter.logSwitch()).today, 1);
  assert.equal(storage.data.has(failingKey), true);
  assert.equal(storage.data.has(otherKey), false);
  blocked = false;
  assert.equal((await counter.getSnapshot()).today, 1);
  assert.equal(storage.data.has(failingKey), false);
});

test('forgets expired in-memory counts and ignores a queued write that has already expired', async () => {
  let date = clock();
  const counter = createCounter({ now: () => date });
  assert.equal((await counter.logSwitch()).today, 1);
  const queued = counter.logSwitch();
  date = new Date(2026, 11, 14);
  assert.equal((await queued).today, 0);
  date = clock();
  assert.equal((await counter.getSnapshot()).today, 0);
});

test('serializes overlapping async writes, isolates namespaces, and never undoes below zero', async () => {
  const storage = makeStorage();
  const counter = createCounter({ storage, now: clock, namespace: 'host-app' });
  const snapshots = await Promise.all([counter.logSwitch(), counter.logSwitch(), counter.undoSwitch()]);
  assert.deepEqual(snapshots.map(({ today }) => today), [1, 2, 1]);
  const reloaded = createCounter({ storage, now: clock, namespace: 'host-app' });
  assert.equal((await reloaded.getSnapshot()).today, 1);
  assert.equal((await reloaded.undoSwitch()).today, 0);
  assert.equal((await reloaded.undoSwitch()).today, 0);
  assert.equal((await createCounter({ storage, now: clock }).getSnapshot()).today, 0);
});

test('shares writes between counters when provided a host lock', async () => {
  const storage = makeStorage();
  let queue = Promise.resolve();
  const withLock = (key, update) => {
    assert.equal(key, 'between-tasks:day:2026-12-07');
    queue = queue.then(update);
    return queue;
  };
  const first = createCounter({ storage, now: clock, withLock });
  const second = createCounter({ storage, now: clock, withLock });
  await Promise.all([first.logSwitch(), second.logSwitch()]);
  assert.equal((await first.getSnapshot()).today, 2);
});

test('keeps counting in memory when the host storage fails', async () => {
  const counter = createCounter({
    now: clock,
    storage: {
      getItem: () => '8',
      setItem: () => { throw new Error('Storage unavailable'); }
    }
  });
  assert.equal((await counter.getSnapshot()).persistent, true);
  const result = await counter.logSwitch();
  assert.equal(result.today, 9);
  assert.equal(result.persistent, false);
  assert.equal((await counter.undoSwitch()).today, 8);
  assert.equal((await createCounter({ now: clock }).logSwitch()).today, 1);
});

test('supports existing storage adapters with only getItem and setItem', async () => {
  const expiredKey = 'between-tasks:day:2026-11-30';
  const storage = makeStorage([[expiredKey, '8']]);
  const { getItem, setItem } = storage;
  const counter = createCounter({ storage: { getItem, setItem }, now: clock });
  const snapshot = await counter.logSwitch();
  assert.equal(snapshot.today, 1);
  assert.equal(snapshot.persistent, true);
  assert.equal(snapshot.days.some(({ date }) => date === '2026-11-30'), false);
  assert.equal(storage.data.get(expiredKey), '8');
});

test('uses calendar days across a daylight-saving transition and ignores invalid stored counts', async () => {
  const storage = makeStorage([['between-tasks:day:2026-03-08', '-3']]);
  const counter = createCounter({ storage, now: () => new Date(2026, 2, 9, 0, 15) });
  const snapshot = await counter.getSnapshot();
  assert.deepEqual(snapshot.days.slice(0, 3), [
    { date: '2026-03-09', count: 0 }, { date: '2026-03-08', count: 0 }, { date: '2026-03-07', count: 0 }
  ]);
});
