import { useRef, useState, type FormEvent } from "react";
import { flushSync } from "react-dom";
import { BottomBar } from "../../components/layout/BottomBar.tsx";
import { Skeleton } from "../../components/Loading.tsx";
import { QuantityStepper } from "../../components/QuantityStepper.tsx";
import { Button } from "../../components/ui/Button.tsx";
import { Input } from "../../components/ui/controls.tsx";
import { Field } from "../../components/ui/Field.tsx";
import { Notice } from "../../components/ui/Notice.tsx";
import { cn } from "../../lib/cn.ts";
import { formatCents } from "../../lib/money.ts";
import { adviceFor, isUncertain } from "./order-text.ts";
import {
  useRefund,
  useRefundQuote,
  type Order,
  type OrderLine,
  type RefundLine,
} from "./orders-api.ts";

const MAX_REASON = 200;

type RefundFormProps = { order: Order; onRefunded: (cents: number) => void };

export function RefundForm({ order, onRefunded }: RefundFormProps) {
  const [quantities, setQuantities] = useState<Record<string, number>>({});
  const [reason, setReason] = useState("");
  const [reasonError, setReasonError] = useState<string>();
  const reasonInput = useRef<HTMLInputElement>(null);
  const top = useRef<HTMLDivElement>(null);
  const refund = useRefund(order.id);

  const uncertain = isUncertain(refund.error);
  // The refund may be saved already. Changing it now could record a second one.
  const sent = refund.isPending || uncertain ? refund.variables : undefined;

  const chosen = order.lines
    .map((line) => ({ line_id: line.id, qty: Math.min(quantities[line.id] ?? 0, left(line)) }))
    .filter(({ qty }) => qty > 0);
  const lines: RefundLine[] = sent?.body.lines ?? chosen;
  const quote = useRefundQuote(order, chosen, !sent);
  const amounts = sent?.quote ?? quote.latest;
  const isCurrent = sent !== undefined || quote.isCurrent;
  const canSubmit = lines.length > 0 && isCurrent;

  const change = (lineId: string, quantity: number) => {
    refund.reset();
    setQuantities((current) => ({ ...current, [lineId]: quantity }));
  };

  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (refund.isPending || !canSubmit || !amounts) return;
    const text = reason.trim();
    if (!text) {
      flushSync(() => setReasonError("Enter a reason."));
      reasonInput.current?.focus();
      return;
    }
    const attempt = sent ?? {
      key: crypto.randomUUID(),
      body: { lines, reason: text, expected_cents: amounts.amount_cents },
      quote: amounts,
    };
    refund.mutate(attempt, {
      onSuccess: ({ amount_cents }) => onRefunded(amount_cents),
      onError: () => top.current?.scrollIntoView?.({ block: "nearest" }),
    });
  };

  return (
    <form noValidate onSubmit={submit} className="flex flex-1 flex-col">
      <div ref={top} className="flex-1 scroll-mt-20 space-y-4 p-4 pt-1 wide:p-0 wide:pb-6">
        {refund.error && (
          <Notice tone="problem" className="mt-3 wide:mt-0">
            {uncertain ? (
              <>
                <strong>We couldn’t confirm this refund.</strong> It may already be recorded. Press
                “Try again” to check. It won’t be recorded twice.
              </>
            ) : (
              <>
                <strong>Not refunded.</strong> {adviceFor(refund.error)}
              </>
            )}
          </Notice>
        )}
        <ul aria-label="Items to refund">
          {order.lines.map((line) => {
            const qty = lines.find(({ line_id }) => line_id === line.id)?.qty ?? 0;
            return (
              <li key={line.id} className="flex min-h-15.75 items-center gap-2 border-b py-2">
                <div className="min-w-0 flex-1">
                  <p className="font-semibold wrap-anywhere">{line.name}</p>
                  <p className="text-sm text-muted-foreground">
                    {line.qty} bought{line.refunded_qty > 0 && `, ${line.refunded_qty} refunded`}
                  </p>
                </div>
                <QuantityStepper
                  itemName={line.name}
                  value={qty}
                  min={sent ? qty : 0}
                  max={sent ? qty : left(line)}
                  onChange={(value) => change(line.id, value)}
                  className="wide:bg-transparent"
                />
                <LineAmount
                  cents={
                    qty === 0
                      ? 0
                      : amounts?.lines.find(({ line_id }) => line_id === line.id)?.amount_cents
                  }
                  isOld={qty > 0 && !isCurrent}
                  failed={quote.error !== null}
                />
              </li>
            );
          })}
        </ul>
        <p className="text-[15px] text-muted-foreground">
          Amounts are what the customer paid after discounts.
        </p>
        <Field label="Reason" error={reasonError}>
          {(control) => (
            <Input
              {...control}
              ref={reasonInput}
              autoComplete="off"
              maxLength={MAX_REASON}
              disabled={sent !== undefined}
              value={reason}
              onChange={(event) => {
                setReason(event.target.value);
                setReasonError(undefined);
              }}
            />
          )}
        </Field>
        <Notice tone="warning">Refunds are in cash and can’t be changed or deleted.</Notice>
      </div>

      <BottomBar className="space-y-3 wide:static wide:border-0 wide:bg-transparent wide:p-0">
        {quote.error ? (
          <div className="flex items-center justify-between gap-3">
            <p role="alert" className="text-problem-foreground">
              <strong>The refund amount didn’t load.</strong> {adviceFor(quote.error)}
            </p>
            <Button variant="outline" size="small" onClick={quote.retry}>
              Try again
            </Button>
          </div>
        ) : (
          <div className="flex items-center justify-between gap-4" aria-busy={!isCurrent}>
            <div>
              <p className="text-lg font-semibold">Refund</p>
              {lines.length > 0 && amounts && order.totals.gst_rate_bp !== null && (
                <p className="text-[15px] text-muted-foreground tabular-nums">
                  Includes GST {formatCents(amounts.gst_cents)}
                </p>
              )}
            </div>
            {lines.length === 0 || amounts ? (
              <p
                className={cn(
                  "text-[44px] leading-none font-semibold tabular-nums",
                  !canSubmit && "text-muted-foreground",
                )}
              >
                {formatCents(lines.length === 0 || !amounts ? 0 : amounts.amount_cents)}
              </p>
            ) : (
              <Skeleton className="h-11 w-32" />
            )}
          </div>
        )}
        <Button
          type="submit"
          size="large"
          className="w-full"
          disabled={!canSubmit}
          busy={refund.isPending}
        >
          {buttonText()}
        </Button>
      </BottomBar>
    </form>
  );

  function buttonText() {
    if (refund.isPending) return "Refunding…";
    if (uncertain) return "Try again";
    if (canSubmit && amounts) return `Refund ${formatCents(amounts.amount_cents)} in cash`;
    return "Refund in cash";
  }
}

const left = (line: OrderLine) => line.qty - line.refunded_qty;

type LineAmountProps = { cents: number | undefined; isOld: boolean; failed: boolean };

function LineAmount({ cents, isOld, failed }: LineAmountProps) {
  return (
    <span className={cn("min-w-14 text-right tabular-nums", isOld && "text-muted-foreground")}>
      {cents !== undefined
        ? formatCents(cents)
        : !failed && <Skeleton className="ml-auto h-3.5 w-12" />}
    </span>
  );
}
