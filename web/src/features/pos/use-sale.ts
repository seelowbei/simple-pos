import {
  keepPreviousData,
  onlineManager,
  useMutation,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query";
import { useEffect, useState, useSyncExternalStore } from "react";
import { useNavigate } from "react-router";
import { api, ApiError, request, type Schemas } from "../../lib/api.ts";
import { useShop } from "../../lib/shop.ts";
import {
  forgetOrderKey,
  getOrderKey,
  itemCount,
  parseDiscount,
  readCart,
  toRequest,
  useCart,
} from "./cart.ts";

const QUOTE_DELAY_MS = 300;

export type SaleLine = {
  itemId: string;
  /** Null while the item list loads. */
  name: string | null;
  qty: number;
  /** Null until the server or the item list gives it. */
  unitPriceCents: number | null;
  /** The server's amount, or null before the first quote with this item. */
  amountCents: number | null;
  /** The amount is for the quantity before the latest change. */
  amountIsOld: boolean;
  unavailable: boolean;
};

export type SaleStatus = "ready" | "updating" | "problems" | "offline" | "failed";

export const useOnline = () =>
  useSyncExternalStore(
    (listener) => onlineManager.subscribe(listener),
    () => onlineManager.isOnline(),
  );

/**
 * Shares its query key with the items page, so an edit there refreshes this list.
 * Call it once per page: a component that mounts with it after an error loads the items again.
 */
export function useItems() {
  return useQuery({
    queryKey: ["items"],
    queryFn: ({ signal }) => request(api.GET("/api/items", { signal })),
  });
}

export type ItemsQuery = ReturnType<typeof useItems>;

/** Waits for a pause in tapping and typing, so a burst of changes is one request. */
function useSettled(text: string) {
  const [settled, setSettled] = useState(text);
  useEffect(() => {
    const timer = setTimeout(() => setSettled(text), QUOTE_DELAY_MS);
    return () => clearTimeout(timer);
  }, [text]);
  return settled;
}

/** The cart with the server's prices, totals and problems. */
export function useSale({ data: items, isLoading: itemsLoading }: ItemsQuery) {
  const cart = useCart();
  const online = useOnline();
  const { data: shop } = useShop();
  const wanted = toRequest(cart);
  const wantedText = JSON.stringify(wanted);
  const settledText = useSettled(wantedText);

  const quote = useQuery({
    queryKey: ["quote", settledText],
    queryFn: async ({ signal }) => {
      const asked = JSON.parse(settledText) as Schemas["CartIn"];
      const answer = await request(api.POST("/api/cart/quote", { body: asked, signal }));
      return { ...answer, asked, askedText: settledText };
    },
    enabled: (JSON.parse(settledText) as Schemas["CartIn"]).lines.length > 0,
    placeholderData: keepPreviousData,
  });

  const latest = quote.data;
  const isCurrent = latest?.askedText === wantedText;
  const problems = (latest?.problems ?? []).filter(
    (problem) => isCurrent || stillApplies(problem, latest!.asked, wanted),
  );
  const messageFor = (...codes: Schemas["CartProblem"]["code"][]) =>
    problems.find(({ code }) => codes.includes(code))?.message;

  const typedDiscountError =
    parseDiscount(cart.discount) !== null
      ? undefined
      : /^\s*\d+\s*$/.test(cart.discount)
        ? `The discount can be at most ${shop?.max_discount_percent ?? 100}%.`
        : "Enter a whole number, such as 10.";
  const problemCount = problems.length + (typedDiscountError ? 1 : 0);

  let status: SaleStatus;
  if (problemCount > 0) status = "problems";
  else if (isCurrent) status = latest?.totals ? "ready" : "failed";
  else if (!online) status = "offline";
  else if (quote.isError && settledText === wantedText) status = "failed";
  else status = "updating";

  const lines = cart.lines.map(({ item_id, qty }): SaleLine => {
    const priced = latest?.lines.find((line) => line.item_id === item_id);
    const item = items?.find(({ id }) => id === item_id);
    return {
      itemId: item_id,
      name: priced?.name ?? item?.name ?? (itemsLoading ? null : "Unknown item"),
      qty,
      unitPriceCents: priced?.unit_price_cents ?? item?.price_cents ?? null,
      amountCents: priced?.amount_cents ?? null,
      amountIsOld: priced?.qty !== qty,
      unavailable: problems.some((problem) => problem.item_id === item_id),
    };
  });

  return {
    cart,
    lines,
    count: itemCount(cart),
    online,
    status,
    /** While updating, these are the totals from before the latest change. */
    totals: status === "ready" || status === "updating" ? (latest?.totals ?? null) : null,
    problemCount,
    /** Too large is about the whole sale, so it has no line or field to mark. */
    saleProblem: messageFor("ORDER_TOO_LARGE"),
    discountError: typedDiscountError ?? messageFor("DISCOUNT_TOO_HIGH"),
    promoError: messageFor("PROMO_INVALID", "PROMO_USED_UP"),
    retry: () => void quote.refetch(),
  };
}

export type Sale = ReturnType<typeof useSale>;

/** Whether a problem from the last quote is worth showing until the next one arrives. */
function stillApplies(
  { code, item_id }: Schemas["CartProblem"],
  before: Schemas["CartIn"],
  now: Schemas["CartIn"],
) {
  switch (code) {
    case "ITEM_UNAVAILABLE":
      return now.lines.some((line) => line.item_id === item_id);
    case "DISCOUNT_TOO_HIGH":
      return now.discount_percent === before.discount_percent;
    case "PROMO_INVALID":
    case "PROMO_USED_UP":
      return now.promo_code === before.promo_code;
    case "ORDER_TOO_LARGE":
      return false;
  }
}

/** Creates the order and opens its payment page. The cart stays, so cancelling the order returns to it. */
export function usePay() {
  const cart = useCart();
  const navigate = useNavigate();
  const queryClient = useQueryClient();

  const createOrder = useMutation({
    mutationFn: (cartText: string) =>
      request(
        api.POST("/api/orders", {
          params: { header: { "Idempotency-Key": getOrderKey() } },
          body: JSON.parse(cartText) as Schemas["CartIn"],
        }),
      ),
    onError: (error) => {
      if (!(error instanceof ApiError) || error.status !== 422) return;
      void queryClient.invalidateQueries({ queryKey: ["quote"] });
      void queryClient.invalidateQueries({ queryKey: ["items"] });
    },
  });

  return {
    paying: createOrder.isPending,
    /** Hidden once the cart changes, because it was about the cart before. */
    error: createOrder.variables === JSON.stringify(toRequest(cart)) ? createOrder.error : null,
    pay: () =>
      createOrder.mutate(JSON.stringify(toRequest(readCart())), {
        onSuccess: (order) => {
          forgetOrderKey();
          void navigate(`/pay/${order.id}`);
        },
      }),
  };
}

export type Payment = ReturnType<typeof usePay>;
