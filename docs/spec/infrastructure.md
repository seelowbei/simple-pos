# Infrastructure

`infra/` is a Pulumi TypeScript program for the Cloudflare resources. It follows the pattern in the `cellow-space` project.

## Who manages what

| Managed by | What |
| --- | --- |
| Pulumi | Worker, custom domain, D1 database, KV namespace for item images |
| Wrangler | Worker code and static files, D1 and KV bindings, variables, cron, D1 migrations |
| The maintainer, by hand | Worker secrets, Google login clients, Stripe sandboxes and webhooks, Mailjet keys |

- Pulumi holds no Worker code. Do not add a `WorkersScript`: applying it would overwrite the deployed app.
- `wrangler.jsonc` has no `routes`. Wrangler would replace the Worker's custom domains with that list.
- Secrets never go into Pulumi config or state.

## Stacks

| Stack | Worker | Address | D1 database | KV namespace |
| --- | --- | --- | --- | --- |
| `staging` | `simple-pos-staging` | `pos-staging.cellow.space` | `simple-pos-staging` | `simple-pos-staging-images` |
| `production` | `simple-pos-production` | `pos.cellow.space` | `simple-pos-production` | `simple-pos-production-images` |

Local development has no stack. State is in Pulumi Cloud. The two stacks run the same program. `Pulumi.<stack>.yaml` holds the account ID, zone name, Worker name, hostname, database name and KV namespace name, none of which are secret.

- All four resources use `protect: true`, so Pulumi refuses to delete or replace them. Replacing the D1 database or the KV namespace loses its data.
- Databases use the `apac` location hint.
- The `workers.dev` address and preview addresses are off.
- Outputs are the Worker name, address, database ID and KV namespace ID. Both IDs are copied into `wrangler.jsonc`; they are not secrets.

```text
infra/
  Pulumi.yaml
  Pulumi.staging.yaml
  Pulumi.production.yaml
  index.ts
  index.test.mjs     mock run of each stack; names and addresses match wrangler.jsonc, which has no routes
  README.md          setup commands and token permissions
```

## Applying changes

The maintainer runs `pulumi up` from a laptop with a short-lived Cloudflare token, loaded into the shell and never saved to a file. Agents may run `pulumi preview` only. CI runs the checks, which need no login, and holds no Pulumi credentials.

## Deploy credentials in GitHub

The staging and production workflows need two secrets, `CLOUDFLARE_API_TOKEN` and `CLOUDFLARE_ACCOUNT_ID`. The token has only Workers Scripts: Edit and D1: Edit, on the one account.

Cloudflare cannot limit either permission to one Worker or database (checked 29 Dec 2026), so **the staging token can also change production**. This is accepted because all data is demo data. Only the migration and deploy steps receive the token, and pull requests never do.

The jobs use the GitHub environments `staging` and `production`. Each holds its own token and accepts only the `main` branch, and `production` also needs the maintainer's approval. The account ID is a repository secret.

GitHub Actions may run only GitHub's own actions, `pnpm/action-setup` and `astral-sh/setup-uv`, each pinned to a commit SHA. Add any other action to that list in the repository settings first.

## First setup of an environment

Cloudflare refuses a custom domain on a Worker that has never been deployed, so the order matters. The commands for steps 1 to 6 are in [infra/README.md](../../infra/README.md); `--target` limits each apply.

1. Apply only the Worker, the database and the KV namespace.
2. Copy both IDs into `wrangler.jsonc`.
3. Apply the D1 migrations.
4. Set the Worker secrets.
5. Deploy once with Wrangler.
6. Apply the custom domain.
7. Register the Stripe webhook and the Google redirect for the address.
8. Run the smoke test.

## Shared zone

`cellow.space` is shared with other projects. A zone has one redirect ruleset, and the `cellow-space` project owns it. The HTTP to HTTPS rule for both `pos` addresses must be added there, not here. Do not add a `Ruleset` in this project.

## To confirm

- The KV namespace is in `infra/` but not applied yet. The maintainer applies both stacks again, with a token that can also edit Workers KV, then its IDs go into `wrangler.jsonc`.
