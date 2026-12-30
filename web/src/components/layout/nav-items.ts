export type NavItem = { to: string; label: string };

export const ownerNavItems: NavItem[] = [
  { to: "/pos", label: "Sell" },
  { to: "/orders", label: "Orders" },
  { to: "/items", label: "Items" },
  { to: "/promos", label: "Promos" },
  { to: "/reports", label: "Reports" },
  { to: "/settings", label: "Settings" },
];

export const cashierNavItems: NavItem[] = [
  { to: "/pos", label: "Sell" },
  { to: "/settings/account", label: "Account" },
];
