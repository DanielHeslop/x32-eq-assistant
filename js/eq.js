// X32 EQ model: band types, ranges, value steps, rounding and frequency response.
// Ranges follow the X32's documented EQ parameters, which have stayed the same
// across firmware versions: freq 20 Hz–20 kHz (201 log steps), gain ±15 dB
// (0.25 dB steps), Q 10–0.3 (72 log steps), channel low cut 20–400 Hz.

export const TYPES = ['LCut', 'LShv', 'PEQ', 'VEQ', 'HShv', 'HCut'];
export const TYPE_HELP = {
  LCut: 'Low cut (12 dB/oct)',
  LShv: 'Low shelf',
  PEQ: 'Parametric bell',
  VEQ: 'Vintage bell (shown as PEQ)',
  HShv: 'High shelf',
  HCut: 'High cut (12 dB/oct)',
};

export const F_MIN = 20, F_MAX = 20000;
export const G_MIN = -15, G_MAX = 15;
export const Q_MAX = 10, Q_MIN = 0.3;
export const HPF_MIN = 20, HPF_MAX = 400;

const F_STEPS = 200;           // 201 positions
const Q_STEPS = 71;            // 72 positions
const HPF_STEPS = 100;         // 101 positions

const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));

// ---- Frequency ----
export function freqIndex(f) {
  return clamp(Math.round(Math.log(f / F_MIN) / Math.log(F_MAX / F_MIN) * F_STEPS), 0, F_STEPS);
}
export function freqAt(i) {
  return F_MIN * Math.pow(F_MAX / F_MIN, clamp(i, 0, F_STEPS) / F_STEPS);
}
export const snapFreq = (f) => freqAt(freqIndex(f));
export const stepFreq = (f, n) => freqAt(freqIndex(f) + n);

// ---- Low cut (channel HPF) ----
export function hpfIndex(f) {
  return clamp(Math.round(Math.log(f / HPF_MIN) / Math.log(HPF_MAX / HPF_MIN) * HPF_STEPS), 0, HPF_STEPS);
}
export function hpfAt(i) {
  return HPF_MIN * Math.pow(HPF_MAX / HPF_MIN, clamp(i, 0, HPF_STEPS) / HPF_STEPS);
}
export const snapHpf = (f) => hpfAt(hpfIndex(f));
export const stepHpf = (f, n) => hpfAt(hpfIndex(f) + n);

// ---- Q (index 0 = 10 narrow, index 71 = 0.3 wide) ----
export function qIndex(q) {
  return clamp(Math.round(Math.log(q / Q_MAX) / Math.log(Q_MIN / Q_MAX) * Q_STEPS), 0, Q_STEPS);
}
export function qAt(i) {
  return Q_MAX * Math.pow(Q_MIN / Q_MAX, clamp(i, 0, Q_STEPS) / Q_STEPS);
}
export const snapQ = (q) => qAt(qIndex(q));
// n > 0 makes the band narrower (higher Q)
export const stepQ = (q, n) => qAt(qIndex(q) - n);

// ---- Gain ----
export const snapGain = (g, step = 0.25) => clamp(Math.round(g / step) * step, G_MIN, G_MAX);
// Suggestions are rounded to 0.5 dB so they're quick to dial.
export const suggestGain = (g) => snapGain(g, 0.5);

// ---- Formatting ----
export function fmtFreq(f) {
  if (f < 1000) return `${Math.round(f)} Hz`;
  if (f < 10000) return `${(f / 1000).toFixed(2)} kHz`;
  return `${(f / 1000).toFixed(1)} kHz`;
}
export function fmtFreqShort(f) {
  if (f < 1000) return `${Math.round(f)}`;
  if (f < 10000) return `${(f / 1000).toFixed(2).replace(/0$/, '')}k`;
  return `${(f / 1000).toFixed(1).replace(/\.0$/, '')}k`;
}
export function fmtGain(g) {
  const dp = Math.abs(g * 2 - Math.round(g * 2)) < 1e-6 ? 1 : 2; // 0.25 dB steps need 2 places
  return `${g > 0 ? '+' : g < 0 ? '−' : ''}${Math.abs(g).toFixed(dp)} dB`;
}
export const fmtQ = (q) => q >= 1 ? q.toFixed(1) : q.toFixed(2);

export const usesGain = (type) => type !== 'LCut' && type !== 'HCut';
export const usesQ = (type) => type === 'PEQ' || type === 'VEQ';

// ---- Bands ----
export function band(type, f, g = 0, q = 2, on = true) {
  return { on, type, f: snapFreq(f), g: snapGain(g), q: snapQ(q) };
}
export function flatChannel() {
  return {
    hpf: { on: false, f: snapHpf(80), slope: 12 },
    bands: [band('LShv', 125), band('PEQ', 500), band('PEQ', 2000), band('HShv', 10000)],
  };
}
export function flatBus() {
  return {
    bands: [band('LShv', 80), band('PEQ', 250), band('PEQ', 800), band('PEQ', 2500), band('PEQ', 6300), band('HShv', 12500)],
  };
}
export function describeBand(b) {
  if (!usesGain(b.type)) return `${b.type} ${fmtFreq(b.f)}`;
  if (usesQ(b.type)) return `${b.type} ${fmtFreq(b.f)}  ${fmtGain(b.g)}  Q ${fmtQ(b.q)}`;
  return `${b.type} ${fmtFreq(b.f)}  ${fmtGain(b.g)}`;
}

