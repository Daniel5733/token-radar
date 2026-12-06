// Token Radar's page. It reads window.RADAR (../data.js, written by main.ts) and runs window.RadarModel
// (model.js, the same code main.ts ran). On load it refits everything from the snapshot rows in data.js
// (term selection, held-out tests, bootstrap) and checks the board against that refit: every implied
// value to the dollar, every rank range, the order, the watchlist, the accounting and the checksum.
// No network, no protocol named in any rule.
(function () {
'use strict';
const R = window.RADAR, RM = window.RadarModel, app = document.getElementById('app');
if (!R || !RM) return;
const t0 = performance.now();
const FIT = RM.fitRadar(R.snapshot, { boot: 200 });
const FIT_MS = Math.round(performance.now() - t0);
const N = R.rows.length, P = R.snapshot.protocols.length, BY = {}, FBY = {};
R.rows.forEach((r) => { BY[r.slug] = r; });
FIT.rows.forEach((f) => { FBY[f.slug] = f; });
const A = Object.assign({}, RM.ASSUME);

// ---------------------------------------------------------------- formatting and a tiny DOM builder
function usd(n) {
  const a = Math.abs(n), s = n < 0 ? '−$' : '$';
  if (a >= 1e9) return s + (a / 1e9).toFixed(2) + 'B';
  if (a >= 1e6) return s + (a / 1e6).toFixed(a >= 1e8 ? 0 : 1) + 'M';
  if (a >= 1e4) return s + Math.round(a / 1e3) + 'K';
  return s + (a >= 100 ? Math.round(a).toLocaleString('en-US') : a.toFixed(a >= 10 ? 0 : 2));
}
const pct = (n, d) => (n === null ? 'n/a' : (n > 0 ? '+' : '') + n.toFixed(d ?? 1) + '%');
const pc = (x, d) => (x * 100).toFixed(d ?? 0) + '%';
const age = (d) => (d === null ? 'unlisted' : d >= 365 ? (d / 365).toFixed(1) + 'y' : d + 'd');
const mult = (x) => '×' + (x < 0.1 ? x.toFixed(3) : x.toFixed(2));
const f3 = (x) => x.toFixed(3).replace(/^0/, '');
const sgn = (x) => (x >= 0 ? '+' : '−') + Math.abs(x * 100).toFixed(1) + '%';
function h(sel, attrs, ...kids) {
  const [tag, ...cls] = sel.split('.'), el = document.createElement(tag || 'div');
  if (cls.length) el.className = cls.join(' ');
  if (attrs && (typeof attrs !== 'object' || attrs.nodeType || Array.isArray(attrs))) { kids.unshift(attrs); attrs = null; }
  for (const k in attrs || {}) {
    const v = attrs[k];
    if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (v !== null && v !== undefined && v !== false) el.setAttribute(k, v === true ? '' : v);
  }
  kids.flat(9).forEach((c) => { if (c !== null && c !== undefined && c !== false) el.append(typeof c === 'object' ? c : String(c)); });
  return el;
}
const delta = (n) => h('span.' + (n === null ? 'mute' : n >= 0 ? 'up' : 'down'), pct(n));
const GROUP = {
  watchlist: ['Ranked · watchlist', '$50M+ TVL, records no token'],
  early: ['Ranked · below the floor', 'records no token, under $50M'],
  offlist: ['Ranked · off the list at the floor', '$50M+, records no token, left off by the house parent test (not in the snapshot)'],
  priced: ['Token trades · comparable', 'prices the multiple, never ranked'],
  unpriced: ['Token, no usable mcap', 'token id or ticker, no market cap'],
  excluded: ['Set aside', 'bridge, liquid staking, exchange, versioned or wrapped'],
};

// ---------------------------------------------------------------- the checks the page runs on the board
const same = FIT.rows.filter((f, i) => { const r = R.rows[i]; return r && r.slug === f.slug && r.implied_value_usd === f.implied && r.rank_range[0] === f.rank_lo && r.rank_range[1] === f.rank_hi; }).length;
const ordered = R.rows.every((r, i) => r.rank === i + 1 && (!i || r.implied_value_usd <= R.rows[i - 1].implied_value_usd));
const wl = R.snapshot.watchlist, wlIn = wl.filter((s) => BY[s]).length;
const gsum = RM.GROUPS.reduce((n, g) => n + FIT.groups[g], 0);
const total = R.rows.reduce((n, r) => n + r.implied_value_usd, 0);
const ck = RM.boardChecksum(R.rows), ckFit = RM.boardChecksum(FIT.rows.map((f) => ({ rank: f.rank, slug: f.slug, implied_value_usd: f.implied })));
const CHECKS = [
  [same === N, 'Refit here = board.json', same + '/' + N + ' values and rank ranges'],
  [ordered, 'Ranks 1..' + N, 'value never rises'],
  [wlIn === wl.length, 'Watchlist covered', wlIn + '/' + wl.length],
  [gsum === P && RM.GROUPS.every((g) => FIT.groups[g] === R.accounting[g]), 'Groups add up', gsum + ' = ' + P],
  [ck === R.checksum && ckFit === ck, 'Checksum', ck],
  [total === R.total_implied_usd, 'Total implied', usd(total)],
  [!FIT.multiple.kept.includes('placebo') && !FIT.odds.kept.includes('placebo'), 'Placebo rejected', 'both models'],
];
const ALL_OK = CHECKS.every((c) => c[0]);

// ---------------------------------------------------------------- routing: #/board?..., #/p/<slug>, #/tests, #/accounting
function parseHash() {
  const raw = location.hash.replace(/^#\/?/, ''), q = raw.indexOf('?'), path = (q < 0 ? raw : raw.slice(0, q)).split('/'), p = {};
  if (q >= 0) raw.slice(q + 1).split('&').forEach((kv) => { const i = kv.indexOf('='); if (i > 0) p[kv.slice(0, i)] = decodeURIComponent(kv.slice(i + 1)); });
  return { view: path[0] || 'board', arg: path[1] ? decodeURIComponent(path[1]) : null, p };
}
const DEF = { q: '', fam: '', grp: '', v: '', min: '', sort: 'rank', dir: 'asc' };
let last = '#/board';
const econ = (r) => RM.farmEconomics(r, r.plan, A);

// The assumptions the farm verdicts rest on (defaults: the ones board.json was written with), as sliders
// and as hash parameters: [key, label, min, max, step, scale to the slider's unit, unit].
const SL = [['share', 'Airdrop share to depositors', 1, 30, 1, 100, '%'], ['horizon', 'Horizon', 30, 360, 15, 1, ' days'], ['hourly', 'Your hour is worth', 0, 100, 5, 1, '$']];
const unitOf = (s) => Math.round(A[s[0]] * s[5]);
const showOf = (s) => (s[6] === '$' ? '$' + unitOf(s) : unitOf(s) + s[6]);
function readAssume(p) { SL.forEach((s) => { const v = +p[s[0]]; if (v >= s[2] && v <= s[3]) A[s[0]] = v / s[5]; }); }
function sliders(onCommit) {
  return h('div.sliders', SL.map((s) => {
    const out = h('b', showOf(s)), inp = h('input', { type: 'range', min: s[2], max: s[3], step: s[4], value: unitOf(s), 'aria-label': s[1] });
    inp.addEventListener('input', () => { A[s[0]] = inp.value / s[5]; out.textContent = showOf(s); });
    inp.addEventListener('change', onCommit);
    return h('label.sl', h('span', s[1], out), inp);
  }), h('button.reset', { type: 'button', onclick: () => { Object.assign(A, RM.ASSUME); onCommit(); } }, 'Defaults'));
}

// ---------------------------------------------------------------- the board
const COLS = [
  { k: 'rank', t: '#', get: (r) => r.rank, dir: 'asc' },
  { k: 'name', t: 'Protocol', get: (r) => r.name.toLowerCase(), dir: 'asc' },
  { k: 'tvl', t: 'TVL', r: 1, get: (r) => r.tvl_usd },
  { k: 'ch7', t: '7d', r: 1, get: (r) => r.change_7d ?? -1e9 },
  { k: 'age', t: 'Listed', r: 1, get: (r) => r.days_on_record ?? 1e6 },
  { k: 'launch', t: 'If launched', r: 1, get: (r) => r.value_if_launch_usd },
  { k: 'odds', t: '× Odds', r: 1, get: (r) => r.token_odds },
  { k: 'implied', t: '= Implied · P10–P90', get: (r) => r.implied_value_usd },
  { k: 'rr', t: 'Ranks', r: 1, get: (r) => r.rank_range[1] - r.rank_range[0] },
  { k: 'farm', t: 'Farm · net/h', r: 1, get: (r) => econ(r).per_hour },
];
const lo = Math.log(R.rows[N - 1].band_usd.p10), span = Math.log(R.rows[0].band_usd.p90) - lo;
const pos = (v) => (Math.max(0, Math.min(1, (Math.log(v) - lo) / span)) * 100).toFixed(1) + '%';
function valueBar(r) {
  const b = r.band_usd;
  return h('div.vb', { title: 'P10 ' + usd(b.p10) + ' · P25 ' + usd(b.p25) + ' · P75 ' + usd(b.p75) + ' · P90 ' + usd(b.p90) },
    h('i.w', { style: 'left:' + pos(b.p10) + ';right:calc(100% - ' + pos(b.p90) + ')' }),
    h('i.q', { style: 'left:' + pos(b.p25) + ';right:calc(100% - ' + pos(b.p75) + ')' }),
    h('i.pt', { style: 'left:' + pos(r.implied_value_usd) }));
}
const verdict = (e) => h('span.vd.' + e.verdict.toLowerCase(), e.verdict);

function board(p) {
  const st = {};
  for (const k in DEF) st[k] = p[k] ?? DEF[k];
  readAssume(p);
  const hash = () => '#/board?' + Object.keys(DEF).filter((k) => st[k] !== DEF[k]).map((k) => k + '=' + encodeURIComponent(st[k]))
    .concat(SL.filter((s) => A[s[0]] !== RM.ASSUME[s[0]]).map((s) => s[0] + '=' + unitOf(s))).join('&');
  const go = (patch) => { Object.assign(st, patch); location.replace(hash()); };
  const q = st.q.toLowerCase(), min = +st.min || 0;
  const rows = R.rows.filter((r) => (!q || (r.name + ' ' + r.slug + ' ' + (r.category || '')).toLowerCase().includes(q)) && (!st.fam || r.family === st.fam) &&
    (!st.grp || r.group === st.grp) && r.tvl_usd >= min && (!st.v || st.v.split(',').includes(econ(r).verdict)));
  const col = COLS.find((c) => c.k === st.sort) || COLS[0], sg = st.dir === 'asc' ? 1 : -1;
  rows.sort((a, b) => { const x = col.get(a), y = col.get(b); return (x < y ? -1 : x > y ? 1 : 0) * sg || a.rank - b.rank; });

  const sel = (key, opts) => { const s = h('select', { onchange: () => go({ [key]: s.value }) }, opts.map(([v, t]) => h('option', { value: v }, t))); s.value = st[key]; return s; };
  const search = h('input', { type: 'search', placeholder: 'Name, slug or category', value: st.q });
  let timer;
  search.addEventListener('input', () => { clearTimeout(timer); timer = setTimeout(() => go({ q: search.value }), 250); });
  const fams = [...new Set(R.rows.map((r) => r.family))].sort();
  const tally = { Farm: 0, Marginal: 0, Skip: 0 };
  rows.forEach((r) => tally[econ(r).verdict]++);
  const controls = h('div.controls',
    h('div.filters',
      h('label', 'Search', search),
      h('label', 'Family', sel('fam', [['', 'All families']].concat(fams.map((f) => [f, f])))),
      h('label', 'Group', sel('grp', [['', 'All ' + N + ' ranked'], ['watchlist', 'Watchlist (' + FIT.groups.watchlist + ')'], ['early', 'Below the floor (' + FIT.groups.early + ')'], ['offlist', 'Off the list ≥ floor (' + FIT.groups.offlist + ')']])),
      h('label', 'Verdict', sel('v', [['', 'Any verdict'], ['Farm', 'Farm'], ['Farm,Marginal', 'Farm or Marginal'], ['Marginal', 'Marginal'], ['Skip', 'Skip']])),
      h('label', 'Min TVL', sel('min', [['', 'Any'], ['10000000', '$10M+'], ['25000000', '$25M+'], ['50000000', '$50M+'], ['250000000', '$250M+']])),
      h('button.reset', { type: 'button', onclick: () => location.replace('#/board') }, 'Reset')),
    sliders(() => { const to = hash(); if (to !== location.hash) location.replace(to); else render(); }),
    h('div.count', h('b', rows.length), ' of ' + N + ' · ', h('b', usd(rows.reduce((n, r) => n + r.implied_value_usd, 0))), ' implied · ',
      h('span.vd.farm', tally.Farm + ' Farm'), ' ', h('span.vd.marginal', tally.Marginal + ' Marginal'), ' ', h('span.vd.skip', tally.Skip + ' Skip'),
      h('span.mute', ' at ' + pc(A.share) + ' share, ' + A.horizon + ' d, $' + A.hourly + '/h')));

  const head = h('tr', COLS.map((c) => {
    const on = c.k === st.sort;
    return h('th' + (c.r ? '.r' : ''), { 'aria-sort': on ? (st.dir === 'asc' ? 'ascending' : 'descending') : null },
      h('button', { type: 'button', onclick: () => go({ sort: c.k, dir: on ? (st.dir === 'asc' ? 'desc' : 'asc') : c.dir || 'desc' }) }, c.t));
  }));
  const body = h('tbody', rows.map((r) => {
    const open = () => { location.hash = '#/p/' + encodeURIComponent(r.slug); }, e = econ(r);
    return h('tr', { tabindex: 0, onclick: open, onkeydown: (ev) => { if (ev.key === 'Enter') open(); } },
      h('td.rk', r.rank),
      h('td.pn', h('b', r.name), r.group === 'watchlist' ? h('span.tag.wl', 'WL') : r.group === 'offlist' ? h('span.tag.off', { title: GROUP.offlist[1] }, 'off-list') : null,
        r.namesake_with_token ? h('span.tag.sib', { title: 'Namesake records a token: ' + r.namesake_with_token }, 'namesake') : null,
        h('small', (r.category || 'No category') + ' · ' + r.farm.chain)),
      h('td.r', usd(r.tvl_usd)), h('td.r', delta(r.change_7d)), h('td.r', age(r.days_on_record)),
      h('td.r', usd(r.value_if_launch_usd)), h('td.r', pc(r.token_odds)),
      h('td.iv', h('b', usd(r.implied_value_usd)), valueBar(r)),
      h('td.r.mute', r.rank_range[0] === r.rank_range[1] ? '' + r.rank_range[0] : r.rank_range[0] + '–' + r.rank_range[1]),
      h('td.r', verdict(e), h('span.ph', (e.per_hour < 0 ? '−$' : '$') + Math.abs(e.per_hour).toFixed(e.per_hour > -10 && e.per_hour < 10 ? 1 : 0))));
  }));
  const table = rows.length ? h('table.ledger', h('thead', head), body) : h('p.empty', 'No protocol matches these filters.');
  return [h('div.cover', h('div.main', controls, table), rail())];
}

// ---------------------------------------------------------------- the evidence rail on the cover
const chips = (m) => h('div.chips', m.table.map((t) => h('span.chip.' + (t.kept ? 'kept' : 'rej'), { title: t.label + ' · leave-one-out ' + sgn(t.d_loo) + ', walk-forward ' + sgn(t.d_wf) }, t.term, h('small', sgn(t.d_loo)))));
function pair(label, model, base, fmt) {
  const w = (v) => (Math.min(1, v / Math.max(model, base)) * 100).toFixed(0) + '%';
  return h('div.pair', h('span', label), h('div.pb', h('i.m', { style: 'width:' + w(model) }), h('i.b', { style: 'width:' + w(base) })),
    h('b', fmt(model)), h('small', 'vs ' + fmt(base)), model < base ? null : h('small.down', ' worse'));
}
function accountBar(big) {
  return h('div.acct' + (big ? '.big' : ''), h('div.bar', RM.GROUPS.map((g) => h('i.g-' + g, { style: 'flex:' + FIT.groups[g], title: GROUP[g][0] + ': ' + FIT.groups[g] }))),
    h('div.legend', RM.GROUPS.map((g) => h('a', { href: '#/accounting' }, h('i.g-' + g), h('b', FIT.groups[g]), ' ' + GROUP[g][0]))));
}
function rail() {
  const m = FIT.multiple, o = FIT.odds, size = m.coef.find((c) => c[0] === 'size');
  const sd = Math.sqrt(FIT.comps.reduce((s, r) => s + (Math.log(r.tvl) - FIT.comps.reduce((t, x) => t + Math.log(x.tvl), 0) / FIT.comps.length) ** 2, 0) / FIT.comps.length);
  const elast = size ? 1 + size[1] / sd : 1;
  return h('aside.rail',
    h('h2', 'Implied value = value if launched × token odds'),
    h('section.card', h('h3', 'Value if launched ', h('code', 'fitMultiple')),
      h('p', 'Ridge fit of ln(mcap/TVL) on ' + m.n + ' traded peers. Typical held-out miss (walk-forward: ' + m.wf.n + ' later listings), against a flat multiple:'),
      pair('Leave-one-out', m.loo.model, m.loo.flat, (v) => '×' + v.toFixed(2)),
      pair('Walk-forward', m.wf.model, m.wf.flat, (v) => '×' + v.toFixed(2)),
      chips(m),
      h('p.fine', size ? 'Kept size curve: mcap ∝ TVL^' + elast.toFixed(2) + ', so a 10× larger TVL trades at a ×' + (10 ** (1 - elast)).toFixed(1) + ' lower multiple.' : 'Flat multiple.')),
    h('section.card', h('h3', 'Token odds ', h('code', 'fitOdds')),
      h('p', 'Ridge logistic fit of “records a token” on ' + FIT.peers + ' peers (' + pc(o.base_rate) + ' do). Brier on held-out peers (' + o.wf.n + ' later listings walk-forward), against the base rate:'),
      pair('Leave-one-out', o.loo.brier, o.loo.base_brier, f3),
      pair('Walk-forward', o.wf.brier, o.wf.base_brier, f3),
      h('p.fine', 'AUC ' + o.loo.auc.toFixed(2) + ' leave-one-out, ' + o.wf.auc.toFixed(2) + ' walk-forward (0.50 is a coin toss).'),
      chips(o)),
    h('section.card', h('h3', 'Are the ranges honest?'),
      h('p', 'Share of held-out peers inside the stated band of the multiple:'),
      h('div.cov', ['loo', 'wf'].map((k) => [['p50', 0.5], ['p80', 0.8]].map(([b, want]) => h('div',
        h('span', (k === 'loo' ? 'LOO ' : 'Walk-fwd ') + (want * 100) + '%'), h('div.cb', h('i', { style: 'width:' + pc(m.coverage[k][b]) }), h('u', { style: 'left:' + pc(want) })), h('b', pc(m.coverage[k][b])))))),
      h('p.fine', 'Bands: leave-one-out residual quantiles. Rank ranges: P10–P90 over 200 seeded bootstrap refits.')),
    h('section.card', h('h3', 'Every protocol in one group'), accountBar(false)),
    h('section.card.checks', h('h3', 'Self-checks, run in this page ', h('span.' + (ALL_OK ? 'up' : 'down'), ALL_OK ? 'all pass' : 'FAILING')),
      h('ul', CHECKS.map(([ok, k, v]) => h('li', h('i.' + (ok ? 'up' : 'down'), ok ? '✓' : '✗'), h('span', k), h('b', v)))),
      h('p.fine', 'Refit from the snapshot in ' + FIT_MS + ' ms by the model.js main.ts ran.')));
}

// ---------------------------------------------------------------- one protocol
function detail(slug) {
  const r = BY[slug], f = FBY[slug];
  if (!r || !f) return [h('a.back', { href: last }, '← Board'), h('p.empty', 'No protocol ' + slug + ' on this board.')];
  const e = econ(r), pl = r.plan, b = r.band_usd;
  const LBL = { intercept: 'Baseline (intercept)', size: 'Size · TVL ' + usd(r.tvl_usd), age: 'Age · ' + age(r.days_on_record) + ' on record with no token', growth: 'Growth · 7d ' + pct(r.change_7d), category: 'Category · ' + (r.category || 'none'), family: 'Family · ' + r.family, chains: 'Breadth · ' + r.chains.length + ' chains' };
  const contrib = (parts, unit) => {
    const ks = Object.keys(parts), mx = Math.max(...ks.map((k) => Math.abs(parts[k])), 0.01), tot = ks.reduce((s, k) => s + parts[k], 0);
    return h('div.contrib', ks.map((k) => [h('span', LBL[k] || k), h('div.db', h('i.' + (parts[k] >= 0 ? 'pos' : 'neg'), { style: (parts[k] >= 0 ? 'left:50%;' : 'right:50%;') + 'width:' + (Math.abs(parts[k]) / mx * 50).toFixed(1) + '%' })), h('b', (parts[k] >= 0 ? '+' : '−') + Math.abs(parts[k]).toFixed(2))]),
      h('span.sum', 'Sum, ' + unit), h('span.sum'), h('b.sum', tot.toFixed(2)));
  };
  const near = FIT.comps.slice().sort((a, c) => Math.abs(Math.log(a.tvl / r.tvl_usd)) - Math.abs(Math.log(c.tvl / r.tvl_usd)) || (a.slug < c.slug ? -1 : 1)).slice(0, 6);
  const M = RM.fitMultiple(FIT.comps, FIT.multiple.kept, FIT.multiple.K);
  const cmp = h('table.mini', h('thead', h('tr', h('th', 'Traded peer nearest in TVL'), h('th.r', 'TVL'), h('th.r', 'Mcap'), h('th.r', 'Mcap/TVL'), h('th.r', 'Fitted'))),
    h('tbody', near.map((c) => h('tr', h('td', c.p.name, c.p.symbol ? h('span.tag.live', c.p.symbol) : null, h('small', c.p.category || '')), h('td.r', usd(c.tvl)), h('td.r', usd(c.p.mcap_usd)), h('td.r', mult(c.p.mcap_usd / c.tvl)), h('td.r.mute', mult(Math.exp(M.predict(c)))))),
      h('tr.self', h('td', r.name, h('span.tag.pre', 'records no token')), h('td.r', usd(r.tvl_usd)), h('td.r', usd(r.value_if_launch_usd)), h('td.r', mult(r.multiple)), h('td.r', 'if launched'))));
  const plan = h('table.mini.plan', h('thead', h('tr', h('th', '#'), h('th', 'Step'), h('th.r', 'Capital'), h('th.r', 'Cost'), h('th.r', 'Time'))),
    h('tbody', pl.steps.map((s, i) => h('tr', h('td', i + 1), h('td', h('div', s.act), h('small', s.cost)), h('td.r', s.capital ? usd(s.capital) : '–'), h('td.r', usd(s.cost_usd)), h('td.r.t', s.time)))),
    h('tfoot', h('tr', h('td'), h('td', 'Whole plan at the default ' + pl.hold_days + '-day horizon'), h('td.r', usd(pl.capital)), h('td.r', usd(pl.total_cost_usd)), h('td.r', (pl.total_minutes / 60).toFixed(1) + ' h'))));
  return [
    h('a.back', { href: last }, '← Back to the board'),
    h('section.dhead',
      h('div', h('h2', r.name, h('span.tag.pre', 'records no token'), r.group === 'watchlist' ? h('span.tag.wl', 'watchlist') : r.group === 'offlist' ? h('span.tag.off', 'off the list at the floor') : h('span.tag', 'below the floor')),
        h('p', (r.category || 'No category') + ' · ' + r.family + ' · ' + r.chains.join(', ')),
        h('p', 'Listed by DefiLlama ' + (r.listed_at || 'on no recorded day') + ' · TVL ' + usd(r.tvl_usd) + ' · 7d ' + pct(r.change_7d) + ' · slug ' + r.slug),
        r.namesake_with_token ? h('p.warn', 'Namesake records a token: ' + r.namesake_with_token + '. If this is its product, that token may already cover it.') : null),
      h('div.headline', h('div.k', 'Rank ' + r.rank + ' of ' + N + ' · bootstrap range ' + r.rank_range[0] + '–' + r.rank_range[1]), h('div.big', usd(r.implied_value_usd)),
        h('div', 'P25–P75 ' + usd(b.p25) + ' – ' + usd(b.p75) + ' · P10–P90 ' + usd(b.p10) + ' – ' + usd(b.p90)))),
    h('div.cols',
      h('div',
        h('section.panel', h('h3', 'How the value is built'),
          h('div.eq', h('div', h('small', 'TVL'), h('b', usd(r.tvl_usd))), h('i', '×'), h('div', h('small', 'fitted multiple'), h('b', mult(r.multiple))), h('i', '='),
            h('div', h('small', 'value if launched'), h('b', usd(r.value_if_launch_usd))), h('i', '×'), h('div', h('small', 'token odds'), h('b', pc(r.token_odds, 1))), h('i', '='),
            h('div.hot', h('small', 'implied value'), h('b', usd(r.implied_value_usd)))),
          h('h4', 'Log multiple, by term (fitMultiple)'), contrib(f.parts.multiple, 'log multiple → ' + mult(r.multiple)),
          h('h4', 'Log-odds of recording a token, by term (fitOdds)'), contrib(f.parts.odds, 'log-odds → ' + pc(r.token_odds, 1)),
          h('p.note', 'Only terms that passed both held-out tests appear. Recomputed in this page: ' + (f.implied === r.implied_value_usd ? 'equal to board.json.' : 'DIFFERS from board.json.'))),
        h('section.panel', h('h3', 'Where the multiple comes from'), h('p.note', 'Traded peers nearest in TVL; “Fitted” is the size curve at that TVL.'), cmp)),
      h('section.panel', h('h3', 'Farm it: ', verdict(e), h('span.ph', usd(e.net) + ' net · ' + (e.per_hour < 0 ? '−$' : '$') + Math.abs(e.per_hour).toFixed(1) + '/h')),
        h('div.kv', [['Expected drop', usd(e.gross), pc(A.share) + ' × implied × ' + usd(pl.capital) + '/TVL'], ['Fees', usd(e.cost), A.horizon + ' days on ' + pl.chain], ['Net', usd(e.net), 'after fees'], ['Hands-on', e.hours.toFixed(1) + ' h', 'setup, weekly, exit']]
          .map(([k, v, s]) => h('div', h('small', k), h('b', v), h('small', s)))),
        sliders(render),
        plan,
        h('p.note', 'Gas and fees are stated assumptions, not live quotes. The drop assumes a share of the implied value goes to depositors pro rata to TVL: arithmetic, not a forecast.'))),
  ];
}

// ---------------------------------------------------------------- tests and method
// The size curve: traded peers' mcap/TVL by TVL (log-log), the fitted line and its 80% band, as SVG markup
// of numbers only (the HTML parser gives it the SVG namespace).
function scatter() {
  const W = 460, H = 220, cs = FIT.comps, xs = cs.map((c) => Math.log10(c.tvl)), ys = cs.map((c) => c.y / Math.LN10);
  const x0 = Math.min(...xs), x1 = Math.max(...xs), X = (x) => (34 + ((x - x0) / (x1 - x0)) * (W - 44)).toFixed(1), Y = (y) => (8 + ((1 - Math.max(-2, Math.min(1, y))) / 3) * (H - 30)).toFixed(1);
  const M = RM.fitMultiple(cs, FIT.multiple.kept, FIT.multiple.K), line = (q) => [x0, x1].map((x) => X(x) + ',' + Y((M.predict({ tvl: 10 ** x, slug: '' }) + q) / Math.LN10));
  let svg = `<svg viewBox="0 0 ${W} ${H}" class="sc" aria-label="Traded peers: mcap/TVL by TVL, fitted curve, 80% band">`;
  [-2, -1, 0, 1].forEach((v) => { svg += `<line x1="34" x2="${W - 10}" y1="${Y(v)}" y2="${Y(v)}" class="gl"/><text x="2" y="${+Y(v) + 4}">×${10 ** v}</text>`; });
  [7, 8, 9, 10].filter((v) => v >= x0 && v <= x1).forEach((v) => { svg += `<text x="${X(v) - 10}" y="${H - 6}">$${['10M', '100M', '1B', '10B'][v - 7]}</text>`; });
  svg += `<polygon class="bd" points="${line(FIT.multiple.band[0]).concat(line(FIT.multiple.band[3]).reverse()).join(' ')}"/>`;
  cs.forEach((c, i) => { svg += `<circle cx="${X(xs[i])}" cy="${Y(ys[i])}" r="2.6"/>`; });
  const box = h('div');
  box.innerHTML = svg + `<polyline class="ln" points="${line(0).join(' ')}"/></svg>`;
  return box.firstChild;
}
function tests() {
  const term = (m) => h('table.mini', h('thead', h('tr', h('th', 'Candidate term'), h('th.r', 'Leave-one-out'), h('th.r', 'Walk-forward'), h('th', 'Verdict'))),
    h('tbody', m.table.map((t) => h('tr', h('td', t.label), h('td.r.' + (t.d_loo > 0 ? 'up' : 'down'), sgn(t.d_loo)), h('td.r.' + (t.d_wf > 0 ? 'up' : 'down'), sgn(t.d_wf)),
      h('td', t.kept ? h('span.chip.kept', 'kept') : h('span.chip.rej', t.d_loo > 0 && t.d_wf > 0 ? 'under the 1% bar' : 'rejected'))))));
  const coef = (m) => h('p.fine.mono', m.coef.filter((c) => Math.abs(c[1]) > 0.05).sort((a, b) => Math.abs(b[1]) - Math.abs(a[1])).slice(0, 10).map((c) => c[0] + ' ' + (c[1] >= 0 ? '+' : '−') + Math.abs(c[1]).toFixed(2)).join(' · '));
  const folds = (m) => h('p.fine', 'Walk-forward blocks from ' + m.folds.map((f) => f.from + ' (' + f.train + ' train / ' + f.test + ' test)').join(', ') + '.');
  const m = FIT.multiple, o = FIT.odds;
  return [h('div.cols.tests',
    h('section.panel', h('h3', 'Value if launched: ', h('code', 'fitMultiple')),
      h('p.note', 'Target ln(mcap/TVL), clipped to ×0.01–×10, on ' + m.n + ' traded peers. Each figure is the held-out loss a term saves (positive helps).'),
      term(m), coef(m), folds(m), scatter(),
      h('p.fine', 'Dots: traded peers. Line: fitted size curve. Shaded: the 80% band (P10–P90 of leave-one-out residuals). Typical miss ×' + m.loo.model.toFixed(2) + ' (flat ×' + m.loo.flat.toFixed(2) + ').')),
    h('section.panel', h('h3', 'Token odds: ', h('code', 'fitOdds')),
      h('p.note', 'Target: the record carries a token, on ' + o.n + ' peers that pass the house rule. Loss: log loss. Factor shrinkage K = ' + o.K + ', picked by leave-one-out from ' + o.K_by.map((k) => k.K).join('/') + '.'),
      term(o), coef(o), folds(o),
      h('h4', 'Calibration, leave-one-out'),
      h('div.cal', o.bins.map((b) => h('div', h('div.cb', h('i', { style: 'width:' + pc(b.share) }), h('u', { style: 'left:' + pc(b.odds) })), h('span', 'odds ' + pc(b.odds) + ' → ' + pc(b.share) + ' record a token (n ' + b.n + ')')))),
      h('p.fine', 'Bar: share recording a token; tick: stated odds. Brier ' + f3(o.loo.brier) + ' vs ' + f3(o.loo.base_brier) + ' base rate; log loss ' + o.loo.logloss.toFixed(3) + '.'))),
  h('article.prose',
    h('h3', 'Method'),
    h('p', 'A ranked protocol records no token: its DefiLlama record has no market cap, CoinGecko id or ticker (a token it does not carry may still exist). Its implied value is this board’s claim of what a token would be worth if the record held: value if launched, read off the size curve traded peers sit on, times the odds that a protocol like it records a token. Not a forecast that one launches.'),
    h('p', 'selectTerms starts flat and adds the term that most cuts leave-one-out loss, only if it cuts it 1%+ and also cuts walk-forward loss (fit on protocols listed before each of the last four tenths of listing dates, scored on that tenth). The placebo must fail like any noise. Bands apply leave-one-out residual quantiles to the multiple; rank ranges are P10–P90 over 200 bootstrap refits seeded from the snapshot date, so runs agree to the byte.'),
    h('p', 'Farm plans: a playbook by category, the cheapest of the first three chains listed, capital sized so gas stays under 1%, every step costed and timed. farmEconomics: drop = share × implied × capital / (TVL + capital); net = drop − fees over the horizon; Farm when net pays your hour, Marginal at a quarter of it, else Skip.'))];
}

// ---------------------------------------------------------------- the accounting of every protocol
function accounting() {
  const recs = RM.prepare(R.snapshot), sections = RM.GROUPS.map((g) => {
    const rs = recs.filter((x) => x.group === g).sort((a, b) => b.tvl - a.tvl);
    const why = (x) => g === 'priced' ? mult(x.p.mcap_usd / x.tvl) + ' mcap/TVL' : g === 'excluded' ? (RM.exclusionOf(x.p) || 'exchange token') : g === 'unpriced' ? (x.p.symbol || x.p.gecko_id || '') : '#' + BY[x.slug].rank;
    return h('details', { open: rs.length < 60 ? true : null }, h('summary', h('i.sw.g-' + g), h('b', rs.length), ' ' + GROUP[g][0] + ' — ' + GROUP[g][1]),
      h('div.names', rs.map((x) => h('span', x.p.name, h('small', usd(x.tvl) + ' · ' + why(x))))));
  });
  return [h('section.panel', h('h3', 'All ' + P + ' snapshot protocols, each in exactly one group'), accountBar(true),
    h('p.note', 'The board ranks the first three groups (' + N + '). groupOf in model.js assigns each protocol; this page recounts: ' + gsum + ' of ' + P + '.')), ...sections];
}

// ---------------------------------------------------------------- render
function render() {
  const r = parseHash(), view = r.view === 'p' ? 'board' : r.view;
  if (r.view !== 'board') readAssume(r.p);
  const out = r.view === 'p' ? detail(r.arg) : r.view === 'tests' ? tests() : r.view === 'accounting' ? accounting() : board(r.p);
  if (r.view === 'board') last = location.hash || '#/board';
  document.querySelectorAll('.tabs a').forEach((a) => a.setAttribute('aria-current', a.dataset.view === view ? 'page' : 'false'));
  const keep = document.activeElement, kept = keep && keep.type === 'range' ? keep.getAttribute('aria-label') : keep && keep.type === 'search' ? 'search' : null;
  app.replaceChildren(...out);
  if (kept === 'search') { const s = app.querySelector('input[type="search"]'); s.focus(); s.setSelectionRange(s.value.length, s.value.length); }
  else if (kept) { const s = app.querySelector('input[aria-label="' + kept + '"]'); if (s) s.focus(); }
  if (r.view === 'p' && !kept) window.scrollTo(0, 0);
}
document.querySelector('[data-view="accounting"]').textContent = 'All ' + P + ' protocols';
document.getElementById('dek').textContent = N + ' protocols that record no token, ranked by value if launched × token odds, each fitted and held-out tested on the snapshot.';
document.getElementById('foot').textContent = 'Snapshot ' + R.as_of + ' · ' + R.source + ' · implied values are this board’s own claim, not a forecast that any token launches · checksum ' + R.checksum;
window.addEventListener('hashchange', render);
render();
})();
