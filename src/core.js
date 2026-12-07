function dateKey(date) {
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${date.getFullYear()}-${month}-${day}`;
}

function weekDateKeys(date) {
  const day = new Date(date.getTime());
  day.setHours(12, 0, 0, 0);
  return Array.from({ length: 7 }, () => {
    const key = dateKey(day);
    day.setDate(day.getDate() - 1);
    return key;
  });
}

/** Count switches by local calendar day. A storage adapter may be synchronous or asynchronous. */
export function createCounter({
  storage,
  namespace = 'between-tasks',
  now = () => new Date(),
  withLock = (_key, update) => update()
} = {}) {
  const keyPrefix = `${namespace}:day:`;
  const memory = new Map();
  let persistent = Boolean(storage);
  let pending = Promise.resolve();

  function serialize(operation) {
    const result = pending.then(operation);
    pending = result.catch(() => {});
    return result;
  }

  async function read(key) {
    if (persistent) {
      try {
        const count = Number(await storage.getItem(key));
        memory.set(key, Number.isSafeInteger(count) && count >= 0 ? count : 0);
      } catch {
        persistent = false;
      }
    }
    return memory.get(key) ?? 0;
  }

  async function write(key, count) {
    memory.set(key, count);
    if (persistent) {
      try {
        await storage.setItem(key, String(count));
      } catch {
        persistent = false;
      }
    }
  }

  async function pruneExpired(oldestDay) {
    function isExpired(key) {
      if (typeof key !== 'string' || !key.startsWith(keyPrefix)) return false;
      const day = key.slice(keyPrefix.length);
      if (day >= oldestDay || !/^\d{4}-\d{2}-\d{2}$/.test(day)) return false;
      const timestamp = Date.parse(`${day}T00:00:00Z`);
      return Number.isFinite(timestamp) && new Date(timestamp).toISOString().slice(0, 10) === day;
    }

    for (const key of memory.keys()) {
      if (isExpired(key)) memory.delete(key);
    }
    if (!persistent || typeof storage.getAllKeys !== 'function' || typeof storage.removeItem !== 'function') return;

    let keys;
    try {
      keys = await storage.getAllKeys();
    } catch {
      return; // Retry on a later refresh if the adapter cannot list keys yet.
    }
    if (!Array.isArray(keys)) return;
    await Promise.all(keys.filter(isExpired).map(async (key) => {
      try {
        await withLock(key, () => storage.removeItem(key));
      } catch {
        // A failed deletion can be retried on the next refresh without interrupting the counter.
      }
    }));
  }

  async function snapshot() {
    const dates = weekDateKeys(now());
    await pruneExpired(dates[dates.length - 1]);
    const days = await Promise.all(dates.map(async (day) => ({
      date: day,
      count: await read(keyPrefix + day)
    })));
    return { date: days[0].date, today: days[0].count, days, persistent };
  }

  function change(amount) {
    const day = dateKey(now());
    const key = keyPrefix + day;
    return serialize(async () => {
      const update = async () => {
        const current = await read(key);
        const dates = weekDateKeys(now());
        if (day < dates[dates.length - 1]) return;
        const count = Math.min(Number.MAX_SAFE_INTEGER, Math.max(0, current + amount));
        if (count !== current) await write(key, count);
      };
      if (persistent) await withLock(key, update);
      else await update();
      return snapshot();
    });
  }

  return {
    getSnapshot: () => serialize(snapshot),
    logSwitch: () => change(1),
    undoSwitch: () => change(-1)
  };
}
