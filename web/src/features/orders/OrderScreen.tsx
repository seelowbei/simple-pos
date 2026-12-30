import { Search } from "lucide-react";
import { Loading, Skeleton } from "../../components/Loading.tsx";
import { StateMessage } from "../../components/StateMessage.tsx";
import { Button } from "../../components/ui/Button.tsx";
import { ApiError } from "../../lib/api.ts";
import { adviceFor, canRefund } from "./order-text.ts";
import { OrderDetails } from "./OrderDetails.tsx";
import { OrderPanel } from "./OrderPanel.tsx";
import { useOrder } from "./orders-api.ts";
import { RefundForm } from "./RefundForm.tsx";

type OrderScreenProps = {
  id: string;
  orderNo: string | undefined;
  refunding: boolean;
  justRefundedCents: number | null;
  onClose: () => void;
  onCloseRefund: () => void;
  onRefunded: (cents: number) => void;
};

export function OrderScreen({
  id,
  orderNo,
  refunding,
  justRefundedCents,
  onClose,
  onCloseRefund,
  onRefunded,
}: OrderScreenProps) {
  const { data: order, error, isFetching, refetch } = useOrder(id);

  if (order && refunding && canRefund(order)) {
    return (
      <OrderPanel
        key="refund"
        title={`Refund ${order.order_no}`}
        closeLabel="Back to the order"
        onClose={onCloseRefund}
      >
        <RefundForm order={order} onRefunded={onRefunded} />
      </OrderPanel>
    );
  }

  const content = () => {
    if (order) return <OrderDetails order={order} justRefundedCents={justRefundedCents} />;
    if (!error) return <OrderLoading />;
    if (error instanceof ApiError && error.code === "NOT_FOUND") {
      return (
        <StateMessage
          icon={Search}
          title="We can’t find that order"
          detail="It may be from another shop, or the demo shop may have been reset."
          action={
            <Button size="large" onClick={onClose}>
              Back to orders
            </Button>
          }
          className="px-4"
        />
      );
    }
    return (
      <StateMessage
        tone="problem"
        title="The order didn’t load"
        detail={adviceFor(error)}
        action={
          <Button size="large" busy={isFetching} onClick={() => void refetch()}>
            Try again
          </Button>
        }
        className="px-4"
      />
    );
  };

  return (
    <OrderPanel key="details" title={order?.order_no ?? orderNo ?? "Order"} onClose={onClose}>
      {content()}
    </OrderPanel>
  );
}

function OrderLoading() {
  return (
    <Loading className="p-4 wide:p-0">
      <Skeleton className="h-3.5 w-2/5 wide:bg-input/40" />
      <div className="mt-8 space-y-5">
        {Array.from({ length: 4 }, (_, row) => (
          <div key={row} className="flex justify-between">
            <Skeleton className="h-3.5 w-1/2 wide:bg-input/40" />
            <Skeleton className="h-3.5 w-12 wide:bg-input/40" />
          </div>
        ))}
      </div>
    </Loading>
  );
}
