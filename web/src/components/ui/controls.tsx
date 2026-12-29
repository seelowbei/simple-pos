import { ChevronDown } from "lucide-react";
import type { ComponentProps } from "react";
import { cn } from "../../lib/cn.ts";

const control =
  "h-12 w-full min-w-0 rounded-field border border-input bg-background px-3.5 text-base text-foreground placeholder:text-muted-foreground placeholder:opacity-100 focus-visible:outline-offset-0 disabled:bg-muted disabled:text-muted-foreground aria-invalid:border-problem-foreground aria-invalid:inset-ring aria-invalid:inset-ring-problem-foreground";

export function Input({ className, ...props }: ComponentProps<"input">) {
  return <input className={cn(control, className)} {...props} />;
}

export function Select({ className, ...props }: ComponentProps<"select">) {
  return (
    <div className="relative">
      <select className={cn(control, "appearance-none pr-10", className)} {...props} />
      <ChevronDown
        aria-hidden
        className="pointer-events-none absolute top-1/2 right-3 size-5 -translate-y-1/2"
      />
    </div>
  );
}
