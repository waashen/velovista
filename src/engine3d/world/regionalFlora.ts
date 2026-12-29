import * as THREE from 'three';
import type { ScenicTheme } from '../../types/ride';
import { cloneEzTreeFromCache, type EzTreeTemplateCache } from './ezTreeFactory';

export const REGIONAL_FLORA_SPECIES = {
  alpine: [
    'norway-spruce',
    'european-larch',
    'swiss-stone-pine',
    'alpine-birch',
    'alpenrose-meadow',
    'granite-krummholz',
  ],
  coastal: [
    'monterey-cypress',
    'coast-live-oak',
    'coastal-fan-palm',
    'coastal-sage-scrub',
    'california-poppy',
    'bluff-succulent-rock',
  ],
  kyoto: [
    'moso-bamboo',
    'japanese-maple',
    'sugi-cedar',
    'hinoki-cypress',
    'azalea-moss-mound',
    'temple-lantern-torii',
  ],
} as const satisfies Record<ScenicTheme, readonly string[]>;

export type RegionalSpeciesId = (typeof REGIONAL_FLORA_SPECIES)[ScenicTheme][number];

const GRASS_PALETTES: Record<ScenicTheme, readonly number[]> = {
  alpine: [0x4d8c3a, 0x649e42, 0x3d7534, 0x8ea342, 0x56913d],
  coastal: [0xc4a259, 0xb09052, 0x7a947c, 0x6f854b, 0xd1b36b],
  kyoto: [0x2f6939, 0x438745, 0x35733e, 0x579448, 0x285c34],
};

const ACCENT_PALETTES: Record<ScenicTheme, readonly number[]> = {
  alpine: [0xe14b86, 0x3b82f6, 0xfacc15, 0xf8fafc],
  coastal: [0xf97316, 0xfb923c, 0xeab308, 0xc084fc],
  kyoto: [0x3a7d44, 0x4d8f4f, 0xdc2626, 0xea580c],
};

export function getRegionalGrassPalette(theme: ScenicTheme): readonly number[] {
  return GRASS_PALETTES[theme];
}

export function getRegionalAccentPalette(theme: ScenicTheme): readonly number[] {
  return ACCENT_PALETTES[theme];
}

/**
 * Pure Three.js 9-blade arched 3D grass clump geometry with dark-root to bright-tip
 * vertex shading so `InstancedMesh` + `instanceColor` renders lush depth in 1 draw call.
 */
