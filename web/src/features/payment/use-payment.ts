import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import type { Schemas } from "../../lib/api.ts";
import {
  askPayNow,
  checkPayment,
  confirmPayNow,
  hasCode,
  payCash,
  unpaidOrderQuery,
  useCancelOrder,
  useSaveOrder,
  useWatch,
  type Order,
} from "./payment-api.ts";
import { useMinutesLeft } from "./use-minutes-left.ts";

const CHECK_LIMIT_MS = 5000;

const MIN_STRIPE_CENTS = 50;

export type PayNowView =
  | { kind: "making" | "expired" | "closed" | "failed" | "uncertain" }
  | { kind: "stripe-error" | "unavailable" | "not-made" }
  | { kind: "waiting"; qr: Schemas["StripeQr"]; minutesLeft: number }
  | { kind: "system"; qr: Schemas["SystemQr"] };

export function canTakePayNow(total: number, settings: Schemas["PaymentSettingsOut"] | undefined) {
  if (!settings) return true;
  const stripe = settings.stripe_status === "ready" && total >= MIN_STRIPE_CENTS;
  return stripe || settings.paynow !== null;
}

type Ask = { method: Schemas["PayNowRequest"]["method"]; count: number };

export function usePayment(order: Order, orderReadAt: number, canPayNow: boolean) {
  const { id } = order;
  const queryClient = useQueryClient();
  const [tab, setTab] = useState<"paynow" | "cash">(canPayNow ? "paynow" : "cash");
  const [ask, setAsk] = useState<Ask | null>(canPayNow ? { method: "auto", count: 1 } : null);
  const [uncertain, setUncertain] = useState(false);
  const [resting, setResting] = useState(false);
  const watch = useWatch(id, () => setUncertain(true));
  const saveOrder = useSaveOrder(id);

  // A query, because StrictMode would run a mutation started on opening the page twice.
  const qr = useQuery({
    queryKey: ["paynow-qr", id, ask],
    queryFn: async () => {
      const answer = await watch(askPayNow(id, ask!.method));
      void queryClient.invalidateQueries({ queryKey: unpaidOrderQuery(id).queryKey });
      return answer;
    },
    enabled: ask !== null,
    retry: false,
    staleTime: Infinity,
    gcTime: 0,
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
    networkMode: "always",
  });

  const cash = useMutation({
    mutationFn: (cents: number) => watch(payCash(id, cents)),
    networkMode: "always",
    onSuccess: saveOrder,
  });
  const confirm = useMutation({
    mutationFn: () => watch(confirmPayNow(id)),
    networkMode: "always",
    onSuccess: saveOrder,
  });
  const check = useMutation({
    mutationFn: () => watch(checkPayment(id)),
    networkMode: "always",
    onSuccess: async (answer) => {
      await saveOrder(answer);
      setUncertain(false);
    },
  });
  const cancel = useCancelOrder(id, watch);

  const expiresAt = qr.data?.method === "stripe" ? qr.data.expires_at : null;
  const minutesLeft = useMinutesLeft(expiresAt);
  // An answer from before this QR describes the attempt it replaced.
  const isCurrent = orderReadAt > Math.max(qr.dataUpdatedAt, qr.errorUpdatedAt);
  const attempt = isCurrent ? order.stripe_payment?.status : undefined;

  const view = ((): PayNowView => {
    if (uncertain) return { kind: "uncertain" };
    if (qr.isFetching || ask === null) return { kind: "making" };
    if (qr.data?.method === "system") return { kind: "system", qr: qr.data };
    if (qr.data || hasCode(qr.error, "PAYMENT_UNCERTAIN")) {
      if (attempt === "failed") return { kind: "failed" };
      if (attempt === "cancelled" || !qr.data) return { kind: "closed" };
      if (!minutesLeft) return { kind: "expired" };
      return { kind: "waiting", qr: qr.data, minutesLeft };
    }
    if (hasCode(qr.error, "ORDER_NOT_PENDING")) return { kind: "making" };
    if (hasCode(qr.error, "STRIPE_ERROR")) return { kind: "stripe-error" };
    if (hasCode(qr.error, "PAYNOW_UNAVAILABLE")) return { kind: "unavailable" };
    return { kind: "not-made" };
  })();

  const askForQr = (method: Ask["method"]) => {
    check.reset();
    confirm.reset();
    cancel.reset();
    setAsk((last) => ({ method, count: (last?.count ?? 0) + 1 }));
  };

  return {
    tab,
    openTab: (next: "paynow" | "cash") => {
      setTab(next);
      if (next === "paynow" && ask === null) askForQr("auto");
    },
    view,
    askForQr,
    check: {
      run: () => {
        setResting(true);
        setTimeout(() => setResting(false), CHECK_LIMIT_MS);
        check.mutate();
      },
      busy: check.isPending || resting,
      error: check.isPending ? null : check.error,
      stillUnpaid: check.isSuccess,
    },
    cash,
    confirm,
    cancel,
    /** One request at a time, so two payment methods never race. */
    blocked:
      qr.isFetching || cash.isPending || confirm.isPending || check.isPending || cancel.isPending,
  };
}

export type Payment = ReturnType<typeof usePayment>;
