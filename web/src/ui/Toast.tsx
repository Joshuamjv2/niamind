import { create } from 'zustand';

/** A short note at the bottom; it can carry one action ("Post") for a moment. */
type Action = { label: string; run: () => void };
type ToastState = {
  text: string | null;
  action: Action | null;
  say: (t: string, action?: Action) => void;
  clear: () => void;
};
let timer: ReturnType<typeof setTimeout> | undefined;

export const useToast = create<ToastState>((set) => ({
  text: null,
  action: null,
  say: (text, action) => {
    clearTimeout(timer);
    set({ text, action: action ?? null });
    // a note with something to do stays a little longer
    timer = setTimeout(() => set({ text: null, action: null }), action ? 6000 : 3200);
  },
  clear: () => set({ text: null, action: null }),
}));

export function Toasts() {
  const { text, action, clear } = useToast();
  if (!text) return null;
  return (
    <div
      role="status"
      className="pointer-events-none fixed inset-x-0 bottom-28 md:bottom-8 flex justify-center px-4"
      style={{ zIndex: 50 }}
    >
      <p
        className="m-0 flex max-w-sm items-center gap-3 rounded-2xl border-[1.5px] border-ink bg-ink px-4 py-3 text-center text-[15px] font-semibold text-paper shadow-[3px_3px_0_var(--color-mustard)]"
        style={{ animation: 'nm-fade .15s' }}
      >
        <span className="min-w-0 flex-1">{text}</span>
        {action ? (
          <button
            type="button"
            onClick={() => {
              clear();
              action.run();
            }}
            className="pointer-events-auto min-h-9 flex-none bg-transparent px-1 font-bold text-mustard"
          >
            {action.label}
          </button>
        ) : null}
      </p>
    </div>
  );
}
