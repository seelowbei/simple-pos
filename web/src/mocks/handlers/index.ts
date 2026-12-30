import { invoiceHandlers } from "./invoice.ts";
import { itemHandlers } from "./items.ts";
import { orderHandlers } from "./orders.ts";
import { promoHandlers } from "./promos.ts";
import { reportHandlers } from "./reports.ts";
import { settingsHandlers } from "./settings.ts";
import { shopHandlers } from "./shop.ts";
import { teamHandlers } from "./team.ts";

export const handlers = [
  ...shopHandlers,
  ...teamHandlers,
  ...itemHandlers,
  ...promoHandlers,
  ...orderHandlers,
  ...settingsHandlers,
  ...reportHandlers,
  ...invoiceHandlers,
];
