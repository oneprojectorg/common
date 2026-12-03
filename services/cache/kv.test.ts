import type { Mock } from 'vitest';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

// Tracks the fake Redis state that the tests configure between runs. Lives at
// module scope so the `vi.mock('redis', …)` factory (which is hoisted above
// imports) can close over it.
type FakeRedis = {
  isOpen: boolean;
  // node-redis exposes both: `isOpen` is the socket, `isReady` means the client
  // accepts commands. `tryGetFromRedis` gates on `isReady`.
  isReady: boolean;
  on: Mock;
  once: Mock;
  off: Mock;
  connect: Mock;
  get: Mock<(key: string) => Promise<string | null>>;
  setEx: Mock<(key: string, ttl: number, data: string) => Promise<unknown>>;
  del: Mock<(key: string) => Promise<unknown>>;
  set: Mock<
    (key: string, data: string, options: unknown) => Promise<string | null>
  >;
  eval: Mock<(script: string, options: unknown) => Promise<unknown>>;
  withAbortSignal: (signal: AbortSignal) => {
    get: (key: string) => Promise<string | null>;
    setEx: (key: string, ttl: number, data: string) => Promise<unknown>;
    del: (key: string) => Promise<unknown>;
    set: (
      key: string,
      data: string,
      options: unknown,
    ) => Promise<string | null>;
    eval: (script: string, options: unknown) => Promise<unknown>;
  };
};

const fakeRedis: FakeRedis = {
  isOpen: true,
  isReady: true,
  on: vi.fn(),
  once: vi.fn(),
  off: vi.fn(),
  connect: vi.fn(),
  get: vi.fn<(key: string) => Promise<string | null>>(),
  setEx: vi.fn<(key: string, ttl: number, data: string) => Promise<unknown>>(),
  del: vi.fn<(key: string) => Promise<unknown>>(),
  set: vi.fn<
    (key: string, data: string, options: unknown) => Promise<string | null>
  >(),
  eval: vi.fn<(script: string, options: unknown) => Promise<unknown>>(),
  // Real node-redis returns a proxy client scoped to the AbortSignal. The
  // shim here calls the underlying mock but races it against the signal,
  // so a signal that fires before the get/set/del resolves rejects the
  // operation (mimicking the per-command socket timeout).
  withAbortSignal: (signal: AbortSignal) => ({
    get: (key: string) => raceWithSignal(fakeRedis.get(key), signal),
    setEx: (key: string, ttl: number, data: string) =>
      raceWithSignal(fakeRedis.setEx(key, ttl, data), signal),
    del: (key: string) => raceWithSignal(fakeRedis.del(key), signal),
    set: (key: string, data: string, options: unknown) =>
      raceWithSignal(fakeRedis.set(key, data, options), signal),
    eval: (script: string, options: unknown) =>
      raceWithSignal(fakeRedis.eval(script, options), signal),
  }),
};

vi.mock('redis', () => ({
  createClient: () => fakeRedis,
}));

vi.mock('@vercel/functions', () => ({
  waitUntil: (p: Promise<unknown>) => p,
}));

vi.mock('@op/logging', () => ({
  logger: { error: vi.fn(), info: vi.fn(), warn: vi.fn(), debug: vi.fn() },
  metrics: {
    getMeter: () => ({
      createCounter: () => ({ add: vi.fn() }),
    }),
  },
}));

vi.mock('@op/core', () => ({
  OPURLConfig: () => ({ IS_PRODUCTION: false }),
}));

process.env.REDIS_URL = 'redis://localhost:6379';

// Imported AFTER the mocks so kv.ts picks up the fake redis client and the
// mocked logger/metrics modules.
const {
  cache,
  deleteIfEqualsWithStatus,
  expireIfEqualsWithStatus,
  get,
  getWithStatus,
  incrementWithStatus,
  set,
  setIfAbsentWithStatus,
  setWithStatus,
} = await import('./kv');
const { cacheMetrics } = await import('./metrics');

