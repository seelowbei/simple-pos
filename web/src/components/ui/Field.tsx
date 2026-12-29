import { TriangleAlert } from "lucide-react";
import { useId, type ReactNode } from "react";
import { cn } from "../../lib/cn.ts";

type ControlProps = {
  id: string;
  "aria-describedby": string | undefined;
  "aria-invalid": true | undefined;
};

type FieldProps = {
  label: string;
  hint?: ReactNode;
  error?: string;
  className?: string;
  /** Spread the given props on the control, so the label, hint and error are linked to it. */
  children: (control: ControlProps) => ReactNode;
};

export function Field({ label, hint, error, className, children }: FieldProps) {
  const id = useId();
  const hintId = `${id}-hint`;
  const errorId = `${id}-error`;
  const describedBy = [error && errorId, hint && hintId].filter(Boolean).join(" ");

  return (
    <div className={cn("min-w-0", className)}>
      <label htmlFor={id} className="mb-1.5 block text-[15px] font-semibold">
        {label}
      </label>
      {children({
        id,
        "aria-describedby": describedBy || undefined,
        "aria-invalid": error ? true : undefined,
      })}
      {/* Always rendered: screen readers only announce changes inside an existing live region. */}
      <div id={errorId} aria-live="polite">
        {error && (
          <p className="mt-1.5 flex items-center gap-1.5 text-[15px] font-semibold text-problem-foreground">
            <TriangleAlert aria-hidden className="size-4 shrink-0" />
            {error}
          </p>
        )}
      </div>
      {hint && (
        <p id={hintId} className="mt-1.5 text-sm text-muted-foreground">
          {hint}
        </p>
      )}
    </div>
  );
}
