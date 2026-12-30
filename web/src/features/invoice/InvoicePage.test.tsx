import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { HttpResponse } from "msw";
import { createMemoryRouter } from "react-router";
import { afterEach, expect, test, vi } from "vitest";
import App from "../../App.tsx";
import { invoice } from "../../mocks/handlers/invoice.ts";
import { http } from "../../mocks/http.ts";
import { server } from "../../mocks/server.ts";
import InvoicePage from "./InvoicePage.tsx";

function open(hash: string) {
  const router = createMemoryRouter([{ path: "/invoice", element: <InvoicePage /> }], {
    initialEntries: [`/invoice${hash}`],
  });
  render(<App router={router} />);
}

const loaded = () => screen.findByRole("heading", { level: 1, name: invoice.shop_name });
const row = (label: string) => screen.getByText(label).closest("div")!.textContent;
const emailField = () => screen.getByRole<HTMLInputElement>("textbox", { name: "Email a copy" });

async function send(address: string) {
  await userEvent.type(emailField(), address);
  await userEvent.click(screen.getByRole("button", { name: "Send email" }));
}

afterEach(() => {
  vi.restoreAllMocks();
});

test("a GST-registered shop's invoice shows the tax details and each discount", async () => {
  open("#mock-token");
  await loaded();
  expect(screen.queryByText(/Demo/)).toBeNull();
  expect(screen.getByRole("heading", { name: "Tax invoice" })).toBeDefined();
  expect(screen.getByText("1 Example Lane, Singapore 000001")).toBeDefined();
  expect(screen.getByText("GST reg. no. M0-0000000-0")).toBeDefined();
  expect(screen.getByText("INV-001048")).toBeDefined();
  expect(screen.getByText("29 Dec 2026, 4:12 pm")).toBeDefined();
  expect(screen.getByRole("row", { name: "Curry puff 3 × $2.20 $6.60" })).toBeDefined();
  expect(row("Subtotal")).toBe("Subtotal$16.50");
  expect(row("Discount 10%")).toBe("Discount 10%−$1.65");
  expect(row("Promo WELCOME2")).toBe("Promo WELCOME2−$2.00");
  expect(row("Total")).toBe("Total$12.85");
  expect(row("Includes GST 9%")).toBe("Includes GST 9%$1.06");
  expect(row("Payment")).toBe("PaymentPaid by cash");
  expect(screen.getByText("Price payable includes GST.")).toBeDefined();
  expect(screen.queryByRole("heading", { name: "Refunds" })).toBeNull();
});

test("a shop without GST never mentions it", async () => {
  open("#mock-no-gst");
  await loaded();
  expect(screen.getByRole("heading", { level: 2, name: "Invoice" })).toBeDefined();
  expect(screen.getByText("Paid by PayNow")).toBeDefined();
  expect(screen.queryByText(/GST/)).toBeNull();
  expect(screen.queryByText("Subtotal")).toBeNull();
});

test("refunds appear below the original total", async () => {
  open("#mock-refunded");
  await loaded();
  expect(row("Total")).toBe("Total$12.85");
  const refunds = screen.getByRole("heading", { name: "Refunds" }).parentElement!;
  expect(within(refunds).getByText("Refund, 29 Dec 2026, 4:30 pm")).toBeDefined();
  expect(within(refunds).getByText("−$1.71")).toBeDefined();
  expect(within(refunds).getByText("−$0.14")).toBeDefined();
});

test("the token is sent only in the header", async () => {
  const seen = vi.fn();
  server.use(
    http.get("/api/public/invoice", ({ request, response }) => {
      seen(request.url, request.headers.get("X-Invoice-Token"));
      return response(200).json(invoice);
    }),
  );
  open("#secret-token");
  await loaded();
  expect(seen).toHaveBeenCalledExactlyOnceWith(
    `${window.location.origin}/api/public/invoice`,
    "secret-token",
  );
});

test.each(["#mock-unknown", "", "#好", `#${"a".repeat(101)}`])(
  "an unknown, missing or impossible token shows that there is no invoice: %s",
  async (hash) => {
    open(hash);
    expect((await screen.findByRole("alert")).textContent).toContain("We can’t find that invoice");
    expect(screen.queryByRole("button")).toBeNull();
    expect(screen.queryByRole("link")).toBeNull();
  },
);

test("an invoice that does not load can be tried again", async () => {
  server.use(
    http.get(
      "/api/public/invoice",
      ({ response }) =>
        response.untyped(
          HttpResponse.json(
            { error: { code: "NOT_IMPLEMENTED", message: "Not built yet." } },
            { status: 501 },
          ),
        ),
      { once: true },
    ),
  );
  open("#mock-token");
  expect((await screen.findByRole("alert")).textContent).toContain("The invoice didn’t load");
  await userEvent.click(screen.getByRole("button", { name: "Try again" }));
  await loaded();
});

