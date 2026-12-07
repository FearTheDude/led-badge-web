// Bitmap-Modell und Rendering für LED-Badges.
// Eine Bitmap ist ein Array von Spalten; jede Spalte ist eine Zahl mit einem Bit pro Zeile (Bit r = Zeile r, 0 = oben).
// Die Zeilenzahl (11 oder 12) hängt vom Badge ab und wird mit setRows() gesetzt.
(function (global) {
  'use strict';

  let ROWS = 12;
  const full = () => (1 << ROWS) - 1;

  // Badge-Font (9 Byte je 6 Spalten × 12 Zeilen), siehe docs/character-encoding.md im Python-Repo
  const COL_BYTE = [0, 2, 3, 5, 6, 8];   // Zeilen 0–7 jeder Spalte
  const PAIR_BYTE = [1, 1, 4, 4, 7, 7];  // Zeilen 8–11, je zwei Spalten in einem Byte

  /** 9 Byte → 6 Spalten (immer 12 Zeilen) */
  function decodeSegment(bytes) {
    const cols = [];
    for (let c = 0; c < 6; c++) {
      let col = 0;
      const top = bytes[COL_BYTE[c]] || 0;
      for (let r = 0; r < 8; r++) if (top & (1 << (7 - r))) col |= 1 << r;
      const nib = bytes[PAIR_BYTE[c]] || 0;
      const shift = c % 2 === 0 ? 7 : 3;
      for (let r = 0; r < 4; r++) if (nib & (1 << (shift - r))) col |= 1 << (8 + r);
      cols.push(col);
    }
    return cols;
  }

  // ---------- Pixelfonts (fonts.js) ----------

  const scratch = document.createElement('canvas');
  const sctx = scratch.getContext('2d', { willReadFrequently: true });

  const pixelFont = (id) => (global.PIXEL_FONTS || []).find((f) => f.id === id) || null;

  /** Spalten einer Glyphe (Bit r = Zeile r ab Fontoberkante) oder null */
  function pixelGlyph(font, ch) {
    const s = font && font.g[ch];
    if (!s) return null;
    const d = (font.h + 3) >> 2;
    const cols = [];
    for (let i = 0; i < s.length; i += d) cols.push(parseInt(s.slice(i, i + d), 16));
    return cols;
  }

  /** Spalten um n Zeilen nach unten (n < 0: nach oben) verschieben und auf die Displayhöhe begrenzen */
  const shiftCols = (cols, n) => cols.map((c) => (n >= 0 ? c << n : c >> -n) & full());

  // Ersatzfont für Zeichen, die einem Font fehlen: der größte Fixed-Font, der nicht höher ist
  function fallbackFont(font) {
    const fixed = (global.PIXEL_FONTS || []).filter((f) => /^fixed/.test(f.id)).sort((x, y) => y.h - x.h);
    return fixed.find((f) => f.h <= Math.max(font.h, 7)) || fixed[fixed.length - 1] || null;
  }

  /** Text mit einem Pixelfont rendern; Glyphen sind auf ihre Tinte beschnitten, Abstand per opt.spacing */
  function renderPixelText(text, opt) {
    const font = pixelFont(opt.font) || pixelFont('fixed6x10');
    if (!font) return [];
    const spacing = opt.spacing != null ? opt.spacing : 1;
    const top = Math.round((ROWS - font.h) / 2) + (opt.offsetY || 0);
    const fb = fallbackFont(font);
    const out = [];
    const gap = () => { for (let i = 0; i < spacing; i++) out.push(0); };
    for (const ch of Array.from(text)) {
      if (ch === ' ') { for (let i = 0; i < font.space; i++) out.push(0); continue; }
      if (emojiMod(ch)) continue;
      const em = emojiGlyph(ch);
      if (em) { out.push(...em); gap(); continue; }
      let cols = pixelGlyph(font, ch);
      if (cols) cols = shiftCols(cols, top);
      else if (UMLAUTS[ch] && pixelGlyph(font, UMLAUTS[ch])) {
        // Font ohne Umlaute: Punkte über den Grundbuchstaben setzen (Platz über dem Font wird genutzt)
        cols = addUmlautDots(shiftCols(pixelGlyph(font, UMLAUTS[ch]), top), ROWS, 0);
      } else if (fb && pixelGlyph(fb, ch)) {
        // an der Grundlinie des gewählten Fonts ausrichten
        cols = shiftCols(pixelGlyph(fb, ch), top + font.base - fb.base);
      } else continue;
      if (opt.bold) cols = cols.map((c, i) => c | (cols[i - 1] || 0)).concat(cols[cols.length - 1]);
      out.push(...cols);
      gap();
    }
    while (out.length && out[out.length - 1] === 0) out.pop();
    return out;
  }

  // Emojis aus emoji.js: Monochrom-Bitmap statt Farb-Glyphe
  const emojiGlyph = (ch) => (global.BadgeEmoji ? global.BadgeEmoji.glyph(ch, ROWS) : null);
  const emojiMod = (ch) => !!(global.BadgeEmoji && global.BadgeEmoji.isModifier(ch));

  const UMLAUTS = { 'ä': 'a', 'ö': 'o', 'ü': 'u', 'Ä': 'A', 'Ö': 'O', 'Ü': 'U' };

  function fontGlyph(font, ch) {
    const data = font[ch];
    if (!data) return null;
    const segs = Array.isArray(data[0]) ? data : [data];
    const cols = [];
    segs.forEach((s) => cols.push(...decodeSegment(s)));
    return cols;
  }

  /**
   * Zwei Umlaut-Punkte über einen Grundbuchstaben setzen (für Fonts ohne eigene Umlaute).
   * cols: Spalten des Grundbuchstabens (Bit r = Zeile r), nRows: Höhe der Glyphe,
   * minRow: oberste auf dem Display sichtbare Zeile (Badge-Font bei 11 Zeilen: 1).
   * Fehlt über einem Großbuchstaben der Platz für Punkte + Leerzeile, wird er gestaucht: Zeilen, die ihrer
   * Nachbarzeile gleichen (z. B. die senkrechten Striche von O/U), entfallen – die Grundlinie bleibt.
   */
  function addUmlautDots(cols, nRows, minRow = 0) {
    let a = 0, b = cols.length - 1;
    while (a < cols.length && !cols[a]) a++;
    while (b > a && !cols[b]) b--;
    if (a > b) return cols;
    const rowBits = (r) => cols.map((c) => (c >> r) & 1).join('');
    const topRow = () => {
      let t = nRows;
      cols.forEach((c) => { for (let r = 0; r < nRows; r++) if ((c >> r) & 1) { t = Math.min(t, r); break; } });
      return t;
    };
    const bottomRow = () => {
      let m = 0;
      cols.forEach((c) => { for (let r = nRows - 1; r >= 0; r--) if ((c >> r) & 1) { m = Math.max(m, r); break; } });
      return m;
    };
    // Zeile r entfernen, alles darüber eine Zeile nach unten rücken
    const removeRow = (r) => {
      const below = ~((1 << (r + 1)) - 1), above = (1 << r) - 1;
      for (let i = 0; i < cols.length; i++) cols[i] = (cols[i] & below) | ((cols[i] & above) << 1);
    };
    let top = topRow();
    for (let guard = 0; top - 2 < minRow && guard < 4; guard++) {
      const bottom = bottomRow(), mid = (top + bottom) / 2;
      let drop = -1;
      for (let r = top + 1; r <= bottom; r++) {
        if (rowBits(r) === rowBits(r - 1) && (drop < 0 || Math.abs(r - mid) < Math.abs(drop - mid))) drop = r;
      }
      if (drop < 0) {
        // keine doppelte Zeile: notfalls die ganze Glyphe nach unten schieben, wenn unten Platz ist
        if (bottom < nRows - 1) { for (let i = 0; i < cols.length; i++) cols[i] <<= 1; top = topRow(); continue; }
        break;
      }
      removeRow(drop);
      top = topRow();
    }
    const dotRow = Math.max(minRow, top - 2);
    const left = b - a >= 3 ? a + 1 : a;
    const right = b - a >= 3 ? b - 1 : b;
    cols[left] |= 1 << dotRow;
    cols[right] |= 1 << dotRow;
    return cols;
  }

  function composeUmlaut(font, ch, minRow = 0) {
    const cols = fontGlyph(font, UMLAUTS[ch]);
    return cols ? addUmlautDots(cols, 12, minRow) : null;
  }

  /** Text mit dem Badge-Font (Hersteller) rendern; fehlende Zeichen aus Fixed 6×10 */
  function renderBadgeFontText(text) {
    const font = global.BADGE_FONT || {};
    const out = [];
    // Der Font ist 12 Zeilen hoch; Zeile 0 ist praktisch leer und entfällt bei 11-zeiligen Displays
    const shift = 12 - ROWS;
    const mask = full();
    for (const ch of Array.from(text)) {
      if (emojiMod(ch)) continue;
      const em = emojiGlyph(ch);
      if (em) { out.push(0, ...em, 0); continue; }
      const cols = fontGlyph(font, ch) || (UMLAUTS[ch] && composeUmlaut(font, ch, shift));
      if (cols) {
        out.push(...cols.map((c) => (c >> shift) & mask));
      } else if (ch === ' ') {
        for (let i = 0; i < 6; i++) out.push(0);
      } else {
        const cols2 = renderPixelText(ch, { font: 'fixed6x10', spacing: 0 });
        if (cols2.length) out.push(0, ...cols2, 0);
      }
    }
    return out;
  }

  function renderText(text, opt) {
    if (!text) return [];
    return opt.font === 'badge' ? renderBadgeFontText(text) : renderPixelText(text, opt);
  }

  /** Bild auf Displayhöhe skalieren und per Schwellwert in Spalten umwandeln */
  function imageToColumns(img, { threshold = 0.5, invert = false, maxWidth = 600 } = {}) {
    const h = ROWS;
    const w = Math.max(1, Math.min(maxWidth, Math.round((img.naturalWidth || img.width) * h / (img.naturalHeight || img.height))));
    scratch.width = w;
    scratch.height = h;
    sctx.clearRect(0, 0, w, h);
    sctx.imageSmoothingEnabled = true;
    sctx.drawImage(img, 0, 0, w, h);
    const d = sctx.getImageData(0, 0, w, h).data;
    const cols = [];
    for (let x = 0; x < w; x++) {
      let col = 0;
      for (let y = 0; y < h; y++) {
        const i = (y * w + x) * 4;
        const a = d[i + 3] / 255;
        // Helligkeit auf weißem Hintergrund; dunkle Pixel = LED an
        const lum = ((0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2]) / 255) * a + (1 - a);
        let on = lum < threshold;
        if (invert) on = !on;
        if (on) col |= 1 << y;
      }
      cols.push(col);
    }
    return cols;
  }

  /** Inhalt in einer Breite zentrieren (für statische Anzeige) */
  function center(cols, width) {
    if (cols.length >= width) return cols.slice();
    const left = Math.floor((width - cols.length) / 2);
    const out = new Array(width).fill(0);
    for (let i = 0; i < cols.length; i++) out[left + i] = cols[i];
    return out;
  }

  global.Bitmap = {
    get ROWS() { return ROWS; },
    get FULL() { return full(); },
    setRows(n) { ROWS = n === 11 ? 11 : 12; },
    decodeSegment, renderText, imageToColumns, center,
    get fonts() { return (global.PIXEL_FONTS || []).map((f) => ({ id: f.id, name: f.name, h: f.h })); },
  };
})(window);
