import { Check } from "lucide-react";
import { Link } from "react-router";
import { AmountList, AmountRow } from "../../components/AmountList.tsx";
import { BottomBar } from "../../components/layout/BottomBar.tsx";
import { buttonVariants } from "../../components/ui/button-variants.ts";
import { cn } from "../../lib/cn.ts";
import { formatDateTime } from "../../lib/dates.ts";
import { formatCents } from "../../lib/money.ts";
import { refundLink } from "./order-link.ts";
import { canRefund, orderState, paymentMethodText } from "./order-text.ts";
import { OrderBadge } from "./OrderBadge.tsx";
import type { Order } from "./orders-api.ts";
import { PaymentWarnings } from "./PaymentWarnings.tsx";

type OrderDetailsProps = { order: Order; justRefundedCents: number | null };

export function OrderDetails({ order, justRefundedCents }: OrderDetailsProps) {
  const { totals, invoice } = order;
  const showGst = totals.gst_rate_bp !== null;

  return (
    <>
      <div className="flex-1 space-y-4 p-4 wide:p-0 wide:pb-6">
        {justRefundedCents !== null && (
          <p className="flex items-center gap-2.5 rounded-button bg-good px-3.5 py-3 font-semibold text-good-foreground">
            <Check aria-hidden strokeWidth={2.5} className="size-4 shrink-0" />
            Refunded {formatCents(justRefundedCents)} in cash
          </p>
        )}
        <PaymentWarnings warnings={order.payment_warnings} />
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0 text-muted-foreground">
            <p>{formatDateTime(order.created_at)}</p>
            {invoice && <p>{invoice.invoice_no}</p>}
            {order.payment_method && <p>{paymentMethodText[order.payment_method]}</p>}
            {order.sold_by && <p className="wrap-anywhere">Sold by {order.sold_by}</p>}
          </div>
          <OrderBadge
            state={orderState({
              status: order.status,
              refunded_cents: order.refunded_cents,
              total_cents: totals.total_cents,
            })}
          />
        </div>

        <ul aria-label="Items" className="space-y-2.5 border-t pt-4 wide:border-0 wide:pt-0">
          {order.lines.map((line) => (
            <li key={line.id} className="flex justify-between gap-4">
              <span className="min-w-0 wrap-anywhere">
                {line.qty} × {line.name}
                {line.refunded_qty > 0 && (
                  <span className="block text-[15px] text-muted-foreground">
                    {line.refunded_qty} refunded
                  </span>
                )}
              </span>
              <span className="tabular-nums">{formatCents(line.amount_cents)}</span>
            </li>
          ))}
        </ul>

        <AmountList className="border-t pt-4">
          <AmountRow label="Subtotal" cents={totals.subtotal_cents} tone="muted" />
          {totals.discount_percent > 0 && (
            <AmountRow
              label={`Discount ${totals.discount_percent}%`}
              cents={-totals.discount_cents}
            />
          )}
          {totals.promo_code && <AmountRow label={totals.promo_code} cents={-totals.promo_cents} />}
          <AmountRow label="Total" cents={totals.total_cents} tone="total" />
          {showGst && <AmountRow label="Includes GST" cents={totals.gst_cents} tone="muted" />}
        </AmountList>

        {order.cash_received_cents !== null && (
          <AmountList className="border-t pt-4">
            <AmountRow label="Cash received" cents={order.cash_received_cents} />
            {order.change_cents !== null && (
              <AmountRow label="Change given" cents={order.change_cents} />
            )}
          </AmountList>
        )}

        {order.refunds.length > 0 && <Refunds order={order} showGst={showGst} />}
      </div>
      <Actions order={order} />
    </>
  );
}

function Refunds({ order, showGst }: { order: Order; showGst: boolean }) {
  return (
    <section className="space-y-3 border-t pt-4">
      <h3 className="text-lg font-semibold">Refunds</h3>
      {order.refunds.map((refund) => (
        <div key={refund.id}>
          <AmountList className="space-y-0.5">
            <AmountRow
              label={formatDateTime(refund.created_at)}
              cents={-refund.amount_cents}
              tone="strong"
            />
            {showGst && <AmountRow label="Includes GST" cents={-refund.gst_cents} tone="muted" />}
          </AmountList>
          <p className="mt-0.5 text-[15px] wrap-anywhere text-muted-foreground">
            {refund.lines.map(({ qty, name }) => `${qty} × ${name}`).join(", ")}
          </p>
          <p className="text-[15px] wrap-anywhere text-muted-foreground">Reason: {refund.reason}</p>
        </div>
      ))}
      {order.refunds.length > 1 && (
        <AmountList>
          <AmountRow label="Total refunded" cents={-order.refunded_cents} tone="strong" />
        </AmountList>
      )}
    </section>
  );
}

function Actions({ order }: { order: Order }) {
  const { status, invoice } = order;
  if (status === "cancelled") return null;
  const outline = cn(buttonVariants({ variant: "outline" }), "flex-1 wide:flex-none");
  return (
    <BottomBar className="flex gap-3 wide:static wide:flex-col wide:gap-2.5 wide:border-0 wide:bg-transparent wide:p-0">
      {status === "pending" && (
        <Link
          to={`/pay/${encodeURIComponent(order.id)}`}
          className={cn(buttonVariants({ size: "large" }), "flex-1 wide:flex-none")}
        >
          Take payment
        </Link>
      )}
      {invoice && (
        <a href={invoice.url} target="_blank" rel="noreferrer" className={outline}>
          Open invoice
          <span className="sr-only"> in a new tab</span>
        </a>
      )}
      {canRefund(order) && (
        <Link to={refundLink(order.id)} className={outline}>
          Refund items
        </Link>
      )}
    </BottomBar>
  );
}
