import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { createMemoryRouter } from "react-router";
import { expect, test } from "vitest";
import App from "../../App.tsx";
import { demoShop, signedInTo } from "../../mocks/handlers/shop.ts";
import { http } from "../../mocks/http.ts";
import { server } from "../../mocks/server.ts";
import { routes } from "../../router.tsx";

function open(path: string) {
  render(<App router={createMemoryRouter(routes, { initialEntries: [path] })} />);
}

test("the banner shows the environment, and the demo shop in the menus too", async () => {
  server.use(http.get("/api/me", ({ response }) => response(200).json(signedInTo(demoShop))));
  open("/pos");
  expect(await screen.findByText(/^LOCAL ·/)).toBeDefined();
  expect(screen.getByText(/You’re in the shared demo shop/)).toBeDefined();
  await userEvent.click(screen.getByRole("button", { name: "Menu" }));
  const menu = within(screen.getByRole("dialog"));
  expect(menu.getByText("Shared demo shop. Resets at 4:00 am.")).toBeDefined();
});

test("production has no banner outside the demo shop", async () => {
  let asked = false;
  server.use(
    http.get("/api/health", ({ response }) => {
      asked = true;
      return response(200).json({ status: "ok", environment: "production" });
    }),
  );
  open("/pos");
  await screen.findAllByText("Tiong Lane Cafe");
  await waitFor(() => expect(asked).toBe(true));
  expect(screen.queryByText(/LOCAL|STAGING|demo shop/)).toBeNull();
});
