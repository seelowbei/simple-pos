# API and pages

All paths start with `/api`. Interactive docs are at `/api/docs`. Requests and responses are JSON, except for item images.

**Access:** S = session, P = public.

| Method and path | Access | Purpose |
| --- | --- | --- |
| `GET /health` | P | Status and environment, for smoke tests |
| `GET /auth/google/login` | P | Send the user to Google |
| `GET /auth/google/callback` | P | Create or find the owner, start a session |
| `POST /auth/demo` | P | Start a demo shop session |
| `POST /auth/logout` | S | End the session |
| `GET /me` | S | Current shop, including `is_demo` |
| `GET, POST /items` | S | List and add items |
| `PATCH, DELETE /items/{id}` | S | Edit an item; remove it by making it inactive |
| `PUT, DELETE /items/{id}/image` | S | Add or replace the item's image; remove it. Not available in the demo shop |
| `GET /images/{image_id}` | S | Image file for the signed-in shop |
| `GET, POST /promos` | S | List and create codes; the server generates a code if none is given |
| `PATCH, DELETE /promos/{id}` | S | Edit limit, dates and minimum spend; deactivate |
| `POST /cart/quote` | S | Preview totals and check a promo code |
| `POST /orders` | S | Create an order and claim the promo use |
| `GET /orders?from=&to=&q=&cursor=` | S | List orders; `q` matches an order or invoice number |
| `GET /orders/{id}` | S | Saved order, status and invoice link |
| `POST /orders/{id}/cancel` | S | Cancel an unpaid order |
| `POST /orders/{id}/pay/cash` | S | Record cash received and change |
| `POST /orders/{id}/pay/paynow` | S | Return a Stripe or system QR; `{"method": "auto"}` or `"system"` |
| `POST /orders/{id}/pay/none` | S | Complete a $0 order |
| `POST /orders/{id}/confirm-paynow` | S | Cashier confirms a system QR payment |
| `POST /orders/{id}/payment-check` | S | Ask Stripe for the payment's status |
| `POST /orders/{id}/refunds/quote` | S | Calculate a refund |
| `POST /orders/{id}/refunds` | S | Record a cash refund |
| `GET, PATCH /settings` | S | Shop details, GST and maximum discount |
| `GET /settings/payments` | S | Stripe status and PayNow details |
| `PUT /settings/paynow` | S | Save PayNow details |
| `POST, DELETE /stripe/connect` | S | Start or continue setup; disconnect |
| `GET /reports/sales?from=&to=` | S | Sales figures |
| `GET /public/invoice` | P | Invoice data |
| `POST /public/invoice/email` | P | Send a copy, at most 3 per invoice; not available for the demo shop |
| `POST /webhooks/stripe` | Signature | Stripe events |

- **Invoice token:** sent in the `X-Invoice-Token` header, never in the API path, so it stays out of request logs.
- **Idempotency:** `POST /orders` and `POST /orders/{id}/refunds` require an `Idempotency-Key` header. The same key and body return the original result; the same key with a different body returns `IDEMPOTENCY_CONFLICT`.
- **Item images:** items return `image_url`, or `null` without an image. `PUT` takes the raw JPEG as `image/jpeg` and returns the item. Save a new item first, then upload its image.
- **Promo limit:** `max_uses` cannot be set below the current `used_count`.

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
| 403 | `DEMO_LOCKED`, `BAD_ORIGIN` |
| 404 | `NOT_FOUND`, also used for another shop's data |
| 405 | `METHOD_NOT_ALLOWED` |
| 409 | `ORDER_NOT_PENDING`, `PAYMENT_LIVE`, `PAYMENTS_PENDING`, `REFUND_CHANGED`, `IDEMPOTENCY_CONFLICT` |
| 422 | `VALIDATION`, `SHOP_SETUP_REQUIRED`, `ITEM_UNAVAILABLE`, `DISCOUNT_TOO_HIGH`, `ORDER_TOO_LARGE`, `PROMO_INVALID`, `PROMO_USED_UP`, `CASH_TOO_LOW`, `PAYNOW_UNAVAILABLE`, `NOTHING_TO_REFUND`, `IMAGE_INVALID` |
| 429 | `LIMIT_REACHED` |
| 500 | `INTERNAL_ERROR` |
| 502, 503 | `STRIPE_ERROR`, `PAYMENT_UNCERTAIN`, `EMAIL_FAILED`, `IMAGE_FAILED` |

## Pages

| Page | Notes beyond the product spec |
| --- | --- |
| `/login` | Google sign-in and "Try the demo" |
| `/items` | Image upload, hidden in the demo shop |
| `/pos` | The cart stays in the browser until Pay |
| `/pay/:orderId` | Cash or PayNow, "Check payment", QR expiry and new QR. No customer fields. |
| `/done/:orderId` | Invoice QR and "New sale" |
| `/orders` | Search by number, refunds, payment warnings |
| `/promos` | |
| `/reports` | |
| `/settings` | Read-only in the demo shop |
| `/settings/payments` | Read-only in the demo shop |
| `/invoice#token` | Public. View, PDF and email. Demo shop invoices have no email option. |

Every other page needs a session. `/` goes to `/pos`, or to `/login` without a session.