export function createGrassClumpGeometry(): THREE.BufferGeometry {
  const positions: number[] = [];
  const colors: number[] = [];
  const indices: number[] = [];
  const bladeCount = 9;

  for (let b = 0; b < bladeCount; b++) {
    const angle = (b / bladeCount) * Math.PI * 2 + (b % 3) * 0.27;
    const radialOffset = 0.04 + (b % 3) * 0.055;
    const ox = Math.cos(angle) * radialOffset;
    const oz = Math.sin(angle) * radialOffset;
    const nx = Math.cos(angle);
    const nz = Math.sin(angle);
    // Tangent perpendicular to radial direction for blade width
    const tx = -nz;
    const tz = nx;

    const h = 0.34 + ((b * 37) % 10) * 0.028;
    const splay = 0.14 + ((b * 53) % 7) * 0.028;
    const w0 = 0.036 + (b % 2) * 0.008;
    const w1 = w0 * 0.62;

    const vBase = b * 5;
    // Base pair (root shade 0.42)
    positions.push(ox - tx * w0, 0, oz - tz * w0);
    colors.push(0.42, 0.42, 0.42);
    positions.push(ox + tx * w0, 0, oz + tz * w0);
    colors.push(0.42, 0.42, 0.42);

    // Mid pair (mid shade 0.78)
    const mx = ox + nx * splay * 0.45;
    const mz = oz + nz * splay * 0.45;
    const my = h * 0.56;
    positions.push(mx - tx * w1, my, mz - tz * w1);
    colors.push(0.78, 0.78, 0.78);
    positions.push(mx + tx * w1, my, mz + tz * w1);
    colors.push(0.78, 0.78, 0.78);

    // Sunlit tapered tip (1.12)
    const tipX = ox + nx * splay * 1.18;
    const tipZ = oz + nz * splay * 1.18;
    const tipY = h * 0.96;
    positions.push(tipX, tipY, tipZ);
    colors.push(1.12, 1.12, 1.12);

    indices.push(vBase, vBase + 1, vBase + 2);
    indices.push(vBase + 1, vBase + 3, vBase + 2);
    indices.push(vBase + 2, vBase + 3, vBase + 4);
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

/**
 * Pure Three.js verge accent geometry (`alpine`/`coastal` wildflower clusters,
 * `kyoto` radiating fern-frond / maple-leaf rosettes) with vertex shading so
 * `instanceColor` tints cleanly without double-darkening.
 */
export function createVergeAccentGeometry(theme: ScenicTheme): THREE.BufferGeometry {
  const positions: number[] = [];
  const colors: number[] = [];
  const indices: number[] = [];
  let vOffset = 0;

  const pushTri = (
    ax: number,
    ay: number,
    az: number,
    ac: number,
    bx: number,
    by: number,
    bz: number,
    bc: number,
    cx: number,
    cy: number,
    cz: number,
    cc: number,
  ) => {
    positions.push(ax, ay, az, bx, by, bz, cx, cy, cz);
    colors.push(ac, ac, ac, bc, bc, bc, cc, cc, cc);
    indices.push(vOffset, vOffset + 1, vOffset + 2);
    vOffset += 3;
  };

  if (theme === 'kyoto') {
    // 7 radiating arched fern fronds / autumn leaf sprays
    const frondCount = 7;
    for (let f = 0; f < frondCount; f++) {
      const ang = (f / frondCount) * Math.PI * 2 + (f % 2) * 0.22;
      const nx = Math.cos(ang);
      const nz = Math.sin(ang);
      const tx = -nz;
      const tz = nx;
      const len = 0.38 + (f % 3) * 0.08;
      const lift = 0.16 + (f % 2) * 0.09;
      const halfW = 0.085;

      const mx = nx * len * 0.55;
      const mz = nz * len * 0.55;
      const tipX = nx * len;
      const tipZ = nz * len;

      // Base to mid left/right
      pushTri(
        0,
        0.02,
        0,
        0.55,
        mx - tx * halfW,
        lift,
        mz - tz * halfW,
        0.92,
        mx + tx * halfW,
        lift,
        mz + tz * halfW,
        0.92,
      );
      // Mid to drooping tip
      pushTri(
        mx - tx * halfW,
        lift,
        mz - tz * halfW,
        0.92,
        tipX,
        lift * 0.45,
        tipZ,
        1.1,
        mx + tx * halfW,
        lift,
        mz + tz * halfW,
        0.92,
      );
    }
  } else {
    // 4 low stemmed wildflower / California poppy cup tufts
    const blooms = [
      { ox: 0, oz: 0, h: 0.34, r: 0.11 },
      { ox: 0.16, oz: 0.11, h: 0.28, r: 0.095 },
      { ox: -0.15, oz: 0.1, h: 0.31, r: 0.1 },
      { ox: 0.03, oz: -0.16, h: 0.26, r: 0.09 },
    ];
    for (const b of blooms) {
      // Narrow supporting stem strip (darkened base)
      pushTri(
        b.ox - 0.015,
        0,
        b.oz,
        0.48,
        b.ox + 0.015,
        0,
        b.oz,
        0.48,
        b.ox,
        b.h,
        b.oz,
        0.72,
      );
      // 5-petal cupped blossom ring
      const petals = 5;
      for (let p = 0; p < petals; p++) {
        const a1 = (p / petals) * Math.PI * 2;
        const a2 = ((p + 0.72) / petals) * Math.PI * 2;
        pushTri(
          b.ox,
          b.h - 0.01,
          b.oz,
          0.76,
          b.ox + Math.cos(a1) * b.r,
          b.h + 0.045,
          b.oz + Math.sin(a1) * b.r,
          1.12,
          b.ox + Math.cos(a2) * b.r,
          b.h + 0.045,
          b.oz + Math.sin(a2) * b.r,
          1.12,
        );
      }
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

function makePropRng(theme: ScenicTheme, seed: number, side?: 'left' | 'right'): () => number {
  const themeSalt = theme === 'alpine' ? 0x1a2b3c4d : theme === 'coastal' ? 0x2c3d4e5f : 0x3e4f5a6b;
  const sideSalt = side === 'left' ? 0x10203041 : side === 'right' ? 0x50607083 : 0x90a0b0c5;
  let state = (Math.imul(seed + 1, 0x9e3779b1) ^ themeSalt ^ sideSalt) >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function range(rng: () => number, min: number, max: number): number {
  return min + rng() * (max - min);
}

function pick<T>(rng: () => number, items: readonly T[]): T {
  return items[Math.min(items.length - 1, Math.floor(rng() * items.length))];
}

function stdMat(
  color: number,
  roughness = 0.88,
  opts?: {
    flatShading?: boolean;
    metalness?: number;
    side?: THREE.Side;
    emissive?: number;
    emissiveIntensity?: number;
  },
): THREE.MeshStandardMaterial {
  return new THREE.MeshStandardMaterial({
    color,
    roughness,
    flatShading: opts?.flatShading ?? true,
    metalness: opts?.metalness ?? 0,
    ...(opts?.side !== undefined ? { side: opts.side } : {}),
    ...(opts?.emissive !== undefined
      ? { emissive: new THREE.Color(opts.emissive), emissiveIntensity: opts.emissiveIntensity ?? 1 }
      : {}),
  });
}

function weightedPick<T extends string>(
  rng: () => number,
  entries: ReadonlyArray<readonly [T, number]>,
): T {
  let total = 0;
  for (const [, w] of entries) total += w;
  let roll = rng() * total;
  for (const [id, w] of entries) {
    if (w <= 0) continue;
    roll -= w;
    if (roll <= 0) return id;
  }
  return entries[0][0];
}

// ---------------------------------------------------------------------------
// Reusable botanical sub-part helpers
// ---------------------------------------------------------------------------

function addRootFlare(
  g: THREE.Group,
  rng: () => number,
  radius: number,
  height: number,
  mat: THREE.Material,
  mossMat?: THREE.Material,
): void {
  const flare = new THREE.Mesh(
    new THREE.CylinderGeometry(radius * 0.62, radius * 1.38, height, 7),
    mat,
  );
  flare.position.y = height * 0.5;
  flare.castShadow = true;
  g.add(flare);

  // 3 buttress root spurs
  for (let i = 0; i < 3; i++) {
    const ang = (i / 3) * Math.PI * 2 + range(rng, -0.35, 0.35);
    const spur = new THREE.Mesh(
      new THREE.ConeGeometry(radius * 0.34, height * 1.15, 5),
      mat,
    );
    spur.position.set(
      Math.cos(ang) * radius * 0.72,
      height * 0.32,
      Math.sin(ang) * radius * 0.72,
    );
    spur.rotation.set(Math.sin(ang) * 0.52, ang, -Math.cos(ang) * 0.52);
    g.add(spur);
  }

  if (mossMat) {
    const collar = new THREE.Mesh(
      new THREE.DodecahedronGeometry(radius * 0.95, 0),
      mossMat,
    );
    collar.scale.set(1.25, 0.25, 1.2);
    collar.position.set(range(rng, -0.1, 0.1), 0.1, range(rng, -0.1, 0.1));
    g.add(collar);
  }
}

function addBasalTufts(
  g: THREE.Group,
  rng: () => number,
  count: number,
  spreadRadius: number,
  bladeColor: number,
  bladeHeight = 0.42,
): void {
  const mat = stdMat(bladeColor, 0.88, { side: THREE.DoubleSide });
  for (let i = 0; i < count; i++) {
    const ang = (i / count) * Math.PI * 2 + range(rng, -0.35, 0.35);
    const dist = range(rng, spreadRadius * 0.38, spreadRadius);
    const h = bladeHeight * range(rng, 0.72, 1.28);
    const blade = new THREE.Mesh(new THREE.ConeGeometry(0.065, h, 3), mat);
    blade.scale.set(1.15, 1, 0.28);
    blade.position.set(
      Math.cos(ang) * dist,
      h * 0.42,
      Math.sin(ang) * dist,
    );
    blade.rotation.set(
      Math.sin(ang) * range(rng, 0.38, 0.78),
      ang,
      -Math.cos(ang) * range(rng, 0.38, 0.78),
    );
    g.add(blade);
  }
}

function addBranchSegment(
  g: THREE.Group,
  from: THREE.Vector3,
  to: THREE.Vector3,
  radius: number,
  mat: THREE.Material,
): void {
  const mid = new THREE.Vector3().lerpVectors(from, to, 0.5);
  mid.y += 0.1;
  const curve = new THREE.CatmullRomCurve3([from, mid, to]);
  const mesh = new THREE.Mesh(new THREE.TubeGeometry(curve, 4, radius, 5, false), mat);
  mesh.castShadow = true;
  g.add(mesh);
}

function addLayeredPad(
  g: THREE.Group,
  center: THREE.Vector3,
  radius: number,
  scaleX: number,
  scaleY: number,
  scaleZ: number,
  underMat: THREE.Material,
  topMat: THREE.Material,
  rng: () => number,
): void {
  const under = new THREE.Mesh(new THREE.DodecahedronGeometry(radius, 0), underMat);
  under.scale.set(scaleX * 1.05, scaleY * 0.72, scaleZ * 1.02);
  under.position.set(center.x, center.y - radius * scaleY * 0.16, center.z);
  under.rotation.y = rng() * Math.PI * 2;
  under.castShadow = true;
  g.add(under);

  const top = new THREE.Mesh(new THREE.DodecahedronGeometry(radius * 0.88, 1), topMat);
  top.scale.set(scaleX * 0.96, scaleY * 0.85, scaleZ * 0.94);
  top.position.set(
    center.x + range(rng, -0.14, 0.14),
    center.y + radius * scaleY * 0.24,
    center.z + range(rng, -0.14, 0.14),
  );
  top.rotation.y = rng() * Math.PI * 2;
  top.castShadow = true;
  g.add(top);
}

function addStemmedFlower(
  g: THREE.Group,
  x: number,
  z: number,
  height: number,
  headRadius: number,
  stemMat: THREE.Material,
  petalMat: THREE.Material,
): void {
  const stem = new THREE.Mesh(
    new THREE.CylinderGeometry(0.018, 0.024, height, 4),
    stemMat,
  );
  stem.position.set(x, height * 0.5, z);
  g.add(stem);

  const head = new THREE.Mesh(new THREE.DodecahedronGeometry(headRadius, 0), petalMat);
  head.scale.set(1.2, 0.65, 1.2);
  head.position.set(x, height, z);
  g.add(head);
}

// ---------------------------------------------------------------------------
// Alpine Flora (Swiss Alps: Grimsel / Furka montane–subalpine, 1,180–1,460 m)
// ---------------------------------------------------------------------------

function buildNorwaySpruce(g: THREE.Group, rng: () => number): void {
  const height = range(rng, 6.8, 10.8);
  const leanX = range(rng, -0.04, 0.04);
  const leanZ = range(rng, -0.04, 0.04);

  const trunkMat = stdMat(pick(rng, [0x4b3222, 0x573a27, 0x3f2a1d]), 0.92, { flatShading: false });
  const mossMat = stdMat(0x3a6136, 0.92);
  addRootFlare(g, rng, 0.28, 0.68, trunkMat, mossMat);

  const trunk = new THREE.Mesh(
    new THREE.CylinderGeometry(0.08, 0.27, height * 0.58, 7),
    trunkMat,
  );
  trunk.position.y = height * 0.29;
  trunk.rotation.set(leanZ, 0, leanX);
  trunk.castShadow = true;
  g.add(trunk);

  // Lower dead-branch stubs characteristic of Norway spruce
  for (let s = 0; s < 3; s++) {
    const sy = range(rng, 0.9, height * 0.22);
    const sa = (s / 3) * Math.PI * 2 + rng();
    addBranchSegment(
      g,
      new THREE.Vector3(0, sy, 0),
      new THREE.Vector3(Math.cos(sa) * 0.55, sy - 0.14, Math.sin(sa) * 0.55),
      0.032,
      trunkMat,
    );
  }

  const tiers = rng() > 0.45 ? 7 : 6;
  const innerMat = stdMat(pick(rng, [0x113124, 0x163d2d]), 0.9);
  const outerMat = stdMat(pick(rng, [0x1d4b37, 0x22563f]), 0.86);
  const tipMat = stdMat(0x286347, 0.84);
  const frostMat = stdMat(0xe2edf5, 0.72);
  const hasSnow = height > 8.6 && rng() > 0.42;

  const canopyStart = height * 0.15;
  const canopySpan = height * 0.82;

  for (let i = 0; i < tiers; i++) {
    const t = i / (tiers - 1);
    const y = canopyStart + t * (canopySpan * 0.84);
    const radius = (2.05 - t * 1.38) * range(rng, 0.9, 1.12);
    const tierH = (canopySpan / tiers) * range(rng, 1.45, 1.75);
    const cx = leanX * t * 1.4;
    const cz = leanZ * t * 1.4;

    // Darker shaded interior core cone
    const core = new THREE.Mesh(
      new THREE.ConeGeometry(radius * 0.82, tierH, 7),
      innerMat,
    );
    core.position.set(cx, y + tierH * 0.36, cz);
    core.castShadow = true;
    g.add(core);

    // Radially projecting scalloped bough skirt wedges
    const boughs = i < tiers - 2 ? 5 : 4;
    for (let b = 0; b < boughs; b++) {
      const ang = (b / boughs) * Math.PI * 2 + i * 0.72 + range(rng, -0.2, 0.2);
      const boughR = radius * range(rng, 0.46, 0.62);
      const wedge = new THREE.Mesh(
        new THREE.ConeGeometry(boughR, tierH * 0.68, 5),
        i >= tiers - 2 ? tipMat : outerMat,
      );
      wedge.scale.set(1.0, 0.78, 1.25);
      wedge.position.set(
        cx + Math.cos(ang) * radius * 0.48,
        y + tierH * 0.16,
        cz + Math.sin(ang) * radius * 0.48,
      );
      wedge.rotation.set(Math.sin(ang) * 0.56, ang, -Math.cos(ang) * 0.56);
      wedge.castShadow = true;
      g.add(wedge);
    }

    if (hasSnow && i >= tiers - 3) {
      const frost = new THREE.Mesh(
        new THREE.ConeGeometry(radius * 0.62, tierH * 0.34, 6),
        frostMat,
      );
      frost.position.set(cx, y + tierH * 0.66, cz);
      g.add(frost);
    }
  }

  // Slender spruce leader spire
  const leader = new THREE.Mesh(new THREE.ConeGeometry(0.28, 1.35, 6), tipMat);
  leader.position.set(leanX * 1.4, height - 0.15, leanZ * 1.4);
  g.add(leader);

  addBasalTufts(g, rng, 5, 1.0, 0x457d35, 0.36);
}

function buildEuropeanLarch(g: THREE.Group, rng: () => number): void {
  const height = range(rng, 6.4, 9.8);
  const trunkMat = stdMat(0x5c4636, 0.92, { flatShading: false });
  const branchMat = stdMat(0x6b5240, 0.9, { flatShading: false });
  addRootFlare(g, rng, 0.25, 0.62, trunkMat);

  const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.065, 0.24, height * 0.92, 7), trunkMat);
  trunk.position.y = height * 0.46;
  trunk.rotation.set(range(rng, -0.04, 0.04), 0, range(rng, -0.04, 0.04));
  trunk.castShadow = true;
  g.add(trunk);

  const shadeMat = stdMat(pick(rng, [0x9a7522, 0x8f8c26]), 0.87);
  const midMat = stdMat(pick(rng, [0xc8962e, 0xb5a42e]), 0.84);
  const brightMat = stdMat(pick(rng, [0xe3b43b, 0xd4c23e]), 0.82);

  const whorls = rng() > 0.4 ? 6 : 5;
  for (let i = 0; i < whorls; i++) {
    const t = i / (whorls - 1);
    const y = height * (0.24 + t * 0.66);
    const spread = (2.25 - t * 1.38) * range(rng, 0.88, 1.14);
    const limbs = i < whorls - 1 ? 4 : 3;

    for (let b = 0; b < limbs; b++) {
      const ang = (b / limbs) * Math.PI * 2 + i * 0.88 + range(rng, -0.25, 0.25);
      const reach = spread * range(rng, 0.72, 1.05);
      const startPt = new THREE.Vector3(0, y, 0);
      const endPt = new THREE.Vector3(
        Math.cos(ang) * reach,
        y + (i > 2 ? 0.34 : 0.06),
        Math.sin(ang) * reach,
      );
      addBranchSegment(g, startPt, endPt, Math.max(0.025, 0.062 * (1 - t * 0.5)), branchMat);

      const midPt = new THREE.Vector3().lerpVectors(startPt, endPt, 0.58);
      addLayeredPad(
        g,
        midPt.add(new THREE.Vector3(0, 0.08, 0)),
        range(rng, 0.42, 0.64) * (1 - t * 0.3),
        1.25,
        0.34,
        1.0,
        shadeMat,
        midMat,
        rng,
      );
      addLayeredPad(
        g,
        endPt.clone().add(new THREE.Vector3(0, 0.1, 0)),
        range(rng, 0.36, 0.55) * (1 - t * 0.28),
        1.35,
        0.3,
        0.92,
        midMat,
        brightMat,
        rng,
      );
    }
  }

  addBasalTufts(g, rng, 5, 0.95, 0x7b943a, 0.38);
}

function buildSwissStonePine(g: THREE.Group, rng: () => number): void {
  const height = range(rng, 5.4, 7.8);
  const trunkMat = stdMat(0x523f33, 0.92, { flatShading: false });
  const mossMat = stdMat(0x3b6339, 0.92);
  addRootFlare(g, rng, 0.28, 0.66, trunkMat, mossMat);

  const curve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(0, 0, 0),
    new THREE.Vector3(range(rng, -0.32, 0.32), height * 0.32, range(rng, -0.22, 0.22)),
    new THREE.Vector3(range(rng, -0.45, 0.45), height * 0.6, range(rng, -0.3, 0.3)),
  ]);
  const mainTrunk = new THREE.Mesh(new THREE.TubeGeometry(curve, 6, 0.21, 6, false), trunkMat);
  mainTrunk.castShadow = true;
  g.add(mainTrunk);

  const darkMat = stdMat(0x1b3c29, 0.9);
  const midMat = stdMat(0x264e36, 0.87);
  const sunlitMat = stdMat(0x336645, 0.84);
  const splitPt = curve.getPoint(1);
  const boughs = 3;

  for (let b = 0; b < boughs; b++) {
    const ang = (b / boughs) * Math.PI * 2 + range(rng, -0.35, 0.35);
    const reach = range(rng, 1.0, 1.7);
    const endPt = new THREE.Vector3(
      splitPt.x + Math.cos(ang) * reach,
      height * range(rng, 0.78, 0.96),
      splitPt.z + Math.sin(ang) * reach,
    );
    addBranchSegment(g, splitPt, endPt, 0.11, trunkMat);

    // 3 overlapping sub-tufts per bough
    for (let s = 0; s < 3; s++) {
      const sAng = ang + (s - 1) * 0.85;
      const pos = endPt.clone().add(
        new THREE.Vector3(Math.cos(sAng) * 0.48, s === 1 ? 0.32 : 0.08, Math.sin(sAng) * 0.48),
      );
      addLayeredPad(
        g,
        pos,
        range(rng, 0.72, 1.05),
        1.25,
        0.58,
        1.08,
        darkMat,
        s === 1 ? sunlitMat : midMat,
        rng,
      );
    }
  }

  // Crown cushion
  addLayeredPad(
    g,
    new THREE.Vector3(splitPt.x, height * 0.98, splitPt.z),
    range(rng, 1.05, 1.35),
    1.3,
    0.66,
    1.18,
    darkMat,
    sunlitMat,
    rng,
  );

  addBasalTufts(g, rng, 6, 1.05, 0x457d35, 0.38);
}

function buildAlpineBirch(g: THREE.Group, rng: () => number): void {
  const stems = rng() > 0.4 ? 3 : 2;
  const barkMat = stdMat(0xe2e8f0, 0.78, { flatShading: false });
  const bandMat = stdMat(0x334155, 0.9, { flatShading: false });
  const twigMat = stdMat(0x64748b, 0.88, { flatShading: false });
  const leafDark = stdMat(0x4b7733, 0.86);
  const leafMid = stdMat(0x65963e, 0.84);
  const leafSun = stdMat(0x88b34c, 0.82);

  for (let s = 0; s < stems; s++) {
    const h = range(rng, 4.8, 7.0);
    const ang = (s / stems) * Math.PI * 2 + range(rng, -0.3, 0.3);
    const lean = range(rng, 0.28, 0.72);
    const stemCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(Math.cos(ang) * 0.14, 0, Math.sin(ang) * 0.14),
      new THREE.Vector3(Math.cos(ang) * lean * 0.45, h * 0.48, Math.sin(ang) * lean * 0.45),
      new THREE.Vector3(Math.cos(ang) * lean, h, Math.sin(ang) * lean),
    ]);
    const stem = new THREE.Mesh(new THREE.TubeGeometry(stemCurve, 6, 0.082, 6, false), barkMat);
    stem.castShadow = true;
    g.add(stem);

    for (const frac of [0.18, 0.34, 0.52, 0.7]) {
      const pt = stemCurve.getPoint(frac);
      const band = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.09, 0.075, 6), bandMat);
      band.position.copy(pt);
      g.add(band);
    }

    // Fine angled side branches + airy layered leaf puffs
    for (let b = 0; b < 3; b++) {
      const frac = 0.55 + b * 0.18;
      const bStart = stemCurve.getPoint(frac);
      const bAng = ang + (b - 1) * 1.45 + range(rng, -0.3, 0.3);
      const bEnd = bStart
        .clone()
        .add(new THREE.Vector3(Math.cos(bAng) * range(rng, 0.65, 1.15), range(rng, 0.35, 0.8), Math.sin(bAng) * range(rng, 0.65, 1.15)));
      addBranchSegment(g, bStart, bEnd, 0.032, twigMat);

      addLayeredPad(
        g,
        bEnd,
        range(rng, 0.55, 0.85),
        1.1,
        0.78,
        1.05,
        b === 0 ? leafDark : leafMid,
        leafSun,
        rng,
      );
    }
  }

  addBasalTufts(g, rng, 7, 1.0, 0x5c963d, 0.44);
}

