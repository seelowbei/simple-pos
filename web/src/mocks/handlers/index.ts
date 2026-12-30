import { invoiceHandlers } from "./invoice.ts";
import { itemHandlers } from "./items.ts";
import { orderHandlers } from "./orders.ts";
import { promoHandlers } from "./promos.ts";
import { reportHandlers } from "./reports.ts";
import { settingsHandlers } from "./settings.ts";
import { shopHandlers } from "./shop.ts";

export const handlers = [
  ...shopHandlers,
  ...itemHandlers,
  ...promoHandlers,
  ...orderHandlers,
  ...settingsHandlers,
  ...reportHandlers,
  ...invoiceHandlers,
];
