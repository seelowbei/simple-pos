import type { ComponentType } from "react";
import type { RouteObject } from "react-router";
import { PageError } from "./components/PageError.tsx";

const page = (load: () => Promise<{ default: ComponentType }>) => async () => ({
  Component: (await load()).default,
});

/** Every page loads on demand, so an invoice visitor never downloads the cashier app. */
export const routes: RouteObject[] = [
  {
    HydrateFallback: () => null,
    ErrorBoundary: PageError,
    children: [
      { path: "invoice", lazy: page(() => import("./features/invoice/InvoicePage.tsx")) },
      { path: "login", lazy: page(() => import("./features/auth/LoginPage.tsx")) },
      {
        lazy: page(() => import("./components/layout/PersonLayout.tsx")),
        children: [
          { index: true, lazy: page(() => import("./features/shops/HomePage.tsx")) },
          {
            path: "invitations",
            lazy: page(() => import("./features/shops/InvitationsPage.tsx")),
          },
          { path: "start", lazy: page(() => import("./features/shops/StartPage.tsx")) },
        ],
      },
      {
        lazy: page(() => import("./components/layout/CashierLayout.tsx")),
        children: [
          {
            lazy: async () => ({
              ErrorBoundary: (await import("./components/layout/CashierPageError.tsx")).default,
            }),
            children: [
              { path: "pos", lazy: page(() => import("./features/pos/SalePage.tsx")) },
              {
                path: "pay/:orderId",
                lazy: page(() => import("./features/payment/PaymentPage.tsx")),
              },
              {
                path: "done/:orderId",
                lazy: page(() => import("./features/payment/DonePage.tsx")),
              },
              {
                path: "settings/account",
                lazy: page(() => import("./features/settings/AccountPage.tsx")),
              },
              {
                lazy: page(() => import("./components/layout/OwnerPages.tsx")),
                children: [
                  { path: "orders", lazy: page(() => import("./features/orders/OrdersPage.tsx")) },
                  { path: "items", lazy: page(() => import("./features/items/ItemsPage.tsx")) },
                  { path: "promos", lazy: page(() => import("./features/promos/PromosPage.tsx")) },
                  {
                    path: "reports",
                    lazy: page(() => import("./features/reports/ReportsPage.tsx")),
                  },
                  {
                    path: "settings",
                    lazy: page(() => import("./features/settings/SettingsPage.tsx")),
                  },
                  {
                    path: "settings/payments",
                    lazy: page(() => import("./features/settings/PaymentSettingsPage.tsx")),
                  },
                  {
                    path: "settings/team",
                    lazy: page(() => import("./features/settings/TeamPage.tsx")),
                  },
                ],
              },
              { path: "*", lazy: page(() => import("./components/layout/NotFoundPage.tsx")) },
            ],
          },
        ],
      },
    ],
  },
];
