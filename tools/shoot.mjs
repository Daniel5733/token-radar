// Screenshots of the built page, through headless Chrome's DevTools protocol (Node 22+, no packages).
//   node tools/shoot.mjs <built output dir> [chrome path]
// Renders <out>/dashboard/index.html at three routes and writes screenshots/1-board.jpg, 2-detail.jpg and
// 3-filtered.jpg, picking the JPEG quality that lands each file between 300 and 350 KB.
import { spawn } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync, existsSync, readdirSync, unlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const out = resolve(process.argv[2] ?? 'out');
const chrome = process.argv[3] ?? 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const page = pathToFileURL(join(out, 'dashboard', 'index.html')).href;
const SHOTS = [
  { file: "1-board.jpg", hash: "#/board", w: 1440, h: 1080 },
  { file: "2-detail.jpg", hash: "#/p/gauntlet", w: 1440, h: 1000 },
  { file: "3-filtered.jpg", hash: "#/board?v=Farm%2CMarginal&sort=farm&dir=desc&share=15", w: 1440, h: 1080 },
];
const DIR = process.argv[4] ?? "screenshots";
const LO = 300 * 1024, HI = 350 * 1024;

const profile = mkdtempSync(join(tmpdir(), 'radar-shot-'));
const proc = spawn(chrome, ['--headless=new', '--remote-debugging-port=0', `--user-data-dir=${profile}`, '--hide-scrollbars', '--force-color-profile=srgb', '--no-first-run', 'about:blank'], { stdio: 'ignore' });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

let port = null;
for (let i = 0; i < 100 && port === null; i++) {
  await sleep(100);
  const f = join(profile, 'DevToolsActivePort');
  if (existsSync(f)) port = readFileSync(f, 'utf8').split('\n')[0].trim() || null;
}
if (!port) throw new Error('Chrome did not open a DevTools port');
const targets = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json();
const ws = new WebSocket(targets.find((t) => t.type === 'page').webSocketDebuggerUrl);
await new Promise((r) => ws.addEventListener('open', r, { once: true }));
let seq = 0;
const waiting = new Map();
ws.addEventListener('message', (e) => {
  const m = JSON.parse(e.data);
  if (m.id && waiting.has(m.id)) { waiting.get(m.id)(m); waiting.delete(m.id); }
  if (m.method === 'Runtime.exceptionThrown') console.error('page error:', m.params.exceptionDetails.exception?.description ?? m.params.exceptionDetails.text);
});
const send = (method, params = {}) => new Promise((res, rej) => {
  const id = ++seq;
  waiting.set(id, (m) => (m.error ? rej(new Error(`${method}: ${m.error.message}`)) : res(m.result)));
  ws.send(JSON.stringify({ id, method, params }));
});

await send('Runtime.enable');
for (const f of readdirSync(DIR)) if (!f.startsWith('.')) unlinkSync(join(DIR, f));
for (const s of SHOTS) {
  await send('Emulation.setDeviceMetricsOverride', { width: s.w, height: s.h, deviceScaleFactor: 1, mobile: false });
  await send('Page.navigate', { url: 'about:blank' });
  await send('Page.navigate', { url: page + s.hash });
  await sleep(2500);
  const errs = await send('Runtime.evaluate', { expression: 'document.querySelector("#app").innerText.slice(0,80)', returnByValue: true });
  let lo = 30, hi = 100, best = null;
  while (lo <= hi) {
    const q = Math.floor((lo + hi) / 2);
    const { data } = await send('Page.captureScreenshot', { format: 'jpeg', quality: q, captureBeyondViewport: false });
    const buf = Buffer.from(data, 'base64');
    if (buf.length > HI) hi = q - 1;
    else { best = { q, buf }; if (buf.length >= LO) break; lo = q + 1; }
  }
  if (!best || best.buf.length < LO) { const png = Buffer.from((await send("Page.captureScreenshot", { format: "png" })).data, "base64"); console.log(`${s.file}: jpeg best ${best?.buf.length}, png ${png.length}`); writeFileSync(join(DIR, s.file.replace(".jpg", ".png")), png); continue; }
  writeFileSync(join(DIR, s.file), best.buf);
  console.log(`${s.file}: ${s.w}x${s.h} q${best.q} ${(best.buf.length / 1024).toFixed(1)} KB :: ${errs.result.value.replace(/\n/g, ' | ')}`);
}
ws.close();
proc.kill();
await sleep(500);
try { rmSync(profile, { recursive: true, force: true }); } catch {}
