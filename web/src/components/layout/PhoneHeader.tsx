import { ChevronLeft } from "lucide-react";
import type { ReactNode } from "react";

type PhoneHeaderProps = {
  title: string;
  /** Shows a back arrow, for screens opened from another one. */
  onBack?: () => void;
  /** The menu button, or a page action such as "Clear". */
  children?: ReactNode;
};

export function PhoneHeader({ title, onBack, children }: PhoneHeaderProps) {
  return (
    <header className="flex h-14.25 shrink-0 items-center gap-1 border-b border-nav-border bg-nav px-4 text-nav-foreground wide:hidden">
      {onBack && (
        <button
          type="button"
          aria-label="Back"
          onClick={onBack}
          className="-ml-3 flex size-11 shrink-0 items-center justify-center"
        >
          <ChevronLeft aria-hidden />
        </button>
      )}
      <h1 className="min-w-0 flex-1 truncate text-xl font-semibold">{title}</h1>
      {children}
    </header>
  );
}

type PhoneHeaderActionProps = { onClick: () => void; children: ReactNode };

export function PhoneHeaderAction({ onClick, children }: PhoneHeaderActionProps) {
  return (
    <button type="button" onClick={onClick} className="-mr-2 h-11 shrink-0 px-2 font-semibold">
      {children}
    </button>
  );
}
