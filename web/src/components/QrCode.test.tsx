import { QueryClientProvider } from "@tanstack/react-query";
import { render, screen } from "@testing-library/react";
import type { ReactNode } from "react";
import { expect, test } from "vitest";
import { createQueryClient } from "../lib/query-client.ts";
import { drawQr } from "../lib/qr.ts";
import { QrCode, SystemPayNowQr } from "./QrCode.tsx";

const show = (children: ReactNode) =>
  render(<QueryClientProvider client={createQueryClient()}>{children}</QueryClientProvider>);

test("the QR stays light in both themes, with a border around it", async () => {
  show(<QrCode data="https://example.com" label="Example QR" />);
  const qr = await screen.findByRole("img", { name: "Example QR" });
  const { size, path } = drawQr("https://example.com");
  expect(qr.classList.contains("always-light")).toBe(true);
  expect(qr.getAttribute("viewBox")).toBe(`-4 -4 ${size + 8} ${size + 8}`);
  expect(qr.querySelector("path")?.getAttribute("d")).toBe(path);
});

test("the shop’s own PayNow QR always says not to pay", async () => {
  show(<SystemPayNowQr data="Mock QR: do not pay" label="PayNow QR" />);
  expect(screen.getByText("Demo: do not pay")).toBeDefined();
  expect(await screen.findByRole("img", { name: "PayNow QR" })).toBeDefined();
});
