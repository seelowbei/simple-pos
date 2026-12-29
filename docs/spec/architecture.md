# Architecture

One Worker serves the React files and the API, so there is no CORS setup.

| Part | Choice |
| --- | --- |
| API | Python 3.13+, FastAPI, Pydantic |
| Outbound HTTP | `httpx`, behind one module |
| Database | D1, accessed only through repository modules |
| Frontend | React, TypeScript, Vite, React Router |
| QR and PDF | A browser QR library; `pdfmake`, loaded on tap |
| Tooling | `uv`, `pywrangler`, pytest, Vitest |

Google, Stripe and Mailjet are called over HTTPS, without their Python libraries.

## Code layout

```text
api/src/
  main.py          FastAPI app, Worker entrypoint, scheduled handler
  routes/          HTTP only: parse, call a service, return
  services/        orders, payments, refunds, invoices, reports, demo
  domain/          pure functions: pricing, gst, refunds, paynow_qr
  db/              D1 queries and batches
  clients/         http, google, stripe, mailjet
api/migrations/    D1 SQL migrations
api/tests/
web/src/           pages, components, API client
wrangler.jsonc
```

`domain/` does not import Cloudflare or FastAPI. Only `db/`, `clients/http` and `main.py` know about Workers, which keeps a move to a container host small.

## Worker config

```jsonc
{
  "name": "simple-pos",
  "workers_dev": false,
  "main": "api/src/main.py",
  "compatibility_date": "2026-12-28",
  "compatibility_flags": ["python_workers"],
  "assets": {
    "directory": "./web/dist",
    "binding": "ASSETS",
    "not_found_handling": "single-page-application",
    "run_worker_first": ["/api/*"]
  },
  "vars": { "ENVIRONMENT": "local", "APP_ORIGIN": "http://localhost:5173" },
  "d1_databases": [{ "binding": "DB", "database_name": "simple-pos-local", "database_id": "local" }],
  "env": {
    "staging": {
      "routes": [{ "pattern": "pos-staging.cellow.space", "custom_domain": true }],
      "vars": { "ENVIRONMENT": "staging", "APP_ORIGIN": "https://pos-staging.cellow.space" },
      "d1_databases": [{ "binding": "DB", "database_name": "simple-pos-staging", "database_id": "<id>" }],
      "triggers": { "crons": ["*/10 * * * *", "0 20 * * *"] }
    },
    "production": {
      "routes": [{ "pattern": "pos.cellow.space", "custom_domain": true }],
      "vars": { "ENVIRONMENT": "production", "APP_ORIGIN": "https://pos.cellow.space" },
      "d1_databases": [{ "binding": "DB", "database_name": "simple-pos-production", "database_id": "<id>" }],
      "triggers": { "crons": ["*/10 * * * *", "0 20 * * *"] }
    }
  }
}
```

The top level is for local development only. See [environments.md](environments.md).

FastAPI is exposed with `asgi.entrypoint(app)` and reads bindings from `request.scope["env"]`. The scheduled handler is `async def scheduled(self, controller, env, ctx)`. The hosting test must confirm that one entrypoint can serve both.

**Secrets**, set separately in each environment: `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET`, `MAILJET_API_KEY`, `MAILJET_SECRET_KEY`, `IP_HASH_KEY`, `DEMO_PAYNOW_TYPE`, `DEMO_PAYNOW_VALUE`, `DEMO_STRIPE_ACCOUNT_ID`.

The app refuses to use a Stripe key that is not a test key.

## Scheduled jobs

Cron runs in UTC.

| Schedule | Job |
| --- | --- |
| Every 10 minutes | Cancel orders pending for over 1 hour, at most 10 per run. Close any Stripe payment first. If Stripe says it succeeded, mark the order paid instead. |
| 20:00 UTC (04:00 Singapore) | Reset the demo shop; delete expired sessions and old usage counters |

One failing order must not stop the rest. It stays pending and is retried on the next run.

## Demo shop

The demo shop is one `owners` row with `is_demo = 1`, a stable ID and seeded items, promo codes and past orders. It is GST-registered with a clearly fictional GST number.

- `POST /api/auth/demo` starts a 24-hour session for it.
- Settings, PayNow details and the Stripe connection are read-only; changes return `DEMO_LOCKED`.
- Items, promo codes, orders and refunds work normally.
- It accepts at most 500 new orders a day.
- A banner says that the data is shared and when it resets.

**Reset:** close live Stripe payments first, then delete and reseed the shop's data in one batch. If a payment cannot be closed, skip the reset and retry the next night. Order and invoice counters keep counting, so numbers are never reused. Webhooks for deleted orders return 200 and change nothing.
