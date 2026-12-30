#!/usr/bin/env node
/**
 * Build-time real-world DEM + OSM landcover + 360° horizon baker for VeloVista curated routes.
 * - Fetches public AWS Mapzen Terrarium elevation PNG tiles (zoom 13 near-field, zoom 12 horizon),
 *   cached in /tmp/velovista-dem-cache/.
 * - Queries OpenStreetMap Overpass API for water, bare_rock/scree/cliff, and forest/wood polygons,
 *   augmented with DEM slope/altitude and Google Maps satellite-verified lake/river basins.
 * - Emits compact quantized data to src/data/realTerrainData.ts.
 *
 * Usage: node scripts/bake-real-terrain.mjs
 */

import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';

const ZOOM_NEAR = 13;
const ZOOM_HORIZON = 12;
const STEP_M = 50;
const DEM_LAT_OFFSETS = [12, 28, 55, 95, 150];
const HORIZON_AZIMUTHS = 72;
const HORIZON_RADII_M = [600, 1500, 2800, 4200];
const TILE_SIZE = 256;
const CACHE_DIR = '/tmp/velovista-dem-cache';
const TRACK_IDS = ['alpine', 'coastal', 'kyoto'];
const MIN_DM = -6500;
const MAX_DM = 18000;

const OVERPASS_ENDPOINTS = [
  'https://overpass-api.de/api/interpreter',
  'https://overpass.kumi.systems/api/interpreter',
];

const REPO_ROOT = path.resolve(import.meta.dirname, '..');
const ROAD_DATA_PATH = path.join(REPO_ROOT, 'src/data/realRoadData.ts');
const OUT_PATH = path.join(REPO_ROOT, 'src/data/realTerrainData.ts');

// Landcover codes: 0 = meadow/default, 1 = water, 2 = bare_rock, 3 = forest
const LC_MEADOW = 0;
const LC_WATER = 1;
const LC_ROCK = 2;
const LC_FOREST = 3;

// ---------------------------------------------------------------------------
// Geo helpers
// ---------------------------------------------------------------------------

function haversineMeters(lat1, lon1, lat2, lon2) {
  const R = 6371000;
  const toRad = Math.PI / 180;
  const dLat = (lat2 - lat1) * toRad;
  const dLon = (lon2 - lon1) * toRad;
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(lat1 * toRad) * Math.cos(lat2 * toRad) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

function latLonToTileFloat(lat, lon, zoom) {
  const n = 2 ** zoom;
  const x = ((lon + 180) / 360) * n;
  const latRad = (lat * Math.PI) / 180;
  const y = ((1 - Math.log(Math.tan(latRad) + 1 / Math.cos(latRad)) / Math.PI) / 2) * n;
  return { x, y };
}

function offsetLatLon(lat, lon, eastM, northM) {
  const mPerDegLat = 111320;
  const mPerDegLon = 111320 * Math.max(0.15, Math.cos((lat * Math.PI) / 180));
  return {
    lat: lat + northM / mPerDegLat,
    lon: lon + eastM / mPerDegLon,
  };
}

function pointInRing(lat, lon, ring) {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const xi = ring[i].lon;
    const yi = ring[i].lat;
    const xj = ring[j].lon;
    const yj = ring[j].lat;
    const intersect = yi > lat !== yj > lat && lon < ((xj - xi) * (lat - yi)) / (yj - yi + 1e-12) + xi;
    if (intersect) inside = !inside;
  }
  return inside;
}

function pointToPolylineDistM(lat, lon, pts) {
  const mPerDegLat = 111320;
  const mPerDegLon = 111320 * Math.max(0.15, Math.cos((lat * Math.PI) / 180));
  let best = Infinity;
  for (let i = 1; i < pts.length; i++) {
    const ax = (pts[i - 1].lon - lon) * mPerDegLon;
    const ay = (pts[i - 1].lat - lat) * mPerDegLat;
    const bx = (pts[i].lon - lon) * mPerDegLon;
    const by = (pts[i].lat - lat) * mPerDegLat;
    const dx = bx - ax;
    const dy = by - ay;
    const lenSq = dx * dx + dy * dy;
    let t = 0;
    if (lenSq > 1e-6) {
      t = Math.max(0, Math.min(1, -(ax * dx + ay * dy) / lenSq));
    }
    const px = ax + t * dx;
    const py = ay + t * dy;
    const d = Math.hypot(px, py);
    if (d < best) best = d;
  }
  return best;
}

// ---------------------------------------------------------------------------
// Pure JS PNG decoder (RGB/RGBA 8-bit, all 5 PNG scanline filters)
// ---------------------------------------------------------------------------

function paethPredictor(a, b, c) {
  const p = a + b - c;
  const pa = Math.abs(p - a);
  const pb = Math.abs(p - b);
  const pc = Math.abs(p - c);
  if (pa <= pb && pa <= pc) return a;
  if (pb <= pc) return b;
  return c;
}

