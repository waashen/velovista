import * as THREE from 'three';
import type { ApparelCatalogItem, RiderGender } from '../../types/ride';
import { buildCyclistApparel, type ApparelArmRefs, type ApparelLegRefs } from './cyclistApparel';
import { buildCyclistBody, type BodyArmRefs, type BodyLegRefs } from './cyclistBody';
import type { BibShortsRig, CyclistHumanoidRig, SpineRig, UpperBodyRig } from './meshPrimitives';
import type { CyclistApparelGroups, CyclistMaterials } from './types';

export interface ArmJointRefs {
  side: -1 | 1;
  body: BodyArmRefs;
  apparel: ApparelArmRefs;
}

export interface LegJointRefs {
  side: -1 | 1;
  body: BodyLegRefs;
  apparel: ApparelLegRefs;
}

export interface RiderAnatomyRefs {
  riderGroup: THREE.Group;
  bodyGroup: THREE.Group;
  bodyTorsoGroup: THREE.Group;
  bodyTorso: THREE.SkinnedMesh;
  headAnchor: THREE.Group;
  apparelGroups: CyclistApparelGroups;
  jerseyTorsoPivot: THREE.Group;
  jerseyShell: THREE.SkinnedMesh;
  jerseyCollar: THREE.Mesh;
  bibShortsShell: THREE.SkinnedMesh;
  shortsPelvisPivot: THREE.Group;
  spineRigs: SpineRig[];
  upperBodyRigs: [UpperBodyRig, UpperBodyRig];
  humanoidRig: CyclistHumanoidRig;
  bibShortsRig: BibShortsRig;
  headGearAnchor: THREE.Group;
  armJoints: ArmJointRefs[];
  legJoints: LegJointRefs[];
  beaconGroup: THREE.Group | null;
  beaconMat: THREE.MeshBasicMaterial | null;
}

/**
 * Composes the Tour de France cyclist from two strictly disjoint scene hierarchies:
 * - `bodyGroup` (`cyclistBody`): single unified 21-bone humanoid SkinnedMesh + hair/ears
 * - `apparelGroups` (`cyclistApparel`): jersey, unified 5-bone bib shorts, socks, shoes, gloves, helmet & eyewear
 */
export function buildRiderAnatomy(
  root: THREE.Group,
  leanGroup: THREE.Group,
  role: 'player' | 'ghost' | 'ambient',
  materials: CyclistMaterials,
  apparel?: ApparelCatalogItem,
  proportions?: { thighLengthM?: number; shinLengthM?: number; gender?: RiderGender },
): RiderAnatomyRefs {
  const { isHolo } = materials;

  const riderGroup = new THREE.Group();
  riderGroup.name = 'riderGroup';
  leanGroup.add(riderGroup);

  const body = buildCyclistBody(role, materials, apparel, proportions);
  const kit = buildCyclistApparel(
    role,
    materials,
    body.helmetGroup,
    body.eyewearGroup,
    apparel,
    proportions,
  );

  riderGroup.add(body.bodyGroup, kit.groups.root);

  const armJoints: ArmJointRefs[] = body.arms.map((bArm, i) => ({
    side: bArm.side,
    body: bArm,
    apparel: kit.arms[i],
  }));

  const legJoints: LegJointRefs[] = body.legs.map((bLeg, i) => ({
    side: bLeg.side,
    body: bLeg,
    apparel: kit.legs[i],
  }));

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
    bodyGroup: body.bodyGroup,
    bodyTorsoGroup: body.bodyTorsoGroup,
    bodyTorso: body.bodyTorso,
    headAnchor: body.headAnchor,
    apparelGroups: kit.groups,
    jerseyTorsoPivot: kit.jerseyTorsoPivot,
    jerseyShell: kit.jerseyShell,
    jerseyCollar: kit.jerseyCollar,
    bibShortsShell: kit.bibShortsShell,
    shortsPelvisPivot: kit.shortsPelvisPivot,
    spineRigs: [body.spineRig, kit.jerseySpineRig, kit.bibShortsRig],
    upperBodyRigs: [body.spineRig, kit.jerseySpineRig],
    humanoidRig: body.spineRig,
    bibShortsRig: kit.bibShortsRig,
    headGearAnchor: kit.headGearAnchor,
    armJoints,
    legJoints,
    beaconGroup,
    beaconMat,
  };
}