function buildAlpenroseMeadow(g: THREE.Group, rng: () => number): void {
  const shrubDark = stdMat(0x2d4a27, 0.92);
  const shrubMid = stdMat(0x3f6133, 0.92);
  const shrubLight = stdMat(0x52753b, 0.9);
  const stemMat = stdMat(0x4c6e34, 0.9);
  const pinkMat = stdMat(0xe14b86, 0.72);
  const gentianMat = stdMat(0x2563eb, 0.7);
  const arnicaMat = stdMat(0xfacc15, 0.7);

  const mounds = 4 + Math.floor(rng() * 2);
  for (let i = 0; i < mounds; i++) {
    const r = range(rng, 0.42, 0.84);
    const ox = range(rng, -1.0, 1.0);
    const oz = range(rng, -0.78, 0.78);
    addLayeredPad(
      g,
      new THREE.Vector3(ox, r * 0.3, oz),
      r,
      range(rng, 1.1, 1.45),
      range(rng, 0.48, 0.72),
      range(rng, 0.95, 1.3),
      shrubDark,
      i % 2 === 0 ? shrubMid : shrubLight,
      rng,
    );

    const blossoms = 3 + Math.floor(rng() * 2);
    for (let f = 0; f < blossoms; f++) {
      const fMat = i % 3 === 0 ? pinkMat : f % 2 === 0 ? gentianMat : arnicaMat;
      addStemmedFlower(
        g,
        ox + range(rng, -r * 0.62, r * 0.62),
        oz + range(rng, -r * 0.62, r * 0.62),
        r * range(rng, 0.62, 0.95),
        range(rng, 0.085, 0.14),
        stemMat,
        fMat,
      );
    }
  }

  addBasalTufts(g, rng, 10, 1.35, 0x528f3b, 0.46);
}

function buildGraniteKrummholz(g: THREE.Group, rng: () => number): void {
  const rockA = stdMat(0x64748b, 0.93);
  const rockB = stdMat(0x788596, 0.92);
  const mossMat = stdMat(0x3f6a3f, 0.9);
  const mugoDark = stdMat(0x183827, 0.9);
  const mugoMid = stdMat(0x255239, 0.87);

  const count = 3 + Math.floor(rng() * 2);
  for (let i = 0; i < count; i++) {
    const r = i === 0 ? range(rng, 0.85, 1.32) : range(rng, 0.42, 0.78);
    const rock = new THREE.Mesh(new THREE.DodecahedronGeometry(r, 0), i % 2 === 0 ? rockA : rockB);
    rock.scale.set(range(rng, 1.1, 1.48), range(rng, 0.56, 0.82), range(rng, 0.9, 1.25));
    rock.position.set(i === 0 ? 0 : range(rng, -1.05, 1.05), r * 0.36, i === 0 ? 0 : range(rng, -0.72, 0.72));
    rock.rotation.set(range(rng, -0.2, 0.2), rng() * Math.PI * 2, range(rng, -0.2, 0.2));
    rock.castShadow = true;
    g.add(rock);
  }

  // Moss cushions
  for (let m = 0; m < 2; m++) {
    const moss = new THREE.Mesh(new THREE.DodecahedronGeometry(range(rng, 0.34, 0.48), 0), mossMat);
    moss.scale.set(1.25, 0.28, 0.95);
    moss.position.set(range(rng, -0.35, 0.35), 0.72 - m * 0.14, range(rng, -0.25, 0.25));
    g.add(moss);
  }

  // Multi-pad wind-bent Pinus mugo dwarf pine
  for (let p = 0; p < 4; p++) {
    addLayeredPad(
      g,
      new THREE.Vector3(0.72 + p * 0.28, 0.28 + p * 0.14, range(rng, -0.32, 0.32)),
      range(rng, 0.42, 0.68),
      1.3,
      0.5,
      1.0,
      mugoDark,
      mugoMid,
      rng,
    );
  }

  addBasalTufts(g, rng, 8, 1.3, 0x4b8736, 0.42);
}

