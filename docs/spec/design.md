# Design

The app has two themes with the same layout. Light or dark follows the device setting. The [mockups](https://claude.ai/artifact/Ef9eDHYZY34xSZy5NcGEqu#page-mockups) are visible only to the maintainer. If they differ from the spec, the spec wins.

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
- **Main area and side panel:** the panel holds the current sale, order details or an edit form. It moves below the main area on narrow screens.
- **Item tile:** image on the left, then name, price and SKU. The quantity in the cart shows on the corner of the image.
- **Corners:** 18 px for tiles, 14 px for main buttons, 10 px for fields.
- **Touch:** every control is at least 44 px high.

## Accessibility

- Text has a contrast of at least 4.5:1 in both themes.
- Colour is never the only sign of a status or selection.
- Item images are decorative, because the name is next to them, so they have empty alternative text.

## Not designed yet

- Phone layout for the sale page. The desktop version puts the cart below every item, which is too far to scroll.
- Loading, empty and error states.
