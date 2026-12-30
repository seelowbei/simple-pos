import { ShoppingBasket } from "lucide-react";
import { useRef } from "react";
import { AmountList, AmountRow } from "../../components/AmountList.tsx";
import { Skeleton } from "../../components/Loading.tsx";
import { QuantityStepper } from "../../components/QuantityStepper.tsx";
import { StateMessage } from "../../components/StateMessage.tsx";
import { Button } from "../../components/ui/Button.tsx";
import { Input } from "../../components/ui/controls.tsx";
import { Field } from "../../components/ui/Field.tsx";
import { Notice } from "../../components/ui/Notice.tsx";
import { ApiError } from "../../lib/api.ts";
import { cn } from "../../lib/cn.ts";
import { formatCents } from "../../lib/money.ts";
import { MAX_QUANTITY, setDiscount, setPromoCode, setQuantity } from "./cart.ts";
import type { Payment, Sale, SaleLine } from "./use-sale.ts";

type SaleProps = { sale: Sale; payment: Payment };

/** The lines, discount and promo code, with whatever is wrong shown above them. */
export function SaleDetails({ sale, payment, wide }: SaleProps & { wide: boolean }) {
  const details = useRef<HTMLDivElement>(null);
  const change = (itemId: string, quantity: number) => {
    setQuantity(itemId, quantity);
    if (quantity === 0) details.current?.focus();
  };

  return (
    <div
      ref={details}
      tabIndex={-1}
      inert={payment.paying}
      className={cn("flex flex-col outline-none", (wide || sale.lines.length === 0) && "flex-1")}
    >
      <SaleNotice sale={sale} payment={payment} />
      {sale.lines.length === 0 ? (
        <StateMessage
          icon={ShoppingBasket}
          title="No items yet"
          detail="Choose an item to start the sale."
        />
      ) : (
        <>
          <ul>
            {sale.lines.map((line) => (
              <Line key={line.itemId} line={line} wide={wide} onChange={change} />
            ))}
          </ul>
          <div className="mt-4 mb-5 grid grid-cols-2 items-start gap-3">
            <Field label="Discount %" error={sale.discountError}>
              {(control) => (
                <Input
                  {...control}
                  inputMode="numeric"
                  autoComplete="off"
                  maxLength={5}
                  value={sale.cart.discount}
                  onChange={(event) => setDiscount(event.target.value)}
                />
              )}
            </Field>
            <Field label="Promo code" error={sale.promoError}>
              {(control) => (
                <Input
                  {...control}
                  autoCapitalize="characters"
                  autoComplete="off"
                  spellCheck={false}
                  maxLength={20}
                  className="uppercase"
                  value={sale.cart.promoCode}
                  onChange={(event) => setPromoCode(event.target.value)}
                />
              )}
            </Field>
          </div>
        </>
      )}
    </div>
  );
}

function SaleNotice({ sale, payment }: SaleProps) {
  if (!sale.online) {
    return (
      <Notice tone="warning" alert className="mb-3">
        <strong className="font-semibold">You’re offline.</strong> Your sale is still here. You can
        take payment once you’re connected again.
      </Notice>
    );
  }
  if (sale.problemCount > 0) {
    return (
      <Notice tone="problem" className="mb-3">
        <strong className="font-semibold">
          This sale needs {sale.problemCount} {sale.problemCount === 1 ? "change" : "changes"}
        </strong>{" "}
        before you can take payment. {sale.saleProblem}
      </Notice>
    );
  }
  if (payment.error) {
    return (
      <Notice tone="problem" className="mb-3">
        <strong className="font-semibold">Payment didn’t start.</strong>{" "}
        {payErrorDetail(payment.error)}
      </Notice>
    );
  }
  return null;
}

function payErrorDetail(error: Error) {
  if (error instanceof ApiError && error.status >= 400 && error.status < 500) return error.message;
  return "Your sale is still here. Press Pay to try again.";
}

type LineProps = {
  line: SaleLine;
  wide: boolean;
  onChange: (itemId: string, quantity: number) => void;
};

