import { CircleAlert, CircleCheck, Info, X } from 'lucide-react';
import { Toast as RadixToast } from 'radix-ui';
import {
  createContext,
  useCallback,
  useContext,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { cn, focusRing } from '../lib/cn.js';

export type ToastTone = 'info' | 'success' | 'error';

export interface ToastOptions {
  title: string;
  description?: string;
  tone?: ToastTone;
  /** Auto-dismiss after this many ms (default 5 s). Errors stay 8 s. */
  duration?: number;
}

interface ToastItem extends Required<Pick<ToastOptions, 'title' | 'tone' | 'duration'>> {
  id: number;
  description?: string;
  open: boolean;
}

interface ToastApi {
  /** Shows a toast and returns its id. */
  show: (options: ToastOptions) => number;
  dismiss: (id: number) => void;
}

const ToastContext = createContext<ToastApi | null>(null);

const icons = {
  info: <Info className="text-info" />,
  success: <CircleCheck className="text-success" />,
  error: <CircleAlert className="text-accent" />,
} as const;

/** Maximum toasts on screen; older ones are removed first. */
const MAX_VISIBLE = 3;

export function ToastProvider({
  children,
  label = 'Notifications',
}: {
  children: ReactNode;
  label?: string;
}) {
  const [items, setItems] = useState<ToastItem[]>([]);
  const nextId = useRef(1);

  const dismiss = useCallback((id: number) => {
    setItems((current) => current.map((t) => (t.id === id ? { ...t, open: false } : t)));
  }, []);

  const remove = useCallback((id: number) => {
    setItems((current) => current.filter((t) => t.id !== id));
  }, []);

  const show = useCallback((options: ToastOptions) => {
    const id = nextId.current++;
    const tone = options.tone ?? 'info';
    const item: ToastItem = {
      id,
      title: options.title,
      tone,
      duration: options.duration ?? (tone === 'error' ? 8_000 : 5_000),
      open: true,
      ...(options.description === undefined ? {} : { description: options.description }),
    };
    setItems((current) => [...current, item].slice(-MAX_VISIBLE));
    return id;
  }, []);

  const api = useMemo(() => ({ show, dismiss }), [show, dismiss]);

  return (
    <ToastContext.Provider value={api}>
      <RadixToast.Provider swipeDirection="right" label={label}>
        {children}
        {items.map((item) => (
          <RadixToast.Root
            key={item.id}
            open={item.open}
            duration={item.duration}
            type={item.tone === 'error' ? 'foreground' : 'background'}
            onOpenChange={(open) => {
              if (!open) {
                dismiss(item.id);
                // Let the close animation finish before unmounting.
                setTimeout(() => {
                  remove(item.id);
                }, 200);
              }
            }}
            className="wa-glass flex items-start gap-3 rounded-md bg-surface-solid/95 p-3 shadow-pop [&_svg]:size-5"
          >
            <span aria-hidden="true" className="mt-0.5">
              {icons[item.tone]}
            </span>
            <div className="min-w-0 flex-1">
              <RadixToast.Title className="text-sm font-semibold text-fg-1">
                {item.title}
              </RadixToast.Title>
              {item.description === undefined ? null : (
                <RadixToast.Description className="mt-0.5 text-[13px] text-fg-2">
                  {item.description}
                </RadixToast.Description>
              )}
            </div>
            <RadixToast.Close
              aria-label="Dismiss notification"
              className={cn('rounded-sm p-0.5 text-fg-3 hover:text-fg-1 [&_svg]:size-4', focusRing)}
            >
              <X aria-hidden="true" />
            </RadixToast.Close>
          </RadixToast.Root>
        ))}
        <RadixToast.Viewport className="fixed bottom-4 right-4 z-50 flex w-[min(24rem,calc(100vw-2rem))] flex-col gap-2 outline-none" />
      </RadixToast.Provider>
    </ToastContext.Provider>
  );
}

export function useToast(): ToastApi {
  const api = useContext(ToastContext);
  if (api === null) throw new Error('useToast must be used inside <ToastProvider>');
  return api;
}
