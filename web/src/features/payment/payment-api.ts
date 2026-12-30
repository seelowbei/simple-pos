import { queryOptions, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useNavigate } from "react-router";
import { api, ApiError, request, type ApiErrorCode, type Schemas } from "../../lib/api.ts";

export type Order = Schemas["OrderOut"];

const POLL_MS = 2000;

export const hasCode = (error: unknown, ...codes: ApiErrorCode[]) =>
  error instanceof ApiError && codes.includes(error.code);

export const isMissing = (error: unknown) => hasCode(error, "NOT_FOUND", "VALIDATION");

const path = (id: string) => ({ params: { path: { order_id: id } } });

const getOrder = (id: string, signal: AbortSignal) =>
  request(api.GET("/api/orders/{order_id}", { ...path(id), signal }));

export const unpaidOrderQuery = (id: string) =>
  queryOptions({
    queryKey: ["unpaid-order", id],
    queryFn: ({ signal }) => getOrder(id, signal),
    refetchInterval: ({ state }) => (state.data?.status === "pending" ? POLL_MS : false),
    gcTime: 0,
    networkMode: "always",
  });

export const doneOrderQuery = (id: string) =>
  queryOptions({
    queryKey: ["done-order", id],
    queryFn: ({ signal }) => getOrder(id, signal),
    staleTime: ({ state }) => (state.data?.status === "paid" ? Infinity : 0),
    networkMode: "always",
  });

export function usePaymentSettings() {
  return useQuery({
    queryKey: ["settings", "payments"],
    queryFn: ({ signal }) => request(api.GET("/api/settings/payments", { signal })),
    networkMode: "always",
  });
}

export function useItemImages() {
  const { data } = useQuery({
    queryKey: ["items"],
    queryFn: ({ signal }) => request(api.GET("/api/items", { signal })),
  });
  return (itemId: string) => data?.find(({ id }) => id === itemId)?.image_url ?? null;
}

export type PayNowMethod = Schemas["PayNowRequest"]["method"];

export const askPayNow = (id: string, method: PayNowMethod) =>
  request(api.POST("/api/orders/{order_id}/pay/paynow", { ...path(id), body: { method } }));

export const payCash = (id: string, received_cents: number) =>
  request(api.POST("/api/orders/{order_id}/pay/cash", { ...path(id), body: { received_cents } }));

export const payNone = (id: string) =>
  request(api.POST("/api/orders/{order_id}/pay/none", path(id)));

export const confirmPayNow = (id: string) =>
  request(api.POST("/api/orders/{order_id}/confirm-paynow", path(id)));

export const checkPayment = (id: string) =>
  request(api.POST("/api/orders/{order_id}/payment-check", path(id)));

/** Shows the server's answer at once, instead of an older one still on its way. */
export function useSaveOrder(id: string) {
  const queryClient = useQueryClient();
  const { queryKey } = unpaidOrderQuery(id);
  return async (order: Order) => {
    await queryClient.cancelQueries({ queryKey });
    queryClient.setQueryData(queryKey, order);
  };
}

export type Watch = <T>(call: Promise<T>) => Promise<T>;

export function useCancelOrder(id: string, watch: Watch) {
  const navigate = useNavigate();
  return useMutation({
    mutationFn: () => watch(request(api.POST("/api/orders/{order_id}/cancel", path(id)))),
    networkMode: "always",
    onSuccess: () => navigate("/pos?view=sale", { replace: true, state: { orderCancelled: true } }),
  });
}

export function useWatch(id: string, onUncertain?: () => void): Watch {
  const queryClient = useQueryClient();
  return async (call) => {
    try {
      return await call;
    } catch (error) {
      if (hasCode(error, "PAYMENT_UNCERTAIN", "PAYMENT_LIVE")) onUncertain?.();
      if (hasCode(error, "ORDER_NOT_PENDING")) {
        await queryClient.invalidateQueries({ queryKey: unpaidOrderQuery(id).queryKey });
      }
      throw error;
    }
  };
}
