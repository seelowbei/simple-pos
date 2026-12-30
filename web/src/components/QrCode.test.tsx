import { QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor } from "@testing-library/react";
import { HttpResponse } from "msw";
import type { ReactNode } from "react";
import { expect, test } from "vitest";
import { createQueryClient } from "../lib/query-client.ts";
import { drawQr } from "../lib/qr.ts";
import { demoShop, shop, signedInTo } from "../mocks/handlers/shop.ts";
import { http } from "../mocks/http.ts";
import { server } from "../mocks/server.ts";
import { QrCode, SystemPayNowQr } from "./QrCode.tsx";

function show(children: ReactNode) {
  const client = createQueryClient();
  render(<QueryClientProvider client={client}>{children}</QueryClientProvider>);
  return client;
}

const serveShop = (answer: typeof shop) =>
  server.use(http.get("/api/me", ({ response }) => response(200).json(signedInTo(answer))));

const failedShop = http.get("/api/me", ({ response }) =>
  response.untyped(HttpResponse.json(null, { status: 404 })),
);

test("the QR stays light in both themes, with a border around it", async () => {
  show(<QrCode data="https://example.com" label="Example QR" />);
  const qr = await screen.findByRole("img", { name: "Example QR" });
  const { size, path } = drawQr("https://example.com");
  expect(qr.classList.contains("always-light")).toBe(true);
  expect(qr.getAttribute("viewBox")).toBe(`-4 -4 ${size + 8} ${size + 8}`);
  expect(qr.querySelector("path")?.getAttribute("d")).toBe(path);
});

test.each([
  ["the demo shop", () => serveShop(demoShop), true],
  ["any other shop", () => serveShop(shop), false],
  ["a shop that didn’t load", () => server.use(failedShop), true],
])(
  "the PayNow QR of %s is labelled as a demo only when it should be",
  async (_, serve, labelled) => {
    serve();
    const client = show(<SystemPayNowQr data="Mock QR: do not pay" label="PayNow QR" />);
    expect(await screen.findByRole("img", { name: "PayNow QR" })).toBeDefined();
    await waitFor(() => expect(client.isFetching()).toBe(0));
    await waitFor(() => expect(screen.queryByText("Demo: do not pay") !== null).toBe(labelled));
  },
);
