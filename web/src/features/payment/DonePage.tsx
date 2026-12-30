import { useQuery } from "@tanstack/react-query";
import { Check, Clock, Search, X } from "lucide-react";
import { useState } from "react";
import { Link, useParams } from "react-router";
import { BottomBar } from "../../components/layout/BottomBar.tsx";
import { PhoneMenuHeader } from "../../components/layout/PhoneMenuHeader.tsx";
import { Loading, Skeleton } from "../../components/Loading.tsx";
import { QrCode } from "../../components/QrCode.tsx";
import { StateMessage } from "../../components/StateMessage.tsx";
import { buttonVariants } from "../../components/ui/button-variants.ts";
import { Button } from "../../components/ui/Button.tsx";
import { cn } from "../../lib/cn.ts";
import { formatCents } from "../../lib/money.ts";
import { doneOrderQuery, isMissing, type Order } from "./payment-api.ts";

export default function DonePage() {
  const id = useParams().orderId!;
  const { data: order, error, refetch } = useQuery(doneOrderQuery(id));

  return (
    <>
      <PhoneMenuHeader />
      <main className="mx-auto flex w-full flex-1 flex-col p-4 wide:overflow-y-auto wide:p-6">
        <div className="mx-auto flex w-full max-w-105 flex-1 flex-col wide:justify-center">
          <DoneContent order={order} error={error} onRetry={() => void refetch()} />
          <div className="mt-6 hidden wide:block">
            <NewSale />
          </div>
        </div>
      </main>
      <BottomBar className="wide:hidden">
        <NewSale />
      </BottomBar>
    </>
  );
}

const NewSale = () => (
  <Link to="/pos" className={cn(buttonVariants({ size: "large" }), "w-full")}>
    New sale
  </Link>
);

type DoneContentProps = { order?: Order; error: Error | null; onRetry: () => void };

function DoneContent({ order, error, onRetry }: DoneContentProps) {
  if (isMissing(error)) {
    return (
      <StateMessage
        heading="h1"
        alert
        icon={Search}
        title="We can’t find that order"
        detail="The link may be wrong, or the demo shop may have been reset."
      />
    );
  }
  if (order?.status === "paid") return <PaidOrder key={order.id} order={order} />;
  if (order?.status === "cancelled") {
    return <StateMessage heading="h1" alert icon={X} title="This order was cancelled" />;
  }
  if (order) {
    return (
      <StateMessage
        heading="h1"
        alert
        icon={Clock}
        title="This order isn’t paid yet"
        action={
          <Link to={`/pay/${order.id}`} className={buttonVariants({ variant: "outline" })}>
            Go to payment
          </Link>
        }
      />
    );
  }
  if (error) {
    return (
      <StateMessage
        heading="h1"
        tone="problem"
        title="The order didn’t load"
        detail="Check your connection, then try again."
        action={
          <Button variant="outline" onClick={onRetry}>
            Try again
          </Button>
        }
      />
    );
  }
  return (
    <Loading label="Loading order">
      <div className="flex items-center gap-3.5">
        <Skeleton className="size-14 rounded-full" />
        <Skeleton className="h-9 w-1/2" />
      </div>
      <Skeleton className="mt-4 h-19 rounded-button" />
      <Skeleton className="mx-auto mt-10 aspect-square w-60 rounded-tile" />
    </Loading>
  );
}

const paidBy: Record<NonNullable<Order["payment_method"]>, string> = {
  cash: "cash",
  paynow_stripe: "PayNow",
  paynow_manual: "PayNow",
  none: "nothing to pay",
};

const timeFormat = new Intl.DateTimeFormat("en-SG", {
  hour: "numeric",
  minute: "2-digit",
  hour12: true,
  timeZone: "Asia/Singapore",
});

function PaidOrder({ order }: { order: Order }) {
  const { order_no, payment_method, paid_at, change_cents, invoice, totals } = order;
  const details = [
    order_no,
    payment_method && paidBy[payment_method],
    paid_at && timeFormat.format(new Date(paid_at)),
  ];
  return (
    <>
      <div className="flex items-center gap-3.5">
        <span
          aria-hidden
          className="flex size-14 shrink-0 items-center justify-center rounded-full bg-good text-good-foreground"
        >
          <Check strokeWidth={2.5} className="size-7" />
        </span>
        <div className="min-w-0">
          <h1 className="text-[30px] leading-tight font-semibold tabular-nums">
            {formatCents(totals.total_cents)} paid
          </h1>
          <p className="text-muted-foreground">{details.filter(Boolean).join(", ")}</p>
        </div>
      </div>
      {change_cents !== null && (
        <div className="mt-4 flex items-center justify-between gap-4 rounded-button bg-muted px-4.5 py-4">
          <p className="text-lg font-semibold">Change to give</p>
          <p className="text-[44px] leading-none font-semibold tabular-nums">
            {formatCents(change_cents)}
          </p>
        </div>
      )}
      {invoice && <InvoiceQr invoice={invoice} />}
    </>
  );
}

function InvoiceQr({ invoice }: { invoice: NonNullable<Order["invoice"]> }) {
  const [copied, setCopied] = useState<"yes" | "failed" | null>(null);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(invoice.url);
      setCopied("yes");
    } catch {
      setCopied("failed");
    }
  };

  return (
    <section
      aria-labelledby="invoice-title"
      className="flex flex-1 flex-col items-center pt-8 text-center wide:flex-none"
    >
      <h2 id="invoice-title" className="text-lg font-semibold">
        Invoice {invoice.invoice_no}
      </h2>
      <QrCode data={invoice.url} label="QR that opens the invoice" className="mt-4 w-60" />
      <p className="mt-3 max-w-65 text-muted-foreground">
        The customer scans this to view, download or save the invoice.
      </p>
      <div className="mt-auto grid w-full grid-cols-2 gap-3 pt-6">
        <a
          href={invoice.url}
          target="_blank"
          rel="noreferrer"
          className={buttonVariants({ variant: "outline" })}
        >
          Open invoice
        </a>
        <Button variant="outline" onClick={() => void copy()}>
          {copied === "yes" ? "Link copied" : "Copy link"}
        </Button>
      </div>
      <p role="status" className="mt-2 text-[15px] empty:hidden">
        {copied === "failed" && "The link wasn’t copied. Open the invoice and copy its address."}
        {copied === "yes" && <span className="sr-only">Link copied</span>}
      </p>
    </section>
  );
}
