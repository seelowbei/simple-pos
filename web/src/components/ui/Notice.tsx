import { TriangleAlert, X } from "lucide-react";
import type { ReactNode } from "react";
import { cn } from "../../lib/cn.ts";

type NoticeProps = {
  tone: "warning" | "problem";
  /** Interrupts screen readers. On by default for problems; set it for a warning that is an error, such as being offline. */
  alert?: boolean;
  className?: string;
  children: ReactNode;
};

export function Notice({ tone, alert = tone === "problem", className, children }: NoticeProps) {
  const Icon = tone === "problem" ? X : TriangleAlert;
  return (
    <div
      role={alert ? "alert" : "status"}
      className={cn(
        "flex gap-2.5 rounded-button px-3.5 py-3 leading-snug",
        tone === "problem"
          ? "bg-problem text-problem-foreground"
          : "bg-warning text-warning-foreground",
        className,
      )}
    >
      <Icon aria-hidden strokeWidth={2.5} className="mt-0.75 size-4 shrink-0" />
      <div className="min-w-0">{children}</div>
    </div>
  );
}
