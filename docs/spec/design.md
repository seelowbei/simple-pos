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

- **Top menu:** shop name, then Sell, Orders, Items, Promos, Reports, Settings and "Sign out". The demo banner sits above it.
- **Main area and side panel:** the panel holds the current sale, order details or an edit form. On narrow screens it moves below the main area, except on the sale and payment pages.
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
| PayNow | Amount, QR and payment status, with "Check payment" and "New QR" at the bottom |
| Shop's own QR | Amount, QR, "Demo: do not pay" and the bank app reminder, with "Payment received" at the bottom |
| Cash | Amount to pay, cash received, quick amounts and a keypad, with the change and "Record cash payment" at the bottom |
| Payment done | Amount paid, change to give and the invoice QR, with "New sale" at the bottom |

- PayNow and Cash are tabs at the top. The app picks which PayNow QR to show, using the rules in [payments.md](payments.md).
- "Cancel order" in the header replaces "Cancel and edit cart" and returns to the current sale. There is no back arrow, because leaving this page cancels the order.
- The cash field uses the keypad on the page and does not open the phone's keyboard, which would cover the change and the main button.

## Accessibility

- Text has a contrast of at least 4.5:1 in both themes.
- Colour is never the only sign of a status or selection.
- Item images are decorative, because the name is next to them, so they have empty alternative text.

## Mockups

These images are in `docs/spec/mockups/`. Replace them when the design changes. The full set, with every page in both themes, is on a canvas visible only to the maintainer: [desktop pages](https://claude.ai/artifact/Ef9eDHYZY34xSZy5NcGEqu#page-mockups) and [phone pages](https://claude.ai/artifact/Ef9eDHYZY34xSZy5NcGEqu#page-phone).

### Sale page

![Sale page in the light theme, with item tiles on the left and the current sale on the right](mockups/sell-light.png)

![Sale page in the dark theme](mockups/sell-dark.png)

### Sale page on narrow screens

![Items, current sale and menu screens on a phone in the light theme](mockups/phone-light.png)

![Items, current sale and menu screens on a phone in the dark theme](mockups/phone-dark.png)

### Payment page on narrow screens

![PayNow, shop's own QR, cash and payment done screens on a phone in the light theme](mockups/phone-pay-light.png)

![PayNow, shop's own QR, cash and payment done screens on a phone in the dark theme](mockups/phone-pay-dark.png)

### Other pages

![PayNow payment page with a sample QR code and the order summary](mockups/pay-paynow-light.png)

![Orders page in the dark theme, with order details in the side panel](mockups/orders-dark.png)

![Items page with the edit form in the side panel](mockups/items-light.png)

![Sales report with totals, a daily chart and top items](mockups/reports-light.png)

![Customer invoice page marked as a demo](mockups/invoice.png)

## Not designed yet

- Phone layouts for the management pages. Until then, their side panel goes below the main area.
- Loading, empty and error states.
