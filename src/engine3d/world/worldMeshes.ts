import * as THREE from 'three';
import type { ScenicTheme } from '../../types/ride';
import type { ThemeVisuals } from './themes';

/** World length (meters) represented by one full 512px repeat of the road texture. */
export const ROAD_TILE_LENGTH_M = 12;

export function createRoadTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 512;
  const ctx = canvas.getContext('2d')!;

  // Base weathered asphalt
  ctx.fillStyle = '#2d333d';
  ctx.fillRect(0, 0, 512, 512);

  // Subtle aggregate grain
  for (let i = 0; i < 6500; i++) {
    const x = (i * 73) % 512;
    const y = (i * 197 + Math.floor(i / 50) * 13) % 512;
    const shade = 36 + (i % 24);
    ctx.fillStyle = `rgb(${shade}, ${shade + 3}, ${shade + 8})`;
    ctx.fillRect(x, y, 2, 2);
  }

  // Slight tire track darkening
  ctx.fillStyle = 'rgba(12, 16, 22, 0.25)';
  ctx.fillRect(92, 0, 62, 512);
  ctx.fillRect(358, 0, 62, 512);

  // Crisp shoulder white lines
  ctx.fillStyle = 'rgba(241, 245, 249, 0.85)';
  ctx.fillRect(18, 0, 12, 512);
  ctx.fillRect(482, 0, 12, 512);

  // Center dashed lane divider: 3.0 m dash + 9.0 m gap per 12.0 m tile (128 px / 512 px)
  ctx.fillStyle = 'rgba(250, 204, 21, 0.85)';
  ctx.fillRect(249, 192, 14, 128);

  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.ClampToEdgeWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.anisotropy = 8;
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export function createSkyDome(t: ThemeVisuals): THREE.Mesh {
  const canvas = document.createElement('canvas');
  canvas.width = 4;
  canvas.height = 256;
  const ctx = canvas.getContext('2d')!;
  const grad = ctx.createLinearGradient(0, 0, 0, 256);
  grad.addColorStop(0.0, t.skyTop);
  grad.addColorStop(0.45, t.skyMid);
  grad.addColorStop(0.56, t.skyHorizon);
  grad.addColorStop(1.0, t.skyTop);
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 4, 256);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;

  const geo = new THREE.SphereGeometry(380, 24, 18);
  const mat = new THREE.MeshBasicMaterial({ map: tex, side: THREE.BackSide, fog: false });
  return new THREE.Mesh(geo, mat);
}

/**
 * Builds a deterministic scenery prop keyed by world-slot `seed` (and optional `side`)
 * so pooled props never swap meshes or pop shape as the rider passes them.
 */
