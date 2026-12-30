import { useQueryClient, type QueryClient } from "@tanstack/react-query";
import { useEffect, useSyncExternalStore } from "react";
import { clearCart } from "./cart.ts";
import { useMe } from "./shop.ts";

const KEY = "simple-pos.shop";

/** The shop whose cart and data this tab holds, or the name of the one it lost. */
type TabShop = { id: string | null; name: string | null };

const nothing: TabShop = { id: null, name: null };
const listeners = new Set<() => void>();
let cached: { raw: string | null; shop: TabShop } = { raw: null, shop: nothing };

function read(): TabShop {
  const raw = sessionStorage.getItem(KEY);
  if (raw !== cached.raw) {
    cached = { raw, shop: raw ? { ...nothing, ...(JSON.parse(raw) as TabShop) } : nothing };
  }
  return cached.shop;
}

function save(shop: TabShop) {
  sessionStorage.setItem(KEY, JSON.stringify(shop));
  listeners.forEach((listener) => listener());
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

function dropShopData(queryClient: QueryClient) {
  clearCart();
  queryClient.removeQueries({
    predicate: ({ queryKey }) => queryKey[0] !== "me" && queryKey[0] !== "environment",
  });
}

/** For someone who chose to leave, so the next page does not say that they lost access. */
export function closeTabShop(queryClient: QueryClient) {
  dropShopData(queryClient);
  save(nothing);
}

/** The next person to sign in may not be the one who used this shop. */
export function forgetShopName() {
  const { id } = read();
  if (id) save({ id, name: null });
}

export function useLostShopName() {
  const { id, name } = useSyncExternalStore(subscribe, read);
  return id === null ? name : null;
}

/**
 * Clears the cart and all loaded data when the session's shop is not the one this tab holds.
 * Returns false until that is done. Show no page then, or it would mix the two shops.
 */
export function useTabShop() {
  const { data: me } = useMe();
  const queryClient = useQueryClient();
  const tabShopId = useSyncExternalStore(subscribe, read).id;
  const shopId = me?.shop?.id ?? null;
  const shopName = me?.shop?.shop_name ?? null;
  const upToDate = !me || tabShopId === null || tabShopId === shopId;

  useEffect(() => {
    if (!me) return;
    if (!upToDate) dropShopData(queryClient);
    const last = read();
    if (shopId !== null) {
      if (last.id !== shopId || last.name !== shopName) save({ id: shopId, name: shopName });
    } else if (last.id !== null) {
      save({ id: null, name: last.name });
    }
  }, [me, upToDate, shopId, shopName, queryClient]);

  return upToDate;
}