function Line({ line, wide, onChange }: LineProps) {
  const { itemId, qty, unitPriceCents, amountCents, amountIsOld, unavailable } = line;
  const name = line.name ?? "item";
  return (
    <li className={cn("flex min-h-14 items-center border-b py-1.5", wide ? "gap-2" : "gap-3")}>
      <div className="min-w-0 flex-1">
        <p className={cn("font-semibold wrap-anywhere", !wide && "text-[17px]")}>
          {line.name ?? <Skeleton className="h-3.5 w-20" />}
        </p>
        {unavailable ? (
          <p className="text-[15px] font-semibold text-problem-foreground">No longer on sale</p>
        ) : (
          !wide &&
          unitPriceCents !== null && (
            <p className="text-[15px] text-muted-foreground tabular-nums">
              {formatCents(unitPriceCents)} each
            </p>
          )
        )}
      </div>
      {unavailable ? (
        <Button
          variant="outline"
          size="small"
          aria-label={`Remove ${name}`}
          onClick={() => onChange(itemId, 0)}
        >
          Remove
        </Button>
      ) : (
        <>
          <QuantityStepper
            itemName={name}
            value={qty}
            max={MAX_QUANTITY}
            variant={wide ? "plain" : "filled"}
            onChange={(value) => onChange(itemId, value)}
          />
          <span
            className={cn(
              "min-w-16 text-right tabular-nums",
              amountIsOld && "text-muted-foreground",
            )}
          >
            {amountCents === null ? (
              <Skeleton className="ml-auto h-3.5 w-12" />
            ) : (
              formatCents(amountCents)
            )}
          </span>
        </>
      )}
    </li>
  );
}

/** Subtotal and discounts. Empty while there is no total. */
export function SaleBreakdown({ sale: { totals, status } }: { sale: Sale }) {
  if (!totals) return null;
  const tone = status === "ready" ? "normal" : "muted";
  return (
    <AmountList>
      <AmountRow label="Subtotal" cents={totals.subtotal_cents} tone="muted" />
      {totals.discount_percent > 0 && (
        <AmountRow
          label={`Discount ${totals.discount_percent}%`}
          cents={-totals.discount_cents}
          tone={tone}
        />
      )}
      {totals.promo_code && (
        <AmountRow label={totals.promo_code} cents={-totals.promo_cents} tone={tone} />
      )}
    </AmountList>
  );
}

export function SaleTotal({ sale, payment }: SaleProps) {
  const { status, totals, online } = sale;
  const isEmpty = sale.lines.length === 0;
  const canPay = !isEmpty && online && status === "ready";
  return (
    <div className="space-y-3">
      {!isEmpty && <Total sale={sale} />}
      <Button
        size="large"
        className="w-full"
        disabled={!canPay}
        busy={payment.paying}
        onClick={payment.pay}
      >
        Pay{!isEmpty && status === "ready" && totals && ` ${formatCents(totals.total_cents)}`}
      </Button>
    </div>
  );
}

function Total({ sale: { status, totals, retry } }: { sale: Sale }) {
  if (status === "problems") {
    return <p className="text-muted-foreground">The total appears once these are fixed.</p>;
  }
  if (status === "offline") {
    return <p className="text-muted-foreground">The total appears once you’re connected again.</p>;
  }
  if (status === "failed") {
    return (
      <div className="flex items-center justify-between gap-3">
        <p role="alert" className="font-semibold text-problem-foreground">
          The total didn’t load.
        </p>
        <Button variant="outline" size="small" onClick={retry}>
          Try again
        </Button>
      </div>
    );
  }
  return (
    <div className="flex items-center justify-between gap-4" aria-busy={status === "updating"}>
      <div>
        <p className="text-lg font-semibold">Total</p>
        {totals && totals.gst_rate_bp !== null && (
          <p className="text-[15px] text-muted-foreground tabular-nums">
            Includes GST {formatCents(totals.gst_cents)}
          </p>
        )}
      </div>
      {totals ? (
        <p
          className={cn(
            "text-[44px] leading-none font-semibold tabular-nums",
            status === "updating" && "text-muted-foreground",
          )}
        >
          {formatCents(totals.total_cents)}
        </p>
      ) : (
        <Skeleton className="h-11 w-32" />
      )}
    </div>
  );
}
