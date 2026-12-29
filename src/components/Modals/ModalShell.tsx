import type { ReactNode } from 'react';
import { X } from 'lucide-react';

interface ModalShellProps {
  open: boolean;
  title: ReactNode;
  subtitle?: ReactNode;
  onClose: () => void;
  panelClassName?: string;
  elevated?: boolean;
  children: ReactNode;
}

export function ModalShell({
  open,
  title,
  subtitle,
  onClose,
  panelClassName,
  elevated = false,
  children,
}: ModalShellProps) {
  if (!open) return null;

  const panelClass = panelClassName
    ? `modal-panel glass-card ${panelClassName}`
    : 'modal-panel glass-card';

  return (
    <div
      className={elevated ? 'modal-backdrop modal-backdrop-elevated' : 'modal-backdrop'}
      onClick={onClose}
    >
      <div
        className={panelClass}
        role="dialog"
        aria-modal="true"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="modal-header">
          {subtitle ? (
            <div>
              <h2>{title}</h2>
              <p className="modal-sub">{subtitle}</p>
            </div>
          ) : (
            <h2>{title}</h2>
          )}
          <button
            className="icon-btn"
            onClick={onClose}
            aria-label="Close modal"
          >
            <X size={20} />
          </button>
        </div>
        {children}
      </div>
    </div>
  );
}
