// A small simulated X32 for testing over real UDP. Not a full emulator: it answers the
// addresses this app uses, following the formats in the unofficial OSC protocol document.
// Run standalone:  node test/mock-x32.mjs [port]
import dgram from 'node:dgram';
import { encode, decode } from '../js/osc.js';
import { response } from '../js/eq.js';
import { RTA_FREQS } from '../js/x32.js';

const pad2 = (n) => String(n).padStart(2, '0');
const toLogf = (v, lo, hi) => Math.log(v / lo) / Math.log(hi / lo);
const toLinf = (v, lo, hi) => (v - lo) / (hi - lo);

// Generic voice long-term spectrum (deliberately not the app's target curves).
function baseVoice(f, low) {
  const lowRoll = -24 * Math.max(0, Math.log2(low / f));          // below the voice
  const hiRoll = -4 * Math.max(0, Math.log2(f / 500));            // speech falls above ~500 Hz
  const air = -8 * Math.max(0, Math.log2(f / 8000));
  return lowRoll + hiRoll + air;
}
const bump = (f, fc, g, oct) => g * Math.exp(-0.5 * (Math.log2(f / fc) / oct) ** 2);

// Channel profiles: name, voice low limit, and "problems" baked into the mic sound.
export const PROFILES = {
  1: { name: 'Pastor Mike', low: 110, issues: [[200, 6, 0.5], [3000, -4, 0.7]] },   // muddy and dull
  2: { name: 'Sarah', low: 190, issues: [[3200, 6, 0.35]] },                        // harsh
  3: { name: 'BV Anna', low: 180, issues: [] },                                     // already balanced
  4: { name: 'Headset', low: 120, issues: [[800, 5, 0.4], [5000, -5, 0.6]] },       // nasal, lacks clarity
};

// One RTA frame (100 dB values) for a channel profile; postResp = EQ response if post-EQ.
export function voiceFrame(prof, singing, postResp, jitter = 6) {
  const db = new Float32Array(100);
  for (let i = 0; i < 100; i++) {
    const f = RTA_FREQS[i];
    let v;
    if (singing && prof) {
      v = -20 + baseVoice(f, prof.low);
      for (const [fc, g, oct] of prof.issues) v += bump(f, fc, g, oct);
      if (postResp) v += postResp[i];
      v += (Math.random() - 0.5) * jitter;
    } else {
      v = -95 + (Math.random() - 0.5) * 4;
    }
    db[i] = Math.max(-128, Math.min(-0.01, v));
  }
  return db;
}

