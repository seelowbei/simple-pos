# Shop membership

**Partly built.** The API is finished: T1, accounts and memberships, T2, cashier access, and T3, invitations and the team. This file holds what is left, the web pages of T4. Until they exist, cashiers can only be invited, and can only join, through the API.

An owner invites cashiers by email and removes them at any time. A person has one account and can belong to several shops. What is built is described in:

- [security.md](security.md#roles): roles, invitations, limits and emails
- [api.md](api.md): the routes, `GET /me` and `GET /team`
- [data-model.md](data-model.md#atomic-writes): the tables and atomic writes

## Joining a shop

1. The owner enters an email address on the Team page. The app emails a link to the app.
2. The person signs in with Google, using that address.
3. The page asks "Join *shop name* as a cashier?", with "Join" and "Decline".
4. Joining makes that shop the current one and opens Sell.

### First sign-in

| Person | Result |
| --- | --- |
| New, with no invitation | A new shop and the welcome email |
| New, with an invitation | An account but no shop. The invitations page opens. |
| Has an account but no shop, such as a removed cashier | The start page, which offers "Create your own shop" |
| Has a shop and a new invitation | The invitations page, with "Not now" to go on to Sell |

### Leaving

- **Removed by the owner:** access ends on the person's next request. The page says they no longer have access to the shop.
- **Leaving:** a cashier can leave from the Account page.
- An unpaid order they started stays open. The owner can finish it, or the scheduled job cancels it.
- Their past orders still show who sold them.

## Several shops

- The session holds the current shop. At sign-in it is the person's own shop, or else the one they joined first.
- The shop name in the menu becomes a switcher when the person has more than one shop.
- Switching applies to every tab of that browser. It clears the cart and all loaded data in the tab where it happens. Other tabs read `/me` again when they get focus, and do the same if the shop changed.
- A tab that has not caught up cannot write to the wrong shop: an order with another shop's items is `ITEM_UNAVAILABLE`, another shop's order is a 404, and owner pages only ever work in the one shop the person owns.

## Demo shop

- The login page offers "Try the demo", and "Try it as a cashier" below it.
- The Team page shows the API's sample team. Every button is off, with a notice that the demo shop's team cannot change.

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

## Acceptance checks

- [x] A cashier can complete a sale with each payment method, and gets `OWNER_ONLY` from every owner route.
- [x] A removed cashier's next request is refused, in every open browser.
- [x] A person signed in with another address cannot see or accept an invitation.
- [x] An expired or cancelled invitation cannot be accepted.
- [x] A new person with an invitation gets no shop and no welcome email unless they create a shop.
- [x] An owner from before the change signs in and finds the same shop and data.
- [ ] The previous release refuses a cashier's session.
- [ ] A person in two shops sees only the current shop's data, and switching clears the cart.
- [x] Deleting an account removes the person's own shop and leaves other shops' orders in place.
- [x] The 21st invitation email in a day is refused, even when requests arrive together.
- [x] The demo shop sends no invitations and its team cannot change.
