/** Notifications discrètes en bas de l'écran, avec une action facultative. */
import { createContext, useCallback, useContext, useState, type ReactNode } from 'react';
import { X } from 'lucide-react';

interface ToastAction {
  label: string;
  onClick: () => void | Promise<void>;
}

interface Toast {
  id: number;
  message: string;
  tone: 'default' | 'error';
  action?: ToastAction;
}

interface ToastOptions {
  action?: ToastAction;
  tone?: Toast['tone'];
  /** Durée en millisecondes (plus longue quand il y a une action). */
  duration?: number;
}

const ToastContext = createContext<(message: string, options?: ToastOptions) => void>(() => {});

let nextId = 1;

export function ToastProvider({ children }: { children: ReactNode }) {
  const [toasts, setToasts] = useState<Toast[]>([]);
  const dismiss = useCallback((id: number) => setToasts((list) => list.filter((t) => t.id !== id)), []);

  const show = useCallback(
    (message: string, options: ToastOptions = {}) => {
      const id = nextId++;
      setToasts((list) => [...list.slice(-2), { id, message, tone: options.tone ?? 'default', action: options.action }]);
      setTimeout(() => dismiss(id), options.duration ?? (options.action ? 9000 : 3500));
    },
    [dismiss],
  );

  return (
    <ToastContext.Provider value={show}>
      {children}
      <div className="pointer-events-none fixed bottom-6 left-1/2 z-50 flex -translate-x-1/2 flex-col items-center gap-2">
        {toasts.map((t) => (
          <div
            key={t.id}
            role="status"
            className={`animate-toast pointer-events-auto flex items-center gap-3 rounded-full py-2.5 pr-2.5 pl-5 text-[13px] shadow-2xl ${
              t.tone === 'error' ? 'bg-danger text-white' : 'bg-fg text-canvas'
            }`}
          >
            <span>{t.message}</span>
            {t.action && (
              <button
                className="rounded-full bg-accent px-3 py-1 font-medium text-white hover:opacity-90"
                onClick={async () => {
                  dismiss(t.id);
                  await t.action!.onClick();
                }}
              >
                {t.action.label}
              </button>
            )}
            <button aria-label="Fermer" className="rounded-full p-1 opacity-60 hover:opacity-100" onClick={() => dismiss(t.id)}>
              <X size={14} />
            </button>
          </div>
        ))}
      </div>
    </ToastContext.Provider>
  );
}

export function useToast() {
  return useContext(ToastContext);
}
