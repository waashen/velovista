export const QUICK_TOUR_DISMISSED_KEY = 'velotorq.quick_tour_dismissed.v1';

export type TourPlacement = 'bottom' | 'top' | 'left' | 'right';
export type TourResolvedPlacement = TourPlacement | 'center';

export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem?(key: string): void;
}

export interface TourRect {
  top: number;
  left: number;
  width: number;
  height: number;
}

export interface TourSize {
  width: number;
  height: number;
}

export interface TourPopoverLayout {
  top: number;
  left: number;
  width: number;
  placement: TourResolvedPlacement;
}

export interface QuickTourStep {
  id: string;
  selector: string;
  fallbackSelector?: string;
  preferredPlacement: TourPlacement;
  title: string;
  description: string;
  shortcutHint: string;
}

export const QUICK_TOUR_STEPS: readonly QuickTourStep[] = [
  {
    id: 'pair-trainer',
    selector: '[data-tour="pair-trainer"]',
    fallbackSelector: '[data-tour="top-menu"]',
    preferredPlacement: 'bottom',
    title: 'Pair a Trainer or Ride Desk Sim',
    description:
      'Connect any Bluetooth FTMS smart trainer and heart-rate strap, or start cruising right away with the built-in Desk Simulator.',
    shortcutHint: 'Zero hardware required to try',
  },
  {
    id: 'rider-profile',
    selector: '[data-tour="top-menu"]',
    preferredPlacement: 'bottom',
    title: 'Set Your Rider Weight & FTP',
    description:
      'Open Menu → Settings & History to set your weight and Functional Threshold Power (FTP) so climbing physics (W/kg), power zones, and ERG workout targets match you.',
    shortcutHint: 'Menu → Settings & History',
  },
  {
    id: 'route-video',
    selector: '[data-tour="route-video"]',
    fallbackSelector: '[data-tour="top-menu"]',
    preferredPlacement: 'bottom',
    title: 'Choose Route & Playback Mode',
    description:
      'Pick a curated climb with Overview & Profile cards or upload a custom .GPX, then ride in the 3D scenic world, YouTube, or a local MP4.',
    shortcutHint: '3D World · YouTube · Local MP4',
  },
  {
    id: 'garage',
    selector: '[data-tour="garage"]',
    fallbackSelector: '[data-tour="top-menu"]',
    preferredPlacement: 'bottom',
    title: 'Customize in the 3D Garage',
    description:
      'Swap aero or climbing frames, deep-section wheelsets, kits, and male or female rider avatars with live cycling biomechanics.',
    shortcutHint: 'Shortcut: G',
  },
  {
    id: 'resistance-rail',
    selector: '[data-tour="resistance-rail"]',
    fallbackSelector: '[data-tour="workouts"]',
    preferredPlacement: 'right',
    title: '24-Speed SIM Shifting & ERG Workouts',
    description:
      'Toggle between road-grade virtual gears (SIM) and automatic target watts (ERG), or load a structured interval session from Workouts.',
    shortcutHint: 'Shortcuts: M mode · ↑/↓ shift',
  },
  {
    id: 'bike-computer',
    selector: '[data-tour="bike-computer"]',
    preferredPlacement: 'left',
    title: 'Live Bike Computer & Start Ride',
    description:
      'Swipe between DATA, GPS MAP, and Ghost PACER pages. Hit Start Ride (or Space) when ready—you can replay this tour anytime from Menu.',
    shortcutHint: 'Shortcuts: Space ride · ? help',
  },
];

export function isQuickTourDismissed(storage?: StorageLike | null): boolean {
  if (!storage) return false;
  try {
    return storage.getItem(QUICK_TOUR_DISMISSED_KEY) === '1';
  } catch {
    return false;
  }
}

export function persistQuickTourDismissed(storage?: StorageLike | null): void {
  if (!storage) return;
  try {
    storage.setItem(QUICK_TOUR_DISMISSED_KEY, '1');
  } catch {
    // Ignore quota or restricted storage errors.
  }
}

export function clearQuickTourDismissed(storage?: StorageLike | null): void {
  if (!storage) return;
  try {
    storage.removeItem?.(QUICK_TOUR_DISMISSED_KEY);
  } catch {
    // Ignore quota or restricted storage errors.
  }
}

export function shouldAutoStartQuickTour(opts: {
  storage?: StorageLike | null;
  rideStarted: boolean;
  hasActiveModal: boolean;
  flythroughActive?: boolean;
}): boolean {
  if (opts.rideStarted || opts.hasActiveModal || opts.flythroughActive) return false;
  return !isQuickTourDismissed(opts.storage);
}

