import { HttpResponse } from "msw";
import { expect, expectTypeOf, test } from "vitest";
import { items } from "../mocks/handlers/items.ts";
import { http } from "../mocks/http.ts";
import { server } from "../mocks/server.ts";
import { api, ApiError, request, type Schemas } from "./api.ts";

test("returns the data of a successful request", async () => {
  const result = await request(api.GET("/api/items"));
  expectTypeOf(result).toEqualTypeOf<Schemas["ItemOut"][]>();
  expect(result).toEqual(items);
});

test("returns nothing for a 204", async () => {
  expect(await request(api.POST("/api/auth/logout"))).toBeUndefined();
});

test("sends path parameters and a JSON body", async () => {
  const item = await request(
    api.PATCH("/api/items/{item_id}", {
      params: { path: { item_id: "item-kopi-o" } },
      body: { price_cents: 170 },
    }),
  );
  expect(item).toEqual({ ...items[0], price_cents: 170 });
});

test("turns an API error into an ApiError with its code and message", async () => {
  server.use(
    http.get("/api/me", ({ response }) =>
      response(401).json({ error: { code: "NOT_SIGNED_IN", message: "Sign in first." } }),
    ),
  );
  const error = await request(api.GET("/api/me")).catch((e: unknown) => e);
  expect(error).toBeInstanceOf(ApiError);
  expect(error).toMatchObject({ code: "NOT_SIGNED_IN", message: "Sign in first.", status: 401 });
});

test("an error page without the API's error shape is UNKNOWN", async () => {
  server.use(
    http.get("/api/me", ({ response }) =>
      response.untyped(HttpResponse.html("<h1>Error 1102</h1>", { status: 503 })),
    ),
  );
  await expect(request(api.GET("/api/me"))).rejects.toMatchObject({ code: "UNKNOWN", status: 503 });
});

test("an unreadable answer is UNKNOWN", async () => {
  server.use(
    http.get("/api/me", ({ response }) => response.untyped(HttpResponse.html("<!doctype html>"))),
  );
  await expect(request(api.GET("/api/me"))).rejects.toMatchObject({ code: "UNKNOWN" });
});

test("no answer from the server is NETWORK", async () => {
  server.use(http.get("/api/me", ({ response }) => response.untyped(HttpResponse.error())));
  await expect(request(api.GET("/api/me"))).rejects.toMatchObject({ code: "NETWORK", status: 0 });
});

test("a cancelled request stays an AbortError", async () => {
  const controller = new AbortController();
  controller.abort();
  const call = request(api.GET("/api/me", { signal: controller.signal }));
  await expect(call).rejects.toMatchObject({ name: "AbortError" });
});
