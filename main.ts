// Token radar, token-radar-01 entry. Node 22, standard library only, no network, deterministic.
//
//   /input/snapshot.json  ->  /output/board.json      the ranked board the gate reads
//                             /output/data.js         the page's dataset (window.RADAR), beside dashboard/
//                             /output/dashboard/      the static page, copied from this repository
//                             /output/screenshots/    the three screenshots, copied from this repository
//                             /output/dossier.json    written last by the vendored buildDossier
//
// Local runs: MAKEFUN_OUTPUT_DIR=out node main.ts --input ../kit/token-radar-01-kit/input/snapshot.json
// (--input takes a snapshot file or a directory holding snapshot.json; --output overrides the output dir.)

import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { boardIssue, buildRadar } from './lib/radar.ts';
import { parseSnapshot } from './lib/snapshot.ts';
import { buildDossier } from './vendor/makefun-board.ts';

const ROOT = fileURLToPath(new URL('.', import.meta.url));

function arg(name: string): string | undefined {
  const i = process.argv.indexOf(`--${name}`);
  if (i >= 0 && i + 1 < process.argv.length) return process.argv[i + 1];
  const eq = process.argv.find((a) => a.startsWith(`--${name}=`));
  return eq?.slice(name.length + 3);
}

function die(msg: string): never {
  process.stderr.write(`token radar: ${msg}\n`);
  process.exit(1);
}

const inArg = arg('input') ?? '/input';
const inputFile = inArg.endsWith('.json') ? inArg : join(inArg, 'snapshot.json');
if (!existsSync(inputFile)) die(`no snapshot at ${inputFile}`);
const out = arg('output') ?? process.env.MAKEFUN_OUTPUT_DIR ?? '/output';

const snapshot = parseSnapshot(readFileSync(inputFile, 'utf8'));
const { board, rows, data } = buildRadar(snapshot);
const issue = boardIssue(rows, snapshot);
if (issue !== null) die(`the gate would refuse this board: ${issue}`);

/** Copy a directory's plain files (no dot-names, no subdirectories) into `to`, replacing what was there. */
function mirror(from: string, to: string): string[] {
  rmSync(to, { recursive: true, force: true });
  mkdirSync(to, { recursive: true });
  const names = readdirSync(from)
    .filter((n) => !n.startsWith('.') && statSync(join(from, n)).isFile())
    .sort();
  for (const n of names) copyFileSync(join(from, n), join(to, n));
  return names;
}

mkdirSync(out, { recursive: true });
writeFileSync(join(out, 'board.json'), `${JSON.stringify(board, null, 1)}\n`);
writeFileSync(join(out, 'data.js'), `window.RADAR=${JSON.stringify(data)};\n`);
mirror(join(ROOT, 'dashboard'), join(out, 'dashboard'));
const shots = mirror(join(ROOT, 'screenshots'), join(out, 'screenshots'));
if (shots.length < 3 || shots.length > 4) die(`screenshots/ holds ${shots.length} images; the gate takes 3 or 4`);

writeFileSync(
  join(out, 'dossier.json'),
  buildDossier(out, { text_max_bytes: 65_536, screenshots: { max: 4, max_bytes: 524_288 }, dashboard: { max_files: 400, max_bytes: 4_194_304 } }),
);

const g = board.accounting as Record<string, number>;
process.stdout.write(
  `token radar: ${snapshot.protocols.length} protocols -> ${rows.length} ranked (${g.watchlist} watchlist, ${g.early} below the floor, ${g.offlist} off the list at the floor), ` +
    `${g.priced} priced comparables, ${g.unpriced} token without mcap, ${g.excluded} set aside; #1 ${rows[0]!.name} at $${rows[0]!.implied_value_usd.toLocaleString('en-US')}; checksum ${board.checksum}\n`,
);
