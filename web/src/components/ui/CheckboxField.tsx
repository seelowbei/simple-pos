import { useId, type ComponentProps, type ReactNode } from "react";

type CheckboxFieldProps = Omit<ComponentProps<"input">, "type" | "id"> & {
  label: string;
  hint?: ReactNode;
};

export function CheckboxField({ label, hint, className, ...props }: CheckboxFieldProps) {
  const id = useId();
  const hintId = `${id}-hint`;

  return (
    <div className={className}>
      <label htmlFor={id} className="flex min-h-11 items-center gap-3 font-semibold">
        <input
          type="checkbox"
          id={id}
          aria-describedby={hint ? hintId : undefined}
          className="size-6 shrink-0 accent-primary"
          {...props}
        />
        {label}
      </label>
      {hint && (
        <p id={hintId} className="-mt-1.5 pl-9 text-sm text-muted-foreground">
          {hint}
        </p>
      )}
    </div>
  );
}