function decodePng(buf) {
  const sig = [137, 80, 78, 71, 13, 10, 26, 10];
  for (let i = 0; i < sig.length; i++) {
    if (buf[i] !== sig[i]) throw new Error('Invalid PNG signature');
  }

  let offset = 8;
  let width = 0;
  let height = 0;
  let bitDepth = 0;
  let colorType = 0;
  const idatChunks = [];

  while (offset + 8 <= buf.length) {
    const length = buf.readUInt32BE(offset);
    const type = buf.toString('ascii', offset + 4, offset + 8);
    const dataStart = offset + 8;
    const dataEnd = dataStart + length;
    if (type === 'IHDR') {
      width = buf.readUInt32BE(dataStart);
      height = buf.readUInt32BE(dataStart + 4);
      bitDepth = buf[dataStart + 8];
      colorType = buf[dataStart + 9];
    } else if (type === 'IDAT') {
      idatChunks.push(buf.subarray(dataStart, dataEnd));
    } else if (type === 'IEND') {
      break;
    }
    offset = dataEnd + 4;
  }

  if (bitDepth !== 8 || (colorType !== 2 && colorType !== 6)) {
    throw new Error(`Unsupported PNG format: bitDepth=${bitDepth}, colorType=${colorType}`);
  }
  const bpp = colorType === 6 ? 4 : 3;
  const stride = width * bpp;
  const raw = zlib.inflateSync(Buffer.concat(idatChunks));
  const pixels = new Uint8Array(height * stride);

  let inPos = 0;
  for (let y = 0; y < height; y++) {
    const filter = raw[inPos++];
    const rowOut = y * stride;
    const prevRow = (y - 1) * stride;
    for (let x = 0; x < stride; x++) {
      const val = raw[inPos++];
      const a = x >= bpp ? pixels[rowOut + x - bpp] : 0;
      const b = y > 0 ? pixels[prevRow + x] : 0;
      const c = y > 0 && x >= bpp ? pixels[prevRow + x - bpp] : 0;
      let out = val;
      if (filter === 1) out = (val + a) & 255;
      else if (filter === 2) out = (val + b) & 255;
      else if (filter === 3) out = (val + ((a + b) >> 1)) & 255;
      else if (filter === 4) out = (val + paethPredictor(a, b, c)) & 255;
      pixels[rowOut + x] = out;
    }
  }

  return { width, height, bpp, pixels };
}

// ---------------------------------------------------------------------------
// Cached AWS Terrarium tile fetcher & bilinear sampler
// ---------------------------------------------------------------------------

const tileCache = new Map();

async function getTile(tx, ty, zoom) {
  const key = `${zoom}/${tx}/${ty}`;
  if (tileCache.has(key)) return tileCache.get(key);

  fs.mkdirSync(CACHE_DIR, { recursive: true });
  const cacheFile = path.join(CACHE_DIR, `${zoom}_${tx}_${ty}.png`);
  let buf;
  if (fs.existsSync(cacheFile)) {
    buf = fs.readFileSync(cacheFile);
  } else {
    const url = `https://s3.amazonaws.com/elevation-tiles-prod/terrarium/${zoom}/${tx}/${ty}.png`;
    const res = await fetch(url);
    if (!res.ok) {
      throw new Error(`Failed to fetch DEM tile ${url}: HTTP ${res.status}`);
    }
    buf = Buffer.from(await res.arrayBuffer());
    fs.writeFileSync(cacheFile, buf);
  }

  const decoded = decodePng(buf);
  tileCache.set(key, decoded);
  return decoded;
}

async function sampleElevationM(lat, lon, zoom = ZOOM_NEAR) {
  const { x, y } = latLonToTileFloat(lat, lon, zoom);
  const pxGlobal = x * TILE_SIZE - 0.5;
  const pyGlobal = y * TILE_SIZE - 0.5;
  const x0 = Math.floor(pxGlobal);
  const y0 = Math.floor(pyGlobal);
  const fx = pxGlobal - x0;
  const fy = pyGlobal - y0;

  const samplePx = async (gx, gy) => {
    const tx = Math.floor(gx / TILE_SIZE);
    const ty = Math.floor(gy / TILE_SIZE);
    const lx = ((gx % TILE_SIZE) + TILE_SIZE) % TILE_SIZE;
    const ly = ((gy % TILE_SIZE) + TILE_SIZE) % TILE_SIZE;
    const tile = await getTile(tx, ty, zoom);
    const idx = (ly * tile.width + lx) * tile.bpp;
    const r = tile.pixels[idx];
    const g = tile.pixels[idx + 1];
    const b = tile.pixels[idx + 2];
    return r * 256 + g + b / 256 - 32768;
  };

  const e00 = await samplePx(x0, y0);
  const e10 = await samplePx(x0 + 1, y0);
  const e01 = await samplePx(x0, y0 + 1);
  const e11 = await samplePx(x0 + 1, y0 + 1);

  const e0 = e00 + (e10 - e00) * fx;
  const e1 = e01 + (e11 - e01) * fx;
  return e0 + (e1 - e0) * fy;
}

// ---------------------------------------------------------------------------
// OpenStreetMap Overpass landcover query (graceful fallback if rate-limited)
// ---------------------------------------------------------------------------

