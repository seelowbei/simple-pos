import { act, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { Search } from "lucide-react";
import { afterEach, expect, test, vi } from "vitest";
import { Loading, SkeletonList, SkeletonTableRows } from "./Loading.tsx";
import { StateMessage } from "./StateMessage.tsx";
import { Button } from "./ui/Button.tsx";
import { Table } from "./ui/Table.tsx";

afterEach(() => {
  vi.useRealTimers();
});

test("loading is announced inside a live region that is already on the page", () => {
  vi.useFakeTimers();
  render(
    <Loading label="Loading items">
      <SkeletonList />
    </Loading>,
  );
  const region = screen.getByRole("status");
  expect(region.textContent).toBe("");
  act(() => vi.advanceTimersByTime(100));
  expect(screen.getByRole("status")).toBe(region);
  expect(region.textContent).toBe("Loading items");
});

test("the grey shapes are hidden from screen readers and pulse only when motion is allowed", () => {
  const { container } = render(
    <Loading>
      <Table>
        <tbody>
          <SkeletonTableRows rows={3} columns={4} />
        </tbody>
      </Table>
    </Loading>,
  );
  expect(container.querySelectorAll("td")).toHaveLength(12);
  expect(screen.queryByRole("table")).toBeNull();
  expect(container.querySelector(".motion-safe\\:animate-pulse")).not.toBeNull();
  expect(container.querySelector(".animate-pulse")).toBeNull();
});

test("an empty state is announced politely and offers its action", async () => {
  const onClear = vi.fn();
  render(
    <StateMessage
      icon={Search}
      title="No items match “kopi peng”"
      detail="Check the spelling, or search by SKU."
      action={<Button onClick={onClear}>Clear search</Button>}
    />,
  );
  expect(screen.getByRole("heading", { level: 2 }).textContent).toBe("No items match “kopi peng”");
  expect(screen.getByRole("status").textContent).toContain("Check the spelling");
  expect(screen.queryByRole("alert")).toBeNull();
  await userEvent.click(screen.getByRole("button", { name: "Clear search" }));
  expect(onClear).toHaveBeenCalledOnce();
});

test.each(["warning", "problem"] as const)(
  "a %s state is announced as an alert, without its buttons",
  (tone) => {
    render(
      <StateMessage tone={tone} title="Items didn’t load" action={<Button>Try again</Button>} />,
    );
    expect(screen.getByRole("alert").textContent).toBe("Items didn’t load");
  },
);

test("a neutral error can be announced as an alert and head the page", () => {
  render(<StateMessage icon={Search} alert heading="h1" title="We can’t find that page" />);
  expect(screen.getByRole("alert")).toBeDefined();
  expect(screen.getByRole("heading", { level: 1 })).toBeDefined();
});
