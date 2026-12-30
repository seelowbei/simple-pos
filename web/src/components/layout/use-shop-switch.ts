import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useEffect } from "react";
import { useLocation, useNavigate } from "react-router";
import { api, request } from "../../lib/api.ts";
import { rereadMe, saveMe } from "../../lib/shop.ts";

type SwitchState = { openShop?: string; shopDidNotOpen?: boolean } | null;

/**
 * Goes to the sale page first, and switches there. Leaving a page can be refused, such as while a
 * customer may be paying with the shop's QR.
 */
export function useSwitchShop() {
  const navigate = useNavigate();
  return (shopId: string) => void navigate("/pos", { state: { openShop: shopId } });
}

/** Call once, in the layout. */
export function useShopSwitch() {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { key, state } = useLocation() as { key: string; state: SwitchState };
  const { mutate } = useMutation({
    mutationFn: (shop_id: string) => request(api.PUT("/api/me/shop", { body: { shop_id } })),
    networkMode: "always",
    onSuccess: (me) => saveMe(queryClient, me),
    onError: () => void rereadMe(queryClient),
  });
  const wanted = state?.openShop;

  useEffect(() => {
    if (!wanted) return;
    mutate(wanted, {
      onSettled: (_, error) =>
        void navigate("/pos", { replace: true, state: error ? { shopDidNotOpen: true } : null }),
    });
  }, [wanted, key, mutate, navigate]);

  return { opening: wanted !== undefined, failed: state?.shopDidNotOpen === true };
}