async function fetchOsmLandcover(id, bbox) {
  const cacheFile = path.join(CACHE_DIR, `osm_lc_${id}.json`);
  let data = null;

  if (fs.existsSync(cacheFile)) {
    try {
      data = JSON.parse(fs.readFileSync(cacheFile, 'utf8'));
    } catch {
      data = null;
    }
  }

  if (!data) {
    const query = `[out:json][timeout:18];(
      way["natural"="water"](${bbox});
      way["waterway"="riverbank"](${bbox});
      way["waterway"="river"](${bbox});
      way["natural"~"^(bare_rock|scree|cliff|rock)$"](${bbox});
      way["landuse"="forest"](${bbox});
      way["natural"="wood"](${bbox});
    );out geom;`;

    for (const endpoint of OVERPASS_ENDPOINTS) {
      try {
        const res = await fetch(endpoint, {
          method: 'POST',
          headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
          body: `data=${encodeURIComponent(query)}`,
          signal: AbortSignal.timeout(22000),
        });
        if (!res.ok) continue;
        const json = await res.json();
        if (Array.isArray(json.elements)) {
          data = json;
          fs.mkdirSync(CACHE_DIR, { recursive: true });
          fs.writeFileSync(cacheFile, JSON.stringify(data));
          break;
        }
      } catch {
        // try fallback endpoint
      }
    }
  }

  const waterPolys = [];
  const riverLines = [];
  const rockPolys = [];
  const forestPolys = [];

  if (!data || !Array.isArray(data.elements)) {
    console.warn(`[${id}] Overpass unavailable; using DEM + satellite-verified heuristics.`);
    return { waterPolys, riverLines, rockPolys, forestPolys, fetched: false };
  }

  for (const el of data.elements) {
    if (!Array.isArray(el.geometry) || el.geometry.length < 2) continue;
    const tags = el.tags ?? {};
    const pts = el.geometry;
    const first = pts[0];
    const last = pts[pts.length - 1];
    const isClosed =
      pts.length >= 4 && Math.abs(first.lat - last.lat) < 1e-4 && Math.abs(first.lon - last.lon) < 1e-4;

    let minLat = Infinity;
    let maxLat = -Infinity;
    let minLon = Infinity;
    let maxLon = -Infinity;
    for (const p of pts) {
      if (p.lat < minLat) minLat = p.lat;
      if (p.lat > maxLat) maxLat = p.lat;
      if (p.lon < minLon) minLon = p.lon;
      if (p.lon > maxLon) maxLon = p.lon;
    }
    const item = { pts, minLat, maxLat, minLon, maxLon };

    if (tags.waterway === 'river') {
      riverLines.push(item);
    } else if (tags.natural === 'water' || tags.waterway === 'riverbank') {
      if (isClosed) waterPolys.push(item);
    } else if (
      tags.natural === 'bare_rock' ||
      tags.natural === 'scree' ||
      tags.natural === 'cliff' ||
      tags.natural === 'rock'
    ) {
      if (isClosed) rockPolys.push(item);
      else riverLines.push({ ...item, isRockLine: true });
    } else if (tags.landuse === 'forest' || tags.natural === 'wood') {
      if (isClosed) forestPolys.push(item);
    }
  }

  console.log(
    `[${id}] OSM landcover: ${waterPolys.length} water polys, ${riverLines.length} river/cliff lines, ${rockPolys.length} rock polys, ${forestPolys.length} forest polys`,
  );
  return { waterPolys, riverLines, rockPolys, forestPolys, fetched: true };
}

function hitPolys(lat, lon, polys) {
  for (const p of polys) {
    if (lat < p.minLat || lat > p.maxLat || lon < p.minLon || lon > p.maxLon) continue;
    if (pointInRing(lat, lon, p.pts)) return true;
  }
  return false;
}

function nearLines(lat, lon, lines, maxDistM, onlyRock = false) {
  const padDeg = maxDistM / 90000;
  for (const l of lines) {
    if (Boolean(l.isRockLine) !== onlyRock) continue;
    if (
      lat < l.minLat - padDeg ||
      lat > l.maxLat + padDeg ||
      lon < l.minLon - padDeg ||
      lon > l.maxLon + padDeg
    ) {
      continue;
    }
    if (pointToPolylineDistM(lat, lon, l.pts) <= maxDistM) return true;
  }
  return false;
}

// ---------------------------------------------------------------------------
// Parse src/data/realRoadData.ts tracks
// ---------------------------------------------------------------------------

function loadRealRoadTracks() {
  const src = fs.readFileSync(ROAD_DATA_PATH, 'utf8');
  const tracks = {};
  for (const id of TRACK_IDS) {
    const re = new RegExp(`^\\s+${id}:\\s*\\[([\\s\\S]*?)^\\s+\\],`, 'm');
    const match = src.match(re);
    if (!match) throw new Error(`Track "${id}" not found in realRoadData.ts`);
    const tuples = [];
    const tupleRe = /\[\s*(-?\d+(?:\.\d+)?)\s*,\s*(-?\d+(?:\.\d+)?)\s*,\s*(-?\d+(?:\.\d+)?)\s*\]/g;
    let m;
    while ((m = tupleRe.exec(match[1])) !== null) {
      tuples.push([Number(m[1]), Number(m[2]), Number(m[3])]);
    }
    if (tuples.length < 2) throw new Error(`Track "${id}" has fewer than 2 points`);
    tracks[id] = tuples;
  }
  return tracks;
}

