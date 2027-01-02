import { describe, expect, it } from 'vitest';
import {
  QUICK_TOUR_DISMISSED_KEY,
  QUICK_TOUR_STEPS,
  clampTourStepIndex,
  clearQuickTourDismissed,
  computeSpotlightRect,
  computeTourPopoverPosition,
  isQuickTourDismissed,
  persistQuickTourDismissed,
  shouldAutoStartQuickTour,
  type StorageLike,
  type TourRect,
} from '../services/quickTour';

function createMemoryStorage(initial: Record<string, string> = {}): StorageLike & {
  data: Map<string, string>;
} {
  const data = new Map<string, string>(Object.entries(initial));
  return {
    data,
    getItem: (key) => data.get(key) ?? null,
    setItem: (key, value) => {
      data.set(key, value);
    },
    removeItem: (key) => {
      data.delete(key);
    },
  };
}

function rectsOverlap(a: TourRect, b: TourRect): boolean {
  return (
    a.left < b.left + b.width &&
    a.left + a.width > b.left &&
    a.top < b.top + b.height &&
    a.top + a.height > b.top
  );
}

describe('quickTour persistence & gating', () => {
  it('auto-starts only for first-time idle users without modals or flythrough', () => {
    const empty = createMemoryStorage();
    expect(
      shouldAutoStartQuickTour({
        storage: empty,
        rideStarted: false,
        hasActiveModal: false,
        flythroughActive: false,
      }),
    ).toBe(true);

    expect(
      shouldAutoStartQuickTour({
        storage: empty,
        rideStarted: true,
        hasActiveModal: false,
      }),
    ).toBe(false);

    expect(
      shouldAutoStartQuickTour({
        storage: empty,
        rideStarted: false,
        hasActiveModal: true,
      }),
    ).toBe(false);

    expect(
      shouldAutoStartQuickTour({
        storage: empty,
        rideStarted: false,
        hasActiveModal: false,
        flythroughActive: true,
      }),
    ).toBe(false);
  });

  it('persists early turn-off and suppresses future auto-start', () => {
    const storage = createMemoryStorage();
    expect(isQuickTourDismissed(storage)).toBe(false);

    persistQuickTourDismissed(storage);
    expect(storage.data.get(QUICK_TOUR_DISMISSED_KEY)).toBe('1');
    expect(isQuickTourDismissed(storage)).toBe(true);

    expect(
      shouldAutoStartQuickTour({
        storage,
        rideStarted: false,
        hasActiveModal: false,
      }),
    ).toBe(false);
  });

  it('clears persisted dismissal when re-enabling the tour', () => {
    const storage = createMemoryStorage({ [QUICK_TOUR_DISMISSED_KEY]: '1' });
    expect(isQuickTourDismissed(storage)).toBe(true);

    clearQuickTourDismissed(storage);
    expect(isQuickTourDismissed(storage)).toBe(false);
    expect(
      shouldAutoStartQuickTour({
        storage,
        rideStarted: false,
        hasActiveModal: false,
      }),
    ).toBe(true);
  });

  it('handles missing or throwing storage gracefully', () => {
    const throwingStorage: StorageLike = {
      getItem: () => {
        throw new Error('blocked');
      },
      setItem: () => {
        throw new Error('quota');
      },
      removeItem: () => {
        throw new Error('blocked');
      },
    };
    expect(isQuickTourDismissed(null)).toBe(false);
    expect(isQuickTourDismissed(throwingStorage)).toBe(false);
    expect(() => persistQuickTourDismissed(throwingStorage)).not.toThrow();
    expect(() => persistQuickTourDismissed(null)).not.toThrow();
    expect(() => clearQuickTourDismissed(throwingStorage)).not.toThrow();
    expect(() => clearQuickTourDismissed(null)).not.toThrow();
  });
});

describe('quickTour step indexing', () => {
  it('defines 6 distinct cockpit steps and clamps out-of-range indices', () => {
    expect(QUICK_TOUR_STEPS).toHaveLength(6);
    const ids = new Set(QUICK_TOUR_STEPS.map((s) => s.id));
    expect(ids.size).toBe(6);

    expect(clampTourStepIndex(-3)).toBe(0);
    expect(clampTourStepIndex(2.8)).toBe(2);
    expect(clampTourStepIndex(99)).toBe(5);
    expect(clampTourStepIndex(Number.NaN)).toBe(0);
  });

  it('includes a dedicated rider-profile step reminding users to set weight and FTP', () => {
    const profileStep = QUICK_TOUR_STEPS.find((s) => s.id === 'rider-profile');
    expect(profileStep).toBeDefined();
    expect(profileStep?.selector).toBe('[data-tour="top-menu"]');
    expect(profileStep?.title).toMatch(/weight/i);
    expect(profileStep?.title).toMatch(/ftp/i);
    expect(profileStep?.description).toMatch(/weight/i);
    expect(profileStep?.description).toMatch(/ftp/i);
  });
});

