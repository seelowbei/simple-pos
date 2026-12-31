# Tasks

A high-level list of the work for every feature. The design is in [spec/](spec/README.md), and the acceptance checks are in [delivery.md](spec/delivery.md). Tick a task in the PR that finishes it.

```text
1 Service setup ─► 2 Foundation ─┬─► 3 Backend tasks  ─┬─► 5 Integration, one milestone at a time
                                 └─► 4 Frontend tasks ─┘
```

## How the work splits

- **The contract comes first (F1).** It defines every endpoint's request, response and errors in FastAPI, with unfinished routes returning 501. That produces the full `api/openapi.json`.
- **The frontend builds against mocks.** Its types come from `openapi.json`, and Mock Service Worker answers the requests, so it does not wait for the backend.
- **Separate folders:** backend tasks change `api/` only, and frontend tasks change `web/` only. F4 is the exception, because it also changes the workflows and `wrangler.jsonc`. A contract change is its own small PR, merged before either side uses it.
- **One task is one branch, worktree and PR.** Two agents never work on the same task or edit the same files.

## 1. Service setup

Agents write the code and exact steps. They never see secrets or apply changes.

- [x] **S1 Item image storage**
  - Agent: add the KV namespace to `infra/`, then its IDs to `wrangler.jsonc`.
  - Maintainer: apply both Pulumi stacks.
- [x] **S2 Deploy access**
  - Agent: list what the workflows need.
  - Maintainer: confirm the GitHub environments, Cloudflare token and approval rule, with one staging run.
- [x] **S3 Google**
  - Agent: list the redirect addresses.
  - Maintainer: create the login clients for local and staging.
- [x] **S4 Stripe**
  - Agent: list the settings and webhook events.
  - Maintainer: create one sandbox shared by local and staging, with a secret key for each; turn on Connect and PayNow, add a test connected account for the demo shop, and register the staging webhook.
- [x] **S5 Mailjet**
  - Agent: list the DNS records to check.
  - Maintainer: confirm `cellow.space` and DKIM, and create the staging key.
- [x] **S6 Secrets**
  - Agent: add `api/.dev.vars.example` and typed settings.
  - Maintainer: fill in the local file and set the staging Worker secrets, including the IP hash key, demo PayNow number and email allowlist.
- [x] **S7 HTTPS redirect**
  - Maintainer: add the rule for both addresses in the `cellow-space` project, which owns it.
- [x] **S8 Hosting test**
  - Agent: add small test routes for Google, Stripe PayNow, the webhook, Mailjet, KV, D1 rollback and cron. Record CPU time, then remove the routes.
  - Maintainer: run the logins and payments on staging.

S1 to S5 and S7 can run in any order. S6 collects the values from S3 to S5. S8 needs everything except S7. Production's Google, Stripe and Mailjet setup waits until milestone M1 works on staging.

