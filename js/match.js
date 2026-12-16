// Desk Listen analysis: average the X32's RTA while someone sings or speaks, compare it with a
// target tonal balance for the vocal type, and suggest a low cut + 4-band EQ in X32 terms.
import * as eq from './eq.js';
import { RTA_FREQS } from './x32.js';

const N = RTA_FREQS.length;
const F = Float32Array.from(RTA_FREQS);

// ---- Target curves ----
// Relative tonal balance (dB) for a good-sounding live vocal through a flat system, loosely based
// on long-term average speech spectra with a little extra presence. Starting targets, not a standard.
const ANCHORS = [60, 80, 100, 125, 160, 200, 250, 315, 400, 500, 630, 800, 1000, 1250, 1600, 2000, 2500, 3150, 4000, 5000, 6300, 8000, 10000, 12500, 16000];
const T = {
  male:    [-20, -12, -6, -3, -1, 0, 0, 0, 0, -1, -2, -3.5, -5, -6, -7, -7.5, -8, -8.5, -10, -12, -14, -16, -18, -21, -26],
  female:  [-28, -22, -16, -10, -5, -2, 0, 0, 0, 0, -1, -2.5, -4, -5, -6, -7, -7.5, -8, -9.5, -11, -13, -15, -17, -20, -25],
  speech:  [-24, -16, -10, -6, -3, -1.5, -0.5, 0, 0, 0, -1, -2.5, -4, -5, -5.5, -6, -6.5, -7.5, -9.5, -12, -15, -18, -22, -26, -32],
  backing: [-30, -24, -18, -12, -7, -4, -2, -0.5, 0, 0, -0.5, -2, -3.5, -5, -6.5, -8, -9, -10, -11, -12, -13.5, -15, -17, -20, -25],
};
T.handheld = T.male.map((v, i) => (v + T.female[i]) / 2);
T.headset = T.handheld.map((v, i) => v - (ANCHORS[i] < 250 ? 2 : 0));

export const VOICE_TYPES = [
  ['male', 'Male vocal', 100], ['female', 'Female vocal', 150], ['speech', 'Speech / preaching', 120],
  ['backing', 'Backing vocal', 180], ['headset', 'Headset mic', 150], ['handheld', 'Handheld mic', 110],
];
const typeInfo = (id) => VOICE_TYPES.find((t) => t[0] === id) || VOICE_TYPES[0];

export function targetCurve(type, freqs = F) {
  const a = T[type] || T.male;
  const out = new Float32Array(freqs.length);
  for (let i = 0; i < freqs.length; i++) {
    const lf = Math.log(freqs[i]);
    let j = 0;
    while (j < ANCHORS.length - 2 && Math.log(ANCHORS[j + 1]) < lf) j++;
    const x0 = Math.log(ANCHORS[j]), x1 = Math.log(ANCHORS[j + 1]);
    const t = Math.max(-1, Math.min(2, (lf - x0) / (x1 - x0)));
    out[i] = a[j] + (a[j + 1] - a[j]) * t;
  }
  return out;
}

// ---- Listening / averaging ----
export class ListenAverager {
  constructor() { this.frames = []; this.t0 = performance.now(); this.clipped = false; }
  add(dbFrame, t = performance.now()) {
    let p = 0, n = 0;
    for (let i = 0; i < N; i++) {
      if (dbFrame[i] >= -0.01) this.clipped = true;
      if (F[i] >= 150 && F[i] <= 5000) { p += Math.pow(10, dbFrame[i] / 10); n++; }
    }
    this.frames.push({ db: Float32Array.from(dbFrame), loud: 10 * Math.log10(p / n + 1e-20), t });
  }
  get seconds() { return this.frames.length ? (this.frames[this.frames.length - 1].t - this.frames[0].t) / 1000 : 0; }
  // Power average of frames within 18 dB of the loudest (ignores breaths and silence).
  result() {
    if (!this.frames.length) return null;
    const max = Math.max(...this.frames.map((f) => f.loud));
    const keep = this.frames.filter((f) => f.loud > max - 18 && f.loud > -100);
    const acc = new Float64Array(N);
    for (const f of keep) for (let i = 0; i < N; i++) acc[i] += Math.pow(10, f.db[i] / 10);
    const avg = new Float32Array(N);
    for (let i = 0; i < N; i++) avg[i] = 10 * Math.log10(acc[i] / Math.max(1, keep.length) + 1e-20);
    const dt = this.frames.length > 1 ? this.seconds / (this.frames.length - 1) : 0.05;
    return { avg, activeSeconds: keep.length * dt, totalSeconds: this.seconds, clipped: this.clipped, level: max };
  }
}

