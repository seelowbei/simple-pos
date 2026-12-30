import { Delete } from "lucide-react";
import { Button } from "../../components/ui/Button.tsx";
import { Input } from "../../components/ui/controls.tsx";
import { Field } from "../../components/ui/Field.tsx";
import { Notice } from "../../components/ui/Notice.tsx";
import { ApiError } from "../../lib/api.ts";
import { formatCents, parseCents } from "../../lib/money.ts";
import { useIsWide } from "../../lib/use-is-wide.ts";
import { cashError, keypadKeys, pressKeypad, quickAmounts, retype, toText } from "./cash.ts";
import { hasCode } from "./payment-api.ts";
import type { Payment } from "./use-payment.ts";

const FORM = "cash-payment";

type CashProps = {
  payment: Payment;
  total: number;
  received: string;
  online: boolean;
  onReceived: (received: string) => void;
};

export function CashBody({ payment, total, received, online, onReceived }: CashProps) {
  const wide = useIsWide();
  const { cash, blocked } = payment;
  const cents = parseCents(received);
  const canPay = isEnough(received, total) && online && !blocked;

  return (
    <form
      id={FORM}
      noValidate
      inert={cash.isPending}
      onSubmit={(event) => {
        event.preventDefault();
        if (canPay) cash.mutate(cents!);
      }}
      className="mt-4"
    >
      <div className="flex items-baseline justify-between gap-4">
        <span className="text-lg font-semibold">To pay</span>
        <span className="text-[30px] leading-none font-semibold tabular-nums">
          {formatCents(total)}
        </span>
      </div>
      <Field label="Cash received" error={cashError(received)} className="mt-4">
        {(control) => (
          <Input
            {...control}
            autoComplete="off"
            className="h-16 text-right text-[36px] font-semibold tabular-nums"
            {...(wide
              ? {
                  inputMode: "decimal",
                  value: received,
                  onChange: (event) => onReceived(event.target.value),
                }
              : {
                  inputMode: "none",
                  placeholder: "$0.00",
                  value: received && `$${received.replace("$", "")}`,
                  onChange: (event) => onReceived(retype(event.target.value, received)),
                })}
          />
        )}
      </Field>
      <div role="group" aria-label="Quick amounts" className="mt-3 flex gap-2">
        {[total, ...quickAmounts(total)].map((amount) => (
          <Button
            key={amount}
            variant={amount === cents ? "primary" : "outline"}
            aria-pressed={amount === cents}
            className="flex-1 px-2 tabular-nums"
            onClick={() => onReceived(toText(amount))}
          >
            {amount === total ? "Exact" : formatCents(amount).replace(/\.00$/, "")}
          </Button>
        ))}
      </div>
      {!wide && (
        <div role="group" aria-label="Keypad" className="mt-3 grid grid-cols-3 gap-2">
          {keypadKeys.map((name) => (
            <Button
              key={name}
              variant="muted"
              aria-label={name === "delete" ? "Delete last digit" : undefined}
              className="min-h-14 text-2xl"
              onClick={() => onReceived(pressKeypad(received, name))}
            >
              {name === "delete" ? <Delete aria-hidden /> : name}
            </Button>
          ))}
        </div>
      )}
      {cash.error && !cash.isPending && !hasCode(cash.error, "ORDER_NOT_PENDING") && (
        <Notice tone="problem" className="mt-4">
          {isRefusal(cash.error) ? (
            cash.error.message
          ) : (
            <>
              <strong className="font-semibold">We can’t tell if this was recorded.</strong> Press
              “Record cash payment” again. It won’t be recorded twice.
            </>
          )}
        </Notice>
      )}
    </form>
  );
}

export function CashActions({ payment, total, received, online }: Omit<CashProps, "onReceived">) {
  const { cash, blocked } = payment;
  const cents = cashError(received) ? null : parseCents(received);
  const short = cents !== null && cents < total;
  return (
    <>
      <div role="status" className="mb-3 flex items-center justify-between gap-4">
        <span className="text-lg font-semibold">{short ? "Still to pay" : "Change to give"}</span>
        <span className="text-[44px] leading-none font-semibold tabular-nums">
          {cents === null ? "–" : formatCents(Math.abs(cents - total))}
        </span>
      </div>
      <Button
        type="submit"
        form={FORM}
        size="large"
        className="w-full"
        busy={cash.isPending}
        disabled={!isEnough(received, total) || !online || (blocked && !cash.isPending)}
      >
        Record cash payment
      </Button>
    </>
  );
}

const isEnough = (received: string, total: number) =>
  !cashError(received) && (parseCents(received) ?? -1) >= total;

const isRefusal = (error: Error) =>
  error instanceof ApiError && error.status >= 400 && error.status < 500;
