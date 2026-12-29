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
| Stripe | Local sandbox, webhook forwarded by the Stripe CLI | Staging sandbox | Production sandbox |
| Email | Not sent; the log shows only that a send was requested | Sent only to allowed addresses, with "[Staging]" in the subject | Sent to customers |
| Secrets | `.dev.vars` | Worker secrets | Worker secrets |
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
| `APP_ORIGIN` | Variable | The address above. Used for the `Origin` check, Google redirect, Stripe return links and invoice links. |
| `EMAIL_ALLOWLIST` | Secret, staging only | Addresses that staging may email |

The other secrets are listed in [architecture.md](architecture.md) and are set separately in each environment. The app fails its first request if `ENVIRONMENT` or `APP_ORIGIN` is missing, so a missing value never falls back to production behaviour.

The code branches on `ENVIRONMENT` only for the banner, the email rule and the session cookie. The local cookie is named `session` and is not `Secure`, because local pages use plain HTTP.

## Wrangler setup

The top level of `api/wrangler.jsonc` is local only: it has no cron and `workers_dev` off. Staging and production are named environments, each declaring its own database, image store, variables and cron. Custom domains are managed by Pulumi, so the file has no `routes`. See [infrastructure.md](infrastructure.md). Every deploy names its environment with `--env`.

Local secrets go in `api/.dev.vars`, copied from the committed `api/.dev.vars.example`. Forward Stripe events locally with:

```bash
stripe listen --events payment_intent.succeeded,payment_intent.payment_failed,account.updated,account.application.deauthorized --forward-connect-to http://localhost:8787/api/webhooks/stripe
```

## Release flow

1. A pull request runs the checks.
2. Merging to `main` applies D1 migrations to staging, deploys staging and runs a smoke test.
3. The maintainer checks staging, then starts the production workflow by hand for that commit. It refuses a commit that has not passed staging.
4. The workflow applies D1 migrations to production, deploys the same commit and runs the smoke test.

Migrations must work with both the old and new code, because they run before the deploy and a rollback does not undo them. Until the workflows exist, the maintainer deploys from a laptop. Agents never deploy.

## Free plan limits

Workers Free allows 5 cron triggers for the whole account. Staging and production use 2 each, which leaves 1 for other projects. Workers Free also allows 100,000 requests a day, and staging and production share it.

Workers KV on the Free plan allows 100,000 reads, 1,000 writes and 1,000 deletes a day, and 1 GB of storage for the account. The storage holds about 10,000 images at the largest size. Cloudflare does not say whether the daily limits are per account or per namespace, so assume staging and production share them.

If either environment needs Workers Paid, the upgrade covers the whole Cloudflare account.
