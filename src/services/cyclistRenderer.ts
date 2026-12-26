import { clamp } from './ftmsProtocol';

export interface Vec3 {
  x: number;
  y: number;
  z: number;
}

export interface ProjectedPoint {
  sx: number;
  sy: number;
  camZ: number;
  scale: number;
}

export interface CyclistProjectionOptions {
  anchorX: number;
  anchorY: number;
  ppm: number;
  depthM: number;
  yawRad: number;
  leanRad: number;
  pitchRad: number;
}

export interface GhostCyclistRenderParams {
  anchorX: number;
  anchorY: number;
  ppm: number;
  depthM: number;
  yawRad: number;
  leanRad: number;
  gradePct: number;
  crankAngleRad: number;
  wheelAngleRad: number;
  ghostWatts: number;
  drafting: boolean;
  pulsePhase: number;
}

/**
 * Solves 2-bone inverse kinematics in the sagittal (Y, Z) plane using
 * the law of cosines so the knee always bends forward toward the bars.
 */
export function solveLegIK(
  hipY: number,
  hipZ: number,
  ankleY: number,
  ankleZ: number,
  thighLen: number = 0.43,
  shinLen: number = 0.42,
): { kneeY: number; kneeZ: number } {
  const dy = ankleY - hipY;
  const dz = ankleZ - hipZ;
  const maxReach = thighLen + shinLen - 0.005;
  const d = clamp(Math.hypot(dy, dz), 0.18, maxReach);

  const a = (thighLen * thighLen - shinLen * shinLen + d * d) / (2 * d);
  const h = Math.sqrt(Math.max(0, thighLen * thighLen - a * a));
  const uy = dy / d;
  const uz = dz / d;

  // Since hip is above ankle (uy < 0), (uz, -uy) points forward (+Z).
  return {
    kneeY: hipY + a * uy + h * uz,
    kneeZ: hipZ + a * uz - h * uy,
  };
}

/**
 * Projects a local bike-space coordinate (meters, X=right, Y=up, Z=forward)
 * onto canvas pixels with lean (roll), road yaw, slope pitch, and perspective.
 */
export function projectCyclistPoint(
  pt: Vec3,
  opts: CyclistProjectionOptions,
): ProjectedPoint {
  // 1. Corner lean (roll around ground contact line X=0, Y=0)
  const cosL = Math.cos(opts.leanRad);
  const sinL = Math.sin(opts.leanRad);
  const lx = pt.x * cosL - pt.y * sinL;
  const ly = pt.x * sinL + pt.y * cosL;
  const lz = pt.z;

  // 2. Slope pitch (tilt around X axis)
  const cosP = Math.cos(opts.pitchRad);
  const sinP = Math.sin(opts.pitchRad);
  const py = ly * cosP - lz * sinP;
  const pz = ly * sinP + lz * cosP;

  // 3. View / road curve yaw (rotation around Y axis)
  const cosY = Math.cos(opts.yawRad);
  const sinY = Math.sin(opts.yawRad);
  const rx = lx * cosY + pz * sinY;
  const ry = py;
  const rz = -lx * sinY + pz * cosY;

  const safeDepth = Math.max(1.8, opts.depthM + rz);
  const scale = opts.depthM / safeDepth;
  const localPpm = opts.ppm * scale;

  return {
    sx: opts.anchorX + rx * localPpm,
    sy: opts.anchorY - ry * localPpm,
    camZ: rz,
    scale,
  };
}

function strokeSegment(
  ctx: CanvasRenderingContext2D,
  a: ProjectedPoint,
  b: ProjectedPoint,
  widthPx: number,
  color: string | CanvasGradient,
  cap: CanvasLineCap = 'round',
) {
  ctx.strokeStyle = color;
  ctx.lineWidth = Math.max(0.75, widthPx);
  ctx.lineCap = cap;
  ctx.beginPath();
  ctx.moveTo(a.sx, a.sy);
  ctx.lineTo(b.sx, b.sy);
  ctx.stroke();
}

