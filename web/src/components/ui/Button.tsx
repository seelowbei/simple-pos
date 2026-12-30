import type { VariantProps } from "class-variance-authority";
import type { ComponentProps } from "react";
import { cn } from "../../lib/cn.ts";
import { buttonVariants } from "./button-variants.ts";

type ButtonProps = ComponentProps<"button"> &
  VariantProps<typeof buttonVariants> & {
    /** Use for pending actions to block repeat clicks while retaining keyboard focus. */
    busy?: boolean;
  };

export function Button({
  variant,
  size,
  busy = false,
  type = "button",
  className,
  onClick,
  ...props
}: ButtonProps) {
  return (
    <button
      type={type}
      aria-busy={busy || undefined}
      aria-disabled={busy || undefined}
      className={cn(buttonVariants({ variant, size }), busy && "cursor-wait!", className)}
      onClick={busy ? (event) => event.preventDefault() : onClick}
      {...props}
    />
  );
}
