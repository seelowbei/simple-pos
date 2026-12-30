# Payments

An order is `pending`, then `paid` or `cancelled`. Every payment method ends in the shared "mark paid" write in [data-model.md](data-model.md).

| Method | Who confirms | Condition |
| --- | --- | --- |
| Cash | Cashier enters the amount received | Received ≥ total |
| Stripe PayNow | Stripe webhook, or the server checking Stripe | Stripe ready, total ≥ $0.50 |
| System PayNow QR | Cashier, after checking the shop's bank app | PayNow details saved, total > $0 |
| None | The page, automatically | Total is $0 |

**Which QR to show:** Stripe if it is ready and the total is at least $0.50; otherwise the system QR if PayNow details are saved; otherwise PayNow is disabled with a link to payment settings. A QR is made only after the cashier chooses PayNow. If Stripe fails, the cashier may choose the system QR once the Stripe attempt is closed.

## Stripe PayNow

### Connecting an account

1. Create a connected account in Singapore with `POST /v2/core/accounts`: `dashboard=full`, `fees_collector=stripe`, `losses_collector=stripe`. Request the `paynow_payments` capability in the merchant configuration.
2. Send the owner to Stripe-hosted onboarding, with a link from `POST /v2/core/account_links`.
3. On return, and on every `account.updated` event, fetch the account from Stripe and save its status. Stripe returns the owner to `/settings/payments`, so `GET /settings/payments` does the fetch until the account is `ready`. If Stripe does not answer, it returns the saved status.

Only these two calls use Stripe's v2 API, which needs a `Stripe-Version` header. On 30 Dec 2026 Stripe refused to create accounts through v1, because this is a new Connect platform. Everything else stays on v1, which [accepts accounts made through v2](https://docs.stripe.com/connect/accounts-v2/migrate-integration) and still sends `account.updated` for them.

Stripe's hosted onboarding has no OAuth step, so there is no `state` to check. If a reconnected account is already set up, the owner goes straight back to the settings page. The demo shop is linked to `DEMO_STRIPE_ACCOUNT_ID` at demo sign-in.

| Status | Rule |
| --- | --- |
| `not_connected` | Not linked in this app |
| `incomplete` | Details not submitted, or Stripe needs more information |
| `under_review` | Details submitted, but charges or PayNow not active yet |
| `ready` | Charges enabled and `paynow_payments` active |

**Disconnect** returns `PAYMENTS_PENDING` while any attempt is live. Otherwise it unlinks the account in this app and keeps the ID for reconnecting. If the owner disconnects from Stripe's side, `account.application.deauthorized` clears the ID.

### Creating a QR

1. Close any live attempt (see below).
2. Insert a `creating` attempt, only if the order is still pending. The unique index allows one live attempt per order.
3. Create and confirm a PaymentIntent on the owner's account, using the `Stripe-Account` header, the attempt ID as the idempotency key, and the attempt and order IDs as metadata.
4. Save the PaymentIntent ID, set the attempt to `open`, and return the QR from `next_action.paynow_display_qr_code`.

The QR lasts 1 hour. In test mode, scanning it opens a Stripe page where the tester authorizes or expires the payment. An expired one counts as failed.

Stripe's PayNow guide confirms in the browser with Stripe.js. The hosting test proved on staging, on 30 Dec 2026, that the server can confirm instead, so Stripe.js is not used.

### Closing an attempt

Used before switching method, making a new QR, cancelling, and resetting the demo shop.

1. If the PaymentIntent ID was never saved, repeat the create call with the same idempotency key to recover it. If Stripe definitely rejected the request, mark the attempt `cancelled` and stop. Losing access (401 or 403), a rate limit and a key conflict are not definite, because the first request may have worked.
2. Ask Stripe to cancel the PaymentIntent. On success, mark the attempt `cancelled`.
3. If Stripe refuses, fetch the PaymentIntent:
   - `succeeded`: mark the order paid and stop the original action.
   - `canceled`: mark the attempt `cancelled` and continue.
   - Anything else, or no answer: return `PAYMENT_UNCERTAIN` and leave the order pending.

Cash, system QR and cancellation are never allowed while an attempt is live.

### Lost access

If a shop removes this app from Stripe while a QR is live, Stripe refuses us the account and the attempt can never be closed. The scheduled job then cancels the order, once all of these are true:

1. Stripe refuses the account with status 403 and code `account_invalid`.
2. The QR's 1-hour life is over.
3. Our own key works: Stripe still gives it the demo shop's account, `DEMO_STRIPE_ACCOUNT_ID`.

The third check is needed because Stripe can give the same answer when our key is wrong. On 30 Dec 2026 it answered an invalid test key with `account_invalid`, although its [docs](https://docs.stripe.com/error-codes) describe that code only as an account problem. If the check fails, or the demo account is not set, the order stays pending.

Timeouts, rate limits, server errors and other refusals are not lost access. The attempt becomes `cancelled` with `access_lost = 1`, and the order gets a payment warning with the reason `access_lost`, because a customer may have paid just before access was lost. The owner must check Stripe. Only the scheduled job does this; cancelling by hand still returns `PAYMENT_UNCERTAIN`.

### Webhook

`POST /api/webhooks/stripe` is registered for events on connected accounts.

1. Read the raw body and verify `Stripe-Signature`: HMAC-SHA256 over `timestamp.body`, constant-time comparison against every `v1` value, 5-minute tolerance.
2. Ignore live-mode events.
3. Handle the event, then return 200. Return 500 if saving fails, so Stripe retries.

| Event | Action |
| --- | --- |
| `payment_intent.succeeded` | Find the attempt from the metadata. Check account, amount, currency and PaymentIntent ID, then mark paid. If the ID was not saved yet, save it. |
| `payment_intent.payment_failed` | Set the attempt to `failed`; the page offers a new QR |
| `account.updated` | Refresh the owner's Stripe status |
| `account.application.deauthorized` | Unlink the account |

If an old attempt is paid while a newer one is live, the event is refused, so Stripe sends it again after the newer one closes.

Unknown events and orders return 200 and change nothing. A mismatch is logged, returns 200 and does not mark the order paid.

If a payment succeeds for an order that is already cancelled or paid another way, record the attempt as `succeeded` and show a warning on `/orders`, so the owner can sort it out in Stripe.

### Checking for payment

The payment page reads the saved order status every 2 seconds. The "Check payment" button calls `POST /orders/{id}/payment-check`, where the server fetches the PaymentIntent and applies the same checks as the webhook. It is limited to one call every 5 seconds in the page.

## System PayNow QR

The server builds the text and the browser draws the QR.

| Field | Value |
| --- | --- |
| `00` | `01` |
| `01` | `12` |
| `26` | `00`=`SG.PAYNOW`, `01`=`0` for mobile or `2` for UEN, `02`=number (`+65XXXXXXXX` for mobile), `03`=`0` for a fixed amount |
| `52` | `0000` |
| `53` | `702` |
| `54` | Amount, such as `40.00` |
| `58` | `SG` |
| `59` | Display name, up to 25 plain English letters, digits and symbols |
| `60` | `Singapore` |
| `62` | `01`=order number |
| `63` | CRC-16/CCITT-FALSE, 4 hex digits |

This layout is from general knowledge of the format, not a checked source. The bank-app acceptance check must pass before release; compare the decoded details and do not send the payment.

- The demo shop's system QR, including the preview in settings, shows "Demo: do not pay" next to it. Other shops' QRs do not. If the page cannot tell which shop it is, it shows the label.
- The preview asks for $0.01 with the reference `PREVIEW`, so it has the same layout as a real one.
- Owners must tick "This is my own mobile number or UEN" when saving.
- A mobile number has 8 digits after `+65`. A UEN has 9 to 13 letters and digits. Spaces and hyphens are removed, and nothing checks that the number is registered for PayNow.
- The demo shop's number comes from `DEMO_PAYNOW_TYPE` and `DEMO_PAYNOW_VALUE`, and is not saved in its database row. If they are missing or do not match, it has no system QR.
- `confirm-paynow` works only after a system QR was shown, and never while a Stripe attempt is live. Without a QR shown it returns `PAYNOW_UNAVAILABLE`.
- When the cashier leaves a system QR that was shown, the page asks them to check that no transfer arrived.

## Unpaid orders

Leaving the payment page to edit the cart cancels the order. Orders left open are cancelled after about 1 hour by the [scheduled job](architecture.md#scheduled-jobs). A bank transfer to a system QR that arrives later is not visible to the app.
