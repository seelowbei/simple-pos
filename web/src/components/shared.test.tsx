import { fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { expect, test, vi } from "vitest";
import { ItemImage } from "./ItemImage.tsx";
import { QuantityStepper } from "./QuantityStepper.tsx";

test("an item without an image shows the first letter of its name", () => {
  render(<ItemImage name="barley water" src={null} />);
  expect(screen.getByText("B")).toBeDefined();
});

test("an image that fails falls back to the letter until the image changes", () => {
  const { container, rerender } = render(<ItemImage name="Kopi O" src="/images/1" />);
  fireEvent.error(container.querySelector("img")!);
  expect(screen.getByText("K")).toBeDefined();

  rerender(<ItemImage name="Kopi O" src="/images/2" />);
  expect(container.querySelector("img")?.getAttribute("src")).toBe("/images/2");
});

test("the stepper changes the quantity by one", async () => {
  const onChange = vi.fn();
  render(<QuantityStepper itemName="Kopi O" value={2} onChange={onChange} />);
  await userEvent.click(screen.getByRole("button", { name: "Add one Kopi O" }));
  await userEvent.click(screen.getByRole("button", { name: "Remove one Kopi O" }));
  expect(onChange.mock.calls).toEqual([[3], [1]]);
});

test("the stepper stops at its limits", () => {
  render(<QuantityStepper itemName="Kopi O" value={2} min={2} max={2} onChange={() => {}} />);
  for (const button of screen.getAllByRole<HTMLButtonElement>("button")) {
    expect(button.disabled).toBe(true);
  }
});
