import { expect, test } from "vitest";
import contract from "../../../api/openapi.json";
import { handlers } from "./handlers/index.ts";

/** Google sign-in is a page visit, and Stripe calls the webhook. */
const notMocked = [
  "GET /api/auth/google/callback",
  "GET /api/auth/google/login",
  "POST /api/webhooks/stripe",
];

test("every endpoint the app calls has a mock", () => {
  const endpoints = Object.entries(contract.paths).flatMap(([path, methods]) =>
    Object.keys(methods).map((method) => `${method.toUpperCase()} ${path}`),
  );
  const mocked = handlers.map(
    ({ info }) => `${String(info.method)} ${String(info.path).replace(/:(\w+)/g, "{$1}")}`,
  );
  expect([...mocked, ...notMocked].sort()).toEqual(endpoints.sort());
});
