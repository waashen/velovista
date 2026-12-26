import * as THREE from 'three';
import type { ApparelCatalogItem } from '../../types/ride';
import { buildSculptedLimbGeometry } from './meshPrimitives';
import { UCI_RAINBOW_COLORS, type CyclistMaterials } from './types';

export interface ArmJointRefs {
  side: -1 | 1;
  upper: THREE.Mesh;
  sleeve: THREE.Mesh;
  forearm: THREE.Mesh;
  glove: THREE.Mesh;
}

export interface LegJointRefs {
  side: -1 | 1;
  thigh: THREE.Mesh;
  bibShort: THREE.Mesh;
  band: THREE.Mesh;
  knee: THREE.Mesh;
  calf: THREE.Mesh;
  sock: THREE.Mesh;
  shoe: THREE.Mesh;
}

export interface RiderAnatomyRefs {
  riderGroup: THREE.Group;
  torsoGroup: THREE.Group;
  headAnchor: THREE.Group;
  armJoints: ArmJointRefs[];
  legJoints: LegJointRefs[];
  beaconGroup: THREE.Group | null;
  beaconMat: THREE.MeshBasicMaterial | null;
}

/**
 * Builds the sculpted 3D athlete anatomy (pelvis, lofted torso, UCI rainbow chest bands,
 * RoboPacer core, aero helmet & visor, sculpted arms/legs, and ghost overhead beacon).
 */
