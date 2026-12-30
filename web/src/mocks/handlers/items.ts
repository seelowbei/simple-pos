import { HttpResponse } from "msw";
import type { Schemas } from "../../lib/api.ts";
import { http, notFound } from "../http.ts";

const image =
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 320 320"><path fill="#e9c9a0" d="M0 0h320v320H0z"/><circle cx="160" cy="160" r="90" fill="#6b3f22"/></svg>';

export const items: Schemas["ItemOut"][] = [
  {
    id: "item-kopi-o",
    name: "Kopi O",
    sku: "DR-01",
    price_cents: 160,
    image_url: "/api/images/image-kopi-o",
    active: true,
  },
  {
    id: "item-teh-tarik",
    name: "Teh tarik",
    sku: "DR-03",
    price_cents: 190,
    image_url: null,
    active: true,
  },
  {
    id: "item-kaya-toast",
    name: "Kaya toast set",
    sku: "FD-01",
    price_cents: 480,
    image_url: null,
    active: true,
  },
  {
    id: "item-curry-puff",
    name: "Curry puff",
    sku: null,
    price_cents: 220,
    image_url: null,
    active: true,
  },
  {
    id: "item-barley-water",
    name: "Barley water",
    sku: "DR-06",
    price_cents: 170,
    image_url: null,
    active: false,
  },
];

/** Not in the list, because the mocks do not save changes, but its photo can be uploaded. */
const newItem: Schemas["ItemOut"] = {
  id: "item-new",
  name: "New item",
  sku: null,
  price_cents: 100,
  image_url: null,
  active: true,
};

const find = (id: string) => [...items, newItem].find((item) => item.id === id);

export const itemHandlers = [
  http.get("/api/items", ({ response }) => response(200).json(items)),
  http.post("/api/items", async ({ request, response }) => {
    const { name, sku = null, price_cents } = await request.json();
    return response(201).json({ ...newItem, name, sku, price_cents });
  }),
  http.patch("/api/items/{item_id}", async ({ params, request, response }) => {
    const item = find(params.item_id);
    if (!item) return response(404).json(notFound);
    return response(200).json({ ...item, ...(await request.json()) });
  }),
  http.delete("/api/items/{item_id}", ({ params, response }) => {
    const item = find(params.item_id);
    if (!item) return response(404).json(notFound);
    return response(200).json({ ...item, active: false });
  }),
  http.put("/api/items/{item_id}/image", ({ params, response }) => {
    const item = find(params.item_id);
    if (!item) return response(404).json(notFound);
    return response(200).json({ ...item, image_url: "/api/images/image-new" });
  }),
  http.delete("/api/items/{item_id}/image", ({ params, response }) => {
    const item = find(params.item_id);
    if (!item) return response(404).json(notFound);
    return response(200).json({ ...item, image_url: null });
  }),
  http.get("/api/images/{image_id}", ({ response }) =>
    response.untyped(new HttpResponse(image, { headers: { "Content-Type": "image/svg+xml" } })),
  ),
];