export function createMock({ port = 10023, host = '127.0.0.1', firmware = '4.06' } = {}) {
  const sock = dgram.createSocket('udp4');
  const state = {
    names: Object.fromEntries(Array.from({ length: 32 }, (_, i) => [i + 1, PROFILES[i + 1]?.name ?? ''])),
    eq: {},          // ch → { on, hpon, hpf, hpslope, bands:[{type,f,g,q}] } in real units
    prefs: { source: 0, pos: 0, det: 0, decay: toLogf(1, 0.25, 16), peakhold: 0, gain: 0, autogain: 0 },
    subs: new Map(), // "ip:port" → expiry ms
    writes: [],      // every set received (tests assert on this)
    received: [],    // every address received
    silent: false,   // simulate the desk going away
  };
  for (let ch = 1; ch <= 32; ch++) {
    state.eq[ch] = { on: 1, hpon: 1, hpf: 80, hpslope: 0, bands: [
      { type: 1, f: 125, g: 0, q: 2 }, { type: 2, f: 500, g: 0, q: 2 }, { type: 2, f: 2000, g: 0, q: 2 }, { type: 4, f: 10000, g: 0, q: 2 }] };
  }
  const reply = (rinfo, addr, args) => { if (!state.silent) sock.send(encode(addr, args), rinfo.port, rinfo.address); };

  function readValue(addr) {
    let m;
    if (addr === '/xinfo') return [host, 'X32-MOCK', 'X32', firmware];
    if (addr === '/info') return ['V2.05', 'osc-server', 'X32', firmware];
    if (addr === '/status') return ['active', host, 'osc-server'];
    if ((m = addr.match(/^\/ch\/(\d\d)\/config\/name$/))) return [state.names[+m[1]] ?? ''];
    if ((m = addr.match(/^\/ch\/(\d\d)\/eq\/on$/))) return [{ type: 'i', value: state.eq[+m[1]].on }];
    if ((m = addr.match(/^\/ch\/(\d\d)\/preamp\/hpon$/))) return [{ type: 'i', value: state.eq[+m[1]].hpon }];
    if ((m = addr.match(/^\/ch\/(\d\d)\/preamp\/hpf$/))) return [{ type: 'f', value: toLogf(state.eq[+m[1]].hpf, 20, 400) }];
    if ((m = addr.match(/^\/ch\/(\d\d)\/preamp\/hpslope$/))) return firmware.startsWith('2') ? null : [{ type: 'i', value: state.eq[+m[1]].hpslope }];
    if ((m = addr.match(/^\/ch\/(\d\d)\/eq\/([1-4])\/(type|f|g|q)$/))) {
      const b = state.eq[+m[1]].bands[+m[2] - 1];
      if (m[3] === 'type') return [{ type: 'i', value: b.type }];
      if (m[3] === 'f') return [{ type: 'f', value: toLogf(b.f, 20, 20000) }];
      if (m[3] === 'g') return [{ type: 'f', value: toLinf(b.g, -15, 15) }];
      return [{ type: 'f', value: toLogf(b.q, 10, 0.3) }];
    }
    if ((m = addr.match(/^\/-prefs\/rta\/(source|pos|det|decay|peakhold|gain|autogain)$/))) {
      const v = state.prefs[m[1]];
      return [{ type: Number.isInteger(v) && m[1] !== 'decay' && m[1] !== 'gain' ? 'i' : 'f', value: v }];
    }
    if (addr === '/-stat/rtasource') {
      const s = state.prefs.source;
      const code = s >= 2 && s <= 33 ? (s - 2) + (state.prefs.pos ? 98 : 0) : 72;
      return [{ type: 'i', value: code }];
    }
    return null;
  }

  sock.on('message', (buf, rinfo) => {
    const msg = decode(new Uint8Array(buf));
    if (!msg) return;
    state.received.push(msg.address);
    const key = `${rinfo.address}:${rinfo.port}`;
    if (msg.address === '/meters') {
      if (msg.args[0]?.value === '/meters/15') state.subs.set(key, { until: Date.now() + 10000, rinfo });
      return;
    }
    if (msg.address === '/renew') {
      const s = state.subs.get(key); if (s) s.until = Date.now() + 10000;
      return;
    }
    if (msg.address === '/xremote') return;
    if (msg.args.length) {
      state.writes.push({ address: msg.address, value: msg.args[0].value });
      if (msg.address === '/-prefs/rta/source') state.prefs.source = msg.args[0].value;
      return;
    }
    const v = readValue(msg.address);
    if (v) reply(rinfo, msg.address, v);
  });

  // Meter stream: every 50 ms, the RTA of the current source channel.
  let t0 = Date.now();
  const timer = setInterval(() => {
    const now = Date.now();
    for (const [k, s] of state.subs) {
      if (now > s.until) { state.subs.delete(k); continue; }
      reply(s.rinfo, '/meters/15', [rtaBlob(now - t0)]);
    }
  }, 50);

  function rtaBlob(ms) {
    const src = state.prefs.source;
    const ch = src >= 2 && src <= 33 ? src - 1 : 0;
    const prof = PROFILES[ch];
    // Phrases: 3.5 s singing, 1 s breath (near-silence), so the app's voice gate gets tested.
    const singing = prof && (ms % 4500) < 3500;
    let post = null;
    if (prof && state.prefs.pos === 1) {
      const e = state.eq[ch];
      const types = ['LCut', 'LShv', 'PEQ', 'VEQ', 'HShv', 'HCut'];
      post = response({ hpf: null, bands: e.bands.map((b) => ({ on: !!e.on, type: types[b.type], f: b.f, g: b.g, q: b.q })) }, RTA_FREQS).total;
    }
    const db = voiceFrame(prof, singing, post);
    // Blob: [count: int32 LE = 50][100 × int16 LE = dB × 256]
    const out = new Uint8Array(4 + 200);
    const dv = new DataView(out.buffer);
    dv.setInt32(0, 50, true);
    for (let i = 0; i < 100; i++) dv.setInt16(4 + i * 2, Math.round(db[i] * 256), true);
    return out;
  }

  return new Promise((resolve) => {
    sock.bind(port, host, () => resolve({
      state, port: sock.address().port,
      close: () => { clearInterval(timer); sock.close(); },
    }));
  });
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const m = await createMock({ port: +(process.argv[2] || 10023) });
  console.log(`Mock X32 listening on 127.0.0.1:${m.port}`);
}
