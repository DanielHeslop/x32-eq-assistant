// X32 desk client over OSC/UDP (port 10023). READ-ONLY except the RTA source.
// Addresses and formats are from Patrick-Gilles Maillot's "Unofficial X32/M32 OSC
// Remote Protocol", v4.09-03 (Dec 2026, FW 4.0+), cross-checked with v0.64 (2016).
// Items marked VERIFY ON THE DESK could not be confirmed from that document.
import { encode, decode, fromBase64, toBase64 } from './osc.js';

export const X32_PORT = 10023;

// The only address this app is allowed to write. Everything else is read-only.
const WRITE_ALLOWED = new Set(['/-prefs/rta/source']);

// RTA band centre frequencies (Hz) for the 100 values in /meters/15, as listed in the document.
export const RTA_FREQS = [
  20, 21, 22, 24, 26, 28, 30, 32, 34, 36, 39, 42, 45, 48, 52, 55, 59, 63, 68, 73,
  78, 84, 90, 96, 103, 110, 118, 127, 136, 146, 156, 167, 179, 192, 206, 221, 237, 254, 272, 292,
  313, 335, 359, 385, 412, 442, 474, 508, 544, 583, 625, 670, 718, 769, 825, 884, 947, 1020, 1090, 1170,
  1250, 1340, 1440, 1540, 1650, 1770, 1890, 2030, 2180, 2330, 2500, 2680, 2870, 3080, 3300, 3540, 3790, 4060, 4350, 4670,
  5000, 5360, 5740, 6160, 6600, 7070, 7580, 8120, 8710, 9330, 10000, 10720, 11490, 12310, 13200, 14140, 15160, 16250, 17410, 18660,
];

// /-prefs/rta/source: 0 none, 1 Monitor, 2…33 Ch01…Ch32 (document). Which source setting the
// desk's RTA and /meters/15 actually follow: VERIFY ON THE DESK (see README).
export const rtaSourceForChannel = (ch) => ch + 1;
export function describeRtaSource(v) {
  if (v === 0) return 'None';
  if (v === 1) return 'Monitor';
  if (v >= 2 && v <= 33) return `Ch ${String(v - 1).padStart(2, '0')}`;
  if (v >= 34 && v <= 41) return `Aux ${v - 33}`;
  if (v >= 42 && v <= 49) return `FX ${Math.floor((v - 42) / 2) + 1}${(v - 42) % 2 ? 'R' : 'L'}`;
  if (v >= 50 && v <= 65) return `Bus ${String(v - 49).padStart(2, '0')}`;
  if (v >= 66 && v <= 71) return `Matrix ${v - 65}`;
  if (v === 72) return 'Main LR';
  if (v === 73) return 'Mono';
  return `Unknown (${v})`;
}
// /-stat/rtasource: 0…31 Ch01…32 pre-EQ, 98…129 Ch01…32 post-EQ (document)
export function describeStatSource(v) {
  if (v >= 0 && v <= 31) return `Ch ${String(v + 1).padStart(2, '0')} pre-EQ`;
  if (v >= 98 && v <= 129) return `Ch ${String(v - 97).padStart(2, '0')} post-EQ`;
  return `code ${v}`;
}

// /meters/15 reply: OSC blob = [int2: count, little-endian][50 × 32-bit] = 100 little-endian int16,
// dB = value / 256, range −128…0 (0 = clipping). (OSC's own blob length is already stripped by decode.)
export function parseRtaBlob(blob) {
  if (!blob || blob.length < 4) return null;
  const dv = new DataView(blob.buffer, blob.byteOffset, blob.byteLength);
  const count = dv.getInt32(0, true);
  const nShorts = Math.min(100, (blob.length - 4) >> 1, count > 0 ? count * 2 : 100);
  if (nShorts < 100) return null;
  const out = new Float32Array(100);
  for (let i = 0; i < 100; i++) out[i] = dv.getInt16(4 + i * 2, true) / 256;
  return out;
}

// Float 0…1 ↔ real units (document: linf = linear, logf = log scale between min and max).
// The exact mapping is not printed in the document: VERIFY ON THE DESK against one value.
const logf = (x, lo, hi) => lo * Math.pow(hi / lo, x);
const linf = (x, lo, hi) => lo + (hi - lo) * x;
const EQ_TYPES = ['LCut', 'LShv', 'PEQ', 'VEQ', 'HShv', 'HCut'];
const SLOPES = [12, 18, 24];

function argVal(args, i = 0) { return args && args[i] ? args[i].value : undefined; }
function enumIndex(v, list) {
  if (typeof v === 'number') return v;
  if (typeof v === 'string') { const i = list.findIndex((x) => x.toLowerCase() === v.toLowerCase()); return i >= 0 ? i : parseInt(v, 10); }
  return undefined;
}
const pad2 = (n) => String(n).padStart(2, '0');