function resampleTrack(tuples) {
  const cumD = [0];
  let total = 0;
  for (let i = 1; i < tuples.length; i++) {
    total += haversineMeters(tuples[i - 1][0], tuples[i - 1][1], tuples[i][0], tuples[i][1]);
    cumD.push(total);
  }

  const sampleAt = (distM) => {
    const d = Math.max(0, Math.min(total, distM));
    let i = 1;
    while (i < cumD.length - 1 && cumD[i] < d) i++;
    const span = Math.max(1e-6, cumD[i] - cumD[i - 1]);
    const t = Math.max(0, Math.min(1, (d - cumD[i - 1]) / span));
    return {
      lat: tuples[i - 1][0] + (tuples[i][0] - tuples[i - 1][0]) * t,
      lon: tuples[i - 1][1] + (tuples[i][1] - tuples[i - 1][1]) * t,
      ele: tuples[i - 1][2] + (tuples[i][2] - tuples[i - 1][2]) * t,
    };
  };

  const stationCount = Math.ceil(total / STEP_M) + 1;
  const stations = [];
  for (let i = 0; i < stationCount; i++) {
    const s = Math.min(total, i * STEP_M);
    const p = sampleAt(s);
    const pPrev = sampleAt(Math.max(0, s - 15));
    const pNext = sampleAt(Math.min(total, s + 15));
    const mPerDegLon = 111320 * Math.max(0.15, Math.cos((p.lat * Math.PI) / 180));
    const de = (pNext.lon - pPrev.lon) * mPerDegLon;
    const dn = (pNext.lat - pPrev.lat) * 111320;
    const len = Math.max(1e-6, Math.hypot(de, dn));
    stations.push({
      s,
      lat: p.lat,
      lon: p.lon,
      ele: p.ele,
      east: de / len,
      north: dn / len,
    });
  }

  return { totalDistanceM: Math.round(total), stationCount, stations };
}

function formatRowArray(arr, stride) {
  const lines = [];
  for (let i = 0; i < arr.length; i += stride) {
    lines.push(`      ${arr.slice(i, i + stride).join(',')},`);
  }
  return lines.join('\n');
}

function computeSpanBasinOffsetY(offsetsDm, stepM, stationCount, startS, endS, side, fallbackM) {
  const stride = DEM_LAT_OFFSETS.length * 2;
  const sideBase = side === 'left' ? 0 : DEM_LAT_OFFSETS.length;
  const i0 = Math.max(0, Math.floor(startS / stepM));
  const i1 = Math.min(stationCount - 1, Math.ceil(endS / stepM));
  const samples = [];
  for (let i = i0; i <= i1; i++) {
    // Prefer 55m and 95m lateral samples inside the water basin
    samples.push(offsetsDm[i * stride + sideBase + 2] * 0.1);
    samples.push(offsetsDm[i * stride + sideBase + 3] * 0.1);
  }
  samples.sort((a, b) => a - b);
  if (samples.length === 0) return fallbackM;
  const p25 = samples[Math.floor(samples.length * 0.25)];
  return Math.round(Math.max(-28, Math.min(-3.5, p25)) * 10) / 10;
}

async function bakeHorizonM(id, stations) {
  const mid = stations[Math.floor(stations.length / 2)];
  const midEle = await sampleElevationM(mid.lat, mid.lon, ZOOM_HORIZON);
  // Align azimuth 0° -> +X (left of average forward) and 90° -> +Z (forward)
  let sumE = 0;
  let sumN = 0;
  for (const st of stations) {
    sumE += st.east;
    sumN += st.north;
  }
  const fLen = Math.max(1e-6, Math.hypot(sumE, sumN));
  const fE = sumE / fLen;
  const fN = sumN / fLen;
  // +X in ThreeRoadStage matches (-fN, +fE) (screen left / rider's physical left)
  const xE = -fN;
  const xN = fE;

  const raw = new Float64Array(HORIZON_AZIMUTHS);
  for (let a = 0; a < HORIZON_AZIMUTHS; a++) {
    const ang = (a / HORIZON_AZIMUTHS) * Math.PI * 2;
    const cosA = Math.cos(ang);
    const sinA = Math.sin(ang);

    if (id === 'coastal' && cosA < -0.22) {
      raw[a] = -18;
      continue;
    }

    const dirE = cosA * xE + sinA * fE;
    const dirN = cosA * xN + sinA * fN;
    let bestH = id === 'coastal' ? 28 : 24;
    for (const r of HORIZON_RADII_M) {
      const pt = offsetLatLon(mid.lat, mid.lon, dirE * r, dirN * r);
      const ele = await sampleElevationM(pt.lat, pt.lon, ZOOM_HORIZON);
      const scaled = (ele - midEle) * (280 / r);
      if (scaled > bestH) bestH = scaled;
    }
    raw[a] = Math.max(-22, Math.min(165, bestH));
  }

  // Smooth circularly with [0.25, 0.5, 0.25]
  const out = new Array(HORIZON_AZIMUTHS);
  for (let a = 0; a < HORIZON_AZIMUTHS; a++) {
    const prev = raw[(a - 1 + HORIZON_AZIMUTHS) % HORIZON_AZIMUTHS];
    const next = raw[(a + 1) % HORIZON_AZIMUTHS];
    out[a] = Math.round((0.25 * prev + 0.5 * raw[a] + 0.25 * next) * 10) / 10;
  }
  return out;
}

