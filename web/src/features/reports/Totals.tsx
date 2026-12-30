import { formatCents } from "../../lib/money.ts";
import type { SalesReport } from "./use-report.ts";

export function Totals({ report }: { report: SalesReport }) {
  const others = [
    { label: "Gross sales", cents: report.gross_sales_cents },
    { label: "Discounts", cents: -report.discounts_cents },
    { label: "Refunds", cents: -report.refunds_cents },
  ];
  return (
    <dl className="tabular-nums wide:flex wide:flex-wrap wide:items-end wide:gap-x-10 wide:gap-y-3">
      <div className="mb-3 wide:mb-0">
        <dt className="text-muted-foreground">Net sales</dt>
        <dd className="text-5xl leading-tight font-semibold wrap-anywhere">
          {formatCents(report.net_sales_cents)}
        </dd>
      </div>
      {others.map(({ label, cents }) => (
        <div key={label} className="flex justify-between gap-4 py-1 wide:block">
          <dt className="wide:text-muted-foreground">{label}</dt>
          <dd className="wide:text-[26px] wide:leading-tight wide:font-semibold">
            {formatCents(cents)}
          </dd>
        </div>
      ))}
    </dl>
  );
}
