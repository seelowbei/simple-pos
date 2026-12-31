# Architecture

One Worker serves the React files and the API, so there is no CORS setup.

| Part | Choice |
| --- | --- |
| API | Python 3.14, FastAPI, Pydantic |
| Outbound HTTP | `httpx2`, behind one module |
| Database | D1, accessed only through `db/` |
| Item images | Workers KV, accessed only through `db/` |
| Frontend | React, TypeScript, Vite, React Router, TanStack Query, Tailwind, shadcn/ui |
| QR and PDF | `lean-qr`, loaded on demand; `jspdf`, loaded on tap |
| Tooling | `uv`, `pywrangler`, pytest, Ruff, mypy, pnpm, Vitest, Pulumi |

Google, Stripe and Mailjet are called over HTTPS, without their Python libraries.

## Code layout

```text
api/                 backend and Worker config
web/                 frontend
infra/               Pulumi program for Cloudflare, see infrastructure.md
```

### Backend: layers

```text
api/
  wrangler.jsonc
  pyproject.toml
  uv.lock
  package.json         pins Wrangler for pywrangler
  migrations/          D1 SQL
  openapi.json         generated from FastAPI and committed
  scripts/             export_openapi.py
  src/
    worker.py          Worker entrypoint: HTTP and cron
    app/
      __init__.py      every folder below has one too
      main.py          creates the FastAPI app and adds the routers
      config.py        typed settings, built from the Worker's variables and secrets
      dependencies.py  shared dependencies: settings, database, clients, current user and owner
      cookies.py       names and attributes of the login cookies
      errors.py        app errors and the status of each code
      error_handlers.py  turns every error into the standard shape
      body_limit.py    refuses request bodies over 1 MB
      response_headers.py  security headers of every API response
      docs_page.py     the interactive API docs
      routers/         one file per area in api.md
      schemas/         Pydantic request and response shapes
      services/        use cases: create order, mark paid, cancel, refund, reports, demo
      domain/          pure functions: pricing, gst, refunds, paynow_qr, money; rule errors and error codes
      db/              queries, the statements for each batch, and image files in KV
      clients/         http, google, stripe, mailjet, mailpit
  tests/
```

| Layer | May use | Must not |
| --- | --- | --- |
| `routers/` | `schemas/`, `services/`, `dependencies.py`; types and functions from `domain/`; client error types | Contain business rules or SQL, or call `db/` or `clients/` |
| `schemas/` | Types and limits from `domain/` | Contain business rules beyond checking input |
| `services/` | `domain/`, `db/`, `clients/` | Know about HTTP requests |
| `domain/` | Standard library | Import FastAPI, Cloudflare, `db/` or `clients/` |
| `db/` | D1 and KV | Contain business rules |

- Functions in `db/` that change data return SQL statements. The service sends them in one `batch()`, which keeps writes such as "mark paid" all-or-nothing.
- Cron jobs call the same services as the routes.
- Only `worker.py`, `config.py`, `dependencies.py`, `db/` and `clients/http` know about Workers, which keeps a move to a container host small.

### FastAPI rules