// ---------------------------------------------------------------------------
// Coastal Flora (Big Sur / Highway 1 headlands)
// ---------------------------------------------------------------------------

function buildMontereyCypress(g: THREE.Group, rng: () => number, side?: 'left' | 'right'): void {
  const height = range(rng, 5.4, 8.0);
  // Ocean is on the left (-X), so coastal gales sweep trees inland (+X).
  const leanDir = side === 'left' ? 1 : range(rng, -0.4, 1) >= 0 ? 1 : -1;
  const leanAmt = side === 'left' ? range(rng, 1.45, 2.35) : range(rng, 0.7, 1.5);
  const barkMat = stdMat(0x7c7269, 0.92, { flatShading: false });
  const underPadMat = stdMat(0x163827, 0.9);
  const topPadMat = stdMat(0x275b3f, 0.85);
  const brightPadMat = stdMat(0x326e4b, 0.83);

  addRootFlare(g, rng, 0.28, 0.68, barkMat);

  const trunkCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(0, 0, 0),
    new THREE.Vector3(leanDir * leanAmt * 0.32, height * 0.3, range(rng, -0.25, 0.25)),
    new THREE.Vector3(leanDir * leanAmt * 0.78, height * 0.6, range(rng, -0.35, 0.35)),
    new THREE.Vector3(leanDir * leanAmt, height * 0.78, range(rng, -0.28, 0.28)),
  ]);
  const trunk = new THREE.Mesh(new THREE.TubeGeometry(trunkCurve, 8, 0.2, 6, false), barkMat);
  trunk.castShadow = true;
  g.add(trunk);

  const apex = trunkCurve.getPoint(1);
  const limbs = rng() > 0.3 ? 4 : 3;
  for (let b = 0; b < limbs; b++) {
    const startPt = trunkCurve.getPoint(0.5 + b * 0.14);
    const dx = leanDir * range(rng, 0.9, 1.95) + (b === 1 ? -leanDir * 0.45 : 0);
    const dz = (b - 1.5) * range(rng, 0.62, 1.05);
    const endPt = new THREE.Vector3(startPt.x + dx, height * range(rng, 0.8, 0.98), startPt.z + dz);
    addBranchSegment(g, startPt, endPt, 0.088, barkMat);

    // Secondary twig spur
    const midPt = new THREE.Vector3().lerpVectors(startPt, endPt, 0.6);
    const twigEnd = midPt
      .clone()
      .add(new THREE.Vector3(leanDir * 0.55, 0.28, dz * 0.35));
    addBranchSegment(g, midPt, twigEnd, 0.045, barkMat);

    addLayeredPad(
      g,
      endPt.clone().add(new THREE.Vector3(leanDir * 0.22, 0.16, 0)),
      range(rng, 0.95, 1.42),
      range(rng, 1.45, 1.9),
      range(rng, 0.28, 0.42),
      range(rng, 1.05, 1.38),
      underPadMat,
      b % 2 === 0 ? topPadMat : brightPadMat,
      rng,
    );
  }

  // Broad upper windswept bonsai-like shelf
  addLayeredPad(
    g,
    new THREE.Vector3(apex.x + leanDir * 0.42, height * 0.96, apex.z),
    range(rng, 1.18, 1.55),
    1.85,
    0.34,
    1.28,
    underPadMat,
    brightPadMat,
    rng,
  );

  addBasalTufts(g, rng, 7, 1.15, 0xb89a56, 0.46);
}

function buildCoastLiveOak(g: THREE.Group, rng: () => number): void {
  const barkMat = stdMat(0x4b423c, 0.92, { flatShading: false });
  const leafDark = stdMat(0x213a26, 0.9);
  const leafMid = stdMat(0x2f5235, 0.87);
  const leafSun = stdMat(0x41693f, 0.84);

  const trunkH = range(rng, 1.9, 2.8);
  addRootFlare(g, rng, 0.32, 0.65, barkMat);

  const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.23, 0.33, trunkH, 7), barkMat);
  trunk.position.y = trunkH * 0.5;
  trunk.rotation.set(range(rng, -0.07, 0.07), 0, range(rng, -0.09, 0.09));
  trunk.castShadow = true;
  g.add(trunk);

  const forkPt = new THREE.Vector3(0, trunkH * 0.86, 0);
  for (let i = 0; i < 4; i++) {
    const ang = (i / 4) * Math.PI * 2 + range(rng, -0.3, 0.3);
    const reach = range(rng, 1.15, 1.85);
    const endPt = new THREE.Vector3(
      Math.cos(ang) * reach,
      trunkH + range(rng, 1.15, 2.05),
      Math.sin(ang) * reach,
    );
    addBranchSegment(g, forkPt, endPt, 0.12, barkMat);

    // Secondary branch
    const subEnd = endPt
      .clone()
      .add(new THREE.Vector3(Math.cos(ang + 0.55) * 0.85, 0.55, Math.sin(ang + 0.55) * 0.85));
    addBranchSegment(g, endPt, subEnd, 0.065, barkMat);

    addLayeredPad(
      g,
      endPt.clone().add(new THREE.Vector3(0, 0.32, 0)),
      range(rng, 1.15, 1.55),
      1.26,
      0.7,
      1.15,
      leafDark,
      leafMid,
      rng,
    );
    addLayeredPad(
      g,
      subEnd.clone().add(new THREE.Vector3(0, 0.25, 0)),
      range(rng, 0.9, 1.25),
      1.2,
      0.66,
      1.1,
      leafMid,
      leafSun,
      rng,
    );
  }

  addLayeredPad(
    g,
    new THREE.Vector3(0, trunkH + 2.45, 0),
    range(rng, 1.5, 1.85),
    1.35,
    0.72,
    1.22,
    leafMid,
    leafSun,
    rng,
  );

  addBasalTufts(g, rng, 8, 1.25, 0xaa8f52, 0.44);
}

function buildCoastalFanPalm(g: THREE.Group, rng: () => number, side?: 'left' | 'right'): void {
  const height = range(rng, 6.4, 9.0);
  const sideFlip = side === 'left' ? 1 : -1;
  const curve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(0, 0, 0),
    new THREE.Vector3(0.35 * sideFlip, height * 0.38, range(rng, -0.2, 0.2)),
    new THREE.Vector3(0.95 * sideFlip, height * 0.74, range(rng, -0.25, 0.25)),
    new THREE.Vector3(1.18 * sideFlip, height, range(rng, -0.2, 0.2)),
  ]);
  const trunkMat = stdMat(0x6e5540, 0.9, { flatShading: false });
  const ringMat = stdMat(0x4d3a2c, 0.92, { flatShading: false });
  const trunk = new THREE.Mesh(new THREE.TubeGeometry(curve, 8, 0.19, 7, false), trunkMat);
  trunk.castShadow = true;
  g.add(trunk);

  // Subtle leaf-scar ring bands along the palm trunk
  for (let r = 1; r <= 7; r++) {
    const pt = curve.getPoint(r / 8.5);
    const ring = new THREE.Mesh(new THREE.CylinderGeometry(0.215, 0.205, 0.08, 7), ringMat);
    ring.position.copy(pt);
    g.add(ring);
  }

  const crown = curve.getPoint(1);
  // Fuller layered dried-frond petticoat collar
  const skirtMat = stdMat(0x8a6d4b, 0.92);
  const skirtTop = new THREE.Mesh(new THREE.ConeGeometry(0.68, 1.15, 7), skirtMat);
  skirtTop.position.set(crown.x, crown.y - 0.56, crown.z);
  skirtTop.castShadow = true;
  g.add(skirtTop);
  const skirtLow = new THREE.Mesh(new THREE.ConeGeometry(0.56, 1.05, 7), stdMat(0x6e5438, 0.94));
  skirtLow.position.set(crown.x, crown.y - 1.12, crown.z);
  g.add(skirtLow);

  // 12 gracefully arched 3-segment curved palm fronds (upper + lower rings)
  const frondDark = stdMat(0x285a35, 0.8, { side: THREE.DoubleSide });
  const frondBright = stdMat(0x3a7a49, 0.76, { side: THREE.DoubleSide });
  const rings = [
    { count: 6, pitchBase: 0.24, yOff: 0.14, mat: frondBright },
    { count: 6, pitchBase: 0.48, yOff: -0.04, mat: frondDark },
  ];

  for (const ring of rings) {
    for (let f = 0; f < ring.count; f++) {
      const ang = (f / ring.count) * Math.PI * 2 + ring.yOff * 4 + range(rng, -0.14, 0.14);
      const fg = new THREE.Group();
      fg.position.set(crown.x, crown.y + ring.yOff, crown.z);
      fg.rotation.y = ang;

      const petiole = new THREE.Mesh(new THREE.PlaneGeometry(0.16, 0.95), ring.mat);
      petiole.position.set(0, 0.28, 0.42);
      petiole.rotation.x = Math.PI * ring.pitchBase;
      fg.add(petiole);

      const midBlade = new THREE.Mesh(new THREE.PlaneGeometry(0.5, 1.25), ring.mat);
      midBlade.position.set(0, 0.36 - ring.pitchBase * 0.45, 1.28);
      midBlade.rotation.x = Math.PI * (ring.pitchBase + 0.18);
      fg.add(midBlade);

      const tip = new THREE.Mesh(new THREE.ConeGeometry(0.28, 1.18, 3), ring.mat);
      tip.scale.set(1.25, 1, 0.2);
      tip.position.set(0, 0.05 - ring.pitchBase * 0.55, 2.25);
      tip.rotation.x = Math.PI * (ring.pitchBase + 0.42);
      fg.add(tip);

      g.add(fg);
    }
  }

  addBasalTufts(g, rng, 6, 1.0, 0xb89a56, 0.46);
}

