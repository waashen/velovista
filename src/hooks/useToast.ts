import { useCallback, useEffect, useRef, useState } from 'react';
import type { RideToast } from '../types/ui';

export function useToast() {
  const [toast, setToast] = useState<RideToast | null>(null);
  const toastTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const showToast = useCallback(
    (title: string, subtitle: string, type: RideToast['type'] = 'info') => {
      setToast({ title, subtitle, type });
      if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
      toastTimerRef.current = setTimeout(() => {
        toastTimerRef.current = null;
        setToast(null);
      }, 4200);
    },
    [],
  );

  useEffect(() => {
    return () => {
      if (toastTimerRef.current) {
        clearTimeout(toastTimerRef.current);
        toastTimerRef.current = null;
      }
    };
  }, []);

  return { toast, showToast };
}
