import { useMe, type Me } from "../../lib/shop.ts";
import { cashierNavItems, ownerNavItems, type NavItem } from "./nav-items.ts";
import { useSignOut } from "./use-sign-out.ts";

function itemsFor(role: "owner" | "cashier" | undefined, isPending: boolean): NavItem[] {
  if (isPending) return [];
  return role === "owner" ? ownerNavItems : cashierNavItems;
}

export function useMenu() {
  const { data: me, isPending } = useMe();
  const shop = me?.shop;
  return {
    shopName: isPending ? "" : (shop?.shop_name ?? "POS Demo"),
    shopId: shop?.id,
    shops: me?.shops ?? [],
    navItems: itemsFor(shop?.role, isPending),
    isDemo: shop?.is_demo ?? false,
    ...useSignOut(),
  };
}

export type MenuProps = {
  shopName: string;
  shopId?: string;
  shops: Me["shops"];
  navItems: NavItem[];
  onSignOut: () => void;
  signingOut?: boolean;
  signOutFailed?: boolean;
};
