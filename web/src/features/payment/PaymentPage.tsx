import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Search, X } from "lucide-react";
import { useEffect, useState, type ReactNode } from "react";
import { Link, useBlocker, useNavigate, useParams, type Location } from "react-router";
import { Loading, Skeleton } from "../../components/Loading.tsx";
import { StateMessage } from "../../components/StateMessage.tsx";
import { buttonVariants } from "../../components/ui/button-variants.ts";
import { Button } from "../../components/ui/Button.tsx";
import { Notice } from "../../components/ui/Notice.tsx";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "../../components/ui/Tabs.tsx";
import type { Schemas } from "../../lib/api.ts";
import { clearPaidCart } from "../../lib/cart.ts";
import { cn } from "../../lib/cn.ts";
import { useOnline } from "../../lib/online.ts";
import { useShop } from "../../lib/shop.ts";
import { Amount } from "./Amount.tsx";
import { CashActions, CashBody } from "./Cash.tsx";
import { FreeOrder } from "./FreeOrder.tsx";
import { LeaveQrDialog } from "./LeaveQrDialog.tsx";
import {
  doneOrderQuery,
  isMissing,
  unpaidOrderQuery,
  usePaymentSettings,
  type Order,
} from "./payment-api.ts";
import { PaymentLayout, PaymentMessage } from "./PaymentLayout.tsx";
import { PayNowActions, PayNowBody } from "./PayNow.tsx";
import { payNowProblem, usePayment, type PaymentTab } from "./use-payment.ts";

export default function PaymentPage() {
  const id = useParams().orderId!;
  return <OrderPayment key={id} id={id} />;
}

function OrderPayment({ id }: { id: string }) {
  const { data: order, dataUpdatedAt, error, refetch } = useQuery(unpaidOrderQuery(id));
  const settings = usePaymentSettings();
  const shop = useShop();
  useOpenDonePage(order);

  if (isMissing(error)) {
    return (
      <PaymentMessage>
        <StateMessage
          heading="h1"
          icon={Search}
          alert
          title="We can’t find that order"
          detail="The link may be wrong, or the demo shop may have been reset."
          action={<SellLink />}
        />
      </PaymentMessage>
    );
  }
  if (order?.status === "cancelled") {
    return (
      <PaymentMessage>
        <StateMessage
          heading="h1"
          icon={X}
          alert
          title="This order was cancelled"
          detail="It can’t be paid. Start a new order from the sale page."
          action={<SellLink />}
        />
      </PaymentMessage>
    );
  }
  if (order?.status === "pending") {
    if (order.totals.total_cents === 0) return <FreeOrder order={order} />;
    if (!settings.isPending && !shop.isPending) {
      return (
        <TakePayment
          order={order}
          orderReadAt={dataUpdatedAt}
          orderIsOld={error !== null}
          settings={settings.data}
          isDemo={shop.data?.is_demo ?? false}
          isOwner={shop.data?.role === "owner"}
        />
      );
    }
  }
  if (error && !order) {
    return (
      <PaymentMessage>
        <StateMessage
          heading="h1"
          tone="problem"
          title="The order didn’t load"
          detail="Your sale is still here. Check your connection, then try again."
          action={<Button onClick={() => void refetch()}>Try again</Button>}
        />
      </PaymentMessage>
    );
  }
  return (
    <PaymentLayout>
      <Loading label="Loading payment">
        <Skeleton className="mx-auto mt-6 h-12 w-40" />
        <Skeleton className="mx-auto mt-8 h-6 w-64" />
        <Skeleton className="mt-5 h-24" />
      </Loading>
    </PaymentLayout>
  );
}

function useOpenDonePage(order: Order | undefined) {
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const paid = order?.status === "paid" ? order : undefined;
  useEffect(() => {
    if (!paid) return;
    clearPaidCart(paid.id);
    queryClient.setQueryData(doneOrderQuery(paid.id).queryKey, paid);
    void navigate(`/done/${paid.id}`, { replace: true });
  }, [paid, queryClient, navigate]);
}

const SellLink = () => (
  <Link to="/pos" className={buttonVariants({ size: "large" })}>
    Go to Sell
  </Link>
);

const choice = "min-h-24 rounded-button border-2 border-input text-xl hover:bg-muted";

type TakePaymentProps = {
  order: Order;
  orderReadAt: number;
  orderIsOld: boolean;
  settings: Schemas["PaymentSettingsOut"] | undefined;
  isDemo: boolean;
  isOwner: boolean;
};

