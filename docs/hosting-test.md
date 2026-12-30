# Hosting test

Steps and results for S8 in [tasks.md](tasks.md#1-service-setup). It proves the points in [delivery.md](spec/delivery.md#step-1-hosting-test) before more backend work starts.

The routes are temporary. They are off in production, off when `HOSTING_TEST_KEY` is not set, and need that key in a header. Only the page and the Google login start work without it. While they are on, the Stripe webhook and the Google callback run the test instead of returning 501.

## Before testing

1. **Check the Stripe keys.** On 30 Dec 2026 the local key was a restricted key (`rk_test_`) that Stripe refused with `more_permissions_required`. In the sandbox's [API keys](https://dashboard.stripe.com/test/apikeys), give the local and staging keys **Payment Intents: Write** for connected accounts, or replace them with secret keys (`sk_test_`). B8 also needs to create connected accounts, so a secret key avoids doing this twice.
2. **Create the test key.** This copies it to the clipboard. Save it in a password manager.

   ```bash
   openssl rand -hex 32 | tr -d '\n' | pbcopy
   ```

3. **Set it on staging.** Paste the key when asked. For local, add it to `api/.dev.vars` as `HOSTING_TEST_KEY`.

   ```bash
   pnpm -C api exec wrangler secret put HOSTING_TEST_KEY --env staging
   ```

4. Merge the PR and wait for the staging deploy.

## Test on staging

1. In a terminal at the repo root, record the CPU time of each request. This leaves out query strings and headers, because the Google callback address holds a login code.

   ```bash
   mkdir -p tmp && pnpm -C api exec wrangler tail --env staging --format json | jq -c '{path: ((.event.request.url // "cron") | split("?")[0]), outcome, cpu_ms: .cpuTime, wall_ms: .wallTime, logs: [.logs[].message[]]}' | tee tmp/hosting-test.jsonl
   ```

   **Not confirmed:** that the output includes CPU time. If `cpu_ms` is `null`, read it in Cloudflare > the Worker > **Metrics** instead.

2. Open <https://pos-staging.cellow.space/api/hosting-test> and enter the key.
3. Press **D1 rollback**, **KV image** and **New PayNow QR**. Each should say `"passed": true`.
4. Scan the QR with a phone's normal QR scanner, not a bank app, and approve the test payment. Then press **Check payment**. The webhook result can take a minute to appear, because KV is slow to show new values.
5. Press **Google login** and sign in. It should say "Google login passed".
6. Press **Send one email** once. It goes to the first address in `EMAIL_ALLOWLIST`, in alphabetical order.
7. After 10 minutes, press **Check cron**.
8. Press **Run D1, KV and QR 5 times** for warm CPU times. A log line that says `cold` is the first test in a new copy of the Worker, such as after a deploy or a long pause.

An `outcome` of `exceededCpu`, or a CPU time over 10 ms, means Workers Free is not enough.

## Results

| Check | Local, 30 Dec 2026 | Staging |
| --- | --- | --- |
| FastAPI and Pydantic start; `app` imports work | Passed | Passed, from the health check |
| `httpx2` reaches Google, Stripe and Mailjet | Stripe only | |
| Google login, with PKCE and a client secret | Not tried | |
| D1 batch rolls back when a `CHECK` fails | Passed | |
| Server creates and confirms PayNow and gets the QR | Blocked by the key's permissions | |
| Webhook verifies the signature | Refuses a bad one; a real one not tried | |
| 100 KB JPEG in KV | Passed | |
| One entrypoint for HTTP and cron | Passed | |
| Mailjet delivers an email | Local sends none | |
| Webhook ignores the other environment's payments | Unit test only | |

| Route | CPU, cold (ms) | CPU, warm (ms) |
| --- | --- | --- |
| D1 | | |
| KV | | |
| Stripe create | | |
| Stripe check | | |
| Webhook | | |
| Google start | | |
| Google callback | | |
| Email | | |
| Cron | | |

**Beta:** on 30 Dec 2026 Cloudflare's [Python Workers page](https://developers.cloudflare.com/workers/languages/python/) did not say whether they are beta.

## Remove it

In one PR, after the results are recorded:

- Delete `api/src/app/hosting_test.py`, `api/src/app/hosting_test_page.py` and `api/tests/test_hosting_test.py`. Keep `clients/http.py`.
- Remove `hosting_test` from `main.py`, `worker.py`, `routers/auth.py` and `routers/webhooks.py`, `hosting_test_key` from `config.py`, and `HOSTING_TEST_KEY` from `.dev.vars.example`, `tests/test_config.py` and `spec/architecture.md`. Undo the `/hosting-test` filter in `tests/test_fastapi_rules.py`.
- Set the staging `crons` in `wrangler.jsonc` to `[]`, so the deploy removes the schedule. B14 adds the real ones.
- Move the results to `spec/delivery.md`, tick S8, update `AGENTS.md` and delete this file.

After it deploys, the maintainer removes the secret:

```bash
pnpm -C api exec wrangler secret delete HOSTING_TEST_KEY --env staging
```
