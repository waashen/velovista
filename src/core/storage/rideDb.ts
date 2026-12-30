import type { RideSummary, RouteDefinition } from '../../types/ride';
import type { RideSessionCheckpoint } from '../session/RideSession';

export const DB_NAME = 'velotorq-db';
export const LEGACY_DB_NAME = 'velovista-db';
export const IDB_MIGRATED_KEY = 'velotorq.idb_migrated.v1';
const DB_VERSION = 1;
const STORE_RIDES = 'rides';
const STORE_ROUTES = 'customRoutes';
const STORE_DRAFT = 'activeDraft';
const DRAFT_KEY = 'current';
const LEGACY_HISTORY_KEY = 'velovista.history.v1';

let dbPromise: Promise<IDBDatabase | null> | null = null;

function hasIndexedDb(): boolean {
  return typeof indexedDB !== 'undefined';
}

function readMigrationFlag(): boolean {
  try {
    return typeof localStorage !== 'undefined' && localStorage.getItem(IDB_MIGRATED_KEY) === '1';
  } catch {
    return false;
  }
}

function writeMigrationFlag(): void {
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(IDB_MIGRATED_KEY, '1');
    }
  } catch {
    // ignore storage quota errors
  }
}

function deleteLegacyDatabase(): Promise<void> {
  if (!hasIndexedDb() || typeof indexedDB.deleteDatabase !== 'function') {
    return Promise.resolve();
  }
  return new Promise((resolve) => {
    try {
      const req = indexedDB.deleteDatabase(LEGACY_DB_NAME);
      req.onsuccess = () => resolve();
      req.onerror = () => resolve();
      req.onblocked = () => resolve();
    } catch {
      resolve();
    }
  });
}

function idbGetAll<T>(db: IDBDatabase, storeName: string): Promise<T[]> {
  if (!db.objectStoreNames.contains(storeName)) return Promise.resolve([]);
  return new Promise((resolve, reject) => {
    try {
      const tx = db.transaction(storeName, 'readonly');
      const req = tx.objectStore(storeName).getAll();
      req.onsuccess = () => resolve(Array.isArray(req.result) ? (req.result as T[]) : []);
      req.onerror = () => reject(req.error ?? new Error(`Failed reading ${storeName}`));
    } catch (err) {
      reject(err);
    }
  });
}

function idbGet<T>(db: IDBDatabase, storeName: string, key: string): Promise<T | null> {
  if (!db.objectStoreNames.contains(storeName)) return Promise.resolve(null);
  return new Promise((resolve, reject) => {
    try {
      const tx = db.transaction(storeName, 'readonly');
      const req = tx.objectStore(storeName).get(key);
      req.onsuccess = () => resolve((req.result as T | undefined) ?? null);
      req.onerror = () => reject(req.error ?? new Error(`Failed reading ${storeName}/${key}`));
    } catch (err) {
      reject(err);
    }
  });
}

function idbPut<T>(
  db: IDBDatabase,
  storeName: string,
  value: T,
  key?: string,
): Promise<void> {
  return new Promise((resolve, reject) => {
    try {
      const tx = db.transaction(storeName, 'readwrite');
      const store = tx.objectStore(storeName);
      const req = key !== undefined ? store.put(value, key) : store.put(value);
      req.onsuccess = () => resolve();
      req.onerror = () => reject(req.error ?? new Error(`Failed writing ${storeName}`));
    } catch (err) {
      reject(err);
    }
  });
}

async function migrateLegacyIndexedDbIfNeeded(targetDb: IDBDatabase): Promise<void> {
  if (!hasIndexedDb() || readMigrationFlag()) return;

  try {
    // When supported, check database list first so brand-new users never create an empty legacy DB
    if (typeof indexedDB.databases === 'function') {
      const dbs = await indexedDB.databases();
      const hasLegacy = dbs.some((d) => d?.name === LEGACY_DB_NAME);
      if (!hasLegacy) {
        writeMigrationFlag();
        return;
      }
    }

    const legacyOpen = await new Promise<{ db: IDBDatabase; createdFresh: boolean } | null>(
      (resolve) => {
        let createdFresh = false;
        try {
          const req = indexedDB.open(LEGACY_DB_NAME);
          req.onupgradeneeded = () => {
            createdFresh = true;
          };
          req.onsuccess = () => resolve({ db: req.result, createdFresh });
          req.onerror = () => resolve(null);
        } catch {
          resolve(null);
        }
      },
    );

    if (!legacyOpen) return;

    const { db: legacyDb, createdFresh } = legacyOpen;
    if (createdFresh) {
      legacyDb.close?.();
      await deleteLegacyDatabase();
      writeMigrationFlag();
      return;
    }

    try {
      const [legacyRides, legacyRoutes, legacyDraft] = await Promise.all([
        idbGetAll<RideSummary>(legacyDb, STORE_RIDES),
        idbGetAll<RouteDefinition>(legacyDb, STORE_ROUTES),
        idbGet<RideSessionCheckpoint>(legacyDb, STORE_DRAFT, DRAFT_KEY),
      ]);

      const [existingRides, existingRoutes, existingDraft] = await Promise.all([
        idbGetAll<RideSummary>(targetDb, STORE_RIDES),
        idbGetAll<RouteDefinition>(targetDb, STORE_ROUTES),
        idbGet<RideSessionCheckpoint>(targetDb, STORE_DRAFT, DRAFT_KEY),
      ]);

      const existingRideIds = new Set(existingRides.map((r) => r.id));
      const existingRouteIds = new Set(existingRoutes.map((r) => r.id));

      for (const ride of legacyRides) {
        if (ride && typeof ride.id === 'string' && !existingRideIds.has(ride.id)) {
          await idbPut(targetDb, STORE_RIDES, ride);
        }
      }
      for (const route of legacyRoutes) {
        if (route && typeof route.id === 'string' && !existingRouteIds.has(route.id)) {
          await idbPut(targetDb, STORE_ROUTES, route);
        }
      }
      if (legacyDraft && !existingDraft) {
        await idbPut(targetDb, STORE_DRAFT, legacyDraft, DRAFT_KEY);
      }

      legacyDb.close?.();
      await deleteLegacyDatabase();
      writeMigrationFlag();
    } catch {
      // Do not delete legacy DB or mark migrated if any read/write failed
      legacyDb.close?.();
    }
  } catch {
    // Non-fatal: keep app running cleanly against velotorq-db
  }
}

