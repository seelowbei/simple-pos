# AGENTS.md

Instructions for coding agents (Codex, Claude Code, others). This file is the source of truth; `CLAUDE.md` imports it.

## Project

A web POS for small Singapore shops, built as a portfolio project to showcase a Python API. It has three environments: local, staging (`pos-staging.cellow.space`) and production (`pos.cellow.space`). Stripe is in test mode in all of them.

- **API:** FastAPI on a Cloudflare Python Worker (`api/`)
- **Frontend:** React, TypeScript and Vite (`web/`), served by the same Worker
- **Database:** Cloudflare D1
- **Infrastructure:** Pulumi (`infra/`), for Cloudflare only
- **Services:** Google login, Stripe Connect (PayNow), Mailjet

The design lives in `docs/spec/`; start with `docs/spec/README.md`. The task list, with what each task needs, is `docs/tasks.md`. Read the relevant doc before implementing anything. If the code and the spec disagree, stop and ask rather than silently picking one. When the user changes a decision, update the spec in the same PR.

**Status:** build step 1, the hosting test, is done; the results are in `docs/spec/delivery.md`. It found Workers Free too small, so the account is now on Workers Paid. The backend scaffold runs locally and on staging. Every endpoint is defined, with its schemas and `openapi.json`. Health, Google login, demo sign-in, logout, `/me`, account deletion, shop settings, items, item images, cart quotes, orders, promo codes, cash and $0 payment, Stripe PayNow, the shop's own PayNow QR, refunds, public invoices, invoice emails, the sales report, the scheduled jobs and the demo shop's seed data work, so no route returns 501 any more. Production is live at `pos.cellow.space`, first deployed on 31 Dec 2026. The web base in `web/` is done: routing, both menus, the shared components, a typed API client and mocks for every endpoint the app calls. The staging workflow builds and deploys it with the API, and every page is built. The D1 schema is in `api/migrations/`, with a query and `batch()` layer in `api/src/app/db/`. The backend and frontend tasks are finished. Milestones M1 to M4, the core sale, PayNow, discounts, and refunds with the report, email and the scheduled jobs, are done, and the maintainer has tried them on staging. M5, the production release, is deployed and its main flows work, but some acceptance checks in `docs/spec/delivery.md` are still open. All four have end-to-end checks in `web/e2e/`, where a small local server stands in for Stripe. Shop membership, with cashiers, invitations and several shops for one person, is built: T1 to T4, the API and its pages. The privacy policy task in `docs/tasks.md` is still open. Do not start later build steps unless asked. Update this paragraph when a step is finished.

## Layout

```text
docs/tasks.md        tasks for every feature, in order
docs/setup.md        steps for the accounts and services (Google, Stripe, Mailjet)
docs/spec/           decisions, architecture, environments, infrastructure, data model, rules, payments, API, security, design, delivery
docs/brand/          app logo: SVG master and the PNG for the Google sign-in screen
api/                 FastAPI app, D1 migrations, Worker config, tests
web/                 React app: Vite config, source, tests
.github/             CI, staging and production workflows, smoke test
infra/               Pulumi program for Cloudflare, tests, setup commands; applied from the user's laptop only
scripts/             dev.sh, which the Makefile uses to run the local servers
.claude/hooks/       agent safety hooks, shared by Claude Code and Codex
.claude/skills/      agent skills (create-pr); .agents/skills links to them for Codex
.codex/              Codex config and hook bindings
```

## Commands

```bash
make start                              # API and web servers in the background; installs dependencies, applies new local migrations, builds web/dist if missing; emails appear in Mailpit on localhost:8025 if it is installed
make start-mock                         # web server only, in the background, with mocked API responses; needs no API server
make stop                               # stop whichever are running
make logs                               # follow their logs, kept in tmp/dev/

cd api
uv sync                                 # Python dependencies
pnpm install                            # Wrangler
uv run pywrangler dev                   # API on localhost:8787; docs at /api/docs; needs web/dist, so run pnpm build in web/ once
pnpm exec wrangler d1 migrations apply DB --local  # create or update the local database
curl "http://localhost:8787/cdn-cgi/local/scheduled?cron=*/10+*+*+*+*"  # with the API running: cancel old unpaid orders
curl "http://localhost:8787/cdn-cgi/local/scheduled?cron=0+20+*+*+*"    # the nightly job: clean up and reset the demo shop
uv run pytest                           # tests
uv run ruff check .                     # lint; --fix to autofix
uv run ruff format .                    # format; --check to only check
uv run mypy                             # type check src/ and scripts/
uv run python scripts/export_openapi.py # regenerate openapi.json after changing a route or schema, then run pnpm api-types in web/
uv run pywrangler sync                  # update pylock.toml after changing a dependency; commit it

cd infra
pnpm install                            # Pulumi SDK
pnpm typecheck
pnpm test                               # runs the program against mocks; no login needed
pnpm format                             # Prettier; format:check to only check

cd web
pnpm install                            # dependencies
pnpm dev                                # app on localhost:5173; /api goes to localhost:8787; shared components at /components.html
pnpm dev:mock                           # the same app with mocked API responses; needs no API server
pnpm api-types                          # regenerate src/lib/api-types.ts after api/openapi.json changes; api-types:check to only check
pnpm test                               # Vitest
pnpm test:e2e                           # Playwright against the built app and real API on localhost:8807; run pnpm build first, and once: pnpm exec playwright install --only-shell chromium
pnpm lint
pnpm typecheck
pnpm format                             # Prettier; format:check to only check
pnpm build                              # type check and build to web/dist; fails if the mock server is included

node --test ".claude/hooks/*.test.mjs"  # hook tests (from the repo root)
```

