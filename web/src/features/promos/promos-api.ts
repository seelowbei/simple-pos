import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api, request, type Schemas } from "../../lib/api.ts";

export type Promo = Schemas["PromoOut"];
export type PromoTerms = Required<Schemas["PromoUpdate"]>;
export type NewPromo = Pick<Schemas["PromoCreate"], "code" | "type" | "value"> & PromoTerms;

/** By default TanStack Query waits silently while offline, so no error would show. */
const networkMode = "always";

export function usePromos() {
  return useQuery({
    queryKey: ["promos"],
    queryFn: ({ signal }) => request(api.GET("/api/promos", { signal })),
    networkMode,
  });
}

export function useCreatePromo() {
  return usePromoMutation((body: NewPromo) => request(api.POST("/api/promos", { body })));
}

export function useUpdatePromo() {
  return usePromoMutation(async ({ promo, terms }: { promo: Promo; terms: PromoTerms }) => {
    const body: Schemas["PromoUpdate"] = {};
    if (terms.max_uses !== promo.max_uses) body.max_uses = terms.max_uses;
    if (terms.starts_on !== promo.starts_on) body.starts_on = terms.starts_on;
    if (terms.ends_on !== promo.ends_on) body.ends_on = terms.ends_on;
    if (terms.min_spend_cents !== promo.min_spend_cents) {
      body.min_spend_cents = terms.min_spend_cents;
    }
    if (Object.keys(body).length === 0) return promo;
    const params = { path: { promo_id: promo.id } };
    return request(api.PATCH("/api/promos/{promo_id}", { params, body }));
  });
}

export function useDeactivatePromo() {
  return usePromoMutation((id: string) =>
    request(api.DELETE("/api/promos/{promo_id}", { params: { path: { promo_id: id } } })),
  );
}

function usePromoMutation<Input>(mutationFn: (input: Input) => Promise<Promo>) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn,
    networkMode,
    // After errors too: the code may have been used or changed since the list was read.
    onSettled: () => queryClient.invalidateQueries({ queryKey: ["promos"] }),
  });
}
