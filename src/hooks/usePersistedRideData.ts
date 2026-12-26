import { useCallback, useEffect, useState } from 'react';
import type {
  RideSummary,
  RiderLoadout,
  RiderSettings,
  SegmentBestRecord,
} from '../types/ride';
import { DEFAULT_LOADOUT } from '../data/garageCatalog';

const HISTORY_KEY = 'velovista.history.v1';
const SETTINGS_KEY = 'velovista.settings.v1';
const SEGMENT_BESTS_KEY = 'velovista.bests.v1';
const VOLUME_KEY = 'velovista.volume.v1';
const LOADOUT_KEY = 'velovista.loadout.v1';

export const DEFAULT_SETTINGS: RiderSettings = {
  ftpWatts: 220,
  riderWeightKg: 75,
  bikeWeightKg: 9,
  trainerDifficultyPct: 50,
  baseVideoWatts: 190,
  unlinkVideoSpeedFromPower: false,
};

function loadJson<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : fallback;
  } catch {
    return fallback;
  }
}

export function usePersistedRideData() {
  const [settings, setSettings] = useState<RiderSettings>(() => ({
    ...DEFAULT_SETTINGS,
    ...loadJson<Partial<RiderSettings>>(SETTINGS_KEY, {}),
  }));
  const [history, setHistory] = useState<RideSummary[]>(() => loadJson(HISTORY_KEY, []));
  const [segmentBests, setSegmentBests] = useState<SegmentBestRecord>(() =>
    loadJson(SEGMENT_BESTS_KEY, {}),
  );
  const [volume, setVolume] = useState<number>(() => loadJson(VOLUME_KEY, 80));
  const [loadout, setLoadout] = useState<RiderLoadout>(() =>
    loadJson(LOADOUT_KEY, DEFAULT_LOADOUT),
  );

  useEffect(() => {
    try {
      localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings));
    } catch {
      // ignore quota errors
    }
  }, [settings]);

  useEffect(() => {
    try {
      localStorage.setItem(HISTORY_KEY, JSON.stringify(history.slice(0, 30)));
    } catch {
      // ignore quota errors
    }
  }, [history]);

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
    setHistory((prev) => [summary, ...prev]);
  }, []);

  const clearHistory = useCallback(() => {
    setHistory([]);
  }, []);

  const recordSegmentBest = useCallback((segmentId: string, timeSec: number) => {
    setSegmentBests((prev) => ({ ...prev, [segmentId]: timeSec }));
  }, []);

  return {
    settings,
    setSettings,
    history,
    appendRideSummary,
    clearHistory,
    segmentBests,
    recordSegmentBest,
    volume,
    setVolume,
    loadout,
    setLoadout,
  };
}