/** Draws a tapered anatomical limb capsule between two projected joints. */
function drawTaperedLimb(
  ctx: CanvasRenderingContext2D,
  a: ProjectedPoint,
  b: ProjectedPoint,
  rA: number,
  rB: number,
  fill: string | CanvasGradient,
  highlightColor?: string,
) {
  const dx = b.sx - a.sx;
  const dy = b.sy - a.sy;
  const len = Math.hypot(dx, dy);
  if (len < 0.5) {
    ctx.fillStyle = fill;
    ctx.beginPath();
    ctx.arc(a.sx, a.sy, Math.max(0.8, rA), 0, Math.PI * 2);
    ctx.fill();
    return;
  }

  const nx = -dy / len;
  const ny = dx / len;
  const ra = Math.max(0.7, rA);
  const rb = Math.max(0.7, rB);

  ctx.fillStyle = fill;
  ctx.beginPath();
  ctx.moveTo(a.sx + nx * ra, a.sy + ny * ra);
  ctx.lineTo(b.sx + nx * rb, b.sy + ny * rb);
  ctx.arc(b.sx, b.sy, rb, Math.atan2(ny, nx), Math.atan2(-ny, -nx), false);
  ctx.lineTo(a.sx - nx * ra, a.sy - ny * ra);
  ctx.arc(a.sx, a.sy, ra, Math.atan2(-ny, -nx), Math.atan2(ny, nx), false);
  ctx.closePath();
  ctx.fill();

  if (highlightColor && ra > 2.2) {
    ctx.strokeStyle = highlightColor;
    ctx.lineWidth = Math.max(0.6, ra * 0.22);
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(a.sx - nx * ra * 0.35, a.sy - ny * ra * 0.35);
    ctx.lineTo(b.sx - nx * rb * 0.35, b.sy - ny * rb * 0.35);
    ctx.stroke();
  }
}