// ---- Frequency response (RBJ biquads at 48 kHz) ----
const FS = 48000;

function coeffs(type, f, g, q) {
  const w0 = 2 * Math.PI * Math.min(f, FS * 0.49) / FS;
  const cw = Math.cos(w0), sw = Math.sin(w0);
  const A = Math.pow(10, g / 40);
  let b0, b1, b2, a0, a1, a2;
  switch (type) {
    case 'PEQ':
    case 'VEQ': {
      const al = sw / (2 * q);
      b0 = 1 + al * A; b1 = -2 * cw; b2 = 1 - al * A;
      a0 = 1 + al / A; a1 = -2 * cw; a2 = 1 - al / A;
      break;
    }
    case 'LShv':
    case 'HShv': {
      const al = sw / 2 * Math.SQRT2; // shelf slope S = 1
      const s = 2 * Math.sqrt(A) * al;
      if (type === 'LShv') {
        b0 = A * ((A + 1) - (A - 1) * cw + s);
        b1 = 2 * A * ((A - 1) - (A + 1) * cw);
        b2 = A * ((A + 1) - (A - 1) * cw - s);
        a0 = (A + 1) + (A - 1) * cw + s;
        a1 = -2 * ((A - 1) + (A + 1) * cw);
        a2 = (A + 1) + (A - 1) * cw - s;
      } else {
        b0 = A * ((A + 1) + (A - 1) * cw + s);
        b1 = -2 * A * ((A - 1) + (A + 1) * cw);
        b2 = A * ((A + 1) + (A - 1) * cw - s);
        a0 = (A + 1) - (A - 1) * cw + s;
        a1 = 2 * ((A - 1) - (A + 1) * cw);
        a2 = (A + 1) - (A - 1) * cw - s;
      }
      break;
    }
    case 'LCut':
    case 'HCut': {
      const al = sw / (2 * q);
      if (type === 'LCut') { b0 = (1 + cw) / 2; b1 = -(1 + cw); b2 = (1 + cw) / 2; }
      else { b0 = (1 - cw) / 2; b1 = 1 - cw; b2 = (1 - cw) / 2; }
      a0 = 1 + al; a1 = -2 * cw; a2 = 1 - al;
      break;
    }
    case 'HP1': { // first-order high-pass (for 18 dB/oct low cut)
      const k = Math.tan(w0 / 2);
      return { b0: 1 / (1 + k), b1: -1 / (1 + k), b2: 0, a1: (k - 1) / (k + 1), a2: 0, first: true };
    }
  }
  return { b0: b0 / a0, b1: b1 / a0, b2: b2 / a0, a1: a1 / a0, a2: a2 / a0 };
}

function magDb(c, w) {
  // |H(e^jw)| for a normalised biquad
  const c1 = Math.cos(w), s1 = Math.sin(w), c2 = Math.cos(2 * w), s2 = Math.sin(2 * w);
  const nr = c.b0 + c.b1 * c1 + c.b2 * c2, ni = -(c.b1 * s1 + c.b2 * s2);
  const dr = 1 + c.a1 * c1 + c.a2 * c2, di = -(c.a1 * s1 + c.a2 * s2);
  return 10 * Math.log10((nr * nr + ni * ni) / (dr * dr + di * di) + 1e-30);
}

function sectionsForBand(b) {
  if (!b.on) return [];
  if (b.type === 'LCut' || b.type === 'HCut') return [coeffs(b.type, b.f, 0, Math.SQRT1_2)];
  return [coeffs(b.type, b.f, b.g, b.q)];
}
function sectionsForHpf(h) {
  if (!h || !h.on) return [];
  if (h.slope === 6) return [coeffs('HP1', h.f)];
  if (h.slope === 18) return [coeffs('HP1', h.f), coeffs('LCut', h.f, 0, 1)];
  if (h.slope === 24) return [coeffs('LCut', h.f, 0, 0.5412), coeffs('LCut', h.f, 0, 1.3066)];
  return [coeffs('LCut', h.f, 0, Math.SQRT1_2)];
}

// Returns { total: Float32Array, parts: Float32Array[] } in dB at the given frequencies.
export function response(eq, freqs) {
  const parts = [];
  const groups = [];
  if (eq.hpf) groups.push(sectionsForHpf(eq.hpf));
  for (const b of eq.bands) groups.push(sectionsForBand(b));
  const total = new Float32Array(freqs.length);
  for (const secs of groups) {
    const p = new Float32Array(freqs.length);
    for (let i = 0; i < freqs.length; i++) {
      const w = 2 * Math.PI * freqs[i] / FS;
      let s = 0;
      for (const c of secs) s += magDb(c, w);
      p[i] = s;
      total[i] += s;
    }
    parts.push(p);
  }
  return { total, parts };
}

export function logFreqs(n, lo = F_MIN, hi = F_MAX) {
  const a = new Float32Array(n);
  for (let i = 0; i < n; i++) a[i] = lo * Math.pow(hi / lo, i / (n - 1));
  return a;
}
