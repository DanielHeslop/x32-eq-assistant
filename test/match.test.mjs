import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ListenAverager, suggest } from '../js/match.js';
import { voiceFrame, PROFILES } from './mock-x32.mjs';
import { response, describeBand, fmtFreq } from '../js/eq.js';
import { RTA_FREQS } from '../js/x32.js';

function listen(prof, postResp) {
  const a = new ListenAverager();
  for (let k = 0; k < 500; k++) a.add(voiceFrame(prof, (k * 50) % 4500 < 3500, postResp), k * 50); // 25 s
  return a.result();
}
const show = (r) => [`HPF ${fmtFreq(r.eq.hpf.f)}`, ...r.eq.bands.map((b, i) => `${i + 1}: ${b.g ? describeBand(b) : 'flat'} | ${r.reasons.bands[i]}`)].join('\n  ');

test('averager ignores breaths/silence', () => {
  const res = listen(PROFILES[1]);
  assert.ok(res.activeSeconds > 17 && res.activeSeconds < 21, `active ${res.activeSeconds}`);
  assert.ok(res.avg[40] > -40, 'silent frames must not drag the average down');
});

test('Pastor Mike (muddy, dull) as speech: cut low-mids, lift presence', () => {
  const r = suggest(listen(PROFILES[1]).avg, { type: 'speech', pos: 'pre' });
  console.log('  ' + show(r));
  const cuts = r.eq.bands.filter((b) => b.g < 0 && b.f >= 140 && b.f <= 320);
  const lifts = r.eq.bands.filter((b) => b.g > 0 && b.f >= 1800 && b.f <= 5000);
  assert.ok(cuts.length >= 1, 'expected a cut around 200 Hz');
  assert.ok(lifts.length >= 1, 'expected a presence lift');
  assert.ok(r.eq.hpf.f > 120, 'extra low end should raise the low cut');
});

test('Sarah (harsh) as female: cut around 3 kHz', () => {
  const r = suggest(listen(PROFILES[2]).avg, { type: 'female', pos: 'pre' });
  console.log('  ' + show(r));
  assert.ok(r.eq.bands.some((b) => b.g <= -2 && b.f >= 2400 && b.f <= 4300));
});

test('Balanced backing vocal: few or small changes', () => {
  const r = suggest(listen(PROFILES[3]).avg, { type: 'backing', pos: 'pre' });
  console.log('  ' + show(r));
  assert.ok(r.eq.bands.every((b) => Math.abs(b.g) <= 3));
});

test('Post-EQ RTA: existing EQ is taken out, so the suggestion matches the pre-EQ one', () => {
  const current = { eqOn: true, hpf: { on: true, f: 80, slope: 12 }, bands: [
    { type: 'LShv', f: 125, g: 0, q: 2 }, { type: 'PEQ', f: 500, g: 0, q: 2 }, { type: 'PEQ', f: 3210, g: -5, q: 2 }, { type: 'HShv', f: 10000, g: 0, q: 2 }] };
  const post = response({ bands: current.bands.map((b) => ({ ...b, on: true })) }, Float32Array.from(RTA_FREQS)).total;
  const pre = suggest(listen(PROFILES[2]).avg, { type: 'female', pos: 'pre', current });
  const comp = suggest(listen(PROFILES[2], post).avg, { type: 'female', pos: 'post', current });
  console.log('  post-EQ:\n  ' + show(comp));
  assert.ok(comp.compensated);
  const harsh = (r) => r.eq.bands.find((b) => b.f >= 2400 && b.f <= 4300 && b.g < 0);
  assert.ok(harsh(pre) && harsh(comp), 'both should cut the harsh region');
  assert.ok(Math.abs(harsh(pre).g - harsh(comp).g) <= 1.5, `${harsh(pre).g} vs ${harsh(comp).g}`);
});

test('all suggested values are on X32 steps and in range', async () => {
  const eq = await import('../js/eq.js');
  for (const p of [1, 2, 3, 4]) for (const type of ['male', 'female', 'speech', 'backing', 'headset', 'handheld']) {
    const r = suggest(listen(PROFILES[p]).avg, { type, pos: 'pre' });
    assert.ok(Math.abs(eq.snapHpf(r.eq.hpf.f) - r.eq.hpf.f) < 1e-6);
    for (const b of r.eq.bands) {
      assert.ok(Math.abs(eq.snapFreq(b.f) - b.f) < 1e-6, `freq ${b.f}`);
      assert.ok(Math.abs(eq.snapQ(b.q) - b.q) < 1e-6, `q ${b.q}`);
      assert.ok(b.g >= -6 && b.g <= 3 && (b.g * 2) % 1 === 0, `gain ${b.g}`);
      assert.ok(eq.TYPES.includes(b.type));
    }
  }
});
