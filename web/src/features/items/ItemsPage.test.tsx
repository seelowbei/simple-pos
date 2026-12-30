import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { HttpResponse } from "msw";
import { createMemoryRouter } from "react-router";
import { beforeEach, expect, test, vi } from "vitest";
import App from "../../App.tsx";
import { items } from "../../mocks/handlers/items.ts";
import { shop, signedInTo } from "../../mocks/handlers/shop.ts";
import { http } from "../../mocks/http.ts";
import { server } from "../../mocks/server.ts";
import ItemsPage from "./ItemsPage.tsx";
import { cropPhoto, openPhoto } from "./photo.ts";

vi.mock("./photo.ts", async (original) => ({
  ...(await original()),
  openPhoto: vi.fn(),
  closePhoto: vi.fn(),
  cropPhoto: vi.fn(),
}));

// Bytes in place of a Blob, because Vitest cannot send a Blob from jsdom.
const jpeg = new TextEncoder().encode("jpeg") as unknown as Blob;
const photoFile = new File(["photo"], "photo.png", { type: "image/png" });

type Call = { method: string; path: string; body: unknown };

let calls: Call[];

beforeEach(() => {
  calls = [];
  vi.mocked(openPhoto).mockResolvedValue(new Image());
  vi.mocked(cropPhoto).mockResolvedValue(jpeg);
  URL.createObjectURL = () => "blob:preview";
  URL.revokeObjectURL = () => {};
  server.events.removeAllListeners();
  server.events.on("request:start", async ({ request }) => {
    if (request.method === "GET") return;
    const isJson = request.headers.get("Content-Type") === "application/json";
    const call: Call = { method: request.method, path: new URL(request.url).pathname, body: null };
    calls.push(call);
    const body = await request.clone().text();
    call.body = isJson ? JSON.parse(body) : body || null;
  });
});

function open(path = "/items") {
  const router = createMemoryRouter([{ path: "/items", element: <ItemsPage /> }], {
    initialEntries: [path],
  });
  render(<App router={router} />);
  return router;
}

const table = async () => within(await screen.findByRole("table"));
const editor = async (name = "Edit item") =>
  within(await screen.findByRole("complementary", { name }));
const field = (label: string) => screen.getByLabelText<HTMLInputElement>(label);
const save = () => userEvent.click(screen.getByRole("button", { name: "Save item" }));

async function retype(label: string, text: string) {
  await userEvent.clear(field(label));
  if (text) await userEvent.type(field(label), text);
}

async function choosePhoto() {
  await userEvent.upload(await screen.findByLabelText("Photo file"), photoFile);
}

test("lists every item with its SKU, price and status", async () => {
  open();
  const rows = (await table()).getAllByRole("row");
  expect(rows).toHaveLength(items.length + 1);
  expect(rows[1]!.textContent).toBe("Kopi ODR-01$1.60On sale");
  expect(rows[5]!.textContent).toBe("BBarley waterDR-06$1.70Hidden");
});

test("announces loading", async () => {
  server.use(http.get("/api/items", () => new Promise<never>(() => {})));
  open();
  expect(await screen.findByText("Loading")).toBeDefined();
});

test("searches by name or SKU", async () => {
  open();
  await table();
  await userEvent.type(field("Search name or SKU"), " fd-01 ");
  expect((await table()).getAllByRole("link").map((link) => link.textContent)).toEqual([
    "Kaya toast set",
  ]);

  await retype("Search name or SKU", "kopi peng");
  expect(screen.getByRole("heading", { name: "No items match “kopi peng”" })).toBeDefined();
  await userEvent.click(screen.getByRole("button", { name: "Clear search" }));
  expect((await table()).getAllByRole("link")).toHaveLength(items.length);
});

test("an empty shop offers to add the first item", async () => {
  server.use(http.get("/api/items", ({ response }) => response(200).json([])));
  open();
  expect(await screen.findByRole("heading", { name: "Add your first item" })).toBeDefined();
  await userEvent.click(screen.getByRole("button", { name: "Add item" }));
  expect(await editor("Add item")).toBeDefined();
});

