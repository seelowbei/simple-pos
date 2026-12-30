# API and pages

All paths start with `/api`. Interactive docs are at `/api/docs`. Requests and responses are JSON, except for item images.

**Access:** O includes M, and M includes S.

- **P:** public.
- **S:** a signed-in person, with or without a shop (`CurrentUser`).
- **M:** a member of the current shop, its owner or a cashier (`CurrentMember`).
- **O:** the owner of the current shop (`CurrentOwner`).

A person without a current shop gets `NO_SHOP` from M and O routes, including a cashier who was removed from it. A cashier gets `OWNER_ONLY` from O routes. `api/tests/test_access.py` lists the level of every route, so a new one cannot be opened to cashiers by accident.

| Method and path | Access | Purpose |
| --- | --- | --- |
| `GET /health` | P | Status and environment, for smoke tests |
| `GET /auth/google/login` | P | Send the user to Google |
| `GET /auth/google/callback` | P | Create or find the owner, start a session |
| `POST /auth/demo` | P | Start a demo shop session; takes an optional `{"role": "cashier"}`, `owner` by default |
| `POST /auth/logout` | S | End the session |
| `POST /auth/logout-everywhere` | S | End all the person's sessions, including this one. Not available in the demo shop |
| `GET /me` | S | The signed-in person, the [current shop](#me) and all their shops |
| `DELETE /me` | S | Delete the account and all its data; takes `{"confirm": "DELETE"}`. Not available in the demo shop |
| `POST /me/invitations/{id}/accept` | S | Join the shop as a cashier and switch to it |
| `POST /me/invitations/{id}/decline` | S | Decline an invitation |
| `PUT /me/shop` | S | Switch shop; takes `{"shop_id": "…"}` |
| `POST /me/shops` | S | Create the person's own shop, if they have none, and switch to it |
| `DELETE /me/shops/{shop_id}` | S | Leave a shop as a cashier |
| `GET /items` | M | List items |
| `POST /items` | O | Add an item |
| `PATCH, DELETE /items/{id}` | O | Edit an item; remove it by making it inactive |
| `PUT, DELETE /items/{id}/image` | O | Add or replace the item's image; remove it. Not available in the demo shop |
| `GET /images/{image_id}` | M | Image file for the signed-in shop |
| `GET, POST /promos` | O | List and create codes; the server generates a code if none is given |
| `PATCH, DELETE /promos/{id}` | O | Edit limit, dates and minimum spend; deactivate |
| `POST /cart/quote` | M | Preview totals and check a promo code |
| `POST /orders` | M | Create an order and claim the promo use |
| `GET /orders?from=&to=&q=&cursor=` | O | List orders; `q` matches an order or invoice number |
| `GET /orders/{id}` | M | Saved order, status and invoice link |
| `POST /orders/{id}/cancel` | M | Cancel an unpaid order |
| `POST /orders/{id}/pay/cash` | M | Record cash received and change |
| `POST /orders/{id}/pay/paynow` | M | Return a QR; `{"method": "system"}`, or `"stripe"` in the demo shop only |
| `POST /orders/{id}/pay/none` | M | Complete a $0 order |
| `POST /orders/{id}/confirm-paynow` | M | Cashier confirms a system QR payment |
| `POST /orders/{id}/payment-check` | M | Ask Stripe for the payment's status |
| `POST /orders/{id}/refunds/quote` | O | Calculate a refund |
| `POST /orders/{id}/refunds` | O | Record a cash refund |
| `GET, PATCH /settings` | O | Shop details, GST and maximum discount |
| `GET /settings/payments` | M | PayNow details, and whether Stripe is ready |
| `PUT /settings/paynow` | O | Save PayNow details |
| `GET /reports/sales?from=&to=` | O | Sales figures |
| `GET /team` | O | Members and [invitations](#team) |
| `POST /team/invitations` | O | Invite a cashier; takes `{"email": "…"}` |
| `POST /team/invitations/{id}/resend` | O | Send again and renew for 7 days |
| `DELETE /team/invitations/{id}` | O | Cancel an invitation |
| `DELETE /team/members/{user_id}` | O | Remove a cashier |
| `GET /public/invoice` | P | Invoice data |
| `POST /public/invoice/email` | P | Send a copy, at most 3 per invoice and 50 a day per owner; not available for the demo shop |
| `POST /webhooks/stripe` | Signature | Stripe events |

- **Invoice token:** sent in the `X-Invoice-Token` header, never in the API path, so it stays out of request logs.
- **Idempotency:** `POST /orders` and `POST /orders/{id}/refunds` require an `Idempotency-Key` header. The same key and body return the original result; the same key with a different body returns `IDEMPOTENCY_CONFLICT`.
- **Item images:** items return `image_url`, or `null` without an image. `PUT` takes the raw JPEG as `image/jpeg` and returns the item. Save a new item first, then upload its image.
- **Item limit:** a shop can have at most 100 active items. Adding an item, or showing a hidden one, then returns `LIMIT_REACHED`. Hidden items do not count, but adding one also returns it at 500 items in total. The message says which limit it is, and the page shows it.
- **Demo shop limits:** adding an item, a promo code or an order returns `LIMIT_REACHED` after the day's [limit](security.md#limits).
- **Promo limit:** `max_uses` cannot be set below the current `used_count`.

## Contract

`api/openapi.json` has every request and response. It is generated from `api/src/app/schemas/`, and the frontend's types come from it. A test compares its routes, error codes and sign-in marks with the tables on this page.

- **Requests:** unknown fields are refused, so a price sent by mistake is an error. Amounts and quantities must be whole JSON numbers.
- **PATCH:** a field that is left out stays the same. `null` clears an optional field and is refused for a required one.
- **Success status:** 201 for a new item, promo code, order, refund, invitation or own shop, including a repeat with the same `Idempotency-Key`; 204 for both logouts, deleting the account, cancelling an invitation and removing a cashier; 302 for Google login; 200 for the rest.
- **DELETE:** for items and promo codes, returns the updated record, because nothing is really deleted.
- **Amounts:** discounts and refunds are positive numbers. The page adds the minus sign. Only net figures in the report can be negative.
- **Dates:** times are UTC. `from`, `to` and promo dates are Singapore days, `YYYY-MM-DD`, both inclusive.
- **Order and invoice numbers** are returned ready to show, such as `ORD-000123`.

### Me

`POST /auth/demo` and every `/me/…` route return the same.

```json
{
  "email": "owner@example.test",
  "shop": {
    "id": "…",
    "shop_name": "Kopi Corner",
    "role": "owner",
    "is_demo": false,
    "gst_registered": true,
    "max_discount_percent": 20
  },
  "shops": [{ "id": "…", "shop_name": "Kopi Corner", "role": "owner" }],
  "invitations": [{ "id": "…", "shop_name": "Teh House", "expires_at": "2027-01-06T02:00:00Z" }]
}
```

`email` is `null` in the demo shop. `shop` is `null` if the person has no membership of the session's shop, for example after they left it or were removed. `role` is `owner` or `cashier`. `invitations` lists the ones for the person's address that have not expired.

- Accepting, declining, switching to or leaving something that is not the person's own returns `NOT_FOUND`. So does an expired invitation when accepted, and an owner leaving their own shop.
- Creating a second own shop is `VALIDATION`.
- In the demo shop, these routes return `DEMO_LOCKED`.

### Team

```json
{
  "members": [{ "user_id": "…", "email": "owner@example.test", "role": "owner", "joined_at": "…" }],
  "invitations": [{ "id": "…", "email": "helper@example.test", "sent_at": "…", "expires_at": "…" }]
}
```

- The owner comes first. `invitations` includes expired ones, which can be sent again.
- Inviting and sending again return the invitation with `email_sent`. If the email fails, the invitation still works and `email_sent` is false, so the page asks the owner to tell the person themself. In local it is true even without Mailpit.
- Inviting an address that already has an invitation, or is already a member, returns `VALIDATION`. The API never tells the owner whether an address has an account.
- Going over a [limit](security.md#limits) returns `LIMIT_REACHED`.
- Another shop's member or invitation returns `NOT_FOUND`. So does removing the owner.
- The demo shop returns a fixed sample team that is not in the database, and every change returns `DEMO_LOCKED`.

### Cart quote

A sale can have several problems at once, and the page marks each one. The quote therefore returns 200 with a `problems` list and no totals. Each problem has a code, a message and, for an unavailable item, its `item_id`. The codes are `ITEM_UNAVAILABLE`, `DISCOUNT_TOO_HIGH`, `ORDER_TOO_LARGE`, `PROMO_INVALID` and `PROMO_USED_UP`. `POST /orders` returns the first problem as a normal error.

### Orders

- `GET /orders` returns the newest first, 50 at a time, with `next_cursor` for the next page. Its filters combine.
- `payment_warnings` lists what the owner must check in Stripe. The reason is `late_payment` when a payment arrived after the order was cancelled or paid another way, and `access_lost` when the order was cancelled after [access to the account was lost](payments.md#lost-access). In the list it covers every order that matches the filters, not only the current page.
- `sold_by` is the email address of the person who pressed Pay, on an order and in the list. It is `null` when a cashier asks, when it is not known, and in the demo shop. It is never on an invoice.
- `stripe_payment` on an order is the status of its latest Stripe attempt, so the payment page can show a failed or expired QR.

### Field limits

| Field | Limit |
| --- | --- |
| Item name, shop name | 1 to 100 characters |
| SKU | 50 characters |
| Shop address, refund reason | 200 characters |
| GST number | 20 characters |
| Email address | 254 characters |
| PayNow display name | 25 plain English letters, digits and symbols |
| Promo code | 3 to 20 letters and digits |
| Item price | $0.00 to $1,000.00 |
| Any other amount, and a promo code's use limit | 1,000,000 cents or uses |

## Create an order

```json
{
  "lines": [{ "item_id": "…", "qty": 2 }],
  "discount_percent": 10,
  "promo_code": "SAVE5"
}
```

## Errors

```json
{ "error": { "code": "PROMO_USED_UP", "message": "This code has reached its limit." } }
```

| Status | Codes |
| --- | --- |
| 401 | `NOT_SIGNED_IN` |
| 403 | `OWNER_ONLY`, `NO_SHOP`, `DEMO_LOCKED`, `BAD_ORIGIN` |
| 404 | `NOT_FOUND`, also used for another shop's data |
| 405 | `METHOD_NOT_ALLOWED` |
| 409 | `ORDER_NOT_PENDING`, `PAYMENT_LIVE`, `PAYMENTS_PENDING`, `REFUND_CHANGED`, `IDEMPOTENCY_CONFLICT` |
| 413 | `REQUEST_TOO_LARGE`, for a body over 1 MB on any route |
| 422 | `VALIDATION`, `ITEM_UNAVAILABLE`, `DISCOUNT_TOO_HIGH`, `ORDER_TOO_LARGE`, `PROMO_INVALID`, `PROMO_USED_UP`, `CASH_TOO_LOW`, `PAYNOW_UNAVAILABLE`, `NOTHING_TO_REFUND`, `IMAGE_INVALID` |
| 429 | `LIMIT_REACHED` |
| 500 | `INTERNAL_ERROR` |
| 502 | `STRIPE_ERROR`, `PAYMENT_UNCERTAIN`, `EMAIL_FAILED` |
| 503 | `IMAGE_FAILED` |

- A duplicate promo code and an invalid Stripe signature are `VALIDATION`.
- Cash and cancel close a live Stripe attempt first. They, PayNow and $0 payment return `PAYMENT_LIVE` if an attempt is still live, such as one started at the same moment.
- Repeating a payment with the same method, or repeating a cancel, returns the saved order unchanged.
- If closing a Stripe attempt finds that it was paid, cash, PayNow and cancel return `ORDER_NOT_PENDING`. The page then reads the order again.

## Pages

| Page | Notes beyond the product spec |
| --- | --- |
| `/login` | Google sign-in, with a notice that continuing confirms the person is 18 or over and agrees to the terms of use and privacy policy; the demo shop, with "Try it as the owner" and "Try it as a cashier" |
| `/invitations` | Any person. One card for each invitation, with "Join" and "Decline". "Not now" if the person has a shop. "Delete account" is below "Sign out" |
| `/start` | A person with no current shop. Their other shops, or "You're not in a shop", with "Create your own shop" if they own none. "Delete account" is below "Sign out" |
| `/items` | Image upload, hidden in the demo shop |
| `/pos` | The cart stays in the browser until Pay |
| `/pay/:orderId` | Asks for the payment method first, "Check payment", QR expiry and new QR. No customer fields. |
| `/done/:orderId` | Invoice QR and "New sale" |
| `/orders` | Search by number, refunds, payment warnings |
| `/promos` | |
| `/reports` | |
| `/settings` | Read-only in the demo shop |
| `/settings/payments` | Read-only in the demo shop |
| `/settings/team` | "Invite cashier", then members with "Remove", then invitations with "Send again" and "Cancel". Read-only sample in the demo shop |
| `/settings/account` | "Sign out everywhere", "Delete account", and "Leave shop" for a cashier, who sees no other settings tab. The demo shop shows a notice instead |
| `/invoice#token` | Public. View, PDF and email. Demo shop invoices have no email option. |

Every other page needs a session. A cashier can open only `/pos`, `/pay`, `/done` and `/settings/account`; an owner page opened by its address goes to `/pos`.

`/`, where Google sign-in also leads, goes to:

1. `/login` without a session
2. `/invitations` if there are any. For a person with a shop, "Not now" skips this until the next sign-in in that browser.
3. `/start` without a current shop
4. `/pos` otherwise
