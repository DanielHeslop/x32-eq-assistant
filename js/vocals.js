import { PRESETS, PROBLEMS, SWEEP_TIP } from './vocal-data.js';
import * as eq from './eq.js';
import { state, saveProfile } from './store.js';
import { h, askText, toast, confirmBox } from './ui.js';
import { loadIntoCurve, addBandToChannel } from './curve.js';

let root, body, segEl, mode = 'presets', presetId = 'male', problemId = null;

export function presetEq(p) {
  return {
    hpf: { on: true, f: eq.snapHpf(p.hpf), slope: 12 },
    bands: p.bands.map(([type, f, g, q]) => ({ on: true, type, f: eq.snapFreq(f), g: eq.suggestGain(g), q: eq.snapQ(q || 2) })),
  };
}

export function problemBand(pr) {
  const [type, f, g, q] = pr.fix;
  return { on: true, type, f: eq.snapFreq(f), g: eq.suggestGain(g), q: eq.snapQ(q || 2) };
}
// Which channel band to use for a fix: low → 1, low-mid → 2, upper-mid → 3, top → 4.
export const bandFor = (f) => (f < 250 ? 1 : f < 1200 ? 2 : f < 5500 ? 3 : 4);

export function init(el) {
  root = el;
  segEl = h('div', { class: 'seg' },
    h('button', { onclick: () => setMode('presets') }, 'Starting points'),
    h('button', { onclick: () => setMode('problems') }, 'Fix a problem'));
  body = h('div');
  root.append(segEl, body);
  render();
}
export function show() { render(); }

function setMode(m) { mode = m; render(); }

function render() {
  segEl.children[0].classList.toggle('on', mode === 'presets');
  segEl.children[1].classList.toggle('on', mode === 'problems');
  body.replaceChildren(...(mode === 'presets' ? renderPresets() : renderProblems()));
}

function goCurve() { window.dispatchEvent(new CustomEvent('go', { detail: 'curve' })); }

function renderPresets() {
  const p = PRESETS.find((x) => x.id === presetId);
  const e = presetEq(p);
  const rows = [h('tr', {}, h('td', {}, 'Low cut'), h('td', {}, h('div', { class: 'num' }, eq.fmtFreq(e.hpf.f)), h('div', { class: 'why' }, 'Removes rumble, handling and stage noise below the voice.')))];
  e.bands.forEach((b, i) => rows.push(h('tr', {},
    h('td', {}, `${i + 1}`),
    h('td', {}, h('div', { class: `num ${b.g < 0 ? 'cut' : b.g > 0 ? 'boost' : ''}`, style: { fontWeight: 700 } }, eq.describeBand(b)), h('div', { class: 'why' }, p.bands[i][4])))));
  return [
    h('div', { class: 'grid2', style: { marginTop: '10px' } }, ...PRESETS.map((x) =>
      h('button', { class: `btn ${x.id === presetId ? 'primary' : ''}`, onclick: () => { presetId = x.id; render(); } }, x.name))),
    h('div', { class: 'card' },
      h('h2', {}, p.name),
      h('p', { class: 'muted' }, p.note),
      h('table', { class: 'eq' }, h('tbody', {}, rows)),
      h('div', { class: 'row', style: { marginTop: '10px' } },
        h('button', { class: 'btn grow', onclick: () => { loadIntoCurve('channel', e, `Preset: ${p.name}`); goCurve(); } }, 'Show on curve'),
        h('button', { class: 'btn primary grow', onclick: () => saveForPerson(p, e) }, 'Save for a person…'))),
    h('p', { class: 'muted small' }, 'Starting points, not answers. Make small moves, and use the EQ on/off button on the desk to compare.'),
  ];
}

async function saveForPerson(p, e) {
  const name = await askText('Save for a person', 'Singer / speaker name', '');
  if (!name) return;
  const exists = state.profiles.find((x) => x.kind === 'person' && x.name.toLowerCase() === name.toLowerCase());
  if (exists && !(await confirmBox(`Replace the saved EQ for “${name}”?`, 'Replace'))) return;
  saveProfile({ name, kind: 'person', mode: 'channel', eq: e, notes: `From ${p.name} preset` });
  toast(`Saved “${name}”. Find it under Saved.`);
}

function renderProblems() {
  const out = [
    h('p', { class: 'muted', style: { marginTop: '10px' } }, 'What does the vocal sound like?'),
    h('div', { class: 'grid2' }, ...PROBLEMS.map((pr) =>
      h('button', { class: `btn ${pr.id === problemId ? 'primary' : ''}`, onclick: () => { problemId = pr.id; render(); } }, pr.name))),
  ];
  const pr = PROBLEMS.find((x) => x.id === problemId);
  if (pr) {
    const b = problemBand(pr);
    const n = bandFor(b.f);
    out.push(h('div', { class: 'card' },
      h('h2', {}, pr.name),
      h('p', {}, h('span', { class: 'muted' }, 'Likely range: '), h('b', {}, `${eq.fmtFreq(pr.range[0])} – ${eq.fmtFreq(pr.range[1])}`)),
      h('p', {}, h('span', { class: 'muted' }, 'Try: '), h('b', { class: b.g < 0 ? 'cut' : 'boost' }, eq.describeBand(b))),
      h('p', { class: 'muted' }, pr.tip),
      h('button', { class: 'btn primary block', onclick: () => { addBandToChannel(b, n); toast(`Put on band ${n} of the channel curve`); goCurve(); } }, `Put on curve (band ${n})`)));
  }
  out.push(h('details', { class: 'help' }, h('summary', {}, 'Find the exact frequency by ear'), h('p', {}, SWEEP_TIP)));
  return out;
}
