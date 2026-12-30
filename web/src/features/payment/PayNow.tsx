import { Clock } from "lucide-react";
import type { ReactNode } from "react";
import { Link } from "react-router";
import { Loading, Skeleton } from "../../components/Loading.tsx";
import { QrCode, SystemPayNowQr } from "../../components/QrCode.tsx";
import { StateMessage } from "../../components/StateMessage.tsx";
import { Button } from "../../components/ui/Button.tsx";
import { Notice } from "../../components/ui/Notice.tsx";
import { StatusBadge } from "../../components/ui/StatusBadge.tsx";
import { formatCents } from "../../lib/money.ts";
import { useShop } from "../../lib/shop.ts";
import type { Payment } from "./use-payment.ts";

type PayNowProps = { payment: Payment };

export function PayNowBody({ payment: { view, check, confirm } }: PayNowProps) {
  const { data: shop } = useShop();
  switch (view.kind) {
    case "making":
      return (
        <Loading label="Making the QR" className="mt-8 wide:mt-6">
          <Skeleton className="mx-auto aspect-square w-67 rounded-tile" />
          <Skeleton className="mx-auto mt-6 h-6.5 w-40" />
        </Loading>
      );
    case "waiting":
      return (
        <div className="flex flex-1 flex-col items-center pt-5 text-center">
          <QrCode data={view.qr.qr_data} label="PayNow QR for the customer to scan" />
          <div role="status" className="mt-3 flex flex-col items-center gap-2">
            <StatusBadge tone="neutral">Waiting for payment</StatusBadge>
            {check.stillUnpaid && <p>Stripe hasn’t received this payment yet.</p>}
          </div>
          <p className="mt-2 text-balance text-muted-foreground">
            Ask the customer to scan. This QR expires in {view.minutesLeft}{" "}
            {view.minutesLeft === 1 ? "minute" : "minutes"}.
          </p>
          <p className="mt-2 text-[15px] text-balance text-muted-foreground">
            Stripe test mode: scanning opens a page to authorize or expire the payment.
          </p>
          {check.error && (
            <Notice tone="warning" alert className="mt-4 text-left">
              <strong className="font-semibold">We couldn’t check with Stripe.</strong> Check again
              before taking another payment.
            </Notice>
          )}
        </div>
      );
    case "system":
      return (
        <div className="flex flex-1 flex-col items-center pt-5 text-center">
          <SystemPayNowQr data={view.qr.qr_data} label="The shop’s own PayNow QR" />
          <p className="mt-3 max-w-85 text-muted-foreground">
            This QR moves real money. {shop?.is_demo ? "In a real shop, check" : "Check"} your bank
            app for {formatCents(view.qr.amount_cents)} with reference{" "}
            <span className="whitespace-nowrap">{view.qr.reference}</span> before you confirm.
          </p>
          {confirm.error && !confirm.isPending && (
            <Notice tone="problem" className="mt-4 text-left">
              <strong className="font-semibold">We can’t tell if this was recorded.</strong> Press
              “Payment received” again. It won’t be recorded twice.
            </Notice>
          )}
        </div>
      );
    case "expired":
      return (
        <StateMessage
          alert
          icon={Clock}
          title="This QR has expired"
          detail="Make a new QR for the customer to scan."
        />
      );
    case "closed":
      return (
        <StateMessage
          alert
          icon={Clock}
          title="This QR can’t be used any more"
          detail="Make a new QR for the customer to scan."
        />
      );
    case "failed":
      return (
        <StateMessage
          tone="problem"
          title="The payment didn’t go through"
          detail="The customer can try again with a new QR, or pay with cash."
        />
      );
    case "uncertain":
      return (
        <>
          <StateMessage
            tone="warning"
            title="We can’t confirm this payment yet"
            detail="Stripe hasn’t given us a clear answer. Don’t take another payment until you’ve checked again."
          />
          {check.error && (
            <Notice tone="warning" alert>
              Still no clear answer. Check again in a few seconds.
            </Notice>
          )}
        </>
      );
    case "stripe-error":
      return (
        <StateMessage
          tone="problem"
          title="Stripe isn’t responding"
          detail="Try again, or choose another payment method."
        />
      );
    case "unavailable":
      return (
        <StateMessage
          tone="problem"
          title="PayNow isn’t set up"
          detail={
            shop?.is_demo ? (
              "Choose another payment method."
            ) : shop?.role === "cashier" ? (
              "Take cash, or ask the shop owner to set it up."
            ) : (
              <>
                Take cash, or set it up in{" "}
                <Link to="/settings/payments" className="font-semibold text-foreground underline">
                  payment settings
                </Link>
                .
              </>
            )
          }
        />
      );
    case "not-made":
      return (
        <StateMessage
          tone="problem"
          title="The QR didn’t load"
          detail="Check your connection, then try again."
        />
      );
  }
}

type PayNowActionsProps = PayNowProps & { ownQrReady: boolean; online: boolean };

export function PayNowActions({ payment, ownQrReady, online }: PayNowActionsProps) {
  const { view, check, confirm, blocked, newQr } = payment;
  const disabled = blocked || !online;
  const cash = (
    <Button variant="outline" size="large" onClick={() => payment.openTab("cash")}>
      Pay with cash
    </Button>
  );

  switch (view.kind) {
    case "making":
      return null;
    case "waiting":
      return (
        <div className="grid grid-cols-2 gap-3">
          <Button
            variant="outline"
            busy={check.busy}
            disabled={!online || (blocked && !check.busy)}
            onClick={check.run}
          >
            Check payment
          </Button>
          <Button variant="outline" disabled={disabled} onClick={newQr}>
            New QR
          </Button>
        </div>
      );
    case "system":
      return (
        <Button
          size="large"
          className="w-full"
          busy={confirm.isPending}
          disabled={!online || (blocked && !confirm.isPending)}
          onClick={() => confirm.mutate()}
        >
          Payment received
        </Button>
      );
    case "uncertain":
      return (
        <Button
          size="large"
          className="w-full"
          busy={check.busy}
          disabled={!online || (blocked && !check.busy)}
          onClick={check.run}
        >
          Check payment
        </Button>
      );
    case "expired":
    case "closed":
      return <Stack>{mainButton("New QR", newQr, disabled)}</Stack>;
    case "failed":
      return (
        <Stack>
          {mainButton("New QR", newQr, disabled)}
          {cash}
        </Stack>
      );
    case "stripe-error":
      return (
        <Stack>
          {mainButton("Try again", newQr, disabled)}
          {ownQrReady && (
            <Button
              variant="outline"
              size="large"
              disabled={disabled}
              onClick={() => payment.openTab("system")}
            >
              Use SG PayNow
            </Button>
          )}
        </Stack>
      );
    case "not-made":
      return <Stack>{mainButton("Try again", newQr, disabled)}</Stack>;
    case "unavailable":
      return <Stack>{cash}</Stack>;
  }
}

const mainButton = (label: string, onClick: () => void, disabled: boolean) => (
  <Button size="large" disabled={disabled} onClick={onClick}>
    {label}
  </Button>
);

function Stack({ children }: { children: ReactNode }) {
  return <div className="flex flex-col gap-3">{children}</div>;
}