test("items that did not load can be tried again", async () => {
  server.use(
    http.get(
      "/api/items",
      ({ response }) =>
        response.untyped(
          HttpResponse.json(
            { error: { code: "INTERNAL_ERROR", message: "Oops." } },
            { status: 500 },
          ),
        ),
      { once: true },
    ),
  );
  open();
  expect((await screen.findByRole("alert")).textContent).toContain("Items didn’t load");
  await userEvent.click(screen.getByRole("button", { name: "Try again" }));
  expect((await table()).getAllByRole("link")).toHaveLength(items.length);
});

test("saves only the changed fields, closes and puts focus back on the item", async () => {
  const router = open();
  await userEvent.click((await table()).getByRole("link", { name: "Teh tarik" }));
  await editor();
  expect(router.state.location.search).toBe("?item=item-teh-tarik");
  expect(await screen.findByLabelText("Price, including GST")).toBeDefined();
  expect(field("Price, including GST").value).toBe("$1.90");

  await retype("Price, including GST", "2.10");
  await retype("SKU (optional)", "");
  await save();

  await waitFor(() => expect(router.state.location.search).toBe(""));
  expect(calls).toEqual([
    { method: "PATCH", path: "/api/items/item-teh-tarik", body: { sku: null, price_cents: 210 } },
  ]);
  expect(await screen.findByText("Teh tarik saved.")).toBeDefined();
  await waitFor(() =>
    expect(document.activeElement?.getAttribute("href")).toBe("/items?item=item-teh-tarik"),
  );
});

test("saving reads every items query again", async () => {
  let reads = 0;
  server.use(
    http.get("/api/items", ({ response }) => {
      reads += 1;
      return response(200).json(items);
    }),
  );
  const router = open("/items?item=item-kopi-o");
  await editor();
  await retype("Name", "Kopi O kosong");
  await save();
  await waitFor(() => expect(router.state.location.search).toBe(""));
  expect(reads).toBe(2);
});

test("explains each problem under its field and sends nothing", async () => {
  open("/items?item=item-kopi-o");
  await editor();
  await retype("Name", "");
  await userEvent.clear(await screen.findByLabelText("Price, including GST"));
  await userEvent.type(field("Price, including GST"), "5.5.0");
  await save();

  expect(screen.getByText("Not saved.").parentElement!.textContent).toBe(
    "Not saved. Fix the 2 fields below.",
  );
  expect(screen.getByRole("textbox", { name: "Name", description: "Enter a name." })).toBe(
    document.activeElement,
  );
  const price = screen.getByRole<HTMLInputElement>("textbox", {
    description: "Enter a price, such as 5.50.",
  });
  expect(price.value).toBe("5.5.0");

  await userEvent.type(field("Name"), "K");
  expect(screen.queryByText("Enter a name.")).toBeNull();
  expect(screen.getByText("Not saved.").parentElement!.textContent).toContain(
    "Fix the field below.",
  );
  expect(calls).toEqual([]);
});

test("keeps what was typed when the server does not answer", async () => {
  server.use(
    http.patch("/api/items/{item_id}", ({ response }) => response.untyped(HttpResponse.error())),
  );
  open("/items?item=item-kopi-o");
  await editor();
  await retype("Name", "Kopi O kosong");
  await save();
  expect((await screen.findByText("Not saved.")).parentElement!.textContent).toBe(
    "Not saved. Check your connection and try again.",
  );
  expect(field("Name").value).toBe("Kopi O kosong");
});

test("cannot be saved twice at once", async () => {
  server.use(http.patch("/api/items/{item_id}", () => new Promise<never>(() => {})));
  open("/items?item=item-kopi-o");
  await editor();
  await retype("Name", "Kopi O kosong");
  await save();
  const saving = await screen.findByRole("button", { name: "Saving…" });
  await userEvent.click(saving);
  await userEvent.type(field("Name"), "{Enter}");
  expect(calls).toHaveLength(1);
});

test("adds the item first, then its photo", async () => {
  const router = open("/items?item=new");
  await editor("Add item");
  await userEvent.type(field("Name"), "Milo dinosaur");
  await userEvent.type(await screen.findByLabelText("Price, including GST"), "3.8");
  await choosePhoto();
  await userEvent.click(await screen.findByRole("button", { name: "Use photo" }));
  expect(await screen.findByRole("button", { name: "Replace photo" })).toBeDefined();
  await save();

  await waitFor(() => expect(router.state.location.search).toBe(""));
  expect(calls).toEqual([
    {
      method: "POST",
      path: "/api/items",
      body: { name: "Milo dinosaur", sku: null, price_cents: 380 },
    },
    { method: "PUT", path: "/api/items/item-new/image", body: "jpeg" },
  ]);
});

