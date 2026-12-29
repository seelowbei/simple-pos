# Delivery

## What the maintainer needs to provide

Separately for local, staging and production, unless noted:

- A Google OAuth client with the redirect `<address>/api/auth/google/callback`, using the addresses in [environments.md](environments.md)
- Stripe sandbox keys, with Connect and PayNow turned on, and a test connected account for the demo shop
- Mailjet keys for staging and production, with `cellow.space` confirmed as a sending domain
- The PayNow number for the demo shop, the same everywhere
- A Cloudflare token to apply `infra/`, which creates the Workers, domains and databases

On 29 Dec 2026, `cellow.space` already used Cloudflare nameservers and its SPF record included Mailjet. Mailjet's own domain status and DKIM have not been checked.

## Step 1: hosting test

Build a small Worker and run it locally. Build `infra/`, set up staging in the order in [infrastructure.md](infrastructure.md), and deploy there on the Free plan. Production waits until the core sale works. Prove each of these before building features:

- [ ] FastAPI with Pydantic starts, and `httpx2` reaches Google, Stripe and Mailjet. If it fails, use the Workers `fetch` function inside `clients/http`.
- [ ] Code in the `app` package imports correctly from `worker.py`, both locally and deployed.
- [ ] Python Workers are stable enough to use. Check whether Cloudflare still calls them beta.
- [ ] Google login completes.
- [ ] A D1 batch rolls back when a `CHECK` fails.
- [ ] The server creates and confirms a PayNow payment on a connected account and gets the QR data.
- [ ] The webhook receives the raw body and verifies the signature.
- [ ] The Worker stores a 100 KB JPEG in KV and returns the same bytes, within the CPU limit. Cloudflare's Python examples do not cover this.
- [ ] One entrypoint handles both HTTP requests and cron.
- [ ] Mailjet delivers one email.
- [ ] Stripe Connect works in one sandbox shared by all environments, because the account allows only one. Each environment's webhook ignores orders it does not know.
- [ ] Local and staging use different databases and secrets.
- [ ] CPU time is recorded for each route above, both cold and warm.

**Plan rule:** Workers Free allows 10 ms of CPU per request and per cron run. If any route or job goes over it or fails with a CPU error, move to Workers Paid. Check again after steps 2 and 5, because real pages do more work than the test. If Python Workers fail for another reason, move the API to a container host and replace `db/`.

**Size:** on 29 Dec 2026 the scaffold's upload was 9.8 MiB uncompressed, almost all Python packages. The [limit](https://developers.cloudflare.com/workers/platform/limits/) is 64 MiB uncompressed on both plans, with no compressed limit.

**Startup:** the same page limits startup to 1 second. The first staging deploy, on 29 Dec 2026, reported 1910 ms and was still accepted. Cloudflare runs a Python Worker's imports [at deploy time](https://developers.cloudflare.com/workers/languages/python/how-python-workers-work/) and saves a snapshot, so this is not the cold start time. Watch it as packages are added: a deploy over the limit can fail with error 10021.

## Build order

2. **Core sale:** login, demo sign-in, catalog with item images, both themes, cart, GST settings, cash, invoice page
3. **PayNow:** payment settings, Stripe QR, webhook, "Check payment", system QR, scheduled cancellation
4. **Discounts:** cart discount and promo codes
5. **Finish:** refunds, PDF, email, reports, demo seed data and nightly reset

The steps are built as milestones, listed with their tasks in [tasks.md](../tasks.md#5-integration):

| Milestone | Build step |
| --- | --- |
| M1 Core sale | 2 |
| M2 PayNow | 3 |
| M3 Discounts | 4, promo codes. The cart discount is in M1. |
| M4 Finish | 5 |
| M5 Release | Production, with every acceptance check passing |

The staging and production workflows shipped during step 1. Production is first deployed after step 2. The full schema also ships in step 2, so later steps do not need to change it.

## Testing

- **Unit:** everything in `domain/`, including random carts and refund orders that must always add up to the total and GST
- **API:** each endpoint against SQLite, with Google, Stripe, Mailjet and KV faked, plus a small set against local D1 for the batch writes. Checks also cover the FastAPI rules: no plain `def` routes or dependencies, unique operation IDs, and the committed `openapi.json` matches the app
- **Frontend:** Vitest for the cart, money formatting and payment page
- **Infrastructure:** names and addresses match between Pulumi and Wrangler
- **Manual, on staging:** Stripe test payments, a bank app reading the system QR without paying, and the invoice page on a phone

## Acceptance checks

**Product spec**
- [ ] One owner cannot read or change another owner's data.
- [ ] Two simultaneous orders cannot both take a promo code's last use.
- [ ] A repeated Stripe webhook creates only one invoice.
- [ ] Switching from Stripe PayNow to cash cancels the Stripe payment first.
- [ ] `confirm-paynow` rejects orders with a live Stripe payment.
- [ ] Changing an item's price or the GST rate leaves old invoices unchanged.
- [ ] A bank app reads the system QR with the right name, amount and reference.
- [ ] A $40.00 sale at 9% shows $3.30 of GST; an unregistered shop shows none.
- [ ] Partial refunds on a discounted order add up to exactly the amount paid, and never more.
- [ ] A full refund of the $40.00 sale keeps the original total and adds $40.00 refunded, including $3.30 GST.

**Added by this spec**
- [ ] With webhooks turned off, "Check payment" and the scheduled job each mark a paid Stripe order as paid, once.
- [ ] A double tap on Pay or Refund creates one order or refund.
- [ ] A promo code that has run out creates no order.
- [ ] Two simultaneous refunds of the same item record only one.
- [ ] Changing settings while an order is pending does not change its invoice.
- [ ] A total of $500.00 is accepted and $500.01 is rejected.
- [ ] The demo shop cannot change its settings or send email, and it returns to its seed data overnight.
- [ ] A fourth email for the same invoice is refused, even when requests arrive together.
- [ ] Staging emails only allowed addresses, and local sends none.
- [ ] A sale, session or secret in one environment does not work in another.
- [ ] Production refuses a commit that has not passed staging.
- [ ] A shop cannot open another shop's item image, and the demo shop cannot upload one.
- [ ] A file that is not a JPEG, or is over 100 KB, is refused and the item keeps its old image.
- [ ] Items without an image can still be sold.
- [ ] Every page is readable in light and dark mode, and QR codes scan in both.
- [ ] Every system QR shows "Demo: do not pay", and every invoice is marked "Demo".
