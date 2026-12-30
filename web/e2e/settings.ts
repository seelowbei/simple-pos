export const PORT = 8807;
export const STRIPE_PORT = 8809;
export const SIGNING_PHRASE = "whsec_end_to_end";

/** Each check has its own shop, which starts empty and signed in with this session. */
export const SHOPS = {
  account: "end-to-end-account",
  coreSale: "end-to-end-core-sale",
  items: "end-to-end-items",
  ownQr: "end-to-end-own-qr",
  promos: "end-to-end-promos",
  refunds: "end-to-end-refunds",
  report: "end-to-end-report",
  invoiceEmail: "end-to-end-invoice-email",
  cashierSale: "end-to-end-cashier-sale",
  inviting: "end-to-end-inviting",
  twoShops: "end-to-end-two-shops",
  twoDevices: "end-to-end-two-devices",
};

/** People without a shop of their own. Each starts signed in, in the shop where they are a cashier. */
export const PEOPLE = {
  cashier: { session: "end-to-end-cashier", cashierIn: "cashierSale" },
  invited: { session: "end-to-end-invited", cashierIn: null },
};
