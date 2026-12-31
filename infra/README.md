# Infrastructure setup

Commands for the Pulumi program. The design, stack names and rules are in [docs/spec/infrastructure.md](../docs/spec/infrastructure.md).

The maintainer runs every command here from a laptop. Agents may run the checks and `pulumi preview` only. Commands are for zsh and run from the repo root.

## Checks

These need no Cloudflare or Pulumi login:

```bash
pnpm -C infra install
pnpm -C infra typecheck
pnpm -C infra test
pnpm -C infra format:check
```

## Token

Create a Cloudflare API token with a short expiry, limited to the one account and the `cellow.space` zone. Cloudflare may show "Write" instead of "Edit":

| Scope   | Permission               | Needed for           |
| ------- | ------------------------ | -------------------- |
| Account | Workers Scripts: Edit    | Worker, first deploy |
| Account | D1: Edit                 | Database, migrations |
| Account | Workers KV Storage: Edit | Item image store     |
| Zone    | Workers Routes: Edit     | Custom domain        |

It can change every Worker, D1 database and KV namespace in the account, so load it into one shell and never save it:

```bash
read -rs "CLOUDFLARE_API_TOKEN?Token: " && export CLOUDFLARE_API_TOKEN
```

The commands below stop if it is not loaded. Without that check, Wrangler would open a browser login and save an account-wide session.

When you are done, run `unset CLOUDFLARE_API_TOKEN` and revoke the token.

## First setup

These are the staging commands. For production, replace `staging` with `production` everywhere. `--target` limits each apply, because Cloudflare refuses a custom domain on a Worker that has never been deployed (error 100124).

1. Log in to Pulumi Cloud and create the stack:

   ```bash
   pnpm -C infra install && pulumi login && pulumi -C infra stack init staging
   ```

2. Load the token, then create the Worker, the database and the KV namespace. The plan should create only a `Worker`, a `D1Database`, a `WorkersKvNamespace` and the stack:

   ```bash
   : "${CLOUDFLARE_API_TOKEN:?load the token first}" &&
   pulumi -C infra up --stack staging \
     --target '**cloudflare:index/worker:Worker::worker' \
     --target '**cloudflare:index/d1Database:D1Database::database' \
     --target '**cloudflare:index/workersKvNamespace:WorkersKvNamespace::images'
   ```

3. Print the database and KV namespace IDs:

   ```bash
   pulumi -C infra stack output databaseId --stack staging &&
   pulumi -C infra stack output imagesNamespaceId --stack staging
   ```

   Add them to `env.staging` in `api/wrangler.jsonc`, and commit them:

   ```jsonc
   "d1_databases": [{ "binding": "DB", "database_name": "simple-pos-staging", "database_id": "<id>" }],
   "kv_namespaces": [{ "binding": "IMAGES", "id": "<id>" }]
   ```

4. Apply the D1 migrations and set the Worker secrets, as in steps 4 and 5 of [docs/setup.md](../docs/setup.md#4-database).

5. Build `web/`, which the Worker serves, and deploy once. Nothing is public yet:

   ```bash
   : "${CLOUDFLARE_API_TOKEN:?load the token first}" &&
   export CLOUDFLARE_ACCOUNT_ID=$(pulumi -C infra config get accountId --stack staging) &&
   pnpm -C web install && pnpm -C web build &&
   (cd api && uv sync && pnpm install && uv run pywrangler sync && uv run pywrangler deploy --env staging)
   ```

6. Attach the domain. The plan should create only a `WorkersCustomDomain`:

   ```bash
   : "${CLOUDFLARE_API_TOKEN:?load the token first}" &&
   pulumi -C infra up --stack staging --target '**cloudflare:index/workersCustomDomain:WorkersCustomDomain::domain'
   ```

7. Check that nothing is left to change, then that the app answers. The certificate can take a few minutes:

   ```bash
   pulumi -C infra preview --stack staging --expect-no-changes
   ```

   ```bash
   curl --fail https://pos-staging.cellow.space/api/health
   ```

The full steps for production are in [docs/setup.md](../docs/setup.md#production).

Then continue from step 7 of the [setup order](../docs/spec/infrastructure.md#first-setup-of-an-environment).

## Later changes

Load a token, then run `pulumi -C infra up --stack <stack>` and read the plan before accepting it. A plan that replaces a resource is wrong: stop.

Until an environment has had its first deploy, a plain `up` also tries to create the custom domain and fails with error 100124. Add a `--target` for each resource you want, as in step 2 of the first setup.
