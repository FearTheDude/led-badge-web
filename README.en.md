# LED Badge WebApp

*[Deutsch](README.md) · English*

Programs LED name badges with a CH58x controller straight from the browser – via Bluetooth Low Energy or via USB cable (for the USB-only variant). No installation needed, just HTML, CSS and JavaScript.

![LED Badge WebApp connected via Bluetooth: LED preview, memory slots M1–M8 as tabs, text with emoji bar and effects](docs/screenshot-en.png)

**Run online:** [fearthedude.github.io/led-badge-web](https://fearthedude.github.io/led-badge-web/) – open it in Chrome or Edge, connect the badge via Bluetooth or USB, done.

The protocol is detected automatically when connecting:

| Badge type | BLE service | Display | Protocol |
|---|---|---|---|
| Badge Magic / LSLED (“wang”) | `FEE0` / characteristic `FEE1` | 44 × 11 | 64-byte header + 11 bytes per 8 columns, unencrypted |
| idealLED / Shining Masks | `FEE9` | 48 × 12 | AES-ECB-encrypted commands |

**USB:** The USB variant of the Badge Magic/LSLED badges (USB ID `0416:5020`) is driven via WebHID. It receives the same data packet as via Bluetooth, just in 64-byte HID reports. A USB badge that has been granted once is detected automatically the next time the page is opened, as long as it is plugged in.

The interface is available in **German** and **English** (selector in the top right corner; on the first visit the browser language is used).

For an unknown badge, the app lists all services and characteristics it finds under **Log & diagnostics**.

## Starting

Web Bluetooth and WebHID (USB) only work in **Chrome or Edge** and only in a *secure context* (HTTPS or `localhost`). USB works on computers only, not on Android or iOS.

On **Linux**, USB access needs a udev rule, e.g. `/etc/udev/rules.d/99-led-badge.rules` containing `KERNEL=="hidraw*", ATTRS{idVendor}=="0416", ATTRS{idProduct}=="5020", MODE="0666"`. Windows and macOS need nothing.

- **Locally:** start a web server in the project folder and open `http://localhost:8123`:
  ```powershell
  python -m http.server 8123
  ```
- **Online:** open [https://fearthedude.github.io/led-badge-web/](https://fearthedude.github.io/led-badge-web/) in Chrome or Edge – nothing to download or install; updates are included automatically. Alternatively, upload the folder to your own HTTPS web space.
- **iPhone/iPad:** Safari has no Web Bluetooth. The app “Bluefy” works.

## Features

- Text in 20 pixel fonts (including X11 Fixed, Spleen, Tamzen, ProFont, Pixel Operator, Silkscreen, m5x7, Kenney) or the original badge font
- Emoji bar with 20 emojis: in colour in the text field, as a dedicated 11×11 monochrome pixel graphic on the badge
- Selectable display colour (red, blue, white, green, purple): tints the LED preview and the interface to match the badge (the badge does not report its colour)
- Pixel editor for touching up and drawing, image import (scaled to 12 px height)
- 8 memory slots M1–M8 (wang badges, named as on the badge), each with its own content, effect, speed, flashing and border marquee; send all active slots at once or just one; preview a single slot or the “M1-8” sequence
- Effects: static, left, right, up, down, snow and more, plus speed and brightness
- Badges that disconnect after writing are reconnected automatically on the next send
- Animated LED preview
- Display on/off, 8 built-in animations
- Favourites (stored in the browser)

## Structure

| File | Contents |
|---|---|
| `js/aes.js` | AES-128-ECB (WebCrypto has no ECB) |
| `js/badge-ble.js` | BLE connection, diagnostics, choice of protocol driver |
| `js/badge-usb.js` | USB connection via WebHID (wang badges, 64-byte reports) |
| `js/protocols.js` | Drivers: “wang” (FEE0) and idealLED (FEE9) |
| `js/bitmap.js` | Bitmap model (11 or 12 rows), text and image rendering |
| `js/font.js` | Badge font from the Python project |
| `js/fonts.js` | Pixel fonts, pre-converted from BDF/TTF (licences in `licenses/`) |
| `js/emoji.js` | Emoji list with monochrome pixel graphics (editable as ASCII art) |
| `js/app.js` | User interface |
| `i18n/i18n.js` | Translation function and language switching |
| `i18n/de.js`, `i18n/en.js` | Texts per language |
| `tools/check-i18n.js` | Checks the translations for missing or unused texts |
| `tools/convert_fonts.py` | Generates `js/fonts.js` from BDF/TTF sources |

**Adding a language:** copy `i18n/de.js` to `i18n/xx.js`, adjust `I18N.add('xx', …)` and translate, then include it in `index.html` before `js/aes.js`. Then check:

```powershell
node tools/check-i18n.js
```

Protocols based on [fossasia/badgemagic-android](https://github.com/fossasia/badgemagic-android) (“wang”) and [timhodson/ble-led-badge](https://github.com/timhodson/ble-led-badge) (idealLED, MIT licence, including the font).

## Links

**Buy the badge** (affiliate links\*)

- [LED badge on AliExpress](https://s.click.aliexpress.com/e/_c4pea5mz)
- [LED badge on Amazon](https://link.amazon/B0feZAGn3)

**Browser**

- [Browser support for Web Bluetooth (caniuse.com)](https://caniuse.com/web-bluetooth)
- [Browser support for WebHID (caniuse.com)](https://caniuse.com/webhid)

\* Affiliate links: if you buy through one of these links, I receive a small commission. The price stays the same for you.

## Licence

This project is licensed under the [PolyForm Noncommercial License 1.0.0](LICENSE.md): use, modification and redistribution are free for non-commercial purposes; commercial use is not permitted. It is therefore “source available”, but not open source in the OSI sense.

The badge font and the idealLED driver come from [timhodson/ble-led-badge](https://github.com/timhodson/ble-led-badge) and remain under the MIT licence. The pixel fonts have their own free licences (public domain, CC0, MIT, BSD, SIL OFL). Details are in [THIRD-PARTY-NOTICES.md](THIRD-PARTY-NOTICES.md) (German), the licence texts in the [`licenses/`](licenses/) folder.
