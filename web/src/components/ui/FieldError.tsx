import { TriangleAlert } from "lucide-react";
import type { ReactNode } from "react";
import { cn } from "../../lib/cn.ts";

type FieldErrorProps = { className?: string; children: ReactNode };

/** The icon stays beside the first line when the text wraps. */
export function FieldError({ className, children }: FieldErrorProps) {
  return (
    <p
      className={cn(
        "flex items-start gap-1.5 text-[15px] font-semibold text-problem-foreground",
        className,
      )}
    >
      <TriangleAlert aria-hidden className="h-lh w-4 shrink-0" />
      <span className="min-w-0 wrap-anywhere">{children}</span>
    </p>
  );
}
