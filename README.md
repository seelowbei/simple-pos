# Simple POS

A web point-of-sale app for small Singapore shops, built to showcase a Python API: FastAPI on one Cloudflare Worker, with a React frontend. It runs at [`pos.cellow.space`](https://pos.cellow.space), with separate local and staging environments.

> **Status:** every planned feature is built, and production has been live since 31 Dec 2026. A few [acceptance checks](docs/spec/delivery.md#acceptance-checks) are still open.

## What it does

- Sell from a catalog, with cart discounts and promo codes
- Take cash or PayNow, with a QR code made by the app
- Show automatic PayNow payments through Stripe, in the demo shop only
- Give customers an invoice by QR code, with PDF and email copies
- Handle GST, cash refunds and sales reports
- Let shop owners invite cashiers, who can only sell and take payment
- Let visitors try a shared demo shop, as the owner or a cashier, without signing in

This is a demo. Stripe runs in test mode and invoices are not valid tax documents. **Do not pay the demo shop's own PayNow QR codes: they move real money.**

## Stack

- **API:** Python, FastAPI, on Cloudflare Workers
- **Frontend:** React, TypeScript, Vite, served by the same Worker
- **Storage:** Cloudflare D1, and Workers KV for item images
- **Services:** Google login, Stripe Connect, Mailjet
- **Infrastructure:** Cloudflare resources managed with Pulumi

## Architecture

```text
Cashier browser ──┐
                  ├──► Cloudflare Worker (pos.cellow.space)
Customer phone ───┘      ├── React static files
                         └── FastAPI, /api/*
                               ├──► D1, and KV for item images
                               ├──► Google (login)
                               ├──► Stripe Connect (PayNow) ──► webhook back to /api
                               └──► Mailjet (emails)
```

## Local development

Needs [uv](https://docs.astral.sh/uv/) and Node with pnpm.

```bash
make start
```

This installs the dependencies and starts both servers in the background. The app is on `http://localhost:5173` and reloads as you edit. `make stop` stops them, and `make logs` follows their output.

The API runs on `http://localhost:8787`, with interactive docs at `/api/docs`. To work on the frontend without the API, run `make start-mock`, which serves the app with mocked responses. Other commands are in [AGENTS.md](AGENTS.md#commands).

To see the emails the app sends, install [Mailpit](https://mailpit.axllent.org/) with `brew install mailpit`. `make start` then runs it, or uses one that is already running, with the inbox on `http://localhost:8025`. Local emails are never delivered.

## Docs

| Doc | Covers |
| --- | --- |
| [Spec overview](docs/spec/README.md) | Decisions and known limits |
| [Architecture](docs/spec/architecture.md) | Worker, config, code layout, scheduled jobs, demo shop |
| [Environments](docs/spec/environments.md) | Local, staging and production, release flow |
| [Infrastructure](docs/spec/infrastructure.md) | Pulumi stacks, what is set up by hand, first setup |
| [Data model](docs/spec/data-model.md) | D1 schema and atomic writes |
| [Business rules](docs/spec/business-rules.md) | Discounts, GST, invoices, refunds, reports |
| [Payments](docs/spec/payments.md) | Cash, Stripe PayNow, system PayNow QR, webhook |
| [API](docs/spec/api.md) | Endpoints, errors, pages |
| [Security](docs/spec/security.md) | Login, roles, invitations, shop separation, limits |
| [Design](docs/spec/design.md) | Themes, layout, page states, mockups |
| [Delivery](docs/spec/delivery.md) | Hosting test, build order, acceptance checks |
| [Tasks](docs/tasks.md) | The work for every feature, in order |
| [Service setup](docs/setup.md) | Steps for Google, Stripe, Mailjet, secrets and production |
| [Infrastructure commands](infra/README.md) | Pulumi commands and token permissions |
| [AGENTS.md](AGENTS.md) | Commands and conventions for coding agents |

## Coding agents

Claude Code and Codex share the instructions in [`AGENTS.md`](AGENTS.md), the PR skill, and two safety hooks that block pushes to `main` and access to secrets. The hooks need Node.

```bash
node --test ".claude/hooks/*.test.mjs"
```
