import { test } from 'node:test';
import assert from 'node:assert/strict';
import { encode, decode } from '../js/osc.js';
import { X32Client, parseRtaBlob, rtaSourceForChannel, describeRtaSource } from '../js/x32.js';
import { createMock } from './mock-x32.mjs';
import { nodeTransport } from './node-transport.mjs';

test('OSC encode matches the document hex example for /ch/01/eq/1/q 0.4648', () => {
  const hex = Buffer.from(encode('/ch/01/eq/1/q', [{ type: 'f', value: 0.4648 }])).toString('hex');
  assert.equal(hex.slice(0, 32), '2f63682f30312f65712f312f71000000');
  assert.equal(hex.slice(32, 40), '2c660000');
  assert.equal(hex.slice(40), Buffer.from(new Float32Array([0.4648]).buffer).reverse().toString('hex'));
});

test('OSC encode matches the document example /meters ,si /meters/6 16', () => {
  const hex = Buffer.from(encode('/meters', ['/meters/6', 16])).toString('hex');
  assert.equal(hex, '2f6d6574657273002c7369002f6d65746572732f3600000000000010');
});

test('RTA blob parsing follows the document examples', () => {
  // 32-bit value bytes 00 80 00 c0 → shorts 0x8000 (−128 dB) and 0xc000 (−64 dB)
  const blob = new Uint8Array(4 + 200);
  new DataView(blob.buffer).setInt32(0, 50, true);
  blob.set([0x00, 0x80, 0x00, 0xc0, 0x40, 0xe0, 0xff, 0xff], 4);
  const db = parseRtaBlob(blob);
  assert.equal(db[0], -128); assert.equal(db[1], -64);
  assert.equal(db[2], -31.75); assert.ok(Math.abs(db[3] - -0.0039) < 0.001);
});

test('decode round trip with string, int, float, blob', () => {
  const b = new Uint8Array([1, 2, 3]);
  const m = decode(encode('/x', ['hi', 5, { type: 'f', value: 0.5 }, b]));
  assert.deepEqual(m.args.map((a) => a.type), ['s', 'i', 'f', 'b']);
  assert.equal(m.args[0].value, 'hi'); assert.equal(m.args[1].value, 5); assert.equal(m.args[2].value, 0.5);
  assert.deepEqual([...m.args[3].value], [1, 2, 3]);
});

test('client against mock: connect, names, EQ, prefs, RTA stream, one allowed write', async () => {
  const mock = await createMock({ port: 0 });
  const c = new X32Client(nodeTransport());
  try {
    const info = await c.connect('127.0.0.1', mock.port);
    assert.equal(c.state, 'connected');
    assert.equal(info.firmware, '4.06');
    const names = await c.readNames();
    assert.equal(names[0].name, 'Pastor Mike');
    assert.equal(names[1].name, 'Sarah');
    mock.state.eq[2].bands[1] = { type: 2, f: 3000, g: -4.5, q: 4 };
    const eq = await c.readChannelEq(2);
    assert.equal(eq.bands[1].type, 'PEQ');
    assert.ok(Math.abs(eq.bands[1].f - 3000) < 1);
    assert.ok(Math.abs(eq.bands[1].g - -4.5) < 0.01);
    assert.ok(Math.abs(eq.bands[1].q - 4) < 0.01);
    assert.equal(eq.hpf.slope, 12);
    const prefs = await c.readRtaPrefs();
    assert.equal(prefs.source, 0); assert.equal(prefs.pos, 'pre');
    assert.equal(describeRtaSource(rtaSourceForChannel(5)), 'Ch 05');
    const back = await c.setRtaSource(rtaSourceForChannel(1));
    assert.equal(back, 2);
    const frames = [];
    c.startRta((f) => frames.push(f));
    await new Promise((r) => setTimeout(r, 600));
    c.stopRta();
    assert.ok(frames.length >= 6, `got ${frames.length} frames`);
    assert.equal(frames[0].length, 100);
    assert.throws(() => c.send('/ch/01/eq/1/g', [{ type: 'f', value: 0.5 }]), /never writes/);
    assert.deepEqual(mock.state.writes.map((w) => w.address), ['/-prefs/rta/source']);
  } finally {
    await c.disconnect(); mock.close();
  }
});
