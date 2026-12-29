import type { ReactNode } from "react";

export function Banner({ children }: { children: ReactNode }) {
  return (
    <div className="bg-warning px-4 py-1.5 text-center text-sm font-semibold text-warning-foreground">
      {children}
    </div>
  );
}
