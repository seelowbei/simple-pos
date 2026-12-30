export const orderLink = (id: string) => `/orders?order=${encodeURIComponent(id)}`;

export const refundLink = (id: string) => `${orderLink(id)}&view=refund`;
