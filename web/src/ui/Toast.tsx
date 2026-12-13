import { create } from 'zustand';

type ToastState = { text: string | null; say: (t: string) => void; clear: () => void };
let timer: ReturnType<typeof setTimeout> | undefined;

export const useToast = create<ToastState>((set) => ({
  text: null,
  say: (text) => {
    clearTimeout(timer);
    set({ text });
    timer = setTimeout(() => set({ text: null }), 3200);
  },
  clear: () => set({ text: null }),
}));

export function Toasts() {
  const text = useToast((s) => s.text);
  if (!text) return null;
  return (
    <div role="status" className="pointer-events-none fixed inset-x-0 bottom-28 md:bottom-8 flex justify-center px-4" style={{ zIndex: 50 }}>
      <p className="m-0 max-w-sm rounded-2xl border-[1.5px] border-ink bg-ink px-4 py-3 text-center text-[15px] font-semibold text-paper shadow-[3px_3px_0_var(--color-mustard)]" style={{ animation: 'nm-fade .15s' }}>
        {text}
      </p>
    </div>
  );
}