test("a failed photo upload is tried again without adding the item twice", async () => {
  server.use(
    http.put(
      "/api/items/{item_id}/image",
      ({ response }) =>
        response(429).json({ error: { code: "LIMIT_REACHED", message: "Limit reached." } }),
      { once: true },
    ),
  );
  const router = open("/items?item=new");
  await editor("Add item");
  await userEvent.type(field("Name"), "Milo dinosaur");
  await userEvent.type(await screen.findByLabelText("Price, including GST"), "3.80");
  await choosePhoto();
  await userEvent.click(await screen.findByRole("button", { name: "Use photo" }));
  await save();

  const title = await screen.findByText("The item is saved, but its photo isn’t.");
  expect(title.parentElement!.textContent).toContain("limit of 50 photos a day");
  expect(await editor("Edit item")).toBeDefined();

  await save();
  await waitFor(() => expect(router.state.location.search).toBe(""));
  expect(calls.map(({ method }) => method)).toEqual(["POST", "PUT", "PUT"]);
});

test("removes the photo when the item is saved", async () => {
  const router = open("/items?item=item-kopi-o");
  await userEvent.click(await screen.findByRole("button", { name: "Remove photo" }));
  expect(calls).toEqual([]);
  expect(document.activeElement?.textContent).toBe("Add photo");
  await save();
  await waitFor(() => expect(router.state.location.search).toBe(""));
  expect(calls).toEqual([{ method: "DELETE", path: "/api/items/item-kopi-o/image", body: null }]);
});

test("cancelling the crop keeps the photo as it was", async () => {
  open("/items?item=item-teh-tarik");
  await choosePhoto();
  await userEvent.click(await screen.findByRole("button", { name: "Cancel" }));
  expect(screen.queryByRole("dialog")).toBeNull();
  await waitFor(() => expect(document.activeElement?.textContent).toBe("Add photo"));
  expect(cropPhoto).not.toHaveBeenCalled();
});

test("asks for another file when the browser cannot open the photo", async () => {
  vi.mocked(openPhoto).mockRejectedValue(new Error("Cannot decode."));
  open("/items?item=item-teh-tarik");
  await choosePhoto();
  expect(await screen.findByText("We can’t open that photo. Choose a JPEG or PNG.")).toBeDefined();
});

test("photos cannot be changed in the demo shop", async () => {
  server.use(
    http.get("/api/me", ({ response }) =>
      response(200).json(signedInTo({ ...shop, is_demo: true })),
    ),
  );
  open("/items?item=item-kopi-o");
  await editor();
  expect(await screen.findByLabelText("Price, including GST")).toBeDefined();
  expect(screen.queryByRole("button", { name: /photo/ })).toBeNull();
});

test("the price does not mention GST when the shop is not registered", async () => {
  server.use(
    http.get("/api/me", ({ response }) =>
      response(200).json(signedInTo({ ...shop, gst_registered: false })),
    ),
  );
  open("/items?item=item-kopi-o");
  await screen.findByRole("button", { name: "Replace photo" });
  expect(field("Price").value).toBe("$1.60");
});

test("hides an item and shows it again, keeping what was typed", async () => {
  open("/items?item=item-kopi-o");
  await editor();
  await retype("Name", "Kopi O kosong");
  await userEvent.click(screen.getAllByRole("button", { name: "Hide from the sale page" })[0]!);
  const [show] = await screen.findAllByRole("button", { name: "Show on the sale page" });
  expect(field("Name").value).toBe("Kopi O kosong");
  await userEvent.click(show!);
  await screen.findAllByRole("button", { name: "Hide from the sale page" });
  expect(calls).toEqual([
    { method: "DELETE", path: "/api/items/item-kopi-o", body: null },
    { method: "PATCH", path: "/api/items/item-kopi-o", body: { active: true } },
  ]);
});