function TakePayment({
  order,
  orderReadAt,
  orderIsOld,
  settings,
  isDemo,
  isOwner,
}: TakePaymentProps) {
  const total = order.totals.total_cents;
  const online = useOnline();
  const systemProblem = payNowProblem("system", total, settings);
  const stripeProblem = payNowProblem("stripe", total, settings);
  const canPayNow = !systemProblem || (isDemo && !stripeProblem);
  const payment = usePayment(order, orderReadAt, canPayNow);
  const [received, setReceived] = useState("");
  const { view, cancel } = payment;
  const uncertain = view.kind === "uncertain";
  const tab: PaymentTab | null = uncertain ? "stripe" : payment.tab;
  const systemQr = tab === "system" && view.kind === "system" ? view.qr : null;

  const [leaving, setLeaving] = useState<{ go: () => void } | null>(null);
  const blocker = useBlocker(
    ({ nextLocation }) => systemQr !== null && !isExpectedExit(nextLocation),
  );
  const leaveQr = (go: () => void) => (systemQr ? setLeaving({ go }) : go());

  return (
    <PaymentLayout
      order={order}
      cancel={
        uncertain
          ? undefined
          : {
              run: () => leaveQr(() => cancel.mutate()),
              busy: cancel.isPending,
              disabled: !online || (payment.blocked && !cancel.isPending),
            }
      }
      actions={
        tab === null ? null : tab === "cash" ? (
          <CashActions payment={payment} total={total} received={received} online={online} />
        ) : (
          <PayNowActions payment={payment} ownQrReady={!systemProblem} online={online} />
        )
      }
    >
      <div className="space-y-3 not-empty:mb-3">
        {!online && (
          <Notice tone="warning" alert>
            <strong className="font-semibold">You’re offline.</strong> This order is still here. You
            can take payment once you’re connected again.
          </Notice>
        )}
        {online && orderIsOld && (
          <Notice tone="warning" alert>
            We can’t reach the server to see if this order is paid. Still trying.
          </Notice>
        )}
        {cancel.error && !cancel.isPending && !uncertain && (
          <Notice tone="problem">
            <strong className="font-semibold">The order wasn’t cancelled.</strong> Try again.
          </Notice>
        )}
      </div>
      <Tabs
        value={tab ?? ""}
        activationMode="manual"
        onValueChange={(next) => leaveQr(() => payment.openTab(next as PaymentTab))}
        className="flex flex-col max-wide:flex-1"
      >
        {tab === null && (
          <>
            <Amount order={order} />
            <h2 className="mt-8 mb-4 text-center text-xl font-semibold">
              How is the customer paying?
            </h2>
          </>
        )}
        {!uncertain && (
          <TabsList
            aria-label="Payment method"
            className={tab === null ? "gap-3 bg-transparent p-0" : undefined}
          >
            <Method value="cash" large={tab === null}>
              Cash
            </Method>
            <Method value="system" large={tab === null} disabled={systemProblem !== null}>
              {isDemo ? "SG PayNow" : "PayNow"}
            </Method>
            {isDemo && (
              <Method value="stripe" large={tab === null} disabled={stripeProblem !== null}>
                Stripe PayNow
              </Method>
            )}
          </TabsList>
        )}
        {systemProblem &&
          (isDemo ? (
            <MethodOff>SG PayNow isn’t available right now.</MethodOff>
          ) : (
            <MethodOff>
              PayNow isn’t set up.{" "}
              {isOwner ? (
                <Link to="/settings/payments" className="font-semibold text-foreground underline">
                  Set it up in payment settings
                </Link>
              ) : (
                "Ask the shop owner to set it up."
              )}
            </MethodOff>
          ))}
        {isDemo && stripeProblem && (
          <MethodOff>
            {stripeProblem === "too-small"
              ? "Stripe can’t take less than $0.50."
              : "Stripe PayNow isn’t available right now."}
          </MethodOff>
        )}
        {(["system", "stripe"] as const).map((method) => (
          <TabsContent key={method} value={method} className="flex flex-1 flex-col">
            <Amount order={order} />
            <PayNowBody payment={payment} />
          </TabsContent>
        ))}
        <TabsContent value="cash">
          <CashBody
            payment={payment}
            total={total}
            received={received}
            online={online}
            onReceived={setReceived}
          />
        </TabsContent>
      </Tabs>
      {systemQr && (leaving || blocker.state === "blocked") && (
        <LeaveQrDialog
          qr={systemQr}
          onLeave={() => {
            setLeaving(null);
            if (leaving) leaving.go();
            else blocker.proceed?.();
          }}
          onStay={() => {
            setLeaving(null);
            blocker.reset?.();
          }}
        />
      )}
    </PaymentLayout>
  );
}

function isExpectedExit({ pathname, state }: Location) {
  return (
    pathname.startsWith("/done/") ||
    pathname === "/login" ||
    (state as { orderCancelled?: boolean } | null)?.orderCancelled === true
  );
}

type MethodProps = {
  value: PaymentTab;
  large: boolean;
  disabled?: boolean;
  children: ReactNode;
};

const Method = ({ large, ...props }: MethodProps) => (
  <TabsTrigger
    className={cn(
      large && choice,
      "px-2 leading-tight disabled:cursor-not-allowed disabled:text-muted-foreground",
    )}
    {...props}
  />
);

const MethodOff = ({ children }: { children: ReactNode }) => (
  <p className="mt-2.5 text-[15px] text-muted-foreground">{children}</p>
);