function drawWheel3D(
  ctx: CanvasRenderingContext2D,
  centerZ: number,
  proj: (pt: Vec3) => ProjectedPoint,
  ppm: number,
  wheelAngleRad: number,
  isRear: boolean,
  drafting: boolean,
) {
  const wheelY = 0.34;
  const tireR = 0.34;
  const rimOuterR = 0.312;
  const rimInnerR = 0.262; // 50–55mm deep-section aero carbon rim
  const segs = 28;

  const rimPtsOuter: ProjectedPoint[] = [];
  const rimPtsInner: ProjectedPoint[] = [];
  const tirePts: ProjectedPoint[] = [];

  for (let i = 0; i < segs; i++) {
    const a = (i / segs) * Math.PI * 2;
    const cy = wheelY + Math.sin(a) * tireR;
    const cz = centerZ + Math.cos(a) * tireR;
    tirePts.push(proj({ x: 0, y: cy, z: cz }));
    rimPtsOuter.push(
      proj({ x: 0, y: wheelY + Math.sin(a) * rimOuterR, z: centerZ + Math.cos(a) * rimOuterR }),
    );
    rimPtsInner.push(
      proj({ x: 0, y: wheelY + Math.sin(a) * rimInnerR, z: centerZ + Math.cos(a) * rimInnerR }),
    );
  }

  const hub = proj({ x: 0, y: wheelY, z: centerZ });

  // Spinning aero spokes (10 visible bladed spokes for clean look at speed)
  const spokeCount = 10;
  ctx.strokeStyle = 'rgba(203, 213, 225, 0.38)';
  ctx.lineWidth = Math.max(0.55, 0.008 * ppm);
  ctx.beginPath();
  for (let i = 0; i < spokeCount; i++) {
    const a = wheelAngleRad + (i / spokeCount) * Math.PI * 2;
    const pRim = proj({
      x: 0,
      y: wheelY + Math.sin(a) * rimInnerR,
      z: centerZ + Math.cos(a) * rimInnerR,
    });
    ctx.moveTo(hub.sx, hub.sy);
    ctx.lineTo(pRim.sx, pRim.sy);
  }
  ctx.stroke();

  // Deep-section carbon rim band (outer -> inner ring)
  ctx.fillStyle = drafting ? '#0e3a52' : '#111827';
  ctx.beginPath();
  for (let i = 0; i < segs; i++) {
    if (i === 0) ctx.moveTo(rimPtsOuter[i].sx, rimPtsOuter[i].sy);
    else ctx.lineTo(rimPtsOuter[i].sx, rimPtsOuter[i].sy);
  }
  ctx.closePath();
  for (let i = segs - 1; i >= 0; i--) {
    if (i === segs - 1) ctx.moveTo(rimPtsInner[i].sx, rimPtsInner[i].sy);
    else ctx.lineTo(rimPtsInner[i].sx, rimPtsInner[i].sy);
  }
  ctx.closePath();
  ctx.fill('evenodd');

  // Subtle metallic/cyan aero rim decal arcs rotating with wheel
  ctx.strokeStyle = drafting ? 'rgba(56, 189, 248, 0.85)' : 'rgba(56, 189, 248, 0.55)';
  ctx.lineWidth = Math.max(0.8, 0.015 * ppm);
  for (let d = 0; d < 2; d++) {
    const startA = wheelAngleRad + d * Math.PI;
    ctx.beginPath();
    for (let k = 0; k <= 5; k++) {
      const a = startA + k * 0.14;
      const p = proj({
        x: 0,
        y: wheelY + Math.sin(a) * 0.285,
        z: centerZ + Math.cos(a) * 0.285,
      });
      if (k === 0) ctx.moveTo(p.sx, p.sy);
      else ctx.lineTo(p.sx, p.sy);
    }
    ctx.stroke();
  }

  // Rubber tire (outermost dark ring)
  ctx.strokeStyle = '#090d14';
  ctx.lineWidth = Math.max(1.8, 0.032 * ppm * hub.scale);
  ctx.lineJoin = 'round';
  ctx.beginPath();
  for (let i = 0; i < segs; i++) {
    if (i === 0) ctx.moveTo(tirePts[i].sx, tirePts[i].sy);
    else ctx.lineTo(tirePts[i].sx, tirePts[i].sy);
  }
  ctx.closePath();
  ctx.stroke();

  // Rear cassette disc / hub flanges
  if (isRear) {
    const cass = proj({ x: 0.042, y: wheelY, z: centerZ });
    ctx.fillStyle = '#64748b';
    ctx.beginPath();
    ctx.arc(cass.sx, cass.sy, Math.max(1.2, 0.048 * ppm * cass.scale), 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.fillStyle = '#334155';
  ctx.beginPath();
  ctx.arc(hub.sx, hub.sy, Math.max(1, 0.022 * ppm * hub.scale), 0, Math.PI * 2);
  ctx.fill();
}

/**
 * Renders a realistic, 3D-projected articulated pro road cyclist on an aero carbon bike.
 */
export function drawGhostRoadCyclist(
  ctx: CanvasRenderingContext2D,
  params: GhostCyclistRenderParams,
): void {
  const {
    anchorX,
    anchorY,
    ppm,
    depthM,
    yawRad,
    leanRad,
    gradePct,
    crankAngleRad,
    wheelAngleRad,
    ghostWatts,
    drafting,
    pulsePhase,
  } = params;

  if (ppm < 3.2) return;

  const opts: CyclistProjectionOptions = {
    anchorX,
    anchorY,
    ppm,
    depthM,
    yawRad,
    leanRad,
    pitchRad: clamp((-gradePct / 100) * 0.55, -0.14, 0.14),
  };

  const proj = (pt: Vec3) => projectCyclistPoint(pt, opts);

  const rearAxleZ = -0.5;
  const frontAxleZ = 0.51;
  const bbY = 0.27;
  const bbZ = -0.09;

  const rearHub = proj({ x: 0, y: 0.34, z: rearAxleZ });
  const frontHub = proj({ x: 0, y: 0.34, z: frontAxleZ });
  const rearContact = proj({ x: 0, y: 0, z: rearAxleZ });
  const frontContact = proj({ x: 0, y: 0, z: frontAxleZ });
  const bb = proj({ x: 0, y: bbY, z: bbZ });

  // Soft lateral shadow offset simulating golden-hour sunlight
  ctx.save();

  // 1. Ground contact shadow + slipstream wake ribbons
  const shadowCx = (rearContact.sx + frontContact.sx) * 0.5 + 0.08 * ppm;
  const shadowCy = (rearContact.sy + frontContact.sy) * 0.5 + 0.02 * ppm;
  const shadowRx = Math.max(8, Math.abs(frontContact.sx - rearContact.sx) * 0.6 + 0.24 * ppm);
  const shadowRy = Math.max(2.5, 0.13 * ppm);

  const shadowGrad = ctx.createRadialGradient(
    shadowCx,
    shadowCy,
    shadowRy * 0.2,
    shadowCx,
    shadowCy,
    shadowRx,
  );
  shadowGrad.addColorStop(0, 'rgba(3, 7, 18, 0.58)');
  shadowGrad.addColorStop(0.65, 'rgba(3, 7, 18, 0.22)');
  shadowGrad.addColorStop(1, 'rgba(3, 7, 18, 0)');
  ctx.fillStyle = shadowGrad;
  ctx.beginPath();
  ctx.ellipse(shadowCx, shadowCy, shadowRx, shadowRy, 0, 0, Math.PI * 2);
  ctx.fill();

  if (drafting) {
    // Sleek animated aero slipstream ribbons trailing behind pacer
    for (let side = -1; side <= 1; side += 2) {
      const start = proj({ x: side * 0.22, y: 0.03, z: -0.58 });
      const end = proj({ x: side * 0.38, y: 0.02, z: -2.2 });
      const ctrl = proj({
        x: side * (0.28 + Math.sin(pulsePhase * 4 + side) * 0.04),
        y: 0.025,
        z: -1.35,
      });
      const wakeGrad = ctx.createLinearGradient(start.sx, start.sy, end.sx, end.sy);
      wakeGrad.addColorStop(0, 'rgba(56, 189, 248, 0.62)');
      wakeGrad.addColorStop(0.5, 'rgba(16, 185, 129, 0.28)');
      wakeGrad.addColorStop(1, 'rgba(16, 185, 129, 0)');
      ctx.strokeStyle = wakeGrad;
      ctx.lineWidth = Math.max(1.2, 0.065 * ppm);
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(start.sx, start.sy);
      ctx.quadraticCurveTo(ctrl.sx, ctrl.sy, end.sx, end.sy);
      ctx.stroke();
    }
  }

  // Key frame joints
  const seatCluster = proj({ x: 0, y: 0.74, z: -0.22 });
  const headTubeTop = proj({ x: 0, y: 0.82, z: 0.34 });
  const headTubeBot = proj({ x: 0, y: 0.68, z: 0.39 });
  const saddleRear = proj({ x: 0, y: 0.87, z: -0.32 });
  const saddleNose = proj({ x: 0, y: 0.875, z: -0.14 });
  const stemTip = proj({ x: 0, y: 0.84, z: 0.44 });
  const barL = proj({ x: -0.2, y: 0.835, z: 0.45 });
  const barR = proj({ x: 0.2, y: 0.835, z: 0.45 });
  const hoodL = proj({ x: -0.2, y: 0.865, z: 0.51 });
  const hoodR = proj({ x: 0.2, y: 0.865, z: 0.51 });
  const dropL = proj({ x: -0.2, y: 0.72, z: 0.43 });
  const dropR = proj({ x: 0.2, y: 0.72, z: 0.43 });

  const forkDropL = proj({ x: -0.05, y: 0.34, z: frontAxleZ });
  const forkDropR = proj({ x: 0.05, y: 0.34, z: frontAxleZ });
  const rearStayL = proj({ x: -0.068, y: 0.34, z: rearAxleZ });
  const rearStayR = proj({ x: 0.068, y: 0.34, z: rearAxleZ });

  // Body joints
  const hipBaseY = 0.89;
  const hipBaseZ = -0.23;
  const hipSpreadX = 0.11;
  const shoulderX = 0.19;
  const shoulderY = 1.15;
  const shoulderZ = 0.19;
  const headY = 1.29;
  const headZ = 0.24;

  // Compute subtle natural pedaling upper-body rock
  const rockX = Math.sin(crankAngleRad) * 0.018;
  const shL = proj({ x: -shoulderX + rockX, y: shoulderY, z: shoulderZ });
  const shR = proj({ x: shoulderX + rockX, y: shoulderY, z: shoulderZ });

  const elbowL = proj({ x: -0.21 + rockX * 0.5, y: 0.99, z: 0.36 });
  const elbowR = proj({ x: 0.21 + rockX * 0.5, y: 0.99, z: 0.36 });

  const frameColor = drafting ? '#1e4058' : '#1e293b';
  const frameAccent = drafting ? '#38bdf8' : '#0ea5e9';
  const skinColor = '#d6a382';
  const skinShade = '#b98362';

  // Helper to draw one arm
  const drawArm = (sh: ProjectedPoint, el: ProjectedPoint, hand: ProjectedPoint, isFar: boolean) => {
    const sleeveEnd = {
      sx: sh.sx + (el.sx - sh.sx) * 0.52,
      sy: sh.sy + (el.sy - sh.sy) * 0.52,
      camZ: sh.camZ,
      scale: sh.scale,
    };
    const jerseyCol = isFar
      ? drafting
        ? '#0c5c75'
        : '#0e4f73'
      : drafting
        ? '#0ea5a4'
        : '#0284c7';
    drawTaperedLimb(ctx, sh, el, 0.056 * ppm * sh.scale, 0.039 * ppm * el.scale, isFar ? skinShade : skinColor);
    drawTaperedLimb(ctx, sh, sleeveEnd, 0.062 * ppm * sh.scale, 0.05 * ppm * sh.scale, jerseyCol);
    drawTaperedLimb(
      ctx,
      el,
      hand,
      0.038 * ppm * el.scale,
      0.029 * ppm * hand.scale,
      isFar ? skinShade : skinColor,
    );
    // Cycling glove
    ctx.fillStyle = '#0f172a';
    ctx.beginPath();
    ctx.arc(hand.sx, hand.sy, Math.max(1.5, 0.033 * ppm * hand.scale), 0, Math.PI * 2);
    ctx.fill();
  };

  // Helper to draw one IK leg
  const drawLeg = (side: -1 | 1) => {
    const crankAngle = side === 1 ? crankAngleRad : crankAngleRad + Math.PI;
    const crankR = 0.172;
    const pedalX = side * 0.125;
    const pedalY = bbY + Math.sin(crankAngle) * crankR;
    const pedalZ = bbZ + Math.cos(crankAngle) * crankR;

    // Slight realistic ankle feathering through stroke
    const ankleY = pedalY + 0.055;
    const ankleZ = pedalZ - 0.025;
    const hipX = side * hipSpreadX + rockX * 0.35;
    const hipY = hipBaseY + Math.sin(crankAngle + Math.PI * 0.5) * 0.008;
    const hipZ = hipBaseZ;

    const { kneeY, kneeZ } = solveLegIK(hipY, hipZ, ankleY, ankleZ, 0.43, 0.42);
    const kneeX = side * 0.122 + rockX * 0.25;

    const pHip = proj({ x: hipX, y: hipY, z: hipZ });
    const pKnee = proj({ x: kneeX, y: kneeY, z: kneeZ });
    const pAnkle = proj({ x: pedalX, y: ankleY, z: ankleZ });
    const pToe = proj({ x: pedalX, y: pedalY - 0.015, z: pedalZ + 0.13 });
    const pHeel = proj({ x: pedalX, y: ankleY - 0.02, z: pedalZ - 0.06 });
    const pPedal = proj({ x: pedalX, y: pedalY, z: pedalZ });

    // Crank arm from BB to pedal
    const crankBase = proj({ x: side * 0.06, y: bbY, z: bbZ });
    strokeSegment(ctx, crankBase, pPedal, 0.022 * ppm * pPedal.scale, '#334155');

    // Right-side aero chainring
    if (side === 1) {
      const ring = proj({ x: 0.052, y: bbY, z: bbZ });
      ctx.fillStyle = '#0f172a';
      ctx.strokeStyle = '#64748b';
      ctx.lineWidth = Math.max(1, 0.012 * ppm * ring.scale);
      ctx.beginPath();
      ctx.arc(ring.sx, ring.sy, Math.max(2, 0.105 * ppm * ring.scale), 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    }

    // Road shoe (sleek white carbon racing shoe)
    ctx.strokeStyle = '#f1f5f9';
    ctx.lineWidth = Math.max(2, 0.048 * ppm * pAnkle.scale);
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(pHeel.sx, pHeel.sy);
    ctx.lineTo(pToe.sx, pToe.sy);
    ctx.stroke();

    // Sole accent
    ctx.strokeStyle = '#0f172a';
    ctx.lineWidth = Math.max(1, 0.015 * ppm * pAnkle.scale);
    ctx.beginPath();
    ctx.moveTo(pHeel.sx, pHeel.sy + 0.018 * ppm * pAnkle.scale);
    ctx.lineTo(pToe.sx, pToe.sy + 0.015 * ppm * pAnkle.scale);
    ctx.stroke();

    // Lower leg (skin + tall crisp white aero sock)
    drawTaperedLimb(
      ctx,
      pKnee,
      pAnkle,
      0.047 * ppm * pKnee.scale,
      0.03 * ppm * pAnkle.scale,
      side === -1 ? skinShade : skinColor,
    );
    const sockTop = {
      sx: pKnee.sx + (pAnkle.sx - pKnee.sx) * 0.56,
      sy: pKnee.sy + (pAnkle.sy - pKnee.sy) * 0.56,
      camZ: pAnkle.camZ,
      scale: pAnkle.scale,
    };
    drawTaperedLimb(
      ctx,
      sockTop,
      pAnkle,
      0.038 * ppm * pAnkle.scale,
      0.031 * ppm * pAnkle.scale,
      '#f8fafc',
    );

    // Thigh (bib shorts down to mid-lower thigh with crisp cyan gripper band)
    drawTaperedLimb(
      ctx,
      pHip,
      pKnee,
      0.088 * ppm * pHip.scale,
      0.052 * ppm * pKnee.scale,
      side === -1 ? skinShade : skinColor,
    );
    const bibEnd = {
      sx: pHip.sx + (pKnee.sx - pHip.sx) * 0.72,
      sy: pHip.sy + (pKnee.sy - pHip.sy) * 0.72,
      camZ: pHip.camZ,
      scale: pHip.scale,
    };
    const bibGrad = ctx.createLinearGradient(pHip.sx, pHip.sy, bibEnd.sx, bibEnd.sy);
    bibGrad.addColorStop(0, '#0f172a');
    bibGrad.addColorStop(1, '#1e293b');
    drawTaperedLimb(
      ctx,
      pHip,
      bibEnd,
      0.095 * ppm * pHip.scale,
      0.068 * ppm * pKnee.scale,
      bibGrad,
      'rgba(148, 163, 184, 0.25)',
    );
    // Cyan bib leg gripper stripe
    const bandStart = {
      sx: pHip.sx + (pKnee.sx - pHip.sx) * 0.65,
      sy: pHip.sy + (pKnee.sy - pHip.sy) * 0.65,
      camZ: pHip.camZ,
      scale: pHip.scale,
    };
    drawTaperedLimb(
      ctx,
      bandStart,
      bibEnd,
      0.072 * ppm * pKnee.scale,
      0.068 * ppm * pKnee.scale,
      drafting ? '#34d399' : '#38bdf8',
    );
  };

  // Depth-order left vs right sides based on view yaw
  const farSide: -1 | 1 = yawRad >= 0 ? -1 : 1;
  const nearSide: -1 | 1 = farSide === -1 ? 1 : -1;

  // 2. Front wheel, fork & drop cockpit
  drawWheel3D(ctx, frontAxleZ, proj, ppm, wheelAngleRad, false, drafting);
  strokeSegment(ctx, headTubeBot, farSide === -1 ? forkDropL : forkDropR, 0.024 * ppm * frontHub.scale, frameColor);
  strokeSegment(ctx, headTubeBot, farSide === -1 ? forkDropR : forkDropL, 0.026 * ppm * frontHub.scale, frameColor);

  // Far arm
  drawArm(
    farSide === -1 ? shL : shR,
    farSide === -1 ? elbowL : elbowR,
    farSide === -1 ? hoodL : hoodR,
    true,
  );

  // Drop handlebars & stem
  strokeSegment(ctx, headTubeTop, stemTip, 0.026 * ppm * stemTip.scale, '#0f172a');
  strokeSegment(ctx, barL, barR, 0.024 * ppm * stemTip.scale, '#0f172a');
  strokeSegment(ctx, barL, hoodL, 0.022 * ppm * hoodL.scale, '#0f172a');
  strokeSegment(ctx, barR, hoodR, 0.022 * ppm * hoodR.scale, '#0f172a');
  strokeSegment(ctx, hoodL, dropL, 0.02 * ppm * dropL.scale, '#1e293b');
  strokeSegment(ctx, hoodR, dropR, 0.02 * ppm * dropR.scale, '#1e293b');

  // Far leg (behind frame)
  drawLeg(farSide);

  // 3. Carbon diamond frame & far rear stay
  strokeSegment(ctx, bb, farSide === -1 ? rearStayL : rearStayR, 0.022 * ppm * rearHub.scale, frameColor);
  strokeSegment(ctx, seatCluster, farSide === -1 ? rearStayL : rearStayR, 0.017 * ppm * rearHub.scale, frameColor);

  // Aero rear wheel cleanly inside stays
  drawWheel3D(ctx, rearAxleZ, proj, ppm, wheelAngleRad, true, drafting);

  // Near rear stays
  strokeSegment(ctx, bb, nearSide === -1 ? rearStayL : rearStayR, 0.023 * ppm * rearHub.scale, frameColor);
  strokeSegment(ctx, seatCluster, nearSide === -1 ? rearStayL : rearStayR, 0.018 * ppm * rearHub.scale, frameColor);

  // Main carbon triangle (down tube, top tube, seat tube, head tube, seatpost)
  strokeSegment(ctx, bb, headTubeBot, 0.042 * ppm * bb.scale, frameColor);
  strokeSegment(ctx, bb, seatCluster, 0.036 * ppm * bb.scale, frameColor);
  strokeSegment(ctx, seatCluster, headTubeTop, 0.03 * ppm * seatCluster.scale, frameAccent);
  strokeSegment(ctx, headTubeTop, headTubeBot, 0.036 * ppm * headTubeTop.scale, frameColor);
  strokeSegment(ctx, seatCluster, proj({ x: 0, y: 0.86, z: -0.24 }), 0.026 * ppm * seatCluster.scale, '#0f172a');

  // 4. Near leg
  drawLeg(nearSide);

  // 5. Saddle & pulsing Garmin Varia-style ruby radar taillight
  strokeSegment(ctx, saddleRear, saddleNose, 0.038 * ppm * saddleRear.scale, '#0b1220');
  const tailLight = proj({ x: 0, y: 0.78, z: -0.27 });
  const pulse = 0.72 + Math.sin(pulsePhase * 7.5) * 0.28;
  const lightGlow = ctx.createRadialGradient(
    tailLight.sx,
    tailLight.sy,
    0,
    tailLight.sx,
    tailLight.sy,
    Math.max(5, 0.14 * ppm * tailLight.scale),
  );
  lightGlow.addColorStop(0, `rgba(248, 113, 113, ${0.95 * pulse})`);
  lightGlow.addColorStop(0.35, `rgba(239, 68, 68, ${0.55 * pulse})`);
  lightGlow.addColorStop(1, 'rgba(239, 68, 68, 0)');
  ctx.fillStyle = lightGlow;
  ctx.beginPath();
  ctx.arc(tailLight.sx, tailLight.sy, Math.max(5, 0.14 * ppm * tailLight.scale), 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#fee2e2';
  ctx.beginPath();
  ctx.arc(tailLight.sx, tailLight.sy, Math.max(1.2, 0.018 * ppm * tailLight.scale), 0, Math.PI * 2);
  ctx.fill();

  // 6. Sculpted Aero Torso & Kit (hips -> tapered waist -> broad aero shoulders)
  const hipL = proj({ x: -0.155 + rockX * 0.3, y: 0.91, z: -0.24 });
  const hipR = proj({ x: 0.155 + rockX * 0.3, y: 0.91, z: -0.24 });
  const hipMid = proj({ x: rockX * 0.3, y: 0.87, z: -0.28 });
  const waistL = proj({ x: -0.132 + rockX * 0.5, y: 1.0, z: -0.12 });
  const waistR = proj({ x: 0.132 + rockX * 0.5, y: 1.0, z: -0.12 });
  const backPeak = proj({ x: rockX * 0.65, y: 1.21, z: 0.03 });
  const neckBase = proj({ x: rockX * 0.75, y: 1.215, z: 0.17 });

  // Lower bib-short pelvics / glutes contour
  ctx.fillStyle = '#0f172a';
  ctx.beginPath();
  ctx.moveTo(hipL.sx, hipL.sy);
  ctx.quadraticCurveTo(hipMid.sx, hipMid.sy + 0.055 * ppm * hipMid.scale, hipR.sx, hipR.sy);
  ctx.lineTo(waistR.sx, waistR.sy);
  ctx.lineTo(waistL.sx, waistL.sy);
  ctx.closePath();
  ctx.fill();

  // Pro aero jersey body with directional gradient
  const jerseyGrad = ctx.createLinearGradient(
    hipMid.sx,
    hipMid.sy,
    neckBase.sx,
    backPeak.sy - 0.08 * ppm,
  );
  if (drafting) {
    jerseyGrad.addColorStop(0, '#0f766e');
    jerseyGrad.addColorStop(0.55, '#0891b2');
    jerseyGrad.addColorStop(1, '#38bdf8');
  } else {
    jerseyGrad.addColorStop(0, '#0e4f73');
    jerseyGrad.addColorStop(0.55, '#0284c7');
    jerseyGrad.addColorStop(1, '#38bdf8');
  }

  ctx.fillStyle = jerseyGrad;
  ctx.beginPath();
  ctx.moveTo(waistL.sx, waistL.sy + 0.015 * ppm * waistL.scale);
  ctx.quadraticCurveTo(
    shL.sx - 0.045 * ppm * shL.scale,
    shL.sy + 0.03 * ppm * shL.scale,
    shL.sx,
    shL.sy,
  );
  ctx.quadraticCurveTo(
    backPeak.sx,
    backPeak.sy - 0.06 * ppm * backPeak.scale,
    shR.sx,
    shR.sy,
  );
  ctx.quadraticCurveTo(
    shR.sx + 0.045 * ppm * shR.scale,
    shR.sy + 0.03 * ppm * shR.scale,
    waistR.sx,
    waistR.sy + 0.015 * ppm * waistR.scale,
  );
  ctx.closePath();
  ctx.fill();

  // Crisp white/cyan jersey spine stripe & pocket seam
  const pocketMid = proj({ x: rockX * 0.45, y: 0.96, z: -0.21 });
  strokeSegment(
    ctx,
    pocketMid,
    neckBase,
    Math.max(1.2, 0.036 * ppm * backPeak.scale),
    'rgba(248, 250, 252, 0.72)',
  );
  strokeSegment(
    ctx,
    waistL,
    waistR,
    Math.max(0.8, 0.014 * ppm * waistL.scale),
    'rgba(15, 23, 42, 0.5)',
  );

  // Subtle top rim highlight for atmospheric separation
  ctx.strokeStyle = drafting ? 'rgba(186, 230, 253, 0.85)' : 'rgba(224, 242, 254, 0.45)';
  ctx.lineWidth = Math.max(0.9, 0.014 * ppm * shL.scale);
  ctx.beginPath();
  ctx.moveTo(shL.sx, shL.sy);
  ctx.quadraticCurveTo(backPeak.sx, backPeak.sy - 0.055 * ppm * backPeak.scale, shR.sx, shR.sy);
  ctx.stroke();

  // 7. Near arm (in front of torso)
  drawArm(
    nearSide === -1 ? shL : shR,
    nearSide === -1 ? elbowL : elbowR,
    nearSide === -1 ? hoodL : hoodR,
    false,
  );

  // 8. Neck & Sculpted Aero Road Helmet
  const headCenter = proj({ x: rockX * 0.85, y: headY, z: headZ });
  strokeSegment(ctx, neckBase, headCenter, 0.072 * ppm * headCenter.scale, skinColor);

  const helmetR = Math.max(3, 0.115 * ppm * headCenter.scale);
  // Subtle sunglass/visor strap edge
  ctx.fillStyle = '#0f172a';
  ctx.beginPath();
  ctx.ellipse(
    headCenter.sx,
    headCenter.sy + helmetR * 0.16,
    helmetR * 1.02,
    helmetR * 0.58,
    leanRad * 0.45,
    0,
    Math.PI * 2,
  );
  ctx.fill();

  // Matte ice-white aero helmet shell
  const helmGrad = ctx.createRadialGradient(
    headCenter.sx - helmetR * 0.28,
    headCenter.sy - helmetR * 0.42,
    helmetR * 0.12,
    headCenter.sx,
    headCenter.sy,
    helmetR * 1.2,
  );
  helmGrad.addColorStop(0, '#ffffff');
  helmGrad.addColorStop(0.65, drafting ? '#bae6fd' : '#e2e8f0');
  helmGrad.addColorStop(1, '#64748b');
  ctx.fillStyle = helmGrad;
  ctx.beginPath();
  ctx.ellipse(
    headCenter.sx,
    headCenter.sy - helmetR * 0.16,
    helmetR * 1.06,
    helmetR * 0.88,
    leanRad * 0.45,
    0,
    Math.PI * 2,
  );
  ctx.fill();

  // Dark aero rear exhaust vents
  ctx.fillStyle = '#0f172a';
  for (let v = -1; v <= 1; v++) {
    ctx.beginPath();
    ctx.roundRect(
      headCenter.sx + v * helmetR * 0.34 - helmetR * 0.1,
      headCenter.sy - helmetR * 0.12,
      helmetR * 0.2,
      helmetR * 0.36,
      helmetR * 0.08,
    );
    ctx.fill();
  }

  // Cyan pro helmet stripe
  ctx.strokeStyle = drafting ? '#10b981' : '#38bdf8';
  ctx.lineWidth = Math.max(1, helmetR * 0.15);
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(headCenter.sx, headCenter.sy - helmetR * 0.92);
  ctx.lineTo(headCenter.sx, headCenter.sy - helmetR * 0.35);
  ctx.stroke();

  // 9. Compact Pro Pacer Pill (only when reasonably close: < 75m)
  if (depthM < 75) {
    const alpha = depthM > 55 ? Math.max(0, 1 - (depthM - 55) / 20) : 1;
    const tagText = drafting ? 'DRAFT -28%' : `PACER · ${Math.round(ghostWatts)}W`;
    const fontSize = clamp(Math.round(9.5 + (1 - Math.min(1, depthM / 75)) * 2.5), 9, 12);
    ctx.globalAlpha = alpha;
    ctx.font = `700 ${fontSize}px Inter, sans-serif`;
    const textW = ctx.measureText(tagText).width;
    const pillW = textW + 16;
    const pillH = fontSize + 9;
    const pillX = headCenter.sx - pillW / 2;
    const pillY = headCenter.sy - helmetR - pillH - 10;

    ctx.fillStyle = drafting ? 'rgba(6, 78, 59, 0.88)' : 'rgba(15, 23, 42, 0.84)';
    ctx.beginPath();
    ctx.roundRect(pillX, pillY, pillW, pillH, pillH / 2);
    ctx.fill();
    ctx.strokeStyle = drafting ? 'rgba(52, 211, 153, 0.88)' : 'rgba(56, 189, 248, 0.65)';
    ctx.lineWidth = 1.1;
    ctx.stroke();

    ctx.fillStyle = drafting ? '#a7f3d0' : '#e0f2fe';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(tagText, headCenter.sx, pillY + pillH / 2 + 0.5);
  }

  ctx.restore();
}