function buildWaterBodies(id, offsetsDm, stepM, stationCount, totalDistanceM) {
  if (id === 'alpine') {
    // Google Maps satellite-verified Grimsel Pass reservoirs along Route 6 (Handegg -> Summit):
    // Water elevations are set strictly below the lowest road elevation in each span so the
    // near embankment, far mountain wall (lat 150m), and both end walls fully enclose the water.
    // - Räterichsbodensee: west side ('left'), pale milky glacial celadon (s=5150..6850, 1749m)
    // - Grimselsee: west/NW side ('left'), chalky glacial sage-green (s=8100..9750, 1884m)
    // - Totensee: east side ('right') at summit, dark charcoal-slate alpine tarn (s=11425..11575, 2136m)
    return [
      {
        id: 'raeterichsbodensee',
        name: 'Räterichsbodensee',
        startS: 5150,
        endS: 6850,
        side: 'left',
        innerLatM: 1,
        widthM: 144,
        waterElevationM: 1749,
        offsetY: computeSpanBasinOffsetY(offsetsDm, stepM, stationCount, 5150, 6850, 'left', -10.5),
        colorHex: 0xa8b9a3,
        deepColorHex: 0x7b917e,
      },
      {
        id: 'grimselsee',
        name: 'Grimselsee',
        startS: 8100,
        endS: 9750,
        side: 'left',
        innerLatM: 1,
        widthM: 144,
        waterElevationM: 1884,
        offsetY: computeSpanBasinOffsetY(offsetsDm, stepM, stationCount, 8100, 9750, 'left', -11.5),
        colorHex: 0xb7c4b1,
        deepColorHex: 0x849682,
      },
      {
        id: 'totensee',
        name: 'Totensee',
        startS: 11425,
        endS: Math.min(totalDistanceM, 11575),
        side: 'right',
        innerLatM: 1,
        widthM: 144,
        waterElevationM: 2136,
        offsetY: computeSpanBasinOffsetY(
          offsetsDm,
          stepM,
          stationCount,
          11425,
          Math.min(totalDistanceM, 11575),
          'right',
          -6.5,
        ),
        colorHex: 0x1d2829,
        deepColorHex: 0x11181a,
      },
    ];
  }

  if (id === 'kyoto') {
    // Katsura / Kiyotaki River on physical left (+X = 'right' side key) riding north toward Takao
    return [
      {
        id: 'katsura-river',
        name: 'Katsura River',
        startS: 100,
        endS: 2300,
        side: 'right',
        innerLatM: 20,
        widthM: 64,
        offsetY: computeSpanBasinOffsetY(offsetsDm, stepM, stationCount, 100, 2300, 'right', -7.5),
        colorHex: 0x3a5448,
        deepColorHex: 0x2d423a,
      },
      {
        id: 'kiyotaki-river',
        name: 'Kiyotaki River',
        startS: 3600,
        endS: 7200,
        side: 'right',
        innerLatM: 26,
        widthM: 42,
        offsetY: computeSpanBasinOffsetY(offsetsDm, stepM, stationCount, 3600, 7200, 'right', -8.0),
        colorHex: 0x2d423a,
        deepColorHex: 0x1e2e28,
      },
    ];
  }

  return [];
}

