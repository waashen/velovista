import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { BUILT_IN_ROUTES } from '../data/presets';
import { createTickClock } from '../core/session/tickClock';
import {
  DB_NAME,
  IDB_MIGRATED_KEY,
  LEGACY_DB_NAME,
  clearActiveDraft,
  clearAllRides,
  deleteCustomRoute,
  deleteRideById,
  listCustomRoutes,
  listRides,
  loadActiveDraft,
  migrateLegacyLocalStorageHistory,
  putCustomRoute,
  putRide,
  resetRideDbForTests,
  saveActiveDraft,
} from '../core/storage/rideDb';
import type { RideSummary } from '../types/ride';

function makeMockIndexedDb(failFirstOpen = false) {
  let openCount = 0;
  const dbs = new Map<string, Map<string, Map<string, unknown>>>();
  const deletedNames: string[] = [];

  const ensureDb = (name: string) => {
    if (!dbs.has(name)) dbs.set(name, new Map());
    return dbs.get(name)!;
  };

  const ensureStore = (dbMap: Map<string, Map<string, unknown>>, name: string) => {
    if (!dbMap.has(name)) dbMap.set(name, new Map());
    return dbMap.get(name)!;
  };

  const makeReq = <T>(executor: (ok: (v: T) => void) => void) => {
    const req: {
      result?: T;
      onsuccess: ((ev: Event) => void) | null;
      onerror: ((ev: Event) => void) | null;
      onblocked: ((ev: Event) => void) | null;
    } = { onsuccess: null, onerror: null, onblocked: null };
    queueMicrotask(() => {
      executor((v) => {
        req.result = v;
        req.onsuccess?.({} as Event);
      });
    });
    return req;
  };

  const idb = {
    databases: async () => [...dbs.keys()].map((name) => ({ name, version: 1 })),
    deleteDatabase: (name: string) =>
      makeReq<undefined>((ok) => {
        deletedNames.push(name);
        dbs.delete(name);
        ok(undefined);
      }),
    open: (name: string, _version?: number) => {
      openCount += 1;
      const shouldFail = failFirstOpen && openCount === 1;
      const req: {
        result: unknown;
        onupgradeneeded: (() => void) | null;
        onsuccess: (() => void) | null;
        onerror: (() => void) | null;
      } = { result: null, onupgradeneeded: null, onsuccess: null, onerror: null };

      queueMicrotask(() => {
        if (shouldFail) {
          req.onerror?.();
          return;
        }
        const existed = dbs.has(name);
        const dbMap = ensureDb(name);
        const db = {
          name,
          objectStoreNames: { contains: (n: string) => dbMap.has(n) },
          createObjectStore: (n: string) => {
            ensureStore(dbMap, n);
          },
          close: () => {},
          transaction: (storeName: string) => ({
            objectStore: () => {
              const map = ensureStore(dbMap, storeName);
              return {
                getAll: () => makeReq((ok) => ok([...map.values()])),
                get: (key: string) => makeReq((ok) => ok(map.get(key) ?? null)),
                put: (val: { id?: string }, key?: string) =>
                  makeReq((ok) => {
                    const k = key ?? val.id ?? '';
                    map.set(k, val);
                    ok(k);
                  }),
                delete: (key: string) =>
                  makeReq((ok) => {
                    map.delete(key);
                    ok(undefined);
                  }),
                clear: () =>
                  makeReq((ok) => {
                    map.clear();
                    ok(undefined);
                  }),
              };
            },
          }),
        };
        req.result = db;
        if (!existed) {
          req.onupgradeneeded?.();
        }
        req.onsuccess?.();
      });
      return req;
    },
  };

  return {
    idb,
    dbs,
    deletedNames,
    ensureDb,
    ensureStore: (dbName: string, storeName: string) => ensureStore(ensureDb(dbName), storeName),
    getOpenCount: () => openCount,
  };
}

function makeMockLocalStorage(initial: Record<string, string> = {}) {
  const data = new Map(Object.entries(initial));
  return {
    getItem: (k: string) => data.get(k) ?? null,
    setItem: (k: string, v: string) => data.set(k, v),
    removeItem: (k: string) => data.delete(k),
    _data: data,
  };
}

