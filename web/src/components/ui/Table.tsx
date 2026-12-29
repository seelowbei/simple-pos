import type { ComponentProps } from "react";
import { cn } from "../../lib/cn.ts";

export function Table({ className, ...props }: ComponentProps<"table">) {
  return <table className={cn("w-full border-collapse text-left", className)} {...props} />;
}

export function TableHead({ className, ...props }: ComponentProps<"th">) {
  return (
    <th
      scope="col"
      className={cn(
        "border-b border-input px-3 py-2.5 text-sm font-semibold text-muted-foreground",
        className,
      )}
      {...props}
    />
  );
}

type TableRowProps = ComponentProps<"tr"> & { selected?: boolean };

export function TableRow({ selected = false, className, ...props }: TableRowProps) {
  return (
    <tr
      aria-current={selected || undefined}
      className={cn("border-b last:border-b-0", selected && "bg-muted", className)}
      {...props}
    />
  );
}

export function TableCell({ className, ...props }: ComponentProps<"td">) {
  return <td className={cn("px-3 py-2.5", className)} {...props} />;
}
