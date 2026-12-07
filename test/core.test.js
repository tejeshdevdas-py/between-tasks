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
    async setItem(key, value) { await setImmediate(); data.set(key, value); }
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

  const pendingLog = counter.logSwitch();
  date = new Date(2026, 11, 8, 0, 0, 0);
  const after = await pendingLog;
  assert.equal(after.today, 0);
  assert.deepEqual(after.days[1], { date: '2026-12-07', count: 4 });
  assert.equal(after.days.at(-1).date, '2026-12-02');
  assert.equal((await counter.logSwitch()).today, 1);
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

test('uses calendar days across a daylight-saving transition and ignores invalid stored counts', async () => {
  const storage = makeStorage([['between-tasks:day:2026-03-08', '-3']]);
  const counter = createCounter({ storage, now: () => new Date(2026, 2, 9, 0, 15) });
  const snapshot = await counter.getSnapshot();
  assert.deepEqual(snapshot.days.slice(0, 3), [
    { date: '2026-03-09', count: 0 }, { date: '2026-03-08', count: 0 }, { date: '2026-03-07', count: 0 }
  ]);
});
