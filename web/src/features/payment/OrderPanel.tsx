import { AmountList, AmountRow } from "../../components/AmountList.tsx";
import { ItemImage } from "../../components/ItemImage.tsx";
import { SidePanel } from "../../components/layout/SplitLayout.tsx";
import { Loading, Skeleton } from "../../components/Loading.tsx";
import { Button } from "../../components/ui/Button.tsx";
import { StatusBadge } from "../../components/ui/StatusBadge.tsx";
import { formatCents } from "../../lib/money.ts";
import { useItemImages, type Order } from "./payment-api.ts";
import type { CancelAction } from "./PaymentLayout.tsx";

type OrderPanelProps = { order?: Order; cancel?: CancelAction };

export function OrderPanel({ order, cancel }: OrderPanelProps) {
  if (!order) {
    return (
      <SidePanel title="Order">
        <Loading label="Loading order" className="space-y-4">
          {[0, 1, 2].map((row) => (
            <Skeleton key={row} className="mb-3.5 h-12" />
          ))}
        </Loading>
      </SidePanel>
    );
  }
  return (
    <SidePanel title={order.order_no} action={<StatusBadge tone="neutral">Unpaid</StatusBadge>}>
      <Lines order={order} />
      <div className="sticky -bottom-6 mt-auto -mb-6 bg-muted pt-3 pb-6">
        <Totals order={order} />
        {cancel && (
          <Button
            variant="outline"
            className="mt-4 w-full"
            busy={cancel.busy}
            disabled={cancel.disabled}
            onClick={cancel.run}
          >
            {cancel.busy ? "Cancelling…" : "Cancel and edit cart"}
          </Button>
        )}
      </div>
    </SidePanel>
  );
}

function Lines({ order }: { order: Order }) {
  const imageOf = useItemImages();
  return (
    <ul className="space-y-3.5">
      {order.lines.map((line) => (
        <li key={line.id} className="flex items-center gap-3">
          <ItemImage name={line.name} src={imageOf(line.item_id)} className="size-12" />
          <div className="min-w-0 flex-1">
            <p className="font-semibold wrap-anywhere">{line.name}</p>
            <p className="text-[15px] text-muted-foreground tabular-nums">
              {line.qty} × {formatCents(line.unit_price_cents)}
            </p>
          </div>
          <span className="tabular-nums">{formatCents(line.amount_cents)}</span>
        </li>
      ))}
    </ul>
  );
}

function Totals({ order: { totals } }: { order: Order }) {
  return (
    <>
      <AmountList>
        <AmountRow label="Subtotal" cents={totals.subtotal_cents} tone="muted" />
        {totals.discount_percent > 0 && (
          <AmountRow
            label={`Discount ${totals.discount_percent}%`}
            cents={-totals.discount_cents}
          />
        )}
        {totals.promo_code && <AmountRow label={totals.promo_code} cents={-totals.promo_cents} />}
      </AmountList>
      <div className="mt-2 flex items-center justify-between gap-4">
        <p className="text-lg font-semibold">Total</p>
        <p className="text-[44px] leading-none font-semibold tabular-nums">
          {formatCents(totals.total_cents)}
        </p>
      </div>
      {totals.gst_rate_bp !== null && (
        <p className="mt-1 text-right text-[15px] text-muted-foreground tabular-nums">
          Includes GST {formatCents(totals.gst_cents)}
        </p>
      )}
    </>
  );
}