function buildCoastalSageScrub(g: THREE.Group, rng: () => number): void {
  const sageDark = stdMat(0x637868, 0.94);
  const sageLight = stdMat(0x8fa392, 0.92);
  const coyoteMat = stdMat(0x4b6844, 0.9);
  const stemMat = stdMat(0x607348, 0.9);
  const monkeyFlowerMat = stdMat(0xea8c3a, 0.76);

  const mounds = 4 + Math.floor(rng() * 2);
  for (let i = 0; i < mounds; i++) {
    const r = range(rng, 0.42, 0.88);
    const ox = range(rng, -1.05, 1.05);
    const oz = range(rng, -0.82, 0.82);
    addLayeredPad(
      g,
      new THREE.Vector3(ox, r * 0.32, oz),
      r,
      range(rng, 1.12, 1.45),
      range(rng, 0.48, 0.76),
      range(rng, 0.95, 1.3),
      i % 3 === 0 ? coyoteMat : sageDark,
      sageLight,
      rng,
    );

    if (rng() > 0.35) {
      for (let f = 0; f < 2; f++) {
        addStemmedFlower(
          g,
          ox + range(rng, -r * 0.55, r * 0.55),
          oz + range(rng, -r * 0.55, r * 0.55),
          r * range(rng, 0.6, 0.92),
          range(rng, 0.08, 0.13),
          stemMat,
          monkeyFlowerMat,
        );
      }
    }
  }

  addBasalTufts(g, rng, 10, 1.35, 0xc2a25d, 0.5);
}

function buildCaliforniaPoppy(g: THREE.Group, rng: () => number): void {
  const tuftMat = stdMat(0x527358, 0.92);
  const stemMat = stdMat(0x4b7049, 0.9);
  const poppyA = stdMat(0xf97316, 0.72);
  const poppyB = stdMat(0xfb923c, 0.7);
  const daisyMat = stdMat(0xc084fc, 0.72);

  const clusters = 5 + Math.floor(rng() * 2);
  for (let i = 0; i < clusters; i++) {
    const ox = range(rng, -1.15, 1.15);
    const oz = range(rng, -0.85, 0.85);
    const tuft = new THREE.Mesh(new THREE.DodecahedronGeometry(range(rng, 0.28, 0.44), 0), tuftMat);
    tuft.scale.set(1.25, 0.44, 1.15);
    tuft.position.set(ox, 0.14, oz);
    g.add(tuft);

    const flowerCount = 3;
    for (let f = 0; f < flowerCount; f++) {
      const fMat = i % 4 === 0 && f === 0 ? daisyMat : f % 2 === 0 ? poppyA : poppyB;
      addStemmedFlower(
        g,
        ox + range(rng, -0.32, 0.32),
        oz + range(rng, -0.28, 0.28),
        range(rng, 0.34, 0.58),
        range(rng, 0.095, 0.15),
        stemMat,
        fMat,
      );
    }
  }

  addBasalTufts(g, rng, 10, 1.4, 0xbfa15c, 0.44);
}

function buildBluffSucculentRock(g: THREE.Group, rng: () => number): void {
  const rockA = stdMat(0x786d68, 0.92);
  const rockB = stdMat(0x645d63, 0.92);
  const rockC = stdMat(0x8a7e77, 0.9);
  const padMat = stdMat(0x5c8470, 0.82);
  const dudleyaMat = stdMat(0x8ab09d, 0.8);

  const mainRock = new THREE.Mesh(new THREE.DodecahedronGeometry(range(rng, 0.95, 1.42), 0), rockA);
  mainRock.scale.set(range(rng, 1.25, 1.65), range(rng, 0.58, 0.84), range(rng, 0.95, 1.3));
  mainRock.position.y = 0.48;
  mainRock.rotation.y = rng() * Math.PI * 2;
  mainRock.castShadow = true;
  g.add(mainRock);

  const sideRock = new THREE.Mesh(new THREE.DodecahedronGeometry(range(rng, 0.52, 0.82), 0), rockB);
  sideRock.scale.set(1.2, 0.62, 1.0);
  sideRock.position.set(range(rng, -0.98, 0.98), 0.28, range(rng, -0.62, 0.62));
  sideRock.castShadow = true;
  g.add(sideRock);

  const ledge = new THREE.Mesh(new THREE.DodecahedronGeometry(range(rng, 0.4, 0.65), 0), rockC);
  ledge.scale.set(1.3, 0.34, 0.9);
  ledge.position.set(range(rng, -0.6, 0.6), 0.22, range(rng, 0.4, 0.8));
  g.add(ledge);

  // Stacked coastal prickly pear pads
  for (let s = 0; s < 3; s++) {
    const pad = new THREE.Mesh(new THREE.DodecahedronGeometry(range(rng, 0.22, 0.32), 0), padMat);
    pad.scale.set(0.95, 1.18, 0.36);
    pad.position.set(-0.55 + s * 0.22, 0.32 + s * 0.22, 0.55);
    pad.rotation.set(range(rng, -0.25, 0.2), rng() * 0.6, range(rng, -0.35, 0.35));
    g.add(pad);
  }

  // Pale sage Dudleya rosette
  for (let l = 0; l < 6; l++) {
    const ang = (l / 6) * Math.PI * 2;
    const leaf = new THREE.Mesh(new THREE.ConeGeometry(0.11, 0.32, 4), dudleyaMat);
    leaf.scale.set(1.0, 1.0, 0.45);
    leaf.position.set(0.65 + Math.cos(ang) * 0.14, 0.28, 0.42 + Math.sin(ang) * 0.14);
    leaf.rotation.set(Math.sin(ang) * 0.85, ang, -Math.cos(ang) * 0.85);
    g.add(leaf);
  }

  addBasalTufts(g, rng, 8, 1.35, 0xb89a56, 0.46);
}

// ---------------------------------------------------------------------------
// Kyoto Flora (Arashiyama / Western Kyoto hills)
// ---------------------------------------------------------------------------

function buildMosoBamboo(g: THREE.Group, rng: () => number): void {
  const stalkCount = 6 + Math.floor(rng() * 3);
  const culmA = stdMat(0x4d9a51, 0.58, { flatShading: false });
  const culmB = stdMat(0x63ad57, 0.56, { flatShading: false });
  const nodeMat = stdMat(0xa3c987, 0.62, { flatShading: false });
  const twigMat = stdMat(0x3f7d41, 0.72, { flatShading: false });
  const leafDark = stdMat(0x235731, 0.84, { side: THREE.DoubleSide });
  const leafLight = stdMat(0x3e8046, 0.8, { side: THREE.DoubleSide });

  for (let i = 0; i < stalkCount; i++) {
    const h = range(rng, 6.5, 10.6);
    const ox = range(rng, -1.0, 1.0);
    const oz = range(rng, -0.88, 0.88);
    const leanX = range(rng, -0.07, 0.07);
    const leanZ = range(rng, -0.07, 0.07);

    const culm = new THREE.Mesh(
      new THREE.CylinderGeometry(0.064, 0.098, h, 7),
      i % 2 === 0 ? culmA : culmB,
    );
    culm.position.set(ox + Math.sin(leanZ) * h * 0.5, h * 0.5, oz + Math.sin(leanX) * h * 0.5);
    culm.rotation.set(leanX, 0, -leanZ);
    culm.castShadow = true;
    g.add(culm);

    // Pale bamboo culm sheath rings
    const nodes = 4 + Math.floor(rng() * 2);
    for (let n = 1; n <= nodes; n++) {
      const frac = (n / (nodes + 1)) * 0.84;
      const ring = new THREE.Mesh(new THREE.CylinderGeometry(0.105, 0.105, 0.055, 7), nodeMat);
      ring.position.set(ox + Math.sin(leanZ) * h * frac, h * frac, oz + Math.sin(leanX) * h * frac);
      ring.rotation.set(leanX, 0, -leanZ);
      g.add(ring);
    }

    // Diagonal upper side-twigs + layered leaf-blade sprays
    if (i < 5) {
      for (const frac of [0.76, 0.92]) {
        const anchor = new THREE.Vector3(
          ox + Math.sin(leanZ) * h * frac,
          h * frac,
          oz + Math.sin(leanX) * h * frac,
        );
        const twAng = rng() * Math.PI * 2;
        const twEnd = anchor
          .clone()
          .add(new THREE.Vector3(Math.cos(twAng) * 0.65, 0.42, Math.sin(twAng) * 0.65));
        addBranchSegment(g, anchor, twEnd, 0.018, twigMat);

        for (let l = 0; l < 2; l++) {
          const spray = new THREE.Mesh(
            new THREE.DodecahedronGeometry(range(rng, 0.58, 0.82), 0),
            l === 0 ? leafDark : leafLight,
          );
          spray.scale.set(range(rng, 1.35, 1.75), 0.24, range(rng, 1.0, 1.35));
          spray.position.copy(twEnd).add(new THREE.Vector3(0, l * 0.18, 0));
          spray.rotation.y = twAng + l * 1.1;
          spray.castShadow = true;
          g.add(spray);
        }
      }
    }
  }

  // Young bamboo shoots & basal woodland fern blades
  for (let s = 0; s < 2; s++) {
    const sh = range(rng, 0.55, 1.1);
    const shoot = new THREE.Mesh(new THREE.ConeGeometry(0.08, sh, 6), nodeMat);
    shoot.position.set(range(rng, -0.8, 0.8), sh * 0.5, range(rng, -0.6, 0.6));
    g.add(shoot);
  }
  addBasalTufts(g, rng, 8, 1.15, 0x35733e, 0.44);
}

