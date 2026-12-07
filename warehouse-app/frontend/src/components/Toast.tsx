import { createContext, useCallback, useContext, useRef, useState, type ReactNode } from 'react';
import { CircleCheck, CircleAlert, Info, X } from 'lucide-react';

// Small, non-blocking notifications at the top of the screen.
// They never push the page content around and disappear on their own.

type ToastType = 'success' | 'error' | 'info';
interface ToastAction { label: string; onClick: () => void; }
interface ToastItem { id: number; message: string; type: ToastType; action?: ToastAction; }

type ToastFn = (message: string, opts?: { type?: ToastType; action?: ToastAction; ms?: number }) => void;

const ToastContext = createContext<ToastFn>(() => {});

// Callers still prefix some messages with an emoji to signal the outcome;
// the icon now carries that, so strip it from the text.
const LEADING_MARK = /^(?:❌|✅|⏳|↩|⛔|🗑|📤|⚠️?|ℹ️?)\s*/u;

const ICON = { success: CircleCheck, error: CircleAlert, info: Info };
const TONE = {
  success: 'border-l-green-600 [&_.ic]:text-green-600',
  error:   'border-l-red-600 [&_.ic]:text-red-600',
  info:    'border-l-brand-500 [&_.ic]:text-brand-600',
};

export function ToastProvider({ children }: { children: ReactNode }) {
  const [items, setItems] = useState<ToastItem[]>([]);
  const nextId = useRef(1);

  const dismiss = (id: number) => setItems(list => list.filter(t => t.id !== id));

  const toast = useCallback<ToastFn>((message, opts = {}) => {
    const id = nextId.current++;
    const type = opts.type || (message.startsWith('❌') ? 'error' : 'success');
    const ms = opts.ms ?? (opts.action ? 6000 : type === 'error' ? 4500 : 2200);
    setItems(list => [...list.slice(-2), { id, message: message.replace(LEADING_MARK, ''), type, action: opts.action }]);
    window.setTimeout(() => dismiss(id), ms);
  }, []);

  return (
    <ToastContext.Provider value={toast}>
      {children}
      <div className="fixed inset-x-0 top-3 lg:top-4 lg:left-56 z-[80] flex flex-col items-center gap-2 px-3 pointer-events-none print:hidden pt-[env(safe-area-inset-top)]"
        aria-live="polite">
        {items.map(t => {
          const Icon = ICON[t.type];
          return (
            <div key={t.id} role={t.type === 'error' ? 'alert' : 'status'}
              className={`pointer-events-auto w-full max-w-md flex items-center gap-3 pl-3 pr-2 py-2.5 rounded-md bg-white border border-ink-200 border-l-4 shadow-pop text-sm text-ink-800 animate-[toastIn_.15s_ease-out] ${TONE[t.type]}`}>
              <Icon size={18} className="ic shrink-0" />
              <span className="flex-1 font-medium">{t.message}</span>
              {t.action && (
                <button onClick={() => { dismiss(t.id); t.action!.onClick(); }} className="btn btn-sm btn-secondary">
                  {t.action.label.replace(LEADING_MARK, '').replace(/^✍️\s*/u, '')}
                </button>
              )}
              <button onClick={() => dismiss(t.id)} aria-label="Dismiss" className="w-7 h-7 shrink-0 inline-flex items-center justify-center rounded text-ink-400 hover:text-ink-700 hover:bg-ink-100">
                <X size={15} />
              </button>
            </div>
          );
        })}
      </div>
    </ToastContext.Provider>
  );
}

export const useToast = () => useContext(ToastContext);
