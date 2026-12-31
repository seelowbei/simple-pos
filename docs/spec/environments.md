# Environments

Three environments run the same code. Only configuration and data differ. Stripe is in test mode in all of them, including production.

| | Local | Staging | Production |
| --- | --- | --- | --- |
| Purpose | Development | Test the real services before release | Public showcase |
| Address | `http://localhost:5173` | `https://pos-staging.cellow.space` | `https://pos.cellow.space` |
| Runs on | Vite, with `/api` proxied to `pywrangler dev` on port 8787 | Worker `simple-pos-staging` | Worker `simple-pos-production` |
| Database | Local D1 | D1 `simple-pos-staging` | D1 `simple-pos-production` |
| Item images | Local KV | KV `simple-pos-staging-images` | KV `simple-pos-production-images` |
| Google login | Client with a localhost redirect | Own client | Own client |
| Stripe (one shared sandbox, a secret key and webhook secret for each) | Webhook forwarded by the Stripe CLI | Registered webhook | Registered webhook |
| Email | Kept in a local [Mailpit](https://mailpit.axllent.org/) inbox and never delivered. Without Mailpit, the log shows only that a send was requested. Invoice emails are counted either way. | Sent only to allowed addresses, with "[Staging]" in the subject | Sent to customers and new owners |
| Secrets | `.dev.vars` | Worker secrets | Worker secrets |
| Terms and privacy links | `https://cellow.space/pos/` | `https://main-staging.cellow.space/pos/` | `https://cellow.space/pos/` |
| Banner | "LOCAL" | "STAGING" | Demo shop banner only |
| Scheduled jobs | Run by hand | On schedule | On schedule |

- Data and secrets are never copied between environments. Each has its own seeded demo shop.
- Staging is public, so phones can open invoices and Stripe can reach the webhook. Every page is `noindex`.
- The demo shop's system QR uses the same PayNow number everywhere, so "Demo: do not pay" applies in local and staging too.
- A phone cannot open an invoice link to `localhost`. Test invoice QR codes on staging.

## Variables

| Name | Kind | Purpose |
| --- | --- | --- |
| `ENVIRONMENT` | Variable | `local`, `staging` or `production` |
| `APP_ORIGIN` | Variable | The address above. Used for the `Origin` check, Google redirect and invoice links. |
| `SENDER_ADDRESS` | Variable, not local | The address that invoice emails come from: `invoices-staging@cellow.space` on staging and `invoices@cellow.space` in production. If it is missing, only invoice emails fail. |
| `WELCOME_SENDER_ADDRESS` | Variable, not local | The address that welcome and invitation emails come from: `no-reply-staging@cellow.space` on staging and `noreply@cellow.space` in production. If it is missing, only those emails fail. |
| `EMAIL_ALLOWLIST` | Secret, staging only | Addresses that staging may email, separated by commas. If it is missing, staging emails no one. |

The other secrets are listed in [architecture.md](architecture.md) and are set separately in each environment. The app fails its first request if `ENVIRONMENT` or `APP_ORIGIN` is missing, so a missing value never falls back to production behaviour. A missing secret stops only the feature that needs it. A Stripe key that is not a test key, or an unknown `DEMO_PAYNOW_TYPE`, fails every request, so the smoke test catches it.

The code branches on `ENVIRONMENT` only for the banner, the email rule and the login cookies. The local cookies have no `__Host-` prefix and are not `Secure`, because local pages use plain HTTP.

## Wrangler setup

The top level of `api/wrangler.jsonc` is local only: it has no cron and `workers_dev` off. Staging and production are named environments, each declaring its own database, image store, variables and cron. Custom domains are managed by Pulumi, so the file has no `routes`. See [infrastructure.md](infrastructure.md). Every deploy names its environment with `--env`.

Local secrets go in `api/.dev.vars`, copied from the committed `api/.dev.vars.example`. Forward Stripe events locally with:

```bash
stripe listen --events payment_intent.succeeded,payment_intent.payment_failed,account.updated,account.application.deauthorized --forward-connect-to http://localhost:8787/api/webhooks/stripe
```

## Release flow

The workflows are in `.github/workflows/`: `ci.yml`, `staging.yml` and `production.yml`. The last two share `deploy.yml`.

1. A pull request runs the checks and a dry-run build of both environments.
2. Merging to `main` runs the checks again, applies D1 migrations to staging, builds `web/`, deploys staging and runs a smoke test of the API and the home page.
3. The maintainer checks staging, then publishes a GitHub release with a new `v*` tag on that commit. This starts the production workflow, which refuses a commit without a successful staging run on `main`. If staging was still running, re-run the workflow once it passes. Prereleases and other tags are skipped.
4. After the maintainer approves it on GitHub, the workflow applies D1 migrations to production, builds and deploys the same commit and runs the smoke test.

Migrations must work with both the old and new code, because they run before the deploy and a rollback does not undo them. To roll back the code, start the production workflow by hand on `main` with the full SHA of an older commit that passed staging; it needs the same approval. The first deploy of an environment is made from a laptop, in the [setup order](infrastructure.md#first-setup-of-an-environment). Agents never deploy.

## Plan limits

The Cloudflare account is on Workers Paid, which covers staging, production and the account's other projects. They share what the plan includes. Extra requests, CPU time, KV and D1 use are billed. Checked on 31 Dec 2026 in Cloudflare's [Workers](https://developers.cloudflare.com/workers/platform/pricing/), [limits](https://developers.cloudflare.com/workers/platform/limits/), [KV](https://developers.cloudflare.com/kv/platform/pricing/) and [D1](https://developers.cloudflare.com/d1/platform/pricing/) docs:

| | Included |
| --- | --- |
| Requests | 10 million a month |
| CPU time | 30 million ms a month, and by default at most 30 seconds for each request |
| KV | 10 million reads, 1 million writes and 1 million deletes a month, and 1 GB stored, which holds about 10,000 images at the largest size |
| D1 | 25 billion rows read and 50 million rows written a month, and 5 GB stored |
| Cron triggers | 1,000 for the account; staging and production use 2 each |