function buildJapaneseMaple(g: THREE.Group, rng: () => number): void {
  const height = range(rng, 4.6, 6.8);
  const barkMat = stdMat(0x504a46, 0.9, { flatShading: false });
  const deepMat = stdMat(0x8a1c1c, 0.88);
  const midMat = stdMat(pick(rng, [0xb91c1c, 0xdc2626]), 0.84);
  const tipMat = stdMat(pick(rng, [0xea580c, 0xd97706]), 0.8);

  addRootFlare(g, rng, 0.2, 0.48, barkMat, stdMat(0x366639, 0.92));

  const curve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(0, 0, 0),
    new THREE.Vector3(range(rng, -0.35, 0.35), height * 0.34, range(rng, -0.25, 0.25)),
    new THREE.Vector3(range(rng, -0.45, 0.45), height * 0.66, range(rng, -0.35, 0.35)),
  ]);
  const trunk = new THREE.Mesh(new THREE.TubeGeometry(curve, 6, 0.15, 6, false), barkMat);
  trunk.castShadow = true;
  g.add(trunk);

  const fork = curve.getPoint(1);
  const limbs = 4;
  for (let i = 0; i < limbs; i++) {
    const ang = (i / limbs) * Math.PI * 2 + range(rng, -0.3, 0.3);
    const reach = range(rng, 0.95, 1.72);
    const y = fork.y + (i % 2 === 0 ? 0.42 : 1.05) + range(rng, -0.15, 0.3);
    const endPt = new THREE.Vector3(
      fork.x + Math.cos(ang) * reach,
      y,
      fork.z + Math.sin(ang) * reach,
    );
    addBranchSegment(g, fork, endPt, 0.072, barkMat);

    // Secondary maple twig fork
    const twigEnd = endPt
      .clone()
      .add(new THREE.Vector3(Math.cos(ang + 0.5) * 0.72, 0.35, Math.sin(ang + 0.5) * 0.72));
    addBranchSegment(g, endPt, twigEnd, 0.036, barkMat);

    addLayeredPad(
      g,
      endPt.clone().add(new THREE.Vector3(0, 0.12, 0)),
      range(rng, 0.9, 1.32),
      1.55,
      0.34,
      1.25,
      deepMat,
      midMat,
      rng,
    );
    addLayeredPad(
      g,
      twigEnd.clone().add(new THREE.Vector3(0, 0.1, 0)),
      range(rng, 0.72, 1.05),
      1.45,
      0.3,
      1.18,
      midMat,
      tipMat,
      rng,
    );
  }

  // Mossy Kyoto garden rock beside trunk
  const stone = new THREE.Mesh(new THREE.DodecahedronGeometry(0.46, 0), stdMat(0x64748b, 0.94));
  stone.scale.set(1.25, 0.62, 0.95);
  stone.position.set(range(rng, 0.55, 0.95), 0.22, range(rng, -0.4, 0.4));
  g.add(stone);

  addBasalTufts(g, rng, 6, 1.05, 0x35733e, 0.4);
}

function buildSugiCedar(g: THREE.Group, rng: () => number): void {
  const height = range(rng, 8.2, 12.2);
  const trunkMat = stdMat(0x5c3626, 0.92, { flatShading: false });
  const mossMat = stdMat(0x2d5e37, 0.92);
  addRootFlare(g, rng, 0.32, 0.8, trunkMat, mossMat);

  const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.31, height * 0.72, 7), trunkMat);
  trunk.position.y = height * 0.36;
  trunk.castShadow = true;
  g.add(trunk);

  const innerMat = stdMat(0x143326, 0.9);
  const outerMat = stdMat(0x214f3a, 0.86);
  const tiers = rng() > 0.4 ? 6 : 5;
  for (let i = 0; i < tiers; i++) {
    const t = i / (tiers - 1);
    const y = height * (0.28 + t * 0.6);
    const radius = (2.25 - t * 1.32) * range(rng, 0.9, 1.12);
    const tierH = ((height * 0.7) / tiers) * 1.55;
    const cone = new THREE.Mesh(new THREE.ConeGeometry(radius * 0.86, tierH, 8), innerMat);
    cone.position.y = y;
    cone.rotation.y = rng() * Math.PI * 2;
    cone.castShadow = true;
    g.add(cone);

    // Shaggy outer sugi bough tufts
    const clusters = i < tiers - 1 ? 4 : 3;
    for (let c = 0; c < clusters; c++) {
      const ang = (c / clusters) * Math.PI * 2 + i * 0.8;
      const tuft = new THREE.Mesh(
        new THREE.DodecahedronGeometry(radius * 0.42, 0),
        outerMat,
      );
      tuft.scale.set(1.2, 0.62, 1.1);
      tuft.position.set(
        Math.cos(ang) * radius * 0.62,
        y - tierH * 0.22,
        Math.sin(ang) * radius * 0.62,
      );
      tuft.castShadow = true;
      g.add(tuft);
    }
  }

  addBasalTufts(g, rng, 6, 1.1, 0x2f6939, 0.44);
}

function buildHinokiCypress(g: THREE.Group, rng: () => number): void {
  const height = range(rng, 5.8, 8.6);
  const trunkMat = stdMat(0x693f2b, 0.9, { flatShading: false });
  addRootFlare(g, rng, 0.24, 0.56, trunkMat, stdMat(0x2f6137, 0.92));

  const curve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(0, 0, 0),
    new THREE.Vector3(range(rng, -0.28, 0.28), height * 0.42, range(rng, -0.2, 0.2)),
    new THREE.Vector3(range(rng, -0.32, 0.32), height * 0.86, range(rng, -0.2, 0.2)),
  ]);
  const trunk = new THREE.Mesh(new THREE.TubeGeometry(curve, 6, 0.16, 6, false), trunkMat);
  trunk.castShadow = true;
  g.add(trunk);

  const shadeMat = stdMat(0x1b422e, 0.88);
  const topMat = stdMat(0x2e6b4a, 0.84);
  const levels = 5;
  for (let i = 0; i < levels; i++) {
    const t = i / (levels - 1);
    const anchor = curve.getPoint(0.32 + t * 0.66);
    const offAng = i * 2.1 + rng() * 0.4;
    const reach = (1.15 - t * 0.58) * range(rng, 0.85, 1.15);
    const padCenter = new THREE.Vector3(
      anchor.x + Math.cos(offAng) * reach,
      anchor.y + 0.08,
      anchor.z + Math.sin(offAng) * reach,
    );
    addBranchSegment(g, anchor, padCenter, 0.062, trunkMat);
    addLayeredPad(
      g,
      padCenter,
      (1.3 - t * 0.45) * range(rng, 0.9, 1.15),
      1.55,
      0.3,
      1.25,
      shadeMat,
      topMat,
      rng,
    );
  }

  addBasalTufts(g, rng, 6, 1.0, 0x35733e, 0.4);
}

function buildAzaleaMossMound(g: THREE.Group, rng: () => number): void {
  const mossDark = stdMat(0x235230, 0.92);
  const mossLight = stdMat(0x3f7d46, 0.9);
  const stoneMat = stdMat(0x6b7280, 0.94);
  const stemMat = stdMat(0x316638, 0.9);
  const azaleaMat = stdMat(0xf472b6, 0.72);
  const azaleaDeep = stdMat(0xec4899, 0.74);

  const mounds = 3 + Math.floor(rng() * 2);
  for (let i = 0; i < mounds; i++) {
    const r = range(rng, 0.52, 0.9);
    const ox = range(rng, -0.92, 0.92);
    const oz = range(rng, -0.7, 0.7);
    addLayeredPad(
      g,
      new THREE.Vector3(ox, r * 0.3, oz),
      r,
      1.3,
      0.52,
      1.1,
      mossDark,
      mossLight,
      rng,
    );

    for (let f = 0; f < 4; f++) {
      addStemmedFlower(
        g,
        ox + range(rng, -r * 0.58, r * 0.58),
        oz + range(rng, -r * 0.55, r * 0.55),
        r * range(rng, 0.56, 0.78),
        range(rng, 0.085, 0.135),
        stemMat,
        f % 2 === 0 ? azaleaMat : azaleaDeep,
      );
    }
  }

  const stone = new THREE.Mesh(new THREE.DodecahedronGeometry(range(rng, 0.48, 0.72), 0), stoneMat);
  stone.scale.set(1.18, 0.68, 0.95);
  stone.position.set(range(rng, 0.65, 1.12), 0.28, range(rng, -0.3, 0.35));
  stone.castShadow = true;
  g.add(stone);

  addBasalTufts(g, rng, 9, 1.3, 0x35733e, 0.42);
}