- **Always `async def`** for routes, dependencies and exception handlers, because D1 and HTTP calls must be awaited. Plain `def` ones do run: Cloudflare's SDK calls them directly instead of in a thread. They cannot await anything, though, so one style is simpler. A test enforces this. Helper functions that do no I/O, such as those in `domain/`, stay plain `def`.
- **Use `httpx2`, not `httpx`.** In local Workers tests on 29 Dec 2026, `httpx2` 2.18.4 made HTTPS requests, while `httpx` 0.29.0 failed with "SSL is not supported in Pyodide". Test upgrades on Workers, because pytest would not catch this. The Workers `fetch` function also works and is the fallback.
- **Python version:** Cloudflare picks it from `compatibility_date`; `2026-12-28` runs Python 3.14. Keep `.python-version` the same, so tests match the live app.
- **No threads.** Python Workers cannot start them, so avoid libraries that do.
- **Dependencies** supply the settings, database, clients and signed-in owner. Declare them once as `Annotated` types, such as `CurrentOwner` and `Db`, and replace them with `app.dependency_overrides` in tests.
- **Access:** every session route uses `CurrentUser`, `CurrentMember` or `CurrentOwner`, for the [levels in api.md](api.md). All three check the `Origin` of requests that change data. Use `CurrentOwner` unless a cashier needs the route. `UnlockedOwner` and `UnlockedUser` also return `DEMO_LOCKED` for the demo shop. `test_access.py` lists the level of every route, so add new ones there.
- **Return types:** every route that returns JSON declares a schema as its return type, so FastAPI checks and filters what is sent. Never return a database row directly.
- **Error docs:** each route lists its error codes with `errors()` from `routers/responses.py`, so they appear in `openapi.json`.
- **Test data:** the `signed_in` and `open_shop` fixtures give test clients that are signed in to a shop, and `tests/rows.py` has the statements for test data.
- **Settings** come from the Worker environment on each request, not from process environment variables, so `pydantic-settings` is not used. Services receive settings as arguments.
- **Errors:** services raise app errors with a code from [api.md](api.md). `error_handlers.py` turns them, and FastAPI's own validation and HTTP errors, into the standard error shape.
- **Operation IDs** use the function name through `generate_unique_id_function`, so generated frontend types have clear names. Route function names must be unique; a test checks this.

```python
@router.post("/orders/{order_id}/pay/cash")
async def pay_cash(order_id: str, body: CashPayment, member: CurrentMember, db: Db) -> OrderOut:
    return await payments.pay_cash(db, member.shop.id, order_id, body.received_cents)
```

### Creating the backend

No scaffold tool fits. `fastapi-new` makes a normal server app, and `pywrangler init` calls a retired tool. Run these in `api/`, then add `worker.py`, `app/` and `wrangler.jsonc` by hand:

```bash
uv init --bare --name simple-pos-api --python 3.14
uv add fastapi httpx2
uv add --dev workers-py workers-runtime-sdk pytest ruff mypy
pnpm add --save-dev wrangler
uv run pywrangler dev
```

### Frontend: features

```text
web/
  src/
    main.tsx
    router.tsx
    features/        auth, shops, items, pos, payment, orders, promos, reports, settings, invoice
    components/      shared UI and page layout
    lib/             API client, generated types, money formatting, QR
    mocks/           mock API responses for local development and tests
    gallery/         the shared components on one page, at /components.html
```

- Each feature folder holds its pages, components and API hooks. Features do not import from each other; shared code moves to `components/` or `lib/`.
- API types are generated from `api/openapi.json`, never written by hand. CI fails if they are out of date.
- Call the API with `request(api.GET(…))` from `lib/api.ts`. It returns the data or throws an `ApiError` with the API's error code, or `NETWORK` or `UNKNOWN` when there is none.
- To work without the API, `pnpm dev:mock`, or `make start-mock` from the repo root, answers requests with Mock Service Worker, with responses that match the generated types. `pnpm dev` uses the real API. The mocks do not save changes, except who is signed in and in which shop, until "Sign out". Set `mock-session` in `sessionStorage` to a name from `mocks/handlers/shop.ts`, such as `cashier`, `two-shops` or `invited`, to see the app as that person. A build that includes them fails.
- When any query or mutation fails with `NOT_SIGNED_IN`, the shared layouts go to `/login`, so pages do not handle it. Make every API call through React Query. The current sale is kept; pressing "Sign out" clears it.
- Owner pages are children of `OwnerPages` in `router.tsx`. It waits for the role before it shows a page, so a cashier's browser never calls an owner-only route.
- Every page in `router.tsx` loads on demand, so invoice customers do not download the cashier app.
- The cart is kept in `sessionStorage`, so a refresh does not lose the sale. The server still sets every price.

