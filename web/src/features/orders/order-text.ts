import { ApiError } from "../../lib/api.ts";
import { formatCents } from "../../lib/money.ts";
import type { Order, OrderSummary, PaymentWarning } from "./orders-api.ts";

type PaymentMethod = NonNullable<Order["payment_method"]>;

export const paymentMethodText: Record<PaymentMethod, string> = {
  cash: "Cash",
  paynow_stripe: "PayNow, Stripe",
  paynow_manual: "PayNow, own QR",
  none: "No payment",
};

const paymentMethodInSentence: Record<PaymentMethod, string> = {
  ...paymentMethodText,
  cash: "cash",
  none: "no payment",
};

export const timeAndMethod = (time: string, { payment_method }: OrderSummary) =>
  payment_method ? `${time}, ${paymentMethodInSentence[payment_method]}` : time;

export type OrderState = "unpaid" | "paid" | "part_refunded" | "refunded" | "cancelled";

type Refundable = Pick<OrderSummary, "status" | "refunded_cents"> & { total_cents: number };

export function orderState({ status, refunded_cents, total_cents }: Refundable): OrderState {
  if (status === "pending") return "unpaid";
  if (status === "cancelled") return "cancelled";
  if (refunded_cents === 0) return "paid";
  return refunded_cents < total_cents ? "part_refunded" : "refunded";
}

export const canRefund = ({ status, refunded_cents, totals }: Order) =>
  status === "paid" && refunded_cents < totals.total_cents;

export function warningText({ reason, order_status, amount_cents }: PaymentWarning): string {
  const amount = formatCents(amount_cents);
  if (reason === "access_lost") {
    return `This order was cancelled because we lost access to your Stripe account. The customer may have paid ${amount} first. Check your Stripe dashboard.`;
  }
  const when = order_status === "cancelled" ? "cancelled" : "paid another way";
  return `A ${amount} Stripe payment arrived after the order was ${when}. Refund it in your Stripe dashboard.`;
}

export function adviceFor(error: unknown): string {
  switch (error instanceof ApiError ? error.code : "UNKNOWN") {
    case "NETWORK":
      return "Check your connection and try again.";
    case "NOT_FOUND":
      return "This order is no longer in the shop.";
    case "NOTHING_TO_REFUND":
      return "These items may already be refunded. Check the quantities and try again.";
    case "REFUND_CHANGED":
      return "The amount has changed. Check the new amount, then refund again.";
    case "VALIDATION":
      return "Check the quantities and the reason, then try again.";
    default:
      return "Something went wrong on our side. Try again.";
  }
}

export const isUncertain = (error: unknown) =>
  error instanceof ApiError && ["NETWORK", "UNKNOWN", "INTERNAL_ERROR"].includes(error.code);
