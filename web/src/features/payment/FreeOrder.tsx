import { useQuery } from "@tanstack/react-query";
import { Loading, Skeleton } from "../../components/Loading.tsx";
import { StateMessage } from "../../components/StateMessage.tsx";
import { Button } from "../../components/ui/Button.tsx";
import { Notice } from "../../components/ui/Notice.tsx";
import { useOnline } from "../../lib/online.ts";
import { Amount } from "./Amount.tsx";
import { payNone, useCancelOrder, useSaveOrder, useWatch, type Order } from "./payment-api.ts";
import { PaymentLayout } from "./PaymentLayout.tsx";

export function FreeOrder({ order }: { order: Order }) {
  const { id } = order;
  const online = useOnline();
  const watch = useWatch(id);
  const saveOrder = useSaveOrder(id);
  const cancel = useCancelOrder(id, watch);

  // A query, because StrictMode would run a mutation started on opening the page twice.
  const { isFetching, refetch } = useQuery({
    queryKey: ["pay-none", id],
    queryFn: async () => {
      const paid = await watch(payNone(id));
      await saveOrder(paid);
      return paid;
    },
    retry: false,
    staleTime: Infinity,
    gcTime: 0,
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
    networkMode: "always",
  });

  return (
    <PaymentLayout
      order={order}
      cancel={{
        run: () => cancel.mutate(),
        busy: cancel.isPending,
        disabled: isFetching || !online,
      }}
      actions={
        !isFetching && (
          <Button
            size="large"
            className="w-full"
            disabled={!online || cancel.isPending}
            onClick={() => void refetch()}
          >
            Try again
          </Button>
        )
      }
    >
      {cancel.error && !cancel.isPending && (
        <Notice tone="problem">
          <strong className="font-semibold">The order wasn’t cancelled.</strong> Try again.
        </Notice>
      )}
      <Amount order={order} />
      {isFetching ? (
        <Loading label="Finishing the sale" className="mt-6">
          <p className="text-center text-lg">Nothing to pay. Finishing the sale…</p>
          <Skeleton className="mx-auto mt-6 h-6.5 w-40" />
        </Loading>
      ) : (
        <StateMessage
          tone="problem"
          className="wide:flex-none"
          title="The sale isn’t finished"
          detail="There is nothing to pay. Check your connection, then try again."
        />
      )}
    </PaymentLayout>
  );
}
