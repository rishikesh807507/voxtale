import { createContext, useCallback, useContext, useState } from 'react';
import { CheckCircle2, AlertCircle, Info, X } from 'lucide-react';

type ToastKind = 'success' | 'error' | 'info';

interface ToastItem {
  id: number;
  kind: ToastKind;
  message: string;
}

interface ToastCtx {
  show: (message: string, kind?: ToastKind) => void;
}

const Context = createContext<ToastCtx>({ show: () => {} });

export function useToast() {
  return useContext(Context);
}

export function ToastProvider({ children }: { children: React.ReactNode }) {
  const [items, setItems] = useState<ToastItem[]>([]);

  const show = useCallback((message: string, kind: ToastKind = 'info') => {
    const id = Date.now() + Math.floor(Math.random() * 1000);
    setItems((prev) => [...prev.slice(-3), { id, kind, message }]);
    setTimeout(() => {
      setItems((prev) => prev.filter((item) => item.id !== id));
    }, 3800);
  }, []);

  const dismiss = (id: number) => setItems((prev) => prev.filter((item) => item.id !== id));

  return (
    <Context.Provider value={{ show }}>
      {children}
      <div className="fixed top-4 right-4 z-[90] flex flex-col gap-2 max-w-[90vw] sm:max-w-sm pointer-events-none">
        {items.map((t) => (
          <div
            key={t.id}
            className="pointer-events-auto flex items-start gap-2.5 px-3.5 py-3 rounded-xl border border-[#E5E6E2] dark:border-[#2B332D] bg-white dark:bg-[#191E1B] shadow-soft text-sm text-[#111312] dark:text-[#F2F4F2]"
          >
            {t.kind === 'success' && <CheckCircle2 className="w-4 h-4 text-[#1E6B47] dark:text-[#6FA98E] shrink-0 mt-0.5" />}
            {t.kind === 'error' && <AlertCircle className="w-4 h-4 text-[#B9382C] dark:text-[#F29A9A] shrink-0 mt-0.5" />}
            {t.kind === 'info' && <Info className="w-4 h-4 text-[#4B524E] dark:text-[#A5AEA8] shrink-0 mt-0.5" />}
            <span className="leading-snug flex-1">{t.message}</span>
            <button
              type="button"
              onClick={() => dismiss(t.id)}
              className="text-[#8A908C] hover:text-[#111312] dark:hover:text-white transition-colors"
              aria-label="Dismiss notification"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        ))}
      </div>
    </Context.Provider>
  );
}
