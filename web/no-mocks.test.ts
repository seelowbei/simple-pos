import { build } from "vite";
import { expect, test } from "vitest";

const run = (mode: string) => build({ mode, logLevel: "silent", build: { write: false } });

test("a production build has no mock server", async () => {
  await expect(run("production")).resolves.toBeDefined();
});

test("a build with the mock server fails", async () => {
  await expect(run("mock")).rejects.toThrow("The build includes the mock server");
});
