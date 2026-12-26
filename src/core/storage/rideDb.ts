import type { RideSummary, RouteDefinition } from '../../types/ride';
import type { RideSessionCheckpoint } from '../session/RideSession';

const DB_NAME = 'velovista-db';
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
      req.onsuccess = () => resolve(req.result);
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
