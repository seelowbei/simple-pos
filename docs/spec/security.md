# Security

## Login and sessions

- FastAPI exchanges Google's code itself, using `state`, `nonce` and PKCE held in a 10-minute `__Host-google_login` cookie. It checks the ID token's issuer, audience, expiry and nonce, and identifies people by `sub`. It does not check the token's signature, because the token comes straight from Google over HTTPS.
- The Google email must be verified.
- The first login creates the shop, named after the Google email, cut to 100 characters. The name appears on public invoices, so owners can change it in settings. A later login updates the stored email but never the shop name.
- There is no checkbox for the terms. The login page says that continuing with Google confirms the person is 18 or over and agrees to the terms of use and privacy policy, so every successful Google login, first or later, sets `users.legal_accepted_at` to the current time, and the same column in `owners`. It keeps only the latest agreement, with no document version: compare it with the effective dates on the published pages. In `owners` it is empty for the demo shop, and for owners who have not signed in since it was added.
- A failed or cancelled login returns to `/login?error=google`, which shows a message. The log says which check failed, without its value.
- The session ID has 256 random bits and sits in a `__Host-session` cookie: `Secure`, `HttpOnly`, `SameSite=Lax`. D1 stores only its SHA-256 hash. Local development uses plain `session` and `google_login` cookies, because it runs over HTTP.
- Sessions last 14 days, or 24 hours for the demo shop.
- Every session request that changes data must have an `Origin` equal to `APP_ORIGIN`. `SameSite` alone does not protect against other `cellow.space` subdomains. `CurrentUser` checks this, and `CurrentMember` and `CurrentOwner` build on it, so every session route is covered.
- A session is a person in a shop. The membership is read on every request, so access ends on the next request after it is removed, in every browser.

## Roles

A member of a shop is its owner or a cashier. Until [invitations](membership.md) are built, only the demo shop has cashiers.

| | Owner | Cashier |
| --- | --- | --- |
| Sell: see items, quote, create an order | Yes | Yes |
| Cart discount up to the shop's maximum, and promo codes | Yes | Yes |
| Take any payment, check it, cancel an unpaid order | Yes | Yes |
| Show the invoice QR after a sale | Yes | Yes |
| Orders list, refunds, reports | Yes | No |
| Change items, images and promo codes | Yes | No |
| Settings and team | Yes | No |

- The server enforces the roles. `CurrentMember` accepts the owner and cashiers, and `CurrentOwner` only the owner. Hiding a page is only for convenience.
- A cashier can open any order of the shop by its ID, because another cashier may finish the sale. There is no list to find IDs from.
- Only the owner sees who sold an order.

## Account deletion

- An owner deletes their account in the Account tab of the settings, after typing DELETE. It removes the person, their own shop with its items, photos, promo codes, orders, refunds and invoices, and their sessions on every device. Other shops they belong to are kept. There is no undo or grace period.
- Invoice links that customers already have stop working. The page says to save any records first.
- It is refused while a Stripe payment is open, so money cannot arrive for an order that no longer exists.
- Signing in with the same Google account later creates a new, empty shop.
- Backups outlast the deletion: D1 Time Travel can restore the database for up to 30 days on Workers Paid. The privacy policy must say so. The day's image upload count, which holds the owner ID, goes in the nightly cleanup.

## Shop separation

- The owner ID comes only from the session. Repository functions require it as an argument.
- Tables without `owner_id` are reached by joining through the order or refund.
- Another shop's ID returns 404.
- The webhook finds its owner through the attempt and checks the Stripe account. The public invoice finds its owner through the token.

## Public invoices

- The token has 160 random bits and follows `#` in the link. It is stored as is, because the POS must show the link again.
- The page is `noindex` with `Referrer-Policy: no-referrer`.
- The response contains only what the invoice shows, with no internal IDs.

## Item images

- The server accepts only `image/jpeg` of at most 100 KB that starts with the JPEG signature. It does not decode the file, to save CPU time.
- Files are returned as `image/jpeg` with `X-Content-Type-Options: nosniff`, whatever was uploaded.
- The KV key starts with the owner ID from the session, so another shop's image is a 404.
- The browser redraws each photo before upload, which removes its location and camera details. A direct API call can skip this, but it only affects the caller's own shop.
- The demo shop returns `DEMO_LOCKED` for uploads and removals, so visitors cannot show images to each other.

## Limits

| Action | Limit |
| --- | --- |
| Email, per invoice | 3 in total |
| Email, demo shop | Not available |
| Demo sign-in, per IP address | 50 a day |
| New orders in the demo shop | 500 a day |
| Image uploads, per shop | 50 a day |

- The email limit uses `invoices.email_count`: one update adds 1 only if the count is below 3, and no email is sent if no row changes.
- The daily limits use `usage_counters` in D1, because Cloudflare's rate limiting binding is approximate and only supports 10 or 60 second periods.
- IP addresses are stored only as a keyed hash and deleted by the nightly job.
- The address comes from `CF-Connecting-IP`, which Cloudflare sets. If that header or `IP_HASH_KEY` is missing, the demo sign-in returns `INTERNAL_ERROR` and the log says which one, so the limit is never skipped.
- An email is counted before sending, and a failed send still counts. An image upload is counted before its file is saved in the same way, so the limit also covers KV writes.
- The demo shop never calls Mailjet. Its invoice page hides the email option, and the API returns `DEMO_LOCKED`.

## Email

### Invoice emails

The sender is `SENDER_ADDRESS`, which differs between [staging and production](environments.md#variables), named "`<shop name>` via Simple POS". Remove line breaks from shop names and escape all shop text in the HTML. The subject is "Invoice `<number>` from `<shop name>`". The app sets its wording and the links, not the owner.

### Welcome email

The Google login that creates a shop also sends one email to the owner's Google address, from `WELCOME_SENDER_ADDRESS` with the name "Simple POS". It says the account was created, lists the first steps and links to the app. It holds no shop text.

- Later logins send nothing. Deleting the account and signing in again creates a new shop, so it sends another.
- The demo shop never sends one, because it does not use Google login.
- It is sent after the shop is saved and before the redirect. If it fails, the log says why, the login still succeeds and nothing is retried.

### All emails

- Mailjet's open and click tracking are off for every message. Click tracking would pass the private invoice link through Mailjet's redirects.
- For invoices, `EMAIL_FAILED` covers a refused message, a missing setting and a timeout. After a timeout the email may still have been sent, so the server never retries.
- On staging, an address that is not in `EMAIL_ALLOWLIST` is never sent to Mailjet. An invoice email is still counted and returns `EMAIL_FAILED`; a welcome email is only logged.

## Other rules

- A request body over 1 MB is refused on every route before it is loaded, with or without a session.
- Secrets are Worker secrets and are never logged. Do not log tokens, email addresses, cookies or full webhook bodies.
- Set a content security policy, with an exception for the scripts used by `/api/docs`.
- `web/public/_headers` sets the headers for the web app. Scripts, styles, fonts and requests may only use our own address, and inline scripts and `<style>` tags are blocked. Images may also be `data:` or `blob:`, for QR codes and photo previews. No other site may show the app in a frame.
- Those headers do not cover `/api` responses, which must set their own.
- The app sends `Referrer-Policy: same-origin`, and only the invoice page sends `no-referrer`.
- All SQL uses bound parameters.
