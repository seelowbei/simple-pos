import { Check, Clock, TriangleAlert, X, type LucideIcon } from "lucide-react";
import type { ReactNode } from "react";
import { cn } from "../../lib/cn.ts";

const tones = {
  good: { classes: "bg-good text-good-foreground", icon: Check },
  warning: { classes: "bg-warning text-warning-foreground", icon: TriangleAlert },
  problem: { classes: "bg-problem text-problem-foreground", icon: X },
  neutral: { classes: "bg-border text-foreground", icon: Clock },
} satisfies Record<string, { classes: string; icon: LucideIcon }>;

type StatusBadgeProps = {
  tone: keyof typeof tones;
  /** Replaces the tone's usual icon. There is always one, so colour is never the only sign. */
  icon?: LucideIcon;
  size?: "small" | "large";
  className?: string;
  children: ReactNode;
};

export function StatusBadge({ tone, icon, size = "small", className, children }: StatusBadgeProps) {
  const Icon = icon ?? tones[tone].icon;
  return (
    <span
      className={cn(
        "inline-flex shrink-0 items-center font-semibold whitespace-nowrap",
        size === "small"
          ? "min-h-6.5 gap-1.5 rounded-lg px-2 text-sm [&_svg]:size-3.5"
          : "min-h-12 gap-2.5 rounded-field px-4.5 text-xl [&_svg]:size-5",
        tones[tone].classes,
        className,
      )}
    >
      <Icon aria-hidden strokeWidth={2.5} />
      {children}
    </span>
  );
}
