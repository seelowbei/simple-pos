# Service setup

The maintainer's steps for S2 to S7 in [tasks.md](tasks.md#1-service-setup), for local and staging, then the steps for [production](#production). S2 to S7 are done, and production was first set up on 31 Dec 2026. The steps are kept for reference and for replacing a key.

Checked against the linked docs on 29 Dec 2026. Dashboards change, so button names may differ slightly. **Not confirmed** marks anything the docs did not settle.

## Order

| Step | Task | State |
| --- | --- | --- |
| 1 | [S2 Deploy access](#s2-deploy-access) | Done; the staging workflow deploys and applies migrations |
| 2 | [S5 Mailjet](#s5-mailjet) | Done; both values are on the staging Worker |
| 3 | [S3 Google](#s3-google) | Done; both sign-ins tested |
| 4 | [S4 Stripe](#s4-stripe) | Done; the staging Worker has its values, and local forwarding was tested |
| 5 | [S7 HTTPS redirect](#s7-https-redirect) | Done; staging redirects to HTTPS |
| 6 | [S6 Secrets](#s6-secrets) | Done; every name is set in local and staging, and S8 tested them on staging |

## Where values go

Save each value in a password manager, labelled "local", "staging" or "production". Never put one in chat, a commit or a screenshot. They are set in `api/.dev.vars` (local) and as Worker secrets on `simple-pos-staging` (staging).

| Variable | Local | Staging | From |
| --- | --- | --- | --- |
| `GOOGLE_CLIENT_ID` | Yes | Yes | S3 |
| `GOOGLE_CLIENT_SECRET` | Yes | Yes | S3 |
| `STRIPE_SECRET_KEY` | Yes | Yes | S4 |
| `STRIPE_WEBHOOK_SECRET` | Yes, from the Stripe CLI | Yes, from the webhook page | S4 |
| `DEMO_STRIPE_ACCOUNT_ID` | Yes | Yes | S4 |
| `MAILJET_API_KEY` | No, local emails go only to Mailpit | Yes | S5 |
| `MAILJET_SECRET_KEY` | No | Yes | S5 |
| `IP_HASH_KEY` | Yes | Yes | S6, generated |
| `DEMO_PAYNOW_TYPE` | Yes | Yes | S6 |
| `DEMO_PAYNOW_VALUE` | Yes | Yes | S6 |
| `EMAIL_ALLOWLIST` | No | Yes | S6 |

Local and staging values are different, with two exceptions: `DEMO_STRIPE_ACCOUNT_ID`, because they share a Stripe sandbox, and the demo PayNow details, which are the same everywhere.

## S2 Deploy access

Read from GitHub on 29 Dec 2026, and the two environments again on 31 Dec 2026. Everything the workflows need is there:

| Setting | Found |
| --- | --- |
| Environment `staging` | `main` only; has `CLOUDFLARE_API_TOKEN` |
| Environment `production` | Branch `main` and tags `v*` only; needs the maintainer's approval, which admins cannot bypass; has `CLOUDFLARE_API_TOKEN` |
| Repository secret | `CLOUDFLARE_ACCOUNT_ID` |
| Allowed actions | GitHub's own, `pnpm/action-setup` and `astral-sh/setup-uv`, pinned to a commit SHA |
| Workflow token | Read-only |
| `main` | Needs a PR and a passing `check` |

**The staging token works:** staging runs apply the migrations, deploy `main` and pass the smoke test. The production token is not tested until the first production run, because the first deploy was made from a laptop.

GitHub cannot show what a token may do, so check it in Cloudflare:

1. Open Cloudflare > **My Profile** > **API Tokens**. If the tokens are not there, look in **Manage Account** > **Account API Tokens**.
2. Open the staging deploy token, then the production one. Each should have only these permissions, on the one account. Cloudflare may say "Write" instead of "Edit":
   - Account > Workers Scripts > Edit
   - Account > D1 > Edit
3. If one is wrong, edit its permissions. The value stays the same, so GitHub needs no change.

**It worked if** both tokens match.

To run staging again: GitHub > **Actions** > **Staging** > **Run workflow** > `main`.

Docs: [GitHub environments](https://docs.github.com/en/actions/how-tos/deploy/configure-and-manage-deployments/manage-environments), [Cloudflare permissions](https://developers.cloudflare.com/fundamentals/api/reference/permissions/)

## S3 Google

Google asks for [a separate project for each tier](https://developers.google.com/identity/protocols/oauth2/policies), so make two. Do these steps once for each column:

| | Local | Staging |
| --- | --- | --- |
| Project | `simple-pos-local` | `simple-pos-staging` |
| App name | Simple POS Local | Simple POS Staging |
| Authorized domain | None | `cellow.space` |
| Redirect addresses | `http://localhost:5173/api/auth/google/callback`<br>`http://localhost:8787/api/auth/google/callback` | `https://pos-staging.cellow.space/api/auth/google/callback` |

1. In the [Google Cloud console](https://console.cloud.google.com/), open the project picker and create the project. It needs no billing account.
2. Open [Google Auth Platform](https://console.cloud.google.com/auth/overview) and click **Get started**. Enter the app name and a support email, choose **External**, add a contact email and finish. Do not choose Personal mode: it allows only one user and cannot be changed.
3. **Branding:** upload no logo. For staging, add the authorized domain and save.
4. **Data Access** > **Add or remove scopes:** tick only `openid` and `.../auth/userinfo.email`, then save.
5. **Audience** > **Publish app**, so the status is **In production**.
6. **Clients** > **Create client** > **Web application**. Add the redirect addresses exactly as above. Leave JavaScript origins empty.
7. Click **Create** and save both values before closing the window. **Google shows the secret only once.** If you lose it, add a new one on the client's page.

**Why "In production":** it lets [any Google account](https://support.google.com/cloud/answer/15549945) sign in, and the "unverified app" warning is only for sensitive or restricted scopes, which these are not. Until the brand is verified, Google shows the domain instead of the app name. If Google refuses to publish without a home page or privacy policy, leave the status as "Testing": the same page says apps that ask only for name, email and profile work for everyone there too.

**Keep:** `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET`, one pair for each environment.

**It worked if** this address, with your client ID in it, shows Google's sign-in and then returns to the callback address. The client ID is not secret.

```text
https://accounts.google.com/o/oauth2/v2/auth?response_type=code&scope=openid%20email&state=test&redirect_uri=https%3A%2F%2Fpos-staging.cellow.space%2Fapi%2Fauth%2Fgoogle%2Fcallback&client_id=CLIENT_ID
```

For local, use `redirect_uri=http%3A%2F%2Flocalhost%3A8787%2Fapi%2Fauth%2Fgoogle%2Fcallback`. The last page is the app's login page with "Google sign-in didn't work", because this test did not start in the app. For local, the API must be running. `redirect_uri_mismatch` means that an address is wrong; a change can take a while to apply. Don't share the final address, because it holds a login code.

**PKCE:** no Google page says that a web client can use it together with a client secret, but S8 showed on staging that it works.

Docs: [branding](https://support.google.com/cloud/answer/15549049), [clients](https://support.google.com/cloud/answer/15549257), [OpenID Connect](https://developers.google.com/identity/openid-connect/openid-connect)

## S4 Stripe

Local and staging share one sandbox. Stripe's docs allow [up to five](https://docs.stripe.com/sandboxes/dashboard/manage), but this account, whose business is not verified, allows only one. Each environment has its own secret key and webhook secret, so one can be replaced without breaking the other. Both receive every payment event, and the app ignores orders it does not know.

### A. Create the sandbox

1. In the [Stripe Dashboard](https://dashboard.stripe.com/), click the account picker > **Switch to sandbox** > **Create sandbox**.
2. Enter a name.
3. If your live account is in Singapore, leave **Copy live account to sandbox** on. If not, turn it off, and choose Singapore as the country. PayNow needs a Singapore account; if it is listed in part B step 3, the country is right.
4. Open [API keys](https://dashboard.stripe.com/apikeys) and create two **secret keys**, one named `local` and one named `staging`. Both must start with `sk_test_`. A restricted key (`rk_test_`) fails with `more_permissions_required` unless it also has permissions for connected accounts.

**Keep:** `STRIPE_SECRET_KEY`

### B. Turn on Connect and PayNow

1. Open [Connect](https://dashboard.stripe.com/connect) and complete the platform setup. Choose the answers that mean:
   - Shops sell to their own customers and collect payments directly.
   - Shops get the full Stripe Dashboard.
   - Shops pay Stripe's fees, and Stripe covers their losses.
2. Check that the [platform profile](https://dashboard.stripe.com/connect/settings/profile) is complete. You cannot create accounts in the Dashboard without it.
3. Turn on **PayNow** in the sandbox's own [payment method settings](https://dashboard.stripe.com/settings/payment_methods). Stripe [requires this](https://docs.stripe.com/payments/paynow#connect) as well as PayNow on each connected account.
4. Open **Settings** > **Connect** > **Payment methods** > [Connected accounts](https://dashboard.stripe.com/settings/payment_methods/connected_accounts). Set **PayNow** to **On by default** and confirm. If that is not offered, continue: part C turns it on for the account.

**Not confirmed:** the exact questions in step 1, which the docs do not show.

**PayNow in a sandbox:** [Stripe supports it](https://docs.stripe.com/payments/paynow/accept-a-payment?payment-ui=direct-api#testing). A phone's normal QR scanner opens a Stripe test page, where the payment can be authorized or expired. No money moves. S8 did this on staging with the demo shop's account.

### C. Add the demo shop's account

1. Open [Connected accounts](https://dashboard.stripe.com/connect/accounts) and click **+ Create**.
2. Choose Singapore, **full** Stripe Dashboard access, the shop paying the fees and Stripe covering losses. **Dashboard access cannot be changed later.** If "full" is not offered, stop and ask: the account can be made with the Stripe CLI instead.
3. Click **Create** or **Continue**, then open the one-time link in a private window.
4. Complete the form with test data only. Use an email address that you own but that is not on your Stripe account.

   | Field | [Test value](https://docs.stripe.com/connect/testing?accounts-namespace=v1) |
   | --- | --- |
   | SMS code | `000-000` |
   | Business | Company, UEN `180100001C` (Birch PTE LTD, a made-up company) |
   | Date of birth | 1 Jan 1901 |
   | Address line 1 | `address_full_match`, with a real-looking postal code |
   | ID document | Stripe's test option, or its [test image](https://d37ugbyn3rpeym.cloudfront.net/docs/identity/success.png) |
   | Bank account | Routing `1100-000`, account `000123456` |

5. Request PayNow for the account. The reply should show `"status": "active"`. This needs the CLI login in part E.

   ```bash
   stripe post /v1/accounts/ACCOUNT_ID/capabilities/paynow_payments -d requested=true -c
   ```

6. Copy the account ID, which starts with `acct_`.

**Keep:** `DEMO_STRIPE_ACCOUNT_ID`, the same value for local and staging

**It worked if** the account page shows no actions required, payments are enabled and PayNow is active.

**Not confirmed:** which fields the form asks for. If it wants something else, use the values on the linked page.

### D. Staging webhook

For staging only:

1. Open [Webhooks](https://dashboard.stripe.com/webhooks) and create a destination.
2. Listen to **Connected accounts**, not "Your account".
3. If asked for a format, choose **Snapshot**, not Thin. Keep the default API version.
4. Select only these four events, not the whole PaymentIntent group:
   - `payment_intent.succeeded`
   - `payment_intent.payment_failed`
   - `account.updated`
   - `account.application.deauthorized`
5. Choose **Webhook endpoint** and enter `https://pos-staging.cellow.space/api/webhooks/stripe`.
6. Create it, then click **Reveal secret** and copy the value that starts with `whsec_`.

**Keep:** `STRIPE_WEBHOOK_SECRET` for staging

**It worked if** the destination is active, with four events from connected accounts.

### E. Local forwarding

Local needs no webhook in the Dashboard.

1. Update the Stripe CLI. This laptop had 1.26.1, and the current docs describe a newer one:

   ```bash
   brew upgrade stripe/stripe-cli/stripe
   ```

2. Versions after 1.50 need permission first. In the Dashboard, turn on **Settings** > **Team and security** > [MCP and CLI access](https://dashboard.stripe.com/settings/mcp-and-cli-access) for the sandbox.
3. Log in, and allow only the sandbox:

   ```bash
   stripe login --new-session
   ```

4. Check that the sandbox is the active one. If not, run `stripe switch`:

   ```bash
   stripe login list
   ```

5. Start forwarding:

   ```bash
   stripe listen --events payment_intent.succeeded,payment_intent.payment_failed,account.updated,account.application.deauthorized --forward-connect-to http://localhost:8787/api/webhooks/stripe
   ```

6. Copy the `whsec_` value it prints. It stays the same when you restart the command.

**Keep:** `STRIPE_WEBHOOK_SECRET` for local

**It worked if** the command says "Ready!" and, after you change something small on the local demo account, shows an `account.updated` event, which the running app answers with 200.

Docs: [sandboxes](https://docs.stripe.com/sandboxes/dashboard/manage), [creating accounts](https://docs.stripe.com/connect/dashboard/managing-individual-accounts), [connected accounts' payment methods](https://docs.stripe.com/connect/payment-methods), [webhooks](https://docs.stripe.com/webhooks), [CLI listen](https://docs.stripe.com/cli/listen), [CLI login](https://docs.stripe.com/cli/login)

## S5 Mailjet

### DNS records

Read from public DNS on 29 Dec 2026. Nothing needs adding for a domain that Mailjet has already checked:

| Name | Type | Found |
| --- | --- | --- |
| `cellow.space` | TXT (SPF) | Includes `spf.mailjet.com`. Keep a single SPF record. |
| `mailjet._domainkey.cellow.space` | TXT (DKIM) | A key is published. Only Mailjet can say whether it matches. |
| `_dmarc.cellow.space` | TXT (DMARC) | `p=none`, so nothing is blocked |

### Use the existing key

The Mailjet account is on the free plan, which did not allow a subaccount. Staging therefore uses the account's existing primary key.

1. Find the existing API key and secret key in the password manager. Mailjet shows the secret key only when it is created.
2. Save a copy labelled "staging", under the names below.

If the secret key is lost, stop. Generating a new one breaks anything that still uses the old one, so find out what that is first.

**Keep:** `MAILJET_API_KEY` and `MAILJET_SECRET_KEY`

**What sharing means:** staging uses the same sending limit and reputation as anything else on this key, and changing the key affects them all.

Production uses [a separate key](#2-services), because the spec does not allow the two to share secrets.

### Check the domain

1. Open **Account settings** > **Domains and senders** (older pages say "Domains & Sender Addresses").
2. If `cellow.space` is not listed, add it. Mailjet gives a TXT record that proves ownership. Add it in Cloudflare > `cellow.space` > **DNS**, then click **Check now**.
3. Open its **SPF/DKIM Authentication** page and compare the DKIM value with the record above.
   - **Same:** run the check.
   - **Different: stop, and do not replace the DNS record** until you know which Mailjet account uses it.

**It worked if** Mailjet shows `cellow.space` as active, with green ticks for SPF and DKIM. The whole domain is then valid, so the sender addresses in [environments.md](spec/environments.md#variables) need no mailbox. S8 sent the first email from staging.

**Not confirmed:** the exact menu names. Mailjet's help pages disagree with each other and could be read only through search results.

Docs: [SPF and DKIM guide](https://documentation.mailjet.com/hc/en-us/articles/360049641733-Authenticating-Domains-with-SPF-and-DKIM-A-Complete-Guide), [DKIM status](https://dev.mailjet.com/docs/email-api/senders-domains/spf-dkim-validation)

## S6 Secrets

Run these from the repo root. None of them shows a value.

### Choose the last values

- **`DEMO_PAYNOW_TYPE`:** `mobile` or `uen`, in lower case.
- **`DEMO_PAYNOW_VALUE`:** the maintainer's own PayNow number, never anyone else's. Write a mobile number as `+65XXXXXXXX`. Anyone who scans a demo QR can see it, and a payment to it moves real money.
- **`EMAIL_ALLOWLIST`:** addresses the maintainer owns, separated by commas.

### Local

1. If `api/.dev.vars` does not exist, copy the example. This does not replace an existing file:

   ```bash
   cp -n api/.dev.vars.example api/.dev.vars
   ```

2. Open it in an editor and fill in every name in the example, except `IP_HASH_KEY`.
3. Generate `IP_HASH_KEY` straight into the file:

   ```bash
   printf '\nIP_HASH_KEY=%s\n' "$(openssl rand -hex 32)" >> api/.dev.vars
   ```

4. List the names that have a value. All eight in the example should appear:

   ```bash
   sed -n 's/^\([A-Z_]*\)=..*/\1/p' api/.dev.vars | sort -u
   ```

### Staging

1. Set each missing value. Paste it when asked; the input is hidden. Setting a name again replaces its value.

   ```bash
   pnpm -C api exec wrangler secret put NAME --env staging
   ```

2. Generate a separate `IP_HASH_KEY`:

   ```bash
   openssl rand -hex 32 | pnpm -C api exec wrangler secret put IP_HASH_KEY --env staging
   ```

3. List the names. All 11 in [the table](#where-values-go) should appear:

   ```bash
   pnpm -C api exec wrangler secret list --env staging
   ```

`IP_HASH_KEY` needs no saved copy: a new one only restarts the daily limits counted by IP address.

**It worked if** both lists are complete and `https://pos-staging.cellow.space/api/health` still says `ok`.

## S7 HTTPS redirect

This was applied on 29 Dec 2026; the steps are kept for reference. The rule is in the `cellow-space` project, which owns the zone's only redirect ruleset. Don't add it in the Cloudflare dashboard, because that project's next apply could remove it. Don't turn on "Always Use HTTPS" either: it affects every project on the zone.

In `cellow-space`, on a branch:

1. In `infra/index.ts`, add both addresses to the `http_to_https` rule:

   ```ts
   `(not ssl and http.host in {"${apex}" "main-staging.${apex}" "pos.${apex}" "pos-staging.${apex}"})`,
   ```

2. In `infra/index.test.mjs`, change the expected rule to match:

   ```js
   '(not ssl and http.host in {"cellow.space" "main-staging.cellow.space" "pos.cellow.space" "pos-staging.cellow.space"})'
   ```

3. Add both addresses to the redirect table in `infra/README.md`. Run that project's infra checks and merge.
4. Load a Pulumi token as its README describes. It needs all four permissions, including Zone > Single Redirect > Edit.
5. Apply. The plan should only **update** one `Ruleset`. If it creates, replaces or deletes anything, stop.

   ```bash
   pulumi -C infra up --stack production
   ```

6. Run `unset CLOUDFLARE_API_TOKEN` and revoke the token.

**It worked if** this shows `302` and `Location: https://pos-staging.cellow.space/api/health?x=1`. That project uses 302 on purpose, because browsers remember a 301.

```bash
curl -sSI "http://pos-staging.cellow.space/api/health?x=1"
```

Production redirects too, checked on 31 Dec 2026.

**Keep:** nothing

Docs: [enforcing HTTPS](https://developers.cloudflare.com/ssl/edge-certificates/encrypt-visitor-traffic/), [redirect rule settings](https://developers.cloudflare.com/rules/url-forwarding/single-redirects/settings/)

## Production

First done on 31 Dec 2026; the steps are kept for reference.

The maintainer runs every step, from the repo root on a clean `main`, at a commit whose staging run succeeded. The Worker, database and KV namespace already exist, and their IDs are in `api/wrangler.jsonc`. Labels and "Keep" names are as above; label these values "production".

### 1. Privacy policy

Update the policy on `cellow.space` first, as listed in [tasks.md](tasks.md#6-shop-membership). It must also say that [backups last up to 30 days](spec/security.md#account-deletion).

### 2. Services

- **Google:** repeat [S3](#s3-google) with the project `simple-pos-production`, the app name Simple POS, the authorized domain `cellow.space` and the redirect `https://pos.cellow.space/api/auth/google/callback`.
- **Stripe:** use the same sandbox. Create a third secret key named `production`, which must start with `sk_test_`. Repeat [part D](#d-staging-webhook) with `https://pos.cellow.space/api/webhooks/stripe`. Deliveries fail until the domain is attached, and Stripe retries them.
- **Mailjet:** production uses its own key, never staging's.
  1. Ask Mailjet support for a subaccount, which has its own API key. **Not confirmed:** Mailjet's pages disagree on whether the free plan includes one, and this account was not offered one. If it needs a paid plan, stop and decide before paying.
  2. Check that `cellow.space` is active for the new key, with green ticks for SPF and DKIM. **Not confirmed:** whether a subaccount takes this over from the main account.
  3. If Mailjet asks for a different DKIM value, stop. Replacing the DNS record can break email sent with the existing key.

Production can be deployed before the Mailjet key is ready. Until both Mailjet secrets are set, no email is sent and everything else works. A welcome email missed in that time is not sent later.

### 3. Token

Create and load a short-lived Cloudflare token, as in [infra/README.md](../infra/README.md#token). Then set the account:

```bash
export CLOUDFLARE_ACCOUNT_ID=$(pulumi -C infra config get accountId --stack production)
```

### 4. Database

```bash
pnpm -C api exec wrangler d1 migrations apply DB --remote --env production
```

### 5. Secrets

Generate a new `IP_HASH_KEY`:

```bash
openssl rand -hex 32 | pnpm -C api exec wrangler secret put IP_HASH_KEY --env production
```

Set each other name in [the table](#where-values-go), except `EMAIL_ALLOWLIST`, which is for staging only:

```bash
pnpm -C api exec wrangler secret put NAME --env production
```

`DEMO_STRIPE_ACCOUNT_ID`, `DEMO_PAYNOW_TYPE` and `DEMO_PAYNOW_VALUE` have the same values as staging. All the others are new. List the names; there should be 10, or 8 without Mailjet:

```bash
pnpm -C api exec wrangler secret list --env production
```

### 6. First deploy

The Worker serves `web/dist`, so build it first:

```bash
pnpm -C web install --frozen-lockfile && pnpm -C web build
```

```bash
(cd api && uv sync --locked && pnpm install --frozen-lockfile && uv run pywrangler sync && uv run pywrangler deploy --env production)
```

### 7. Domain

The plan should create only a `WorkersCustomDomain`. If it shows anything else, stop.

```bash
pulumi -C infra up --stack production --target '**cloudflare:index/workersCustomDomain:WorkersCustomDomain::domain'
```

The certificate can take a few minutes. Then run the smoke test:

```bash
bash .github/scripts/smoke.sh https://pos.cellow.space production
```

### 8. Finish

1. Unset the token, then revoke it in Cloudflare:

   ```bash
   unset CLOUDFLARE_API_TOKEN CLOUDFLARE_ACCOUNT_ID
   ```

2. Try a Google login, a cash sale, a demo Stripe test payment and, once Mailjet is set, an invoice email.
3. Check that links use `pos.cellow.space` and that there is no "STAGING" banner.
4. The next day, check that the demo shop was reset after 04:00 Singapore time.
5. Tick the remaining [acceptance checks](spec/delivery.md#acceptance-checks) that pass.

Later releases are made by publishing a GitHub release, as in [environments.md](spec/environments.md#release-flow).
