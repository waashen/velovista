import type { RideScreenshot, RideSummary, UnitSystem } from '../types/ride';
import { formatClock } from '../utils/format';
import { formatDistance, formatSpeedValue, speedUnitLabel } from '../utils/units';

export const MAX_RIDE_SCREENSHOTS = 4;

export interface AutoScreenshotTriggerParams {
  elapsedSec: number;
  powerW: number;
  ftpWatts: number;
  gradePct: number;
  segmentsCompleted: number;
  prevSegmentsCompleted: number;
  boostActive: boolean;
  existingCount: number;
  lastCaptureElapsedSec: number;
}

export function evaluateAutoScreenshotTrigger(
  params: AutoScreenshotTriggerParams,
): string | null {
  if (params.existingCount >= MAX_RIDE_SCREENSHOTS) {
    return null;
  }

  if (params.existingCount === 0) {
    return params.elapsedSec >= 12 ? 'Early Ride' : null;
  }

  const sinceLast = params.elapsedSec - params.lastCaptureElapsedSec;
  if (sinceLast < 25) {
    return null;
  }

  if (params.segmentsCompleted > params.prevSegmentsCompleted) {
    return 'Segment Highlight';
  }
  if (params.boostActive || params.powerW >= Math.max(1, params.ftpWatts) * 1.15) {
    return 'Sprint Peak';
  }
  if (params.gradePct >= 5) {
    return 'Climb Effort';
  }
  if (sinceLast >= 180) {
    return 'Ride Highlight';
  }
  return null;
}

function slugifyLabel(raw: string): string {
  return (
    raw
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '') || 'snapshot'
  );
}

export function buildScreenshotFilename(
  routeId: string,
  shot: RideScreenshot,
  index: number,
): string {
  const idx = String(index + 1).padStart(2, '0');
  const routeSlug = slugifyLabel(routeId);
  const labelSlug = slugifyLabel(shot.label);
  return `velovista-${routeSlug}-${idx}-${labelSlug}.jpg`;
}

function drawRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
): void {
  const radius = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.lineTo(x + w - radius, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + radius);
  ctx.lineTo(x + w, y + h - radius);
  ctx.quadraticCurveTo(x + w, y + h, x + w - radius, y + h);
  ctx.lineTo(x + radius, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - radius);
  ctx.lineTo(x, y + radius);
  ctx.quadraticCurveTo(x, y, x + radius, y);
  ctx.closePath();
}

export interface ComposeScreenshotMeta {
  routeName: string;
  elapsedSec: number;
  distanceM: number;
  powerW: number;
  speedKmh: number;
  cadenceRpm: number;
  unitSystem: UnitSystem;
  label: string;
}

export function drawRideOverlayFrame(
  ctx: CanvasRenderingContext2D,
  source: HTMLCanvasElement | HTMLVideoElement,
  outW: number,
  outH: number,
  meta: ComposeScreenshotMeta,
): boolean {
  const srcW = source instanceof HTMLVideoElement ? source.videoWidth : source.width;
  const srcH = source instanceof HTMLVideoElement ? source.videoHeight : source.height;
  if (!srcW || !srcH) return false;

  // Cover-fit source frame into outW x outH
  const srcAspect = srcW / srcH;
  const outAspect = outW / outH;
  let sx = 0;
  let sy = 0;
  let sw = srcW;
  let sh = srcH;
  if (srcAspect > outAspect) {
    sw = srcH * outAspect;
    sx = (srcW - sw) * 0.5;
  } else if (srcAspect < outAspect) {
    sh = srcW / outAspect;
    sy = (srcH - sh) * 0.5;
  }

  try {
    ctx.drawImage(source, sx, sy, sw, sh, 0, 0, outW, outH);
  } catch {
    return false;
  }

  // Subtle bottom gradient for pill contrast
  const grad = ctx.createLinearGradient(0, outH - 120, 0, outH);
  grad.addColorStop(0, 'rgba(6, 10, 18, 0)');
  grad.addColorStop(1, 'rgba(6, 10, 18, 0.52)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, outH - 120, outW, 120);

  // Bottom-left brand & route pill
  const leftText = `VeloVista · ${meta.routeName}`;
  ctx.font = '700 20px system-ui, -apple-system, sans-serif';
  const leftSub = meta.label;
  ctx.font = '600 13px system-ui, -apple-system, sans-serif';
  const leftSubW = ctx.measureText(leftSub).width;
  ctx.font = '700 20px system-ui, -apple-system, sans-serif';
  const leftMainW = ctx.measureText(leftText).width;
  const leftPillW = Math.max(leftMainW, leftSubW) + 38;
  const pillH = 56;
  const pad = 26;
  const pillY = outH - pad - pillH;

  drawRoundedRect(ctx, pad, pillY, leftPillW, pillH, 14);
  ctx.fillStyle = 'rgba(10, 16, 28, 0.72)';
  ctx.fill();
  ctx.strokeStyle = 'rgba(56, 189, 248, 0.38)';
  ctx.lineWidth = 1.5;
  ctx.stroke();

  ctx.fillStyle = '#f8fafc';
  ctx.font = '700 19px system-ui, -apple-system, sans-serif';
  ctx.fillText(leftText, pad + 18, pillY + 26);
  ctx.fillStyle = '#38bdf8';
  ctx.font = '600 13px system-ui, -apple-system, sans-serif';
  ctx.fillText(leftSub, pad + 18, pillY + 44);

  // Bottom-right telemetry pill
  const speedText = `${formatSpeedValue(meta.speedKmh, meta.unitSystem, 1)} ${speedUnitLabel(meta.unitSystem).toLowerCase()}`;
  const statsText = `${Math.round(meta.powerW)} W  ·  ${speedText}  ·  ${formatDistance(meta.distanceM, meta.unitSystem, 2)}  ·  ${formatClock(meta.elapsedSec)}`;
  ctx.font = '700 18px ui-monospace, SFMono-Regular, Menlo, monospace';
  const rightPillW = ctx.measureText(statsText).width + 36;
  const rightPillX = outW - pad - rightPillW;

  drawRoundedRect(ctx, rightPillX, pillY, rightPillW, pillH, 14);
  ctx.fillStyle = 'rgba(10, 16, 28, 0.72)';
  ctx.fill();
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.18)';
  ctx.lineWidth = 1.5;
  ctx.stroke();

  ctx.fillStyle = '#f8fafc';
  ctx.fillText(statsText, rightPillX + 18, pillY + 34);

  return true;
}

export function composeRideScreenshotDataUrl(
  source: HTMLCanvasElement | HTMLVideoElement,
  meta: ComposeScreenshotMeta,
): string | null {
  if (typeof document === 'undefined') return null;

  const outW = 1280;
  const outH = 720;
  const canvas = document.createElement('canvas');
  canvas.width = outW;
  canvas.height = outH;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  if (!drawRideOverlayFrame(ctx, source, outW, outH, meta)) {
    return null;
  }

  try {
    return canvas.toDataURL('image/jpeg', 0.84);
  } catch {
    return null;
  }
}

export function downloadRideScreenshot(
  routeId: string,
  shot: RideScreenshot,
  index: number,
): void {
  if (typeof document === 'undefined') return;
  const a = document.createElement('a');
  a.href = shot.dataUrl;
  a.download = buildScreenshotFilename(routeId, shot, index);
  a.click();
}

export function downloadAllRideScreenshots(summary: RideSummary): void {
  const shots = summary.screenshots ?? [];
  shots.forEach((shot, index) => {
    setTimeout(() => {
      downloadRideScreenshot(summary.routeId, shot, index);
    }, index * 150);
  });
}
