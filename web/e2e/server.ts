import { execFileSync, spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { OWNER_SESSION, PORT } from "./settings.ts";

const api = join(import.meta.dirname, "../../api");
const state = join(import.meta.dirname, "../../tmp/e2e");
const seed = join(state, "owner.sql");

const d1 = (...args: string[]) =>
  execFileSync("pnpm", ["exec", "wrangler", "d1", ...args, "--local", "--persist-to", state], {
    cwd: api,
    stdio: ["ignore", "ignore", "inherit"],
    env: { ...process.env, CI: "true" },
  });

rmSync(state, { recursive: true, force: true });
mkdirSync(state, { recursive: true });

const sessionHash = createHash("sha256").update(OWNER_SESSION).digest("hex");
writeFileSync(
  seed,
  `INSERT INTO owners (id, google_sub, email, shop_name, created_at)
     VALUES ('owner', 'google-owner', 'owner@example.com', 'owner', '2026-01-01T00:00:00Z');
   INSERT INTO sessions (id_hash, owner_id, expires_at)
     VALUES ('${sessionHash}', 'owner', '2100-01-01T00:00:00Z');`,
);
d1("migrations", "apply", "DB");
d1("execute", "DB", "--file", seed);

const options = {
  "--port": `${PORT}`,
  "--inspector-port": `${PORT + 1}`,
  "--persist-to": state,
  // Replaces the local secrets file, so this never runs with real keys.
  "--env-file": "/dev/null",
};
const variables = [`APP_ORIGIN:http://localhost:${PORT}`, "IP_HASH_KEY:end-to-end-check"];
spawn(
  "uv",
  ["run", "pywrangler", "dev", ...Object.entries(options).flat()].concat(
    variables.flatMap((variable) => ["--var", variable]),
  ),
  { cwd: api, stdio: "inherit" },
).on("exit", (code) => process.exit(code ?? 1));