// ---- Helpers ----
function smoothThird(db) {
  const out = new Float32Array(N);
  for (let i = 0; i < N; i++) {
    let s = 0, n = 0;
    for (let j = 0; j < N; j++) if (Math.abs(Math.log2(F[j] / F[i])) <= 1 / 6) { s += db[j]; n++; }
    out[i] = s / n;
  }
  return out;
}
function meanOver(db, lo, hi) {
  let s = 0, n = 0;
  for (let i = 0; i < N; i++) if (F[i] >= lo && F[i] <= hi) { s += db[i]; n++; }
  return n ? s / n : 0;
}
const bandDb = (b) => eq.response({ bands: [b] }, F).total;
const hpfDb = (h) => eq.response({ hpf: h, bands: [] }, F).total;

// Region wording for reasons
function region(f) {
  if (f < 250) return { name: 'low end', cut: 'boom and close-mic bass build-up', boost: 'warmth and body' };
  if (f < 600) return { name: 'low-mids', cut: 'mud and boxiness', boost: 'fullness' };
  if (f < 1500) return { name: 'mids', cut: 'nasal or honky tone', boost: 'body in the voice' };
  if (f < 5000) return { name: 'presence range', cut: 'harshness', boost: 'clarity: this is where the words are' };
  return { name: 'top end', cut: 'sibilance and edge', boost: 'air and openness' };
}

