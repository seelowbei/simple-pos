import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api, ApiError, request } from "../../lib/api.ts";
import type { Invoice } from "./invoice-text.ts";

const key = (token: string) => ["invoice", token];
const header = (token: string) => ({ header: { "X-Invoice-Token": token } });

/** The token after `#`, or null when it could not be one. A header cannot hold other characters. */
export function readToken(hash: string): string | null {
  const token = hash.replace(/^#/, "");
  return /^[\x21-\x7e]{1,100}$/.test(token) ? token : null;
}

export function useInvoice(token: string) {
  return useQuery({
    queryKey: key(token),
    queryFn: ({ signal }) =>
      request(api.GET("/api/public/invoice", { params: header(token), signal })),
    // Otherwise an offline visitor sees the loading state for ever.
    networkMode: "always",
  });
}

export function useSendInvoice(token: string) {
  const queryClient = useQueryClient();
  const setEmailsLeft = (emails_left: number) =>
    queryClient.setQueryData<Invoice>(key(token), (old) => old && { ...old, emails_left });

  return useMutation({
    mutationFn: (email: string) =>
      request(api.POST("/api/public/invoice/email", { params: header(token), body: { email } })),
    networkMode: "always",
    onSuccess: ({ emails_left }) => setEmailsLeft(emails_left),
    onError: (error) => {
      if (error instanceof ApiError && error.code === "LIMIT_REACHED") return setEmailsLeft(0);
      // A failed send still counts, and the error does not say how many are left.
      return queryClient.invalidateQueries({ queryKey: key(token) });
    },
  });
}
