# LED Badge WebApp

*Deutsch · [English](README.en.md)*

Bespielt LED-Namensschilder mit CH58x-Controller direkt aus dem Browser – per Bluetooth Low Energy oder per USB-Kabel (für die reine USB-Variante). Es braucht keine Installation, nur HTML, CSS und JavaScript.

![LED Badge WebApp per Bluetooth verbunden: LED-Vorschau, Speicherplätze M1–M8 als Tabs, Text mit Emoji-Leiste und Effekten](docs/screenshot-de.png)

**Online starten:** [fearthedude.github.io/led-badge-web](https://fearthedude.github.io/led-badge-web/) – in Chrome oder Edge öffnen, Badge per Bluetooth oder USB verbinden, fertig.

Das Protokoll wird beim Verbinden automatisch erkannt:

| Badge-Typ | BLE-Dienst | Display | Protokoll |
|---|---|---|---|
| Badge Magic / LSLED („wang“) | `FEE0` / Merkmal `FEE1` | 44 × 11 | 64-Byte-Header + 11 Byte je 8 Spalten, unverschlüsselt |
| idealLED / Shining Masks | `FEE9` | 48 × 12 | AES-ECB-verschlüsselte Befehle |

**USB:** Die USB-Variante der Badge-Magic-/LSLED-Badges (USB-ID `0416:5020`) wird per WebHID angesprochen. Sie bekommt dasselbe Datenpaket wie per Bluetooth, nur in 64-Byte-HID-Reports. Ein einmal freigegebenes USB-Badge wird beim nächsten Öffnen der Seite automatisch erkannt, wenn es eingesteckt ist.

Die Oberfläche gibt es auf **Deutsch** und **Englisch** (Auswahl oben rechts; beim ersten Aufruf gilt die Browsersprache).

Bei einem unbekannten Badge listet die App alle gefundenen Dienste und Merkmale unter **Protokoll & Diagnose** auf.

## Starten

Web Bluetooth und WebHID (USB) funktionieren nur in **Chrome oder Edge** und nur in einem *sicheren Kontext* (HTTPS oder `localhost`). USB geht nur am Computer, nicht auf Android oder iOS.

Unter **Linux** braucht der USB-Zugriff eine udev-Regel, z. B. `/etc/udev/rules.d/99-led-badge.rules` mit `KERNEL=="hidraw*", ATTRS{idVendor}=="0416", ATTRS{idProduct}=="5020", MODE="0666"`. Windows und macOS brauchen nichts.

- **Lokal:** im Projektordner einen Webserver starten und `http://localhost:8123` öffnen:
  ```powershell
  python -m http.server 8123
  ```
- **Online:** [https://fearthedude.github.io/led-badge-web/](https://fearthedude.github.io/led-badge-web/) in Chrome oder Edge öffnen – nichts herunterladen, nichts installieren; Updates sind automatisch dabei. Alternativ den Ordner auf einen eigenen HTTPS-Webspace laden.
- **iPhone/iPad:** Safari kann kein Web Bluetooth. Die App „Bluefy“ funktioniert.

## Funktionen

- Text mit 20 Pixelfonts (u. a. X11 Fixed, Spleen, Tamzen, ProFont, Pixel Operator, Silkscreen, m5x7, Kenney) oder dem Original-Badge-Font
- Emoji-Leiste mit 20 Emojis: im Textfeld farbig, auf dem Badge als eigene 11×11-Monochrom-Pixelgrafik
- Display-Farbe (Rot, Blau, Weiß, Grün, Lila) wählbar: färbt LED-Vorschau und Oberfläche passend zum Badge (das Badge meldet seine Farbe nicht selbst)
- Pixel-Editor zum Nachbearbeiten und Zeichnen, Bild-Import (wird auf 12 px Höhe skaliert)
- 8 Speicherplätze M1–M8 (wang-Badges, Bezeichnung wie am Badge) mit eigenem Inhalt, Effekt, Tempo, Blinken und Rahmen-Lauflicht; alle aktiven auf einmal oder nur einen übertragen; Vorschau einzeln oder als Ablauf „M1-8“
- Effekte: stehend, links, rechts, hoch, runter, Schnee u. a., dazu Geschwindigkeit und Helligkeit
- Badges, die nach dem Schreiben trennen, werden beim nächsten Senden automatisch wieder verbunden
- Animierte LED-Vorschau
- Display an/aus, 8 eingebaute Animationen
- Favoriten (werden im Browser gespeichert)

## Aufbau

| Datei | Inhalt |
|---|---|
| `js/aes.js` | AES-128-ECB (WebCrypto kann kein ECB) |
| `js/badge-ble.js` | BLE-Verbindung, Diagnose, Auswahl des Protokoll-Treibers |
| `js/badge-usb.js` | USB-Verbindung per WebHID (wang-Badges, 64-Byte-Reports) |
| `js/protocols.js` | Treiber: „wang“ (FEE0) und idealLED (FEE9) |
| `js/bitmap.js` | Bitmap-Modell (11 oder 12 Zeilen), Text- und Bild-Rendering |
| `js/font.js` | Badge-Font aus dem Python-Projekt |
| `js/fonts.js` | Pixelfonts, vorkonvertiert aus BDF/TTF (Lizenzen in `licenses/`) |
| `js/emoji.js` | Emoji-Liste mit Monochrom-Pixelgrafiken (zum Anpassen als ASCII-Art) |
| `js/app.js` | Oberfläche |
| `i18n/i18n.js` | Übersetzungsfunktion und Sprachumschaltung |
| `i18n/de.js`, `i18n/en.js` | Texte je Sprache |
| `tools/check-i18n.js` | Prüft die Übersetzungen auf fehlende oder ungenutzte Texte |
| `tools/convert_fonts.py` | Erzeugt `js/fonts.js` aus BDF/TTF-Quellen |

**Weitere Sprache hinzufügen:** `i18n/de.js` nach `i18n/xx.js` kopieren, `I18N.add('xx', …)` anpassen und übersetzen, in `index.html` vor `js/aes.js` einbinden. Danach prüfen:

```powershell
node tools/check-i18n.js
```

Protokolle nach [fossasia/badgemagic-android](https://github.com/fossasia/badgemagic-android) („wang“) und [timhodson/ble-led-badge](https://github.com/timhodson/ble-led-badge) (idealLED, MIT-Lizenz, inkl. Font).

## Links

**Badge kaufen** (Affiliate-Links\*)

- [LED-Badge bei AliExpress](https://s.click.aliexpress.com/e/_c4pea5mz)
- [LED-Badge bei Amazon](https://link.amazon/B0feZAGn3)

**Browser**

- [Browser-Unterstützung für Web Bluetooth (caniuse.com)](https://caniuse.com/web-bluetooth)
- [Browser-Unterstützung für WebHID (caniuse.com)](https://caniuse.com/webhid)

\* Affiliate-Links: Kaufst du über einen dieser Links, erhalte ich eine kleine Provision. Für dich ändert sich der Preis nicht.

## Lizenz

Dieses Projekt steht unter der [PolyForm Noncommercial License 1.0.0](LICENSE.md): Nutzen, Ändern und Weitergeben ist für nicht-kommerzielle Zwecke frei, kommerzielle Nutzung ist nicht erlaubt. Es ist damit „source available“, aber kein Open Source im Sinne der OSI.

Der Badge-Font und der idealLED-Treiber stammen aus [timhodson/ble-led-badge](https://github.com/timhodson/ble-led-badge) und stehen weiterhin unter der MIT-Lizenz. Die Pixelfonts haben eigene freie Lizenzen (Public Domain, CC0, MIT, BSD, SIL OFL). Details stehen in [THIRD-PARTY-NOTICES.md](THIRD-PARTY-NOTICES.md), die Lizenztexte im Ordner [`licenses/`](licenses/).
