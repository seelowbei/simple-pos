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

Done on 30 Dec 2026 with temporary routes, since removed. They ran locally and on staging, on the Free plan. One point is still open:

- [x] FastAPI with Pydantic starts, and `httpx2` reaches Google, Stripe and Mailjet.
- [x] Code in the `app` package imports correctly from `worker.py`, both locally and deployed.
- [x] Python Workers are stable enough to use. There were no crashes. Cloudflare's [Python page](https://developers.cloudflare.com/workers/languages/python/) did not say whether they are beta.
- [x] Google login completes, using PKCE and a client secret.
- [x] A D1 batch rolls back when a `CHECK` fails.
- [x] The server creates and confirms a PayNow payment on a connected account and gets the QR data, without Stripe.js.
- [x] The webhook receives the raw body and verifies the signature of a real event.
- [x] The Worker stores a 100 KB JPEG in KV and returns the same bytes. It used more than 10 ms of CPU.
- [x] One entrypoint handles both HTTP requests and cron.
- [x] Mailjet delivers one email.
- [x] Each environment's webhook ignores orders it does not know, because all environments share one Stripe sandbox. The maintainer checked this on staging on 31 Dec 2026.
- [x] Local and staging use different databases and secrets.
- [ ] CPU time is recorded for each route, both cold and warm. The table shows what is missing; measure those when the real routes are built.

| Test on staging | CPU, cold (ms) | CPU, warm (ms) |
| --- | --- | --- |
| D1 batch and read | 52 | 13 to 15 |
| KV write, read and delete, 100 KB | | 14 to 29 |
| Stripe create and confirm | 143 | |
| Stripe create, refused by Stripe | | 12 to 18 |
| Stripe webhook | 86 | |
| Email | | 13 |
| Cron, one KV write | 11 | |
| Google login, payment check | | |

**Result: over the limit.** Almost every test used more than the 10 ms that Workers Free allows. Cloudflare completed every request anyway, with no CPU errors. The maintainer will therefore move to Workers Paid after the backend and frontend tasks and before integration. Until then, staging may fail some requests with a CPU limit error (1102).

**Measuring CPU time:** `wrangler tail --env staging --format json` gives `cpuTime` in milliseconds for each request. It missed some requests. Leave out query strings and headers when saving its output, because the Google callback address holds a login code.

**Plan rule:** Workers Free allows 10 ms of CPU per request and per cron run. The hosting test went over it, so integration needs Workers Paid. If staging fails too often to test the backend tasks before then, move earlier. Check CPU time again after steps 2 and 5, because real pages do more work than the test. If Python Workers fail for another reason, move the API to a container host and replace `db/`.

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
| M5 Release | Production. The acceptance checks still open are follow-ups. |

The staging and production workflows shipped during step 1. Production was first deployed on 31 Dec 2026, after step 5. The full schema also ships in step 2. Since then, B14 added one column and some indexes.

## Testing

- **Unit:** everything in `domain/`, including random carts and refund orders that must always add up to the total and GST
- **API:** each endpoint against SQLite, with Google, Stripe, Mailjet and KV faked, plus a small set against local D1 for the batch writes. Checks also cover the FastAPI rules: no plain `def` routes or dependencies, unique operation IDs, and the committed `openapi.json` matches the app
- **Frontend:** Vitest for the cart, money formatting and payment page
- **End to end:** Playwright runs the built app and the real API in `pywrangler dev`, with a new local database each time and no real keys. A small local server stands in for Stripe and signs its webhooks. It starts signed in, because Google login cannot run in a test. Each milestone adds its flow
- **Infrastructure:** names and addresses match between Pulumi and Wrangler
- **Manual, on staging:** Stripe test payments, a bank app reading the system QR without paying, and the invoice page on a phone

## Acceptance checks

A ticked check passed on staging, in an automated test, or both. The rest are not checked yet.

**Product spec**
- [x] One owner cannot read or change another owner's data.
- [x] Two simultaneous orders cannot both take a promo code's last use.
- [x] A repeated Stripe webhook creates only one invoice.
- [x] Switching from Stripe PayNow to cash cancels the Stripe payment first.
- [x] `confirm-paynow` rejects orders with a live Stripe payment.
- [x] Changing an item's price or the GST rate leaves old invoices unchanged.
- [x] A bank app reads the system QR with the right name, amount and reference.
- [x] A $40.00 sale at 9% shows $3.30 of GST; an unregistered shop shows none.
- [x] Partial refunds on a discounted order add up to exactly the amount paid, and never more.
- [x] A full refund of the $40.00 sale keeps the original total and adds $40.00 refunded, including $3.30 GST.

**Added by this spec**
- [x] With webhooks turned off, "Check payment" and the scheduled job each mark a paid Stripe order as paid, once.
- [x] A double tap on Pay or Refund creates one order or refund.
- [x] A promo code that has run out creates no order.
- [x] Two simultaneous refunds of the same item record only one.
- [x] Changing settings while an order is pending does not change its invoice.
- [x] A total of $500.00 is accepted and $500.01 is rejected.
- [x] The demo shop cannot change its settings or send email, and it returns to its seed data overnight.
- [x] A fourth email for the same invoice is refused, even when requests arrive together.
- [ ] The 51st invoice email in a day is refused, also after the owner deletes the account and signs in again.
- [x] Staging emails only allowed addresses, and local emails go only to Mailpit.
- [ ] A sale, session or secret in one environment does not work in another.
- [ ] Production refuses a commit that has not passed staging.
- [ ] Publishing a release deploys it to production after the maintainer approves.
- [x] A shop cannot open another shop's item image, and the demo shop cannot upload one.
- [x] A file that is not a JPEG, or is over 100 KB, is refused and the item keeps its old image.
- [x] Items without an image can still be sold.
- [x] Every page is readable in light and dark mode, and QR codes scan in both.
- [x] Only the demo shop offers Stripe PayNow, and no shop has Stripe settings.
- [x] Only the demo shop's system QR shows "Demo: do not pay", and only its invoices are marked "Demo".

**Shop membership**
- [x] A cashier can complete a sale with each payment method, and gets `OWNER_ONLY` from every owner route.
- [x] A removed cashier's next request is refused, in every open browser.
- [x] A person signed in with another address cannot see or accept an invitation.
- [x] An expired or cancelled invitation cannot be accepted.
- [x] A new person with an invitation gets no shop and no welcome email unless they create a shop.
- [x] An owner from before the change signs in and finds the same shop and data.
- [ ] The previous release refuses a cashier's session.
- [x] A person in two shops sees only the current shop's data, and switching clears the cart.
- [x] Deleting an account removes the person's own shop and leaves other shops' orders in place.
- [x] The 21st invitation email in a day is refused, even when requests arrive together.
- [x] The demo shop sends no invitations and its team cannot change.
