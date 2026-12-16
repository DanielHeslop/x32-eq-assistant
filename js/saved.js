import { state, save, deleteProfile, exportJson, importJson } from './store.js';
import * as eq from './eq.js';
import { h, askText, confirmBox, toast, download } from './ui.js';
import { loadIntoCurve } from './curve.js';

let root, listBox, search;

export function init(el) {
  root = el;
  search = h('input', { type: 'search', placeholder: 'Search names…', oninput: render });
  listBox = h('div');
  const file = h('input', { type: 'file', accept: '.json,application/json', style: { display: 'none' }, onchange: onImport });
  root.append(
    h('h2', {}, 'Saved EQs'),
    h('p', { class: 'muted small' }, 'Save from the Curve tab, a vocal preset, or a bus on the Ring-out tab. Everything stays on this phone.'),
    search,
    listBox,
    h('div', { class: 'card' },
      h('h3', {}, 'Backup'),
      h('p', { class: 'muted small' }, 'Clearing Chrome\'s data or changing phone deletes your saves. Export a backup file now and then (e.g. to Google Drive).'),
      h('div', { class: 'row' },
        h('button', { class: 'btn grow', onclick: onExport }, 'Export backup'),
        h('button', { class: 'btn grow', onclick: () => file.click() }, 'Import backup')),
      file),
  );
}

export function show() { render(); }

function summary(p) {
  const e = p.eq;
  const parts = [];
  if (e.hpf?.on) parts.push(`LC ${eq.fmtFreq(e.hpf.f)}`);
  const active = e.bands.filter((b) => b.on && (!eq.usesGain(b.type) || b.g !== 0));
  parts.push(active.length ? active.map((b) => `${eq.fmtFreqShort(b.f)}${eq.usesGain(b.type) ? ` ${b.g > 0 ? '+' : ''}${b.g}` : ` ${b.type}`}`).join(' · ') : 'flat');
  return parts.join(' · ');
}

function group(title, items) {
  if (!items.length) return null;
  return h('div', { class: 'card' },
    h('h3', {}, title),
    ...items.map((p) => h('div', { class: 'list-item' },
      h('div', { class: 'main' },
        h('div', { class: 'title' }, p.name),
        h('div', { class: 'sub' }, summary(p)),
        h('div', { class: 'sub' }, `Updated ${new Date(p.updated).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' })}${p.notes ? ' · ' + p.notes : ''}`)),
      h('button', { class: 'btn sm primary', onclick: () => {
        loadIntoCurve(p.mode, p.eq, p.name);
        window.dispatchEvent(new CustomEvent('go', { detail: 'curve' }));
      } }, 'Load'),
      h('button', { class: 'btn sm', 'aria-label': `More options for ${p.name}`, onclick: () => more(p) }, '⋯'))));
}

function render() {
  const q = search.value.trim().toLowerCase();
  const list = state.profiles
    .filter((p) => !q || p.name.toLowerCase().includes(q))
    .sort((a, b) => a.name.localeCompare(b.name));
  const people = list.filter((p) => p.kind === 'person');
  const buses = list.filter((p) => p.kind === 'bus');
  listBox.replaceChildren(
    ...(people.length || buses.length
      ? [group('Singers & speakers', people), group('Buses & mains', buses)].filter(Boolean)
      : [h('div', { class: 'card empty' }, q ? 'Nothing matches.' : 'Nothing saved yet.')]));
}

async function more(p) {
  const del = h('button', { class: 'btn danger block', style: { marginTop: '12px' }, onclick: async (e) => {
    e.target.closest('dialog').close('');
    if (await confirmBox(`Delete “${p.name}”?`, 'Delete', true)) { deleteProfile(p.id); render(); toast('Deleted'); }
  } }, 'Delete');
  const name = await askText('Rename', 'Name', p.name, del);
  if (!name || name === p.name) return;
  p.name = name; p.updated = Date.now(); save(); render();
}

function onExport() {
  const d = new Date().toISOString().slice(0, 10);
  download(`x32-eq-backup-${d}.json`, exportJson());
  toast('Backup saved to Downloads');
}

async function onImport(e) {
  const f = e.target.files[0];
  e.target.value = '';
  if (!f) return;
  if (!(await confirmBox('Importing replaces everything saved on this phone (people, buses, notches). Continue?', 'Replace', true))) return;
  try {
    importJson(await f.text());
    render();
    toast('Backup restored');
  } catch (err) {
    alert(err.message || 'Could not read that file.');
  }
}