export function clampTourStepIndex(
  index: number,
  totalSteps: number = QUICK_TOUR_STEPS.length,
): number {
  if (totalSteps <= 0) return 0;
  if (!Number.isFinite(index)) return 0;
  return Math.max(0, Math.min(totalSteps - 1, Math.trunc(index)));
}

function clamp(value: number, min: number, max: number): number {
  if (max < min) return min;
  return Math.max(min, Math.min(max, value));
}

export function computeSpotlightRect(
  targetRect: TourRect,
  viewport: TourSize,
  padding = 6,
): TourRect {
  const edge = 4;
  const maxRight = Math.max(edge, viewport.width - edge);
  const maxBottom = Math.max(edge, viewport.height - edge);

  const left = clamp(targetRect.left - padding, edge, maxRight);
  const top = clamp(targetRect.top - padding, edge, maxBottom);
  const right = clamp(targetRect.left + targetRect.width + padding, left, maxRight);
  const bottom = clamp(targetRect.top + targetRect.height + padding, top, maxBottom);

  return {
    top,
    left,
    width: Math.max(0, right - left),
    height: Math.max(0, bottom - top),
  };
}

const PLACEMENT_ORDER: Record<TourPlacement, readonly TourPlacement[]> = {
  bottom: ['bottom', 'top', 'left', 'right'],
  top: ['top', 'bottom', 'left', 'right'],
  right: ['right', 'left', 'top', 'bottom'],
  left: ['left', 'right', 'top', 'bottom'],
};

export function computeTourPopoverPosition(opts: {
  targetRect: TourRect | null;
  preferredPlacement: TourPlacement;
  popoverSize: TourSize;
  viewport: TourSize;
  margin?: number;
  gap?: number;
}): TourPopoverLayout {
  const margin = opts.margin ?? 16;
  const gap = opts.gap ?? 14;
  const maxCardWidth = Math.max(256, opts.viewport.width - margin * 2);
  const width = Math.min(opts.popoverSize.width, maxCardWidth);
  const height = Math.min(
    opts.popoverSize.height,
    Math.max(120, opts.viewport.height - margin * 2),
  );

  const maxLeft = Math.max(margin, opts.viewport.width - margin - width);
  const maxTop = Math.max(margin, opts.viewport.height - margin - height);

  const target = opts.targetRect;
  if (!target || target.width <= 0 || target.height <= 0) {
    return {
      left: clamp(Math.round((opts.viewport.width - width) / 2), margin, maxLeft),
      top: clamp(Math.round((opts.viewport.height - height) / 2), margin, maxTop),
      width,
      placement: 'center',
    };
  }

  const targetRight = target.left + target.width;
  const targetBottom = target.top + target.height;
  const targetCenterX = target.left + target.width / 2;
  const targetCenterY = target.top + target.height / 2;

  const fits = (placement: TourPlacement): boolean => {
    if (placement === 'bottom') {
      return targetBottom + gap + height <= opts.viewport.height - margin;
    }
    if (placement === 'top') {
      return target.top - gap - height >= margin;
    }
    if (placement === 'right') {
      return targetRight + gap + width <= opts.viewport.width - margin;
    }
    return target.left - gap - width >= margin;
  };

  const placeAt = (placement: TourPlacement): TourPopoverLayout => {
    if (placement === 'bottom') {
      return {
        top: clamp(Math.round(targetBottom + gap), margin, maxTop),
        left: clamp(Math.round(targetCenterX - width / 2), margin, maxLeft),
        width,
        placement,
      };
    }
    if (placement === 'top') {
      return {
        top: clamp(Math.round(target.top - gap - height), margin, maxTop),
        left: clamp(Math.round(targetCenterX - width / 2), margin, maxLeft),
        width,
        placement,
      };
    }
    if (placement === 'right') {
      return {
        top: clamp(Math.round(targetCenterY - height / 2), margin, maxTop),
        left: clamp(Math.round(targetRight + gap), margin, maxLeft),
        width,
        placement,
      };
    }
    return {
      top: clamp(Math.round(targetCenterY - height / 2), margin, maxTop),
      left: clamp(Math.round(target.left - gap - width), margin, maxLeft),
      width,
      placement,
    };
  };

  const candidates = PLACEMENT_ORDER[opts.preferredPlacement];
  for (const placement of candidates) {
    if (fits(placement)) return placeAt(placement);
  }

  // Target spans nearly the full viewport; pick whichever vertical edge leaves more room.
  const spaceBelow = opts.viewport.height - targetBottom;
  const spaceAbove = target.top;
  if (spaceBelow >= spaceAbove) {
    return {
      top: maxTop,
      left: clamp(Math.round(targetCenterX - width / 2), margin, maxLeft),
      width,
      placement: 'bottom',
    };
  }
  return {
    top: margin,
    left: clamp(Math.round(targetCenterX - width / 2), margin, maxLeft),
    width,
    placement: 'top',
  };
}
