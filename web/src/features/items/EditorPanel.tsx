import { X } from "lucide-react";
import { useEffect, useRef, type ReactNode } from "react";
import { PhoneHeader } from "../../components/layout/PhoneHeader.tsx";
import { Button } from "../../components/ui/Button.tsx";

type EditorPanelProps = { title: string; onClose: () => void; children: ReactNode };

/** The side panel on wide screens, and a screen of its own on narrow ones. */
export function EditorPanel({ title, onClose, children }: EditorPanelProps) {
  const panel = useRef<HTMLElement>(null);

  useEffect(() => {
    document.documentElement.scrollTop = 0;
    panel.current?.focus();
  }, []);

  return (
    <aside
      ref={panel}
      tabIndex={-1}
      aria-label={title}
      className="flex min-w-0 flex-1 flex-col outline-none wide:w-85 wide:flex-none wide:overflow-y-auto wide:bg-muted wide:p-6"
    >
      <PhoneHeader title={title} onBack={onClose} />
      <div className="mb-3 hidden min-h-11 items-center justify-between gap-3 wide:flex">
        <h2 className="min-w-0 text-[22px] font-semibold">{title}</h2>
        <Button
          variant="ghost"
          size="icon"
          aria-label="Close"
          className="-mr-2.5"
          onClick={onClose}
        >
          <X aria-hidden />
        </Button>
      </div>
      {children}
    </aside>
  );
}
