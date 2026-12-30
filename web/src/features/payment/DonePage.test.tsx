import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { createMemoryRouter } from "react-router";
import { expect, test, vi } from "vitest";
import { HttpResponse } from "msw";
import App from "../../App.tsx";
import { orders } from "../../mocks/handlers/orders.ts";
import { http } from "../../mocks/http.ts";
import { server } from "../../mocks/server.ts";
import { routes } from "../../router.tsx";

const open = (id: string) =>
  render(<App router={createMemoryRouter(routes, { initialEntries: [`/done/${id}`] })} />);

test("a paid order shows the change and its invoice", async () => {
  const order = orders.find(({ id }) => id === "order-1047")!;
  server.use(
    http.get("/api/orders/{order_id}", ({ response }) =>
      response(200).json({ ...order, paid_at: "2026-12-29T08:12:00Z" }),
    ),
  );
  open("order-1047");
  expect(await screen.findByRole("heading", { name: "$12.85 paid" })).toBeDefined();
  expect(screen.getByText("ORD-001047, cash, 4:12 pm")).toBeDefined();
  expect(screen.getByText("$2.15")).toBeDefined();
  expect(await screen.findByRole("img", { name: "QR that opens the invoice" })).toBeDefined();
  const invoice = screen.getByRole<HTMLAnchorElement>("link", { name: "Open invoice" });
  expect(invoice.href).toBe(`${window.location.origin}/invoice#mock-token`);
  expect(screen.getAllByRole("link", { name: "New sale" })[0]?.getAttribute("href")).toBe("/pos");
});

test("Copy link copies the invoice address, or says that it could not", async () => {
  const user = userEvent.setup();
  open("order-1047");
  await user.click(await screen.findByRole("button", { name: "Copy link" }));
  expect(await screen.findByRole("button", { name: "Link copied" })).toBeDefined();
  expect(await navigator.clipboard.readText()).toBe(`${window.location.origin}/invoice#mock-token`);
  vi.spyOn(navigator.clipboard, "writeText").mockRejectedValue(new Error("blocked"));
  await user.click(screen.getByRole("button", { name: "Link copied" }));
  expect(await screen.findByText(/The link wasn’t copied/)).toBeDefined();
});

test("an unpaid order links back to its payment", async () => {
  open("order-1048");
  expect(await screen.findByRole("heading", { name: "This order isn’t paid yet" })).toBeDefined();
  const link = screen.getByRole("link", { name: "Go to payment" });
  expect(link.getAttribute("href")).toBe("/pay/order-1048");
});

test("an unknown order is not found", async () => {
  open("order-none");
  expect(await screen.findByRole("heading", { name: "We can’t find that order" })).toBeDefined();
});

test("an order that did not load can be tried again", async () => {
  server.use(
    http.get(
      "/api/orders/{order_id}",
      () => HttpResponse.json({ error: { code: "INTERNAL_ERROR", message: "x" } }, { status: 500 }),
      { once: true },
    ),
  );
  open("order-1047");
  await userEvent.click(await screen.findByRole("button", { name: "Try again" }));
  expect(await screen.findByRole("heading", { name: "$12.85 paid" })).toBeDefined();
});
