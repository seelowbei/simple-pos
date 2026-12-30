import { useQueryClient } from "@tanstack/react-query";
import { useEffect } from "react";
import { useNavigate } from "react-router";
import { ApiError } from "../../lib/api.ts";
import { shopQuery } from "../../lib/shop.ts";
import { signOutKey } from "./use-menu.ts";

const isSignedOut = (error: unknown) => error instanceof ApiError && error.code === "NOT_SIGNED_IN";

/** Goes to the login page when any query or mutation finds that the session has ended. */
export function useSignedOut() {
  const queryClient = useQueryClient();
  const navigate = useNavigate();

  useEffect(() => {
    let leaving = false;
    const leave = async () => {
      if (leaving || queryClient.isMutating({ mutationKey: signOutKey })) return;
      leaving = true;
      // Without a shop there was no session to lose, such as on a first visit.
      const signedOut = queryClient.getQueryData(shopQuery.queryKey) !== undefined;
      await navigate("/login", { replace: true, state: { signedOut } });
      queryClient.clear();
    };
    const stopQueries = queryClient.getQueryCache().subscribe((event) => {
      if (event.type === "updated" && event.action.type === "error") {
        if (isSignedOut(event.action.error)) void leave();
      }
    });
    const stopMutations = queryClient.getMutationCache().subscribe((event) => {
      if (event.type === "updated" && event.action.type === "error") {
        if (isSignedOut(event.action.error)) void leave();
      }
    });
    return () => {
      stopQueries();
      stopMutations();
    };
  }, [queryClient, navigate]);
}
