// Checks a built output directory against the gate's seven rows, plus this entry's own budgets.
//   node tools/check.ts <out dir> <snapshot.json>
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { buildDossier } from '../vendor/makefun-board.ts';

const out = process.argv[2] ?? 'out';
const snap = JSON.parse(readFileSync(process.argv[3] ?? '../kit/token-radar-01-kit/input/snapshot.json', 'utf8'));
const results: [string, boolean, string][] = [];
const row = (name: string, ok: boolean, detail: string): void => void results.push([name, ok, detail]);
const NAME = /^[A-Za-z0-9_][A-Za-z0-9._-]{0,127}$/;

// dashboard_files
{
  const dir = join(out, 'dashboard');
  const files: string[] = [];
  const walk = (d: string, rel: string): void => {
    for (const n of readdirSync(d)) {
      const p = join(d, n);
      if (statSync(p).isDirectory()) { if (n.startsWith('.')) throw new Error(`dot directory ${rel}${n}`); walk(p, `${rel}${n}/`); }
      else files.push(`${rel}${n}`);
    }
  };
  walk(dir, '');
  const bytes = files.reduce((s, f) => s + statSync(join(dir, f)).size, 0);
  const bad = files.find((f) => !NAME.test(f.split('/').pop()!));
  const net = files.find((f) => /https?:\/\//i.test(readFileSync(join(dir, f), 'utf8')));
  const ok = files.includes('index.html') && files.some((f) => f.endsWith('.css')) && files.some((f) => f.endsWith('.js')) && files.length <= 400 && bytes <= 4 * 1024 * 1024 && !bad && !net;
  row('dashboard_files', ok, `${files.length} files, ${bytes} bytes${bad ? `, bad name ${bad}` : ''}${net ? `, URL in ${net}` : ''}`);
  row('own: dashboard source < 64 KB', bytes < 64 * 1024, `${bytes} bytes`);
}

// board_file, sorted_by_value, coverage, farm_steps
{
  const raw = readFileSync(join(out, 'board.json'));
  const doc = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(raw));
  const rows: any[] = Array.isArray(doc) ? doc : doc.rows;
  const known = new Set(snap.protocols.map((p: any) => p.slug));
  const invented = rows.filter((r) => !known.has(r.slug)).map((r) => r.slug);
  const dup = rows.length !== new Set(rows.map((r) => r.slug)).size;
  const fieldBad = rows.find((r) => typeof r.slug !== 'string' || /\s/.test(r.slug) || r.slug.length > 128 || typeof r.name !== 'string' || !r.name || !Number.isInteger(r.rank) || r.rank < 1 ||
    !Number.isInteger(r.implied_value_usd) || r.implied_value_usd < 1 || r.implied_value_usd > 1e14 || !Array.isArray(r.farm_steps));
  const vals = new Set(rows.map((r) => r.implied_value_usd));
  row('board_file', rows.length >= 100 && rows.length <= 4000 && raw.length <= 8 * 1024 * 1024 && !invented.length && !dup && !fieldBad && vals.size > 1,
    `${rows.length} rows, ${raw.length} bytes${invented.length ? `, invented ${invented.slice(0, 3)}` : ''}${fieldBad ? `, bad row ${fieldBad.slug}` : ''}`);
  const byRank = [...rows].sort((a, b) => a.rank - b.rank);
  const ranksOk = byRank.every((r, i) => r.rank === i + 1);
  const monotone = byRank.every((r, i) => i === 0 || r.implied_value_usd <= byRank[i - 1].implied_value_usd);
  row('sorted_by_value', ranksOk && monotone && vals.size > 1, `ranks 1..${rows.length}: ${ranksOk}, never rising: ${monotone}, distinct values ${vals.size}`);
  const have = new Set(rows.map((r) => r.slug));
  const missing = snap.watchlist.filter((w: string) => !have.has(w));
  row('coverage', missing.length === 0, `${snap.watchlist.length - missing.length}/${snap.watchlist.length}${missing.length ? ` missing ${missing}` : ''}`);
  const stepBad = rows.find((r) => r.farm_steps.length < 3 || r.farm_steps.length > 12 || r.farm_steps.some((s: unknown) => typeof s !== 'string' || s.trim().length < 20 || s.trim().length > 600));
  const lens = rows.flatMap((r) => r.farm_steps.map((s: string) => s.trim().length));
  row('farm_steps', !stepBad, `${stepBad ? `bad ${stepBad.slug}; ` : ''}steps per row ${Math.min(...rows.map((r) => r.farm_steps.length))}..${Math.max(...rows.map((r) => r.farm_steps.length))}, chars ${Math.min(...lens)}..${Math.max(...lens)}`);
}

// screenshots
{
  const dir = join(out, 'screenshots');
  const names = readdirSync(dir).filter((n) => !n.startsWith('.'));
  const notes: string[] = [];
  let ok = names.length >= 3 && names.length <= 4;
  for (const n of names) {
    const b = readFileSync(join(dir, n));
    let w = 0, h = 0;
    if (b[0] === 0x89 && b.toString('latin1', 1, 4) === 'PNG') { w = b.readUInt32BE(16); h = b.readUInt32BE(20); }
    else if (b[0] === 0xff && b[1] === 0xd8) {
      for (let i = 2; i < b.length;) {
        const m = b[i + 1]!; const len = b.readUInt16BE(i + 2);
        if (m >= 0xc0 && m <= 0xcf && m !== 0xc4 && m !== 0xc8 && m !== 0xcc) { h = b.readUInt16BE(i + 5); w = b.readUInt16BE(i + 7); break; }
        i += 2 + len;
      }
      if (!(b[b.length - 2] === 0xff && b[b.length - 1] === 0xd9)) ok = false;
    } else ok = false;
    const kb = b.length / 1024;
    const good = NAME.test(n) && b.length <= 512 * 1024 && Math.max(w, h) <= 1440 && Math.min(w, h) >= 800;
    const own = kb >= 300 && kb <= 350;
    ok &&= good && own;
    notes.push(`${n} ${w}x${h} ${kb.toFixed(1)}KB${good ? '' : ' GATE-FAIL'}${own ? '' : ' OUT-OF-300-350'}`);
  }
  row('screenshots', ok, notes.join('; '));
}

// dossier_matches
{
  const want = Buffer.from(buildDossier(out, { text_max_bytes: 65536, screenshots: { max: 4, max_bytes: 524288 }, dashboard: { max_files: 400, max_bytes: 4194304 } }));
  const have = readFileSync(join(out, 'dossier.json'));
  const text: string = JSON.parse(have.toString('utf8')).text;
  row('dossier_matches', want.equals(have) && have.length <= 1.5 * 1024 * 1024, `${have.length} bytes, text ${Buffer.byteLength(text)} bytes`);
  row('own: dossier text not cut', !text.includes('[Cut at'), text.includes('[Cut at') ? 'CUT' : 'whole');
}

let fail = 0;
for (const [n, ok, d] of results) { if (!ok) fail++; console.log(`${ok ? 'PASS' : 'FAIL'}  ${n.padEnd(30)} ${d}`); }
process.exit(fail ? 1 : 0);
