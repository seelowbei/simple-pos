import { Minus, Plus } from "lucide-react";
import { cn } from "../lib/cn.ts";

type QuantityStepperProps = {
  itemName: string;
  value: number;
  onChange: (value: number) => void;
  min?: number;
  max?: number;
  /** `plain` has no background, for the side panel on wide screens. */
  variant?: "filled" | "plain";
  className?: string;
};

export function QuantityStepper({
  itemName,
  value,
  onChange,
  min = 0,
  max = Infinity,
  variant = "filled",
  className,
}: QuantityStepperProps) {
  const button = cn(
    "flex h-11 items-center justify-center rounded-field disabled:cursor-not-allowed disabled:text-muted-foreground disabled:opacity-50",
    variant === "filled" ? "w-11" : "w-8",
  );
  return (
    <div
      role="group"
      aria-label={`Quantity of ${itemName}`}
      className={cn(
        "inline-flex shrink-0 items-center rounded-field",
        variant === "filled" && "bg-muted",
        className,
      )}
    >
      <button
        type="button"
        aria-label={`Remove one ${itemName}`}
        className={button}
        disabled={value <= min}
        onClick={() => onChange(value - 1)}
      >
        <Minus aria-hidden className="size-4.5" />
      </button>
      <output
        className={cn(
          "text-center font-semibold tabular-nums",
          variant === "filled" ? "min-w-5.5" : "min-w-8",
        )}
      >
        {value}
      </output>
      <button
        type="button"
        aria-label={`Add one ${itemName}`}
        className={button}
        disabled={value >= max}
        onClick={() => onChange(value + 1)}
      >
        <Plus aria-hidden className="size-4.5" />
      </button>
    </div>
  );
}