export function buildSceneryProp(
  theme: ScenicTheme,
  seed: number,
  side?: 'left' | 'right',
): THREE.Group {
  const g = new THREE.Group();
  const idx = seed;
  const sideFlip = side === 'left' ? -1 : 1;

  if (theme === 'alpine') {
    // Layered 3D conifer pine tree
    const trunk = new THREE.Mesh(
      new THREE.CylinderGeometry(0.18, 0.28, 1.8, 7),
      new THREE.MeshStandardMaterial({ color: 0x4b3621, roughness: 0.9 }),
    );
    trunk.position.y = 0.9;
    trunk.castShadow = true;
    g.add(trunk);

    const leafMat = new THREE.MeshStandardMaterial({
      color: idx % 2 === 0 ? 0x1a4731 : 0x22543d,
      roughness: 0.85,
    });
    for (let tier = 0; tier < 3; tier++) {
      const cone = new THREE.Mesh(
        new THREE.ConeGeometry(2.1 - tier * 0.48, 3.2 - tier * 0.35, 7),
        leafMat,
      );
      cone.position.y = 2.6 + tier * 1.85;
      cone.castShadow = true;
      g.add(cone);
    }
    const scale = 0.8 + (idx % 5) * 0.14;
    g.scale.setScalar(scale);
  } else if (theme === 'coastal') {
    if (idx % 3 === 0) {
      // Coastal cliff boulder
      const rock = new THREE.Mesh(
        new THREE.DodecahedronGeometry(1.1 + (idx % 3) * 0.45, 0),
        new THREE.MeshStandardMaterial({ color: 0x64626e, roughness: 0.9 }),
      );
      rock.scale.set(1.4, 0.72, 1.1);
      rock.position.y = 0.55;
      rock.castShadow = true;
      g.add(rock);
    } else {
      // Curved palm tree
      const curve = new THREE.CatmullRomCurve3([
        new THREE.Vector3(0, 0, 0),
        new THREE.Vector3(0.4 * sideFlip, 2.4, 0),
        new THREE.Vector3(1.1 * sideFlip, 4.8, 0.2),
        new THREE.Vector3(1.3 * sideFlip, 6.4, 0.3),
      ]);
      const trunk = new THREE.Mesh(
        new THREE.TubeGeometry(curve, 10, 0.2, 7, false),
        new THREE.MeshStandardMaterial({ color: 0x6b4f35, roughness: 0.88 }),
      );
      trunk.castShadow = true;
      g.add(trunk);

      const frondMat = new THREE.MeshStandardMaterial({
        color: 0x2f6f46,
        roughness: 0.75,
        side: THREE.DoubleSide,
      });
      for (let f = 0; f < 6; f++) {
        const ang = (f / 6) * Math.PI * 2;
        const frond = new THREE.Mesh(new THREE.ConeGeometry(0.42, 2.9, 4), frondMat);
        frond.position.set(1.3 * sideFlip + Math.cos(ang) * 1.1, 6.2, 0.3 + Math.sin(ang) * 1.1);
        frond.rotation.z = Math.cos(ang) * 1.15;
        frond.rotation.x = Math.sin(ang) * 1.15;
        g.add(frond);
      }
    }
  } else {
    // Kyoto bamboo cluster + stone lanterns + occasional vermilion Torii pillar
    if (idx % 10 === 0) {
      const redMat = new THREE.MeshStandardMaterial({ color: 0xc22727, roughness: 0.45 });
      const post = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.28, 5.2, 10), redMat);
      post.position.y = 2.6;
      post.castShadow = true;
      g.add(post);
      const cap = new THREE.Mesh(
        new THREE.BoxGeometry(1.1, 0.35, 0.55),
        new THREE.MeshStandardMaterial({ color: 0x1f2937, roughness: 0.7 }),
      );
      cap.position.y = 5.3;
      g.add(cap);
    } else if (idx % 5 === 0) {
      // Warm stone lantern
      const stoneMat = new THREE.MeshStandardMaterial({ color: 0x737373, roughness: 0.9 });
      const base = new THREE.Mesh(new THREE.BoxGeometry(0.65, 1.3, 0.65), stoneMat);
      base.position.y = 0.65;
      g.add(base);
      const lamp = new THREE.Mesh(
        new THREE.BoxGeometry(0.44, 0.42, 0.44),
        new THREE.MeshStandardMaterial({
          color: 0xfde68a,
          emissive: new THREE.Color(0xf59e0b),
          emissiveIntensity: 1.4,
        }),
      );
      lamp.position.y = 1.5;
      g.add(lamp);
      const roof = new THREE.Mesh(new THREE.ConeGeometry(0.75, 0.55, 4), stoneMat);
      roof.position.y = 1.98;
      roof.rotation.y = Math.PI / 4;
      g.add(roof);
    } else {
      const bamMat = new THREE.MeshStandardMaterial({ color: 0x3f8f54, roughness: 0.55 });
      for (let b = -1; b <= 1; b++) {
        const stalk = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.1, 7.6, 7), bamMat);
        stalk.position.set(b * 0.42, 3.8, (b % 2) * 0.28);
        stalk.castShadow = true;
        g.add(stalk);
      }
      const canopy = new THREE.Mesh(
        new THREE.SphereGeometry(1.5, 8, 6),
        new THREE.MeshStandardMaterial({ color: 0x265e39, roughness: 0.85 }),
      );
      canopy.scale.set(1.2, 0.7, 1.2);
      canopy.position.y = 7.2;
      g.add(canopy);
    }
  }

  return g;
}

export function buildArchGantry(label: string, colorHex: number): THREE.Group {
  const g = new THREE.Group();
  const postMat = new THREE.MeshStandardMaterial({ color: 0x0f172a, roughness: 0.4, metalness: 0.6 });
  const glowMat = new THREE.MeshStandardMaterial({
    color: colorHex,
    emissive: new THREE.Color(colorHex),
    emissiveIntensity: 0.85,
    roughness: 0.25,
  });

  for (const s of [-1, 1]) {
    const post = new THREE.Mesh(new THREE.BoxGeometry(0.45, 6.2, 0.45), postMat);
    post.position.set(s * 5.2, 3.1, 0);
    post.castShadow = true;
    g.add(post);

    const strip = new THREE.Mesh(new THREE.BoxGeometry(0.14, 5.8, 0.5), glowMat);
    strip.position.set(s * 4.92, 3.0, 0);
    g.add(strip);
  }

  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 96;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = `#${colorHex.toString(16).padStart(6, '0')}`;
  ctx.fillRect(0, 0, 512, 96);
  ctx.fillStyle = '#090d14';
  ctx.font = '800 32px Inter, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(label, 256, 48);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  const banner = new THREE.Mesh(
    new THREE.BoxGeometry(10.8, 1.35, 0.35),
    new THREE.MeshStandardMaterial({
      map: tex,
      roughness: 0.35,
      emissive: new THREE.Color(colorHex),
      emissiveIntensity: 0.2,
    }),
  );
  banner.position.set(0, 5.85, 0);
  g.add(banner);
  return g;
}
