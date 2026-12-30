export const PORT = 8807;
export const STRIPE_PORT = 8809;
export const SIGNING_PHRASE = "whsec_end_to_end";

/** Each check has its own shop, which starts empty and signed in with this session. */
export const SHOPS = {
  coreSale: "end-to-end-core-sale",
  ownQr: "end-to-end-own-qr",
  stripe: "end-to-end-stripe",
  promos: "end-to-end-promos",
};