describe('quickTour spotlight & popover geometry', () => {
  it('expands spotlight with padding and clamps inside viewport edges', () => {
    const rect = computeSpotlightRect(
      { top: 2, left: 10, width: 120, height: 36 },
      { width: 1280, height: 800 },
      6,
    );
    expect(rect).toEqual({
      top: 4,
      left: 4,
      width: 132,
      height: 40,
    });
  });

  it('places popover on desktop below top-bar, right of left-rail, and left of bike-computer without overlap', () => {
    const viewport = { width: 1280, height: 800 };
    const cardSize = { width: 344, height: 236 };

    const topBarBtn: TourRect = { top: 18, left: 520, width: 140, height: 36 };
    const bottomLayout = computeTourPopoverPosition({
      targetRect: topBarBtn,
      preferredPlacement: 'bottom',
      popoverSize: cardSize,
      viewport,
    });
    expect(bottomLayout.placement).toBe('bottom');
    expect(bottomLayout.top).toBeGreaterThanOrEqual(topBarBtn.top + topBarBtn.height);
    expect(rectsOverlap(topBarBtn, { ...bottomLayout, height: cardSize.height })).toBe(false);

    const leftRail: TourRect = { top: 430, left: 16, width: 256, height: 354 };
    const rightLayout = computeTourPopoverPosition({
      targetRect: leftRail,
      preferredPlacement: 'right',
      popoverSize: cardSize,
      viewport,
    });
    expect(rightLayout.placement).toBe('right');
    expect(rightLayout.left).toBeGreaterThanOrEqual(leftRail.left + leftRail.width);
    expect(rectsOverlap(leftRail, { ...rightLayout, height: cardSize.height })).toBe(false);

    const bikeComputer: TourRect = { top: 428, left: 908, width: 356, height: 356 };
    const leftLayout = computeTourPopoverPosition({
      targetRect: bikeComputer,
      preferredPlacement: 'left',
      popoverSize: cardSize,
      viewport,
    });
    expect(leftLayout.placement).toBe('left');
    expect(leftLayout.left + leftLayout.width).toBeLessThanOrEqual(bikeComputer.left);
    expect(rectsOverlap(bikeComputer, { ...leftLayout, height: cardSize.height })).toBe(false);
  });

  it('clamps right-edge targets inside viewport bounds on desktop', () => {
    const viewport = { width: 1280, height: 800 };
    const cardSize = { width: 344, height: 236 };
    const menuBtn: TourRect = { top: 18, left: 1180, width: 84, height: 36 };

    const layout = computeTourPopoverPosition({
      targetRect: menuBtn,
      preferredPlacement: 'bottom',
      popoverSize: cardSize,
      viewport,
    });
    expect(layout.placement).toBe('bottom');
    expect(layout.left + layout.width).toBeLessThanOrEqual(viewport.width - 16);
    expect(layout.left).toBeGreaterThanOrEqual(16);
  });

  it('falls back to top placement on narrow mobile viewport without overlapping bottom target', () => {
    const viewport = { width: 390, height: 844 };
    const cardSize = { width: 344, height: 236 };
    const mobileBottomCard: TourRect = { top: 520, left: 16, width: 358, height: 308 };

    const layout = computeTourPopoverPosition({
      targetRect: mobileBottomCard,
      preferredPlacement: 'left',
      popoverSize: cardSize,
      viewport,
    });
    expect(layout.placement).toBe('top');
    expect(layout.left).toBeGreaterThanOrEqual(16);
    expect(layout.left + layout.width).toBeLessThanOrEqual(viewport.width - 16);
    expect(layout.top + cardSize.height).toBeLessThanOrEqual(mobileBottomCard.top);
    expect(rectsOverlap(mobileBottomCard, { ...layout, height: cardSize.height })).toBe(false);
  });

  it('centers card when target rect is null', () => {
    const layout = computeTourPopoverPosition({
      targetRect: null,
      preferredPlacement: 'bottom',
      popoverSize: { width: 344, height: 236 },
      viewport: { width: 1280, height: 800 },
    });
    expect(layout.placement).toBe('center');
    expect(layout.left).toBe(468);
    expect(layout.top).toBe(282);
  });
});
