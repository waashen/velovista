import type { RideSummary, RouteDefinition } from '../../types/ride';
import { degToSemicircles, exportRideToFit, fitCrc16 } from './fitExporter';
import {
  type NormalizedRideExportInput,
  type NormalizedRideSample,
  normalizeRideExportInput,
  resolveSampleGps,
} from './sampleNormalizer';
import { exportRideToTcx } from './tcxExporter';

export interface ActivityExporterDescriptor {
  id: string;
  label: string;
  extension: string;
  mimeType: string;
  primary?: boolean;
  exportRide: (summary: RideSummary, route?: RouteDefinition) => Uint8Array | string;
}

export const ACTIVITY_EXPORTERS: ActivityExporterDescriptor[] = [
  {
    id: 'fit',
    label: '.FIT (Virtual Ride)',
    extension: 'fit',
    mimeType: 'application/octet-stream',
    primary: true,
    exportRide: (summary, route) => exportRideToFit(summary, route),
  },
  {
    id: 'tcx',
    label: '.TCX (GPS)',
    extension: 'tcx',
    mimeType: 'application/vnd.garmin.tcx+xml',
    exportRide: (summary, route) => exportRideToTcx(summary, route),
  },
];

export function downloadActivityExport(
  exporterId: string,
  summary: RideSummary,
  routes?: RouteDefinition[],
): void {
  const exporter =
    ACTIVITY_EXPORTERS.find((e) => e.id === exporterId) ?? ACTIVITY_EXPORTERS[0];
  const matchedRoute = routes?.find((r) => r.id === summary.routeId);
  const payload = exporter.exportRide(summary, matchedRoute);
  const part: BlobPart =
    typeof payload === 'string'
      ? payload
      : payload.byteOffset === 0 && payload.byteLength === payload.buffer.byteLength
        ? (payload.buffer as ArrayBuffer)
        : (payload.slice().buffer as ArrayBuffer);
  const blob = new Blob([part], { type: exporter.mimeType });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `velotorq-${summary.routeId}-${summary.startedAtIso.slice(0, 10)}.${exporter.extension}`;
  a.click();
  URL.revokeObjectURL(url);
}

export {
  exportRideToFit,
  fitCrc16,
  degToSemicircles,
  exportRideToTcx,
  resolveSampleGps,
  normalizeRideExportInput,
  type NormalizedRideExportInput,
  type NormalizedRideSample,
};

export {
  STRAVA_API_SETTINGS_URL,
  STRAVA_AUTHORIZE_URL,
  STRAVA_MANUAL_UPLOAD_URL,
  STRAVA_OAUTH_STATE_KEY,
  STRAVA_SESSION_KEY,
  STRAVA_UPLOADS_URL,
  STRAVA_WORKER_ORIGIN,
  VELOTORQ_APP_URL,
  buildStravaActivityDescription,
  buildStravaAuthorizeUrl,
  checkStravaProxyHealth,
  clearStravaSession,
  createOAuthState,
  deauthorizeStrava,
  ensureValidStravaSession,
  exchangeStravaCode,
  formatStravaAthleteName,
  getStravaActivityEditUrl,
  getStravaActivityUrl,
  hasStravaWriteScope,
  isStravaAuthRevokedError,
  isStravaConfigured,
  isTrustedStravaProxyUrl,
  loadStravaSession,
  normalizeProxyUrl,
  openManualStravaUpload,
  parseStravaCallbackFromSearch,
  refreshStravaToken,
  resolveStravaConfig,
  saveStravaSession,
  StravaAuthRevokedError,
  uploadRideToStrava,
  verifyAndConsumeOAuthState,
  type StravaAthlete,
  type StravaCallbackParams,
  type StravaConfig,
  type StravaProxyHealth,
  type StravaSession,
  type StravaUploadPhase,
  type StravaUploadProgress,
  type StravaUploadResult,
} from './stravaClient';
