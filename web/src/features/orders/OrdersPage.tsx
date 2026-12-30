import { ReceiptText, Search } from "lucide-react";
import { useEffect, useRef, useState, type RefObject } from "react";
import { useNavigate, useSearchParams } from "react-router";
import { PhoneMenuHeader } from "../../components/layout/PhoneMenuHeader.tsx";
import { StateMessage } from "../../components/StateMessage.tsx";
import { Button } from "../../components/ui/Button.tsx";
import { Input } from "../../components/ui/controls.tsx";
import { Field } from "../../components/ui/Field.tsx";
import { Notice } from "../../components/ui/Notice.tsx";
import { cn } from "../../lib/cn.ts";
import { describeDates, singaporeDay } from "../../lib/dates.ts";
import { formatCents } from "../../lib/money.ts";
import { orderLink } from "./order-link.ts";
import { adviceFor } from "./order-text.ts";
import { OrderList, OrderListLoading } from "./OrderList.tsx";
import { datesAreValid, useOrders, type OrderFilters } from "./orders-api.ts";
import { OrderScreen } from "./OrderScreen.tsx";
import { PaymentWarnings } from "./PaymentWarnings.tsx";

export default function OrdersPage() {
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const [typed, setTyped] = useState<OrderFilters>(() => {
    const today = singaporeDay(new Date());
    return { from: today, to: today, q: "" };
  });
  const [refunded, setRefunded] = useState<{ orderId: string; cents: number } | null>(null);
  const list = useRef<HTMLElement>(null);

  const { query, filters } = useOrders({ ...typed, q: typed.q.trim() });
  const orders = query.data?.pages.flatMap((page) => page.orders);
  const validDates = datesAreValid(typed);

  const openId = params.get("order");
  useFocusOnClose(list, openId);

  const show = (changes: Partial<OrderFilters>) =>
    setTyped((current) => ({ ...current, ...changes }));
  const clear = (changes: Partial<OrderFilters>) => {
    show(changes);
    list.current?.querySelector("input")?.focus();
  };

  const content = () => {
    if (!orders) {
      if (!query.error) return <OrderListLoading />;
      return (
        <StateMessage
          tone="problem"
          title="Orders didn’t load"
          detail={adviceFor(query.error)}
          action={
            <Button size="large" busy={query.isFetching} onClick={() => void query.refetch()}>
              Try again
            </Button>
          }
        />
      );
    }
    if (orders.length === 0) return <NoOrders filters={filters} onClear={clear} />;
    return (
      <>
        <PaymentWarnings
          warnings={query.data?.pages[0]?.payment_warnings ?? []}
          link={{ replace: openId !== null }}
          className="mb-2 wide:mb-4"
        />
        <OrderList
          orders={orders}
          oneDay={filters.from !== "" && filters.from === filters.to}
          openId={openId}
          replace={openId !== null}
        />
        {query.isFetchNextPageError && (
          <Notice tone="problem" className="mt-4">
            <strong>More orders didn’t load.</strong> {adviceFor(query.error)}
          </Notice>
        )}
        {query.hasNextPage && (
          <Button
            variant="outline"
            className="mt-4 self-center"
            busy={query.isFetchingNextPage}
            onClick={() => void query.fetchNextPage()}
          >
            {query.isFetchingNextPage ? "Loading…" : "Show more orders"}
          </Button>
        )}
      </>
    );
  };

  return (
    <>
      {openId === null && <PhoneMenuHeader title="Orders" />}
      <div role="status" className="sr-only">
        {refunded && `Refunded ${formatCents(refunded.cents)} in cash.`}
      </div>
      <main className="flex min-h-0 flex-1">
        <section
          ref={list}
          aria-label="Orders"
          className={cn(
            "flex min-w-0 flex-1 flex-col p-4 wide:overflow-y-auto wide:p-6",
            openId !== null && "hidden wide:flex",
          )}
        >
          <div className="flex items-center gap-3">
            <h1 className="mr-auto hidden text-3xl font-semibold wide:block">Orders</h1>
            <Input
              type="search"
              aria-label="Order or invoice number"
              placeholder="Order or invoice number"
              autoComplete="off"
              maxLength={20}
              value={typed.q}
              onChange={(event) => show({ q: event.target.value })}
              className="flex-1 wide:max-w-75"
            />
          </div>
          <div className="my-4 grid grid-cols-2 items-start gap-3 wide:mb-5 wide:max-w-88">
            <Field label="From">
              {(control) => (
                <Input
                  {...control}
                  type="date"
                  max="9999-12-31"
                  value={typed.from}
                  onChange={(event) => show({ from: event.target.value })}
                />
              )}
            </Field>
            <Field label="To" error={validDates ? undefined : "Choose the From date or later."}>
              {(control) => (
                <Input
                  {...control}
                  type="date"
                  max="9999-12-31"
                  value={typed.to}
                  onChange={(event) => show({ to: event.target.value })}
                />
              )}
            </Field>
          </div>
          {validDates && content()}
        </section>
        {openId !== null && (
          <OrderScreen
            key={openId}
            id={openId}
            orderNo={orders?.find(({ id }) => id === openId)?.order_no}
            refunding={params.get("view") === "refund"}
            justRefundedCents={refunded?.orderId === openId ? refunded.cents : null}
            onClose={() => {
              setRefunded(null);
              void navigate("/orders", { replace: true });
            }}
            onCloseRefund={() => void navigate(orderLink(openId), { replace: true })}
            onRefunded={(cents) => {
              setRefunded({ orderId: openId, cents });
              void navigate(orderLink(openId), { replace: true });
            }}
          />
        )}
      </main>
    </>
  );
}

type NoOrdersProps = {
  filters: OrderFilters;
  onClear: (changes: Partial<OrderFilters>) => void;
};

function NoOrders({ filters: { from, to, q }, onClear }: NoOrdersProps) {
  const dates = describeDates(from, to);
  if (q) {
    return (
      <StateMessage
        icon={Search}
        title={`No orders match “${q}”`}
        detail={dates ? `This looked at orders ${dates}.` : "Check the number and try again."}
        action={
          <>
            {dates && (
              <Button variant="outline" onClick={() => onClear({ from: "", to: "" })}>
                Search all dates
              </Button>
            )}
            <Button variant="outline" onClick={() => onClear({ q: "" })}>
              Clear search
            </Button>
          </>
        }
      />
    );
  }
  return dates ? (
    <StateMessage
      icon={ReceiptText}
      title={`No orders ${dates}`}
      detail="Choose other dates to see more orders."
    />
  ) : (
    <StateMessage
      icon={ReceiptText}
      title="No orders yet"
      detail="Orders appear here after your first sale."
    />
  );
}

function useFocusOnClose(list: RefObject<HTMLElement | null>, openId: string | null) {
  const lastId = useRef(openId);
  useEffect(() => {
    const closedId = lastId.current;
    lastId.current = openId;
    if (openId !== null || closedId === null) return;
    // The table or the list is hidden, and focusing a hidden element does nothing.
    for (const link of list.current?.querySelectorAll<HTMLElement>("a") ?? []) {
      if (link.getAttribute("href") === orderLink(closedId)) link.focus();
    }
  }, [list, openId]);
}