// ---------- Transports ----------
// A transport: { open(host, port) → Promise<{ boundToWifi }>, send(Uint8Array), close(), onPacket(fn) }

let pluginCache = null;
// The Android app's native plugin (null in a browser).
export function nativePlugin() {
  const cap = typeof window !== 'undefined' ? window.Capacitor : null;
  if (!cap?.isNativePlatform?.() || !cap.registerPlugin) return null;
  return (pluginCache ||= cap.registerPlugin('X32Udp'));
}
// Keep the screen on (Android app). Browsers use the Wake Lock API in audio.js instead.
export function keepAwake(on) { nativePlugin()?.keepAwake({ on }).catch?.(() => {}); }

function nativeTransport() {
  const plugin = nativePlugin();
  if (!plugin) return null;
  let handler = () => {}, sub = null;
  return {
    kind: 'native',
    async open(host, port) {
      sub = await plugin.addListener('packet', (e) => handler(fromBase64(e.data)));
      return plugin.open({ host, port });
    },
    send(bytes) { return plugin.send({ data: toBase64(bytes) }); },
    async close() { try { await plugin.close(); } finally { sub?.remove?.(); sub = null; } },
    onPacket(fn) { handler = fn; },
  };
}

// Automated tests inject a transport that relays UDP through the test runner.
function testTransport() { return window.__x32TestTransport || null; }

export function getTransport() { return nativeTransport() || testTransport(); }
export const deskSupported = () => !!getTransport();

// ---------- Client ----------
export class X32Client {
  constructor(transport) {
    this.t = transport;
    this.state = 'off';          // off | connecting | connected | lost
    this.info = null;            // { ip, name, model, firmware }
    this.host = '';
    this.pending = new Map();    // address → [resolve…]
    this.listeners = new Set();
    this.rtaHandler = null;
    this.timers = [];
    this.lastReply = 0;
    this.boundToWifi = null;
    this.t.onPacket((bytes) => this.onPacket(bytes));
  }

  onChange(fn) { this.listeners.add(fn); return () => this.listeners.delete(fn); }
  emit() { this.listeners.forEach((fn) => fn(this)); }
  setState(s) { if (this.state !== s) { this.state = s; this.emit(); } }

  send(address, args = []) {
    if (args.length && !WRITE_ALLOWED.has(address) && address !== '/meters' && address !== '/renew') {
      throw new Error(`Blocked: this version never writes ${address} to the desk.`);
    }
    return this.t.send(encode(address, args));
  }

  onPacket(bytes) {
    const m = decode(bytes);
    if (!m) return;
    this.lastReply = Date.now();
    if (this.state === 'lost') this.setState('connected');
    if (m.address === '/meters/15') {
      const blob = argVal(m.args);
      const frame = blob instanceof Uint8Array ? parseRtaBlob(blob) : null;
      if (frame && this.rtaHandler) this.rtaHandler(frame);
      return;
    }
    const q = this.pending.get(m.address);
    if (q && q.length) q.shift()(m.args);
  }

  // Read a value: send the address with no arguments; the desk echoes it back with its value.
  get(address, timeout = 900) {
    return new Promise((resolve, reject) => {
      const q = this.pending.get(address) || [];
      this.pending.set(address, q);
      let done = false;
      const fn = (args) => { if (!done) { done = true; clearTimeout(timer); resolve(args); } };
      q.push(fn);
      const timer = setTimeout(() => {
        if (done) return;
        done = true;
        const i = q.indexOf(fn); if (i >= 0) q.splice(i, 1);
        reject(new Error(`No reply for ${address}`));
      }, timeout);
      Promise.resolve(this.send(address)).catch((e) => { if (!done) { done = true; clearTimeout(timer); reject(e); } });
    });
  }
  async tryGet(address, timeout) { try { return await this.get(address, timeout); } catch { return null; } }

  async connect(host, port = X32_PORT) {
    this.host = host;
    this.setState('connecting');
    try {
      const r = await this.t.open(host, port);
      this.boundToWifi = r?.boundToWifi ?? null;
      let args = null;
      for (let i = 0; i < 3 && !args; i++) args = await this.tryGet('/xinfo', 1200);
      if (!args) throw new Error(`No answer from ${host}. Check the IP address and that the phone is on the desk's Wi-Fi.`);
      this.info = { ip: argVal(args, 0), name: argVal(args, 1), model: argVal(args, 2), firmware: argVal(args, 3) };
      this.lastReply = Date.now();
      this.setState('connected');
      this.timers.push(setInterval(() => this.heartbeat(), 4000));
      return this.info;
    } catch (e) {
      await this.disconnect(true);
      throw e;
    }
  }

