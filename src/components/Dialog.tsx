import { useEffect, useRef, type ReactNode } from "react";
import { X } from "lucide-react";

export function Dialog({
  title,
  close,
  children,
}: {
  title: string;
  close: () => void;
  children: ReactNode;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const dialog = ref.current!;
    dialog.setAttribute("closedby", "any");
    dialog.showModal();
    return () => dialog.close();
  }, []);
  return (
    <dialog
      aria-labelledby="dialog-title"
      ref={ref}
      onClose={(event) => {
        if (!event.currentTarget.open) close();
      }}
    >
      <div className="dialog-content">
        <div className="flex items-center justify-between gap-2">
          <h2 id="dialog-title">{title}</h2>
          <button aria-label="Close" className="icon-button" onClick={() => ref.current?.close()}>
            <X size={20} />
          </button>
        </div>
        {children}
      </div>
    </dialog>
  );
}
