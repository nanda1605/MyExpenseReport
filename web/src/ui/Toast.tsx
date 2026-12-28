export interface ToastProps {
  message?: string;
  action?: { label: string; onClick(): void };
}

// Always on the page, so that screen readers announce what appears in it. The caller decides how
// long a message stays.
export function Toast({ message, action }: ToastProps) {
  return (
    <div role="status" className="pointer-events-none fixed inset-x-0 bottom-[calc(4rem+env(safe-area-inset-bottom))] z-10 flex justify-center px-4">
      {message && (
        <div className="pointer-events-auto flex items-center gap-3 rounded-lg bg-fg py-1 pl-4 pr-2 text-bg shadow-lg">
          <span className="py-2">{message}</span>
          {action && (
            <button type="button" onClick={action.onClick} className="min-h-11 rounded px-3 font-semibold underline">
              {action.label}
            </button>
          )}
        </div>
      )}
    </div>
  );
}
