// Feedback detection: looks for narrow, steady, sustained peaks without the
// harmonic family that a voice or instrument has.
import { interpPeak } from './audio.js';

const PARAMS = {
  //       stands out from 1/3-oct surroundings, narrowness (vs ±6 bins), sustain, min level, max pitch drift
  low:    { prom: 20, narrow: 14, holdMs: 900, minLevel: -75, drift: 0.008 },
  medium: { prom: 15, narrow: 10, holdMs: 550, minLevel: -85, drift: 0.010 },
  high:   { prom: 11, narrow: 8,  holdMs: 350, minLevel: -95, drift: 0.014 },
};
const F_LO = 60, F_HI = 16000;
const MATCH_OCT = 1 / 24;  // same track if within ~3 %
const DROP_MS = 220;       // track ends after this long without a hit
const COOLDOWN_MS = 3000;  // don't repeat the same frequency straight away

export class FeedbackDetector {
  constructor(sensitivity = 'medium') {
    this.tracks = [];
    this.recent = [];
    this.setSensitivity(sensitivity);
  }
  setSensitivity(s) { this.p = PARAMS[s] || PARAMS.medium; }
  reset() { this.tracks = []; this.recent = []; }

  // spec: dB per bin. Returns newly confirmed feedback: [{ f, level, prom }]
  update(spec, binHz, t) {
    const p = this.p, n = spec.length;
    const kLo = Math.max(8, Math.ceil(F_LO / binHz)), kHi = Math.min(n - 8, Math.floor(F_HI / binHz));
    const found = [];
    for (let k = kLo; k <= kHi; k++) {
      const v = spec[k];
      if (v < p.minLevel || v < spec[k - 1] || v < spec[k + 1] || v <= spec[k - 2] || v <= spec[k + 2]) continue;
      // Narrow: a pure tone's level has dropped a long way 6 bins either side.
      if (v - Math.max(spec[k - 6], spec[k + 6]) < p.narrow) continue;
      // Isolated: no other peak nearby within reach (a voice has a comb of harmonics).
      if (v - neighbourMax(spec, k) < p.narrow) continue;
      // Stands out from its 1/3-octave neighbourhood (sampled for speed).
      const prom = v - neighbourhood(spec, k);
      if (prom < p.prom) continue;
      // Harmonic check: voices and instruments have strong partials at 2f or f/2.
      if (near(spec, 2 * k) > v - 10) continue;
      if (k / 2 * binHz > F_LO && near(spec, k / 2) > v - 6) continue;
      const pk = interpPeak(spec, k, binHz);
      found.push({ f: pk.f, level: pk.level, prom });
    }

    // Match to existing tracks
    for (const c of found) {
      let tr = this.tracks.find((tk) => Math.abs(Math.log2(c.f / tk.f)) < MATCH_OCT);
      if (!tr) { tr = { f: c.f, t0: t, fMin: c.f, fMax: c.f, first: c.level, reported: false }; this.tracks.push(tr); }
      tr.f = c.f; tr.tLast = t; tr.level = c.level; tr.prom = c.prom;
      if (c.f < tr.fMin) tr.fMin = c.f;
      if (c.f > tr.fMax) tr.fMax = c.f;
    }
    this.tracks = this.tracks.filter((tk) => t - tk.tLast < DROP_MS);
    this.recent = this.recent.filter((r) => t - r.t < COOLDOWN_MS);

    const out = [];
    for (const tk of this.tracks) {
      if (tk.reported || t - tk.t0 < p.holdMs) continue;
      if (tk.fMax / tk.fMin - 1 > p.drift) continue;   // pitch moving = singing, not feedback
      if (tk.level < tk.first - 6) continue;            // dying away = room decay, not feedback
      if (this.recent.some((r) => Math.abs(Math.log2(r.f / tk.f)) < 1 / 12)) { tk.reported = true; continue; }
      tk.reported = true;
      this.recent.push({ f: tk.f, t });
      out.push({ f: tk.f, level: tk.level, prom: tk.prom });
    }
    return out;
  }

  // Peaks currently being watched (for drawing), with how close they are to confirming (0–1).
  watching(t) {
    return this.tracks.filter((tk) => !tk.reported).map((tk) => ({ f: tk.f, progress: Math.min(1, (t - tk.t0) / this.p.holdMs) }));
  }
}

function neighbourhood(spec, k) {
  const r = Math.pow(2, 1 / 6);
  const a = Math.max(1, Math.floor(k / r)), b = Math.min(spec.length - 1, Math.ceil(k * r));
  const stride = Math.max(1, Math.floor((b - a) / 48));
  let sum = 0, cnt = 0;
  for (let j = a; j <= b; j += stride) {
    if (Math.abs(j - k) <= 6) continue;
    sum += spec[j]; cnt++;
  }
  return cnt ? sum / cnt : -200;
}

function neighbourMax(spec, k) {
  const r = Math.pow(2, 1 / 6);
  const a = Math.max(1, Math.floor(k / r)), b = Math.min(spec.length - 1, Math.ceil(k * r));
  let m = -200;
  for (let j = a; j <= b; j++) if (Math.abs(j - k) > 6 && spec[j] > m) m = spec[j];
  return m;
}

function near(spec, kf) {
  const k = Math.round(kf);
  if (k < 2 || k > spec.length - 3) return -200;
  return Math.max(spec[k - 2], spec[k - 1], spec[k], spec[k + 1], spec[k + 2]);
}