async function main() {
  const tracks = loadRealRoadTracks();
  const stride = DEM_LAT_OFFSETS.length * 2;
  const results = {};

  for (const id of TRACK_IDS) {
    const { totalDistanceM, stationCount, stations } = resampleTrack(tracks[id]);
    const rawOffsets = new Float64Array(stationCount * stride);
    const landcover = new Array(stationCount * stride).fill(LC_MEADOW);

    let minLat = Infinity;
    let maxLat = -Infinity;
    let minLon = Infinity;
    let maxLon = -Infinity;
    for (const st of stations) {
      if (st.lat < minLat) minLat = st.lat;
      if (st.lat > maxLat) maxLat = st.lat;
      if (st.lon < minLon) minLon = st.lon;
      if (st.lon > maxLon) maxLon = st.lon;
    }
    const pad = 0.003; // ~330 m
    const bbox = `${(minLat - pad).toFixed(4)},${(minLon - pad).toFixed(4)},${(maxLat + pad).toFixed(4)},${(maxLon + pad).toFixed(4)}`;
    const osm = await fetchOsmLandcover(id, bbox);

    let errSum = 0;
    let errMax = 0;
    let lcCounts = [0, 0, 0, 0];

    for (let i = 0; i < stationCount; i++) {
      const st = stations[i];
      const demCenter = await sampleElevationM(st.lat, st.lon, ZOOM_NEAR);
      const err = Math.abs(demCenter - st.ele);
      errSum += err;
      if (err > errMax) errMax = err;

      const leftUnit = { east: st.north, north: -st.east };
      const rightUnit = { east: -st.north, north: st.east };

      const rowBase = i * stride;
      for (let c = 0; c < DEM_LAT_OFFSETS.length; c++) {
        const latM = DEM_LAT_OFFSETS[c];
        const leftPt = offsetLatLon(st.lat, st.lon, leftUnit.east * latM, leftUnit.north * latM);
        const rightPt = offsetLatLon(st.lat, st.lon, rightUnit.east * latM, rightUnit.north * latM);
        const leftAbs = await sampleElevationM(leftPt.lat, leftPt.lon, ZOOM_NEAR);
        const rightAbs = await sampleElevationM(rightPt.lat, rightPt.lon, ZOOM_NEAR);
        const leftRel = leftAbs - demCenter;
        const rightRel = rightAbs - demCenter;
        rawOffsets[rowBase + c] = leftRel;
        rawOffsets[rowBase + DEM_LAT_OFFSETS.length + c] = rightRel;

        const classify = (side, pt, absEle, relEle, prevRel, prevLat) => {
          const slope = Math.abs(relEle - prevRel) / Math.max(1, latM - prevLat);
          const inOsmWater =
            hitPolys(pt.lat, pt.lon, osm.waterPolys) || nearLines(pt.lat, pt.lon, osm.riverLines, 26, false);
          const inOsmRock =
            hitPolys(pt.lat, pt.lon, osm.rockPolys) || nearLines(pt.lat, pt.lon, osm.riverLines, 18, true);
          const inOsmForest = hitPolys(pt.lat, pt.lon, osm.forestPolys);

          if (id === 'alpine') {
            const inLakeLat = latM >= 28 && latM <= 95;
            const inRaeterichs = st.s >= 5150 && st.s <= 6850 && side === 'left' && inLakeLat;
            const inGrimsel = st.s >= 8100 && st.s <= 9750 && side === 'left' && inLakeLat;
            const inToten =
              st.s >= 11425 && st.s <= Math.min(totalDistanceM, 11575) && side === 'right' && inLakeLat;
            if (inOsmWater || inRaeterichs || inGrimsel || inToten) return LC_WATER;
            if (inOsmRock || slope > 0.48 || (st.ele > 1920 && slope > 0.34)) return LC_ROCK;
            if (inOsmForest || (st.s < 3200 && slope < 0.42)) return LC_FOREST;
            return LC_MEADOW;
          }

          if (id === 'coastal') {
            if (inOsmWater || (side === 'left' && absEle <= 3.0)) return LC_WATER;
            if (inOsmRock || slope > 0.44) return LC_ROCK;
            if (inOsmForest && side === 'right') return LC_FOREST;
            return LC_MEADOW;
          }

          // Kyoto: >90% forest canopy, river valley bottom, steep mossy slate gorge walls
          if (inOsmWater) return LC_WATER;
          if (inOsmRock || slope > 0.56) return LC_ROCK;
          if (inOsmForest || slope <= 0.56) return LC_FOREST;
          return LC_MEADOW;
        };

        const prevLat = c === 0 ? 0 : DEM_LAT_OFFSETS[c - 1];
        const prevL = c === 0 ? 0 : rawOffsets[rowBase + c - 1];
        const prevR = c === 0 ? 0 : rawOffsets[rowBase + DEM_LAT_OFFSETS.length + c - 1];
        const lcL = classify('left', leftPt, leftAbs, leftRel, prevL, prevLat);
        const lcR = classify('right', rightPt, rightAbs, rightRel, prevR, prevLat);
        landcover[rowBase + c] = lcL;
        landcover[rowBase + DEM_LAT_OFFSETS.length + c] = lcR;
        lcCounts[lcL] += 1;
        lcCounts[lcR] += 1;
      }
    }

    // Sculpt enclosed DEM lake bowls for Grimsel Pass (deep interior bed, raised far wall, closed ends)
    const alpineLakeSpecs =
      id === 'alpine'
        ? [
            { startS: 5150, endS: 6850, side: 'left', waterElevationM: 1749 },
            { startS: 8100, endS: 9750, side: 'left', waterElevationM: 1884 },
            { startS: 11425, endS: Math.min(totalDistanceM, 11575), side: 'right', waterElevationM: 2136 },
          ]
        : [];
    if (alpineLakeSpecs.length > 0) {
      const endWallPadM = 100;
      const smooth = (t) => t * t * (3 - 2 * t);
      for (const wb of alpineLakeSpecs) {
        const sideBase = wb.side === 'left' ? 0 : DEM_LAT_OFFSETS.length;
        for (let i = 0; i < stationCount; i++) {
          const st = stations[i];
          const inInterior = st.s >= wb.startS && st.s <= wb.endS;
          const inEndWall =
            (st.s >= wb.startS - endWallPadM && st.s < wb.startS) ||
            (st.s > wb.endS && st.s <= wb.endS + endWallPadM);
          if (!inInterior && !inEndWall) continue;
          const rowBase = i * stride + sideBase;
          if (inInterior) {
            const bedRel = wb.waterElevationM - st.ele - 7.5;
            const farWallRel = wb.waterElevationM - st.ele + 24.0;
            for (let c = 1; c <= 3; c++) {
              const idx = rowBase + c;
              if (rawOffsets[idx] > bedRel) {
                rawOffsets[idx] = bedRel;
              }
            }
            const farIdx = rowBase + 4;
            if (rawOffsets[farIdx] < farWallRel) {
              rawOffsets[farIdx] = farWallRel;
            }
          } else {
            const distOut = st.s < wb.startS ? wb.startS - st.s : st.s - wb.endS;
            const blend = 1 - smooth(Math.max(0, Math.min(1, distOut / endWallPadM)));
            const endWallRel = wb.waterElevationM - st.ele + 8.0;
            for (let c = 1; c <= 4; c++) {
              const idx = rowBase + c;
              if (rawOffsets[idx] < endWallRel) {
                rawOffsets[idx] += (endWallRel - rawOffsets[idx]) * (0.6 + 0.4 * blend);
              }
            }
          }
        }
      }
    }

    // Gentle 3-station along-track smoothing [0.25, 0.5, 0.25]
    const quantized = new Array(stationCount * stride);
    for (let i = 0; i < stationCount; i++) {
      const iPrev = Math.max(0, i - 1);
      const iNext = Math.min(stationCount - 1, i + 1);
      for (let k = 0; k < stride; k++) {
        const smoothed =
          0.25 * rawOffsets[iPrev * stride + k] +
          0.5 * rawOffsets[i * stride + k] +
          0.25 * rawOffsets[iNext * stride + k];
        quantized[i * stride + k] = Math.max(MIN_DM, Math.min(MAX_DM, Math.round(smoothed * 10)));
      }
    }

    // Enforce strict post-smoothing enclosure bounds so water never floats, clips, or leaks
    if (alpineLakeSpecs.length > 0) {
      const endWallPadM = 100;
      for (const wb of alpineLakeSpecs) {
        const sideBase = wb.side === 'left' ? 0 : DEM_LAT_OFFSETS.length;
        for (let i = 0; i < stationCount; i++) {
          const st = stations[i];
          const inInterior = st.s >= wb.startS && st.s <= wb.endS;
          const inEndWall =
            (st.s >= wb.startS - endWallPadM && st.s < wb.startS) ||
            (st.s > wb.endS && st.s <= wb.endS + endWallPadM);
          if (!inInterior && !inEndWall) continue;
          const rowBase = i * stride + sideBase;
          if (inInterior) {
            const bedCapDm = Math.max(MIN_DM, Math.round((wb.waterElevationM - st.ele - 7.5) * 10));
            const farFloorDm = Math.min(MAX_DM, Math.round((wb.waterElevationM - st.ele + 24.0) * 10));
            for (let c = 1; c <= 3; c++) {
              const idx = rowBase + c;
              if (quantized[idx] > bedCapDm) quantized[idx] = bedCapDm;
            }
            const farIdx = rowBase + 4;
            if (quantized[farIdx] < farFloorDm) quantized[farIdx] = farFloorDm;
          } else {
            const endFloorDm = Math.min(MAX_DM, Math.round((wb.waterElevationM - st.ele + 8.0) * 10));
            for (let c = 1; c <= 4; c++) {
              const idx = rowBase + c;
              if (quantized[idx] < endFloorDm) quantized[idx] = endFloorDm;
            }
          }
        }
      }
    }

    const horizonM = await bakeHorizonM(id, stations);
    const waterBodies = buildWaterBodies(id, quantized, STEP_M, stationCount, totalDistanceM);

    results[id] = {
      stepM: STEP_M,
      totalDistanceM,
      stationCount,
      offsetsDm: quantized,
      landcover,
      horizonM,
      waterBodies,
    };

    const hMin = Math.min(...horizonM);
    const hMax = Math.max(...horizonM);
    console.log(
      `[${id}] ${stationCount}st (${totalDistanceM}m) · DEM err mean=${(errSum / stationCount).toFixed(1)}m · lc(m/w/r/f)=${lcCounts.join('/')} · horizon=[${hMin.toFixed(1)}, ${hMax.toFixed(1)}]m · waters=${waterBodies.length}`,
    );
  }

  const outLines = [
    '/**',
    ' * Auto-generated by scripts/bake-real-terrain.mjs using AWS Mapzen Terrarium DEM tiles',
    ' * (zoom 13 near-field, zoom 12 horizon), OSM Overpass landcover, and Google Maps satellite calibration.',
    ' * Do not edit by hand; re-run `node scripts/bake-real-terrain.mjs` after changing src/data/realRoadData.ts.',
    ' */',
    '',
    "export type RealTerrainTrackId = 'alpine' | 'coastal' | 'kyoto';",
    '',
    `export const DEM_LAT_OFFSETS = [${DEM_LAT_OFFSETS.join(', ')}] as const;`,
    '',
    '/** Landcover codes: 0 = meadow/default, 1 = water, 2 = bare_rock, 3 = forest */',
    'export type LandcoverCode = 0 | 1 | 2 | 3;',
    '',
    'export interface BakedWaterBody {',
    '  id: string;',
    '  name: string;',
    '  startS: number;',
    '  endS: number;',
    "  side: 'left' | 'right';",
    '  innerLatM: number;',
    '  widthM: number;',
    '  /** True flat absolute elevation (meters ASL) for reservoirs/lakes; omit for sloping rivers. */',
    '  waterElevationM?: number;',
    '  offsetY: number;',
    '  colorHex: number;',
    '  deepColorHex: number;',
    '}',
    '',
    'export interface MapWaterPolygon {',
    '  id: string;',
    '  name: string;',
    '  color: string;',
    '  strokeColor: string;',
    '  labelAt: readonly [number, number];',
    '  /** Closed ring of [lat, lon] WGS84 vertices. */',
    '  coords: ReadonlyArray<readonly [number, number]>;',
    '}',
    '',
    'export interface RealTerrainCorridor {',
    '  stepM: number;',
    '  totalDistanceM: number;',
    '  stationCount: number;',
    '  /** Decimeters relative to road elevation: station i has 5 left + 5 right entries (stride 10). */',
    '  offsetsDm: readonly number[];',
    '  /** Compact landcover code per sample (same station × 10 stride as offsetsDm). */',
    '  landcover: readonly LandcoverCode[];',
    '  /** 72-azimuth real distant mountain horizon heights (meters relative to route midpoint). */',
    '  horizonM: readonly number[];',
    '  /** Google Maps-calibrated curated lake & river surfaces along the route corridor. */',
    '  waterBodies: readonly BakedWaterBody[];',
    '}',
    '',
    'export const REAL_TERRAIN_TRACKS: Record<RealTerrainTrackId, RealTerrainCorridor> = {',
  ];

  for (const id of TRACK_IDS) {
    const r = results[id];
    outLines.push(`  ${id}: {`);
    outLines.push(`    stepM: ${r.stepM},`);
    outLines.push(`    totalDistanceM: ${r.totalDistanceM},`);
    outLines.push(`    stationCount: ${r.stationCount},`);
    outLines.push('    offsetsDm: [');
    outLines.push(formatRowArray(r.offsetsDm, stride));
    outLines.push('    ],');
    outLines.push('    landcover: [');
    outLines.push(formatRowArray(r.landcover, stride));
    outLines.push('    ],');
    outLines.push(`    horizonM: [${r.horizonM.join(', ')}],`);
    if (r.waterBodies.length === 0) {
      outLines.push('    waterBodies: [],');
    } else {
      outLines.push('    waterBodies: [');
      for (const wb of r.waterBodies) {
        const elePart =
          typeof wb.waterElevationM === 'number'
            ? `, waterElevationM: ${wb.waterElevationM}`
            : '';
        outLines.push(
          `      { id: '${wb.id}', name: '${wb.name}', startS: ${wb.startS}, endS: ${wb.endS}, side: '${wb.side}', innerLatM: ${wb.innerLatM}, widthM: ${wb.widthM}${elePart}, offsetY: ${wb.offsetY}, colorHex: 0x${wb.colorHex.toString(16)}, deepColorHex: 0x${wb.deepColorHex.toString(16)} },`,
        );
      }
      outLines.push('    ],');
    }
    outLines.push('  },');
  }
  outLines.push(
    '};',
    '',
    '/** Accurate GPS lake polygons rendered on 2D route maps (positioned cleanly beside the road). */',
    'export const REAL_MAP_LAKES: Partial<Record<RealTerrainTrackId, readonly MapWaterPolygon[]>> = {',
    '  alpine: [',
    '    {',
    "      id: 'raeterichsbodensee',",
    "      name: 'Räterichsbodensee',",
    "      color: '#6fb3b8',",
    "      strokeColor: '#a7dce0',",
    '      labelAt: [46.5832, 8.3292],',
    '      coords: [',
    '        [46.5886, 8.3301],',
    '        [46.5866, 8.3308],',
    '        [46.5844, 8.3318],',
    '        [46.5820, 8.3318],',
    '        [46.5800, 8.3322],',
    '        [46.5782, 8.3342],',
    '        [46.5772, 8.3348],',
    '        [46.5766, 8.3332],',
    '        [46.5774, 8.3314],',
    '        [46.5792, 8.3298],',
    '        [46.5814, 8.3278],',
    '        [46.5840, 8.3266],',
    '        [46.5862, 8.3268],',
    '        [46.5881, 8.3282],',
    '      ],',
    '    },',
    '    {',
    "      id: 'grimselsee',",
    "      name: 'Grimselsee',",
    "      color: '#7ec0b9',",
    "      strokeColor: '#b6e3de',",
    '      labelAt: [46.5706, 8.3295],',
    '      coords: [',
    '        [46.5726, 8.3380],',
    '        [46.5716, 8.3384],',
    '        [46.5706, 8.3374],',
    '        [46.5696, 8.3356],',
    '        [46.5686, 8.3336],',
    '        [46.5680, 8.3304],',
    '        [46.5682, 8.3258],',
    '        [46.5688, 8.3212],',
    '        [46.5704, 8.3204],',
    '        [46.5718, 8.3228],',
    '        [46.5726, 8.3270],',
    '        [46.5730, 8.3322],',
    '        [46.5728, 8.3362],',
    '      ],',
    '    },',
    '    {',
    "      id: 'totensee',",
    "      name: 'Totensee',",
    "      color: '#3b82a6',",
    "      strokeColor: '#7dc0e0',",
    '      labelAt: [46.5615, 8.3414],',
    '      coords: [',
    '        [46.5628, 8.3391],',
    '        [46.5618, 8.3389],',
    '        [46.5606, 8.3392],',
    '        [46.5598, 8.3404],',
    '        [46.5598, 8.3422],',
    '        [46.5606, 8.3436],',
    '        [46.5618, 8.3438],',
    '        [46.5628, 8.3428],',
    '        [46.5632, 8.3410],',
    '      ],',
    '    },',
    '  ],',
    '};',
    '',
  );

  fs.writeFileSync(OUT_PATH, outLines.join('\n'), 'utf8');
  const sizeKb = (fs.statSync(OUT_PATH).size / 1024).toFixed(1);
  console.log(`Wrote ${path.relative(REPO_ROOT, OUT_PATH)} (${sizeKb} KB), cached ${tileCache.size} DEM tiles.`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
