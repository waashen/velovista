import { useCallback, useEffect, useState } from 'react';
import type {
  RideSummary,
  RiderLoadout,
  RiderSettings,
  SegmentBestRecord,
} from '../types/ride';
import { DEFAULT_LOADOUT, normalizeLoadoutIds } from '../data/garageCatalog';
import {
  clearAllRides,
  deleteRideById,
  listRides,
  migrateLegacyLocalStorageHistory,
  putRide,
} from '../core/storage/rideDb';

const SETTINGS_KEY = 'velotorq.settings.v1';
const LEGACY_SETTINGS_KEY = 'velovista.settings.v1';
const SEGMENT_BESTS_KEY = 'velotorq.bests.v1';
const LEGACY_SEGMENT_BESTS_KEY = 'velovista.bests.v1';
const VOLUME_KEY = 'velotorq.volume.v1';
const LEGACY_VOLUME_KEY = 'velovista.volume.v1';
const LOADOUT_KEY = 'velotorq.loadout.v1';
const LEGACY_LOADOUT_KEY = 'velovista.loadout.v1';

export const DEFAULT_SETTINGS: RiderSettings = {
  ftpWatts: 220,
  maxHrBpm: 190,
  riderWeightKg: 75,
  bikeWeightKg: 9,
  trainerDifficultyPct: 50,
  autoPauseEnabled: false,
  unitSystem: 'metric',
  graphicsQuality: 'balanced',
  lodAggressiveness: 'average',
  shadowSoftness: 'soft',
};

function loadJson<T>(key: string, fallback: T, legacyKey?: string): T {
  try {
    const raw = localStorage.getItem(key);
    if (raw) {
      return JSON.parse(raw) as T;
    }
    if (legacyKey) {
      const legacyRaw = localStorage.getItem(legacyKey);
      if (legacyRaw) {
        const parsed = JSON.parse(legacyRaw) as T;
        try {
          localStorage.setItem(key, legacyRaw);
          localStorage.removeItem(legacyKey);
        } catch {
          // ignore quota errors during cleanup
        }
        return parsed;
      }
    }
    return fallback;
  } catch {
    return fallback;
  }
}

export function usePersistedRideData() {
  const [settings, setSettings] = useState<RiderSettings>(() => {
    const { stravaProxyUrl: _deprecatedProxyUrl, ...persistedSettings } = loadJson<
      Partial<RiderSettings>
    >(SETTINGS_KEY, {}, LEGACY_SETTINGS_KEY);
    return {
      ...DEFAULT_SETTINGS,
      ...persistedSettings,
    };
  });
  const [history, setHistory] = useState<RideSummary[]>([]);
  const [segmentBests, setSegmentBests] = useState<SegmentBestRecord>(() =>
    loadJson(SEGMENT_BESTS_KEY, {}, LEGACY_SEGMENT_BESTS_KEY),
  );
  const [volume, setVolume] = useState<number>(() =>
    loadJson(VOLUME_KEY, 80, LEGACY_VOLUME_KEY),
  );
  const [loadout, setLoadout] = useState<RiderLoadout>(() =>
    normalizeLoadoutIds(loadJson(LOADOUT_KEY, DEFAULT_LOADOUT, LEGACY_LOADOUT_KEY)),
  );

  // Hydrate ride history from IndexedDB (migrating any legacy localStorage rides once)
  useEffect(() => {
    let active = true;
    void (async () => {
      const migrated = await migrateLegacyLocalStorageHistory();
      const stored = await listRides();
      if (!active) return;
      if (stored.length > 0) {
        setHistory(stored);
      } else if (migrated.length > 0) {
        setHistory(migrated);
      }
    })();
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    try {
      localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings));
    } catch {
      // ignore quota errors
    }
  }, [settings]);

  useEffect(() => {
    try {
      localStorage.setItem(SEGMENT_BESTS_KEY, JSON.stringify(segmentBests));
    } catch {
      // ignore quota errors
    }
  }, [segmentBests]);

  useEffect(() => {
    try {
      localStorage.setItem(VOLUME_KEY, JSON.stringify(volume));
    } catch {
      // ignore quota errors
    }
  }, [volume]);

  useEffect(() => {
    try {
      localStorage.setItem(LOADOUT_KEY, JSON.stringify(loadout));
    } catch {
      // ignore quota errors
    }
  }, [loadout]);

  const appendRideSummary = useCallback((summary: RideSummary) => {
    setHistory((prev) => [summary, ...prev.filter((r) => r.id !== summary.id)]);
    void putRide(summary);
  }, []);

  const updateRideSummary = useCallback((id: string, patch: Partial<RideSummary>) => {
    setHistory((prev) =>
      prev.map((ride) => {
        if (ride.id !== id) return ride;
        const updated: RideSummary = { ...ride, ...patch };
        void putRide(updated);
        return updated;
      }),
    );
  }, []);

  const deleteRideSummary = useCallback((id: string) => {
    setHistory((prev) => prev.filter((r) => r.id !== id));
    void deleteRideById(id);
  }, []);

  const clearHistory = useCallback(() => {
    setHistory([]);
    void clearAllRides();
  }, []);

  const exportHistoryBackupJson = useCallback((): string => {
    return JSON.stringify(
      {
        version: 1,
        exportedAtIso: new Date().toISOString(),
        rides: history,
      },
      null,
      2,
    );
  }, [history]);

  const importHistoryBackupJson = useCallback(async (jsonText: string): Promise<number> => {
    const parsed = JSON.parse(jsonText) as unknown;
    const rawRides = Array.isArray(parsed)
      ? parsed
      : parsed && typeof parsed === 'object' && Array.isArray((parsed as { rides?: unknown }).rides)
        ? (parsed as { rides: unknown[] }).rides
        : null;
    if (!rawRides) {
      throw new Error('Invalid backup format. Expected a VeloTorq JSON ride backup.');
    }
    const validRides = rawRides.filter(
      (r): r is RideSummary =>
        Boolean(
          r &&
            typeof r === 'object' &&
            typeof (r as RideSummary).id === 'string' &&
            typeof (r as RideSummary).startedAtIso === 'string' &&
            Array.isArray((r as RideSummary).samples),
        ),
    );
    for (const ride of validRides) {
      await putRide(ride);
    }
    const refreshed = await listRides();
    if (refreshed.length > 0) {
      setHistory(refreshed);
    } else if (validRides.length > 0) {
      setHistory((prev) => {
        const byId = new Map(prev.map((r) => [r.id, r]));
        for (const r of validRides) byId.set(r.id, r);
        return [...byId.values()].sort((a, b) => b.startedAtIso.localeCompare(a.startedAtIso));
      });
    }
    return validRides.length;
  }, []);

  const recordSegmentBest = useCallback((segmentId: string, timeSec: number) => {
    setSegmentBests((prev) => ({ ...prev, [segmentId]: timeSec }));
  }, []);

  return {
    settings,
    setSettings,
    history,
    appendRideSummary,
    updateRideSummary,
    deleteRideSummary,
    clearHistory,
    exportHistoryBackupJson,
    importHistoryBackupJson,
    segmentBests,
    recordSegmentBest,
    volume,
    setVolume,
    loadout,
    setLoadout,
  };
}
