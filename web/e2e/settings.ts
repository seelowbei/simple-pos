export const PORT = 8807;
export const STRIPE_PORT = 8809;
export const SIGNING_PHRASE = "whsec_end_to_end";

/** Each check has its own shop, which starts empty and signed in with this session. */
export const SHOPS = {
  account: "end-to-end-account",
  coreSale: "end-to-end-core-sale",
  items: "end-to-end-items",
  ownQr: "end-to-end-own-qr",
  stripe: "end-to-end-stripe",
  promos: "end-to-end-promos",
  refunds: "end-to-end-refunds",
  report: "end-to-end-report",
  invoiceEmail: "end-to-end-invoice-email",
  oldOrders: "end-to-end-old-orders",
};
