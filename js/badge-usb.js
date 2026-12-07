// USB-Verbindung per WebHID für die USB-Variante der „wang“-Badges (LSLED / Badge Magic, VID 0x0416, PID 0x5020).
// Gleiches Datenpaket wie per Bluetooth, nur in 64-Byte-HID-Reports statt 16-Byte-BLE-Blöcken.
// Schnittstelle wie BadgeBle, damit die App beide Wege gleich behandeln kann.
//
// Wichtig: Das Badge meldet sich nach einer Übertragung (oder beim Umstecken) am USB neu an. Das alte
// HIDDevice-Objekt ist danach tot – Schreibzugriffe darauf kehren u. U. nie zurück. Deshalb merken wir uns
// nur die USB-Kennung und suchen das Gerät vor jedem Senden frisch über navigator.hid.getDevices().
(function (global) {
  'use strict';

  const FILTERS = [{ vendorId: 0x0416, productId: 0x5020 }];
  const REPORT_TIMEOUT_MS = 2000;
  const hex4 = (n) => n.toString(16).padStart(4, '0');
  const matches = (d) => FILTERS.some((f) => d.vendorId === f.vendorId && d.productId === f.productId);
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const t = (k, p) => (global.I18N ? global.I18N.t(k, p) : k);

  function withTimeout(promise, ms, msg) {
    let t;
    return Promise.race([
      promise,
      new Promise((_, rej) => { t = setTimeout(() => rej(new Error(msg)), ms); }),
    ]).finally(() => clearTimeout(t));
  }

  class BadgeUsb extends EventTarget {
    constructor() {
      super();
      this.device = null;   // aktuelles, gültiges HIDDevice (oder null, wenn gerade abgemeldet)
      this.known = null;    // { vendorId, productId, name } des gewählten Badges
      this.protocol = global.BadgeProtocols.byId('wang');
      this.transport = 'usb';
      this._queue = Promise.resolve();
      if (BadgeUsb.isSupported()) {
        navigator.hid.addEventListener('disconnect', (e) => {
          if (e.device !== this.device) return;
          this.device = null; // altes Objekt nie wieder benutzen
          this.log(t('usb.unplugged'));
          this.dispatchEvent(new Event('disconnected'));
        });
        navigator.hid.addEventListener('connect', (e) => {
          if (this._isKnown(e.device)) {
            this.log(t('usb.replugged'));
            this.dispatchEvent(new Event('disconnected')); // Status „bereit“ aktualisieren
          }
        });
      }
    }

    static isSupported() { return !!(global.navigator && navigator.hid); }

    get connected() { return !!(this.device && this.device.opened); }
    get ready() { return !!this.known; }
    get name() { return this.known ? this.known.name : ''; }

    log(msg, level = 'info') { this.dispatchEvent(new CustomEvent('log', { detail: { msg, level } })); }

    _isKnown(d) { return !!this.known && d.vendorId === this.known.vendorId && d.productId === this.known.productId; }

    _remember(d) {
      this.known = { vendorId: d.vendorId, productId: d.productId, name: d.productName || t('usb.defaultName') };
    }

    /** Bereits früher freigegebenes Badge ohne Auswahldialog übernehmen */
    async restore() {
      if (!BadgeUsb.isSupported()) return false;
      const d = (await navigator.hid.getDevices()).find(matches);
      if (!d) return false;
      this._remember(d);
      this.log(t('usb.restored', { name: this.name }));
      return true;
    }

    async connect({ showAll = false } = {}) {
      if (!BadgeUsb.isSupported()) throw new Error(t('usb.noSupport'));
      const devs = await navigator.hid.requestDevice({ filters: showAll ? [] : FILTERS });
      if (!devs.length) { const e = new Error(t('usb.cancelled')); e.name = 'NotFoundError'; throw e; }
      await this._close();
      this._remember(devs[0]);
      this.device = devs[0];
      await this._open();
    }

    /** Gültiges Gerät finden (ggf. nach Neu-Anmeldung) und öffnen */
    async _open() {
      if (!this.known) throw new Error(t('usb.noDevice'));
      const list = await navigator.hid.getDevices();
      if (!this.device || !list.includes(this.device)) {
        // Das Badge braucht nach dem Neu-Anmelden einen Moment – kurz warten und erneut suchen
        let found = list.find((d) => this._isKnown(d));
        for (let i = 0; !found && i < 6; i++) {
          await sleep(250);
          found = (await navigator.hid.getDevices()).find((d) => this._isKnown(d));
        }
        if (!found) found = await this._askAgain();
        this.device = found;
      }
      const d = this.device;
      if (!d.opened) {
        this.log(t('usb.opening', { name: this.name }));
        try { await withTimeout(d.open(), 3000, t('usb.openTimeout')); } catch (e) {
          throw new Error(t('usb.openFailed', { msg: e.message }));
        }
        this._dump();
        if (!matches(d)) this.log(t('usb.unknownId'), 'warn');
        this.log(t('usb.connected', { protocol: this.protocol.name }), 'ok');
        this.dispatchEvent(new Event('connected'));
      }
    }

    /**
     * Chrome gibt USB-Geräte ohne Seriennummer (wie dieses Badge) nur frei, solange sie eingesteckt bleiben.
     * Nach dem Umstecken ist die Freigabe weg und das Badge muss im Dialog erneut gewählt werden.
     * Das geht nur direkt nach einem Klick – deshalb hier, ausgelöst durch den Senden-Knopf.
     */
    async _askAgain() {
      const canAsk = !global.navigator.userActivation || navigator.userActivation.isActive;
      if (!canAsk) throw new Error(t('usb.notFound'));
      this.log(t('usb.askAgain'));
      const devs = await navigator.hid.requestDevice({ filters: FILTERS });
      const d = devs.find((x) => this._isKnown(x)) || devs[0];
      if (!d) throw new Error(t('usb.notSelected'));
      this._remember(d);
      return d;
    }

    async _close() {
      const d = this.device;
      this.device = null;
      if (d && d.opened) await withTimeout(d.close(), 1000, 'close').catch(() => {});
    }

    _dump() {
      const d = this.device;
      this.log(t('usb.diag', { name: this.name, vid: hex4(d.vendorId), pid: hex4(d.productId) }));
      d.collections.forEach((c) => {
        const out = c.outputReports.map((r) => `#${r.reportId}`).join(' ') || '–';
        this.log(t('usb.collection', { page: hex4(c.usagePage), usage: hex4(c.usage), reports: out }));
      });
    }

    /** Report-ID des Output-Reports (die Badges nutzen normalerweise keine, also 0) */
    get _reportId() {
      for (const c of this.device.collections) if (c.outputReports.length) return c.outputReports[0].reportId || 0;
      return 0;
    }

    async disconnect() {
      await this._close();
      this.dispatchEvent(new Event('disconnected'));
    }

    /** Gerät vergessen (zurück zur Auswahl Bluetooth/USB) */
    async forget() {
      await this._close();
      this.known = null;
      this.dispatchEvent(new Event('disconnected'));
    }

    _serial(fn) {
      const run = this._queue.then(fn, fn);
      this._queue = run.catch(() => {});
      return run;
    }

    turnOn() { return Promise.reject(new Error(t('usb.unsupported'))); }
    turnOff() { return this.turnOn(); }
    setBrightness() { return this.turnOn(); }
    setSpeed() { return this.turnOn(); }
    playAnimation() { return this.turnOn(); }

    /** Speicherplätze übertragen: messages = [{ cols, mode, speed, flash, marquee } | null, …] */
    upload(messages, opts, onProgress) {
      return this._serial(async () => {
        if (!this.connected) this.dispatchEvent(new Event('reconnecting'));
        await this._open();
        const raw = global.BadgeProtocols.wangBuildPayload(messages, { brightness: opts.brightness, rows: this.protocol.rows });
        const payload = new Uint8Array(Math.ceil(raw.length / 64) * 64);
        payload.set(raw);
        const id = this._reportId;
        this.log(t('usb.tx', { n: payload.length / 64, bytes: payload.length, id }), 'tx');
        for (let off = 0; off < payload.length; off += 64) {
          try {
            await withTimeout(this.device.sendReport(id, payload.slice(off, off + 64)), REPORT_TIMEOUT_MS, t('usb.noAnswer'));
          } catch (e) {
            // Gerät ist in einem unklaren Zustand: schließen, damit der nächste Versuch frisch beginnt
            await this._close();
            this.dispatchEvent(new Event('disconnected'));
            throw new Error(t('usb.aborted', { offset: off, msg: e.message }));
          }
          onProgress && onProgress((off + 64) / payload.length);
        }
        this.log(t('usb.done'), 'ok');

      });
    }
  }

  global.BadgeUsb = BadgeUsb;
})(window);
