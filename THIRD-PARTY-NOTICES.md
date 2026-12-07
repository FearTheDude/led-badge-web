# Third-Party Notices

Dieses Projekt steht unter der [PolyForm Noncommercial License 1.0.0](LICENSE.md).
Einzelne Teile stammen aus fremden Projekten und unterliegen weiterhin deren Lizenz.

## timhodson/ble-led-badge

- Quelle: <https://github.com/timhodson/ble-led-badge>
- Lizenz: MIT (so im Projekt angegeben, `README.md` und `pyproject.toml`; Autor: Tim Hodson)
- Verwendet in:
  - `js/font.js` – Badge-Font, übernommen aus `font-editor/font.json`
  - `js/protocols.js`, Abschnitt „idealLED“ – Umsetzung des FEE9-Protokolls (Befehlsformat, AES-Schlüssel, Bildformat) nach dem Python-Code des Projekts

Das Projekt enthält keine eigene Lizenzdatei. Die Copyright-Zeile unten ist aus dem angegebenen Autor und dem Erstellungsjahr des Repositorys (2026) gebildet.

```
MIT License

Copyright (c) 2026 Tim Hodson

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
```

## Pixelfonts (`js/fonts.js`)

Die Fonts wurden aus ihren BDF- bzw. TTF-Quellen in ein eigenes Spaltenformat umgewandelt (Bitmap-Konvertierung,
Glyphen auf ihre Pixel beschnitten). Die vollständigen Lizenztexte liegen im Ordner [`licenses/`](licenses/).

| Font in der App | Original | Quelle | Lizenz |
|---|---|---|---|
| Fixed 5×7, 5×8, 6×9, 6×10 | X11 „misc-fixed“ | [u8g2 `tools/font/bdf`](https://github.com/olikraus/u8g2/tree/master/tools/font/bdf) | Public Domain („Public domain font. Share and enjoy.“) |
| Spleen 5×8 | Spleen, © 2018–2026 Frederic Cambus | [fcambus/spleen](https://github.com/fcambus/spleen) | BSD 2-Clause – [licenses/BSD-2-Spleen.txt](licenses/BSD-2-Spleen.txt) |
| Tamzen 5×9 | Tamzen (© 2011 Suraj N. Kurapati), basiert auf Tamsyn (© 2010 Scott Fial) | [sunaku/tamzen-font](https://github.com/sunaku/tamzen-font) | frei, siehe [licenses/Tamzen-Tamsyn.txt](licenses/Tamzen-Tamsyn.txt) |
| ProFont 10, ProFont 11 | ProFont, © 2014 Tobias Jung, Carl Osterwald, Stephen C. Gilardi, Andrew Welch | [u8g2 `tools/font/bdf`](https://github.com/olikraus/u8g2/tree/master/tools/font/bdf), [tobiasjung.name/profont](https://tobiasjung.name/profont/) | MIT – [licenses/MIT-ProFont.txt](licenses/MIT-ProFont.txt) |
| Pixel Operator 8, Pixel Operator 8 Fett | Pixel Operator, Jayvee Enaguas (HarvettFox96) | [ttf-pixeloperator-fork](https://github.com/bauripalash/ttf-pixeloperator-fork) | CC0 1.0 (gemeinfrei) |
| Silkscreen | Silkscreen, © 2001 The Silkscreen Project Authors | [google/fonts](https://github.com/google/fonts/tree/main/ofl/silkscreen) | SIL OFL 1.1 – [licenses/OFL-Silkscreen.txt](licenses/OFL-Silkscreen.txt) |
| Arcade 8 | Press Start 2P, © 2012 The Press Start 2P Project Authors | [google/fonts](https://github.com/google/fonts/tree/main/ofl/pressstart2p) | SIL OFL 1.1 – [licenses/OFL-PressStart2P.txt](licenses/OFL-PressStart2P.txt) |
| m5x7 | m5x7, Daniel Linssen | [managore.itch.io/m5x7](https://managore.itch.io/m5x7) | CC0 1.0 (gemeinfrei; Namensnennung erwünscht) |
| Kenney Pixel, Pixel Square, Mini, Mini Square, Rocket, Rocket Square, Blocks | Kenney Fonts, Kenney (www.kenney.nl) | [kenney.nl/assets/kenney-fonts](https://kenney.nl/assets/kenney-fonts) | CC0 1.0 – [licenses/CC0-Kenney.txt](licenses/CC0-Kenney.txt) |

Die Kenney-Fonts wurden mit FontStruct erstellt; in den TTF-Dateien steht deshalb als Metadatum
„Creative Commons Attribution Share Alike 3.0“. Der Urheber stellt das Paket auf seiner Website und in der beiliegenden
`License.txt` unter CC0 bereit; darauf stützt sich die Verwendung hier. Unabhängig davon: Fonts von Kenney (www.kenney.nl).

„Press Start 2P“ ist ein reservierter Fontname. Die OFL erlaubt ihn nicht für veränderte Fassungen; die umgewandelte
Bitmap-Fassung heißt in der App deshalb „Arcade 8“.

## Protokoll-Referenz (ohne übernommenen Code)

Das Datenformat der Badge-Magic-/LSLED-Badges („wang“-Protokoll) wurde anhand der Dokumentation und des Quellcodes von
[fossasia/badgemagic-android](https://github.com/fossasia/badgemagic-android) (Apache License 2.0) nachgebaut.
Code wurde daraus nicht übernommen.
