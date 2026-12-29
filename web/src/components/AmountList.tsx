import type { ComponentProps, ReactNode } from "react";
import { cn } from "../lib/cn.ts";
import { formatCents } from "../lib/money.ts";

export function AmountList({ className, ...props }: ComponentProps<"dl">) {
  return <dl className={cn("space-y-1.5", className)} {...props} />;
}

type AmountRowProps = {
  label: ReactNode;
  cents: number;
  tone?: "normal" | "muted" | "strong" | "total";
};

const tones = {
  normal: "",
  muted: "text-muted-foreground",
  strong: "font-semibold",
  total: "text-xl font-semibold",
};

export function AmountRow({ label, cents, tone = "normal" }: AmountRowProps) {
  return (
    <div className={cn("flex items-baseline justify-between gap-4", tones[tone])}>
      <dt className="min-w-0 break-words">{label}</dt>
      <dd className="tabular-nums">{formatCents(cents)}</dd>
    </div>
  );
}
