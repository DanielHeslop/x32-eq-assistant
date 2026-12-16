// All app data lives in this phone's browser storage (localStorage). Nothing is sent anywhere.
import { flatChannel, flatBus } from './eq.js';

const KEY = 'x32eq.v1';
const listeners = new Set();

const uid = () => Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-4);

function defaults() {
  return {
    version: 1,
    buses: ['Mains', 'Wedge 1', 'Wedge 2', 'Wedge 3', 'Wedge 4'].map((name) => ({ id: uid(), name, notches: [] })),
    activeBus: null,
    profiles: [], // { id, name, kind: 'person' | 'bus', mode: 'channel' | 'bus', eq, notes, updated }
    curve: { mode: 'channel', channel: flatChannel(), bus: flatBus(), loadedName: '' },
    settings: { sensitivity: 'medium', rtaView: 'line', rtaSpeed: 'medium' },
  };
}

function load() {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return defaults();
    const d = JSON.parse(raw);
    const base = defaults();
    return { ...base, ...d, curve: { ...base.curve, ...d.curve }, settings: { ...base.settings, ...d.settings } };
  } catch (e) {
    console.warn('Could not read saved data, starting fresh', e);
    return defaults();
  }
}

export const state = load();
if (!state.activeBus || !state.buses.find((b) => b.id === state.activeBus)) state.activeBus = state.buses[0]?.id ?? null;

let saveTimer = 0;
export function save() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => {
    try { localStorage.setItem(KEY, JSON.stringify(state)); }
    catch (e) { alert('Could not save: phone storage is full or blocked.'); }
  }, 150);
  listeners.forEach((fn) => fn());
}
export const onChange = (fn) => listeners.add(fn);

// Ask Chrome not to clear our storage when the phone is low on space.
export function requestPersist() {
  if (navigator.storage?.persist) navigator.storage.persist().catch(() => {});
}

export const clone = (o) => JSON.parse(JSON.stringify(o));
export { uid };

// ---- Buses ----
export const activeBus = () => state.buses.find((b) => b.id === state.activeBus);
export function addBus(name) {
  const b = { id: uid(), name, notches: [] };
  state.buses.push(b);
  state.activeBus = b.id;
  save();
  return b;
}
export function removeBus(id) {
  state.buses = state.buses.filter((b) => b.id !== id);
  if (state.activeBus === id) state.activeBus = state.buses[0]?.id ?? null;
  save();
}

// ---- Profiles ----
export function saveProfile({ id, name, kind, mode, eq, notes = '' }) {
  const existing = id ? state.profiles.find((p) => p.id === id) : state.profiles.find((p) => p.name.toLowerCase() === name.toLowerCase() && p.kind === kind);
  const p = existing || { id: uid() };
  Object.assign(p, { name, kind, mode, eq: clone(eq), notes, updated: Date.now() });
  if (!existing) state.profiles.push(p);
  save();
  return p;
}
export function deleteProfile(id) {
  state.profiles = state.profiles.filter((p) => p.id !== id);
  save();
}

// ---- Backup ----
export function exportJson() {
  return JSON.stringify({ app: 'x32-eq-assistant', exported: new Date().toISOString(), data: state }, null, 2);
}
export function importJson(text) {
  const parsed = JSON.parse(text);
  const d = parsed.data || parsed;
  if (!Array.isArray(d.buses) || !Array.isArray(d.profiles)) throw new Error('This file is not an X32 EQ Assistant backup.');
  Object.keys(state).forEach((k) => delete state[k]);
  Object.assign(state, defaults(), d);
  save();
}
