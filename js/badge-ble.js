// Generische BLE-Verbindung: Gerät wählen, Dienste auflisten (Diagnose), passenden Protokoll-Treiber wählen.
(function (global) {
  'use strict';

  const P = () => global.BadgeProtocols;
  const t = (k, p) => (global.I18N ? global.I18N.t(k, p) : k);

  // Web Bluetooth gibt nur Dienste frei, die hier vorab angemeldet sind.
  // Bekannte Badge-Dienste plus übliche Hersteller-/UART-Dienste für die Diagnose.
  const OPTIONAL_SERVICES = [
    0xfee0, 0xfee9, 0xfee7, 0xfee1, 0xfff0, 0xffe0, 0xffe5, 0xffd0, 0xffc0, 0xff00, 0x00ff,
    0xae00, 0xae30, 0xfd00, 0x18f0, 0xfe59, 0x180a, 0x180f,
    '6e400001-b5a3-f393-e0a9-e50e24dcca9e', // Nordic UART
    '0000ae00-0000-1000-8000-00805f9b34fb',
  ];

  const NAMES = {
    '0000180a': () => t('ble.svcInfo'), '0000180f': () => t('ble.svcBattery'), '0000fee0': () => 'Badge (wang/LSLED)',
    '0000fee9': () => 'Badge (idealLED)', '00001800': () => 'Generic Access', '00001801': () => 'Generic Attribute',
  };

  function props(p) {
    return ['read', 'write', 'writeWithoutResponse', 'notify', 'indicate']
      .filter((k) => p[k]).map((k) => ({ writeWithoutResponse: 'writeNoResp' })[k] || k).join(',');
  }

  class BadgeBle extends EventTarget {
    constructor() {
      super();
      this.device = null;
      this.protocol = null;
      this.session = null;
      this.transport = 'ble';
      this._queue = Promise.resolve();
      this._onDisconnect = this._onDisconnect.bind(this);
    }

    static isSupported() { return !!(global.navigator && navigator.bluetooth); }

    get connected() { return !!(this.device && this.device.gatt.connected && this.session); }
    get name() { return this.device ? (this.device.name || t('ble.unnamed')) : ''; }

    log(msg, level = 'info') { this.dispatchEvent(new CustomEvent('log', { detail: { msg, level } })); }

    async connect({ showAll = false } = {}) {
      if (!BadgeBle.isSupported()) throw new Error(t('ble.noSupport'));
      const options = showAll
        ? { acceptAllDevices: true, optionalServices: OPTIONAL_SERVICES }
        : {
            filters: [
              { services: [0xfee0] }, { services: [0xfee9] },
              ...['LSLED', 'LED', 'Led', 'led', 'BADGE', 'Badge', 'CH58', 'B1248', 'B1144'].map((namePrefix) => ({ namePrefix })),
            ],
            optionalServices: OPTIONAL_SERVICES,
          };
      const device = await navigator.bluetooth.requestDevice(options);
      if (this.device && this.device !== device) this.device.removeEventListener('gattserverdisconnected', this._onDisconnect);
      this.device = device;
      device.addEventListener('gattserverdisconnected', this._onDisconnect);
      await this._connectGatt();
    }

    async reconnect() {
      if (!this.device) throw new Error(t('ble.noDevice'));
      await this._connectGatt();
    }

    async _connectGatt() {
      this.log(t('ble.connecting', { name: this.name }));
      const server = await this.device.gatt.connect();
      const services = await server.getPrimaryServices().catch(() => []);
      const uuids = services.map((s) => s.uuid);
      await this._dump(services);

      const protocol = P().byService(uuids);
      if (!protocol) {
        this.device.gatt.disconnect();
        const err = new Error(t('ble.unknown'));
        err.showLog = true; // App klappt „Protokoll & Diagnose“ auf
        throw err;
      }
      const service = services[uuids.indexOf(P().uuid16(protocol.service))];
      this.session = await protocol.attach(service, (m, l) => this.log(m, l));
      this.protocol = protocol;
      this.log(t('ble.connected', { protocol: protocol.label }), 'ok');
      this.dispatchEvent(new Event('connected'));
    }

    /** Diagnose: alle sichtbaren Dienste und Merkmale ins Protokoll schreiben */
    async _dump(services) {
      this.log(t('ble.diag', { name: this.name, id: this.device.id }));
      if (!services.length) this.log(t('ble.noServices'), 'warn');
      for (const s of services) {
        const known = NAMES[s.uuid.slice(0, 8)];
        this.log(t('ble.service', { uuid: s.uuid, name: known ? ' – ' + known() : '' }));
        let chars = [];
        try { chars = await s.getCharacteristics(); } catch (e) { /* ignorieren */ }
        for (const c of chars) {
          let val = '';
          if (c.properties.read && s.uuid.startsWith('0000180a')) {
            try {
              const v = await c.readValue();
              val = ' = ' + new TextDecoder().decode(v.buffer).replace(/[^\x20-\x7e]/g, '.');
            } catch (e) { /* ignorieren */ }
          }
          this.log(t('ble.char', { uuid: c.uuid, props: props(c.properties), value: val }));
        }
      }
    }

    disconnect() {
      if (this.device && this.device.gatt.connected) this.device.gatt.disconnect();
    }

    /** Gerät vergessen (zurück zur Auswahl Bluetooth/USB) */
    forget() {
      const d = this.device;
      this.device = null;
      this.session = null;
      if (d) {
        d.removeEventListener('gattserverdisconnected', this._onDisconnect);
        if (d.gatt.connected) d.gatt.disconnect();
      }
      this.dispatchEvent(new Event('disconnected'));
    }

    _onDisconnect() {
      this.session = null;
      if (this._expectDisconnect) {
        this.log(t('ble.expectedDisconnect'));
      } else {
        this.log(t('ble.disconnected'), 'warn');
      }
      this._expectDisconnect = false;
      this.dispatchEvent(new Event('disconnected'));
    }

    /** Verbunden oder ohne Auswahldialog wiederverbindbar */
    get ready() { return this.connected || !!this.device; }

    async ensureConnected() {
      if (this.connected) return;
      if (!this.device) throw new Error(t('ble.notConnected'));
      this.dispatchEvent(new Event('reconnecting'));
      let lastErr;
      for (let attempt = 0; attempt < 3; attempt++) {
        try { await this._connectGatt(); return; } catch (e) {
          lastErr = e;
          await new Promise((r) => setTimeout(r, 400));
        }
      }
      throw new Error(t('ble.unreachable', { msg: lastErr && lastErr.message }));
    }

    /** Operationen nacheinander ausführen – GATT verträgt keine parallelen Schreibzugriffe */
    _serial(fn) {
      const run = this._queue.then(fn, fn);
      this._queue = run.catch(() => {});
      return run;
    }

    _call(method, ...args) {
      return this._serial(async () => {
        await this.ensureConnected();
        if (typeof this.session[method] !== 'function') throw new Error(t('ble.unsupported'));

        return this.session[method](...args);
      });
    }

    turnOn() { return this._call('turnOn'); }
    turnOff() { return this._call('turnOff'); }
    setBrightness(level) { return this._call('setBrightness', level); }
    setSpeed(level) { return this._call('setSpeed', level); }
    playAnimation(id) { return this._call('playAnimation', id); }

    /** Speicherplätze übertragen: messages = [{ cols, mode, speed, flash, marquee } | null, …] */
    upload(messages, opts, onProgress) {
      return this._serial(async () => {
        await this.ensureConnected();
        // Manche Badges trennen sofort nach dem letzten Block – das ist kein Fehler
        this._expectDisconnect = !!this.protocol.disconnectsAfterWrite;
        try {
          await this.session.send(messages, opts, onProgress, (m, l) => this.log(m, l));
        } catch (e) {
          this._expectDisconnect = false;
          throw e;
        }
      });
    }
  }

  global.BadgeBle = BadgeBle;
})(window);
