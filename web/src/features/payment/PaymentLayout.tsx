import type { ReactNode } from "react";
import { BottomBar } from "../../components/layout/BottomBar.tsx";
import { PhoneHeader, PhoneHeaderAction } from "../../components/layout/PhoneHeader.tsx";
import { PhoneMenuHeader } from "../../components/layout/PhoneMenuHeader.tsx";
import { SplitLayout } from "../../components/layout/SplitLayout.tsx";
import { useIsWide } from "../../lib/use-is-wide.ts";
import { OrderPanel } from "./OrderPanel.tsx";
import type { Order } from "./payment-api.ts";

export type CancelAction = { run: () => void; busy: boolean; disabled: boolean };

type PaymentLayoutProps = {
  order?: Order;
  cancel?: CancelAction;
  actions?: ReactNode;
  children: ReactNode;
};

export function PaymentLayout({ order, cancel, actions, children }: PaymentLayoutProps) {
  const wide = useIsWide();
  const title = order?.order_no ?? "Payment";

  if (wide) {
    return (
      <SplitLayout panel={<OrderPanel order={order} cancel={cancel} />}>
        <h1 className="sr-only">Payment</h1>
        <div className="mx-auto flex min-h-full w-full max-w-105 flex-col justify-center">
          {children}
          {actions && <div className="mt-6">{actions}</div>}
        </div>
      </SplitLayout>
    );
  }
  return (
    <>
      <PhoneHeader title={title}>
        {cancel && !cancel.disabled && (
          <PhoneHeaderAction onClick={() => !cancel.busy && cancel.run()}>
            {cancel.busy ? "Cancelling…" : "Cancel order"}
          </PhoneHeaderAction>
        )}
      </PhoneHeader>
      <main className="flex flex-1 flex-col p-4 pt-3">{children}</main>
      {actions && <BottomBar>{actions}</BottomBar>}
    </>
  );
}

export function PaymentMessage({ children }: { children: ReactNode }) {
  return (
    <>
      <PhoneMenuHeader title="Payment" />
      <main className="flex flex-1 flex-col overflow-y-auto p-4 wide:p-6">{children}</main>
    </>
  );
}
