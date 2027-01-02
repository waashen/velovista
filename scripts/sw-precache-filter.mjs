const HEAVY_PRECACHE_CHUNK_RE =
  /^\/assets\/(three-vendor|ez-tree|ThreeRoadStage|terrainEngine|draco_|mp4-muxer|GLTFLoader|GLTFExporter|DRACOLoader|meshopt_decoder|SkeletonUtils|GarageModal|SettingsSummaryModal|ReportTrainerIssueModal|App-)/i;

/**
 * Excludes heavy 3D/GLB/WASM/cockpit bundles from the `/` Service Worker precache
 * so landing-page visitors never download megabytes of cockpit assets in the background.
 * @param {string} urlPath
 * @returns {boolean}
 */
export function shouldPrecacheForLanding(urlPath) {
  const normalized = urlPath.startsWith('/') ? urlPath : `/${urlPath}`;
  if (
    normalized.startsWith('/models/') ||
    normalized.startsWith('/images/styles/') ||
    normalized.startsWith('/images/routes/')
  ) {
    return false;
  }
  if (/\.(glb|gltf|wasm|map)$/i.test(normalized)) {
    return false;
  }
  if (HEAVY_PRECACHE_CHUNK_RE.test(normalized)) {
    return false;
  }
  return true;
}
