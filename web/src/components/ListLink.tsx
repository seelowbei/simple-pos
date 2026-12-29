import { ChevronRight } from "lucide-react";
import type { ReactNode } from "react";
import { Link, type LinkProps } from "react-router";

type ListLinkProps = {
  to: LinkProps["to"];
  title: string;
  image?: ReactNode;
  badge?: ReactNode;
  detail?: ReactNode;
  value: ReactNode;
};

/** A row that opens its own screen, used in place of a table on narrow screens. */
export function ListLink({ to, title, image, badge, detail, value }: ListLinkProps) {
  return (
    <Link to={to} className="flex min-h-17 items-center gap-3 border-b py-2.5">
      {image}
      <span className="min-w-0 flex-1">
        <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
          <span className="min-w-0 text-[17px] font-semibold break-words">{title}</span>
          {badge}
        </span>
        {detail && <span className="block text-[15px] text-muted-foreground">{detail}</span>}
      </span>
      <span className="text-[17px] tabular-nums">{value}</span>
      <ChevronRight aria-hidden className="size-5 shrink-0 text-muted-foreground" />
    </Link>
  );
}
