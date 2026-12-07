"""Pixelfonts (BDF/TTF) -> js/fonts.js fuer die LED-Badge-App.

Aufruf: python -P convert_fonts.py <quellordner> <ausgabe.js>
Jede Glyphe wird auf ihre Tintenspalten beschnitten (proportionale Darstellung);
Spalten werden als Hex-Zahlen (Bit r = Zeile r ab Fontoberkante) abgelegt.
"""
import json
import os
import sys

from fontTools.pens.recordingPen import RecordingPen
from fontTools.ttLib import TTFont

SRC, OUT = sys.argv[1], sys.argv[2]
MAX_ROWS = 11  # kleinste Displayhoehe

# (id, Anzeigename, Datei, TTF-Einheiten pro Pixel oder None fuer BDF, Lizenz-Kurzinfo)
FONTS = [
    ('fixed5x7', 'Fixed 5×7', '5x7.bdf', None),
    ('fixed5x8', 'Fixed 5×8', '5x8.bdf', None),
    ('fixed6x9', 'Fixed 6×9', '6x9.bdf', None),
    ('fixed6x10', 'Fixed 6×10', '6x10.bdf', None),
    ('spleen5x8', 'Spleen 5×8', 'spleen-5x8.bdf', None),
    ('tamzen5x9', 'Tamzen 5×9', 'Tamzen5x9r.bdf', None),
    ('profont10', 'ProFont 10', 'profont10.bdf', None),
    ('profont11', 'ProFont 11', 'profont11.bdf', None),
    ('pixop8', 'Pixel Operator 8', 'PixelOperator8.ttf', 100),
    ('pixop8b', 'Pixel Operator 8 Bold', 'PixelOperator8-Bold.ttf', 100),
    ('silkscreen', 'Silkscreen', 'Silkscreen-Regular.ttf', 125),
    # OFL: konvertierte Fassung darf den reservierten Namen "Press Start 2P" nicht tragen
    ('arcade8', 'Arcade 8', 'PressStart2P-Regular.ttf', 125),
    ('m5x7', 'm5x7', 'm5x7.ttf', 64),
    ('kpixel', 'Kenney Pixel', 'kenney/Kenney Pixel.ttf', 64),
    ('kpixelsq', 'Kenney Pixel Square', 'kenney/Kenney Pixel Square.ttf', 128),
    ('kmini', 'Kenney Mini', 'kenney/Kenney Mini.ttf', 128),
    ('kminisq', 'Kenney Mini Square', 'kenney/Kenney Mini Square.ttf', 128),
    ('krocket', 'Kenney Rocket', 'kenney/Kenney Rocket.ttf', 128),
    ('krocketsq', 'Kenney Rocket Square', 'kenney/Kenney Rocket Square.ttf', 128),
    ('kblocks', 'Kenney Blocks', 'kenney/Kenney Blocks.ttf', 128),
]

CORE = [chr(c) for c in range(33, 127)] + list('ÄÖÜäöüß')
EXTRA = [chr(c) for c in range(161, 256)] + list('€„“‚‘’–—…')
CHARS = CORE + [c for c in EXTRA if c not in CORE]


def load_bdf(path):
    """-> {char: (advance, set((x, yd)))}, yd: Zeile relativ zur Grundlinie (0 = erste Zeile darunter)"""
    glyphs = {}
    lines = open(path, encoding='latin-1').read().splitlines()
    i = 0
    while i < len(lines):
        if lines[i].startswith('STARTCHAR'):
            enc = adv = None
            bbx = None
            rows = []
            i += 1
            while not lines[i].startswith('ENDCHAR'):
                p = lines[i].split()
                if p[0] == 'ENCODING':
                    enc = int(p[1])
                elif p[0] == 'DWIDTH':
                    adv = int(p[1])
                elif p[0] == 'BBX':
                    bbx = list(map(int, p[1:5]))
                elif p[0] == 'BITMAP':
                    i += 1
                    while not lines[i].startswith('ENDCHAR'):
                        rows.append(lines[i].strip())
                        i += 1
                    break
                i += 1
            if enc is not None and enc >= 0 and bbx:
                w, h, xo, yo = bbx
                px = set()
                for r, hexrow in enumerate(rows[:h]):
                    v = int(hexrow, 16) if hexrow else 0
                    nbits = len(hexrow) * 4
                    for c in range(w):
                        if v & (1 << (nbits - 1 - c)):
                            px.add((xo + c, -(yo + h - r)))
                glyphs[chr(enc)] = (adv if adv is not None else w, px)
        i += 1
    return glyphs


def flatten(rec, steps=8):
    """RecordingPen -> Liste geschlossener Polygone"""
    polys, cur, last = [], [], None
    for op, args in rec.value:
        if op == 'moveTo':
            cur = [args[0]]
            last = args[0]
        elif op == 'lineTo':
            cur.append(args[0])
            last = args[0]
        elif op == 'qCurveTo':
            pts = list(args)
            # implizite Onpoints zwischen Offpoints
            on = last
            offs = pts[:-1]
            end = pts[-1]
            segs = []
            for k, off in enumerate(offs):
                nxt = end if k == len(offs) - 1 else ((off[0] + offs[k + 1][0]) / 2, (off[1] + offs[k + 1][1]) / 2)
                segs.append((on, off, nxt))
                on = nxt
            for a, b, c in segs:
                for s in range(1, steps + 1):
                    t = s / steps
                    cur.append(((1 - t) ** 2 * a[0] + 2 * (1 - t) * t * b[0] + t * t * c[0],
                                (1 - t) ** 2 * a[1] + 2 * (1 - t) * t * b[1] + t * t * c[1]))
            last = end
        elif op == 'curveTo':
            a = last
            b, c, d = args
            for s in range(1, steps + 1):
                t = s / steps
                mt = 1 - t
                cur.append((mt ** 3 * a[0] + 3 * mt * mt * t * b[0] + 3 * mt * t * t * c[0] + t ** 3 * d[0],
                            mt ** 3 * a[1] + 3 * mt * mt * t * b[1] + 3 * mt * t * t * c[1] + t ** 3 * d[1]))
            last = d
        elif op in ('closePath', 'endPath'):
            if cur:
                polys.append(cur)
            cur = []
    if cur:
        polys.append(cur)
    return polys


