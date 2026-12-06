import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import s from './Toast.module.css';

/** An optional button on a toast, e.g. "Undo" after deleting a chat. */
export interface ToastAction {
  label: string;
  onClick: () => void;
}

type ShowToast = (message: string, action?: ToastAction) => void;

const ToastContext = createContext<ShowToast | null>(null);

const DURATION_MS = 2600;
/** A toast with a button stays longer, so there's time to tap it. */
const ACTION_DURATION_MS = 5000;

/** Ink toast. One message at a time; a new one replaces the old. */
export function ToastProvider({ children }: { children: ReactNode }) {
  const [toast, setToast] = useState<{ message: string; action?: ToastAction } | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

  const show = useCallback<ShowToast>((message, action) => {
    setToast({ message, action });
    clearTimeout(timer.current);
    timer.current = setTimeout(() => setToast(null), action ? ACTION_DURATION_MS : DURATION_MS);
  }, []);

  useEffect(() => () => clearTimeout(timer.current), []);
  const value = useMemo(() => show, [show]);

  return (
    <ToastContext.Provider value={value}>
      {children}
      <div className={s.region} role="status" aria-live="polite">
        {toast && (
          <div className={s.toast}>
            {toast.message}
            {toast.action && (
              <button
                type="button"
                className={s.action}
                onClick={() => {
                  clearTimeout(timer.current);
                  setToast(null);
                  toast.action?.onClick();
                }}
              >
                {toast.action.label}
              </button>
            )}
          </div>
        )}
      </div>
    </ToastContext.Provider>
  );
}

export function useToast(): ShowToast {
  const ctx = useContext(ToastContext);
  if (!ctx) throw new Error('useToast must be used inside <ToastProvider>');
  return ctx;
}
