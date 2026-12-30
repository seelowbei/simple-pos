# Security

## Login and sessions

- FastAPI exchanges Google's code itself, using `state`, `nonce` and PKCE held in a 10-minute `__Host-google_login` cookie. It checks the ID token's issuer, audience, expiry and nonce, and identifies people by `sub`. It does not check the token's signature, because the token comes straight from Google over HTTPS.
- The Google email must be verified.
- The first login creates the shop, unless the person has an open [invitation](#invitations). The shop is named after the Google email, cut to 100 characters. The name appears on public invoices, so owners can change it in settings. A later login updates the stored email but never the shop name, and never creates a shop, even for someone who has none.
- There is no checkbox for the terms. The login page says that continuing with Google confirms the person is 18 or over and agrees to the terms of use and privacy policy, so every successful Google login, first or later, sets `users.legal_accepted_at` to the current time, and the same column in `owners`. It keeps only the latest agreement, with no document version: compare it with the effective dates on the published pages. In `owners` it is empty for the demo shop, and for owners who have not signed in since it was added.
- A failed or cancelled login returns to `/login?error=google`, which shows a message. The log says which check failed, without its value.
- The session ID has 256 random bits and sits in a `__Host-session` cookie: `Secure`, `HttpOnly`, `SameSite=Lax`. D1 stores only its SHA-256 hash. Local development uses plain `session` and `google_login` cookies, because it runs over HTTP.
- Sessions last 14 days, or 24 hours for the demo shop.
- "Sign out" ends only the current session. "Sign out everywhere", on the Account page, ends all the person's sessions on every device, including the current one, for example after losing a phone. It is refused in the demo shop, whose sessions have no person. There is no list of devices.
- Every session request that changes data must have an `Origin` equal to `APP_ORIGIN`. `SameSite` alone does not protect against other `cellow.space` subdomains. `CurrentUser` checks this, and `CurrentMember` and `CurrentOwner` build on it, so every session route is covered. `POST /auth/demo` checks it too, so another site cannot switch someone from their own shop to the demo shop.
- A session is a person in a shop. The membership is read on every request, so access ends on the next request after it is removed, in every browser.

## Roles

A member of a shop is its owner or a cashier. A shop has exactly one owner, who cannot be removed or leave. Ownership cannot be transferred. A person can own at most one shop, and be a cashier in any number of others.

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

## Invitations

- The owner invites a cashier by email address. An invitation lasts 7 days, and sending it again renews it.
- It matches the verified Google email, ignoring case. Nothing else is normalised, so `a.b@gmail.com` does not match `ab@gmail.com`.
- The link in the email is only the app's address. It holds no secret, so forwarding it gives nobody access.
- Nobody joins without accepting. Accepting, declining and cancelling delete the invitation.
- An expired one stays on the owner's list, so it can be sent again, until the nightly job deletes it 7 days after it expired.
- A new person with an open invitation gets an account but no shop. Anyone without their own shop can create one.
- **Email ownership:** for an address outside Gmail or Google Workspace, Google checked the address in the past and may not know that it has changed hands. The owner sees every member's address and can remove them.
- **Unwanted emails:** an owner can invite strangers, up to the daily limit.

### Joining and leaving

| Person who signs in | Result |
| --- | --- |
| New, with no invitation | A new shop and the welcome email |
| New, with an invitation | An account but no shop. The invitations page opens. |
| Has an account but no shop, such as a removed cashier | The start page, which offers "Create your own shop" |
| Has a shop and a new invitation | The invitations page, with "Not now" to go on to Sell |

- Joining makes that shop the current one. At sign-in the current shop is the person's own, or else the one they joined first.
- **Removed by the owner:** access ends on the person's next request, and the page says they no longer have access to the shop.
- **Leaving:** a cashier can leave from the Account page.
- An unpaid order they started stays open. The owner can finish it, or the scheduled job cancels it. Their past orders still show who sold them.

## Several shops in one browser

- The session holds the current shop, so switching applies to every tab of that browser. How each tab follows is in [architecture.md](architecture.md#the-current-shop).
- A tab that has not caught up cannot write to the wrong shop: an order with another shop's items is `ITEM_UNAVAILABLE`, another shop's order is a 404, and owner pages only ever work in the one shop the person owns.

## Account deletion

- A person deletes their account on the Account page, or on the invitations and start pages, after typing DELETE. It removes the person, their own shop with its items, photos, promo codes, orders, refunds and invoices, and their sessions on every device. Other shops they belong to are kept. There is no undo or grace period.
- Invoice links that customers already have stop working. The page says to save any records first.
- It is refused while a Stripe payment is open, so money cannot arrive for an order that no longer exists.
- Signing in with the same Google account later creates a new, empty shop.
- Backups outlast the deletion: D1 Time Travel can restore the database for up to 30 days on Workers Paid. The privacy policy must say so. The day's image upload and invitation email counts are kept, so deleting the account does not restart them. They hold only a hash of the Google account ID, and go in the nightly cleanup.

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
| Invoice emails, per owner | 50 a day |
| Email, demo shop | Not available |
| Demo sign-in, per IPv4 address or IPv6 /64 network | 50 a day |
| New orders in the demo shop | 500 a day |
| New items in the demo shop | 100 a day, the same as the items a shop can have on sale |
| New promo codes in the demo shop | 50 a day |
| Items, per shop | 100 on sale and 500 in total, including hidden ones |
| Image uploads, per owner | 50 a day |
| Invitation emails, per owner | 20 a day, including sending again |
| Members and invitations, per shop | 20 in total, including the owner and expired invitations |

- The email limit uses `invoices.email_count`: one update adds 1 only if the count is below 3, and no email is sent if no row changes. The same batch counts it towards the owner's daily limit first, only if the invoice has emails left.
- The daily limit on invoice emails stops an owner from sending spam by creating many invoices. The customer sees a message to try again tomorrow or download the PDF, and the invoice keeps its emails.
- The daily limits use `usage_counters` in D1, because Cloudflare's rate limiting binding is approximate and only supports 10 or 60 second periods.
- The limits per owner count by a SHA-256 hash of the Google account ID, not by the shop ID. Deleting the account and signing in again makes a new shop, but does not restart the day's count.
- IP addresses are stored only as a keyed hash and deleted by the nightly job.
- The address comes from `CF-Connecting-IP`, which Cloudflare sets. IPv6 addresses are counted by their /64 network, because one connection can use any address in it. If the header is missing or unreadable, or `IP_HASH_KEY` is missing, the demo sign-in returns `INTERNAL_ERROR` and the log says which one, so the limit is never skipped.
- An email is counted before sending, and a failed send still counts. An invitation that is refused, or that does not exist, sends nothing and is not counted. An image upload is counted before its file is saved in the same way, so the limit also covers KV writes.
- The demo shop never calls Mailjet. Its invoice page hides the email option, and the API returns `DEMO_LOCKED`.

## Email

### Invoice emails

The sender is `SENDER_ADDRESS`, which differs between [staging and production](environments.md#variables), named "`<shop name>` via Simple POS". Remove line breaks from shop names and escape all shop text in the HTML. The subject is "Invoice `<number>` from `<shop name>`". The app sets its wording and the links, not the owner.

### Welcome email

Creating a person's own shop, at the first login or later, sends one email to their Google address, from `WELCOME_SENDER_ADDRESS` with the name "Simple POS". It says the account has a new shop, lists the first steps and links to the app. It holds no shop text.

- Later logins, and a first login that creates no shop, send nothing. Deleting the account and signing in again creates a new shop, so it sends another.
- The demo shop never sends one, because it does not use Google login.
- It is sent after the shop is saved. If it fails, the log says why, the shop stays and nothing is retried.

### Invitation email

The sender is the same as for the welcome email, and the subject is "You're invited to a shop on Simple POS". It gives the shop name, the address to sign in with, the expiry date in Singapore and a link to `APP_ORIGIN`, and says to ignore it if unexpected.

- The shop name is the only text the owner controls. It is escaped, has no line breaks, and stays out of the subject and sender name.
- The demo shop never sends one.
- A failed send is not retried and still counts. The invitation stays valid.

### All emails

- Mailjet's open and click tracking are off for every message. Click tracking would pass the private invoice link through Mailjet's redirects.
- For invoices, `EMAIL_FAILED` covers a refused message, a missing setting and a timeout. After a timeout the email may still have been sent, so the server never retries.
- On staging, an address that is not in `EMAIL_ALLOWLIST` is never sent to Mailjet. An invoice email is still counted and returns `EMAIL_FAILED`; a welcome email is only logged; an invitation returns `email_sent: false`.

## Other rules

- A request body over 1 MB is refused on every route before it is loaded, with or without a session.
- Secrets are Worker secrets and are never logged. Do not log tokens, email addresses, cookies or full webhook bodies.
- `web/public/_headers` sets the headers for the web app. Scripts, styles, fonts and requests may only use our own address, and inline scripts and `<style>` tags are blocked. Images may also be `data:` or `blob:`, for QR codes and photo previews. No other site may show the app in a frame. `Strict-Transport-Security` makes a browser that has opened the app use only HTTPS for it for the next year; browsers ignore it on local HTTP.
- Those headers do not cover `/api` responses, which get theirs from `response_headers.py`, errors included: a content security policy that allows nothing, the same `Strict-Transport-Security`, `nosniff`, `noindex`, `Referrer-Policy: same-origin` and `Cache-Control: no-store`. A route that sets one of these itself, such as an item image, keeps its own.
- Only `/api/docs` has a wider policy, for the Swagger script and styles it loads from jsDelivr. Both are pinned to one version with an integrity hash, because the page is on the app's own address and a changed file could act as whoever opens it. To update them, change the version and both hashes in `docs_page.py`.
- The app sends `Referrer-Policy: same-origin`, and only the invoice page sends `no-referrer`.
- All SQL uses bound parameters.
