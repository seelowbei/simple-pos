import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useNavigate } from "react-router";
import { api, request } from "../../lib/api.ts";
import { useShop } from "../../lib/shop.ts";

/** The shop name and sign-out action shown in both menus. */
export function useMenu() {
  const { data: shop, isPending } = useShop();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const signOut = useMutation({
    mutationFn: () => request(api.POST("/api/auth/logout")),
    onSuccess: async () => {
      await navigate("/login");
      queryClient.clear();
    },
  });
  return {
    shopName: isPending ? "" : (shop?.shop_name ?? "POS Demo"),
    isDemo: shop?.is_demo ?? false,
    onSignOut: () => signOut.mutate(),
  };
}