test("sending an email confirms the address and shows how many are left", async () => {
  const sent = vi.fn();
  server.use(
    http.post("/api/public/invoice/email", async ({ request, response }) => {
      sent(request.headers.get("X-Invoice-Token"), await request.json());
      return response(200).json({ emails_left: 1 });
    }),
  );
  open("#mock-token");
  await loaded();
  expect(screen.getByText(/3 emails left for this invoice/)).toBeDefined();
  await send(" customer@example.com ");
  expect(await screen.findByText(/^Sent to customer@example.com/)).toBeDefined();
  expect(screen.getByText(/1 email left for this invoice/)).toBeDefined();
  expect(emailField().value).toBe("");
  expect(sent).toHaveBeenCalledExactlyOnceWith("mock-token", { email: "customer@example.com" });
});

test("a wrong address is explained at the field and not sent", async () => {
  server.use(
    http.post("/api/public/invoice/email", () => {
      throw new Error("The address should not be sent");
    }),
  );
  open("#mock-token");
  await loaded();
  await send("customer@example");
  expect(screen.getByRole("alert").textContent).toBe("The email wasn’t sent.");
  expect(screen.getByRole("textbox", { description: /Enter an email address/ })).toBe(emailField());
  expect(emailField().value).toBe("customer@example");
  expect(document.activeElement).toBe(emailField());
});

test("a failed send keeps the address and refreshes the emails left", async () => {
  open("#mock-token");
  await loaded();
  server.use(
    http.get("/api/public/invoice", ({ response }) =>
      response(200).json({ ...invoice, emails_left: 2 }),
    ),
    http.post("/api/public/invoice/email", ({ response }) =>
      response(502).json({ error: { code: "EMAIL_FAILED", message: "Not sent." } }),
    ),
  );
  await send("customer@example.com");
  expect((await screen.findByRole("alert")).textContent).toContain("This try still counts");
  expect(await screen.findByText(/2 emails left/)).toBeDefined();
  expect(emailField().value).toBe("customer@example.com");
});

test("no answer does not claim that the email was not sent", async () => {
  server.use(
    http.post("/api/public/invoice/email", ({ response }) =>
      response.untyped(HttpResponse.error()),
    ),
  );
  open("#mock-token");
  await loaded();
  await send("customer@example.com");
  expect((await screen.findByRole("alert")).textContent).toContain("We can’t tell if the email");
});

test("reaching the limit replaces the form", async () => {
  open("#mock-token");
  await loaded();
  server.use(
    http.get("/api/public/invoice", ({ response }) =>
      response(200).json({ ...invoice, emails_left: 0 }),
    ),
    http.post("/api/public/invoice/email", ({ response }) =>
      response(429).json({ error: { code: "LIMIT_REACHED", message: "Limit reached." } }),
    ),
  );
  await send("customer@example.com");
  expect(await screen.findByText(/All 3 emails for this invoice have been used/)).toBeDefined();
  expect(screen.getByRole("alert").textContent).toBe("The email wasn’t sent.");
  expect(screen.queryByRole("textbox")).toBeNull();
});

test("the shop's daily limit keeps the form and says to try tomorrow", async () => {
  server.use(
    http.post("/api/public/invoice/email", ({ response }) =>
      response(429).json({ error: { code: "LIMIT_REACHED", message: "Try again tomorrow." } }),
    ),
  );
  open("#mock-token");
  await loaded();
  await send("customer@example.com");
  expect((await screen.findByRole("alert")).textContent).toBe(
    "The email wasn’t sent. Try again tomorrow.",
  );
  expect(emailField().value).toBe("customer@example.com");
  expect(screen.getByText(/3 emails left for this invoice/)).toBeDefined();
});

test("an invoice with no emails left has no email form", async () => {
  open("#mock-no-emails-left");
  await loaded();
  expect(screen.getByText(/All 3 emails for this invoice have been used/)).toBeDefined();
  expect(screen.queryByRole("textbox")).toBeNull();
});

test("a demo shop invoice is marked as a demo and has the PDF but no email option", async () => {
  open("#mock-demo-shop");
  expect(await screen.findByRole("button", { name: "Download PDF" })).toBeDefined();
  expect(screen.getByText("Demo:").parentElement!.textContent).toBe(
    "Demo: not a valid tax document",
  );
  expect(screen.queryByText(/email/i)).toBeNull();
});

test("the PDF is saved under the invoice number", async () => {
  const createObjectURL = vi.fn<(file: Blob) => string>(() => "blob:invoice");
  Object.assign(URL, { createObjectURL, revokeObjectURL: vi.fn() });
  const names: string[] = [];
  vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(function (
    this: HTMLAnchorElement,
  ) {
    names.push(this.download);
  });
  open("#mock-token");
  await loaded();
  await userEvent.click(screen.getByRole("button", { name: "Download PDF" }));
  await vi.waitFor(() => expect(names).toEqual(["INV-001048.pdf"]), { timeout: 4000 });
  expect(createObjectURL.mock.calls[0][0].type).toBe("application/pdf");
});

test("a PDF that cannot be made says so and can be tried again", async () => {
  Object.assign(URL, {
    createObjectURL: () => {
      throw new Error("no space");
    },
  });
  open("#mock-token");
  await loaded();
  await userEvent.click(screen.getByRole("button", { name: "Download PDF" }));
  const alert = await screen.findByRole("alert");
  expect(alert.textContent).toContain("The PDF wasn’t made");
  expect(screen.getByRole("button", { name: "Download PDF" })).toBeDefined();
});
