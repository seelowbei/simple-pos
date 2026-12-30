import type { Schemas } from "../../lib/api.ts";
import { http, notFound } from "../http.ts";

const promo: Schemas["PromoOut"] = {
  id: "promo-welcome2",
  code: "WELCOME2",
  type: "fixed",
  value: 200,
  max_uses: 100,
  used_count: 12,
  starts_on: "2026-12-01",
  ends_on: null,
  min_spend_cents: 1000,
  status: "active",
};

export const promos: Schemas["PromoOut"][] = [
  promo,
  {
    ...promo,
    id: "promo-kopi10",
    code: "KOPI10",
    type: "percent",
    value: 10,
    max_uses: 50,
    used_count: 50,
    min_spend_cents: 0,
    status: "used_up",
  },
  {
    ...promo,
    id: "promo-dec25",
    code: "DEC25",
    max_uses: null,
    used_count: 31,
    ends_on: "2026-12-25",
    status: "ended",
  },
  {
    ...promo,
    id: "promo-cny5",
    code: "CNY5",
    value: 500,
    max_uses: null,
    used_count: 0,
    starts_on: "2027-02-01",
    ends_on: "2027-02-28",
    min_spend_cents: 3000,
    status: "scheduled",
  },
  {
    ...promo,
    id: "promo-opening5",
    code: "OPENING5",
    type: "percent",
    value: 5,
    max_uses: 50,
    starts_on: null,
    min_spend_cents: 0,
    status: "inactive",
  },
];

const invalid = {
  error: { code: "VALIDATION", message: "Check the details." },
} as const;

const find = (id: string) => promos.find((item) => item.id === id);

export const promoHandlers = [
  http.get("/api/promos", ({ response }) => response(200).json(promos)),
  http.post("/api/promos", async ({ request, response }) => {
    const { code, type, value, ...rest } = await request.json();
    if (promos.some((item) => item.code === code?.toUpperCase())) {
      return response(422).json(invalid);
    }
    return response(201).json({
      id: "promo-new",
      code: code?.toUpperCase() ?? "NEWCODE1",
      type,
      value,
      max_uses: rest.max_uses ?? null,
      used_count: 0,
      starts_on: rest.starts_on ?? null,
      ends_on: rest.ends_on ?? null,
      min_spend_cents: rest.min_spend_cents ?? 0,
      status: "active",
    });
  }),
  http.patch("/api/promos/{promo_id}", async ({ params, request, response }) => {
    const found = find(params.promo_id);
    if (!found) return response(404).json(notFound);
    const changes = await request.json();
    if (changes.max_uses && changes.max_uses < found.used_count) {
      return response(422).json(invalid);
    }
    return response(200).json({ ...found, ...changes });
  }),
  http.delete("/api/promos/{promo_id}", ({ params, response }) => {
    const found = find(params.promo_id);
    if (!found) return response(404).json(notFound);
    return response(200).json({ ...found, status: "inactive" });
  }),
];
