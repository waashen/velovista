export interface RingBufferSlotPlanInput {
  firstSlot: number;
  lastSlot: number;
  count: number;
  legDistM: number;
  anchorZ: number;
  maxAnchorDriftM?: number;
}

export interface RingBufferSlotPlan {
  changed: boolean;
  rebaseAnchor: boolean;
  /** Inclusive slot index to start updating (no-op when `changed === false`). */
  startSlot: number;
  /** Exclusive slot index to stop updating (`startSlot <= slot < endSlot`). */
  endSlot: number;
}

export const DEFAULT_MAX_ANCHOR_DRIFT_M = 1500;

/**
 * Computes which world slots need updating inside a fixed-size scrolling ring buffer.
 * - Unchanged slot -> no-op.
 * - Initial fill, large jump (>= count), or Float32 drift (> maxAnchorDriftM) -> full rebase.
 * - Normal forward/backward scroll -> updates ONLY the newly entering slot(s).
 */
export function resolveRingBufferSlotUpdate(
  input: RingBufferSlotPlanInput,
): RingBufferSlotPlan {
  const {
    firstSlot,
    lastSlot,
    count,
    legDistM,
    anchorZ,
    maxAnchorDriftM = DEFAULT_MAX_ANCHOR_DRIFT_M,
  } = input;

  if (count <= 0) {
    return { changed: false, rebaseAnchor: false, startSlot: firstSlot, endSlot: firstSlot };
  }

  if (
    !Number.isFinite(lastSlot) ||
    Math.abs(firstSlot - lastSlot) >= count ||
    Math.abs(legDistM - anchorZ) > maxAnchorDriftM
  ) {
    return {
      changed: true,
      rebaseAnchor: true,
      startSlot: firstSlot,
      endSlot: firstSlot + count,
    };
  }

  const delta = firstSlot - lastSlot;
  if (delta === 0) {
    return { changed: false, rebaseAnchor: false, startSlot: firstSlot, endSlot: firstSlot };
  }

  if (delta > 0) {
    // Scrolled forward: only update the newly entering leading slot(s)
    return {
      changed: true,
      rebaseAnchor: false,
      startSlot: lastSlot + count,
      endSlot: firstSlot + count,
    };
  }

  // Scrolled backward: only update the newly entering trailing slot(s)
  return {
    changed: true,
    rebaseAnchor: false,
    startSlot: firstSlot,
    endSlot: lastSlot,
  };
}