### The current shop

`sessionStorage` holds the shop that a tab's cart and loaded data belong to. When `/me` names another shop, the layout clears both before it shows a page.

- **Switching:** the menu opens `/pos` first and switches there, so leaving a shop's PayNow QR still asks whether a transfer arrived.
- **Other tabs:** each tab reads `/me` again when it gets focus.
- **`NO_SHOP` and `OWNER_ONLY`:** the layout reads `/me` again. Without a current shop, it goes to `/start`, which says "You no longer have access to *shop name*".

### Item images

1. The owner picks a photo. The browser crops it to a square, resizes it to 320 × 320 pixels and saves it as JPEG. This keeps image work, which uses a lot of CPU time, off the Worker.
2. The browser lowers the JPEG quality until the file is at most 100 KB, then uploads it.
3. The API checks and stores it as described in [security.md](security.md) and [data-model.md](data-model.md).
4. `GET /images/{image_id}` returns `Cache-Control: private, max-age=31536000, immutable`, so each browser normally downloads an image once.

JPEG is used because not every browser can create WebP. If the browser cannot open a photo, the page says so and asks for a JPEG or PNG.

Items without an image, and images that fail to load, show the first letter of the item's name. A missing image never blocks a sale.

**Why KV:** it was chosen while the project was on Workers Free, where KV is included and going over a daily limit gives an error, not a bill. R2 also has a free tier, but needs a subscription through a checkout and bills monthly for usage. D1 would work, but images would have filled its 500 MB limit on that plan. On Workers Paid, KV use beyond the [included amount](environments.md#plan-limits) is billed. The Free limits were checked on 29 Dec 2026 in Cloudflare's [KV](https://developers.cloudflare.com/kv/platform/pricing/), [R2](https://developers.cloudflare.com/r2/get-started/) and [D1](https://developers.cloudflare.com/d1/platform/limits/) docs.

## Worker config

`api/wrangler.jsonc`:

```jsonc
{
  "name": "simple-pos",
  "workers_dev": false,
  "main": "src/worker.py",
  "compatibility_date": "2026-12-28",
  "compatibility_flags": ["python_workers"],
  "assets": {
    "directory": "../web/dist",
    "binding": "ASSETS",
    "not_found_handling": "single-page-application",
    "run_worker_first": ["/api/*"]
  },
  "vars": { "ENVIRONMENT": "local", "APP_ORIGIN": "http://localhost:5173" },
  "d1_databases": [{ "binding": "DB", "database_name": "simple-pos-local", "database_id": "local" }],
  "kv_namespaces": [{ "binding": "IMAGES", "id": "local" }],
  "env": {
    "staging": {
      "vars": {
        "ENVIRONMENT": "staging",
        "APP_ORIGIN": "https://pos-staging.cellow.space",
        "SENDER_ADDRESS": "invoices-staging@cellow.space",
        "WELCOME_SENDER_ADDRESS": "no-reply-staging@cellow.space"
      },
      "d1_databases": [{ "binding": "DB", "database_name": "simple-pos-staging", "database_id": "<id>" }],
      "kv_namespaces": [{ "binding": "IMAGES", "id": "<id>" }],
      "triggers": { "crons": ["*/10 * * * *", "0 20 * * *"] }
    },
    "production": {
      "vars": {
        "ENVIRONMENT": "production",
        "APP_ORIGIN": "https://pos.cellow.space",
        "SENDER_ADDRESS": "invoices@cellow.space",
        "WELCOME_SENDER_ADDRESS": "noreply@cellow.space"
      },
      "d1_databases": [{ "binding": "DB", "database_name": "simple-pos-production", "database_id": "<id>" }],
      "kv_namespaces": [{ "binding": "IMAGES", "id": "<id>" }],
      "triggers": { "crons": ["*/10 * * * *", "0 20 * * *"] }
    }
  }
}
```

`pywrangler dev` does not start if `web/dist` is missing, so build `web/` once first. Local pages still come from Vite.

The top level is for local development only, and custom domains are managed by Pulumi. See [environments.md](environments.md) and [infrastructure.md](infrastructure.md).

In `worker.py`, FastAPI is exposed with `asgi.entrypoint(app)`. Dependencies read bindings from `request.scope["env"]`. The scheduled handler is `async def scheduled(self, controller, env, ctx)`. It reads bindings from `self.env`, because its `env` argument arrived without them under `pywrangler dev` on 30 Dec 2026. The hosting test confirmed that one entrypoint can serve both, by subclassing it: `class Default(asgi.entrypoint(app))`.

Cloudflare's adapter loads the whole request body into memory before FastAPI runs. `worker.py` therefore refuses a body over 1 MB first, by its `Content-Length`, or by counting when there is none.

**Secrets**, set separately in each environment: `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET`, `MAILJET_API_KEY`, `MAILJET_SECRET_KEY`, `IP_HASH_KEY`, `DEMO_PAYNOW_TYPE`, `DEMO_PAYNOW_VALUE`, `DEMO_STRIPE_ACCOUNT_ID`.

The app refuses to use a Stripe key that is not a test key.

`STRIPE_API_URL` points the app at a stand-in for Stripe. Only the end-to-end check sets it, and staging and production ignore it.

`MAILPIT_URL` is the local inbox for emails. `make start` sets it when Mailpit is running, or starts Mailpit if it is installed. Staging and production ignore it, and local never uses Mailjet.

## Scheduled jobs

Cron runs in UTC.

| Schedule | Job |
| --- | --- |
| Every 10 minutes | Cancel orders pending for over 1 hour, at most 10 per run. Close any Stripe payment first. If Stripe says it succeeded, mark the order paid instead. If the shop removed this app from Stripe, see [payments.md](payments.md#lost-access). |
| 20:00 UTC (04:00 Singapore) | Reset the demo shop; delete expired sessions, old usage counters and [invitations](security.md#invitations) that expired over 7 days ago |

`services/scheduled_jobs.py` maps each schedule to its jobs, and a test checks that the schedules match `wrangler.jsonc`.

- One failing order must not stop the rest. It stays pending and is retried on a later run. Each run picks its orders at random, so orders that keep failing cannot hold back the others.
- One failing nightly job does not stop the next. The deletes run before the reset.
- A failure is logged with the error's type and the calls that led to it, but not its message, which may hold personal data.
- Every job can run twice, or overlap, without a different result.
- Usage counters, which include the hashed IP addresses and Google account IDs, are deleted once their Singapore day is over.

## Demo shop

The demo shop is one `owners` row with `is_demo = 1`, a stable ID and seeded items, promo codes and past orders. It is GST-registered with a clearly fictional GST number. The first demo sign-in creates and seeds it, and the seed data is in `services/demo_seed.py`.

- `POST /api/auth/demo` starts a 24-hour session for it, as the owner or a cashier. Both count towards the same daily sign-in limit.
- Settings and PayNow details are read-only; changes return `DEMO_LOCKED`.
- Its team is a fixed sample from `domain/team.py`, not in the database, and cannot change.
- It is the only shop with [Stripe PayNow](payments.md#stripe-paynow).
- Items, promo codes, orders and refunds work normally, except that item images cannot be uploaded or removed.
- Seeded items use drawings served as static files, so they use no KV operations. The drawings are in `web/public/demo-items/`. Items that visitors add show the first letter of the name.
- It accepts at most 500 new orders, 100 new items and 50 new promo codes a day.
- A banner says that the data is shared and when it resets.

**Reset:** close live Stripe payments first, at most 15 a night, then delete and reseed the shop's data in one batch. If a payment is still open, the batch fails and nothing changes; retry the next night. Settings, the Stripe link and sessions are kept. Order and invoice counters keep counting, so numbers are never reused. Webhooks for deleted orders return 200 and change nothing.