**Gate:** S8 showed that the server can confirm a PayNow payment without Stripe.js and that Python Workers are stable enough, but that Workers Free is not enough. The results are in [delivery.md](spec/delivery.md#step-1-hosting-test). The maintainer moves to Workers Paid after sections 3 and 4 and before section 5.

## 2. Foundation

- [x] **F1 API contract:** all request and response shapes, error codes, 501 routes and the full `openapi.json`
- [x] **F2 Database:** the full D1 schema in one migration, the query and `batch()` layer, and the SQLite test setup
- [x] **F3 Web base:** `web/` scaffold, both themes, shared components, top and phone menus, API client and mocks. Runs locally. Needs F1.
- [x] **F4 Frontend CI and deploy:** the Worker serves the built frontend, and the existing workflows check, build and deploy it with the API. Needs F3.

F4 in more detail:

- **Worker:** add `assets` to `wrangler.jsonc`, as in [architecture.md](spec/architecture.md#worker-config), with the security and `noindex` headers.
- **`ci.yml`:** add web lint, type check, tests and build. Fail if the generated API types are out of date. Build `web/` before the Worker dry run.
- **`deploy.yml`:** build `web/` from the same commit before deploying. Staging and production both use this file, so one change covers both.
- **`smoke.sh`:** also check that the home page loads, not only `/api/health`.
- **Mocks:** the build fails if the mock server would be included in a deployed frontend.
- **Done when:** a merge to `main` puts the web app on `pos-staging.cellow.space`, and API routes still work there.

## 3. Backend tasks

- [x] **B1 Login and sessions:** Google login, account creation, logout, `/me`, owner and `Origin` checks. Needs F1, F2 and S8.
- [x] **B2 Demo sign-in:** demo shop, 24-hour sessions, daily limits. Needs B1.
- [x] **B3 Shop settings:** name, address, GST, maximum discount. Needs B1.
- [x] **B4 Items and images:** item list and edits, image upload and serving. Needs B1 and S1.
- [x] **B5 Pricing rules:** pure functions for discounts, promo codes, GST, line shares and refunds
- [x] **B6 Orders and cash:** quote, create, list, view and cancel; cash and $0 payment; the shared "mark paid" write. Needs B3, B4 and B5.
- [x] **B7 Public invoice:** invoice data by token. Needs B6.
- [x] **B8 Stripe PayNow:** the demo shop's account, QR, closing attempts, webhook, "Check payment". Needs B6.
- [x] **B9 Shop's own QR:** PayNow details, QR text, cashier confirmation. Needs B8, which it shares routes with.
- [x] **B10 Promo codes:** create, edit and deactivate; claim and return uses. Needs B6.
- [x] **B11 Refunds:** quote and record cash refunds. Needs B6.
- [x] **B12 Invoice email:** Mailjet, 3 per invoice, staging allowlist. Needs B7.
- [x] **B13 Sales report:** all report figures. Needs B9, B10 and B11.
- [x] **B14 Scheduled jobs:** cancel old unpaid orders; nightly demo reset and clean-up; demo seed data. Needs B8, B10 and B11.

After B1, separate agents can take B2, B3 and B4. After B6, they can take B7, B8, B10 and B11. B10 changes how orders are created and cancelled, so merge it before anyone else edits those parts.

## 4. Frontend tasks

All need F3 and use mocks until integration. Merge F4 before the first page, so every page reaches staging when it merges. Until its backend task merges, a page on staging shows its error state. Each task follows [design.md](spec/design.md) and its mockups, in both themes, on wide and narrow screens.

- [x] **W1 Shared states:** loading, empty and error states
- [x] **W2 Login:** login page, session handling, sign out, demo and environment banners
- [x] **W3 Settings:** shop details, GST, discount limit; read-only for the demo shop
- [x] **W4 Items:** list, edit form, photo crop and upload
- [x] **W5 Sale page:** item tiles, search, cart, discount and promo fields
- [x] **W6 Payment and done:** cash, PayNow with status checks, shop's own QR, change, invoice QR
- [x] **W7 Orders and refunds:** search, details, payment warnings, refund form
- [x] **W8 Promo codes:** list and edit form
- [x] **W9 Reports:** totals, daily chart, top items and breakdowns
- [x] **W10 Payment settings:** PayNow details and QR preview
- [x] **W11 Invoice page:** public page, PDF and email form; loads separately from the cashier app

W2 to W11 are separate feature folders, so several agents can work at once after W1.

## 5. Integration

- [x] **Workers Paid** (maintainer): upgrade the Cloudflare account before M1. It covers staging and production.

At each milestone, one agent turns off the mocks, runs the real app locally, fixes mismatches and adds an end-to-end check. The maintainer then tries it on staging.

- [x] **M1 Core sale:** B1 to B7 with W1 to W5, W11, and cash in W6. A new owner signs in, adds an item, takes cash and opens the invoice. The demo sign-in works.
- [x] **M2 PayNow:** B8 and B9 with W10 and the rest of W6. In the demo shop, a Stripe test payment completes an order. In any shop, its own QR does.
  - The end-to-end check passes, with a stand-in for Stripe, and the maintainer tried it on staging on 31 Dec 2026.
- [x] **M3 Discounts:** B10 with W8 and the promo field in W5. Two orders cannot both take a code's last use.
- [x] **M4 Finish:** B11 to B14 with W7, W9, and email in W11. Refunds, the report, email and the nightly reset work.
  - The local run and the end-to-end check pass, and the maintainer tried it on staging, with real emails, on 31 Dec 2026.
- [ ] **M5 Release:** everything on production. Every acceptance check in [delivery.md](spec/delivery.md#acceptance-checks) passes.
  - Production was first deployed on 31 Dec 2026, and the maintainer tried the main flows there. It is done once the open acceptance checks pass.

The steps for production's services and first deploy are in [setup.md](setup.md#production).

## 6. Shop membership

The design is in [security.md](spec/security.md#roles), with the pages in [api.md](spec/api.md#pages). These were done in order, one PR each.

- [x] **T1 Accounts and memberships:** the migration, users, memberships and the new sessions, the new `/me` with the web app reading it, and account deletion. Owners notice only that they sign in again once. The end-to-end checks start from the new session table.
- [x] **T2 Cashier access:** the three access levels, `OWNER_ONLY` and `NO_SHOP`, `sold_by`, and the demo cashier session. Needs T1.
- [x] **T3 Invitations and team:** team, invitation, switching and leaving routes, the invitation email, limits and the nightly clean-up. Needs T2.
- [x] **T4 Web pages:** Team tab, invitations and start pages, shop switcher, cashier menu and wording, "Try it as a cashier", and an end-to-end check of a cashier's sale. Needs T3.
- [ ] **Privacy policy** (maintainer): before T3 reaches production, say that the app stores the addresses of invited people and shows members' addresses to the shop owner, and that a hash of a deleted account's Google ID stays for up to a day. The policy is on `cellow.space`, not in this repo.

## Suggested first round

1. The maintainer does S2 to S5 and S7. An agent does S1 and its part of S6.
2. At the same time, separate agents take F1, F2 and B5.
3. Run S8 on staging, and start F3 once F1 merges.
4. Finish F4 and check it on staging.
5. One backend agent starts B1 and one frontend agent starts W2.