export function resetRideDbForTests(): void {
  dbPromise = null;
}

function openDb(): Promise<IDBDatabase | null> {
  if (!hasIndexedDb()) return Promise.resolve(null);
  if (dbPromise) return dbPromise;

  dbPromise = new Promise<IDBDatabase | null>((resolve) => {
    try {
      const req = indexedDB.open(DB_NAME, DB_VERSION);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(STORE_RIDES)) {
          db.createObjectStore(STORE_RIDES, { keyPath: 'id' });
        }
        if (!db.objectStoreNames.contains(STORE_ROUTES)) {
          db.createObjectStore(STORE_ROUTES, { keyPath: 'id' });
        }
        if (!db.objectStoreNames.contains(STORE_DRAFT)) {
          db.createObjectStore(STORE_DRAFT);
        }
      };
      req.onsuccess = () => {
        const db = req.result;
        void migrateLegacyIndexedDbIfNeeded(db).finally(() => resolve(db));
      };
      req.onerror = () => {
        dbPromise = null;
        resolve(null);
      };
    } catch {
      dbPromise = null;
      resolve(null);
    }
  });

  return dbPromise;
}

function runTx<T>(
  storeName: string,
  mode: IDBTransactionMode,
  fn: (store: IDBObjectStore) => IDBRequest<T>,
): Promise<T | null> {
  return openDb().then((db) => {
    if (!db) return null;
    return new Promise<T | null>((resolve) => {
      try {
        const tx = db.transaction(storeName, mode);
        const store = tx.objectStore(storeName);
        const req = fn(store);
        req.onsuccess = () => resolve(req.result ?? null);
        req.onerror = () => resolve(null);
      } catch {
        resolve(null);
      }
    });
  });
}

export async function listRides(): Promise<RideSummary[]> {
  const rows = await runTx<RideSummary[]>(STORE_RIDES, 'readonly', (s) => s.getAll());
  if (!rows) return [];
  return [...rows].sort((a, b) => b.startedAtIso.localeCompare(a.startedAtIso));
}

export async function putRide(ride: RideSummary): Promise<void> {
  await runTx(STORE_RIDES, 'readwrite', (s) => s.put(ride));
}

export async function deleteRideById(id: string): Promise<void> {
  await runTx(STORE_RIDES, 'readwrite', (s) => s.delete(id));
}

export async function clearAllRides(): Promise<void> {
  await runTx(STORE_RIDES, 'readwrite', (s) => s.clear());
}

export async function listCustomRoutes(): Promise<RouteDefinition[]> {
  const rows = await runTx<RouteDefinition[]>(STORE_ROUTES, 'readonly', (s) => s.getAll());
  return rows ?? [];
}

export async function putCustomRoute(route: RouteDefinition): Promise<void> {
  await runTx(STORE_ROUTES, 'readwrite', (s) => s.put(route));
}

export async function deleteCustomRoute(id: string): Promise<void> {
  await runTx(STORE_ROUTES, 'readwrite', (s) => s.delete(id));
}

export async function saveActiveDraft(draft: RideSessionCheckpoint): Promise<void> {
  await runTx(STORE_DRAFT, 'readwrite', (s) => s.put(draft, DRAFT_KEY));
}

export async function loadActiveDraft(): Promise<RideSessionCheckpoint | null> {
  return runTx<RideSessionCheckpoint>(STORE_DRAFT, 'readonly', (s) => s.get(DRAFT_KEY));
}

export async function clearActiveDraft(): Promise<void> {
  await runTx(STORE_DRAFT, 'readwrite', (s) => s.delete(DRAFT_KEY));
}

export async function migrateLegacyLocalStorageHistory(): Promise<RideSummary[]> {
  if (typeof localStorage === 'undefined') return [];
  let legacy: RideSummary[] = [];
  try {
    const raw = localStorage.getItem(LEGACY_HISTORY_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed)) {
      legacy = parsed.filter((r): r is RideSummary => Boolean(r && typeof r.id === 'string'));
    }
    if (legacy.length > 0 && hasIndexedDb()) {
      for (const ride of legacy) {
        await putRide(ride);
      }
      localStorage.removeItem(LEGACY_HISTORY_KEY);
    }
  } catch {
    return [];
  }
  return legacy;
}
