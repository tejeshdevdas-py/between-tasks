function dateKey(date) {
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${date.getFullYear()}-${month}-${day}`;
}

/** Count switches by local calendar day. A storage adapter may be synchronous or asynchronous. */
export function createCounter({
  storage,
  namespace = 'between-tasks',
  now = () => new Date(),
  withLock = (_key, update) => update()
} = {}) {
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

  async function snapshot() {
    const date = new Date(now().getTime());
    date.setHours(12, 0, 0, 0);
    const dates = [];
    for (let offset = 0; offset < 7; offset++) {
      dates.push(dateKey(date));
      date.setDate(date.getDate() - 1);
    }
    const days = await Promise.all(dates.map(async (day) => ({
      date: day,
      count: await read(`${namespace}:day:${day}`)
    })));
    return { date: days[0].date, today: days[0].count, days, persistent };
  }

  function change(amount) {
    const key = `${namespace}:day:${dateKey(now())}`;
    return serialize(async () => {
      const update = async () => {
        const current = await read(key);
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