function buildTempleLanternOrTorii(g: THREE.Group, rng: () => number): boolean {
  const isTorii = rng() >= 0.7;
  if (isTorii) {
    const redMat = stdMat(0xc22727, 0.45, { flatShading: false });
    const darkBaseMat = stdMat(0x1e293b, 0.78, { flatShading: false });
    const capMat = stdMat(0x1f2937, 0.7, { flatShading: false });
    const plinth = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.36, 0.7, 10), darkBaseMat);
    plinth.position.y = 0.35;
    g.add(plinth);
    const post = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.26, 4.9, 10), redMat);
    post.position.y = 2.65;
    post.castShadow = true;
    g.add(post);
    const nuki = new THREE.Mesh(new THREE.BoxGeometry(1.35, 0.24, 0.18), redMat);
    nuki.position.set(0.3, 4.3, 0);
    g.add(nuki);
    const cap = new THREE.Mesh(new THREE.BoxGeometry(1.45, 0.34, 0.55), capMat);
    cap.position.y = 5.2;
    g.add(cap);
    addBasalTufts(g, rng, 6, 0.85, 0x2f6939, 0.38);
    return false;
  }

  // Tiered carved mossy stone Tōrō lantern
  const stoneMat = stdMat(0x737373, 0.92);
  const mossCapMat = stdMat(0x3f6a3f, 0.92);

  const plinth = new THREE.Mesh(new THREE.BoxGeometry(0.88, 0.22, 0.88), stoneMat);
  plinth.position.y = 0.11;
  plinth.castShadow = true;
  g.add(plinth);

  const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.22, 0.92, 6), stoneMat);
  shaft.position.y = 0.68;
  shaft.castShadow = true;
  g.add(shaft);

  const platform = new THREE.Mesh(new THREE.BoxGeometry(0.74, 0.18, 0.74), stoneMat);
  platform.position.y = 1.2;
  g.add(platform);

  const lamp = new THREE.Mesh(
    new THREE.BoxGeometry(0.42, 0.44, 0.42),
    stdMat(0xfde68a, 0.4, { flatShading: false, emissive: 0xf59e0b, emissiveIntensity: 1.4 }),
  );
  lamp.position.y = 1.51;
  g.add(lamp);

  const roof = new THREE.Mesh(new THREE.ConeGeometry(0.84, 0.54, 4), stoneMat);
  roof.position.y = 2.0;
  roof.rotation.y = Math.PI / 4;
  roof.castShadow = true;
  g.add(roof);

  // Hoju finial jewel
  const finial = new THREE.Mesh(new THREE.OctahedronGeometry(0.14, 0), stoneMat);
  finial.position.y = 2.34;
  g.add(finial);

  const moss = new THREE.Mesh(new THREE.DodecahedronGeometry(0.28, 0), mossCapMat);
  moss.scale.set(1.2, 0.32, 1.0);
  moss.position.set(0.24, 2.06, 0.14);
  g.add(moss);

  addBasalTufts(g, rng, 7, 0.95, 0x35733e, 0.36);
  return true;
}

/**
 * Builds a deterministic, region-accurate plant or roadside landmark keyed by
 * `theme`, world-slot `seed`, and road `side` ('left' | 'right').
 */
export interface ThemeFloraDensityConfig {
  propSlotM: number;
  propCount: number;
  bgSlotM: number;
  bgCount: number;
  grassSlotM: number;
  grassCount: number;
  accentSlotM: number;
  accentCount: number;
}

const THEME_FLORA_DENSITY: Record<ScenicTheme, ThemeFloraDensityConfig> = {
  // Grimsel Pass approach: dense valley conifers transitioning to treeless granite summit
  alpine: {
    propSlotM: 6.2,
    propCount: 44,
    bgSlotM: 9.5,
    bgCount: 28,
    grassSlotM: 1.25,
    grassCount: 300,
    accentSlotM: 4.2,
    accentCount: 84,
  },
  // Big Sur Highway 1: open ocean bluffs (~92%+ scrub/grass) + canyon woodland pockets inland
  coastal: {
    propSlotM: 6.5,
    propCount: 40,
    bgSlotM: 10.5,
    bgCount: 22,
    grassSlotM: 1.15,
    grassCount: 320,
    accentSlotM: 4.0,
    accentCount: 88,
  },
  // Arashiyama / Western Kyoto: 90–100% closed-canopy bamboo & hillside cedar/maple wall
  kyoto: {
    propSlotM: 4.4,
    propCount: 54,
    bgSlotM: 6.8,
    bgCount: 38,
    grassSlotM: 1.25,
    grassCount: 280,
    accentSlotM: 4.2,
    accentCount: 80,
  },
};

export function getThemeFloraDensityConfig(theme: ScenicTheme): ThemeFloraDensityConfig {
  return THEME_FLORA_DENSITY[theme];
}

function slotHash01(slot: number, salt: number): number {
  const s = Math.sin(slot * 12.9898 + salt * 78.233) * 43758.5453;
  return s - Math.floor(s);
}

/**
 * Deterministic real-world vegetation density mask grounded in Google Maps
 * satellite imagery for Grimsel Pass, Big Sur Highway 1, and Arashiyama Kyoto.
 */
export function evaluateRoadsideFloraVisibility(params: {
  theme: ScenicTheme;
  worldDistM: number;
  side: 'left' | 'right';
  isLowFlora: boolean;
  species: string;
  layer: 'foreground' | 'background';
  elevNorm: number;
  slot: number;
}): boolean {
  const { theme, worldDistM, side, isLowFlora, species, layer, elevNorm, slot } = params;
  const h = slotHash01(slot, side === 'left' ? 1.7 : 3.9);

  if (theme === 'alpine') {
    if (layer === 'background' && isLowFlora) return false;
    if (layer === 'foreground' && isLowFlora) return true;

    // Above treeline (~0.75+ normalized pass altitude): treeless high-alpine granite & turf
    if (elevNorm >= 0.75) return false;

    const meadowWave = Math.sin(worldDistM * 0.017 + (side === 'left' ? 0.8 : 2.5));
    if (elevNorm < 0.45) {
      if (meadowWave > 0.72) return false;
      return layer === 'foreground' ? h < 0.88 : h < 0.82;
    }

    // Treeline transition band (0.45 .. 0.75)
    const t = (elevNorm - 0.45) / 0.3;
    const prob = 0.8 + (0.12 - 0.8) * t;
    return h < prob;
  }

  if (theme === 'coastal') {
    if (side === 'left') {
      // Exposed Pacific ocean bluffs: 0% background trees, ~92%+ open grass/scrub/poppies
      if (layer === 'background') return false;
      if (isLowFlora) return true;
      return species === 'monterey-cypress' && h < 0.75;
    }

    // Inland Santa Lucia side: dense oak/cypress pockets inside sheltered canyons (~35% of route)
    const canyonWave = Math.sin(worldDistM * 0.022 + 0.6);
    const inCanyonPocket = canyonWave > 0.32;
    if (layer === 'background') {
      return inCanyonPocket && h < 0.88;
    }
    if (isLowFlora) return true;
    return inCanyonPocket && h < 0.92;
  }

  // Kyoto Arashiyama: 90–100% closed-canopy green wall
  const isBambooZone = Math.sin(worldDistM * 0.014) > 0.25;
  if (layer === 'background') {
    if (isBambooZone && species !== 'moso-bamboo') {
      return h < 0.78;
    }
    return h < 0.96;
  }
  return h < 0.97;
}

export function buildBackgroundTreeProp(
  theme: ScenicTheme,
  seed: number,
  side: 'left' | 'right',
  ezTreeCache?: EzTreeTemplateCache,
): THREE.Group {
  const g = new THREE.Group();
  const rng = makePropRng(theme, seed + 5003, side);
  let species: RegionalSpeciesId;

  if (theme === 'alpine') {
    species = weightedPick(rng, [
      ['norway-spruce', 46],
      ['european-larch', 32],
      ['swiss-stone-pine', 22],
    ]);
  } else if (theme === 'coastal') {
    species = weightedPick(rng, [
      ['coast-live-oak', 56],
      ['monterey-cypress', 44],
    ]);
  } else {
    species = weightedPick(rng, [
      ['moso-bamboo', 34],
      ['sugi-cedar', 32],
      ['hinoki-cypress', 18],
      ['japanese-maple', 16],
    ]);
  }

  const ezClone = cloneEzTreeFromCache(ezTreeCache, species, seed + 5003);
  if (ezClone) {
    g.add(ezClone);
    g.userData.species = species;
    g.userData.theme = theme;
    g.userData.isLowFlora = false;
    g.userData.isEzTree = true;
    g.userData.isBackground = true;
    return g;
  }

  switch (species) {
    case 'norway-spruce':
      buildNorwaySpruce(g, rng);
      break;
    case 'european-larch':
      buildEuropeanLarch(g, rng);
      break;
    case 'swiss-stone-pine':
      buildSwissStonePine(g, rng);
      break;
    case 'coast-live-oak':
      buildCoastLiveOak(g, rng);
      break;
    case 'monterey-cypress':
      buildMontereyCypress(g, rng, side);
      break;
    case 'moso-bamboo':
      buildMosoBamboo(g, rng);
      break;
    case 'sugi-cedar':
      buildSugiCedar(g, rng);
      break;
    case 'hinoki-cypress':
      buildHinokiCypress(g, rng);
      break;
    case 'japanese-maple':
      buildJapaneseMaple(g, rng);
      break;
    default:
      buildNorwaySpruce(g, rng);
      break;
  }

  g.userData.species = species;
  g.userData.theme = theme;
  g.userData.isLowFlora = false;
  g.userData.isBackground = true;
  return g;
}

