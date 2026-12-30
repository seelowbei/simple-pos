import {
  keepPreviousData,
  useInfiniteQuery,
  useMutation,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query";
import { api, request, type Schemas } from "../../lib/api.ts";
import { useSettled } from "./use-settled.ts";

export type Order = Schemas["OrderOut"];
export type OrderSummary = Schemas["OrderSummary"];
export type OrderLine = Schemas["OrderLineOut"];
export type PaymentWarning = Schemas["PaymentWarning"];
export type RefundLine = Schemas["RefundLineIn"];
export type RefundQuote = Schemas["RefundQuoteOut"];

export type OrderFilters = { from: string; to: string; q: string };

/** By default TanStack Query waits silently while offline, so no error would show. */
const networkMode = "always";
const ordersKey = ["orders"];

export const datesAreValid = ({ from, to }: OrderFilters) => !from || !to || from <= to;

export function useOrders(wanted: OrderFilters) {
  const filters = JSON.parse(useSettled(JSON.stringify(wanted))) as OrderFilters;
  const query = useInfiniteQuery({
    queryKey: [...ordersKey, "list", filters],
    queryFn: ({ pageParam, signal }) => {
      const cursor = pageParam ?? undefined;
      const { from, to, q } = filters;
      return request(
        api.GET("/api/orders", {
          params: {
            query: { from: from || undefined, to: to || undefined, q: q || undefined, cursor },
          },
          signal,
        }),
      );
    },
    initialPageParam: null as string | null,
    getNextPageParam: (page) => page.next_cursor,
    enabled: datesAreValid(filters),
    networkMode,
  });
  return { query, filters };
}

export function useOrder(id: string) {
  return useQuery({
    queryKey: [...ordersKey, "detail", id],
    queryFn: ({ signal }) =>
      request(api.GET("/api/orders/{order_id}", { params: { path: { order_id: id } }, signal })),
    networkMode,
    // Off by default with this network mode, and a refund may have been saved while offline.
    refetchOnReconnect: true,
  });
}

export function useRefundQuote(order: Order, lines: RefundLine[], enabled: boolean) {
  const queryClient = useQueryClient();
  // An earlier refund changes the amounts, so it makes this a different question.
  const wanted = JSON.stringify({ lines, refunded_cents: order.refunded_cents });
  const settled = useSettled(wanted);
  const { data, isError, isFetching, error } = useQuery({
    queryKey: [...ordersKey, "refund-quote", order.id, settled],
    queryFn: async ({ signal }) => {
      const body = { lines: (JSON.parse(settled) as { lines: RefundLine[] }).lines };
      const params = { path: { order_id: order.id } };
      const quote = await request(
        api.POST("/api/orders/{order_id}/refunds/quote", { params, body, signal }),
      );
      return { quote, answers: settled };
    },
    enabled: enabled && lines.length > 0 && settled === wanted,
    placeholderData: keepPreviousData,
    networkMode,
    refetchOnWindowFocus: false,
  });

  const failed = isError && settled === wanted;
  return {
    latest: failed ? null : (data?.quote ?? null),
    isCurrent: !failed && !isFetching && data?.answers === wanted,
    error: failed ? error : null,
    retry: () => void queryClient.invalidateQueries({ queryKey: ordersKey }),
  };
}

export type RefundAttempt = {
  /** The same for every try of one refund, so the server records it once. */
  key: string;
  body: Schemas["RefundCreate"];
  quote: RefundQuote;
};

export function useRefund(orderId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ key, body }: RefundAttempt) =>
      request(
        api.POST("/api/orders/{order_id}/refunds", {
          params: { path: { order_id: orderId }, header: { "Idempotency-Key": key } },
          body,
        }),
      ),
    networkMode,
    // Not returned: waiting for it would close the form before the caller's `onSuccess` runs.
    onSettled: () => {
      void queryClient.invalidateQueries({ queryKey: ordersKey });
    },
  });
}
