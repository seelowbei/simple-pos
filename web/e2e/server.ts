import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { api, d1, state } from "./database.ts";
import { PORT, SHOPS, SIGNING_PHRASE, STRIPE_PORT } from "./settings.ts";
import { startStripe } from "./stripe.ts";

const seed = join(state, "shops.sql");

rmSync(state, { recursive: true, force: true });
mkdirSync(state, { recursive: true });

const shops = Object.entries(SHOPS).map(([shop, session]) => {
  const sessionHash = createHash("sha256").update(session).digest("hex");
  return `
    INSERT INTO owners (id, google_sub, email, shop_name, created_at)
      VALUES ('${shop}', '${shop}', '${shop}@example.com', '${shop}', '2026-01-01T00:00:00Z');
    INSERT INTO users (id, google_sub, email, legal_accepted_at, created_at)
      VALUES ('user-${shop}', '${shop}', '${shop}@example.com', '2026-01-01T00:00:00Z',
        '2026-01-01T00:00:00Z');
    INSERT INTO memberships (shop_id, user_id, role, joined_at)
      VALUES ('${shop}', 'user-${shop}', 'owner', '2026-01-01T00:00:00Z');
    INSERT INTO member_sessions (id_hash, user_id, shop_id, expires_at)
      VALUES ('${sessionHash}', 'user-${shop}', '${shop}', '2100-01-01T00:00:00Z');`;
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
  "DEMO_STRIPE_ACCOUNT_ID:acct_demo",
  "DEMO_PAYNOW_TYPE:uen",
  "DEMO_PAYNOW_VALUE:00000000X",
  `STRIPE_API_URL:http://localhost:${STRIPE_PORT}`,
];
startStripe();
spawn(
  "uv",
  ["run", "pywrangler", "dev", ...Object.entries(options).flat()].concat(
    variables.flatMap((variable) => ["--var", variable]),
  ),
  { cwd: api, stdio: "inherit" },
).on("exit", (code) => process.exit(code ?? 1));
