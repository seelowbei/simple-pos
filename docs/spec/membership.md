# Shop membership

**Planned, not built.** The other spec files describe the app as it is today. Each [task](../tasks.md#6-shop-membership) moves its part of this file into them when it ships, because a test compares the tables in [api.md](api.md) with the real routes.

An owner invites cashiers by email and removes them at any time. A person has one account and can belong to several shops.

## Roles

| | Owner | Cashier |
| --- | --- | --- |
| Sell: see items, quote, create an order | Yes | Yes |
| Cart discount up to the shop's maximum, and promo codes | Yes | Yes |
| Take any payment, check it, cancel an unpaid order | Yes | Yes |
| Show the invoice QR after a sale | Yes | Yes |
| Orders list, refunds, reports | Yes | No |
| Change items, images and promo codes | Yes | No |
| Settings and team | Yes | No |

- A shop has exactly one owner, who cannot be removed or leave. Ownership cannot be transferred.
- A person can own at most one shop, and be a cashier in any number of others.
- The server enforces the roles. Hiding a page is only for convenience.
- A cashier can open any order of the shop by its ID, because another cashier may finish the sale. There is no list to find IDs from.

## Joining a shop

1. The owner enters an email address on the Team page. The app saves an invitation that lasts 7 days, then emails a link to the app.
2. The person signs in with Google, using that address.
3. The page asks "Join *shop name* as a cashier?", with "Join" and "Decline".
4. Joining makes that shop the current one and opens Sell.

- An invitation matches the verified Google email, ignoring case. Nothing else is normalised, so `a.b@gmail.com` does not match `ab@gmail.com`. The email says which address to sign in with.
- The link is only the app's address. It holds no secret, so forwarding it gives nobody access.
- Nobody joins without pressing "Join".
- Accepting, declining and cancelling delete the invitation. An expired one stays on the Team page, so it can be sent again, until the nightly job deletes it 7 days after it expired.
- Sending again renews the 7 days.
- Inviting an address that already has an invitation, or is already a member, returns `VALIDATION`.
- The API never tells the owner whether an address already has an account.

### First sign-in

| Person | Result |
| --- | --- |
| New, with no invitation | A new shop and the welcome email, as today |
| New, with an invitation | An account but no shop. The invitations page opens. |
| Has an account but no shop, such as a removed cashier | The start page, which offers "Create your own shop" |
| Has a shop and a new invitation | The invitations page, with "Not now" to go on to Sell |

The welcome email is sent when a person's own shop is created, whichever way that happens.

### Leaving

- **Removed by the owner:** the membership is read on every request, so access ends on the person's next request. The page says they no longer have access to the shop.
- **Leaving:** a cashier can leave from the Account page.
- An unpaid order they started stays open. The owner can finish it, or the scheduled job cancels it.
- Their past orders still show who sold them.

## Several shops

- The session holds the current shop. At sign-in it is the person's own shop, or else the one they joined first.
- The shop name in the menu becomes a switcher when the person has more than one shop.
- Switching applies to every tab of that browser. It clears the cart and all loaded data in the tab where it happens. Other tabs read `/me` again when they get focus, and do the same if the shop changed.
- A tab that has not caught up cannot write to the wrong shop: an order with another shop's items is `ITEM_UNAVAILABLE`, another shop's order is a 404, and owner pages only ever work in the one shop the person owns.

## Data model

```sql
CREATE TABLE users (
  id TEXT PRIMARY KEY,
  google_sub TEXT NOT NULL UNIQUE,
  email TEXT NOT NULL,
  legal_accepted_at TEXT NOT NULL,
  created_at TEXT NOT NULL
);

CREATE TABLE memberships (
  shop_id TEXT NOT NULL REFERENCES owners(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  role TEXT NOT NULL CHECK (role IN ('owner', 'cashier')),
  joined_at TEXT NOT NULL,
  PRIMARY KEY (shop_id, user_id)
);
CREATE UNIQUE INDEX one_owner_per_shop ON memberships(shop_id) WHERE role = 'owner';
CREATE UNIQUE INDEX one_owned_shop ON memberships(user_id) WHERE role = 'owner';
CREATE INDEX memberships_user ON memberships(user_id);

CREATE TABLE invitations (
  id TEXT PRIMARY KEY,
  shop_id TEXT NOT NULL REFERENCES owners(id) ON DELETE CASCADE,
  email TEXT NOT NULL CHECK (email = lower(email)),
  created_at TEXT NOT NULL,
  sent_at TEXT NOT NULL,
  expires_at TEXT NOT NULL,
  UNIQUE (shop_id, email)
);
CREATE INDEX invitations_email ON invitations(email);

CREATE TABLE member_sessions (
  id_hash TEXT PRIMARY KEY,
  user_id TEXT REFERENCES users(id) ON DELETE CASCADE,
  shop_id TEXT REFERENCES owners(id) ON DELETE SET NULL,
  demo_role TEXT CHECK (demo_role IN ('owner', 'cashier')),
  expires_at TEXT NOT NULL,
  CHECK ((user_id IS NULL) = (demo_role IS NOT NULL))
);
CREATE INDEX member_sessions_user ON member_sessions(user_id);
CREATE INDEX member_sessions_shop ON member_sessions(shop_id);

ALTER TABLE orders ADD COLUMN sold_by_user_id TEXT REFERENCES users(id) ON DELETE SET NULL;
CREATE INDEX orders_sold_by ON orders(sold_by_user_id) WHERE sold_by_user_id IS NOT NULL;
```

- `owners` stays as the shop table, and `owner_id` in other tables still means the shop. Renaming them would change almost every query for no new behaviour.
- `sold_by_user_id` is the person who pressed Pay. It is empty for older orders, the demo shop, and people who deleted their account.
- A demo session has no user. Its role comes from `demo_role`.

### Moving existing owners

The migration only adds empty tables and one column. Nothing is copied:

- **Accounts:** every Google login saves the user, then adds an owner membership for the shop in `owners` with the same `google_sub`, if there is one without a membership. This also covers a shop created by the old code during a deploy or after a rollback.
- **Sessions:** the new code reads only `member_sessions`, so everyone signs in again once.
- **Rollback:** the old code reads only `sessions`, so it never sees a cashier's session. If cashier sessions were kept there, the old code would treat every cashier as the owner. A cashier who signs in during a rollback gets their own empty shop.
- New shops still fill in `google_sub`, `email` and `legal_accepted_at` in `owners`, because the old code and a `CHECK` need them.
- `sessions` can be dropped in a later release, once a rollback past this change is no longer needed. Until then, deleting an account also deletes its rows there.

### Atomic writes

Each is one `batch()`, with the guards described in [data-model.md](data-model.md#atomic-writes).

**Sign in**
1. Insert the user, or update the email and agreement time of an existing one.
2. For a new user with no open invitation, insert a shop. Do nothing if one with that `google_sub` exists.
3. Insert the missing owner membership, selected from `owners`.
4. Insert the session, choosing its shop with a subquery.

**Invite**
1. Count the email towards the shop's daily limit.
2. Insert the invitation, only if members and invitations together are below 20. No rows means `LIMIT_REACHED`, and the count from step 1 stays.
3. After the batch, send the email.

**Accept**
1. Insert the cashier membership by selecting the invitation, only if its email is the user's and it has not expired.
2. Set the session's shop, only if that membership exists.
3. Delete the invitation, only if that membership exists.

If step 1 matches nothing, return `NOT_FOUND`. An invitation cancelled at the same moment therefore either adds the member or does nothing.

**Remove or leave:** delete the membership, only if its role is `cashier`.

**Delete an account:** delete the person's own shop and its data as today, if they own one, then the user. The foreign keys remove the memberships, invitations and sessions, and clear `sold_by_user_id` on orders in other shops. Cashiers of a deleted shop keep their accounts.

## API

`/me` describes the person and the current shop, instead of only the shop:

```json
{
  "email": "cashier@example.test",
  "shop": {
    "id": "…",
    "shop_name": "Kopi Corner",
    "role": "cashier",
    "is_demo": false,
    "gst_registered": true,
    "max_discount_percent": 20
  },
  "shops": [{ "id": "…", "shop_name": "Kopi Corner", "role": "cashier" }],
  "invitations": [{ "id": "…", "shop_name": "Teh House", "expires_at": "2027-01-06T04:00:00Z" }]
}
```

`shop` is `null` when the person has no current shop, including after they were removed from it. `email` is `null` in the demo shop.

### Access

| Level | Dependency | Meaning |
| --- | --- | --- |
| Person | `CurrentUser` | Signed in, with or without a shop |
| Member | `CurrentMember` | Owner or cashier of the current shop |
| Owner | `CurrentOwner` | Owner of the current shop |

`CurrentOwner` keeps its name and becomes stricter, so a route is closed to cashiers unless it is changed on purpose. All three check the `Origin`. `UnlockedOwner` builds on `CurrentOwner`, as now.

**Member routes:** `GET /items`, `GET /images/{image_id}`, `POST /cart/quote`, `POST /orders`, `GET /orders/{id}`, `POST /orders/{id}/cancel`, the three `POST /orders/{id}/pay/…` routes, `POST /orders/{id}/confirm-paynow`, `POST /orders/{id}/payment-check` and `GET /settings/payments`, which the payment page needs to know if PayNow is set up.

**Person routes:** `GET /me`, `DELETE /me`, `POST /auth/logout`, and those marked below.

Every other session route is for the owner. A test lists the level of every route, so a new one cannot be opened by accident.

### New routes

| Method and path | Level | Purpose |
| --- | --- | --- |
| `GET /team` | Owner | Members and invitations |
| `POST /team/invitations` | Owner | Invite; takes `{"email": "…"}` |
| `POST /team/invitations/{id}/resend` | Owner | Send again and renew |
| `DELETE /team/invitations/{id}` | Owner | Cancel |
| `DELETE /team/members/{user_id}` | Owner | Remove a cashier |
| `POST /me/invitations/{id}/accept` | Person | Join the shop and switch to it |
| `POST /me/invitations/{id}/decline` | Person | Decline |
| `PUT /me/shop` | Person | Switch shop; takes `{"shop_id": "…"}` |
| `DELETE /me/shops/{shop_id}` | Person | Leave a shop as a cashier |
| `POST /me/shops` | Person | Create the person's own shop, if they have none |

- `POST /auth/demo` takes an optional `{"role": "cashier"}`. The default is `owner`.
- Inviting and sending again return the invitation with `email_sent`. If the email fails, the invitation still works and `email_sent` is false, so the page asks the owner to tell the person themself.
- `GET /orders/{id}` and the orders list add `sold_by`, an email address. It is `null` for a cashier and never on an invoice.
- Another shop's member or invitation, and an invitation for another address, return `NOT_FOUND`.
- In the demo shop, all team changes, `DELETE /me` and the `/me/…` routes return `DEMO_LOCKED`.

### New errors

| Status | Code | Meaning |
| --- | --- | --- |
| 403 | `OWNER_ONLY` | A cashier used an owner route |
| 403 | `NO_SHOP` | The person has no current shop, or was removed from it |

## Email

The invitation comes from `WELCOME_SENDER_ADDRESS`, named "Simple POS", with the subject "You're invited to a shop on Simple POS". It gives the shop name, the address to sign in with, the expiry date, a link to `APP_ORIGIN`, and says to ignore it if unexpected.

- The shop name is the only text the owner controls. It is escaped, has no line breaks, and stays out of the subject and sender name.
- The usual rules apply: no tracking, allowed addresses only on staging, Mailpit only in local, and never from the demo shop.
- A failed send is not retried.

## Limits

| Item | Limit |
| --- | --- |
| Invitation emails, per shop | 20 a day, including sending again |
| Members and invitations, per shop | 20 in total, including the owner |
| Life of an invitation | 7 days |

Both limits return `LIMIT_REACHED`. The daily one uses `usage_counters`, and a failed send still counts.

## Demo shop

- The login page offers "Try the demo", and "Try it as a cashier" below it. Both count towards the same daily sign-in limit.
- The Team page shows fixed sample members and one sample invitation, which are not in the database. Every button is off, with a notice that the demo shop's team cannot change.

## Pages

| Page | For | Contents |
| --- | --- | --- |
| `/settings/team` | Owner | A Team tab after Payments. "Invite cashier", then members with email, role, date joined and "Remove", then invitations with email, date sent, expiry, "Send again" and "Cancel". |
| `/invitations` | Person | One card for each invitation, with "Join" and "Decline". "Not now" if the person has a shop. |
| `/start` | Person with no shop | "You're not in a shop", the address they signed in with, "Create your own shop" and "Sign out" |
| `/settings/account` | Everyone | Cashiers see it without the other tabs, with "Leave shop" and "Delete account" |

- **Cashier's menu:** Sell, Account and "Sign out". An owner page opened by its address goes to `/pos`.
- **Opening the app:** `/` goes to `/invitations` if there are any, to `/start` without a shop, and otherwise to `/pos`. "Not now" lasts until the next sign-in.
- **`NO_SHOP`** reloads `/me` and shows "You no longer have access to *shop name*". The page then offers the person's other shops, or opens `/start`.
- **Confirm first:** removing a cashier, leaving a shop and cancelling an invitation. The dialog for removing says that access ends at once and past orders are kept.
- **Order details** show "Sold by" to the owner when it is known.
- **Wording for cashiers:** the sale page with no items, and PayNow that is not set up, say "Ask the shop owner to…" in place of links to owner pages.

## Known limits

- **Finding a sale again:** cashiers have no Orders page. If the tab closes, only the owner can reopen an unpaid order or show a paid order's invoice.
- **Discounts:** any cashier can give the shop's maximum discount. `sold_by` shows who did, but the report has no figures for each cashier.
- **Email ownership:** for an address outside Gmail or Google Workspace, Google checked the address in the past and may not know that it has changed hands. The owner sees every member's address and can remove them.
- **Unwanted emails:** an owner can invite strangers, up to 20 a day.

## Acceptance checks

- [ ] A cashier can complete a sale with each payment method, and gets `OWNER_ONLY` from every owner route.
- [ ] A removed cashier's next request is refused, in every open browser.
- [ ] A person signed in with another address cannot see or accept an invitation.
- [ ] An expired or cancelled invitation cannot be accepted.
- [ ] A new person with an invitation gets no shop and no welcome email unless they create a shop.
- [ ] An owner from before the change signs in and finds the same shop and data.
- [ ] The previous release refuses a cashier's session.
- [ ] A person in two shops sees only the current shop's data, and switching clears the cart.
- [ ] Deleting an account removes the person's own shop and leaves other shops' orders in place.
- [ ] The 21st invitation email in a day is refused, even when requests arrive together.
- [ ] The demo shop sends no invitations and its team cannot change.