export function buildRiderAnatomy(
  root: THREE.Group,
  leanGroup: THREE.Group,
  role: 'player' | 'ghost' | 'ambient',
  materials: CyclistMaterials,
  apparel?: ApparelCatalogItem,
): RiderAnatomyRefs {
  const {
    isHolo,
    isRobo,
    castShadow,
    bibMat,
    jerseyMat,
    stripeMat,
    skinMat,
    helmetMat,
    frameAccentMat,
    visorMat,
    darkPartMat,
    sockMat,
    shoeMat,
  } = materials;

  const riderGroup = new THREE.Group();
  leanGroup.add(riderGroup);

  // Torso group pivots around hips
  const torsoGroup = new THREE.Group();
  riderGroup.add(torsoGroup);

  // Pelvis / bib shorts rounded seat
  const pelvis = new THREE.Mesh(new THREE.SphereGeometry(0.145, 16, 12), bibMat);
  pelvis.scale.set(1.12, 0.85, 1.05);
  pelvis.position.set(0, 0.02, -0.01);
  pelvis.castShadow = castShadow;
  torsoGroup.add(pelvis);

  // Lofted athletic torso hull along +Y then pitched forward
  const torsoPts = [
    new THREE.Vector2(0.001, 0),
    new THREE.Vector2(0.132, 0.04),
    new THREE.Vector2(0.125, 0.18), // narrow waist
    new THREE.Vector2(0.155, 0.35), // lats / ribs
    new THREE.Vector2(0.182, 0.48), // broad shoulders
    new THREE.Vector2(0.14, 0.56),
    new THREE.Vector2(0.001, 0.58),
  ];
  const torsoGeo = new THREE.LatheGeometry(torsoPts, 18);
  torsoGeo.scale(1.06, 1, 0.68);
  const torsoMesh = new THREE.Mesh(torsoGeo, jerseyMat);
  torsoMesh.position.set(0, 0.02, -0.01);
  torsoMesh.rotation.x = 0.94; // aerodynamic aggressive road bend forward
  torsoMesh.castShadow = castShadow;
  torsoGroup.add(torsoMesh);

  // Spine/pocket stripe or iconic 5-color UCI World Champion rainbow chest bands
  if (apparel?.rainbowBands && !isHolo) {
    const rainbowGroup = new THREE.Group();
    rainbowGroup.position.set(0, 0.02, -0.01);
    rainbowGroup.rotation.x = 0.94;
    rainbowGroup.scale.set(1.09, 1, 0.71);
    UCI_RAINBOW_COLORS.forEach((hex, idx) => {
      const band = new THREE.Mesh(
        new THREE.CylinderGeometry(0.151 + idx * 0.002, 0.146 + idx * 0.002, 0.022, 20, 1, true),
        new THREE.MeshStandardMaterial({ color: hex, roughness: 0.42, metalness: 0.08 }),
      );
      band.position.y = 0.28 + (2 - idx) * 0.023;
      rainbowGroup.add(band);
    });
    torsoGroup.add(rainbowGroup);
  } else {
    const stripeMesh = new THREE.Mesh(new THREE.BoxGeometry(0.048, 0.44, 0.018), stripeMat);
    stripeMesh.position.set(0, 0.21, 0.14);
    stripeMesh.rotation.x = 0.94;
    stripeMesh.translateY(0.08);
    torsoGroup.add(stripeMesh);
  }

  // Optional RoboPacer glowing chest core on back
  if (isRobo) {
    const core = new THREE.Mesh(
      new THREE.OctahedronGeometry(0.045, 0),
      new THREE.MeshStandardMaterial({
        color: 0x67e8f9,
        emissive: new THREE.Color(0x22d3ee),
        emissiveIntensity: 2.0,
        roughness: 0.1,
      }),
    );
    core.position.set(0, 0.29, 0.145);
    torsoGroup.add(core);
  }

  // Head + Aero Helmet + Wrap-Around Mirror Visor
  const headAnchor = new THREE.Group();
  headAnchor.position.set(0, 0.39, 0.48);
  torsoGroup.add(headAnchor);

  const neck = new THREE.Mesh(new THREE.CylinderGeometry(0.052, 0.06, 0.11, 10), skinMat);
  neck.position.set(0, -0.06, -0.05);
  neck.rotation.x = 0.55;
  headAnchor.add(neck);

  const headSphere = new THREE.Mesh(new THREE.SphereGeometry(0.098, 16, 12), skinMat);
  headSphere.scale.set(0.9, 1.02, 1.05);
  headSphere.castShadow = castShadow;
  headAnchor.add(headSphere);

  // Sculpted Kamm-tail aero helmet
  const helmetGeo = new THREE.SphereGeometry(0.112, 18, 14);
  helmetGeo.scale(0.96, 0.86, 1.24);
  const helmet = new THREE.Mesh(helmetGeo, helmetMat);
  helmet.position.set(0, 0.036, -0.015);
  helmet.rotation.x = -0.18;
  helmet.castShadow = castShadow;
  headAnchor.add(helmet);

  // Helmet cyan aero ridge stripe
  const ridge = new THREE.Mesh(new THREE.BoxGeometry(0.022, 0.024, 0.24), frameAccentMat);
  ridge.position.set(0, 0.125, -0.025);
  ridge.rotation.x = -0.18;
  headAnchor.add(ridge);

  // Wrap-around dark iridium visor/sunglasses
  const visor = new THREE.Mesh(
    new THREE.CylinderGeometry(0.098, 0.094, 0.048, 14, 1, true, -1.0, 2.0),
    visorMat,
  );
  visor.position.set(0, 0.008, 0.015);
  headAnchor.add(visor);

  // Arms (shoulder -> elbow -> hood)
  const upperArmGeo = buildSculptedLimbGeometry(0.052, 0.048, 0.036, 0.55);
  const forearmGeo = buildSculptedLimbGeometry(0.036, 0.034, 0.025, 0.62);
  const armJoints: ArmJointRefs[] = [];

  for (const side of [-1, 1] as const) {
    const upper = new THREE.Mesh(upperArmGeo, skinMat);
    const sleeve = new THREE.Mesh(new THREE.CylinderGeometry(0.049, 0.056, 1, 10), jerseyMat);
    const forearm = new THREE.Mesh(forearmGeo, skinMat);
    const glove = new THREE.Mesh(new THREE.SphereGeometry(0.032, 8, 8), darkPartMat);
    upper.castShadow = castShadow;
    forearm.castShadow = castShadow;
    riderGroup.add(upper, sleeve, forearm, glove);
    armJoints.push({ side, upper, sleeve, forearm, glove });
  }

  // IK Legs (hip -> knee -> ankle -> road shoe)
  const thighGeo = buildSculptedLimbGeometry(0.088, 0.074, 0.05, 0.48);
  const bibLegGeo = buildSculptedLimbGeometry(0.092, 0.08, 0.066, 0.44);
  const calfGeo = buildSculptedLimbGeometry(0.048, 0.052, 0.03, 0.64);
  const legJoints: LegJointRefs[] = [];

  for (const side of [-1, 1] as const) {
    const thigh = new THREE.Mesh(thighGeo, skinMat);
    const bibShort = new THREE.Mesh(bibLegGeo, bibMat);
    const band = new THREE.Mesh(new THREE.CylinderGeometry(0.064, 0.068, 1, 12), frameAccentMat);
    const knee = new THREE.Mesh(new THREE.SphereGeometry(0.049, 10, 10), skinMat);
    const calf = new THREE.Mesh(calfGeo, skinMat);
    const sock = new THREE.Mesh(new THREE.CylinderGeometry(0.034, 0.04, 1, 10), sockMat);
    const shoe = new THREE.Mesh(new THREE.BoxGeometry(0.085, 0.058, 0.22), shoeMat);
    shoe.name = side === -1 ? 'shoeRight' : 'shoeLeft';
    thigh.castShadow = castShadow;
    bibShort.castShadow = castShadow;
    calf.castShadow = castShadow;
    shoe.castShadow = castShadow;
    riderGroup.add(thigh, bibShort, band, knee, calf, sock, shoe);
    legJoints.push({ side, thigh, bibShort, band, knee, calf, sock, shoe });
  }

  // Zwift-style overhead 3D beacon (Ghost / Pacer only)
  let beaconGroup: THREE.Group | null = null;
  let beaconMat: THREE.MeshBasicMaterial | null = null;
  if (role === 'ghost') {
    beaconGroup = new THREE.Group();
    beaconGroup.position.set(0, 1.85, 0.08);
    beaconMat = new THREE.MeshBasicMaterial({
      color: isHolo ? 0x67e8f9 : 0x22d3ee,
      transparent: true,
      opacity: 0.9,
    });
    const crystal = new THREE.Mesh(new THREE.OctahedronGeometry(0.095, 0), beaconMat);
    crystal.scale.set(0.85, 1.35, 0.85);
    beaconGroup.add(crystal);

    const haloGeo = new THREE.TorusGeometry(0.16, 0.012, 8, 24);
    haloGeo.rotateX(Math.PI / 2);
    beaconGroup.add(new THREE.Mesh(haloGeo, beaconMat));
    root.add(beaconGroup);
  }

  return {
    riderGroup,
    torsoGroup,
    headAnchor,
    armJoints,
    legJoints,
    beaconGroup,
    beaconMat,
  };
}