def winding(polys, x, y):
    wn = 0
    for poly in polys:
        n = len(poly)
        for k in range(n):
            x0, y0 = poly[k]
            x1, y1 = poly[(k + 1) % n]
            if y0 <= y < y1 or y1 <= y < y0:
                xi = x0 + (y - y0) * (x1 - x0) / (y1 - y0)
                if xi > x:
                    wn += 1 if y1 > y0 else -1
    return wn


def load_ttf(path, unit):
    t = TTFont(path)
    cmap = t.getBestCmap()
    gs = t.getGlyphSet()
    glyphs = {}
    for ch in CHARS + [' ']:
        name = cmap.get(ord(ch))
        if not name:
            continue
        rec = RecordingPen()
        gs[name].draw(rec)
        polys = flatten(rec)
        adv = round(t['hmtx'][name][0] / unit)
        px = set()
        if polys:
            xs = [p[0] for poly in polys for p in poly]
            ys = [p[1] for poly in polys for p in poly]
            for gx in range(int(min(xs) // unit) - 1, int(max(xs) // unit) + 2):
                for gy in range(int(min(ys) // unit) - 1, int(max(ys) // unit) + 2):
                    if winding(polys, (gx + 0.5) * unit, (gy + 0.5) * unit) != 0:
                        px.add((gx, -(gy + 1)))
        glyphs[ch] = (adv, px)
    return glyphs


def build(fid, name, glyphs):
    core = [glyphs[c][1] for c in CORE if c in glyphs and glyphs[c][1]]
    top = min(y for px in core for _, y in px)
    bottom = max(y for px in core for _, y in px)
    h = bottom - top + 1
    digits = (h + 3) // 4
    out, missing, dropped = {}, [c for c in CORE if c not in glyphs], []
    for ch in CHARS:
        if ch not in glyphs:
            continue
        adv, px = glyphs[ch]
        if not px:
            continue
        if min(y for _, y in px) < top or max(y for _, y in px) > bottom:
            dropped.append(ch)
            continue
        x0 = min(x for x, _ in px)
        x1 = max(x for x, _ in px)
        cols = [0] * (x1 - x0 + 1)
        for x, y in px:
            cols[x - x0] |= 1 << (y - top)
        out[ch] = ''.join(f'{c:0{digits}x}' for c in cols)
    space = glyphs.get(' ', (None,))[0] or glyphs['n'][0]
    # Glyphen bringen ihren Abstand im Vorschub mit; beim Beschneiden faellt er weg -> Leerzeichen ohne ihn
    space = max(3, space - 1)
    return {'id': fid, 'name': name, 'h': h, 'base': -top, 'space': space, 'g': out}, missing, dropped


def preview(font, text):
    rows = [''] * font['h']
    d = (font['h'] + 3) // 4
    for ch in text:
        s = font['g'].get(ch)
        if not s:
            continue
        for k in range(0, len(s), d):
            v = int(s[k:k + d], 16)
            for r in range(font['h']):
                rows[r] += '#' if v >> r & 1 else '.'
        for r in range(font['h']):
            rows[r] += ' '
    return '\n'.join(rows)


result = []
for fid, name, fn, unit in FONTS:
    path = os.path.join(SRC, fn)
    glyphs = load_bdf(path) if unit is None else load_ttf(path, unit)
    font, missing, dropped = build(fid, name, glyphs)
    print(f"{fid}: h={font['h']} base={font['base']} space={font['space']} glyphs={len(font['g'])}"
          f" missing={''.join(missing)!r} dropped={''.join(dropped)!r}")
    print(preview(font, 'HÄgjÖüß€'))
    if font['h'] > MAX_ROWS:
        print(f'  !! zu hoch fuer {MAX_ROWS} Zeilen')
    result.append(font)

with open(OUT, 'w', encoding='utf-8', newline='\n') as f:
    f.write('// Pixelfonts fuer das LED-Badge, erzeugt aus BDF/TTF-Quellen (Lizenzen: THIRD-PARTY-NOTICES.md).\n')
    f.write('// Format je Glyphe: Spalten als Hex-Zahlen fester Laenge, Bit r = Zeile r ab Fontoberkante.\n')
    f.write('// h: Fonthoehe in Zeilen, base: Zeilen ueber der Grundlinie, space: Breite des Leerzeichens.\n')
    f.write('window.PIXEL_FONTS = [\n')
    for font in result:
        f.write('  ' + json.dumps(font, ensure_ascii=False, separators=(',', ':')) + ',\n')
    f.write('];\n')
print('->', OUT, os.path.getsize(OUT), 'Bytes')
