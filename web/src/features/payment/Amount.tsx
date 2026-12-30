import { formatCents } from "../../lib/money.ts";
import type { Order } from "./payment-api.ts";

export function Amount({ order: { lines, totals } }: { order: Order }) {
  const count = lines.reduce((sum, line) => sum + line.qty, 0);
  return (
    <div className="mt-6 text-center wide:mt-4">
      <p className="text-[50px] leading-none font-semibold tabular-nums wide:text-[58px]">
        {formatCents(totals.total_cents)}
      </p>
      <p className="mt-2 text-[15px] text-muted-foreground tabular-nums wide:hidden">
        {count} {count === 1 ? "item" : "items"}
        {totals.gst_rate_bp !== null && `, includes GST ${formatCents(totals.gst_cents)}`}
      </p>
    </div>
  );
}
