# Design

The app has two themes with the same layout. Light or dark follows the device setting. The main screens are shown under [Mockups](#mockups). If a mockup differs from the spec, the spec wins.

## Colours

| Use | Light: black and white | Dark: graphite and lime |
| --- | --- | --- |
| Page | `#ffffff` | `#1b1c1d` |
| Side panel, item tile | `#f2f2f2` | `#2a2c2d` |
| Text | `#111111` | `#f4f5f2` |
| Secondary text, field borders | `#5c5c5c` | `#b4b7b1` |
| Divider | `#d6d6d6` | `#45484a` |
| Main button | `#111111` with `#ffffff` text | `#d3e27a` with `#23270f` text |
| Selected item, quantity badge | `#111111` | `#d3e27a` |
| Top menu | `#111111` | `#1b1c1d` |
| Current page in the menu | `#ffffff` with `#111111` text | `#3b3e40` with `#f4f5f2` text |

Status colours are used only for statuses and warnings, always with an icon and text:

| Status | Light: background, text | Dark: background, text |
| --- | --- | --- |
| Good: paid, active | `#dff2e6`, `#0f5f36` | `#1f3b2b`, `#9fe0b8` |
| Warning: part refunded, used up | `#fdeccb`, `#734500` | `#443413`, `#f5cf85` |
| Problem: cancelled, "Demo: do not pay" | `#fbe1de`, `#a3201a` | `#4a2321`, `#ffb3ab` |

Define the colours once as CSS variables for Tailwind and shadcn/ui. Components use the variables, never colour codes.

**Always light:** the customer invoice, its PDF and every QR code, so they print and scan reliably.

## Type

Outfit, in weights 400 to 700, served from our own files so visitors' browsers do not contact Google Fonts. Prices and totals use figures of equal width.

## Layout

- **Top menu:** shop name, then Sell, Orders, Items, Promos, Reports, Settings and "Sign out". A long shop name is shortened with "…". A cashier's menu has only Sell, Account and "Sign out". The shop name opens a list of the person's shops when they have more than one. The demo banner sits above it.
- **Main area and side panel:** the panel holds the current sale, order details or an edit form. On narrow screens it becomes a screen of its own.
- **Item tile:** image on the left, then name, price and SKU. The quantity in the cart shows on the corner of the image.
- **Corners:** 18 px for tiles, 14 px for main buttons, 10 px for fields.
- **Touch:** every control is at least 44 px high.

### Sale page on narrow screens

Below 900 px wide, the tiles and side panel do not fit next to each other. The sale page then uses separate screens, so the total stays visible however many items the shop has:

| Screen | Contents |
| --- | --- |
| Items | Search, then a list with a small image, name, price and SKU on each row. Tapping an item adds it. Items in the sale show − and + with the quantity between them, in place of the badge. |
| Current sale | Quantities, discount, promo code and subtotal, with the total and Pay fixed at the bottom. "Back" returns to the items. |
| Menu | The top menu as a full-screen list, opened from a button beside the shop name |

- A bar fixed to the bottom of the items screen shows the number of items and the total, and opens the current sale. It is hidden while the sale is empty.
- Both screens use the same cart, so moving between them loses nothing.
- The menu screen is used on every page at this width, not only the sale page.
- The demo banner is shortened to "Shared demo shop. Resets at 4:00 am."

### Payment page on narrow screens

At the same width, the payment page drops the order summary and shows the number of items and the total. The main button stays fixed at the bottom.

| Screen | Contents |
| --- | --- |
| Choose a method | Amount, "How is the customer paying?" and the methods |
| Stripe PayNow, demo shop only | Amount, QR and payment status, with "Check payment" and "New QR" at the bottom |
| Shop's own QR | Amount, QR, "Demo: do not pay" in the demo shop only, and the bank app reminder, with "Payment received" at the bottom |
| Cash | Amount to pay, cash received, quick amounts and a keypad, with the change and "Record cash payment" at the bottom |
| Payment done | Amount paid, change to give and the invoice QR, with "New sale" at the bottom |

- The page first shows the amount and asks "How is the customer paying?", with a large button for each method and none selected: Cash and PayNow, or Cash, SG PayNow and Stripe PayNow in the demo shop. After the choice they become tabs at the top. This applies at every width.
- If no PayNow method can be used, the page opens on Cash. The rules for each method are in [payments.md](payments.md).
- The mockups show an earlier version, with PayNow first and one PayNow button in every shop.
- "Cancel order" in the header replaces "Cancel and edit cart" and returns to the current sale. There is no back arrow, because leaving this page cancels the order.
- The cash field uses the keypad on the page and does not open the phone's keyboard, which would cover the change and the main button.

### Other pages on narrow screens

At the same width, tables become lists, and whatever the side panel holds opens as its own screen with a back arrow. The header shows the page name in place of the shop name.

| Page | List or main screen | Opens as its own screen |
| --- | --- | --- |
| Orders | Search, dates and payment warnings, then order number, status, time, method and total | Order details, then "Refund items" |
| Items | Search and "Add item", then image, name, SKU, price and a "Hidden" label. A notice when 100 items are on sale | Add or edit an item. A dialog confirms a new $0.00 price |
| Promos | "New promo code", then code, status, use, dates and value | Add or edit a code |
| Reports | One column. Net sales first, then a bar for each day, top items and the breakdowns | |
| Settings | Shop, Payments, Team and Account as tabs, with one column of fields | |

- The main button of a form stays fixed at the bottom. Payment settings is the exception, because its buttons act on separate sections.
- The refund total stays above the refund button, which names the amount: "Refund $5.45 in cash".

### Login page

Two parts: signing in, and the demo shop on a grey panel. They sit side by side, and the demo shop goes below on narrow screens. No menu.

- **Signing in:** logo, "Simple POS", what the app is, and "Sign in with Google" with Google's logo, followed by the age and terms notice. Messages such as "You've been signed out" sit above the button.
- **Demo shop:** says that no account is needed and when it resets, then one button for each role, with what that role can do. If the demo does not open, the reason sits above these buttons.

### Invitations and start pages

One narrow column without the menu. The address the person signed in with and "Sign out" are at the bottom. A small "Delete account" section is below them.

### Confirmation dialogs

Removing a cashier, cancelling an invitation and leaving a shop ask first. The dialogs for removing and leaving say that access ends at once and past orders are kept.

## Loading, empty and error states

These work the same way at every width. A message sits where the missing content would be, and the rest of the page stays usable.

**Loading**
- Show grey shapes in the layout of the content, with "Loading" announced to screen readers. Any pulsing stops when the device asks for reduced motion.
- A button that is saving or paying cannot be pressed again until the server answers.

**Empty**

| State | Message | Action |
| --- | --- | --- |
| No items in the shop | "Add your first item" | "Add item" |
| No items on sale, for a cashier | "No items on sale", and to ask the shop owner to add some | |
| No search match | "No items match …", with the search text | "Clear search" |
| No orders on the chosen dates | "No orders on …", with the dates | Change the dates |
| Empty cart, wide screens | "No items yet", with Pay disabled | Choose an item |

**Errors**

| State | What the page does |
| --- | --- |
| Content did not load | Says what did not load and offers "Try again". The current sale is kept. |
| Offline | Shows a notice and disables Pay, including for cash, because the server records every payment. The cart is kept. |
| Item no longer on sale, or a promo code problem | Marks the item or field, hides the total and disables Pay until it is fixed |
| Form not saved | Says so at the top and explains each problem under its field. What was typed is kept. |
| Signed out | Goes to the login page with "You've been signed out" |
| No longer in the shop | Goes to the start page with "You no longer have access to …" |
| Shop did not switch | Says which shop is still open, and keeps the sale |
| Invitation email not sent | Says the person is invited, and asks the owner to tell them the app's address |
| Not signed out everywhere | Says so in that section of the Account page. The person stays signed in, and the sale is kept |
| Account not deleted | Says so in the dialog and keeps it open, so the person can try again |
| Page did not open, or crashed | "This page didn't open", with "Try again". Cashier pages keep the menus. |
| Page or record not found | "We can't find that page", with a link to Sell |
| QR expired | Replaces the QR with a message and "New QR" |
| Payment failed | Offers "New QR" and "Pay with cash" |
| Payment uncertain (`PAYMENT_UNCERTAIN`) | Tells the cashier not to take another payment, and offers only "Check payment" |
| Stripe error (`STRIPE_ERROR`) | Offers "Try again", and "Use SG PayNow" if it is set up |

- Errors say what happened and what to do next. They never show error codes, and never say a payment was not received unless the server has checked.
- Errors are announced to screen readers when they appear, and field errors are linked to their field.

## Accessibility

- Text has a contrast of at least 4.5:1 in both themes.
- Colour is never the only sign of a status or selection.
- Item images are decorative, because the name is next to them, so they have empty alternative text.

## Mockups

These images are in `docs/spec/mockups/`. Replace them when the design changes. The full set, with every page in both themes, is on a canvas visible only to the maintainer: [desktop pages](https://claude.ai/artifact/Ef9eDHYZY34xSZy5NcGEqu#page-mockups), [phone sale and payment](https://claude.ai/artifact/Ef9eDHYZY34xSZy5NcGEqu#page-phone), [phone management](https://claude.ai/artifact/Ef9eDHYZY34xSZy5NcGEqu#page-manage) and [loading, empty and error states](https://claude.ai/artifact/Ef9eDHYZY34xSZy5NcGEqu#page-states).

### Sale page

![Sale page in the light theme, with item tiles on the left and the current sale on the right](mockups/sell-light.png)

![Sale page in the dark theme](mockups/sell-dark.png)

### Sale page on narrow screens

![Items, current sale and menu screens on a phone in the light theme](mockups/phone-light.png)

![Items, current sale and menu screens on a phone in the dark theme](mockups/phone-dark.png)

### Payment page on narrow screens

![PayNow, shop's own QR, cash and payment done screens on a phone in the light theme](mockups/phone-pay-light.png)

![PayNow, shop's own QR, cash and payment done screens on a phone in the dark theme](mockups/phone-pay-dark.png)

### Other pages on narrow screens

![Orders, order details, refund, items and edit item screens on a phone](mockups/phone-manage-1.png)

![Promo codes, new promo code, sales report, shop settings and payment settings screens on a phone](mockups/phone-manage-2.png)

### Other pages

![PayNow payment page with a sample QR code and the order summary](mockups/pay-paynow-light.png)

![Orders page in the dark theme, with order details in the side panel](mockups/orders-dark.png)

![Items page with the edit form in the side panel](mockups/items-light.png)

![Sales report with totals, a daily chart and top items](mockups/reports-light.png)

![Customer invoice page on a phone, for a GST-registered shop](mockups/invoice.png)

![The same invoice as an A4 PDF](mockups/invoice-pdf.png)

Demo shop invoices add the "Demo" mark at the top and have no email option.

### Loading, empty and error states

![Loading, no items, no search match, no orders and items not loaded, on a phone in the dark theme](mockups/states-1.png)

![Offline, sale needs changes, form errors, signed out and page not found, on a phone in the dark theme](mockups/states-2.png)

![QR expired, payment failed, payment not confirmed and Stripe not responding, on a phone in the dark theme](mockups/states-3.png)
