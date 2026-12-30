import { Unplug } from "lucide-react";
import { useRef, useState, type ReactNode } from "react";
import { Link } from "react-router";
import { Button } from "../../components/ui/Button.tsx";
import { Notice } from "../../components/ui/Notice.tsx";
import { StatusBadge } from "../../components/ui/StatusBadge.tsx";
import { ApiError } from "../../lib/api.ts";
import { DisconnectDialog } from "./DisconnectDialog.tsx";
import {
  useConnectStripe,
  useDisconnectStripe,
  type PaymentSettings,
} from "./payment-settings-queries.ts";

const statuses = {
  not_connected: {
    badge: (
      <StatusBadge tone="neutral" icon={Unplug}>
        Not connected
      </StatusBadge>
    ),
    detail: null,
    connect: "Connect Stripe",
  },
  incomplete: {
    badge: <StatusBadge tone="warning">Setup not finished</StatusBadge>,
    detail: "Stripe needs more details before customers can pay this way.",
    connect: "Continue setup",
  },
  under_review: {
    badge: <StatusBadge tone="neutral">Under review</StatusBadge>,
    detail: "Stripe is checking your details. Customers can’t pay this way until that’s done.",
    connect: null,
  },
  ready: {
    badge: <StatusBadge tone="good">Ready</StatusBadge>,
    detail: null,
    connect: null,
  },
} satisfies Record<
  PaymentSettings["stripe_status"],
  { badge: ReactNode; detail: string | null; connect: string | null }
>;

type StripeSectionProps = { settings: PaymentSettings; readOnly: boolean };

export function StripeSection({ settings, readOnly }: StripeSectionProps) {
  const connect = useConnectStripe();
  const disconnect = useDisconnectStripe();
  const [confirming, setConfirming] = useState(false);
  const heading = useRef<HTMLHeadingElement>(null);
  const opener = useRef<HTMLButtonElement>(null);

  const status = statuses[settings.stripe_status];
  const linked = settings.stripe_status !== "not_connected";
  const leaving = connect.isPending || connect.isSuccess;

  const start = () => {
    disconnect.reset();
    connect.mutate();
  };
  const askFirst = () => {
    if (leaving) return;
    connect.reset();
    disconnect.reset();
    setConfirming(true);
  };

  return (
    <section aria-labelledby="stripe-heading" className="space-y-4 py-5 first:pt-0">
      <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2">
        <h2
          ref={heading}
          id="stripe-heading"
          tabIndex={-1}
          className="text-xl font-semibold outline-none"
        >
          Stripe PayNow
        </h2>
        <div role="status">{status.badge}</div>
      </div>
      <p>
        Customers scan a Stripe QR and orders are marked paid automatically. Used for totals of
        $0.50 or more.
      </p>
      {status.detail && <p>{status.detail}</p>}
      <p className="text-[15px] text-muted-foreground">
        Stripe is in test mode, so no real money moves.
        {!readOnly &&
          status.connect &&
          " You’ll finish setup on Stripe’s site, then come back here."}
      </p>
      {connect.isError && (
        <Notice tone="problem">
          <strong>Stripe didn’t open.</strong> {connectAdvice(connect.error)}
        </Notice>
      )}
      {disconnect.isError && linked && (
        <Notice tone="problem">{disconnectProblem(disconnect.error)}</Notice>
      )}
      {!readOnly && (
        <div className="flex flex-col gap-3 wide:flex-row">
          {status.connect && (
            <Button size="large" busy={leaving} onClick={start}>
              {leaving ? "Opening Stripe…" : status.connect}
            </Button>
          )}
          {linked && (
            <Button ref={opener} variant="outline" size="large" onClick={askFirst}>
              Disconnect Stripe
            </Button>
          )}
        </div>
      )}
      {confirming && (
        <DisconnectDialog
          hasOwnQr={settings.paynow !== null}
          busy={disconnect.isPending}
          onConfirm={() => disconnect.mutate(undefined, { onSettled: () => setConfirming(false) })}
          onCancel={() => setConfirming(false)}
          onClosed={() => (opener.current ?? heading.current)?.focus()}
        />
      )}
    </section>
  );
}

const codeOf = (error: Error) => (error instanceof ApiError ? error.code : "UNKNOWN");

function connectAdvice(error: Error): string {
  switch (codeOf(error)) {
    case "NETWORK":
      return "We couldn’t reach the server. Check your connection and try again.";
    case "STRIPE_ERROR":
      return "Stripe refused the request or didn’t answer. Try again in a few minutes. If it keeps happening, this app’s own Stripe setup needs fixing.";
    case "DEMO_LOCKED":
      return "The demo shop’s settings can’t be changed.";
    default:
      return "Something went wrong on our side. Try again.";
  }
}

function disconnectProblem(error: Error): ReactNode {
  switch (codeOf(error)) {
    case "PAYMENTS_PENDING":
      return (
        <>
          <strong>Stripe is still connected.</strong> A customer’s Stripe payment is still open.
          Finish or cancel that order in{" "}
          <Link to="/orders" className="font-semibold underline">
            Orders
          </Link>
          , then try again.
        </>
      );
    case "DEMO_LOCKED":
      return (
        <>
          <strong>Stripe is still connected.</strong> The demo shop’s settings can’t be changed.
        </>
      );
    case "NETWORK":
      return (
        <>
          <strong>Stripe may still be connected.</strong> We couldn’t reach the server. Check your
          connection and try again.
        </>
      );
    default:
      return (
        <>
          <strong>Stripe may still be connected.</strong> Something went wrong on our side. Try
          again.
        </>
      );
  }
}
