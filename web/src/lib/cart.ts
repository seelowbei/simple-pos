import { useSyncExternalStore } from "react";
import type { Schemas } from "./api.ts";

export const CART_KEY = "simple-pos.cart";
export const MAX_ITEMS = 50;
export const MAX_QUANTITY = 999;

export type Cart = {
  lines: Schemas["CartLine"][];
  discount: string;
  promoCode: string;
  /** Reset only when the cart changes or its order exists, or a retried Pay creates a second order. */
  orderKey: string | null;
  /** The order last made from this cart, until the cart changes. */
  orderId: string | null;
};

const emptyCart: Cart = { lines: [], discount: "", promoCode: "", orderKey: null, orderId: null };

const listeners = new Set<() => void>();
let cached: { raw: string | null; cart: Cart } = { raw: null, cart: emptyCart };

/** `sessionStorage` is the only copy, so removing the entry anywhere empties the cart. */
export function readCart(): Cart {
  const raw = sessionStorage.getItem(CART_KEY);
  if (raw !== cached.raw) cached = { raw, cart: parseCart(raw) };
  return cached.cart;
}

function parseCart(raw: string | null): Cart {
  try {
    const saved: unknown = JSON.parse(raw ?? "null");
    return isCart(saved) ? saved : emptyCart;
  } catch {
    return emptyCart;
  }
}

function isCart(value: unknown): value is Cart {
  const cart = value as Partial<Cart> | null;
  return (
    Array.isArray(cart?.lines) &&
    cart.lines.every(
      (line) =>
        typeof line?.item_id === "string" &&
        Number.isInteger(line.qty) &&
        line.qty >= 1 &&
        line.qty <= MAX_QUANTITY,
    ) &&
    typeof cart.discount === "string" &&
    typeof cart.promoCode === "string" &&
    (cart.orderKey === null || typeof cart.orderKey === "string") &&
    (cart.orderId === null || typeof cart.orderId === "string")
  );
}

function save(cart: Cart) {
  sessionStorage.setItem(CART_KEY, JSON.stringify(cart));
  listeners.forEach((listener) => listener());
}

const edit = (changes: Partial<Cart>) =>
  save({ ...readCart(), ...changes, orderKey: null, orderId: null });

export function useCart(): Cart {
  return useSyncExternalStore(subscribe, readCart);
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export const quantityOf = (cart: Cart, itemId: string) =>
  cart.lines.find((line) => line.item_id === itemId)?.qty ?? 0;

export const itemCount = (cart: Cart) => cart.lines.reduce((sum, line) => sum + line.qty, 0);

export function setQuantity(itemId: string, quantity: number) {
  const { lines } = readCart();
  const qty = Math.min(quantity, MAX_QUANTITY);
  if (qty < 1) {
    const left = lines.filter((line) => line.item_id !== itemId);
    if (left.length === 0) clearCart();
    else edit({ lines: left });
  } else if (lines.some((line) => line.item_id === itemId)) {
    edit({ lines: lines.map((line) => (line.item_id === itemId ? { ...line, qty } : line)) });
  } else if (lines.length < MAX_ITEMS) {
    edit({ lines: [...lines, { item_id: itemId, qty }] });
  }
}

export const addItem = (itemId: string) => setQuantity(itemId, quantityOf(readCart(), itemId) + 1);

export const setDiscount = (discount: string) => edit({ discount });

export const setPromoCode = (promoCode: string) => edit({ promoCode });

export function clearCart() {
  sessionStorage.removeItem(CART_KEY);
  listeners.forEach((listener) => listener());
}

export function getOrderKey(): string {
  const cart = readCart();
  const orderKey = cart.orderKey ?? crypto.randomUUID();
  if (!cart.orderKey) save({ ...cart, orderKey });
  return orderKey;
}

export const linkOrder = (orderId: string) => save({ ...readCart(), orderKey: null, orderId });

/** Keeps a cart that belongs to another sale, such as one started while this order was unpaid. */
export function clearPaidCart(orderId: string) {
  if (readCart().orderId === orderId) clearCart();
}

export function parseDiscount(discount: string): number | null {
  const text = discount.trim();
  if (text === "") return 0;
  if (!/^\d+$/.test(text)) return null;
  const percent = Number(text);
  return percent <= 100 ? percent : null;
}

export const toRequest = (cart: Cart): Schemas["CartIn"] => ({
  lines: cart.lines,
  discount_percent: parseDiscount(cart.discount) ?? 0,
  promo_code: cart.promoCode.trim().toUpperCase() || null,
});
