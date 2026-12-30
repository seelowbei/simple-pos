import { useEffect, useState, type ReactNode } from "react";
import { cn } from "../lib/cn.ts";
import { TableCell, TableRow } from "./ui/Table.tsx";

type LoadingProps = {
  label?: string;
  className?: string;
  /** Keep skeletons unfocusable because this region is hidden from screen readers. */
  children: ReactNode;
};

export function Loading({ label = "Loading", className, children }: LoadingProps) {
  const [announced, setAnnounced] = useState(false);

  // Filled in late: screen readers only announce changes inside an existing live region.
  useEffect(() => {
    const timer = setTimeout(() => setAnnounced(true), 100);
    return () => clearTimeout(timer);
  }, []);

  return (
    <div className={cn("relative", className)}>
      <div role="status" className="sr-only">
        {announced && label}
      </div>
      <div aria-hidden>{children}</div>
    </div>
  );
}

export function Skeleton({ className }: { className?: string }) {
  return (
    <span className={cn("block rounded-field bg-border motion-safe:animate-pulse", className)} />
  );
}

type SkeletonListProps = { rows?: number; image?: boolean };

export function SkeletonList({ rows = 8, image = false }: SkeletonListProps) {
  return Array.from({ length: rows }, (_, row) => (
    <div key={row} className="flex min-h-17 items-center gap-3 border-b py-2">
      {image && <Skeleton className="size-13 shrink-0" />}
      <div className="min-w-0 flex-1 space-y-2">
        <Skeleton className="h-3.5 w-3/5" />
        <Skeleton className="h-3 w-1/3" />
      </div>
      <Skeleton className="size-11 shrink-0" />
    </div>
  ));
}

type SkeletonTableRowsProps = { rows?: number; columns: number };

export function SkeletonTableRows({ rows = 8, columns }: SkeletonTableRowsProps) {
  return Array.from({ length: rows }, (_, row) => (
    <TableRow key={row}>
      {Array.from({ length: columns }, (_, column) => (
        <TableCell key={column}>
          <Skeleton className="h-3.5 w-3/5" />
        </TableCell>
      ))}
    </TableRow>
  ));
}
