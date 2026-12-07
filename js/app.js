// Oberfläche: Speicherplätze, Text/Pixel-Editor, LED-Vorschau, Verbindung und Favoriten.
(function () {
  'use strict';

  const $ = (id) => document.getElementById(id);
  const $$ = (sel) => document.querySelectorAll(sel);
  const STORE_KEY = 'ledBadge.settings.v3';
  const FAV_KEY = 'ledBadge.favorites.v2';
  const MAX_SLOTS = 8;

  // Übersetzungen (i18n/*.js); Texte nur über t() holen, damit der Sprachwechsel alles erfasst
  const t = I18N.t;
  I18N.init();

  const modeLabel = (m) => (I18N.has(`mode.${m}`) ? t(`mode.${m}`) : m);
  const modeShort = (m) => modeLabel(m).replace(/[←→↑↓] ?| ?[←→↑↓]/g, '');
  const BRIGHT_LABEL = { 1: '25 %', 2: '50 %', 3: '75 %', 4: '100 %' };

  // Zwei Verbindungswege mit gleicher Schnittstelle; „link“ ist der gerade gewählte
  const ble = new BadgeBle();
  const usb = new BadgeUsb();
  let link = ble;
  const TRANSPORT_LABEL = { ble: 'Bluetooth', usb: 'USB' };
  const anySupported = () => BadgeBle.isSupported() || BadgeUsb.isSupported();
  let sending = false;

  // ---------- Zustand ----------
  // Pro Speicherplatz: Inhalt und Effekt. Global: Badge-Typ, Helligkeit, Displaygröße.
  const SLOT_FIELDS = ['enabled', 'source', 'text', 'font', 'spacing', 'offsetY', 'bold',
    'mode', 'center', 'flash', 'marquee', 'speed', 'editorCols'];
  const FAV_FIELDS = SLOT_FIELDS.filter((k) => k !== 'enabled');

  const DEFAULT_FONT = 'fixed6x10';
  const FONT_IDS = Bitmap.fonts.map((f) => f.id).concat('badge');

  const newSlot = (extra) => Object.assign({
    enabled: false, source: 'text', text: '', font: DEFAULT_FONT, spacing: 1, offsetY: 0,
    bold: false, mode: 'left', center: true, flash: false, marquee: false, speed: 4, editorCols: [],
  }, extra);

  const state = {
    protocol: 'wang',
    current: 0,
    preview: 'slot',          // 'slot' | 'all'
    brightness: 4,            // Stufe 1–4
    ledColor: 'red',          // Display-Farbe des Badges (nur Vorschau und Farbthema)
    displayWidth: 44,
    showAll: false,
    slots: [newSlot({ enabled: true, text: t('text.default') })],
  };

  const storage = {
    get(key) { try { return JSON.parse(localStorage.getItem(key)); } catch (e) { return null; } },
    set(key, val) { try { localStorage.setItem(key, JSON.stringify(val)); } catch (e) { /* ignorieren */ } },
  };

  (function loadState() {
    const saved = storage.get(STORE_KEY);
    if (saved) { Object.assign(state, saved); return; }
    const old = storage.get('ledBadge.settings.v2'); // Einstellungen der Vorversion übernehmen
    if (old) {
      ['protocol', 'brightness', 'displayWidth', 'showAll'].forEach((k) => { if (old[k] !== undefined) state[k] = old[k]; });
      const s = newSlot({ enabled: true });
      FAV_FIELDS.forEach((k) => { if (old[k] !== undefined) s[k] = old[k]; });
      state.slots = [s];
    }
  })();
  while (state.slots.length < MAX_SLOTS) state.slots.push(newSlot());
  state.slots = state.slots.slice(0, MAX_SLOTS).map((s) => newSlot(s));
  // Frühere Systemschriften (Arial, …, „Emoji“) gibt es nicht mehr: auf den Standard-Pixelfont umstellen
  const fixFont = (s) => {
    if (!FONT_IDS.includes(s.font)) { s.font = DEFAULT_FONT; s.bold = false; }
    delete s.size; delete s.threshold;
  };
  state.slots.forEach(fixFont);

  const save = () => storage.set(STORE_KEY, state);
  const proto = () => BadgeProtocols.byId(state.protocol);
  const banks = () => Math.min(MAX_SLOTS, proto().banks || 1);
  const S = () => state.slots[state.current];

  // ---------- Inhalt berechnen ----------
  function textColumns(s) {
    return Bitmap.renderText(s.text, { font: s.font, spacing: s.spacing, offsetY: s.offsetY, bold: s.bold });
  }

  function slotColumns(s) {
    let cols = s.source === 'pixel' ? s.editorCols.slice() : textColumns(s);
    if (!cols.some(Boolean)) return [];
    if (s.mode === 'static' && s.center && proto().features.center) cols = Bitmap.center(cols, state.displayWidth);
    return cols;
  }

  let contents = [];
  const activeSlots = () => contents
    .map((c, i) => i)
    .filter((i) => i < banks() && state.slots[i].enabled && contents[i].length);

  function refreshContent() {
    contents = state.slots.map(slotColumns);
    const c = contents[state.current];
    const dims = { w: state.displayWidth, h: Bitmap.ROWS };
    $('previewInfo').textContent = state.preview === 'all' && banks() > 1
      ? t('preview.infoAll', { n: activeSlots().length, ...dims })
      : (c.length ? t('preview.infoSlot', { n: c.length, ...dims }) : t('preview.empty'));
    renderSlotBar();
    anim.reset();
    updateButtons();
    save();
  }

  // ---------- LED-Vorschau ----------
  const led = $('ledCanvas');
  const lctx = led.getContext('2d');
  const CELL = 10;

  function sizeLed() {
    const dpr = window.devicePixelRatio || 1;
    led.width = state.displayWidth * CELL * dpr;
    led.height = Bitmap.ROWS * CELL * dpr;
    lctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }

  const css = (name) => getComputedStyle(document.documentElement).getPropertyValue(name).trim();

  function drawLed(pixelAt) {
    const W = state.displayWidth, ROWS = Bitmap.ROWS;
    const on = css('--led-on'), off = css('--led-off');
    lctx.clearRect(0, 0, W * CELL, ROWS * CELL);
    const r = CELL * 0.38;
    const dots = (lit) => {
      lctx.beginPath();
      for (let y = 0; y < ROWS; y++) for (let x = 0; x < W; x++) {
        if (!!pixelAt(x, y) === lit) {
          lctx.moveTo(x * CELL + CELL / 2 + r, y * CELL + CELL / 2);
          lctx.arc(x * CELL + CELL / 2, y * CELL + CELL / 2, r, 0, Math.PI * 2);
        }
      }
      lctx.fill();
    };
    lctx.fillStyle = off;
    dots(false);
    lctx.globalAlpha = 0.4 + 0.15 * state.brightness;
    lctx.fillStyle = on;
    lctx.shadowColor = on;
    lctx.shadowBlur = 6;
    dots(true);
    lctx.shadowBlur = 0;
    lctx.globalAlpha = 1;
  }

  const px = (col, y) => col !== undefined && ((col >> y) & 1) === 1;
  const stepsPerSec = (s) => 4 + s.speed * 5; // Näherung, die echte Geschwindigkeit hängt vom Badge ab

  /** Dauer eines Durchlaufs eines Speichers in Sekunden (für die Ablauf-Vorschau) */
  function slotDuration(s, L) {
    const W = state.displayWidth, ROWS = Bitmap.ROWS, v = stepsPerSec(s);
    const pages = Math.max(1, Math.ceil(L / W)), hold = Math.round(v * 1.5);
    if (s.mode === 'left' || s.mode === 'right') return (L + W) / v;
    if (s.mode === 'up' || s.mode === 'down') return pages * (2 * ROWS + hold) / v;
    if (s.mode === 'laser') return pages * (2 * (W + 1) + hold) / v;
    if (s.mode === 'snow') return pages * (4 * ROWS + hold) / v;
    if (s.mode === 'picture') return pages * Math.max(1, Math.round(v * 2)) / v;
    if (s.mode === 'animation') return pages * (2 * (Math.ceil(W / 2) + 1) + hold) / v;
    return 3;
  }

  /** Pixel-Funktion für einen Speicher zum Zeitpunkt t (Sekunden seit Start des Speichers) */
  function slotFrame(s, C, t) {
    const W = state.displayWidth, L = C.length, ROWS = Bitmap.ROWS;
    const v = stepsPerSec(s);
    const step = Math.floor(t * v);
    let fn;
    if (!L) {
      fn = () => false;
    } else if (s.mode === 'left') {
      const o = step % (L + W);
      fn = (x, y) => px(C[x + o - W], y);
    } else if (s.mode === 'right') {
      const pos = (step % (L + W)) - L;
      fn = (x, y) => px(C[x - pos], y);
    } else if (s.mode === 'up' || s.mode === 'down') {
      const pages = Math.max(1, Math.ceil(L / W));
      const hold = Math.round(v * 1.5);
      const per = ROWS + hold + ROWS;
      const page = Math.floor(step / per) % pages;
      const k = step % per;
      // Displayzeile y zeigt Inhaltszeile y + dy, d. h. dy < 0: Inhalt steht tiefer, dy > 0: höher
      // „hoch“: kommt von unten herein und verlässt das Display nach oben; „runter“ umgekehrt
      let dy = k < ROWS ? ROWS - k : k < ROWS + hold ? 0 : -(k - ROWS - hold);
      if (s.mode === 'up') dy = -dy;
      fn = (x, y) => { const sy = y + dy; return sy >= 0 && sy < ROWS && px(C[page * W + x], sy); };
    } else if (s.mode === 'picture') {
      // „Bild“ (am Badge beobachtet): Inhalt steht linksbündig (anders als „Stehend“ nicht zentriert);
      // längerer Inhalt wird in Seiten zu je Displaybreite umgebrochen, die nacheinander stehend gezeigt werden.
      const pages = Math.max(1, Math.ceil(L / W));
      const per = Math.max(1, Math.round(v * 2));
      const page = Math.floor(step / per) % pages;
      fn = (x, y) => px(C[page * W + x], y);
    } else if (s.mode === 'laser') {
      // „Laser“ (am Badge beobachtet): Die Spalten werden von links nach rechts nacheinander eingeblendet;
      // hat die aktuelle Spalte in einer Zeile ein Pixel, leuchtet der Rest der Zeile nach rechts wie ein
      // Strahl. Beim Löschen kommt der Strahl von links und nimmt Spalte für Spalte die Pixel weg.
      const pages = Math.max(1, Math.ceil(L / W));
      const hold = Math.round(v * 1.5);
      const sweep = W + 1;
      const per = sweep + hold + sweep;
      const page = Math.floor(step / per) % pages;
      const k = step % per;
      const off = pages === 1 && L < W ? Math.floor((W - L) / 2) : 0;
      const content = (x, y) => px(C[page * W + x - off], y);
      if (k < sweep) {
        const c = k - 1; // gerade gezeichnete Spalte (-1 = noch nichts)
        fn = (x, y) => (x <= c ? content(x, y) : c >= 0 && content(c, y));
      } else if (k < sweep + hold) {
        fn = content;
      } else {
        const c = k - sweep - hold - 1; // gerade gelöschte Spalte
        fn = (x, y) => (x > c ? content(x, y) : c < W && content(c, y));
      }
    } else if (s.mode === 'snow') {
      // „Schnee“ (am Badge beobachtet): Die Pixelreihen fallen von oben herein, jeweils mit einer Leerzeile
      // Abstand, und rücken unten zusammen. Danach fallen sie nach unten heraus, wobei zwischen den
      // Reihen wieder je eine Leerzeile entsteht.
      const pages = Math.max(1, Math.ceil(L / W));
      const hold = Math.round(v * 1.5);
      const phase = 2 * ROWS;
      const per = phase + hold + phase;
      const page = Math.floor(step / per) % pages;
      const k = step % per;
      const off = pages === 1 && L < W ? Math.floor((W - L) / 2) : 0;
      const pos = []; // Displayzeile je Inhaltszeile (außerhalb 0…ROWS-1 = unsichtbar)
      for (let r = 0; r < ROWS; r++) {
        const lag = ROWS - 1 - r; // unterste Reihe führt, darüber jeweils zwei Zeilen Abstand
        if (k < phase) pos[r] = Math.min(r, k - 1 - 2 * lag);
        else if (k < phase + hold) pos[r] = r;
        else pos[r] = r + Math.max(0, k - phase - hold - lag);
      }
      fn = (x, y) => {
        const col = C[page * W + x - off];
        for (let r = 0; r < ROWS; r++) if (pos[r] === y && px(col, r)) return true;
        return false;
      };
    } else if (s.mode === 'animation') {
      // „Vorhang“ (am Badge beobachtet): zwei senkrechte Linien laufen von der Mitte nach außen und
      // geben das Bild frei; danach laufen wieder zwei Linien von der Mitte nach außen und löschen es.
      const pages = Math.max(1, Math.ceil(L / W));
      const half = Math.ceil(W / 2), sweep = half + 1;
      const hold = Math.round(v * 1.5);
      const per = sweep + hold + sweep;
      const page = Math.floor(step / per) % pages;
      const k = step % per;
      const off = pages === 1 && L < W ? Math.floor((W - L) / 2) : 0;
      const dist = (x) => Math.floor(Math.abs(x - (W - 1) / 2)); // Abstand zur Mitte in Spalten
      const content = (x, y) => px(C[page * W + x - off], y);
      if (k < sweep) {
        fn = (x, y) => (dist(x) === k ? true : dist(x) < k && content(x, y));
      } else if (k < sweep + hold) {
        fn = content;
      } else {
        const e = k - sweep - hold;
        fn = (x, y) => (dist(x) === e ? true : dist(x) > e && content(x, y));
      }
    } else {
      // stehend (und Effekte ohne eigene Vorschau); wang-Badges zentrieren selbst
      const off = s.mode === 'static' && !proto().features.center && L < W ? Math.floor((W - L) / 2) : 0;
      fn = (x, y) => px(C[x - off], y);
    }
    let pixel = fn;
    if (s.flash && Math.floor(t * 2) % 2 === 1) pixel = () => false;
    if (s.marquee) {
      const inner = pixel, perim = 2 * (W + ROWS) - 4, shift = Math.floor(t * 8);
      pixel = (x, y) => {
        if (x > 0 && y > 0 && x < W - 1 && y < ROWS - 1) return inner(x, y);
        const i = y === 0 ? x : x === W - 1 ? W - 1 + y : y === ROWS - 1 ? W + ROWS - 2 + (W - 1 - x) : perim - y;
        return (i + shift) % 4 < 2;
      };
    }
    return pixel;
  }

  let playingSlot = -1;
  function setPlaying(i) {
    if (i === playingSlot) return;
    playingSlot = i;
    $$('.slot').forEach((el, j) => el.classList.toggle('playing', j === i));
  }

  const anim = {
    start: performance.now(),
    reset() { this.start = performance.now(); },
    frame(now) {
      const t = (now - this.start) / 1000;
      if (state.preview === 'all' && banks() > 1) {
        const act = activeSlots();
        if (!act.length) { setPlaying(-1); drawLed(() => false); return; }
        const durs = act.map((i) => slotDuration(state.slots[i], contents[i].length));
        let rest = t % durs.reduce((a, b) => a + b, 0), k = 0;
        while (rest >= durs[k] && k < act.length - 1) { rest -= durs[k]; k++; }
        setPlaying(act[k]);
        drawLed(slotFrame(state.slots[act[k]], contents[act[k]], rest));
      } else {
        setPlaying(-1);
        drawLed(slotFrame(S(), contents[state.current], t));
      }
    },
  };

  function loop(now) {
    anim.frame(now);
    requestAnimationFrame(loop);
  }

  $$('#previewSwitch button').forEach((b) => {
    b.onclick = () => { state.preview = b.dataset.preview; syncPreviewSwitch(); refreshContent(); };
  });
  function syncPreviewSwitch() {
    $$('#previewSwitch button').forEach((b) => b.classList.toggle('active', b.dataset.preview === state.preview));
  }

  // ---------- Speicherplätze ----------
  function renderSlotBar() {
    const bar = $('slotBar');
    const n = banks();
    if (bar.children.length !== n) {
      bar.textContent = '';
      for (let i = 0; i < n; i++) {
        // div statt button, damit die Symbole darin eigene Klickflächen sein dürfen
        const b = document.createElement('div');
        b.className = 'slot';
        b.setAttribute('role', 'tab');
        b.tabIndex = 0;
        b.innerHTML = '<span class="slot-head"><span class="slot-name"></span>'
          + '<button type="button" class="slot-toggle" role="switch" data-act="toggle"><span class="slot-switch"></span></button>'
          + '<span class="slot-acts">'
          + '<button type="button" class="slot-act" data-act="copy"><svg viewBox="0 0 24 24" aria-hidden="true"><rect x="8" y="8" width="12" height="12" rx="2"/><path d="M16 8V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h2"/></svg></button>'
          + '<button type="button" class="slot-act danger" data-act="clear"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 7h16M10 11v6M14 11v6M6 7l1 12a2 2 0 0 0 2 2h6a2 2 0 0 0 2-2l1-12M9 7V4h6v3"/></svg></button>'
          + '</span></span><canvas></canvas><span class="slot-text"></span>';
        b.onclick = (e) => {
          const act = e.target.closest('[data-act]');
          if (act) {
            e.stopPropagation();
            ({ copy: copySlot, clear: clearSlot, toggle: toggleSlot })[act.dataset.act](i);
            return;
          }
          selectSlot(i);
        };
        b.onkeydown = (e) => {
          if (e.target === b && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); selectSlot(i); }
        };
        bar.appendChild(b);
      }
    }
    const on = css('--led-on');
    [...bar.children].forEach((b, i) => {
      const s = state.slots[i], C = contents[i] || [];
      b.classList.toggle('current', i === state.current);
      b.classList.toggle('enabled', s.enabled && C.length > 0);
      b.setAttribute('aria-selected', i === state.current);
      b.querySelector('.slot-name').textContent = `M${i + 1}`; // so heißen die Speicher auch am Badge
      // Duplizieren: nur bei Inhalt; gesperrt, wenn der letzte Speicher belegt ist (kein Platz zum Verschieben)
      const cp = b.querySelector('[data-act="copy"]');
      cp.hidden = !C.length;
      cp.disabled = !canInsert();
      cp.title = cp.disabled ? t('slots.copyFull') : t('slots.copy');
      cp.setAttribute('aria-label', t('slots.copyAria'));
      // Mülleimer: Speicher löschen, folgende rücken nach links (bei leeren Speichern am Ende sinnlos → ausgeblendet)
      const cl = b.querySelector('[data-act="clear"]');
      cl.hidden = !C.length && !occupiedAfter(i);
      cl.title = C.length ? t('slots.clear', { slot: `M${i + 1}` }) : t('slots.clearGap');
      cl.setAttribute('aria-label', cl.title);
      // Schalter = Aktiv/Inaktiv: an (leuchtet), wenn der Speicher aktiv ist und übertragen wird
      const tg = b.querySelector('[data-act="toggle"]');
      tg.hidden = !C.length; // leerer Speicher: nichts zum Aktivieren
      tg.setAttribute('aria-checked', s.enabled && C.length > 0);
      tg.title = !C.length ? t('slots.toggleEmpty') : s.enabled ? t('slots.toggleOn') : t('slots.toggleOff');
      tg.setAttribute('aria-label', t(s.enabled ? 'slots.ariaOn' : 'slots.ariaOff', { slot: `M${i + 1}` }));
      // unter der Mini-Vorschau: Effekt und Tempo (der Inhalt ist in der Vorschau ja schon zu sehen)
      b.querySelector('.slot-text').textContent = !C.length ? t('slots.empty')
        : t('slots.summary', { mode: modeShort(s.mode), speed: s.speed });
      b.title = C.length && s.source !== 'pixel' ? s.text : '';
      const cv = b.querySelector('canvas');
      const W = state.displayWidth, ROWS = Bitmap.ROWS;
      cv.width = W; cv.height = ROWS;
      const ctx = cv.getContext('2d');
      ctx.clearRect(0, 0, W, ROWS);
      ctx.fillStyle = on;
      const off = s.mode === 'static' && !proto().features.center && C.length < W ? Math.floor((W - C.length) / 2) : 0;
      for (let x = 0; x < W; x++) for (let y = 0; y < ROWS; y++) if (px(C[x - off], y)) ctx.fillRect(x, y, 1, 1);
    });
    $('btnSendOne').textContent = `M${state.current + 1}`;
    document.querySelector('#previewSwitch [data-preview="slot"]').textContent = `M${state.current + 1}`;
  }

  function selectSlot(i) {
    state.current = i;
    // Tab gewählt → Vorschau zeigt diesen Speicher; „M1-8“ nur nach ausdrücklichem Klick darauf
    if (state.preview !== 'slot') { state.preview = 'slot'; syncPreviewSwitch(); }
    syncAllInputs();
    applyModeUi();
    setTab(S().source);
    // auf schmalen Bildschirmen ist die Tab-Leiste horizontal scrollbar: gewählten Tab sichtbar machen
    const bar = $('slotBar'), tab = bar.children[i];
    if (tab && bar.scrollWidth > bar.clientWidth) {
      bar.scrollTo({ left: tab.offsetLeft - (bar.clientWidth - tab.offsetWidth) / 2, behavior: 'smooth' });
    }
  }

  function toggleSlot(i) {
    state.slots[i].enabled = !state.slots[i].enabled;
    refreshContent();
  }
  function isEmpty(j) { return !(contents[j] || []).length; }
  /** Platz zum Einfügen, wenn der letzte Speicher leer ist (er wird beim Verschieben verdrängt) */
  function canInsert() { return isEmpty(banks() - 1); }
  function occupiedAfter(i) { return contents.some((c, j) => j > i && j < banks() && c.length); }

  /** Speicher löschen (belegt: mit Rückfrage; leere Lücke: ohne) – die folgenden rücken nach links */
  function clearSlot(i) {
    if (!isEmpty(i) && !confirm(t('slots.confirmClear', { slot: `M${i + 1}` }))) return;
    // hinten kommt ein leerer Speicher dazu
    state.slots.splice(i, 1);
    state.slots.splice(banks() - 1, 0, newSlot());
    selectSlot(state.current > i ? state.current - 1 : Math.min(state.current, banks() - 1));
  }

  /** Kopie direkt hinter Speicher i einfügen; alle folgenden rücken eine Position nach rechts */
  function copySlot(i) {
    if (!canInsert()) { $('sendMsg').textContent = t('slots.copyFull'); return; }
    const copy = newSlot(JSON.parse(JSON.stringify(state.slots[i])));
    copy.enabled = true;
    state.slots.splice(banks() - 1, 1);   // leeren letzten Speicher verdrängen
    state.slots.splice(i + 1, 0, copy);
    selectSlot(i + 1);
  }

  /** Ein leerer, inaktiver Speicher wird beim ersten Befüllen automatisch aktiviert */
  function autoEnable(wasEmpty) {
    if (wasEmpty && !S().enabled) S().enabled = true;
  }

  // ---------- Pixel-Editor ----------
  const ed = $('editorCanvas');
  const ectx = ed.getContext('2d');
  const ECELL = 14;

  function ensureEditorCols() {
    if (!S().editorCols.length) S().editorCols = new Array(state.displayWidth).fill(0);
  }

  function drawEditor() {
    ensureEditorCols();
    const cols = S().editorCols, ROWS = Bitmap.ROWS;
    const dpr = window.devicePixelRatio || 1;
    const w = cols.length * ECELL, h = ROWS * ECELL;
    ed.width = w * dpr; ed.height = h * dpr;
    ed.style.width = w + 'px'; ed.style.height = h + 'px';
    ectx.setTransform(dpr, 0, 0, dpr, 0, 0);
    const on = css('--led-on'), off = css('--led-off');
    for (let x = 0; x < cols.length; x++) {
      for (let y = 0; y < ROWS; y++) {
        ectx.fillStyle = px(cols[x], y) ? on : off;
        ectx.fillRect(x * ECELL + 1, y * ECELL + 1, ECELL - 2, ECELL - 2);
      }
    }
    // Markierung der Displaybreite
    ectx.strokeStyle = 'rgba(255,255,255,.35)';
    ectx.setLineDash([4, 4]);
    for (let x = state.displayWidth; x < cols.length; x += state.displayWidth) {
      ectx.beginPath(); ectx.moveTo(x * ECELL - .5, 0); ectx.lineTo(x * ECELL - .5, h); ectx.stroke();
    }
    ectx.setLineDash([]);
    $('editorWidth').value = cols.length;
  }

  let painting = null;
  function paintAt(e) {
    const rect = ed.getBoundingClientRect();
    const x = Math.floor((e.clientX - rect.left) / ECELL), y = Math.floor((e.clientY - rect.top) / ECELL);
    const cols = S().editorCols;
    if (x < 0 || y < 0 || x >= cols.length || y >= Bitmap.ROWS) return;
    const bit = 1 << y;
    const cur = (cols[x] & bit) !== 0;
    if (painting === null) painting = e.button === 2 ? false : !cur;
    if (cur === painting) return;
    const wasEmpty = !cols.some(Boolean);
    cols[x] = painting ? cols[x] | bit : cols[x] & ~bit;
    autoEnable(wasEmpty);
    drawEditor();
    refreshContent();
  }
  ed.addEventListener('pointerdown', (e) => { painting = null; ed.setPointerCapture(e.pointerId); paintAt(e); });
  ed.addEventListener('pointermove', (e) => { if (e.buttons) paintAt(e); });
  ed.addEventListener('pointerup', () => { painting = null; });
  ed.addEventListener('contextmenu', (e) => e.preventDefault());

  function setEditor(cols) {
    const wasEmpty = !S().editorCols.some(Boolean);
    S().editorCols = cols.map((c) => c & Bitmap.FULL);
    if (S().editorCols.some(Boolean)) autoEnable(wasEmpty);
    drawEditor();
    refreshContent();
  }

  $('editorWidth').addEventListener('change', (e) => {
    const n = Math.max(6, Math.min(2000, parseInt(e.target.value, 10) || state.displayWidth));
    const cols = S().editorCols.slice(0, n);
    while (cols.length < n) cols.push(0);
    setEditor(cols);
  });
  const ec = () => S().editorCols;
  $('btnShiftL').onclick = () => setEditor([...ec().slice(1), 0]);
  $('btnShiftR').onclick = () => setEditor([0, ...ec().slice(0, -1)]);
  $('btnShiftU').onclick = () => setEditor(ec().map((c) => c >> 1));
  $('btnShiftD').onclick = () => setEditor(ec().map((c) => c << 1));
  $('btnInvert').onclick = () => setEditor(ec().map((c) => ~c));
  $('btnClear').onclick = () => setEditor(ec().map(() => 0));

  let lastImage = null;
  function applyImage() {
    if (!lastImage) return;
    setEditor(Bitmap.imageToColumns(lastImage, {
      threshold: Number($('imgThr').value) / 100,
      invert: $('imgInvert').checked,
    }));
  }
  $('imageInput').addEventListener('change', (e) => {
    const file = e.target.files[0];
    if (!file) return;
    const img = new Image();
    img.onload = () => { lastImage = img; applyImage(); URL.revokeObjectURL(img.src); };
    img.onerror = () => log(t('editor.imgFailed'), 'error');
    img.src = URL.createObjectURL(file);
    e.target.value = '';
  });
  $('imgThr').addEventListener('input', (e) => { $('imgThrOut').value = e.target.value; applyImage(); });
  $('imgInvert').addEventListener('change', applyImage);

  $('btnToEditor').onclick = () => {
    const cols = textColumns(S());
    while (cols.length < state.displayWidth) cols.push(0);
    setTab('pixel');
    setEditor(cols);
  };

  // ---------- Tabs ----------
  function setTab(name) {
    S().source = name;
    $$('.tab').forEach((t) => {
      const active = t.dataset.tab === name;
      t.classList.toggle('active', active);
      t.setAttribute('aria-selected', active);
    });
    $$('.tab-panel').forEach((p) => { p.hidden = p.dataset.panel !== name; });
    if (name === 'pixel') drawEditor();
    refreshContent();
  }
  $$('.tab').forEach((t) => { t.onclick = () => setTab(t.dataset.tab); });

  // ---------- Text-Optionen ----------
  function bindRange(id, outId, key) {
    const el = $(id);
    el.addEventListener('input', () => {
      S()[key] = Number(el.value);
      $(outId).value = el.value;
      refreshContent();
    });
  }
  bindRange('spacingInput', 'spacingOut', 'spacing');
  bindRange('offsetInput', 'offsetOut', 'offsetY');

  $('textInput').addEventListener('input', (e) => {
    const wasEmpty = !S().text.trim();
    S().text = e.target.value;
    if (S().text.trim()) autoEnable(wasEmpty);
    refreshContent();
  });
  // Emoji-Leiste: fügt das Farb-Emoji an der Cursorposition ein, das Badge zeigt die Monochrom-Version
  (function buildEmojiBar() {
    const bar = $('emojiBar');
    const input = $('textInput');
    BadgeEmoji.list.forEach((e) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.textContent = e.ch;
      b.dataset.emoji = e.id;
      b.addEventListener('mousedown', (ev) => ev.preventDefault()); // Fokus/Cursor im Textfeld behalten
      b.onclick = () => {
        const start = input.selectionStart ?? input.value.length;
        const end = input.selectionEnd ?? start;
        input.setRangeText(e.ch, start, end, 'end');
        input.focus();
        input.dispatchEvent(new Event('input', { bubbles: true }));
      };
      bar.appendChild(b);
    });
  })();
  $('textInput').addEventListener('keydown', (e) => { if (e.key === 'Enter' && !$('btnSend').disabled) sendAll(); });

  // Schriftauswahl aus fonts.js füllen; der Hersteller-Font des Badges steht am Ende
  (function buildFontSelect() {
    const sel = $('fontSelect');
    Bitmap.fonts.forEach((f) => sel.add(new Option(`${f.name}  ·  ${f.h} px`, f.id)));
    sel.add(new Option(t('text.badgeFont'), 'badge'));
  })();
  const syncFontOpts = () => { $('sysFontOpts').hidden = S().font === 'badge'; };
  $('fontSelect').addEventListener('change', (e) => { S().font = e.target.value; syncFontOpts(); refreshContent(); });
  $('boldInput').addEventListener('change', (e) => { S().bold = e.target.checked; refreshContent(); });

  // ---------- Anzeige-Optionen ----------
  function renderModes() {
    const group = $('modeGroup');
    group.textContent = '';
    proto().modes.forEach((m) => {
      const b = document.createElement('button');
      b.dataset.mode = m;
      b.textContent = modeLabel(m);
      b.setAttribute('role', 'radio');
      b.onclick = () => { S().mode = m; applyModeUi(); refreshContent(); };
      group.appendChild(b);
    });
    state.slots.forEach((s) => { if (!proto().modes.includes(s.mode)) s.mode = 'left'; });
  }

  function applyModeUi() {
    const mode = S().mode;
    $$('#modeGroup button').forEach((b) => {
      b.classList.toggle('active', b.dataset.mode === mode);
      b.setAttribute('aria-checked', b.dataset.mode === mode);
    });
    $('centerWrap').hidden = mode !== 'static' || !proto().features.center;
  }

  $('centerInput').addEventListener('change', (e) => { S().center = e.target.checked; refreshContent(); });
  $('flashInput').addEventListener('change', (e) => { S().flash = e.target.checked; refreshContent(); });
  $('marqueeInput').addEventListener('change', (e) => { S().marquee = e.target.checked; refreshContent(); });

  function debounce(fn, ms) {
    let t; return (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); };
  }
  const live = (feature, fn) => debounce((v) => {
    if (link.connected && link.protocol.features[feature]) fn(v).catch(onError);
  }, 250);
  const liveBrightness = live('liveBrightness', (v) => link.setBrightness(v));
  const liveSpeed = live('liveSpeed', (v) => link.setSpeed(v));

  $('speedInput').addEventListener('input', (e) => {
    S().speed = Number(e.target.value); $('speedOut').value = S().speed; anim.reset(); save(); liveSpeed(S().speed);
  });
  $('brightInput').addEventListener('input', (e) => {
    state.brightness = Number(e.target.value); $('brightOut').value = BRIGHT_LABEL[state.brightness]; save(); liveBrightness(state.brightness);
  });

  $('displayWidth').addEventListener('change', (e) => {
    state.displayWidth = Math.max(12, Math.min(192, parseInt(e.target.value, 10) || 44));
    e.target.value = state.displayWidth;
    sizeLed(); drawEditor(); refreshContent();
  });
  $('showAllDevices').addEventListener('change', (e) => { state.showAll = e.target.checked; save(); });

  BadgeProtocols.list.forEach((p) => {
    const o = document.createElement('option');
    o.value = p.id;
    $('protocolSelect').appendChild(o);
  });
  $('protocolSelect').addEventListener('change', (e) => applyProtocol(e.target.value, true));

  /** Oberfläche an die Fähigkeiten des Badge-Typs anpassen */
  function applyProtocol(id, adoptSize) {
    const changed = state.protocol !== id;
    state.protocol = id;
    const p = proto();
    $('protocolSelect').value = p.id;
    Bitmap.setRows(p.rows);
    if (adoptSize && changed) state.displayWidth = p.width;
    $('displayWidth').value = state.displayWidth;
    state.slots.forEach((s) => { s.editorCols = s.editorCols.map((c) => c & Bitmap.FULL); });
    if (state.current >= banks()) state.current = 0;
    const multi = banks() > 1;
    if (!multi) state.slots[0].enabled = true; // ohne Speicher-Tabs gibt es keinen Aktiv-Schalter
    $('slotCard').classList.toggle('single', !multi);
    $('slotBar').hidden = !multi;
    $('slotTitle').textContent = multi ? t('slots.title') : t('slots.titleSingle');
    $('sendLabel').hidden = !multi;
    $('previewSwitch').hidden = !multi;
    $('btnSendOne').hidden = !multi;
    $('btnSend').textContent = multi ? t('slots.sendAll') : t('slots.sendSingle');
    $('btnSend').title = multi ? t('slots.sendAllTitle') : t('slots.sendSingleTitle');
    $('wangOpts').hidden = !p.features.flash && !p.features.marquee;
    $('quickCard').hidden = !p.features.onOff && !p.features.animations;
    $('liveHint').hidden = !p.features.liveBrightness;
    state.slots.forEach((s) => {
      if (!p.features.flash) s.flash = false;
      if (!p.features.marquee) s.marquee = false;
    });
    renderModes();
    sizeLed();
    selectSlot(state.current);
  }

  // ---------- Verbindung ----------
  const logEl = $('log');
  function log(msg, level = 'info') {
    const line = document.createElement('div');
    line.className = level;
    line.textContent = `${new Date().toLocaleTimeString(I18N.locale())}  ${msg}`;
    logEl.appendChild(line);
    while (logEl.childNodes.length > 500) logEl.removeChild(logEl.firstChild);
    logEl.scrollTop = logEl.scrollHeight;
  }
  [ble, usb].forEach((tr) => tr.addEventListener('log', (e) => log(e.detail.msg, e.detail.level)));

  $('btnCopyLog').onclick = async () => {
    const text = `${navigator.userAgent}\n${logEl.innerText}`;
    try {
      await navigator.clipboard.writeText(text);
      $('copyMsg').textContent = t('log.copied');
    } catch (e) {
      const range = document.createRange();
      range.selectNodeContents(logEl);
      const sel = getSelection(); sel.removeAllRanges(); sel.addRange(range);
      $('copyMsg').textContent = t('log.selected');
    }
  };

  // Status als Schlüssel merken, damit er beim Sprachwechsel neu beschriftet werden kann
  let lastStatus = null;
  function setStatus(key, s, params) {
    lastStatus = [key, s, params];
    const el = $('connStatus');
    el.textContent = t(key, params);
    el.dataset.state = s;
  }

  let hintShown = false; // „Zum Übertragen erst verbinden.“ steht in sendMsg
  function updateButtons() {
    const ready = link.ready;
    $('connPick').hidden = ready;
    $('btnDisconnect').hidden = !ready;
    document.querySelectorAll('.needs-conn').forEach((b) => { b.disabled = !ready || sending; });
    $('btnSend').disabled = !ready || sending || activeSlots().length === 0;
    $('btnSendOne').disabled = !ready || sending || !(contents[state.current] || []).length;
    if (!ready && !sending) {
      $('sendMsg').textContent = anySupported() ? t('send.hint') : '';
      hintShown = true;
    } else if (ready && hintShown) {
      $('sendMsg').textContent = '';
      hintShown = false;
    }
  }

  const idleStatus = () => {
    if (!link.ready) { setStatus('status.off', 'off'); return; }
    setStatus('status.ready', 'idle', { name: link.name, transport: TRANSPORT_LABEL[link.transport] });
  };
  [ble, usb].forEach((tr) => {
    tr.addEventListener('connected', () => {
      if (tr !== link) return;
      setStatus('status.connected', 'on', { name: tr.name, transport: TRANSPORT_LABEL[tr.transport] });
      if (tr.protocol.id !== state.protocol) applyProtocol(tr.protocol.id, true);
      updateButtons();
    });
    tr.addEventListener('reconnecting', () => { if (tr === link) setStatus('status.connecting', 'busy'); });
    // Gerät bleibt gemerkt: beim nächsten Senden wird ohne Auswahldialog neu verbunden
    tr.addEventListener('disconnected', () => { if (tr === link) { idleStatus(); updateButtons(); } });
  });

  function onError(err) {
    if (err && err.name === 'NotFoundError') { log(t('log.cancelled')); return; }
    const msg = (err && err.message) || String(err);
    log(t('log.error', { msg }), 'error');
    $('sendMsg').textContent = msg;
    hintShown = false;
    if (err && err.showLog) $('logCard').open = true;
  }

  async function connectVia(tr) {
    if (link !== tr && link.ready) await link.forget();
    link = tr;
    setStatus('status.connecting', 'busy');
    try {
      await tr.connect({ showAll: state.showAll });
    } catch (err) {
      onError(err);
      idleStatus();
    }
    updateButtons();
  }
  $('btnConnect').onclick = () => connectVia(ble);
  $('btnConnectUsb').onclick = () => connectVia(usb);
  $('btnDisconnect').onclick = async () => {
    await link.forget();
    log(t('log.disconnected'));
    idleStatus();
    updateButtons();
  };

  // ---------- Senden ----------
  function messageFor(i) {
    const s = state.slots[i];
    return { cols: contents[i], mode: s.mode, speed: s.speed, flash: s.flash, marquee: s.marquee };
  }

  async function upload(indices, label) {
    if (!link.ready || sending) return;
    if (!indices.length) { $('sendMsg').textContent = t('send.none'); hintShown = false; return; }
    const messages = new Array(banks()).fill(null);
    indices.forEach((i) => { messages[i] = messageFor(i); });
    sending = true;
    updateButtons();
    $('progress').hidden = false;
    $('progressBar').style.width = '0';
    $('sendMsg').textContent = t('send.busy');
    hintShown = false;
    try {
      await link.upload(messages, { brightness: state.brightness },
        (p) => { $('progressBar').style.width = Math.round(Math.min(1, p) * 100) + '%'; });
      $('sendMsg').textContent = t('send.done', { label });
      log(t('log.done', { label }), 'ok');
    } catch (err) {
      onError(err);
    } finally {
      sending = false;
      setTimeout(() => { $('progress').hidden = true; }, 600);
      updateButtons();
    }
  }

  function sendAll() {
    const idx = activeSlots();
    upload(idx, banks() > 1 ? idx.map((i) => `M${i + 1}`).join(', ') : '');
  }
  $('btnSend').onclick = sendAll;
  $('btnSendOne').onclick = () => upload([state.current], t('send.only', { slot: `M${state.current + 1}` }));

  $('btnOn').onclick = () => link.turnOn().catch(onError);
  $('btnOff').onclick = () => link.turnOff().catch(onError);
  $$('[data-anim]').forEach((b) => {
    b.onclick = () => link.playAnimation(Number(b.dataset.anim)).catch(onError);
  });

  // ---------- Favoriten (gelten für den gewählten Speicher) ----------
  const getFavs = () => storage.get(FAV_KEY) || [];

  function renderFavs() {
    const favs = getFavs();
    const list = $('favList');
    list.textContent = '';
    $('favEmpty').hidden = favs.length > 0;
    favs.forEach((f, i) => {
      const li = document.createElement('li');
      const name = document.createElement('span');
      name.className = 'fav-name';
      name.textContent = f.name;
      const small = document.createElement('small');
      small.textContent = `${f.source === 'pixel' ? t('fav.pixel') : '„' + f.text + '“'} · ${modeShort(f.mode)}`;
      name.appendChild(small);
      const load = document.createElement('button');
      load.className = 'btn'; load.textContent = t('fav.load');
      load.title = t('fav.loadTitle');
      load.onclick = () => applyFav(f);
      const del = document.createElement('button');
      del.className = 'btn'; del.textContent = '✕'; del.title = t('fav.del');
      del.onclick = () => { const all = getFavs(); all.splice(i, 1); storage.set(FAV_KEY, all); renderFavs(); };
      li.append(name, load, del);
      list.appendChild(li);
    });
  }

  function applyFav(f) {
    const s = newSlot({ enabled: true });
    FAV_FIELDS.forEach((k) => { if (f[k] !== undefined) s[k] = Array.isArray(f[k]) ? f[k].slice() : f[k]; });
    fixFont(s);
    if (!proto().modes.includes(s.mode)) s.mode = 'left';
    state.slots[state.current] = s;
    selectSlot(state.current);
  }

  $('btnSaveFav').onclick = () => {
    const s = S();
    const name = $('favName').value.trim() || (s.source === 'pixel' ? t('fav.pixel') : s.text.slice(0, 30)) || t('fav.default');
    const fav = { name };
    FAV_FIELDS.forEach((k) => { fav[k] = s[k]; });
    if (s.source !== 'pixel') delete fav.editorCols;
    const favs = getFavs();
    favs.unshift(fav);
    storage.set(FAV_KEY, favs.slice(0, 50));
    $('favName').value = '';
    renderFavs();
  };

  /** Eingabefelder mit dem gewählten Speicher bzw. den globalen Einstellungen abgleichen */
  function syncAllInputs() {
    const s = S();
    $('textInput').value = s.text;
    $('fontSelect').value = s.font;
    if ($('fontSelect').value !== s.font) { s.font = DEFAULT_FONT; $('fontSelect').value = DEFAULT_FONT; }
    syncFontOpts();
    [['spacingInput', 'spacingOut', 'spacing'],
      ['offsetInput', 'offsetOut', 'offsetY'], ['speedInput', 'speedOut', 'speed']]
      .forEach(([i, o, k]) => { $(i).value = s[k]; $(o).value = s[k]; });
    $('boldInput').checked = s.bold;
    $('centerInput').checked = s.center;
    $('flashInput').checked = s.flash;
    $('marqueeInput').checked = s.marquee;
    $('brightInput').value = state.brightness;
    $('brightOut').value = BRIGHT_LABEL[state.brightness];
    $('showAllDevices').checked = state.showAll;
  }

  // ---------- Display-Farbe / Farbthema ----------
  const LED_COLORS = [
    ['red', '#ff3b2f'], ['blue', '#3d8bff'], ['white', '#f2f5ff'], ['green', '#2fe36b'], ['purple', '#b45cff'],
  ];
  function applyLedColor(id) {
    if (!LED_COLORS.some(([k]) => k === id)) id = 'red';
    state.ledColor = id;
    document.documentElement.dataset.led = id;
    document.querySelectorAll('#colorGroup button').forEach((b) => {
      const on = b.dataset.color === id;
      b.classList.toggle('active', on);
      b.setAttribute('aria-checked', on);
    });
    drawEditor();
    renderSlotBar();
  }
  LED_COLORS.forEach(([id, sw]) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.dataset.color = id;
    b.setAttribute('role', 'radio');
    b.style.setProperty('--sw', sw);
    b.innerHTML = `<i></i><span data-i18n="color.${id}"></span>`;
    b.onclick = () => { applyLedColor(id); save(); };
    $('colorGroup').appendChild(b);
  });

  // ---------- Sprache ----------
  /** Alles neu beschriften, was nicht über data-i18n im HTML läuft */
  function relabel() {
    $('uiLang').value = I18N.lang;
    if (!BadgeBle.isSupported()) $('btnConnect').title = t('top.noBle');
    if (!BadgeUsb.isSupported()) $('btnConnectUsb').title = t('top.noUsb');
    $$('#emojiBar button').forEach((b) => {
      b.title = t(`emoji.${b.dataset.emoji}`);
      b.setAttribute('aria-label', b.title);
    });
    $('fontSelect').querySelector('option[value="badge"]').textContent = t('text.badgeFont');
    [...$('protocolSelect').options].forEach((o) => { o.textContent = BadgeProtocols.byId(o.value).label; });
    I18N.apply($('colorGroup'));
    if (lastStatus) setStatus(...lastStatus);
    if (hintShown) $('sendMsg').textContent = anySupported() && !link.ready ? t('send.hint') : '';
    applyProtocol(state.protocol, false); // Titel, Senden-Knöpfe, Effekte, Speicher-Tabs, Vorschau-Info
    renderFavs();
  }
  $('uiLang').innerHTML = I18N.languages().map((l) => `<option value="${l.code}">${l.name}</option>`).join('');
  $('uiLang').addEventListener('change', () => I18N.set($('uiLang').value));
  I18N.onChange(relabel);

  // ---------- Start ----------
  if (!BadgeBle.isSupported()) $('btnConnect').disabled = true;
  if (!BadgeUsb.isSupported()) $('btnConnectUsb').disabled = true;
  if (!anySupported()) $('unsupported').hidden = false;
  // Ein früher freigegebenes USB-Badge, das eingesteckt ist, direkt übernehmen
  usb.restore().then((found) => {
    if (found && !ble.ready) { link = usb; applyProtocol('wang', false); idleStatus(); updateButtons(); }
  }).catch(() => {});
  state.brightness = Math.max(1, Math.min(4, state.brightness));
  state.slots.forEach((s) => { s.speed = Math.max(1, Math.min(8, s.speed)); });
  state.preview = 'slot'; // beim Start immer den gewählten Speicher zeigen
  syncPreviewSwitch();
  applyLedColor(state.ledColor);
  renderFavs();
  idleStatus();
  relabel(); // ruft auch applyProtocol auf
  matchMedia
('(prefers-color-scheme: dark)').addEventListener('change', () => { drawEditor(); renderSlotBar(); });
  requestAnimationFrame(loop);
})();