function raceWithSignal<T>(p: Promise<T>, signal: AbortSignal): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    if (signal.aborted) {
      reject(Object.assign(new Error('aborted'), { name: 'AbortError' }));
      return;
    }
    const onAbort = () =>
      reject(Object.assign(new Error('aborted'), { name: 'AbortError' }));
    signal.addEventListener('abort', onAbort, { once: true });
    p.then(
      (value) => {
        signal.removeEventListener('abort', onAbort);
        resolve(value);
      },
      (err) => {
        signal.removeEventListener('abort', onAbort);
        reject(err);
      },
    );
  });
}

describe('cache() — Redis tier metrics', () => {
  let recordHit: ReturnType<typeof vi.spyOn>;
  let recordMiss: ReturnType<typeof vi.spyOn>;
  let recordTimeout: ReturnType<typeof vi.spyOn>;
  let recordError: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    fakeRedis.isReady = true;
    fakeRedis.get.mockReset();
    fakeRedis.setEx.mockReset();
    fakeRedis.del.mockReset();
    recordHit = vi.spyOn(cacheMetrics, 'recordHit');
    recordMiss = vi.spyOn(cacheMetrics, 'recordMiss');
    recordTimeout = vi.spyOn(cacheMetrics, 'recordTimeout');
    recordError = vi.spyOn(cacheMetrics, 'recordError');
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('records a redis hit and returns the cached value', async () => {
    fakeRedis.get.mockResolvedValue(JSON.stringify({ ok: true }));

    const fetcher = vi.fn();
    const value = await cache({
      type: 'platform',
      // unique param so the in-process memcache from an earlier test does not leak.
      params: ['hit-1'],
      options: { skipMemCache: true },
      fetch: fetcher,
    });

    expect(value).toEqual({ ok: true });
    expect(fetcher).not.toHaveBeenCalled();
    expect(recordHit).toHaveBeenCalledWith({
      type: 'kv',
      source: 'redis',
      keyType: 'platform',
    });
    expect(recordTimeout).not.toHaveBeenCalled();
    expect(recordMiss).not.toHaveBeenCalled();
  });

  it('records a true miss (redis returned null) and falls back to fetch', async () => {
    fakeRedis.get.mockResolvedValue(null);
    fakeRedis.setEx.mockResolvedValue('OK');

    const fetcher = vi.fn().mockResolvedValue('from-db');
    const value = await cache({
      type: 'platform',
      params: ['miss-1'],
      options: { skipMemCache: true },
      fetch: fetcher,
    });

    expect(value).toBe('from-db');
    expect(fetcher).toHaveBeenCalledOnce();
    expect(recordMiss).toHaveBeenCalledWith('platform');
    expect(recordTimeout).not.toHaveBeenCalled();
  });

  it('does not collapse "/" in exact-identifier keys (decision slug aliasing)', async () => {
    fakeRedis.get.mockResolvedValue(null);
    fakeRedis.setEx.mockResolvedValue('OK');

    const fetcher = vi.fn().mockResolvedValue('row');
    // A crafted slug like "crafted/victim-slug" must NOT read/write the same
    // key as "victim-slug" — 'decision' is a FULL_KEY_TYPES member because its
    // first param can be caller-supplied request input.
    await cache({
      type: 'decision',
      params: ['crafted/victim-slug', 'slugProfile'],
      options: { skipMemCache: true },
      fetch: fetcher,
    });
    await cache({
      type: 'decision',
      params: ['victim-slug', 'slugProfile'],
      options: { skipMemCache: true },
      fetch: fetcher,
    });

    const requestedKeys = fakeRedis.get.mock.calls.map(([key]) => key);
    expect(requestedKeys).toEqual([
      'dev/v1/common/decision/crafted/victim-slug:slugProfile',
      'dev/v1/common/decision/victim-slug:slugProfile',
    ]);
  });

  it('records a command timeout (not a miss) when Redis is too slow', async () => {
    // A redis.get that never resolves forces the per-command AbortSignal
    // (REDIS_COMMAND_TIMEOUT_MS = 50ms) to fire. The cache layer should
    // surface that as `recordTimeout({layer:'command'})`, NOT recordMiss.
    fakeRedis.get.mockImplementation(() => new Promise<string>(() => {}));
    fakeRedis.setEx.mockResolvedValue('OK');

    const fetcher = vi.fn().mockResolvedValue('from-db');
    const value = await cache({
      type: 'platform',
      params: ['timeout-1'],
      options: { skipMemCache: true },
      fetch: fetcher,
    });

    expect(value).toBe('from-db');
    expect(fetcher).toHaveBeenCalledOnce();
    expect(recordTimeout).toHaveBeenCalledWith({
      layer: 'command',
      keyType: 'platform',
    });
    expect(recordMiss).not.toHaveBeenCalled();
    expect(recordHit).not.toHaveBeenCalled();
  });

  it('records an error (not a timeout) when redis.get rejects with a non-abort error', async () => {
    fakeRedis.get.mockRejectedValue(new Error('connection refused'));
    fakeRedis.setEx.mockResolvedValue('OK');

    const fetcher = vi.fn().mockResolvedValue('from-db');
    const value = await cache({
      type: 'platform',
      params: ['err-1'],
      options: { skipMemCache: true },
      fetch: fetcher,
    });

    expect(value).toBe('from-db');
    expect(recordError).toHaveBeenCalledWith('get');
    expect(recordMiss).toHaveBeenCalledWith('platform');
    expect(recordTimeout).not.toHaveBeenCalled();
  });
});

