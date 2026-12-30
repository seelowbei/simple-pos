# Shop membership

**Partly built.** T1, accounts and memberships, and T2, cashier access, are done and described in the other spec files, which show the app as it is today. Until T3, only the demo shop has cashiers. The rest of this file is planned. Each [task](../tasks.md#6-shop-membership) moves its part of this file into them when it ships, because a test compares the tables in [api.md](api.md) with the real routes.

An owner invites cashiers by email and removes them at any time. A person has one account and can belong to several shops.

## Roles

The two roles and what each can do are in [security.md](security.md#roles). A shop has exactly one owner, who cannot be removed or leave. Ownership cannot be transferred. A person can own at most one shop, and be a cashier in any number of others.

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

The tables are in [data-model.md](data-model.md#schema), and nothing uses `invitations` yet.

### Atomic writes

Each is one `batch()`, with the guards described in [data-model.md](data-model.md#atomic-writes).

**Sign in** follows [data-model.md](data-model.md#atomic-writes), except that the shop is created only for a new user with no open invitation.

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

## API

[`GET /me`](api.md#me) adds `invitations`, a list of `id`, `shop_name` and `expires_at`. Its `shop` is then `null` for someone without a shop, including after they were removed from it.

The access levels are in [api.md](api.md). Below, "Person" is S and "Owner" is O.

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

- Inviting and sending again return the invitation with `email_sent`. If the email fails, the invitation still works and `email_sent` is false, so the page asks the owner to tell the person themself.
- Another shop's member or invitation, and an invitation for another address, return `NOT_FOUND`.
- In the demo shop, all team changes, `DELETE /me` and the `/me/…` routes return `DEMO_LOCKED`.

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

- The login page offers "Try the demo", and "Try it as a cashier" below it.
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

- **Email ownership:** for an address outside Gmail or Google Workspace, Google checked the address in the past and may not know that it has changed hands. The owner sees every member's address and can remove them.
- **Unwanted emails:** an owner can invite strangers, up to 20 a day.

## Acceptance checks

- [x] A cashier can complete a sale with each payment method, and gets `OWNER_ONLY` from every owner route.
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
