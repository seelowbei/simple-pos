import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useLocation, useNavigate } from "react-router";
import { api, ApiError, request } from "../../lib/api.ts";
import { useShop } from "../../lib/shop.ts";

export const signOutKey = ["sign-out"];

async function signOutOfServer() {
  try {
    await request(api.POST("/api/auth/logout"));
  } catch (error) {
    // The session had already ended, which is what the cashier asked for.
    if (!(error instanceof ApiError && error.code === "NOT_SIGNED_IN")) throw error;
  }
}

/** The shop name, banner state and sign-out action shown in both menus. */
export function useMenu() {
  const { data: shop, isPending } = useShop();
  const navigate = useNavigate();
  const page = useLocation().key;
  const queryClient = useQueryClient();
  const signOut = useMutation<void, Error, string>({
    mutationKey: signOutKey,
    mutationFn: signOutOfServer,
    onSuccess: async () => {
      sessionStorage.clear();
      await navigate("/login");
      queryClient.clear();
    },
  });
  return {
    shopName: isPending ? "" : (shop?.shop_name ?? "POS Demo"),
    isDemo: shop?.is_demo ?? false,
    onSignOut: () => signOut.mutate(page),
    signingOut: signOut.isPending,
    signOutFailed: signOut.isError && signOut.variables === page,
  };
}
