import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api, request, type Schemas } from "../../lib/api.ts";

export type Item = Schemas["ItemOut"];
export type ItemFields = Schemas["ItemCreate"];

/** The item was saved, but its photo was not. */
export class PhotoNotSavedError extends Error {
  readonly item: Item;

  constructor(item: Item, cause: unknown) {
    super("The photo was not saved.", { cause });
    this.name = "PhotoNotSavedError";
    this.item = item;
  }
}

/** Offline, TanStack Query would wait without an error. This makes the page say so instead. */
const networkMode = "always";

export function useItems() {
  return useQuery({
    queryKey: ["items"],
    queryFn: ({ signal }) => request(api.GET("/api/items", { signal })),
    networkMode,
  });
}

type SaveItem = {
  /** The item as last saved, or null for a new one. */
  item: Item | null;
  fields: ItemFields;
  /** A new JPEG, null to remove the photo, or undefined to leave it as it is. */
  photo: Blob | null | undefined;
};

export function useSaveItem() {
  return useItemMutation(async ({ item, fields, photo }: SaveItem) => {
    const saved = item ? await updateFields(item, fields) : await createItem(fields);
    if (photo === undefined) return saved;
    try {
      return await (photo ? uploadPhoto(saved.id, photo) : removePhoto(saved.id));
    } catch (error) {
      throw new PhotoNotSavedError(saved, error);
    }
  });
}

export function useSetItemActive() {
  return useItemMutation(({ id, active }: { id: string; active: boolean }) => {
    const params = { path: { item_id: id } };
    return active
      ? request(api.PATCH("/api/items/{item_id}", { params, body: { active } }))
      : request(api.DELETE("/api/items/{item_id}", { params }));
  });
}

function useItemMutation<Input>(mutationFn: (input: Input) => Promise<Item>) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn,
    networkMode,
    // After errors too: the item may be saved without its photo, or changed in another tab.
    onSettled: () => queryClient.invalidateQueries({ queryKey: ["items"] }),
  });
}

const createItem = (body: ItemFields) => request(api.POST("/api/items", { body }));

async function updateFields(item: Item, fields: ItemFields): Promise<Item> {
  const body: Schemas["ItemUpdate"] = {};
  if (fields.name !== item.name) body.name = fields.name;
  if (fields.sku !== item.sku) body.sku = fields.sku;
  if (fields.price_cents !== item.price_cents) body.price_cents = fields.price_cents;
  if (Object.keys(body).length === 0) return item;
  return request(
    api.PATCH("/api/items/{item_id}", { params: { path: { item_id: item.id } }, body }),
  );
}

const uploadPhoto = (id: string, photo: Blob) =>
  request(
    api.PUT("/api/items/{item_id}/image", {
      params: { path: { item_id: id } },
      headers: { "Content-Type": "image/jpeg" },
      // The generated type for a file is `string`.
      body: photo as unknown as string,
      bodySerializer: (body) => body,
    }),
  );

const removePhoto = (id: string) =>
  request(api.DELETE("/api/items/{item_id}/image", { params: { path: { item_id: id } } }));
