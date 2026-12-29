import { render, screen } from "@testing-library/react";
import { expect, test } from "vitest";
import App from "./App.tsx";

test("shows the hello world heading", () => {
  render(<App />);
  expect(screen.getByRole("heading", { name: "Hello world" })).toBeDefined();
});
