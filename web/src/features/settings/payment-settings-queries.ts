import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect } from "react";
import { api, request, type Schemas } from "../../lib/api.ts";
import { leaveApp } from "./leave-app.ts";

export type PaymentSettings = Schemas["PaymentSettingsOut"];

const paymentSettingsKey = ["settings", "payments"];

// "always" makes a request fail at once when offline, instead of waiting without a message.
const networkMode = "always";

export function usePaymentSettings() {
  return useQuery({
    queryKey: paymentSettingsKey,
    queryFn: ({ signal }) => request(api.GET("/api/settings/payments", { signal })),
    networkMode,
  });
}

function useShowSaved() {
  const queryClient = useQueryClient();
  return async (saved: PaymentSettings) => {
    await queryClient.cancelQueries({ queryKey: paymentSettingsKey });
    queryClient.setQueryData(paymentSettingsKey, saved);
  };
}

export function useSavePayNow() {
  const showSaved = useShowSaved();
  return useMutation({
    mutationFn: (body: Schemas["PayNowDetailsIn"]) =>
      request(api.PUT("/api/settings/paynow", { body })),
    networkMode,
    onSuccess: showSaved,
  });
}

export function useConnectStripe() {
  const queryClient = useQueryClient();
  const connect = useMutation({
    mutationFn: () => request(api.POST("/api/stripe/connect")),
    networkMode,
    onSuccess: ({ url }) => leaveApp(url),
  });

  // Going back from Stripe can restore this page as it was left, with the button still busy.
  const { reset } = connect;
  useEffect(() => {
    const restore = (event: PageTransitionEvent) => {
      if (!event.persisted) return;
      reset();
      void queryClient.invalidateQueries({ queryKey: paymentSettingsKey });
    };
    window.addEventListener("pageshow", restore);
    return () => window.removeEventListener("pageshow", restore);
  }, [queryClient, reset]);

  return connect;
}

export function useDisconnectStripe() {
  const queryClient = useQueryClient();
  const showSaved = useShowSaved();
  return useMutation({
    mutationFn: () => request(api.DELETE("/api/stripe/connect")),
    networkMode,
    onSuccess: showSaved,
    onError: () => void queryClient.invalidateQueries({ queryKey: paymentSettingsKey }),
  });
}
