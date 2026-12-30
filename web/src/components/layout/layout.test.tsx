import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router";
import { expect, test, vi } from "vitest";
import { ownerNavItems } from "./nav-items.ts";
import { PhoneHeader } from "./PhoneHeader.tsx";
import { PhoneMenu } from "./PhoneMenu.tsx";
import { TopMenu } from "./TopMenu.tsx";

test("the top menu marks the current page, including its sub-pages", () => {
  render(
    <MemoryRouter initialEntries={["/settings/payments"]}>
      <TopMenu
        shopName="Tiong Lane Cafe"
        shops={[]}
        navItems={ownerNavItems}
        onSignOut={() => {}}
      />
    </MemoryRouter>,
  );
  expect(screen.getByRole("link", { current: "page" }).textContent).toBe("Settings");
});

test("the phone menu opens, and closes when a page is chosen", async () => {
  render(
    <MemoryRouter initialEntries={["/pos"]}>
      <PhoneMenu
        shopName="Tiong Lane Cafe"
        shops={[]}
        navItems={ownerNavItems}
        onSignOut={() => {}}
      />
    </MemoryRouter>,
  );
  await userEvent.click(screen.getByRole("button", { name: "Menu" }));
  expect(screen.getByRole("dialog", { name: "Tiong Lane Cafe" })).toBeDefined();

  await userEvent.click(screen.getByRole("link", { name: "Orders" }));
  expect(screen.queryByRole("dialog")).toBeNull();
});

test("signing out from the phone menu calls the handler", async () => {
  const onSignOut = vi.fn();
  render(
    <MemoryRouter>
      <PhoneMenu
        shopName="Tiong Lane Cafe"
        shops={[]}
        navItems={ownerNavItems}
        onSignOut={onSignOut}
      />
    </MemoryRouter>,
  );
  await userEvent.click(screen.getByRole("button", { name: "Menu" }));
  await userEvent.click(screen.getByRole("button", { name: "Sign out" }));
  expect(onSignOut).toHaveBeenCalledOnce();
});

test("the phone header shows a back arrow only when it can go back", async () => {
  const onBack = vi.fn();
  const { rerender } = render(<PhoneHeader title="Edit item" onBack={onBack} />);
  await userEvent.click(screen.getByRole("button", { name: "Back" }));
  expect(onBack).toHaveBeenCalledOnce();

  rerender(<PhoneHeader title="Items" />);
  expect(screen.queryByRole("button", { name: "Back" })).toBeNull();
});