  heartbeat() {
    if (this.state === 'off') return;
    this.send('/xinfo');
    if (Date.now() - this.lastReply > 10000) this.setState('lost');
  }

  async disconnect(silent) {
    this.timers.forEach(clearInterval);
    this.timers = [];
    this.rtaHandler = null;
    this.pending.clear();
    try { await this.t.close(); } catch { /* already closed */ }
    this.info = null;
    this.setState('off');
    if (!silent) this.emit();
  }

  // ---- Reads ----
  async readNames(onProgress) {
    const out = [];
    for (let ch = 1; ch <= 32; ch++) {
      const a = await this.tryGet(`/ch/${pad2(ch)}/config/name`, 600);
      out.push({ ch, name: (argVal(a) || '').trim() });
      onProgress?.(ch);
    }
    return out;
  }

  // Current channel EQ and low cut, in real units, snapped by the caller.
  async readChannelEq(ch) {
    const p = `/ch/${pad2(ch)}`;
    const v = async (addr) => argVal(await this.get(addr));
    const eqOn = enumIndex(await v(`${p}/eq/on`), ['OFF', 'ON']) === 1;
    const hpOn = enumIndex(await v(`${p}/preamp/hpon`), ['OFF', 'ON']) === 1;
    const hpF = logf(await v(`${p}/preamp/hpf`), 20, 400);
    // hpslope is in the FW 4 document; older firmware may not answer.
    const slopeRaw = argVal(await this.tryGet(`${p}/preamp/hpslope`, 600));
    const slope = slopeRaw == null ? 12 : (typeof slopeRaw === 'string' ? parseInt(slopeRaw, 10) : SLOPES[slopeRaw] ?? 12);
    const bands = [];
    for (let b = 1; b <= 4; b++) {
      const type = EQ_TYPES[enumIndex(await v(`${p}/eq/${b}/type`), EQ_TYPES)] || 'PEQ';
      bands.push({
        on: eqOn,
        type,
        f: logf(await v(`${p}/eq/${b}/f`), 20, 20000),
        g: linf(await v(`${p}/eq/${b}/g`), -15, 15),
        q: logf(await v(`${p}/eq/${b}/q`), 10, 0.3),
      });
    }
    return { eqOn, hpf: { on: hpOn, f: hpF, slope }, bands };
  }

  async readRtaPrefs() {
    const g = async (a) => argVal(await this.tryGet(a, 700));
    const [source, pos, det, decay, peakhold, gain, autogain, statSource] = [
      await g('/-prefs/rta/source'), await g('/-prefs/rta/pos'), await g('/-prefs/rta/det'),
      await g('/-prefs/rta/decay'), await g('/-prefs/rta/peakhold'), await g('/-prefs/rta/gain'),
      await g('/-prefs/rta/autogain'), await g('/-stat/rtasource'),
    ];
    return {
      source: typeof source === 'number' ? source : null,
      pos: pos == null ? null : (enumIndex(pos, ['PRE', 'POST']) === 1 ? 'post' : 'pre'),
      det: det == null ? null : (enumIndex(det, ['RMS', 'PEAK']) === 1 ? 'Peak' : 'RMS'),
      decay: typeof decay === 'number' ? logf(decay, 0.25, 16) : null,
      peakhold: peakhold,
      gain: typeof gain === 'number' ? linf(gain, 0, 60) : null,
      autogain: autogain == null ? null : enumIndex(autogain, ['OFF', 'ON']) === 1,
      statSource: typeof statSource === 'number' ? statSource : null,
    };
  }

  // ---- The one write: RTA source (caller must have asked the user first) ----
  async setRtaSource(value) {
    await this.send('/-prefs/rta/source', [{ type: 'i', value }]);
    const back = argVal(await this.tryGet('/-prefs/rta/source', 900));
    return back;
  }

  // ---- RTA stream ----
  // Request: "/meters ,s /meters/15" (general format from the document; no /meters/15-specific
  // example is given: VERIFY ON THE DESK). Data arrives about every 50 ms for 10 s, so we
  // re-send the request every 8 s while listening.
  startRta(onFrame) {
    this.rtaHandler = onFrame;
    const req = () => this.send('/meters', ['/meters/15']);
    req();
    clearInterval(this.rtaTimer);
    this.rtaTimer = setInterval(req, 8000);
    this.timers.push(this.rtaTimer);
  }
  stopRta() {
    this.rtaHandler = null;
    clearInterval(this.rtaTimer);
    this.timers = this.timers.filter((t) => t !== this.rtaTimer);
    // Let the subscription lapse (it times out after 10 s); nothing is written to the desk.
  }
}
