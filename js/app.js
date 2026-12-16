import { audio } from './audio.js';
import { toast } from './ui.js';
import { requestPersist } from './store.js';
import * as rta from './rta.js';
import * as ring from './ring.js';
import * as vocals from './vocals.js';
import * as curve from './curve.js';
import * as saved from './saved.js';
import * as desk from './desk.js';

const views = { rta, ring, vocals, curve, desk, saved };
let current = 'rta';

for (const [name, mod] of Object.entries(views)) mod.init(document.getElementById(`view-${name}`));

function go(name) {
  if (!views[name] || name === current) return;
  views[current].hide?.();
  document.getElementById(`view-${current}`).hidden = true;
  current = name;
  document.getElementById(`view-${name}`).hidden = false;
  document.querySelectorAll('.tabs button').forEach((b) => b.classList.toggle('on', b.dataset.view === name));
  window.scrollTo(0, 0);
  views[name].show?.();
  history.replaceState(null, '', `#${name}`);
}
document.querySelectorAll('.tabs button').forEach((b) => b.addEventListener('click', () => go(b.dataset.view)));
window.addEventListener('go', (e) => go(e.detail));

// ---- Mic button ----
const micBtn = document.getElementById('micBtn');
const micInfo = document.getElementById('micInfo');
const micDialog = document.getElementById('micDialog');

async function micGranted() {
  try { return (await navigator.permissions.query({ name: 'microphone' })).state === 'granted'; }
  catch { return false; }
}

async function startMic() {
  try {
    micInfo.textContent = 'Starting…';
    await audio.start();
  } catch (e) {
    micInfo.textContent = '';
    alert(e.message || String(e));
  }
}

micBtn.addEventListener('click', async () => {
  if (audio.running) { audio.stop(); return; }
  if (await micGranted()) startMic();
  else micDialog.showModal();
});
document.getElementById('micAllow').addEventListener('click', () => { micDialog.close(); startMic(); });

audio.onChange(() => {
  micBtn.setAttribute('aria-pressed', String(audio.running));
  micBtn.querySelector('.label').textContent = audio.running ? 'Stop' : 'Mic';
  if (!audio.running) { micInfo.textContent = ''; return; }
  const sr = `${Math.round(audio.sampleRate / 100) / 10}k`;
  micInfo.textContent = audio.processingOff() ? `${sr} · raw ✓` : `${sr} · ⚠ processed`;
  if (!audio.processingOff()) toast('This phone kept some voice processing on. Levels may pump.', 4000);
});

// ---- Start ----
requestPersist();
const start = location.hash.slice(1);
if (views[start] && start !== current) go(start); else views[current].show?.();

// No service worker inside the Android app: its files ship with the APK, and a cache would serve old ones after an update.
const isNativeApp = !!window.Capacitor?.isNativePlatform?.();
if (!isNativeApp && 'serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost')) {
  navigator.serviceWorker.register('sw.js').then((reg) => {
    reg.addEventListener('updatefound', () => {
      const w = reg.installing;
      w?.addEventListener('statechange', () => {
        if (w.state === 'installed' && navigator.serviceWorker.controller) toast('Update ready — close and reopen the app to use it.', 5000);
      });
    });
  }).catch(() => {});
}
