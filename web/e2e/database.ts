import { execFileSync } from "node:child_process";
import { join } from "node:path";

export const api = join(import.meta.dirname, "../../api");
export const state = join(import.meta.dirname, "../../tmp/e2e");

export const d1 = (...args: string[]) =>
  execFileSync("pnpm", ["exec", "wrangler", "d1", ...args, "--local", "--persist-to", state], {
    cwd: api,
    encoding: "utf8",
    stdio: ["ignore", "pipe", "inherit"],
    env: { ...process.env, CI: "true" },
  });

/** Use the database while the app runs, for what only time can do, such as making orders old. */
export const query = (sql: string): Record<string, unknown>[] =>
  JSON.parse(d1("execute", "DB", "--json", "--command", sql)).at(-1).results;

/** The UTC time in the format the database uses. */
export const minutesAgo = (minutes: number) =>
  new Date(Date.now() - minutes * 60_000).toISOString().replace(/\.\d+/, "");