function makeRide(id: string, startedAtIso: string): RideSummary {
  return {
    id,
    routeId: 'alpine-sunrise',
    routeName: 'Alpine Sunrise Pass',
    startedAtIso,
    endedAtIso: startedAtIso,
    durationSec: 600,
    distanceM: 5000,
    elevationGainM: 120,
    avgPowerW: 200,
    maxPowerW: 320,
    avgSpeedKmh: 30,
    avgCadenceRpm: 88,
    avgHeartRateBpm: 145,
    kilojoules: 120,
    xpEarned: 200,
    segmentsCompleted: 1,
    samples: [],
  };
}

describe('rideDb IndexedDB failure recovery & legacy migration', () => {
  const origIdb = Object.getOwnPropertyDescriptor(globalThis, 'indexedDB');
  const origLs = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');

  beforeEach(() => {
    resetRideDbForTests();
  });

  afterEach(() => {
    resetRideDbForTests();
    if (origIdb) Object.defineProperty(globalThis, 'indexedDB', origIdb);
    else Reflect.deleteProperty(globalThis, 'indexedDB');
    if (origLs) Object.defineProperty(globalThis, 'localStorage', origLs);
    else Reflect.deleteProperty(globalThis, 'localStorage');
  });

  it('degrades gracefully without throwing when indexedDB is unavailable', async () => {
    Object.defineProperty(globalThis, 'indexedDB', { configurable: true, value: undefined });
    expect(await listRides()).toEqual([]);
    expect(await listCustomRoutes()).toEqual([]);
    expect(await loadActiveDraft()).toBeNull();
    await expect(putRide(makeRide('r1', '2026-12-26T10:00:00.000Z'))).resolves.toBeUndefined();
    await expect(deleteRideById('r1')).resolves.toBeUndefined();
    await expect(clearAllRides()).resolves.toBeUndefined();
    await expect(putCustomRoute(BUILT_IN_ROUTES[0])).resolves.toBeUndefined();
    await expect(deleteCustomRoute('alpine-sunrise')).resolves.toBeUndefined();
    await expect(clearActiveDraft()).resolves.toBeUndefined();
  });

  it('retries cleanly after a transient indexedDB.open() failure', async () => {
    const mock = makeMockIndexedDb(true);
    Object.defineProperty(globalThis, 'indexedDB', { configurable: true, value: mock.idb });

    // First attempt fails -> returns [] safely AND clears cached rejected promise
    expect(await listRides()).toEqual([]);
    expect(mock.getOpenCount()).toBe(1);

    // Next attempt opens cleanly and persists rides, routes, and drafts
    await putRide(makeRide('r1', '2026-12-25T10:00:00.000Z'));
    await putRide(makeRide('r2', '2026-12-26T10:00:00.000Z'));
    const rides = await listRides();
    expect(rides.map((r) => r.id)).toEqual(['r2', 'r1']);

    await deleteRideById('r1');
    expect((await listRides()).map((r) => r.id)).toEqual(['r2']);

    await putCustomRoute(BUILT_IN_ROUTES[0]);
    expect(await listCustomRoutes()).toHaveLength(1);
    await deleteCustomRoute(BUILT_IN_ROUTES[0].id);
    expect(await listCustomRoutes()).toHaveLength(0);

    await saveActiveDraft({
      routeId: 'alpine-sunrise',
      savedAtMs: 1234,
      state: 'paused',
      phys: {} as never,
      pauses: [],
      laps: [],
    });
    expect((await loadActiveDraft())?.savedAtMs).toBe(1234);
    await clearActiveDraft();
    expect(await loadActiveDraft()).toBeNull();
  });

  it('handles corrupt legacy localStorage JSON and migrates valid rides cleanly', async () => {
    const mock = makeMockIndexedDb(false);
    Object.defineProperty(globalThis, 'indexedDB', { configurable: true, value: mock.idb });

    const badLs = makeMockLocalStorage({ 'velovista.history.v1': '{not valid json' });
    Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: badLs });
    expect(await migrateLegacyLocalStorageHistory()).toEqual([]);

    const validRide = makeRide('legacy-1', '2026-12-20T08:00:00.000Z');
    const goodLs = makeMockLocalStorage({
      'velovista.history.v1': JSON.stringify([validRide, { bad: true }, null]),
    });
    Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: goodLs });

    const migrated = await migrateLegacyLocalStorageHistory();
    expect(migrated.map((r) => r.id)).toEqual(['legacy-1']);
    expect(goodLs.getItem('velovista.history.v1')).toBeNull();
    expect((await listRides()).map((r) => r.id)).toEqual(['legacy-1']);
  });

  it('migrates legacy velovista-db data into velotorq-db non-destructively and deletes legacy DB', async () => {
    const mock = makeMockIndexedDb(false);
    const ls = makeMockLocalStorage();
    Object.defineProperty(globalThis, 'indexedDB', { configurable: true, value: mock.idb });
    Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: ls });

    // Seed legacy velovista-db
    const legacyRideOnly = makeRide('legacy-only', '2026-12-20T09:00:00.000Z');
    const legacyRideShared = { ...makeRide('shared-id', '2026-12-21T09:00:00.000Z'), avgPowerW: 150 };
    const newRideShared = { ...makeRide('shared-id', '2026-12-22T09:00:00.000Z'), avgPowerW: 260 };
    mock.ensureStore(LEGACY_DB_NAME, 'rides').set(legacyRideOnly.id, legacyRideOnly);
    mock.ensureStore(LEGACY_DB_NAME, 'rides').set(legacyRideShared.id, legacyRideShared);
    mock.ensureStore(LEGACY_DB_NAME, 'customRoutes').set(BUILT_IN_ROUTES[0].id, BUILT_IN_ROUTES[0]);
    mock.ensureStore(LEGACY_DB_NAME, 'activeDraft').set('current', {
      routeId: 'alpine-sunrise',
      savedAtMs: 5555,
      state: 'paused',
      phys: {} as never,
      pauses: [],
      laps: [],
    });

    // Seed newer entry in velotorq-db to verify non-destructive merge
    mock.ensureStore(DB_NAME, 'rides').set(newRideShared.id, newRideShared);

    const rides = await listRides();
    expect(rides.map((r) => r.id)).toEqual(['shared-id', 'legacy-only']);
    expect(rides.find((r) => r.id === 'shared-id')?.avgPowerW).toBe(260);
    expect(await listCustomRoutes()).toHaveLength(1);
    expect((await loadActiveDraft())?.savedAtMs).toBe(5555);
    expect(mock.deletedNames).toContain(LEGACY_DB_NAME);
    expect(mock.dbs.has(LEGACY_DB_NAME)).toBe(false);
    expect(ls.getItem(IDB_MIGRATED_KEY)).toBe('1');
  });

  it('never creates velovista-db for brand-new users', async () => {
    const mock = makeMockIndexedDb(false);
    const ls = makeMockLocalStorage();
    Object.defineProperty(globalThis, 'indexedDB', { configurable: true, value: mock.idb });
    Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: ls });

    expect(await listRides()).toEqual([]);
    expect(mock.dbs.has(DB_NAME)).toBe(true);
    expect(mock.dbs.has(LEGACY_DB_NAME)).toBe(false);
    expect(ls.getItem(IDB_MIGRATED_KEY)).toBe('1');
  });
});

