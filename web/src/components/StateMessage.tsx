import { TriangleAlert, type LucideIcon } from "lucide-react";
import type { ReactNode } from "react";
import { cn } from "../lib/cn.ts";

const tones = {
  neutral: "bg-foreground/7 text-foreground",
  warning: "bg-warning text-warning-foreground",
  problem: "bg-problem text-problem-foreground",
};

type StateMessageProps = {
  title: string;
  detail?: ReactNode;
  /** Buttons or links, main one first. */
  action?: ReactNode;
  /** Use `h1` when the message is the whole page. */
  heading?: "h1" | "h2" | "h3";
  /** Interrupts screen readers. On by default for warnings and problems; set it for a neutral error, such as an expired QR. */
  alert?: boolean;
  className?: string;
} & ({ tone?: "neutral"; icon: LucideIcon } | { tone: "warning" | "problem"; icon?: LucideIcon });

/** An empty or error message, centred where the missing content would be. */
export function StateMessage({
  title,
  detail,
  action,
  heading: Heading = "h2",
  tone = "neutral",
  icon: Icon = TriangleAlert,
  alert = tone !== "neutral",
  className,
}: StateMessageProps) {
  return (
    <div
      className={cn(
        "flex flex-1 flex-col items-center justify-center py-10 text-center",
        className,
      )}
    >
      <span
        aria-hidden
        className={cn("flex size-18 items-center justify-center rounded-full", tones[tone])}
      >
        <Icon className="size-8" />
      </span>
      <div role={alert ? "alert" : "status"} className="mt-4 max-w-full">
        <Heading className="text-2xl leading-tight font-semibold text-balance wrap-anywhere">
          {title}
        </Heading>
        {detail && (
          <p className="mx-auto mt-2.5 max-w-80 text-[17px] leading-snug text-balance text-muted-foreground">
            {detail}
          </p>
        )}
      </div>
      {action && <div className="mt-5 flex flex-col gap-3 *:min-w-55">{action}</div>}
    </div>
  );
}
