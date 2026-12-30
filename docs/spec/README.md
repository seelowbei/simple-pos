# Simple POS: technical spec

29 Dec 2026. Based on the original product spec (not in this repo) and the decisions below. Where they differ, this spec wins.

A web POS for small Singapore shops, built to showcase a Python API: FastAPI on one Cloudflare Worker, a React frontend, and D1. It runs in local, staging and production environments, with Stripe in test mode in all three.

| File | Covers |
| --- | --- |
| [architecture.md](architecture.md) | Worker, config, backend and frontend structure, scheduled jobs, demo shop |
| [environments.md](environments.md) | Local, staging and production, release flow |
| [infrastructure.md](infrastructure.md) | Pulumi stacks, what is set up by hand, first setup |
| [data-model.md](data-model.md) | D1 schema and the atomic writes |
| [business-rules.md](business-rules.md) | Discounts, GST, invoices, refunds, reports |
| [payments.md](payments.md) | Cash, Stripe PayNow, system PayNow QR, webhook |
| [api.md](api.md) | Endpoints, errors, pages |
| [security.md](security.md) | Login, sessions, tenancy, abuse limits |
| [membership.md](membership.md) | Partly built: the pages for cashiers, invitations and people with several shops |
| [design.md](design.md) | Themes, layout, status colours |
| [delivery.md](delivery.md) | Hosting test, build order, acceptance checks |

## Decisions

| # | Topic | Decision |
| --- | --- | --- |
| 1 | Visitor access | A shared, seeded demo shop opens from "Try the demo". Its settings are locked and its data resets nightly. Google sign-in creates a separate shop. |
| 2 | Refund documents | No credit notes. Refunds appear on the original invoice, and demo shop invoices are marked "Demo". |
| 3 | Email | At most 3 emails per invoice, and 20 cashier invitations a day per shop. The demo shop has no email option. The sender name includes "via Simple POS". A new owner gets one welcome email, from "Simple POS". |
| 4 | System PayNow QR | The demo shop uses the maintainer's number. Other owners use their own mobile number or UEN. Only the demo shop's QR is labelled "Demo: do not pay". |
| 5 | Missing webhook | The server may also check Stripe, including from a cashier "Check payment" button. The browser can never mark an order paid. |
| 6 | Tax invoice | Simplified tax invoices only, with no customer name or address. Their title is "Tax invoice". Orders above $500 are rejected. |
| 7 | Hosting plan | Start on Workers Free. Move to Workers Paid after the backend and frontend tasks and before integration, because [the hosting test](delivery.md#step-1-hosting-test) went over the Free CPU limit. |
| 8 | Address | `pos.cellow.space` |
| 9 | Environments | Local, staging and production, each with its own data and secrets |
| 10 | Code structure | Layered backend, feature-based frontend |
| 11 | Infrastructure | Pulumi manages Cloudflare only. Google, Stripe, Mailjet and Worker secrets are set up by hand. |
| 12 | Theme | Black and white in light mode, graphite and lime in dark mode, with one shared layout |
| 13 | Item images | An item can have one image, stored in Workers KV |
| 14 | Stripe PayNow | Demo shop only, because Stripe is in test mode and moves no money. Other shops take cash or use their own PayNow QR, and have no Stripe settings. |
| 15 | Shop membership | Built in the API, without its pages. The owner invites cashiers by email and can remove them. Cashiers can only sell and take payment. A person can belong to several shops. See [membership.md](membership.md). |

## Smaller choices to review

These fill gaps in the product spec. Change any of them before the related build step.

- The $500 limit applies to the total after discounts.
- A promo code's minimum spend is checked against the subtotal, before the cart discount.
- Discount percentages are whole numbers.
- A promo code's type and value cannot change after creation.
- Promo start and end dates are whole Singapore days, both inclusive.
- A new shop is named after the owner's Google email. The name appears on public invoices, so owners can change it in settings before their first sale.
- Staging runs at `pos-staging.cellow.space` and emails only allowed addresses.
- Merging to `main` deploys staging. Production is a manual step for a commit that passed staging.
- Light or dark mode follows the device, with no switch in the app.
- The demo shop has seeded images only. Visitors cannot upload, because everyone would see what they add.
- An item image is a square JPEG of 320 × 320 pixels, at most 100 KB. A shop can upload 50 a day.
- Deleting an account removes everything at once, including paid orders and invoices. The app keeps no copy for tax records.

## Known limits

- **Credit notes:** IRAS guidance appears to require one when goods are returned after a tax invoice. A real GST-registered shop would need this added.
- **Staff accounts:** cashiers can only be invited through the API, so until the [pages](membership.md) are built a shop's staff share the owner's login.
- **Finding a sale again:** cashiers have no Orders page. If the tab closes, only the owner can reopen an unpaid order or show a paid order's invoice.
- **Discounts:** any cashier can give the shop's maximum discount, so it prevents mistakes, not misuse. The API tells the owner who sold an order, but the report has no figures for each cashier.
- **Shared demo data:** demo visitors see each other's items and orders until the nightly reset.
- **Demo invoice links:** they stop working at the nightly reset. Links from other shops work until the owner deletes the account.
- **Email volume:** a signed-in owner can create any number of invoices and send 3 emails for each, so the limit does not stop deliberate spam.
- **Image uploads:** Workers Free allows 1,000 KV writes a day, assumed to be shared by staging and production. Past that, uploads fail until 00:00 UTC. Sales are not affected.
- **System QR:** it moves real money if someone ignores the label, and the demo shop's number is visible to anyone who scans it.
