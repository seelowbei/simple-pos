import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api, request, type Schemas } from "../../lib/api.ts";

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

export function useSavePayNow() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (body: Schemas["PayNowDetailsIn"]) =>
      request(api.PUT("/api/settings/paynow", { body })),
    networkMode,
    onSuccess: async (saved) => {
      await queryClient.cancelQueries({ queryKey: paymentSettingsKey });
      queryClient.setQueryData(paymentSettingsKey, saved);
    },
  });
}
