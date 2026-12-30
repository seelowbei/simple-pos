import { useQueryClient } from "@tanstack/react-query";
import { useEffect } from "react";
import { useNavigate } from "react-router";
import { ApiError } from "../../lib/api.ts";
import { meQuery, rereadMe } from "../../lib/shop.ts";
import { forgetShopName } from "../../lib/tab-shop.ts";
import { signOutKey } from "./use-sign-out.ts";

/** Watches every request for a session that ended, or that is in another shop than this tab. */
export function useSession() {
  const queryClient = useQueryClient();
  const navigate = useNavigate();

  useEffect(() => {
    let leaving = false;
    const leave = async () => {
      if (leaving || queryClient.isMutating({ mutationKey: signOutKey })) return;
      leaving = true;
      // Without a shop there was no session to lose, such as on a first visit.
      const signedOut = queryClient.getQueryData(meQuery.queryKey) !== undefined;
      forgetShopName();
      await navigate("/login", { replace: true, state: { signedOut } });
      queryClient.clear();
    };
    const check = (error: unknown) => {
      if (!(error instanceof ApiError)) return;
      if (error.code === "NOT_SIGNED_IN") void leave();
      // The person was removed, or another tab switched shop.
      if (error.code === "NO_SHOP" || error.code === "OWNER_ONLY") void rereadMe(queryClient);
    };
    const stopQueries = queryClient.getQueryCache().subscribe((event) => {
      if (event.type === "updated" && event.action.type === "error") check(event.action.error);
    });
    const stopMutations = queryClient.getMutationCache().subscribe((event) => {
      if (event.type === "updated" && event.action.type === "error") check(event.action.error);
    });
    // TanStack Query only notices a hidden tab becoming visible, not a move between two windows.
    const onFocus = () =>
      void queryClient.refetchQueries({ queryKey: meQuery.queryKey }, { cancelRefetch: false });
    window.addEventListener("focus", onFocus);
    return () => {
      stopQueries();
      stopMutations();
      window.removeEventListener("focus", onFocus);
    };
  }, [queryClient, navigate]);
}