describe('cache() — in-process LRU (L1)', () => {
  beforeEach(() => {
    fakeRedis.isReady = true;
    fakeRedis.get.mockReset();
    fakeRedis.setEx.mockReset();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('serves a repeat read from the L1 LRU without re-consulting Redis or fetch', async () => {
    fakeRedis.get.mockResolvedValue(null);
    fakeRedis.setEx.mockResolvedValue('OK');

    const fetcher = vi.fn().mockResolvedValue('db-value');

    // First read: Redis miss → fetch → populates L1.
    const first = await cache({
      type: 'platform',
      params: ['lru-1'],
      fetch: fetcher,
    });
    expect(first).toBe('db-value');
    expect(fetcher).toHaveBeenCalledOnce();

    const redisGetsAfterFirst = fakeRedis.get.mock.calls.length;

    // Second read of the same key: should hit the in-process LRU and skip
    // both the fetch function and Redis entirely.
    const second = await cache({
      type: 'platform',
      params: ['lru-1'],
      fetch: fetcher,
    });
    expect(second).toBe('db-value');
    expect(fetcher).toHaveBeenCalledOnce();
    expect(fakeRedis.get.mock.calls.length).toBe(redisGetsAfterFirst);
  });

  it('keeps skipMemCache off the L1 while Redis is ready, so Redis alone bounds staleness', async () => {
    fakeRedis.get.mockResolvedValue(null);
    fakeRedis.setEx.mockResolvedValue('OK');

    const fetcher = vi.fn().mockResolvedValue('db-value');
    const read = () =>
      cache({
        type: 'platform',
        params: ['skip-l1-ready-1'],
        options: { skipMemCache: true },
        fetch: fetcher,
      });

    await expect(read()).resolves.toBe('db-value');
    await expect(read()).resolves.toBe('db-value');
    expect(fetcher).toHaveBeenCalledTimes(2);
  });

  it('does not serve a Redis hit from the L1 after Redis drops, for a skipMemCache caller', async () => {
    fakeRedis.get.mockResolvedValue(JSON.stringify('redis-value'));

    const fetcher = vi.fn().mockResolvedValue('fresh-value');
    // A dynamic caller skips the L1 only while Redis is ready, as
    // `isServerFeatureEnabled` does through `isRedisAvailable()`.
    const read = (skipMemCache: boolean) =>
      cache({
        type: 'platform',
        params: ['skip-l1-hit-then-drop-1'],
        options: { skipMemCache },
        fetch: fetcher,
      });

    await expect(read(true)).resolves.toBe('redis-value');

    // Redis drops; the caller falls back to the L1. The Redis hit must not
    // have left an L1 copy, or its restarted clock would stretch the bound.
    fakeRedis.isReady = false;
    await expect(read(false)).resolves.toBe('fresh-value');
    expect(fetcher).toHaveBeenCalledOnce();
  });

  it('always fetches for a skipMemCache caller while the Redis client is not ready', async () => {
    fakeRedis.isReady = false;

    const fetcher = vi.fn().mockResolvedValue('db-value');
    const read = () =>
      cache({
        type: 'platform',
        params: ['skip-l1-not-ready-1'],
        options: { skipMemCache: true },
        fetch: fetcher,
      });

    await expect(read()).resolves.toBe('db-value');
    await expect(read()).resolves.toBe('db-value');
    expect(fetcher).toHaveBeenCalledTimes(2);
  });
});

describe('isRedisAvailable()', () => {
  it('answers true only while the client is ready', async () => {
    const { isRedisAvailable } = await import('./kv');

    fakeRedis.isReady = true;
    expect(isRedisAvailable()).toBe(true);

    fakeRedis.isReady = false;
    expect(isRedisAvailable()).toBe(false);
  });
});

describe('get()', () => {
  beforeEach(() => {
    fakeRedis.isReady = true;
    fakeRedis.get.mockReset();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('returns the parsed value on hit', async () => {
    fakeRedis.get.mockResolvedValue(JSON.stringify({ id: 1 }));
    await expect(get('some-key')).resolves.toEqual({ id: 1 });
  });

  it('returns null on a Redis miss', async () => {
    fakeRedis.get.mockResolvedValue(null);
    await expect(get('some-key')).resolves.toBeNull();
  });

  it('returns null on a command timeout (does not throw to callers)', async () => {
    fakeRedis.get.mockImplementation(() => new Promise<string>(() => {}));
    await expect(get('some-key')).resolves.toBeNull();
  });

  it('returns null on a non-timeout error (does not throw)', async () => {
    fakeRedis.get.mockRejectedValue(new Error('boom'));
    await expect(get('some-key')).resolves.toBeNull();
  });
});

describe('getWithStatus()', () => {
  beforeEach(() => {
    fakeRedis.isOpen = true;
    fakeRedis.isReady = true;
    fakeRedis.get.mockReset();
    fakeRedis.once.mockReset();
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
    fakeRedis.isOpen = true;
    fakeRedis.isReady = true;
  });

  it('reports a hit with the parsed value', async () => {
    fakeRedis.get.mockResolvedValue(JSON.stringify({ id: 1 }));
    await expect(getWithStatus('k')).resolves.toEqual({
      status: 'hit',
      data: { id: 1 },
    });
  });

  it('reports a miss when Redis answers and holds nothing', async () => {
    fakeRedis.get.mockResolvedValue(null);
    await expect(getWithStatus('k')).resolves.toEqual({ status: 'miss' });
  });

  // The distinction this function exists for. A caller holding cache-only state
  // must not read either of the next two as "the key is absent".
  it('reports a timeout when the command outruns its signal', async () => {
    fakeRedis.get.mockImplementation(() => new Promise<string>(() => {}));
    await expect(getWithStatus('k')).resolves.toEqual({ status: 'timeout' });
  });

  it('reports an error when the command rejects on a ready client', async () => {
    fakeRedis.get.mockRejectedValue(new Error('boom'));
    await expect(getWithStatus('k')).resolves.toEqual({ status: 'error' });
  });

  // A client that never became ready means this deployment has no working
  // cache. That supports no claim about one key, so it answers as a miss and
  // the caller degrades instead of reporting an error for every read.
  it('reports a miss when a connecting client is not ready within the wait', async () => {
    vi.useFakeTimers();
    fakeRedis.isReady = false;
    const result = getWithStatus('k');
    await vi.advanceTimersByTimeAsync(2_000);
    await expect(result).resolves.toEqual({ status: 'miss' });
    expect(fakeRedis.get).not.toHaveBeenCalled();
  });

  it('reports a miss at once, without waiting, when the client has closed', async () => {
    fakeRedis.isOpen = false;
    fakeRedis.isReady = false;
    await expect(getWithStatus('k')).resolves.toEqual({ status: 'miss' });
    expect(fakeRedis.once).not.toHaveBeenCalled();
    expect(fakeRedis.get).not.toHaveBeenCalled();
  });
});

describe('set()', () => {
  let recordTimeout: ReturnType<typeof vi.spyOn>;
  let recordError: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    fakeRedis.setEx.mockReset();
    fakeRedis.del.mockReset();
    recordTimeout = vi.spyOn(cacheMetrics, 'recordTimeout');
    recordError = vi.spyOn(cacheMetrics, 'recordError');
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('records a command timeout when setEx is too slow, does not throw', async () => {
    fakeRedis.setEx.mockImplementation(() => new Promise<string>(() => {}));
    await expect(set('k', { a: 1 })).resolves.toBeUndefined();
    expect(recordTimeout).toHaveBeenCalledWith({ layer: 'command' });
    expect(recordError).not.toHaveBeenCalled();
  });

  it('records an error when setEx rejects with a non-abort error', async () => {
    fakeRedis.setEx.mockRejectedValue(new Error('connection refused'));
    await expect(set('k', { a: 1 })).resolves.toBeUndefined();
    expect(recordError).toHaveBeenCalledWith('set');
    expect(recordTimeout).not.toHaveBeenCalled();
  });
});

describe('setWithStatus()', () => {
  beforeEach(() => {
    fakeRedis.isOpen = true;
    fakeRedis.isReady = true;
    fakeRedis.setEx.mockReset();
    fakeRedis.once.mockReset();
  });

  afterEach(() => {
    vi.restoreAllMocks();
    fakeRedis.isOpen = true;
    fakeRedis.isReady = true;
  });

  it('sends the write once a connecting client becomes ready', async () => {
    fakeRedis.isReady = false;
    fakeRedis.setEx.mockResolvedValue('OK');
    const readyListeners: Array<() => void> = [];
    fakeRedis.once.mockImplementation((event: string, listener: () => void) => {
      if (event === 'ready') {
        readyListeners.push(listener);
      }
    });

    const result = setWithStatus('k', { a: 1 }, 60);
    expect(readyListeners).toHaveLength(1);
    expect(fakeRedis.setEx).not.toHaveBeenCalled();

    fakeRedis.isReady = true;
    readyListeners.forEach((listener) => listener());

    await expect(result).resolves.toEqual({ status: 'ok' });
    expect(fakeRedis.setEx).toHaveBeenCalledWith('k', 60, '{"a":1}');
  });

  it('reports ok once setEx resolves', async () => {
    fakeRedis.setEx.mockResolvedValue('OK');
    await expect(setWithStatus('k', { a: 1 }, 60)).resolves.toEqual({
      status: 'ok',
    });
    expect(fakeRedis.setEx).toHaveBeenCalledWith('k', 60, '{"a":1}');
  });

  it('reports a timeout when setEx is too slow', async () => {
    fakeRedis.setEx.mockImplementation(() => new Promise<string>(() => {}));
    await expect(setWithStatus('k', { a: 1 })).resolves.toEqual({
      status: 'timeout',
    });
  });

  it('reports an error when setEx rejects with a non-abort error', async () => {
    fakeRedis.setEx.mockRejectedValue(new Error('connection refused'));
    await expect(setWithStatus('k', { a: 1 })).resolves.toEqual({
      status: 'error',
    });
  });
});

describe('setIfAbsentWithStatus()', () => {
  beforeEach(() => {
    fakeRedis.set.mockReset();
  });

  const claim = () =>
    setIfAbsentWithStatus({ key: 'k', data: 'v', ttlSeconds: 60 });

  it('writes the key only if absent, with its ttl, and reports ok', async () => {
    fakeRedis.set.mockResolvedValue('OK');

    await expect(claim()).resolves.toEqual({ status: 'ok' });
    expect(fakeRedis.set).toHaveBeenCalledWith('k', '"v"', {
      condition: 'NX',
      expiration: { type: 'EX', value: 60 },
    });
  });

  it('reports exists when another caller holds the key', async () => {
    fakeRedis.set.mockResolvedValue(null);

    await expect(claim()).resolves.toEqual({ status: 'exists' });
  });

  it('reports a timeout when set is too slow', async () => {
    fakeRedis.set.mockImplementation(() => new Promise<string>(() => {}));

    await expect(claim()).resolves.toEqual({ status: 'timeout' });
  });

  it('reports an error when set rejects with a non-abort error', async () => {
    fakeRedis.set.mockRejectedValue(new Error('connection refused'));

    await expect(claim()).resolves.toEqual({ status: 'error' });
  });
});

describe('deleteIfEqualsWithStatus()', () => {
  beforeEach(() => {
    fakeRedis.eval.mockReset();
  });

  const release = () => deleteIfEqualsWithStatus({ key: 'k', data: 'v' });

  it('compares and deletes in one script against the serialized value', async () => {
    fakeRedis.eval.mockResolvedValue(1);

    await expect(release()).resolves.toEqual({ status: 'ok' });
    expect(fakeRedis.eval).toHaveBeenCalledWith(expect.any(String), {
      keys: ['k'],
      arguments: ['"v"'],
    });
  });

  it('reports a timeout when the script is too slow', async () => {
    fakeRedis.eval.mockImplementation(() => new Promise(() => {}));

    await expect(release()).resolves.toEqual({ status: 'timeout' });
  });

  it('reports an error when the script rejects with a non-abort error', async () => {
    fakeRedis.eval.mockRejectedValue(new Error('connection refused'));

    await expect(release()).resolves.toEqual({ status: 'error' });
  });
});

describe('incrementWithStatus()', () => {
  beforeEach(() => {
    fakeRedis.isOpen = true;
    fakeRedis.isReady = true;
    fakeRedis.eval.mockReset();
    fakeRedis.once.mockReset();
  });

  afterEach(() => {
    vi.useRealTimers();
    fakeRedis.isOpen = true;
    fakeRedis.isReady = true;
  });

  const count = () => incrementWithStatus({ key: 'k', ttlSeconds: 3600 });

  it('increments and sets the window ttl in one script, reporting the count', async () => {
    fakeRedis.eval.mockResolvedValue(3);

    await expect(count()).resolves.toEqual({ status: 'ok', count: 3 });
    // The script text is the counter's contract: one INCR, the expiry set
    // only on the window's first increment, the running count returned. A
    // script that stopped incrementing, never set the expiry, or restarted
    // it on every message would fail here.
    expect(fakeRedis.eval).toHaveBeenCalledWith(
      "local count = redis.call('INCR', KEYS[1]) if count == 1 then redis.call('EXPIRE', KEYS[1], ARGV[1]) end return count",
      {
        keys: ['k'],
        arguments: ['3600'],
      },
    );
  });

  // A configured client in an outage must read as a failed count, never as
  // "no limit": allowWebhookReply fails closed on `error` and open on
  // `disabled`, which is reserved for a deployment with no Redis at all.
  it('reports an error when a connecting client is not ready within the wait', async () => {
    vi.useFakeTimers();
    fakeRedis.isReady = false;

    const result = count();
    await vi.advanceTimersByTimeAsync(2_000);

    await expect(result).resolves.toEqual({ status: 'error' });
    expect(fakeRedis.eval).not.toHaveBeenCalled();
  });

  it('reports an error at once, without waiting, when the client has closed', async () => {
    fakeRedis.isOpen = false;
    fakeRedis.isReady = false;

    await expect(count()).resolves.toEqual({ status: 'error' });
    expect(fakeRedis.once).not.toHaveBeenCalled();
    expect(fakeRedis.eval).not.toHaveBeenCalled();
  });

  it('reports a timeout when the script is too slow', async () => {
    fakeRedis.eval.mockImplementation(() => new Promise(() => {}));

    await expect(count()).resolves.toEqual({ status: 'timeout' });
  });

  it('reports an error when the script rejects with a non-abort error', async () => {
    fakeRedis.eval.mockRejectedValue(new Error('connection refused'));

    await expect(count()).resolves.toEqual({ status: 'error' });
  });
});

describe('expireIfEqualsWithStatus()', () => {
  beforeEach(() => {
    fakeRedis.eval.mockReset();
  });

  const extend = () =>
    expireIfEqualsWithStatus({ key: 'k', data: 'v', ttlSeconds: 60 });

  it('compares and resets the ttl in one script against the serialized value', async () => {
    fakeRedis.eval.mockResolvedValue(1);

    await expect(extend()).resolves.toEqual({ status: 'ok' });
    expect(fakeRedis.eval).toHaveBeenCalledWith(expect.any(String), {
      keys: ['k'],
      arguments: ['"v"', '60'],
    });
  });

  it('reports a timeout when the script is too slow', async () => {
    fakeRedis.eval.mockImplementation(() => new Promise(() => {}));

    await expect(extend()).resolves.toEqual({ status: 'timeout' });
  });
});
