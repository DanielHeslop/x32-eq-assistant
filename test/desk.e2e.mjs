// End-to-end test of the Desk tab in Chromium against the mock X32.
// The page's UDP is relayed through this script (browsers can't send UDP themselves).
// Usage: start a static server on :8765 in the repo root, then: node test/desk.e2e.mjs [shotsDir]
import dgram from 'node:dgram';
import { createRequire } from 'node:module';
import { createMock } from './mock-x32.mjs';

const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
const shots = process.argv[2] || '.';
const assert = (c, m) => { if (!c) { throw new Error('ASSERT: ' + m); } console.log('  ✓', m); };

const mock = await createMock({ port: 0 });
const browser = await chromium.launch();
const ctx = await browser.newContext({ viewport: { width: 360, height: 780 }, isMobile: true, hasTouch: true, deviceScaleFactor: 1 });
const page = await ctx.newPage();
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
page.on('dialog', (d) => { errors.push('alert: ' + d.message()); d.dismiss(); });

let sock = null;
await page.exposeFunction('__udpOpen', () => new Promise((r) => {
  sock = dgram.createSocket('udp4');
  sock.on('message', (b) => page.evaluate((a) => window.__udpRecv?.(a), [...b]).catch(() => {}));
  sock.bind(0, '127.0.0.1', () => r({ boundToWifi: true }));
}));
await page.exposeFunction('__udpSend', (arr) => sock?.send(Buffer.from(arr), mock.port, '127.0.0.1'));
await page.exposeFunction('__udpClose', () => { sock?.close(); sock = null; });
await page.addInitScript(() => {
  window.__x32TestTransport = {
    kind: 'test',
    open: (h, p) => window.__udpOpen(h, p),
    send: (b) => window.__udpSend(Array.from(b)),
    close: () => window.__udpClose(),
    onPacket(fn) { window.__udpRecv = (arr) => fn(new Uint8Array(arr)); },
  };
});

try {
  await page.goto('http://localhost:8765/#desk');
  await page.screenshot({ path: `${shots}/desk-1-connect.png`, fullPage: true });

  await page.fill('input[aria-label="Desk IP address"]', '127.0.0.1');
  await page.click('#view-desk button:text-is("Connect")');
  await page.waitForFunction(() => document.querySelector('select[aria-label="Vocal channel"] option')?.textContent.includes('·'), null, { timeout: 20000 });
  const opt = await page.locator('select[aria-label="Vocal channel"] option').first().textContent();
  assert(opt.includes('Pastor Mike'), `channel names read from desk (${opt})`);
  assert((await page.textContent('#view-desk')).includes('firmware 4.06'), 'desk info shown');

  await page.click('#view-desk button:text-is("Speech / preaching")');
  await page.click('#view-desk button:has-text("Point desk RTA at")');
  assert((await page.textContent('dialog[open]')).includes('changes the X32\'s RTA source'), 'asks before changing RTA source');
  await page.click('dialog[open] button:text-is("Change RTA source")');
  await page.waitForSelector('text=on this channel');
  assert(mock.state.prefs.source === 2, 'desk RTA source set to Ch01 (value 2)');

  await page.click('#view-desk button:text-is("20 s")');
  await page.waitForTimeout(800);
  await page.screenshot({ path: `${shots}/desk-2-live.png`, fullPage: true });
  await page.click('#view-desk button:text-is("Start listening")');
  await page.waitForTimeout(5000);
  await page.screenshot({ path: `${shots}/desk-3-listening.png`, fullPage: true });
  await page.waitForSelector('text=Suggestion for', { timeout: 30000 });
  await page.waitForTimeout(400);
  await page.screenshot({ path: `${shots}/desk-4-result.png`, fullPage: true });
  const res = await page.textContent('#view-desk');
  assert(res.includes('Starting point, not a verdict'), 'warning shown');
  assert(res.includes('raw mic sound'), 'pre-EQ RTA reported as raw mic sound');
  assert(/PEQ 2\d\d Hz\s+−/.test(res), 'suggests a low-mid cut for the muddy pastor');

  // Post-EQ: switch the desk to post, put a cut on the channel, listen again.
  mock.state.prefs.pos = 1;
  mock.state.eq[1].bands[0] = { type: 2, f: 220, g: -6, q: 1 };
  await page.click('#view-desk button:text-is("Re-read desk settings")');
  await page.click('#view-desk button:text-is("Start listening")');
  await page.waitForSelector('text=current EQ taken out', { timeout: 30000 });
  const res2 = await page.textContent('#view-desk');
  assert(/Now: PEQ 2\d\d Hz\s+−6\.0 dB/.test(res2), 'shows the current desk EQ next to the suggestion');
  assert(/PEQ 2\d\d Hz\s+−/.test(res2), 'still suggests the low-mid cut (existing EQ not double-counted)');

  page.removeAllListeners('dialog');
  page.on('dialog', (d) => d.accept());
  await page.click('#view-desk button:text-is("Save for singer…")');
  await page.fill('dialog[open] input', 'Pastor Mike');
  await page.click('dialog[open] button:text-is("OK")');
  await page.waitForTimeout(400);
  const saved = await page.evaluate(() => JSON.parse(localStorage.getItem('x32eq.v1')).profiles.map((p) => p.name + ' | ' + p.notes));
  assert(saved.some((s) => s.startsWith('Pastor Mike | Desk Listen')), 'result saved per singer');

  await page.click('#view-desk button:has-text("Disconnect")');
  await page.click('dialog[open] button:text-is("Restore")');
  await page.waitForSelector('button:text-is("Connect")');
  assert(mock.state.prefs.source === 0, 'previous RTA source restored');
  const writes = [...new Set(mock.state.writes.map((w) => w.address))];
  assert(writes.length === 1 && writes[0] === '/-prefs/rta/source', `only the RTA source was ever written (${writes})`);
  assert(errors.filter((e) => !e.startsWith('alert')).length === 0, 'no page errors ' + errors.join(' | '));
  console.log('PASS');
} catch (e) {
  console.log('FAIL', e.message, '\n', errors.join('\n'));
  await page.screenshot({ path: `${shots}/desk-fail.png`, fullPage: true });
  process.exitCode = 1;
} finally {
  await browser.close();
  mock.close();
  sock?.close();
  process.exit();
}
