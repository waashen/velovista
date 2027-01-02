import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { ChevronLeft, ChevronRight, X } from 'lucide-react';
import {
  computeSpotlightRect,
  computeTourPopoverPosition,
  type QuickTourStep,
  type TourRect,
  type TourSize,
} from '../../services/quickTour';

export interface QuickTourOverlayProps {
  open: boolean;
  step: QuickTourStep;
  stepIndex: number;
  totalSteps: number;
  onNext: () => void;
  onPrev: () => void;
  onGoToStep: (index: number) => void;
  onDismiss: () => void;
  riderProfileSummary?: string;
  onOpenRiderProfile?: () => void;
}

const DEFAULT_CARD_SIZE: TourSize = { width: 344, height: 236 };

function queryVisibleRect(selector?: string): TourRect | null {
  if (!selector || typeof document === 'undefined') return null;
  const el = document.querySelector(selector);
  if (!el) return null;
  const rect = el.getBoundingClientRect();
  if (rect.width <= 0 || rect.height <= 0) return null;
  return {
    top: rect.top,
    left: rect.left,
    width: rect.width,
    height: rect.height,
  };
}

export function QuickTourOverlay({
  open,
  step,
  stepIndex,
  totalSteps,
  onNext,
  onPrev,
  onGoToStep,
  onDismiss,
  riderProfileSummary,
  onOpenRiderProfile,
}: QuickTourOverlayProps) {
  const cardRef = useRef<HTMLElement>(null);
  const [targetRect, setTargetRect] = useState<TourRect | null>(null);
  const [viewport, setViewport] = useState<TourSize>(() => ({
    width: typeof window !== 'undefined' ? window.innerWidth : 1280,
    height: typeof window !== 'undefined' ? window.innerHeight : 800,
  }));
  const [cardSize, setCardSize] = useState<TourSize>(DEFAULT_CARD_SIZE);

  const measure = useCallback(() => {
    if (typeof window === 'undefined') return;
    setViewport({ width: window.innerWidth, height: window.innerHeight });
    const primary = queryVisibleRect(step.selector);
    const resolved = primary ?? queryVisibleRect(step.fallbackSelector);
    setTargetRect(resolved);
  }, [step.selector, step.fallbackSelector]);

  useLayoutEffect(() => {
    if (!open) {
      setTargetRect(null);
      return;
    }
    measure();
    const rafId = window.requestAnimationFrame(measure);
    window.addEventListener('resize', measure);
    window.addEventListener('scroll', measure, true);

    let targetObserver: ResizeObserver | null = null;
    if (typeof ResizeObserver !== 'undefined') {
      const targetEl =
        document.querySelector(step.selector) ??
        (step.fallbackSelector ? document.querySelector(step.fallbackSelector) : null);
      if (targetEl) {
        targetObserver = new ResizeObserver(measure);
        targetObserver.observe(targetEl);
      }
    }

    return () => {
      window.cancelAnimationFrame(rafId);
      window.removeEventListener('resize', measure);
      window.removeEventListener('scroll', measure, true);
      targetObserver?.disconnect();
    };
  }, [open, measure, step.selector, step.fallbackSelector]);

  useEffect(() => {
    if (!open || !cardRef.current || typeof ResizeObserver === 'undefined') return;
    const node = cardRef.current;
    const updateSize = () => {
      const rect = node.getBoundingClientRect();
      if (rect.width > 0 && rect.height > 0) {
        setCardSize((prev) =>
          Math.abs(prev.width - rect.width) < 1 && Math.abs(prev.height - rect.height) < 1
            ? prev
            : { width: Math.ceil(rect.width), height: Math.ceil(rect.height) },
        );
      }
    };
    updateSize();
    const observer = new ResizeObserver(updateSize);
    observer.observe(node);
    return () => observer.disconnect();
  }, [open, step.id]);

  const spotlightRect = useMemo(
    () => (targetRect ? computeSpotlightRect(targetRect, viewport, 6) : null),
    [targetRect, viewport],
  );

  const layout = useMemo(
    () =>
      computeTourPopoverPosition({
        targetRect: spotlightRect,
        preferredPlacement: step.preferredPlacement,
        popoverSize: cardSize,
        viewport,
      }),
    [spotlightRect, step.preferredPlacement, cardSize, viewport],
  );

  if (!open) return null;

  const isFirst = stepIndex <= 0;
  const isLast = stepIndex >= totalSteps - 1;

  return (
    <>
      {spotlightRect ? (
        <div
          className="quick-tour-spotlight"
          aria-hidden="true"
          style={{
            top: spotlightRect.top,
            left: spotlightRect.left,
            width: spotlightRect.width,
            height: spotlightRect.height,
          }}
        />
      ) : (
        <div className="quick-tour-backdrop-fallback" aria-hidden="true" />
      )}

      <section
        ref={cardRef}
        className="quick-tour-card glass-card"
        role="dialog"
        aria-modal="false"
        aria-label="Cockpit quick tour"
        data-placement={layout.placement}
        data-step-id={step.id}
        style={{
          top: layout.top,
          left: layout.left,
          width: layout.width,
        }}
      >
        <div className="quick-tour-header">
          <span className="quick-tour-badge mono">
            QUICK TOUR · {stepIndex + 1} / {totalSteps}
          </span>
          <button
            type="button"
            className="quick-tour-close-btn"
            onClick={onDismiss}
            aria-label="Turn off tour"
            title="Turn off tour [Esc]"
          >
            <X size={15} />
          </button>
        </div>

        <h2 className="quick-tour-title">{step.title}</h2>
        <p className="quick-tour-desc">{step.description}</p>

        {step.id === 'rider-profile' && (riderProfileSummary || onOpenRiderProfile) ? (
          <div className="quick-tour-profile-row">
            <div className="quick-tour-hint mono">
              {riderProfileSummary ? `Current: ${riderProfileSummary}` : step.shortcutHint}
            </div>
            {onOpenRiderProfile && (
              <button
                type="button"
                className="btn btn-outline btn-sm quick-tour-action-btn"
                onClick={onOpenRiderProfile}
              >
                Open Rider Profile
              </button>
            )}
          </div>
        ) : (
          <div className="quick-tour-hint mono">{step.shortcutHint}</div>
        )}

        <div className="quick-tour-dots" role="tablist" aria-label="Tour steps">
          {Array.from({ length: totalSteps }, (_, idx) => (
            <button
              key={idx}
              type="button"
              role="tab"
              aria-selected={idx === stepIndex}
              aria-label={`Go to tour step ${idx + 1}`}
              className={`quick-tour-dot ${idx === stepIndex ? 'active' : ''}`}
              onClick={() => onGoToStep(idx)}
            />
          ))}
        </div>

        <div className="quick-tour-footer">
          {!isLast ? (
            <button
              type="button"
              className="btn btn-outline btn-sm quick-tour-skip-btn"
              onClick={onDismiss}
            >
              Turn Off Tour
            </button>
          ) : (
            <span aria-hidden="true" />
          )}

          <div className="quick-tour-nav-group">
            {!isFirst && (
              <button
                type="button"
                className="btn btn-outline btn-sm"
                onClick={onPrev}
              >
                <ChevronLeft size={14} /> Back
              </button>
            )}
            <button
              type="button"
              className="btn btn-primary btn-sm"
              onClick={isLast ? onDismiss : onNext}
            >
              {isLast ? 'Finish Tour' : 'Next'}
              {!isLast && <ChevronRight size={14} />}
            </button>
          </div>
        </div>
      </section>
    </>
  );
}