export function buildSceneryProp(
  theme: ScenicTheme,
  seed: number,
  side?: 'left' | 'right',
  ezTreeCache?: EzTreeTemplateCache,
): THREE.Group {
  const g = new THREE.Group();
  const rng = makePropRng(theme, seed, side);
  let species: RegionalSpeciesId;
  let isLowFlora = false;

  if (theme === 'alpine') {
    species = weightedPick(rng, [
      ['norway-spruce', 30],
      ['european-larch', 22],
      ['swiss-stone-pine', 16],
      ['alpine-birch', 12],
      ['alpenrose-meadow', 12],
      ['granite-krummholz', 8],
    ]);
  } else if (theme === 'coastal') {
    const isOceanSide = side === 'left';
    species = weightedPick(
      rng,
      isOceanSide
        ? [
            ['monterey-cypress', 8],
            ['coast-live-oak', 0],
            ['coastal-fan-palm', 0],
            ['coastal-sage-scrub', 38],
            ['california-poppy', 28],
            ['bluff-succulent-rock', 26],
          ]
        : [
            ['monterey-cypress', 24],
            ['coast-live-oak', 24],
            ['coastal-fan-palm', 16],
            ['coastal-sage-scrub', 16],
            ['california-poppy', 12],
            ['bluff-succulent-rock', 8],
          ],
    );
  } else {
    species = weightedPick(rng, [
      ['moso-bamboo', 28],
      ['japanese-maple', 22],
      ['sugi-cedar', 18],
      ['hinoki-cypress', 12],
      ['azalea-moss-mound', 10],
      ['temple-lantern-torii', 10],
    ]);
  }

  // Upgrade woody tree species with cached `@dgreenheck/ez-tree` geometry when loaded in browser
  const ezClone = cloneEzTreeFromCache(ezTreeCache, species, seed);
  if (ezClone) {
    g.add(ezClone);
    const tuftColor =
      theme === 'coastal' ? 0xb89a56 : theme === 'kyoto' ? 0x35733e : 0x457d35;
    addBasalTufts(g, rng, 5, 0.95, tuftColor, 0.38);
    g.userData.species = species;
    g.userData.theme = theme;
    g.userData.isLowFlora = false;
    g.userData.isEzTree = true;
    return g;
  }

  if (theme === 'alpine') {
    switch (species) {
      case 'norway-spruce':
        buildNorwaySpruce(g, rng);
        break;
      case 'european-larch':
        buildEuropeanLarch(g, rng);
        break;
      case 'swiss-stone-pine':
        buildSwissStonePine(g, rng);
        break;
      case 'alpine-birch':
        buildAlpineBirch(g, rng);
        break;
      case 'alpenrose-meadow':
        buildAlpenroseMeadow(g, rng);
        isLowFlora = true;
        break;
      case 'granite-krummholz':
        buildGraniteKrummholz(g, rng);
        isLowFlora = true;
        break;
    }
  } else if (theme === 'coastal') {
    switch (species) {
      case 'monterey-cypress':
        buildMontereyCypress(g, rng, side);
        break;
      case 'coast-live-oak':
        buildCoastLiveOak(g, rng);
        break;
      case 'coastal-fan-palm':
        buildCoastalFanPalm(g, rng, side);
        break;
      case 'coastal-sage-scrub':
        buildCoastalSageScrub(g, rng);
        isLowFlora = true;
        break;
      case 'california-poppy':
        buildCaliforniaPoppy(g, rng);
        isLowFlora = true;
        break;
      case 'bluff-succulent-rock':
        buildBluffSucculentRock(g, rng);
        isLowFlora = true;
        break;
    }
  } else {
    switch (species) {
      case 'moso-bamboo':
        buildMosoBamboo(g, rng);
        break;
      case 'japanese-maple':
        buildJapaneseMaple(g, rng);
        break;
      case 'sugi-cedar':
        buildSugiCedar(g, rng);
        break;
      case 'hinoki-cypress':
        buildHinokiCypress(g, rng);
        break;
      case 'azalea-moss-mound':
        buildAzaleaMossMound(g, rng);
        isLowFlora = true;
        break;
      case 'temple-lantern-torii':
        isLowFlora = buildTempleLanternOrTorii(g, rng);
        break;
    }
  }

  g.userData.species = species;
  g.userData.theme = theme;
  g.userData.isLowFlora = isLowFlora;
  return g;
}

// ---------------------------------------------------------------------------
// Distance-Based Level of Detail (LOD) & Shared Ultra-Light Far Proxies
// ---------------------------------------------------------------------------

export interface FloraLodOptions {
  nearDistM: number;
  farDistM: number;
  midFallback?: THREE.Group | null;
}

interface FarProxyAssets {
  coneGeo: THREE.BufferGeometry;
  canopyGeo: THREE.BufferGeometry;
  trunkGeo: THREE.BufferGeometry;
  shrubGeo: THREE.BufferGeometry;
  barkMat: THREE.MeshLambertMaterial;
  canopyMats: Map<string, THREE.MeshLambertMaterial>;
}

const CONIFER_PROXY_SPECIES = new Set([
  'norway-spruce',
  'european-larch',
  'sugi-cedar',
  'hinoki-cypress',
  'moso-bamboo',
]);

const SPECIES_PROXY_COLORS: Record<string, number> = {
  'norway-spruce': 0x2c5638,
  'european-larch': 0xd4a63a,
  'swiss-stone-pine': 0x355c3d,
  'alpine-birch': 0x8ea94c,
  'alpenrose-meadow': 0x4d7341,
  'granite-krummholz': 0x4e6646,
  'monterey-cypress': 0x3a6144,
  'coast-live-oak': 0x526b3e,
  'coastal-fan-palm': 0x587a42,
  'coastal-sage-scrub': 0x7b7e58,
  'california-poppy': 0xc87a2a,
  'bluff-succulent-rock': 0x6f7363,
  'moso-bamboo': 0x467c3c,
  'japanese-maple': 0xb83828,
  'sugi-cedar': 0x285438,
  'hinoki-cypress': 0x316241,
  'azalea-moss-mound': 0x3a6a3f,
  'temple-lantern-torii': 0x8b4238,
};

let cachedProxyAssets: FarProxyAssets | null = null;

function getFarProxyAssets(): FarProxyAssets {
  if (cachedProxyAssets) return cachedProxyAssets;
  const coneGeo = new THREE.ConeGeometry(0.5, 1.0, 5);
  coneGeo.userData.shared = true;
  const canopyGeo = new THREE.IcosahedronGeometry(0.5, 0);
  canopyGeo.userData.shared = true;
  const trunkGeo = new THREE.CylinderGeometry(0.08, 0.14, 0.45, 5);
  trunkGeo.userData.shared = true;
  const shrubGeo = new THREE.DodecahedronGeometry(0.5, 0);
  shrubGeo.userData.shared = true;
  const barkMat = new THREE.MeshLambertMaterial({ color: 0x5b4638 });
  barkMat.userData.shared = true;

  cachedProxyAssets = {
    coneGeo,
    canopyGeo,
    trunkGeo,
    shrubGeo,
    barkMat,
    canopyMats: new Map(),
  };
  return cachedProxyAssets;
}

function getSpeciesProxyMaterial(assets: FarProxyAssets, species: string): THREE.MeshLambertMaterial {
  let mat = assets.canopyMats.get(species);
  if (!mat) {
    mat = new THREE.MeshLambertMaterial({
      color: SPECIES_PROXY_COLORS[species] ?? 0x3b6642,
    });
    mat.userData.shared = true;
    assets.canopyMats.set(species, mat);
  }
  return mat;
}

function buildFarFloraProxy(
  source: THREE.Object3D,
  species: string,
  isLowFlora: boolean,
): THREE.Group {
  const assets = getFarProxyAssets();
  const proxy = new THREE.Group();
  const box = new THREE.Box3().setFromObject(source);
  const size = new THREE.Vector3();
  const center = new THREE.Vector3();
  if (box.isEmpty()) {
    size.set(isLowFlora ? 1.4 : 3.2, isLowFlora ? 0.9 : 7.0, isLowFlora ? 1.4 : 3.2);
    center.set(0, size.y * 0.5, 0);
  } else {
    box.getSize(size);
    box.getCenter(center);
  }
  const height = Math.max(0.5, size.y);
  const width = Math.max(0.6, Math.max(size.x, size.z));
  const canopyMat = getSpeciesProxyMaterial(assets, species);

  if (isLowFlora) {
    const shrub = new THREE.Mesh(assets.shrubGeo, canopyMat);
    shrub.position.set(center.x, height * 0.42, center.z);
    shrub.scale.set(width * 0.92, height * 0.85, width * 0.92);
    shrub.castShadow = false;
    shrub.receiveShadow = false;
    proxy.add(shrub);
    return proxy;
  }

  const trunk = new THREE.Mesh(assets.trunkGeo, assets.barkMat);
  trunk.position.set(0, height * 0.22, 0);
  trunk.scale.set(Math.max(0.7, width * 0.26), height * 0.98, Math.max(0.7, width * 0.26));
  trunk.castShadow = false;
  trunk.receiveShadow = false;
  proxy.add(trunk);

  const isConifer = CONIFER_PROXY_SPECIES.has(species);
  const crown = new THREE.Mesh(isConifer ? assets.coneGeo : assets.canopyGeo, canopyMat);
  if (isConifer) {
    crown.position.set(0, height * 0.58, 0);
    crown.scale.set(width * 0.88, height * 0.86, width * 0.88);
  } else {
    crown.position.set(center.x * 0.5, height * 0.64, center.z * 0.5);
    crown.scale.set(width * 0.9, height * 0.68, width * 0.9);
  }
  crown.castShadow = false;
  crown.receiveShadow = false;
  proxy.add(crown);
  return proxy;
}

/**
 * Wraps a roadside scenery prop in a camera-distance `THREE.LOD`:
 * - Level 0 (`0 m`): `highDetail` (full `ez-tree` or detailed procedural prop)
 * - Level 1 (`nearDistM`): optional `midFallback` procedural tree (scaled to match height)
 * - Level 2 (`farDistM`): ultra-light ~10–36 tri silhouette proxy (or culled empty group for low flora)
 */
export function wrapPropWithLod(
  highDetail: THREE.Group,
  options: FloraLodOptions,
): THREE.LOD {
  const { nearDistM, farDistM, midFallback } = options;
  const species = String(highDetail.userData.species ?? '');
  const isLowFlora = Boolean(highDetail.userData.isLowFlora);

  const lod = new THREE.LOD();
  lod.userData = { ...highDetail.userData };
  lod.addLevel(highDetail, 0);

  if (isLowFlora) {
    const lowProxy = buildFarFloraProxy(highDetail, species, true);
    lod.addLevel(lowProxy, nearDistM);
    lod.addLevel(new THREE.Group(), farDistM);
    return lod;
  }

  if (midFallback) {
    const highBox = new THREE.Box3().setFromObject(highDetail);
    const midBox = new THREE.Box3().setFromObject(midFallback);
    if (!highBox.isEmpty() && !midBox.isEmpty()) {
      const highH = Math.max(0.5, highBox.max.y - highBox.min.y);
      const midH = Math.max(0.5, midBox.max.y - midBox.min.y);
      midFallback.scale.multiplyScalar(highH / midH);
    }
    midFallback.traverse((child) => {
      if (child instanceof THREE.Mesh) {
        child.castShadow = false;
        child.receiveShadow = false;
      }
    });
    lod.addLevel(midFallback, nearDistM);
    lod.addLevel(buildFarFloraProxy(highDetail, species, false), farDistM);
    return lod;
  }

  lod.addLevel(buildFarFloraProxy(highDetail, species, false), farDistM);
  return lod;
}
