// Small DOM helpers shared by the views.

export function h(tag, props = {}, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props || {})) {
    if (v == null || v === false) continue;
    if (k === 'class') el.className = v;
    else if (k === 'html') el.innerHTML = v;
    else if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (k === 'style' && typeof v === 'object') Object.assign(el.style, v);
    else el.setAttribute(k, v === true ? '' : v);
  }
  for (const kid of kids.flat()) {
    if (kid == null || kid === false) continue;
    el.append(kid instanceof Node ? kid : document.createTextNode(String(kid)));
  }
  return el;
}

export const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

let toastTimer = 0;
export function toast(msg, ms = 2200) {
  const t = document.getElementById('toast');
  t.textContent = msg;
  t.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.classList.remove('show'), ms);
}

// Modal text prompt. Resolves to the text, or null if cancelled.
export function askText(title, label, value = '', extra) {
  return new Promise((resolve) => {
    const input = h('input', { type: 'text', value, autocomplete: 'off', enterkeyhint: 'done' });
    const d = h('dialog', { class: 'sheet' },
      h('h2', {}, title),
      h('label', { class: 'lbl' }, label), input,
      extra || null,
      h('div', { class: 'row end', style: { marginTop: '14px' } },
        h('button', { class: 'btn ghost', onclick: () => d.close('') }, 'Cancel'),
        h('button', { class: 'btn primary', onclick: () => d.close('ok') }, 'OK')));
    input.addEventListener('keydown', (e) => { if (e.key === 'Enter') d.close('ok'); });
    d.addEventListener('close', () => {
      const v = input.value.trim();
      d.remove();
      resolve(d.returnValue === 'ok' && v ? v : null);
    });
    document.body.append(d);
    d.showModal();
    input.focus();
    input.select();
  });
}

export function confirmBox(msg, okLabel = 'OK', danger = false) {
  return new Promise((resolve) => {
    const d = h('dialog', { class: 'sheet' },
      h('p', {}, msg),
      h('div', { class: 'row end', style: { marginTop: '14px' } },
        h('button', { class: 'btn ghost', onclick: () => d.close('') }, 'Cancel'),
        h('button', { class: `btn ${danger ? 'danger' : 'primary'}`, onclick: () => d.close('ok') }, okLabel)));
    d.addEventListener('close', () => { d.remove(); resolve(d.returnValue === 'ok'); });
    document.body.append(d);
    d.showModal();
  });
}

// Press-and-hold repeat for − / + buttons.
export function repeatButton(label, onStep, aria) {
  const b = h('button', { type: 'button', 'aria-label': aria || label }, label);
  let t1 = 0, t2 = 0;
  const stop = () => { clearTimeout(t1); clearInterval(t2); };
  b.addEventListener('pointerdown', (e) => {
    e.preventDefault();
    onStep();
    t1 = setTimeout(() => { t2 = setInterval(onStep, 70); }, 380);
  });
  ['pointerup', 'pointerleave', 'pointercancel'].forEach((ev) => b.addEventListener(ev, stop));
  b.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') onStep(); });
  return b;
}

// Encoder control: [−] label/value [+] with an optional slider underneath.
// opts: { label, steps (count of positions - 1), getIndex(), setIndex(i), fmt() }
export function encoder(opts) {
  const v = h('span', { class: 'v' });
  const slider = h('input', { type: 'range', min: 0, max: opts.steps, step: 1, 'aria-label': opts.label });
  const refresh = () => {
    v.textContent = opts.fmt();
    slider.value = opts.getIndex();
  };
  const step = (n) => { opts.setIndex(Math.max(0, Math.min(opts.steps, opts.getIndex() + n))); refresh(); };
  slider.addEventListener('input', () => { opts.setIndex(+slider.value); refresh(); });
  const el = h('div', {},
    h('div', { class: 'enc' },
      repeatButton('−', () => step(-1), `${opts.label} down`),
      h('div', { class: 'val' }, h('span', { class: 'k' }, opts.label), v),
      repeatButton('+', () => step(1), `${opts.label} up`)),
    opts.slider === false ? null : slider);
  refresh();
  return { el, refresh };
}

// Size a canvas for the device pixel ratio. Returns { ctx, w, h, dpr } in CSS pixels.
export function fitCanvas(canvas, cssHeight) {
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  const w = canvas.clientWidth || canvas.parentElement.clientWidth;
  canvas.style.height = cssHeight + 'px';
  canvas.width = Math.round(w * dpr);
  canvas.height = Math.round(cssHeight * dpr);
  const ctx = canvas.getContext('2d', { alpha: false, desynchronized: true });
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  return { ctx, w, h: cssHeight, dpr };
}

export function download(filename, text, type = 'application/json') {
  const url = URL.createObjectURL(new Blob([text], { type }));
  const a = h('a', { href: url, download: filename });
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}