CI runs these checks on every PR. Check workflow changes with `actionlint`.

Before calling an API change done, run the tests, lint, format and type checks, and try it with `pywrangler dev`: pytest does not run on the Workers runtime.

Add the install, run, test and lint commands here when the build step that creates them lands.

## Hard constraints (from the spec; do not violate)

- **Free first.** Start on Workers Free. Don't add a paid service or plan without asking; moving to Workers Paid is the user's step.
- **Stripe test mode only.** The app refuses keys that are not test keys and ignores live-mode events.
- **Stripe PayNow is for the demo shop only.** Other shops have no Stripe settings and are never offered it.
- **The server sets every price.** The browser sends item IDs, quantities, a discount percentage and a promo code, never prices.
- **The browser never marks a Stripe order paid.** Only the webhook, or the server checking Stripe, can. Every payment method uses the one shared "mark paid" write.
- **No other payment method, and no cancellation, while a Stripe attempt is live.** Close the attempt first.
- **Money is whole cents, with integer arithmetic.** Never use floats. Use the rounding and split rules in `docs/spec/business-rules.md`.
- **Multi-step writes are one D1 `batch()`.** An update that matches no rows does not roll back, so use the guards in `docs/spec/data-model.md`.
- **Every query is scoped to the owner ID from the session.** Another shop's data is a 404.
- **Demo labels stay.** The demo shop's system PayNow QR shows "Demo: do not pay", and its invoices are marked "Demo". Other shops' QRs and invoices are not. A system QR moves real money.
- **Email:** at most 3 per invoice and 50 invoice emails a day per owner, one welcome email per new shop, at most 20 cashier invitations a day per owner, and never from the demo shop. Staging emails only allowed addresses; local emails go only to Mailpit.
- **Environments stay separate.** Never share data or secrets between them, and never hard-code an address; use `APP_ORIGIN`. Migrations must work with both the old and new code.
- **Secrets never live in the repo.** They are Worker secrets in staging and production, and `.dev.vars` locally.

## Conventions

- **Branches and PRs:** branch off `main`, open a PR, squash-merge.
- **Atomic commits:** each commit is one logical change (a dependency, a config change, a feature plus its tests, a doc update), builds and passes tests on its own, and has a Conventional Commits message. Stage by file or hunk, never `git add -A` or `git commit -a` across unrelated changes.
- **PR titles follow Conventional Commits** (`feat:`, `fix:`, `chore:`, `docs:`, `test:`, `ci:`, `refactor:`, `perf:`), with an optional scope such as `feat(api):`.
- **Opening a PR:** follow `.claude/skills/create-pr/SKILL.md`.
- **Backend** (details in `docs/spec/architecture.md`):
  - Routers only parse, call a service and return a schema.
  - Routes, dependencies and exception handlers are always `async def`, because D1 and HTTP calls must be awaited. Never start threads; Python Workers cannot. `domain/` functions stay plain `def`.
  - Get the settings, database, clients and owner through the `Annotated` dependencies in `dependencies.py`.
  - `db/` functions that change data return statements; the service sends them in one `batch()`.
  - `domain/` is pure functions, with no Cloudflare or FastAPI imports.
  - Only `worker.py`, `config.py`, `dependencies.py`, `db/` and `clients/http` know about Workers.
  - Call Google, Stripe and Mailjet over HTTPS, without their Python libraries.
- **Errors:** use the shape `{ "error": { "code", "message" } }` with the codes in `docs/spec/api.md`.
- **Tests:** cover every endpoint and all of `domain/`. Fake Google, Stripe and Mailjet; tests never call them.
- **Comments:** write none by default. Keep one only when removing it would lead a reader to break something, in one line.
- **Frontend:** TypeScript strict. Feature folders do not import from each other. API types are generated from `api/openapi.json`, never written by hand.

## Do not

- **Push to `main` or merge into it.** `.claude/hooks/protect-main.mjs` blocks the push. Push a feature branch and open a PR. Check `git status -sb` before committing, since the user may have merged and switched branches between turns.
- **Deploy or change anything remote:** no `wrangler` or `pywrangler` `deploy`, `rollback`, `delete` or `secret`, and no `d1` command with `--remote`. Don't start the staging or production workflow. Local development is fine. Ask the user to run the rest.
- **Change infrastructure:** no `pulumi up`, `destroy`, `refresh`, `import`, `cancel`, `state`, `stack init/rm` or `config set/rm`. `pulumi preview` is fine. Ask the user to apply. Never add a `WorkersScript` or a `Ruleset` to `infra/`, or `routes` to `wrangler.jsonc`.
- **Touch secrets:** never read, print or commit `.dev.vars`, `.env` files, `*.key` or `*.pem`. `.claude/hooks/protect-secrets.mjs` blocks these for both agents. When adding a variable, update `docs/spec/architecture.md` and the committed `.dev.vars.example`.
- **Pay a system PayNow QR**, or use a real person's details as test data.
- **Send personal data** to any service other than Google, Stripe and Mailjet, and only as the spec describes.
