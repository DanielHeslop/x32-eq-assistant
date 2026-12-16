// Minimal OSC 1.0 encoder/decoder for the X32 (int32, float32, string, blob).
// All OSC numbers are big-endian and every field is padded to 4 bytes.

const enc = new TextEncoder();
const dec = new TextDecoder();

function padLen(n) { return (n + 4) & ~3; } // string + at least one null, rounded up to 4

function writeString(parts, s) {
  const b = enc.encode(s);
  const out = new Uint8Array(padLen(b.length));
  out.set(b);
  parts.push(out);
}

// args: array of numbers (int if Number.isInteger and type not forced), strings, Uint8Array,
// or { type: 'i' | 'f' | 's' | 'b', value } for explicit types.
export function encode(address, args = []) {
  const parts = [];
  writeString(parts, address);
  let tags = ',';
  const data = [];
  for (const a of args) {
    let t, v;
    if (a && typeof a === 'object' && 'type' in a) { t = a.type; v = a.value; }
    else if (typeof a === 'string') { t = 's'; v = a; }
    else if (a instanceof Uint8Array) { t = 'b'; v = a; }
    else if (Number.isInteger(a)) { t = 'i'; v = a; }
    else { t = 'f'; v = a; }
    tags += t;
    if (t === 'i' || t === 'f') {
      const b = new Uint8Array(4);
      const dv = new DataView(b.buffer);
      t === 'i' ? dv.setInt32(0, v, false) : dv.setFloat32(0, v, false);
      data.push(b);
    } else if (t === 's') {
      writeString(data, v);
    } else if (t === 'b') {
      const b = new Uint8Array(4 + ((v.length + 3) & ~3));
      new DataView(b.buffer).setInt32(0, v.length, false);
      b.set(v, 4);
      data.push(b);
    }
  }
  writeString(parts, tags);
  parts.push(...data);
  const total = parts.reduce((n, p) => n + p.length, 0);
  const out = new Uint8Array(total);
  let o = 0;
  for (const p of parts) { out.set(p, o); o += p.length; }
  return out;
}

function readString(buf, o) {
  let end = o;
  while (end < buf.length && buf[end] !== 0) end++;
  return { value: dec.decode(buf.subarray(o, end)), next: o + padLen(end - o) };
}

// Returns { address, args: [{ type, value }] } or null if malformed.
// The X32 sometimes omits the type tag string; that is handled as "no args".
export function decode(bytes) {
  const buf = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  try {
    const a = readString(buf, 0);
    if (!a.value.startsWith('/')) return null;
    const args = [];
    if (a.next >= buf.length || buf[a.next] !== 44 /* ',' */) return { address: a.value, args };
    const t = readString(buf, a.next);
    let o = t.next;
    const dv = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
    for (const tag of t.value.slice(1)) {
      if (tag === 'i') { args.push({ type: 'i', value: dv.getInt32(o, false) }); o += 4; }
      else if (tag === 'f') { args.push({ type: 'f', value: dv.getFloat32(o, false) }); o += 4; }
      else if (tag === 's') { const s = readString(buf, o); args.push({ type: 's', value: s.value }); o = s.next; }
      else if (tag === 'b') {
        const n = dv.getInt32(o, false);
        args.push({ type: 'b', value: buf.slice(o + 4, o + 4 + n) });
        o += 4 + ((n + 3) & ~3);
      } else return { address: a.value, args }; // unknown tag: stop
      if (o > buf.length) return null;
    }
    return { address: a.value, args };
  } catch {
    return null;
  }
}

export function toBase64(u8) {
  let s = '';
  for (let i = 0; i < u8.length; i++) s += String.fromCharCode(u8[i]);
  return btoa(s);
}
export function fromBase64(b64) {
  const s = atob(b64);
  const u8 = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++) u8[i] = s.charCodeAt(i);
  return u8;
}