// ---- Main analysis ----
// measured: Float32Array(100) dB average from the desk RTA
// opts: { type, pos: 'pre'|'post'|null, current: { eqOn, hpf, bands } | null }
export function suggest(measured, { type = 'male', pos = null, current = null } = {}) {
  const [, typeName, baseHpf] = typeInfo(type);
  const notes = [];

  // 1. Remove the EQ already on the channel if the RTA is post-EQ, so we don't stack on top of it.
  const raw = Float32Array.from(measured);
  let compensated = false;
  if (pos === 'post' && current?.eqOn) {
    const cur = eq.response({ bands: current.bands.map((b) => ({ ...b, on: true })) }, F).total;
    for (let i = 0; i < N; i++) raw[i] -= cur[i];
    compensated = true;
    notes.push('The desk RTA is post-EQ, so the EQ already on this channel was taken out before comparing.');
  } else if (pos === 'pre') {
    notes.push('The desk RTA is pre-EQ, so this is the raw mic sound.');
  } else if (pos == null) {
    notes.push('Could not read whether the desk RTA is pre- or post-EQ. Treated as pre-EQ.');
  }
  // Low cut: assumed to act before both RTA taps (preamp stage). VERIFY ON THE DESK.
  const lowLimit = current?.hpf?.on ? Math.max(70, current.hpf.f * 1.4) : 70;

  // 2. Smooth, line up with the target over the core voice range.
  const sm = smoothThird(raw);
  const target = targetCurve(type);
  const off = meanOver(sm, 250, 4000) - meanOver(target, 250, 4000);
  const meas = sm.map((v) => v - off);

  // 3. Low cut suggestion
  let hpfF = baseHpf, hpfWhy = `Usual starting point for a ${typeName.toLowerCase()}.`;
  const lo1 = Math.max(baseHpf, lowLimit), lo2 = Math.max(lo1 * 1.8, 200);
  if (lo1 < lo2) {
    const excess = meanOver(meas, lo1, lo2) - meanOver(target, lo1, lo2);
    if (excess > 3) {
      hpfF = baseHpf * Math.min(1.4, 1 + (excess - 3) * 0.06 + 0.12);
      hpfWhy = `There is ${excess.toFixed(0)} dB more low end than usual for this voice, so the low cut goes a little higher.`;
    } else if (excess < -6) {
      hpfF = Math.max(60, baseHpf * 0.8);
      hpfWhy = 'The low end is already lean, so the low cut sits a little lower to keep body.';
    }
  } else {
    hpfWhy += ' (The current low cut hides the very low end, so it was kept at the usual value.)';
  }
  const hpf = { on: true, f: eq.snapHpf(hpfF), slope: 12 };

  // 4. Error to correct (target − measured) above the low cut, weighted to the voice range.
  const fLo = Math.max(lowLimit, hpf.f * 1.3);
  const err = new Float32Array(N), w = new Float32Array(N);
  for (let i = 0; i < N; i++) {
    const f = F[i];
    if (f < fLo || f > 12500) continue;
    err[i] = Math.max(-9, Math.min(9, target[i] - meas[i]));
    w[i] = f >= 150 && f <= 8000 ? 1 : 0.4;
  }
  const cost = (fit) => { let c = 0; for (let i = 0; i < N; i++) { const d = err[i] - fit[i]; c += w[i] * d * d; } return c; };

  // 5. Greedy fit of up to 4 bands, each limited to the region of its X32 band.
  const SLOTS = [
    { n: 1, lo: 60, hi: 500, types: ['PEQ', 'LShv'] },
    { n: 2, lo: 150, hi: 2000, types: ['PEQ'] },
    { n: 3, lo: 700, hi: 6000, types: ['PEQ'] },
    { n: 4, lo: 3000, hi: 16000, types: ['PEQ', 'HShv'] },
  ];
  const GAINS = []; for (let g = -6; g <= 3; g += 1) if (g) GAINS.push(g);
  const QS = [0.7, 1, 1.4, 2, 3].map(eq.snapQ);
  const fit = new Float32Array(N);
  const startCost = cost(fit);
  const chosen = {};
  const free = [...SLOTS];
  // Bands at least an octave apart, so two bands never pile up on the same problem.
  const tooClose = (f) => Object.values(chosen).some((c) => Math.abs(Math.log2(f / c.f)) < 1);
  for (let round = 0; round < 4 && free.length; round++) {
    let best = null;
    const here = cost(fit);
    for (const slot of free) {
      for (let fi = eq.freqIndex(Math.max(slot.lo, fLo)); fi <= eq.freqIndex(slot.hi); fi += 4) {
        const f = eq.freqAt(fi);
        if (tooClose(f)) continue;
        for (const type of slot.types) {
          for (const g of GAINS) {
            for (const q of type === 'PEQ' ? QS : [eq.snapQ(1)]) {
              const b = { on: true, type, f, g, q };
              const r = bandDb(b);
              const c = cost(fit.map((v, i) => v + r[i]));
              if (!best || c < best.c) best = { c, b, slot };
            }
          }
        }
      }
    }
    if (!best) break;
    // Refine around the best: ±3 frequency steps, ±0.5 dB, neighbouring Q.
    let b = best.b, c = best.c;
    for (const df of [-3, -2, -1, 1, 2, 3]) for (const dg of [-0.5, 0, 0.5]) for (const dq of b.type === 'PEQ' ? [-3, 0, 3] : [0]) {
      const nb = { ...b, f: eq.stepFreq(b.f, df), g: Math.max(-6, Math.min(3, b.g + dg)), q: eq.stepQ(b.q, dq) };
      if (nb.f < best.slot.lo || nb.f > best.slot.hi || tooClose(nb.f)) continue;
      const r = bandDb(nb);
      const nc = cost(fit.map((v, i) => v + r[i]));
      if (nc < c) { c = nc; b = nb; }
    }
    // Keep only changes that matter: ≥ 1.5 dB and ≥ 8 % of the original error removed.
    if (Math.abs(b.g) < 1.5 || here - c < 0.08 * startCost) break;
    const r = bandDb(b);
    for (let i = 0; i < N; i++) fit[i] += r[i];
    chosen[best.slot.n] = { ...b, g: eq.suggestGain(b.g) };
    free.splice(free.indexOf(best.slot), 1);
  }

  // 6. Build the suggestion: 4 bands, flat where nothing was needed.
  const flat = eq.flatChannel().bands;
  const bands = [1, 2, 3, 4].map((n) => chosen[n] || { ...flat[n - 1], g: 0 });
  const reasons = bands.map((b, i) => {
    if (!chosen[i + 1]) return 'No change needed here: set to 0 dB.';
    // Deviation across the region the band acts on, weighted by how much the band does there.
    const r0 = bandDb(b);
    let sw = 0, sd = 0;
    for (let k = 0; k < N; k++) if (w[k]) { const wk = Math.abs(r0[k]); sw += wk; sd += wk * (meas[k] - target[k]); }
    const dev = sw ? sd / sw : 0;
    const r = region(b.f);
    return b.g < 0
      ? `About ${Math.abs(dev).toFixed(0)} dB more ${r.name} than a typical ${typeName.toLowerCase()}: reduces ${r.cut}.`
      : `About ${Math.abs(dev).toFixed(0)} dB less ${r.name} than a typical ${typeName.toLowerCase()}: adds ${r.boost}.`;
  });

  // Curves for drawing: measured (lined up), target, and predicted after the suggestion.
  const sugResp = eq.response({ hpf, bands }, F).total;
  const predicted = meas.map((v, i) => v + sugResp[i]);
  const improvement = startCost > 0 ? 1 - cost(fit) / startCost : 0;

  return {
    type, typeName, compensated, notes,
    eq: { hpf, bands },
    reasons: { hpf: hpfWhy, bands: reasons },
    curves: { freqs: F, measured: meas, target, predicted },
    improvement,
  };
}
