import { useSyncExternalStore } from "react";
import type { Schemas } from "../../lib/api.ts";

export const CART_KEY = "simple-pos.cart";
export const MAX_ITEMS = 50;
export const MAX_QUANTITY = 999;

/** The sale before it is paid. It never holds a price: those come from the server's quote. */
export type Cart = {
  lines: Schemas["CartLine"][];
  /** As typed, so a value that is not a valid percentage can be shown and explained. */
  discount: string;
  promoCode: string;
  /** Sent with this exact cart when it becomes an order, so pressing Pay again after a lost answer does not create a second one. */
  orderKey: string | null;
};

const emptyCart: Cart = { lines: [], discount: "", promoCode: "", orderKey: null };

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
    (cart.orderKey === null || typeof cart.orderKey === "string")
  );
}

function save(cart: Cart) {
  sessionStorage.setItem(CART_KEY, JSON.stringify(cart));
  listeners.forEach((listener) => listener());
}

const edit = (changes: Partial<Cart>) => save({ ...readCart(), ...changes, orderKey: null });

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

/** A quantity of 0 removes the item. Removing the last one starts a new sale. */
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

/** The key for turning this cart into an order. It stays the same until the cart changes. */
export function getOrderKey(): string {
  const cart = readCart();
  const orderKey = cart.orderKey ?? crypto.randomUUID();
  if (!cart.orderKey) save({ ...cart, orderKey });
  return orderKey;
}

/** Call it once the order exists, so paying for the same cart again makes a new order. */
export const forgetOrderKey = () => save({ ...readCart(), orderKey: null });

/** The typed discount as a whole percentage, or null if it is not one. */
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
