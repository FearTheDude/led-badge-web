// Protokoll-Treiber für verschiedene LED-Badge-Familien.
// Jeder Treiber beschreibt, woran er erkannt wird (BLE-Dienst), was das Badge kann
// und wie eine Bitmap kodiert und übertragen wird.
(function (global) {
  'use strict';

  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const uuid16 = (n) => `0000${n.toString(16).padStart(4, '0')}-0000-1000-8000-00805f9b34fb`;

  async function writeChunk(ch, data, delayMs = 20) {
    if (ch.properties.write) {
      await ch.writeValueWithResponse(data);
    } else {
      await ch.writeValueWithoutResponse(data);
      await sleep(delayMs);
    }
  }

  // ======================================================================
  // „wang“-Protokoll: Badge Magic / LSLED / CH58x-Badges (Dienst 0xFEE0)
  // Format wie github.com/fossasia/badgemagic-android bzw. led-name-badge-ls32
  // ======================================================================
  // Nummern am Badge überprüft: 5 = Bild (Seiten), 6 = Schnee (fallende Reihen), 7 = Animation (Vorhang), 8 = Laser
  const WANG_MODES = { left: 0, right: 1, up: 2, down: 3, static: 4, picture: 5, snow: 6, animation: 7, laser: 8 };

  /** Spalten → 11 Byte je 8-Spalten-Block (je Byte eine Zeile, MSB = linke Spalte) */
  function wangEncodeBitmap(cols, rows) {
    const blocks = Math.max(1, Math.ceil(cols.length / 8));
    const out = new Uint8Array(blocks * rows);
    for (let b = 0; b < blocks; b++) {
      for (let r = 0; r < rows; r++) {
        let byte = 0;
        for (let i = 0; i < 8; i++) if (((cols[b * 8 + i] || 0) >> r) & 1) byte |= 0x80 >> i;
        out[b * rows + r] = byte;
      }
    }
    return { data: out, blocks };
  }

  /**
   * Komplettes Paket bauen. messages: bis zu 8 Speicherplätze [{ cols, mode, speed (1–8), flash, marquee } | null]
   * Leere Plätze (null) werden mit Länge 0 übertragen. brightness: 1–4 (25/50/75/100 %)
   */
  function wangBuildPayload(messages, { brightness = 4, rows = 11 } = {}) {
    const header = new Uint8Array(64);
    header.set([0x77, 0x61, 0x6e, 0x67, 0x00, 0x00]); // "wang"
    header[5] = ({ 1: 0x40, 2: 0x20, 3: 0x10 })[brightness] || 0x00;
    const bodies = [];
    const first = messages.find(Boolean);
    messages.slice(0, 8).forEach((m, i) => {
      if (!m || !m.cols.length) {
        // leerer Speicherplatz: gleicher Modus wie der erste belegte, Länge 0
        header[8 + i] = first ? ((Math.max(1, Math.min(8, first.speed || 4)) - 1) << 4) | (WANG_MODES[first.mode] ?? 0) : 0x30;
        return;
      }
      if (m.flash) header[6] |= 1 << i;
      if (m.marquee) header[7] |= 1 << i;
      const speed = Math.max(1, Math.min(8, m.speed || 4)) - 1;
      header[8 + i] = (speed << 4) | (WANG_MODES[m.mode] ?? 0);
      const enc = wangEncodeBitmap(m.cols, rows);
      header[16 + 2 * i] = (enc.blocks >> 8) & 0xff;
      header[17 + 2 * i] = enc.blocks & 0xff;
      bodies.push(enc.data);
    });
    // Nicht übergebene Speicherplätze erhalten wie in der Hersteller-App denselben Modus
    for (let i = messages.length; i < 8; i++) header[8 + i] = header[8 + messages.indexOf(first)] || 0x30;
    const now = new Date();
    header.set([now.getFullYear() % 100, now.getMonth() + 1, now.getDate(),
      now.getHours(), now.getMinutes(), now.getSeconds()], 38);
    // Bytes 48–63 bleiben 0 (Trenner)
    const bodyLen = bodies.reduce((s, b) => s + b.length, 0);
    const total = Math.ceil((64 + bodyLen) / 16) * 16;
    const out = new Uint8Array(total);
    out.set(header, 0);
    let off = 64;
    bodies.forEach((b) => { out.set(b, off); off += b.length; });
    return out;
  }

  // Texte über i18n/*.js (Sprachdateien werden vorher geladen)
  const t = (k, p) => (global.I18N ? global.I18N.t(k, p) : k);

  const wang = {
    id: 'wang',
    get name() { return t('proto.wang'); },
    get label() { return t('proto.service', { name: this.name, service: 'FEE0' }); },
    service: 0xfee0,
    rows: 11,
    width: 44,
    modes: ['left', 'right', 'up', 'down', 'static', 'picture', 'snow', 'animation', 'laser'],
    banks: 8,
    disconnectsAfterWrite: true,
    features: { flash: true, marquee: true, liveBrightness: false, liveSpeed: false, onOff: false, animations: false, center: false },
    async attach(service) {
      const ch = await service.getCharacteristic(uuid16(0xfee1));
      return {
        /** messages: Array mit bis zu 8 Einträgen { cols, mode, speed, flash, marquee } oder null */
        async send(messages, opts, onProgress, log) {
          const payload = wangBuildPayload(messages, { brightness: opts.brightness, rows: 11 });
          log(t('proto.wangTx', { n: payload.length / 16, bytes: payload.length }), 'tx');
          for (let off = 0, i = 0; off < payload.length; off += 16, i++) {
            await writeChunk(ch, payload.subarray(off, off + 16));
            onProgress && onProgress((off + 16) / payload.length);
          }
        },
      };
    },
  };

  // ======================================================================
  // idealLED-/„Shining Masks“-Protokoll (Dienst 0xFEE9, AES-verschlüsselt)
  // nach github.com/timhodson/ble-led-badge
  // ======================================================================
  const IDEAL_MODES = { static: 1, left: 3, right: 4, up: 5, down: 6, snow: 7 };
  const IDEAL_KEY = [0x34, 0x52, 0x2A, 0x5B, 0x7A, 0x6E, 0x49, 0x2C, 0x08, 0x09, 0x0A, 0x9D, 0x8D, 0x2A, 0x23, 0xF8];
  const IDEAL_CMD = 'd44bc439-abfd-45a2-b575-925416129600';
  const IDEAL_NOTIFY = 'd44bc439-abfd-45a2-b575-925416129601';
  const IDEAL_UPLOAD = 'd44bc439-abfd-45a2-b575-92541612960a';
  let aes = null;
  const getAes = () => aes || (aes = new global.AesEcb(IDEAL_KEY));
  const clampByte = (v) => Math.max(0, Math.min(255, Math.round(Number(v) || 0)));
  const idealSpeed = (level) => clampByte(level * 32 - 16);      // Stufe 1–8 → 16…240
  const idealBrightness = (level) => clampByte(level * 64 - 1);  // Stufe 1–4 → 63…255

  function idealCommand(name, ...args) {
    const payload = [...new TextEncoder().encode(name), ...args.map(clampByte)];
    const pkt = new Uint8Array(16);
    pkt[0] = payload.length;
    pkt.set(payload, 1);
    return getAes().encrypt(pkt);
  }

  /** 9 Byte je 6 Spalten × 12 Zeilen, siehe docs/character-encoding.md im Python-Repo */
  function idealEncodeBitmap(columns) {
    const COL_BYTE = [0, 2, 3, 5, 6, 8], PAIR_BYTE = [1, 1, 4, 4, 7, 7];
    const n = Math.ceil(columns.length / 6) * 6;
    const out = new Uint8Array((n / 6) * 9);
    for (let c = 0; c < n; c++) {
      const col = columns[c] || 0, base = Math.floor(c / 6) * 9, cc = c % 6;
      let top = 0;
      for (let r = 0; r < 8; r++) if (col & (1 << r)) top |= 1 << (7 - r);
      out[base + COL_BYTE[cc]] = top;
      const shift = cc % 2 === 0 ? 7 : 3;
      for (let r = 0; r < 4; r++) if (col & (1 << (8 + r))) out[base + PAIR_BYTE[cc]] |= 1 << (shift - r);
    }
    return out;
  }

  function idealDecodeNotify(bytes) {
    for (const o of bytes.length === 16 ? [0] : [0, 2, bytes.length - 16, 1]) {
      if (o < 0 || o + 16 > bytes.length) continue;
      const p = getAes().decrypt(bytes.subarray(o, o + 16));
      const body = p.subarray(1, 1 + p[0]);
      if (p[0] > 0 && p[0] < 16 && body.every((b) => b >= 0x20 && b < 0x7f)) return new TextDecoder().decode(body);
    }
    return null;
  }

  const idealled = {
    id: 'idealled',
    get name() { return t('proto.ideal'); },
    get label() { return t('proto.service', { name: this.name, service: 'FEE9' }); },
    service: 0xfee9,
    rows: 12,
    width: 48,
    modes: ['left', 'right', 'up', 'down', 'static', 'snow'],
    banks: 1,
    features: { flash: false, marquee: false, liveBrightness: true, liveSpeed: true, onOff: true, animations: true, center: true },
    async attach(service, log) {
      const cmd = await service.getCharacteristic(IDEAL_CMD);
      const upload = await service.getCharacteristic(IDEAL_UPLOAD);
      const waiters = [];
      try {
        const notify = await service.getCharacteristic(IDEAL_NOTIFY);
        notify.addEventListener('characteristicvaluechanged', (ev) => {
          const v = ev.target.value;
          const text = idealDecodeNotify(new Uint8Array(v.buffer, v.byteOffset, v.byteLength)) || '';
          log(`← ${text || t('proto.unknownAnswer')}`, 'rx');
          for (let i = waiters.length - 1; i >= 0; i--) {
            if (waiters[i].re.test(text)) { waiters[i].resolve(text); waiters.splice(i, 1); }
          }
        });
        await notify.startNotifications();
      } catch (e) {
        log(t('proto.noNotify'), 'warn');
      }
      const waitFor = (re, ms) => new Promise((resolve) => {
        const w = { re, resolve };
        waiters.push(w);
        setTimeout(() => { const i = waiters.indexOf(w); if (i >= 0) { waiters.splice(i, 1); resolve(null); } }, ms);
      });
      const send = async (name, ...args) => {
        log(`→ ${name}${args.length ? ' ' + args.join(', ') : ''}`, 'tx');
        await cmd.writeValueWithResponse(idealCommand(name, ...args));
      };
      return {
        command: send,
        turnOn: () => send('LEDON'),
        turnOff: () => send('LEDOFF'),
        setBrightness: (level) => send('LIGHT', idealBrightness(level)),
        setSpeed: (level) => send('SPEED', idealSpeed(level)),
        playAnimation: (id) => send('ANIM', id),
        async send(messages, opts, onProgress) {
          // Dieses Protokoll kennt (bisher) nur einen Inhalt: den ersten belegten Speicherplatz senden
          const msg = messages.find((m) => m && m.cols.length);
          if (!msg) throw new Error(t('proto.noData'));
          opts = { ...opts, mode: msg.mode, speed: msg.speed };
          const data = idealEncodeBitmap(msg.cols);
          if (data.length > 0xffff) throw new Error(t('proto.tooLong'));
          const ack = waitFor(/DATS/, 2500);
          await send('DATS', (data.length >> 8) & 0xff, data.length & 0xff, 0, 0);
          if ((await ack) === null) log(t('proto.noAck'), 'warn');
          const n = Math.ceil(data.length / 15);
          log(t('proto.idealTx', { n, bytes: data.length }), 'tx');

          for (let i = 0; i < n; i++) {
            const chunk = data.subarray(i * 15, i * 15 + 15);
            const pkt = new Uint8Array(16);
            pkt[0] = chunk.length;
            pkt.set(chunk, 1);
            await writeChunk(upload, getAes().encrypt(pkt), 15);
            onProgress && onProgress((i + 1) / n);
          }
          const done = waitFor(/DATCP/, 2500);
          await send('DATCP');
          await done;
          await sleep(100);
          await send('MODE', IDEAL_MODES[opts.mode] || 3);
          await send('LIGHT', idealBrightness(opts.brightness));
          await send('SPEED', idealSpeed(opts.speed));
        },
      };
    },
  };

  const list = [wang, idealled];
  global.BadgeProtocols = {
    list,
    byId: (id) => list.find((p) => p.id === id) || list[0],
    byService: (uuids) => list.find((p) => uuids.includes(uuid16(p.service))),
    uuid16,
    wangBuildPayload, // auch für den USB-Weg
    // für Tests
    _wangBuildPayload: wangBuildPayload,
    _idealCommand: idealCommand,
  };
})(typeof window !== 'undefined' ? window : globalThis);
