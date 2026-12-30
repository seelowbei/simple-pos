import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { expect, test, vi } from "vitest";
import { Button } from "./Button.tsx";
import { CheckboxField } from "./CheckboxField.tsx";
import { Input } from "./controls.tsx";
import { Field } from "./Field.tsx";
import { Notice } from "./Notice.tsx";
import { StatusBadge } from "./StatusBadge.tsx";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "./Tabs.tsx";

test("a busy button ignores presses and does not submit its form", async () => {
  const onClick = vi.fn();
  const onSubmit = vi.fn((event: React.FormEvent) => event.preventDefault());
  render(
    <form onSubmit={onSubmit}>
      <Button type="submit" busy onClick={onClick}>
        Save item
      </Button>
    </form>,
  );
  await userEvent.click(screen.getByRole("button", { name: "Save item" }));
  expect(onClick).not.toHaveBeenCalled();
  expect(onSubmit).not.toHaveBeenCalled();
});

test("a button does not submit a form unless asked to", () => {
  render(<Button>Replace</Button>);
  expect(screen.getByRole("button").getAttribute("type")).toBe("button");
});

test("a field links its label, error and hint to the control", () => {
  render(
    <Field label="Name" error="Enter a name." hint="Shown on invoices.">
      {(control) => <Input {...control} />}
    </Field>,
  );
  const input = screen.getByRole("textbox", {
    name: "Name",
    description: "Enter a name. Shown on invoices.",
  });
  expect(input.getAttribute("aria-invalid")).toBe("true");
});

test("a field without an error is not marked invalid", () => {
  render(<Field label="Name">{(control) => <Input {...control} />}</Field>);
  expect(screen.getByLabelText("Name").hasAttribute("aria-invalid")).toBe(false);
});

test("pressing a checkbox label ticks it", async () => {
  render(<CheckboxField label="This shop is GST-registered" />);
  await userEvent.click(screen.getByText("This shop is GST-registered"));
  expect(screen.getByRole<HTMLInputElement>("checkbox").checked).toBe(true);
});

test("a problem notice is announced as an alert", () => {
  render(<Notice tone="problem">Not saved.</Notice>);
  expect(screen.getByRole("alert").textContent).toBe("Not saved.");
});

test("a warning notice interrupts only when it is an error", () => {
  const { rerender } = render(<Notice tone="warning">You’re offline.</Notice>);
  expect(screen.getByRole("status").textContent).toBe("You’re offline.");
  rerender(
    <Notice tone="warning" alert>
      You’re offline.
    </Notice>,
  );
  expect(screen.getByRole("alert").textContent).toBe("You’re offline.");
});

test.each(["good", "warning", "problem", "neutral"] as const)(
  "a %s status has an icon beside its text",
  (tone) => {
    render(<StatusBadge tone={tone}>Status</StatusBadge>);
    expect(screen.getByText("Status").querySelector("svg")).not.toBeNull();
  },
);

test("tabs switch the content", async () => {
  render(
    <Tabs defaultValue="paynow">
      <TabsList>
        <TabsTrigger value="paynow">PayNow</TabsTrigger>
        <TabsTrigger value="cash">Cash</TabsTrigger>
      </TabsList>
      <TabsContent value="paynow">Scan the QR</TabsContent>
      <TabsContent value="cash">Cash received</TabsContent>
    </Tabs>,
  );
  await userEvent.click(screen.getByRole("tab", { name: "Cash" }));
  expect(screen.getByText("Cash received")).toBeDefined();
  expect(screen.queryByText("Scan the QR")).toBeNull();
});
