import type { ComponentProps, ReactNode } from "react";
import { cn } from "../../lib/cn.ts";

/** Main area and side panel, each scrolling on its own. For wide screens. */
export function SplitLayout({ children, panel }: { children: ReactNode; panel: ReactNode }) {
  return (
    <div className="flex min-h-0 flex-1">
      <main className="min-w-0 flex-1 overflow-y-auto p-6">{children}</main>
      {panel}
    </div>
  );
}

type SidePanelProps = ComponentProps<"aside"> & { title: string; action?: ReactNode };

export function SidePanel({ title, action, className, children, ...props }: SidePanelProps) {
  return (
    <aside
      aria-label={title}
      className={cn("flex w-85 shrink-0 flex-col overflow-y-auto bg-muted p-6", className)}
      {...props}
    >
      <div className="mb-3 flex min-h-11 items-center justify-between gap-3">
        <h2 className="min-w-0 text-[22px] font-semibold break-words">{title}</h2>
        {action}
      </div>
      {children}
    </aside>
  );
}
