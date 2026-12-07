// Kompakte AES-128-ECB-Implementierung (nur Einzelblöcke à 16 Byte).
// WebCrypto unterstützt kein ECB, daher hier in reinem JavaScript.
(function (global) {
  'use strict';

  const SBOX = new Uint8Array(256);
  const INV_SBOX = new Uint8Array(256);

  // S-Box berechnen (statt 512 Byte Tabelle einzufügen)
  (function initSbox() {
    let p = 1, q = 1;
    do {
      p = p ^ ((p << 1) & 0xff) ^ (p & 0x80 ? 0x1b : 0);
      q ^= q << 1; q ^= q << 2; q ^= q << 4; q &= 0xff;
      if (q & 0x80) q ^= 0x09;
      const x = q ^ rotl8(q, 1) ^ rotl8(q, 2) ^ rotl8(q, 3) ^ rotl8(q, 4);
      SBOX[p] = (x ^ 0x63) & 0xff;
    } while (p !== 1);
    SBOX[0] = 0x63;
    for (let i = 0; i < 256; i++) INV_SBOX[SBOX[i]] = i;
  })();

  function rotl8(x, s) { return ((x << s) | (x >>> (8 - s))) & 0xff; }
  function xtime(a) { return ((a << 1) ^ (a & 0x80 ? 0x1b : 0)) & 0xff; }
  function mul(a, b) {
    let r = 0;
    while (b) { if (b & 1) r ^= a; a = xtime(a); b >>= 1; }
    return r;
  }

  function expandKey(key) {
    const w = new Uint8Array(176);
    w.set(key);
    let rcon = 1;
    for (let i = 16; i < 176; i += 4) {
      let t0 = w[i - 4], t1 = w[i - 3], t2 = w[i - 2], t3 = w[i - 1];
      if (i % 16 === 0) {
        const tmp = t0;
        t0 = SBOX[t1] ^ rcon; t1 = SBOX[t2]; t2 = SBOX[t3]; t3 = SBOX[tmp];
        rcon = xtime(rcon);
      }
      w[i] = w[i - 16] ^ t0; w[i + 1] = w[i - 15] ^ t1;
      w[i + 2] = w[i - 14] ^ t2; w[i + 3] = w[i - 13] ^ t3;
    }
    return w;
  }

  function addRoundKey(s, w, round) {
    for (let i = 0; i < 16; i++) s[i] ^= w[round * 16 + i];
  }

  function encryptBlock(block, w) {
    const s = Uint8Array.from(block);
    addRoundKey(s, w, 0);
    for (let round = 1; round <= 10; round++) {
      for (let i = 0; i < 16; i++) s[i] = SBOX[s[i]];
      // ShiftRows (Spalten-Major-Layout: s[row + 4*col])
      let t = s[1]; s[1] = s[5]; s[5] = s[9]; s[9] = s[13]; s[13] = t;
      t = s[2]; s[2] = s[10]; s[10] = t; t = s[6]; s[6] = s[14]; s[14] = t;
      t = s[15]; s[15] = s[11]; s[11] = s[7]; s[7] = s[3]; s[3] = t;
      if (round !== 10) {
        for (let c = 0; c < 16; c += 4) {
          const a0 = s[c], a1 = s[c + 1], a2 = s[c + 2], a3 = s[c + 3];
          const all = a0 ^ a1 ^ a2 ^ a3;
          s[c] ^= all ^ xtime(a0 ^ a1);
          s[c + 1] ^= all ^ xtime(a1 ^ a2);
          s[c + 2] ^= all ^ xtime(a2 ^ a3);
          s[c + 3] ^= all ^ xtime(a3 ^ a0);
        }
      }
      addRoundKey(s, w, round);
    }
    return s;
  }

  function decryptBlock(block, w) {
    const s = Uint8Array.from(block);
    addRoundKey(s, w, 10);
    for (let round = 9; round >= 0; round--) {
      // InvShiftRows
      let t = s[13]; s[13] = s[9]; s[9] = s[5]; s[5] = s[1]; s[1] = t;
      t = s[2]; s[2] = s[10]; s[10] = t; t = s[6]; s[6] = s[14]; s[14] = t;
      t = s[3]; s[3] = s[7]; s[7] = s[11]; s[11] = s[15]; s[15] = t;
      for (let i = 0; i < 16; i++) s[i] = INV_SBOX[s[i]];
      addRoundKey(s, w, round);
      if (round !== 0) {
        for (let c = 0; c < 16; c += 4) {
          const a0 = s[c], a1 = s[c + 1], a2 = s[c + 2], a3 = s[c + 3];
          s[c] = mul(a0, 14) ^ mul(a1, 11) ^ mul(a2, 13) ^ mul(a3, 9);
          s[c + 1] = mul(a0, 9) ^ mul(a1, 14) ^ mul(a2, 11) ^ mul(a3, 13);
          s[c + 2] = mul(a0, 13) ^ mul(a1, 9) ^ mul(a2, 14) ^ mul(a3, 11);
          s[c + 3] = mul(a0, 11) ^ mul(a1, 13) ^ mul(a2, 9) ^ mul(a3, 14);
        }
      }
    }
    return s;
  }

  class AesEcb {
    constructor(key) {
      if (key.length !== 16) throw new Error('AES-128 benötigt einen 16-Byte-Schlüssel');
      this.w = expandKey(Uint8Array.from(key));
    }
    encrypt(data) { return this._each(data, encryptBlock); }
    decrypt(data) { return this._each(data, decryptBlock); }
    _each(data, fn) {
      if (data.length % 16 !== 0) throw new Error('Länge muss ein Vielfaches von 16 sein');
      const out = new Uint8Array(data.length);
      for (let i = 0; i < data.length; i += 16) out.set(fn(data.subarray(i, i + 16), this.w), i);
      return out;
    }
  }

  global.AesEcb = AesEcb;
})(typeof window !== 'undefined' ? window : globalThis);
