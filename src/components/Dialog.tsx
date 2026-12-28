import { useEffect, useRef, type ReactNode } from "react";
import { X } from "lucide-react";

export function Dialog({
  title,
  close,
  children,
  busy = false,
}: {
  title: string;
  busy?: boolean;
  close: () => void;
  children: ReactNode;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const dialog = ref.current!;

    dialog.showModal();
    return () => dialog.close();
  }, []);
  useEffect(() => {
    ref.current?.setAttribute("closedby", busy ? "none" : "any");
  }, [busy]);
  return (
    <dialog
      aria-labelledby="dialog-title"
      ref={ref}
      onCancel={(event) => {
        if (busy) event.preventDefault();
      }}
      onClose={(event) => {
        if (!event.currentTarget.open) close();
      }}
    >
      <div className="dialog-content">
        <div className="flex items-center justify-between gap-2">
          <h2 id="dialog-title">{title}</h2>
          <button
            disabled={busy}
            aria-label="Close"
            className="icon-button"
            onClick={() => ref.current?.close()}
          >
            <X size={20} />
          </button>
        </div>
        {children}
      </div>
    </dialog>
  );
}