test("the browser's Back button closes the editor", async () => {
  const router = open();
  await userEvent.click((await table()).getByRole("link", { name: "Kopi O" }));
  await editor();
  await userEvent.click((await table()).getByRole("link", { name: "Teh tarik" }));
  await waitFor(() => expect(field("Name").value).toBe("Teh tarik"));
  await router.navigate(-1);
  await waitFor(() => expect(screen.queryByRole("complementary")).toBeNull());
  expect(router.state.location.search).toBe("");
});

test("an item that is not in the shop says so", async () => {
  const router = open("/items?item=gone");
  expect(await screen.findByRole("heading", { name: "We can’t find that item" })).toBeDefined();
  await userEvent.click(screen.getByRole("button", { name: "Back to items" }));
  expect(router.state.location.search).toBe("");
});

test("offline, the page says so instead of waiting", async () => {
  vi.spyOn(navigator, "onLine", "get").mockReturnValue(false);
  server.use(
    http.patch("/api/items/{item_id}", ({ response }) => response.untyped(HttpResponse.error())),
  );
  open("/items?item=item-kopi-o");
  await editor();
  await retype("Name", "Kopi O kosong");
  await save();
  expect(await screen.findByText("Not saved.")).toBeDefined();
});

test("asks before adding an item at $0", async () => {
  const router = open("/items?item=new");
  await editor("Add item");
  await userEvent.type(field("Name"), "Tap water");
  await userEvent.type(await screen.findByLabelText("Price, including GST"), "0");
  await save();

  expect(
    await screen.findByRole("alertdialog", { name: "Save this item at $0.00?" }),
  ).toBeDefined();
  await userEvent.click(screen.getByRole("button", { name: "Change price" }));
  await waitFor(() => expect(document.activeElement).toBe(field("Price, including GST")));
  expect(calls).toEqual([]);

  await save();
  await userEvent.click(await screen.findByRole("button", { name: "Save at $0.00" }));
  await waitFor(() => expect(router.state.location.search).toBe(""));
  expect(calls).toEqual([
    {
      method: "POST",
      path: "/api/items",
      body: { name: "Tap water", sku: null, price_cents: 0 },
    },
  ]);
});

test("asks when a price changes to $0", async () => {
  open("/items?item=item-kopi-o");
  await editor();
  await screen.findByLabelText("Price, including GST");
  await retype("Price, including GST", "0");
  await save();
  expect(await screen.findByRole("alertdialog")).toBeDefined();
  expect(calls).toEqual([]);
});

test("does not ask again when the item is already $0", async () => {
  const free = { ...items[0]!, price_cents: 0 };
  server.use(http.get("/api/items", ({ response }) => response(200).json([free])));
  const router = open("/items?item=item-kopi-o");
  await editor();
  await retype("Name", "Tap water");
  await save();
  await waitFor(() => expect(router.state.location.search).toBe(""));
  expect(calls.map(({ body }) => body)).toEqual([{ name: "Tap water" }]);
});

test("a full shop says to hide an item", async () => {
  const full = Array.from({ length: 100 }, (_, n) => ({ ...items[0]!, id: `item-${n}` }));
  server.use(
    http.get("/api/items", ({ response }) => response(200).json(full)),
    http.post("/api/items", ({ response }) =>
      response(429).json({ error: { code: "LIMIT_REACHED", message: "Limit reached." } }),
    ),
  );
  open("/items?item=new");
  expect(await screen.findByText("The shop is full.")).toBeDefined();
  await editor("Add item");
  await userEvent.type(field("Name"), "Teh");
  await userEvent.type(await screen.findByLabelText("Price, including GST"), "1.60");
  await save();
  expect((await screen.findByText("Not saved.")).parentElement!.textContent).toBe(
    "Not saved. The shop already has 100 items on sale. Hide one to make room.",
  );
});

test("the demo shop also names its daily limit", async () => {
  server.use(
    http.get("/api/me", ({ response }) =>
      response(200).json(signedInTo({ ...shop, is_demo: true })),
    ),
    http.post("/api/items", ({ response }) =>
      response(429).json({ error: { code: "LIMIT_REACHED", message: "Limit reached." } }),
    ),
  );
  open("/items?item=new");
  await editor("Add item");
  await userEvent.type(field("Name"), "Teh");
  await userEvent.type(await screen.findByLabelText("Price, including GST"), "1.60");
  await save();
  expect((await screen.findByText("Not saved.")).parentElement!.textContent).toContain(
    "today’s limit of new items",
  );
});