describe('createTickClock stability & Worker fallback', () => {
  const origWorker = Object.getOwnPropertyDescriptor(globalThis, 'Worker');

  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
    if (origWorker) Object.defineProperty(globalThis, 'Worker', origWorker);
    else Reflect.deleteProperty(globalThis, 'Worker');
  });

  it('caps dtSec at 2.0s across sleep/stalls and stops cleanly on unsubscribe', () => {
    const dts: number[] = [];
    const nowSpy = vi.spyOn(performance, 'now');
    let fakeNow = 0;
    nowSpy.mockImplementation(() => fakeNow);

    const stop = createTickClock(100, (dt) => dts.push(dt));
    fakeNow = 100;
    vi.advanceTimersByTime(100);
    fakeNow = 30100; // simulated 30s laptop sleep
    vi.advanceTimersByTime(100);

    expect(dts).toHaveLength(2);
    expect(dts[0]).toBeCloseTo(0.1, 3);
    expect(dts[1]).toBe(2.0);

    stop();
    fakeNow = 30500;
    vi.advanceTimersByTime(500);
    expect(dts).toHaveLength(2);
    nowSpy.mockRestore();
  });

  it('falls back seamlessly to setInterval when Worker constructor throws (strict CSP)', () => {
    Object.defineProperty(globalThis, 'Worker', {
      configurable: true,
      value: class ThrowingWorker {
        constructor() {
          throw new Error('Blocked by CSP');
        }
      },
    });
    const dts: number[] = [];
    const stop = createTickClock(100, (dt) => dts.push(dt));
    vi.advanceTimersByTime(350);
    stop();
    expect(dts.length).toBeGreaterThanOrEqual(3);
  });
});
