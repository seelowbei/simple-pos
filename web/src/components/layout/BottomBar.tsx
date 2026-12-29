import type { ComponentProps } from "react";
import { cn } from "../../lib/cn.ts";

/** Keeps the main button in view at the bottom of a narrow screen. */
export function BottomBar({ className, ...props }: ComponentProps<"div">) {
  return (
    <div
      className={cn(
        "sticky bottom-0 shrink-0 border-t bg-background px-4 pt-3 pb-[max(1.5rem,env(safe-area-inset-bottom))]",
        className,
      )}
      {...props}
    />
  );
}
