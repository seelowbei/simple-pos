import { execFileSync, spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { PORT, SHOPS, SIGNING_PHRASE, STRIPE_PORT } from "./settings.ts";
import { startStripe } from "./stripe.ts";

const api = join(import.meta.dirname, "../../api");
const state = join(import.meta.dirname, "../../tmp/e2e");
const seed = join(state, "shops.sql");

const d1 = (...args: string[]) =>
  execFileSync("pnpm", ["exec", "wrangler", "d1", ...args, "--local", "--persist-to", state], {
    cwd: api,
    stdio: ["ignore", "ignore", "inherit"],
    env: { ...process.env, CI: "true" },
  });

rmSync(state, { recursive: true, force: true });
mkdirSync(state, { recursive: true });

const shops = Object.entries(SHOPS).map(([shop, session]) => {
  const sessionHash = createHash("sha256").update(session).digest("hex");
  return `
    INSERT INTO owners (id, google_sub, email, shop_name, created_at)
      VALUES ('${shop}', '${shop}', '${shop}@example.com', '${shop}', '2026-01-01T00:00:00Z');
    INSERT INTO sessions (id_hash, owner_id, expires_at)
      VALUES ('${sessionHash}', '${shop}', '2100-01-01T00:00:00Z');`;
});
writeFileSync(seed, shops.join("\n"));
d1("migrations", "apply", "DB");
d1("execute", "DB", "--file", seed);

const options = {
  "--port": `${PORT}`,
  "--inspector-port": `${PORT + 1}`,
  "--persist-to": state,
  // Replaces the local secrets file, so this never runs with real keys.
  "--env-file": "/dev/null",
};
const variables = [
  `APP_ORIGIN:http://localhost:${PORT}`,
  "IP_HASH_KEY:end-to-end-check",
  "STRIPE_SECRET_KEY:sk_test_end_to_end",
  `STRIPE_WEBHOOK_SECRET:${SIGNING_PHRASE}`,
  `STRIPE_API_URL:http://localhost:${STRIPE_PORT}/v1`,
];
startStripe();
spawn(
  "uv",
  ["run", "pywrangler", "dev", ...Object.entries(options).flat()].concat(
    variables.flatMap((variable) => ["--var", variable]),
  ),
  { cwd: api, stdio: "inherit" },
).on("exit", (code) => process.exit(code ?? 1));
