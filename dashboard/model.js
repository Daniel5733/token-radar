// Token Radar's value model. The same file runs twice: main.ts requires it to write board.json, and the
// page loads it to refit everything from the snapshot in data.js and check the board against it.
// Deterministic, no network, no protocol named: categories and figures only.
//   implied value = value if a token launches × token odds
//   value if launched = TVL × exp(fitMultiple: ridge least squares of ln(mcap/TVL) on traded peers)
//   token odds = fitOdds: ridge logistic regression of "records a token" on peers passing the house rule
// selectTerms keeps a term only if it cuts held-out loss in leave-one-out AND in a walk-forward split by
// listing date; a placebo (a hash of the slug) runs as a candidate and must be rejected.
(function (root) {
  'use strict';
  const FAMILIES = {
    'Vaults & curation': ['Risk Curators', 'Onchain Capital Allocator', 'Yield Aggregator', 'Yield', 'Liquidity Manager', 'Farm', 'Leveraged Farming', 'Options Vault', 'Indexes'],
    Credit: ['Lending', 'CDP', 'CDP Manager', 'Collateral Markets', 'Collateral Management', 'Uncollateralized Lending', 'Insurance'],
    'Dollars & RWA': ['RWA', 'Basis Trading', 'Stablecoin Wrapper', 'Dual-Token Stablecoin', 'Algo-Stables', 'Stablecoin Issuer', 'CeDeFi', 'Reserve Currency', 'Payments', 'Crypto Card Issuer'],
    Trading: ['Dexs', 'Derivatives', 'Prediction Market', 'Options', 'Interest Rate Derivatives', 'Synthetics', 'OTC Marketplace', 'NFT Marketplace', 'Launchpad'],
    'Chains & staking': ['Chain', 'Restaking', 'Staking Pool', 'Liquid Staking', 'Liquid Restaking', 'Restaked BTC', 'Anchor BTC', 'Decentralized BTC', 'Bridge', 'Cross Chain Bridge', 'Canonical Bridge', 'Governance Incentives'],
  };
  const FAM = {};
  for (const f in FAMILIES) for (const c of FAMILIES[f]) FAM[c] = f;
  const familyOf = (cat) => (cat && FAM[cat]) || 'Other';
  const sum = (xs) => xs.reduce((a, b) => a + b, 0);
  const asc = (a, b) => a - b;

  // The house watchlist rule without its floor and without parentProtocol (which the snapshot lacks).
  function exclusionOf(p) {
    const c = p.category || '';
    if (c === 'CEX' || /^(Binance|Coinbase|Bybit|Kraken|Bitget|OKX|Bitfinex|Gemini)\b/.test(p.name)) return 'exchange';
    if (c === 'Bridge' || c === 'Canonical Bridge') return 'bridge';
    if (/^(Liquid Staking|Liquid Restaking|Restaked BTC)$/.test(c)) return 'liquid staking';
    if (/\s(V\d+(\.\d+)?|v\d+(\.\d+)?|\d+\.\d+)$/.test(p.name)) return 'versioned';
    if (/\b(wrapped|staked|staking)\b/i.test(p.name)) return 'wrapped or staked';
    return null;
  }
  const recordsToken = (p) => p.mcap_usd !== null || p.gecko_id !== null || p.symbol !== null;

  // groupOf puts every protocol in exactly one group, so the groups add up to the snapshot.
  const GROUPS = ['watchlist', 'early', 'offlist', 'priced', 'unpriced', 'excluded'];
  function groupOf(p, onList, floor) {
    if (onList) return 'watchlist';
    const tok = recordsToken(p);
    if (!tok && !exclusionOf(p)) return p.tvl_usd >= floor ? 'offlist' : 'early';
    if (tok && p.mcap_usd > 0 && p.category !== 'CEX') return 'priced';
    return tok && !(p.mcap_usd > 0) ? 'unpriced' : 'excluded';
  }

  // FNV-1a (placebo noise, board checksum) and mulberry32 (the seeded bootstrap).
  function fnv(s) {
    let h = 0x811c9dc5;
    for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 0x01000193) >>> 0;
    return h;
  }
  const boardChecksum = (rows) => fnv(rows.map((r) => r.rank + '|' + r.slug + '|' + r.implied_value_usd).join('\n')).toString(16).padStart(8, '0');
  function rng(seed) {
    let a = seed >>> 0;
    return () => { a = (a + 0x6d2b79f5) >>> 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  }

  // One record per protocol carrying the figures the terms read.
  function prepare(s) {
    const asOf = Date.parse(s.as_of + 'T00:00:00Z'), wl = new Set(s.watchlist);
    return s.protocols.map((p) => ({
      p, slug: p.slug, cat: p.category || '(none)', fam: familyOf(p.category), tvl: p.tvl_usd, ch7: p.change_7d, listed: p.listed_at,
      days: p.listed_at ? Math.max(0, Math.floor((asOf - Date.parse(p.listed_at + 'T00:00:00Z')) / 864e5)) : null,
      chains: Math.max(1, p.chains.length), token: recordsToken(p), group: groupOf(p, wl.has(p.slug), s.floor_usd),
      y: p.mcap_usd > 0 && p.tvl_usd > 0 ? Math.log(Math.min(10, Math.max(0.01, p.mcap_usd / p.tvl_usd))) : null,
    }));
  }
  // A ranked protocol whose name leads with the same word (4+ letters) as one recording a token: a likely
  // sibling product. Flagged for the reader, never used in the value.
  function namesakeOf(recs, r) {
    const lead = (n) => n.split(/[\s-]/)[0].toLowerCase(), w = lead(r.p.name);
    const hit = w.length >= 4 && recs.find((x) => x.token && x.slug !== r.slug && lead(x.p.name) === w);
    return hit ? hit.p.name + (hit.p.symbol ? ' (' + hit.p.symbol + ')' : '') : null;
  }

  // Candidate terms. num(r) gives raw columns, standardised on the fitting rows; cat(r) gives a level whose
  // effect is shrunk toward the pooled value by a ridge penalty K (an n/(n+K) pull, as in partial pooling).
  const TERMS = {
    size: { label: 'Size: ln TVL', num: (r) => [Math.log(r.tvl)] },
    age: { label: 'Age: ln days since listed_at, + unlisted flag', num: (r) => (r.days === null ? [0, 1] : [Math.log(1 + r.days), 0]) },
    growth: { label: '7-day TVL growth, clipped −25..+40%', num: (r) => [Math.min(40, Math.max(-25, r.ch7 ?? 0)) / 100] },
    chains: { label: 'Breadth: ln chain count', num: (r) => [Math.log(r.chains)] },
    family: { label: 'Family effect (6 families)', cat: (r) => r.fam },
    category: { label: 'Category effect', cat: (r) => r.cat },
    placebo: { label: 'Placebo: hash of the slug', num: (r) => [fnv(r.slug) / 4294967296 - 0.5] },
  };
  const CANDIDATES = Object.keys(TERMS);

  // specOf: the design columns a set of terms makes on these rows; encode: one row as sparse pairs.
  function specOf(terms, rows, K) {
    const cols = [{ name: 'intercept', pen: 1e-9 }], parts = [];
    for (const t of terms) {
      const T = TERMS[t];
      if (T.cat) {
        const lv = {};
        [...new Set(rows.map(T.cat))].sort().forEach((l) => { lv[l] = cols.length; cols.push({ name: t + ': ' + l, pen: K }); });
        parts.push({ t, lv });
      } else {
        const raw = rows.map(T.num), k = raw[0].length, mu = [], sd = [];
        for (let j = 0; j < k; j++) {
          const m = sum(raw.map((x) => x[j])) / raw.length;
          mu.push(m); sd.push(Math.sqrt(sum(raw.map((x) => (x[j] - m) ** 2)) / raw.length) || 1);
          cols.push({ name: t + (k > 1 ? ' ' + (j + 1) : ''), pen: 1 });
        }
        parts.push({ t, base: cols.length - k, mu, sd });
      }
    }
    return { terms, K, cols, parts };
  }
  function encode(spec, r) {
    const i = [0], v = [1], at = [];
    for (const pt of spec.parts) {
      if (pt.lv) { const c = pt.lv[TERMS[pt.t].cat(r)]; if (c !== undefined) { i.push(c); v.push(1); at.push(pt.t); } }
      else TERMS[pt.t].num(r).forEach((x, j) => { i.push(pt.base + j); v.push((x - pt.mu[j]) / pt.sd[j]); at.push(pt.t); });
    }
    return { i, v, at };
  }
  const dot = (b, e) => e.i.reduce((s, c, k) => s + b[c] * e.v[k], 0);

  // Dense Cholesky for the small penalised normal equations (at most ~60 columns).
  function cholesky(A) {
    const n = A.length, L = A.map(() => new Float64Array(n));
    for (let i = 0; i < n; i++) for (let j = 0; j <= i; j++) {
      let s = A[i][j];
      for (let k = 0; k < j; k++) s -= L[i][k] * L[j][k];
      L[i][j] = i === j ? Math.sqrt(Math.max(s, 1e-12)) : s / L[j][j];
    }
    return L;
  }
  function cholSolve(L, b) {
    const n = L.length, z = new Float64Array(n), x = new Float64Array(n);
    for (let i = 0; i < n; i++) { let s = b[i]; for (let k = 0; k < i; k++) s -= L[i][k] * z[k]; z[i] = s / L[i][i]; }
    for (let i = n - 1; i >= 0; i--) { let s = z[i]; for (let k = i + 1; k < n; k++) s -= L[k][i] * x[k]; x[i] = s / L[i][i]; }
    return x;
  }
  // leverage: x' A^-1 x for one row, from the Cholesky factor of A.
  function leverage(L, e) {
    const n = L.length, z = new Float64Array(n);
    e.i.forEach((c, k) => { z[c] += e.v[k]; });
    let s = 0;
    for (let i = 0; i < n; i++) { let t = z[i]; for (let j = 0; j < i; j++) t -= L[i][j] * z[j]; z[i] = t / L[i][i]; s += z[i] * z[i]; }
    return s;
  }
  // gram: X'WX + penalty and X'rhs from sparse rows.
  function gram(spec, E, w, rhs) {
    const p = spec.cols.length, A = spec.cols.map((c, i) => { const a = new Float64Array(p); a[i] = c.pen; return a; }), b = new Float64Array(p);
    E.forEach((e, n) => e.i.forEach((a, x) => { b[a] += e.v[x] * rhs[n]; e.i.forEach((c, y) => { A[a][c] += w[n] * e.v[x] * e.v[y]; }); }));
    return { A, b };
  }

  // fitMultiple: ridge least squares of ln(mcap/TVL). Leave-one-out is exact: y - (y - f) / (1 - h).
  function fitMultiple(rows, terms, K) {
    const spec = specOf(terms, rows, K), E = rows.map((r) => encode(spec, r)), ys = rows.map((r) => r.y);
    const g = gram(spec, E, ys.map(() => 1), ys), L = cholesky(g.A), beta = cholSolve(L, g.b);
    return {
      spec, beta, E,
      predict: (r) => dot(beta, encode(spec, r)),
      loo: () => E.map((e, n) => ys[n] - (ys[n] - dot(beta, e)) / (1 - leverage(L, e))),
    };
  }
  // fitOdds: ridge logistic regression of "records a token" by Newton steps (IRLS). Its leave-one-out is
  // one Newton step from the full fit without that row: eta - (y - p) h / (1 - w h).
  function fitOdds(rows, terms, K) {
    const spec = specOf(terms, rows, K), E = rows.map((r) => encode(spec, r)), ys = rows.map((r) => (r.token ? 1 : 0)), p = spec.cols.length;
    const beta = new Float64Array(p), m = sum(ys) / ys.length;
    beta[0] = Math.log(m / (1 - m));
    let L, w;
    for (let it = 0; it < 60; it++) {
      const q = E.map((e) => 1 / (1 + Math.exp(-dot(beta, e))));
      w = q.map((x) => Math.max(x * (1 - x), 1e-9));
      const g = gram(spec, E, w, ys.map((y, n) => y - q[n]));
      for (let i = 0; i < p; i++) g.b[i] -= spec.cols[i].pen * beta[i];
      L = cholesky(g.A);
      const step = cholSolve(L, g.b);
      let big = 0;
      for (let i = 0; i < p; i++) { beta[i] += step[i]; big = Math.max(big, Math.abs(step[i])); }
      if (big < 1e-10) break;
    }
    const sig = (x) => 1 / (1 + Math.exp(-x));
    return {
      spec, beta, E,
      predict: (r) => sig(dot(beta, encode(spec, r))),
      loo: () => E.map((e, n) => { const eta = dot(beta, e), h = leverage(L, e); return sig(eta - (ys[n] - sig(eta)) * h / (1 - w[n] * h)); }),
    };
  }

  // Scores. AUC is the chance a random token-recording peer scores above a random one recording none.
  const mse = (ys, fs) => sum(ys.map((y, i) => (y - fs[i]) ** 2)) / ys.length;
  const brier = mse;
  const logLoss = (ys, ps) => -sum(ys.map((y, i) => { const q = Math.min(1 - 1e-9, Math.max(1e-9, ps[i])); return y ? Math.log(q) : Math.log(1 - q); })) / ys.length;
  function auc(ys, ps) {
    const idx = ps.map((_, i) => i).sort((a, b) => ps[a] - ps[b]), rank = [];
    for (let i = 0; i < idx.length;) { let j = i; while (j + 1 < idx.length && ps[idx[j + 1]] === ps[idx[i]]) j++; for (let k = i; k <= j; k++) rank[idx[k]] = (i + j) / 2 + 1; i = j + 1; }
    const pos = sum(ys), neg = ys.length - pos;
    return pos && neg ? (sum(ys.map((y, n) => (y ? rank[n] : 0))) - pos * (pos + 1) / 2) / (pos * neg) : 0.5;
  }
  function quantile(sorted, q) { const at = (sorted.length - 1) * q, lo = Math.floor(at), hi = Math.ceil(at); return sorted[lo] + (sorted[hi] - sorted[lo]) * (at - lo); }

  // walkFolds: sort dated rows by listed_at and hold out each of the last four tenths in turn, fitting only
  // on rows listed strictly before the block (rows with no listed_at always train).
  function walkFolds(rows) {
    const d = rows.filter((r) => r.listed).sort((a, b) => (a.listed < b.listed ? -1 : a.listed > b.listed ? 1 : a.slug < b.slug ? -1 : 1));
    const cut = [0.6, 0.7, 0.8, 0.9].map((f) => d[Math.floor(d.length * f)].listed).concat(['9999']);
    return cut.slice(0, 4).map((from, k) => ({
      from, train: rows.filter((r) => !r.listed || r.listed < from), test: rows.filter((r) => r.listed && r.listed >= from && r.listed < cut[k + 1]),
    }));
  }

  // heldOut: one model's leave-one-out and walk-forward predictions and losses.
  const KINDS = {
    multiple: { fit: fitMultiple, target: (r) => r.y, loss: mse },
    odds: { fit: fitOdds, target: (r) => (r.token ? 1 : 0), loss: logLoss },
  };
  function heldOut(kind, rows, folds, terms, K) {
    const D = KINDS[kind], wfY = [], wfF = [];
    for (const fd of folds) { const m = D.fit(fd.train, terms, K); for (const r of fd.test) { wfY.push(D.target(r)); wfF.push(m.predict(r)); } }
    const model = D.fit(rows, terms, K), loo = model.loo(), ys = rows.map(D.target);
    return { model, loo, ys, wfY, wfF, looLoss: D.loss(ys, loo), wfLoss: D.loss(wfY, wfF) };
  }

  // selectTerms: forward selection from the flat (intercept-only) model. A term joins only if it lowers the
  // leave-one-out loss by 1% or more AND lowers the walk-forward loss. Each verdict is then shown by
  // ablation: the loss change from dropping a kept term, or from adding a rejected one, to the final set.
  function selectTerms(kind, rows, K) {
    const folds = walkFolds(rows), kept = [], flat = heldOut(kind, rows, folds, [], K);
    let cur = flat;
    for (;;) {
      let best = null;
      for (const t of CANDIDATES) {
        if (kept.includes(t)) continue;
        const h = heldOut(kind, rows, folds, kept.concat([t]), K);
        if (h.looLoss < cur.looLoss * 0.99 && h.wfLoss < cur.wfLoss && (!best || h.looLoss < best.h.looLoss)) best = { t, h };
      }
      if (!best) break;
      kept.push(best.t); cur = best.h;
    }
    const table = CANDIDATES.map((t) => {
      const on = kept.includes(t), alt = heldOut(kind, rows, folds, on ? kept.filter((x) => x !== t) : kept.concat([t]), K), sg = on ? 1 : -1;
      return { term: t, label: TERMS[t].label, kept: on, d_loo: (sg * (alt.looLoss - cur.looLoss)) / cur.looLoss, d_wf: (sg * (alt.wfLoss - cur.wfLoss)) / cur.wfLoss };
    });
    return { kept: CANDIDATES.filter((t) => kept.includes(t)), table, flat, folds };
  }
  // tuneK: the shrinkage for factor terms, picked by leave-one-out loss once the terms are chosen.
  function tuneK(kind, rows, terms, folds) {
    if (!terms.some((t) => TERMS[t].cat)) return { K: 4, by: [] };
    const by = [1, 2, 4, 8, 16, 32].map((K) => ({ K, loo: heldOut(kind, rows, folds, terms, K).looLoss }));
    return { K: by.reduce((a, b) => (b.loo < a.loo ? b : a)).K, by };
  }

  // Bands are quantiles of held-out residuals; coverage is how often a held-out peer lands inside them.
  const bandsOf = (res) => { const s = res.slice().sort(asc); return [0.1, 0.25, 0.75, 0.9].map((q) => quantile(s, q)); };
  function coverage(ys, fs, bandFor) {
    let in50 = 0, in80 = 0;
    ys.forEach((y, i) => { const b = bandFor(i), e = y - fs[i]; if (e >= b[1] && e <= b[2]) in50++; if (e >= b[0] && e <= b[3]) in80++; });
    return { p50: in50 / ys.length, p80: in80 / ys.length, n: ys.length };
  }

  function summarise(kind, sel, h) {
    const f = sel.flat, out = { kept: sel.kept, table: sel.table, n: h.ys.length };
    if (kind === 'multiple') {
      // Typical miss: exp(median |held-out error|), a "within ×N" factor on the multiple.
      const miss = (ys, fs) => { const e = ys.map((y, i) => Math.abs(y - fs[i])).sort(asc); return Math.exp(quantile(e, 0.5)); };
      out.loo = { model: miss(h.ys, h.loo), flat: miss(f.ys, f.loo), mse: h.looLoss, flat_mse: f.looLoss };
      out.wf = { model: miss(h.wfY, h.wfF), flat: miss(f.wfY, f.wfF), mse: h.wfLoss, flat_mse: f.wfLoss, n: h.wfY.length };
    } else {
      const sc = (ys, ps, base) => ({ brier: brier(ys, ps), auc: auc(ys, ps), base_brier: brier(ys, base), logloss: logLoss(ys, ps) });
      out.base_rate = sum(h.ys) / h.ys.length;
      out.loo = sc(h.ys, h.loo, f.loo);
      out.wf = Object.assign(sc(h.wfY, h.wfF, f.wfF), { n: h.wfY.length });
      // Calibration: held-out odds in five bins against the share of those peers that record a token.
      out.bins = [0, 1, 2, 3, 4].map((b) => {
        const ix = h.loo.map((_, i) => i).filter((i) => Math.min(4, Math.floor(h.loo[i] * 5)) === b);
        return { n: ix.length, odds: sum(ix.map((i) => h.loo[i])) / (ix.length || 1), share: sum(ix.map((i) => h.ys[i])) / (ix.length || 1) };
      });
    }
    return out;
  }

  // fitRadar: the whole model from the snapshot. opts.boot is the number of bootstrap refits (0 skips).
  function fitRadar(s, opts) {
    const B = opts && opts.boot !== undefined ? opts.boot : 200, recs = prepare(s);
    const comps = recs.filter((r) => r.group === 'priced');
    const peers = recs.filter((r) => !exclusionOf(r.p));
    const fit = {};
    for (const kind of ['multiple', 'odds']) {
      const rows = kind === 'multiple' ? comps : peers, sel = selectTerms(kind, rows, 4), k = tuneK(kind, rows, sel.kept, sel.folds);
      const h = heldOut(kind, rows, sel.folds, sel.kept, k.K);
      fit[kind] = { sel, K: k.K, h, summary: Object.assign(summarise(kind, sel, h), { K: k.K, K_by: k.by, coef: h.model.spec.cols.map((c, i) => [c.name, h.model.beta[i]]) }) };
    }
    const mh = fit.multiple.h, res = mh.ys.map((y, i) => y - mh.loo[i]), band = bandsOf(res), ms = fit.multiple.summary;
    ms.band = band;
    // Honest ranges? Leave-one-out: each peer against bands from the other peers' residuals. Walk-forward:
    // bands from the training block's own leave-one-out residuals, scored on the later block.
    const wf = { ys: [], fs: [], bs: [] };
    for (const fd of fit.multiple.sel.folds) {
      const m = fitMultiple(fd.train, fit.multiple.sel.kept, fit.multiple.K), l = m.loo(), b = bandsOf(fd.train.map((r, i) => r.y - l[i]));
      for (const r of fd.test) { wf.ys.push(r.y); wf.fs.push(m.predict(r)); wf.bs.push(b); }
    }
    ms.coverage = { loo: coverage(mh.ys, mh.loo, (i) => bandsOf(res.filter((_, j) => j !== i))), wf: coverage(wf.ys, wf.fs, (i) => wf.bs[i]) };
    const M = mh.model, O = fit.odds.h.model;
    const rows = recs.filter((r) => /^(watchlist|early|offlist)$/.test(r.group)).map((r) => {
      const lm = M.predict(r), odds = O.predict(r), launch = r.tvl * Math.exp(lm);
      return {
        slug: r.slug, rec: r, namesake: namesakeOf(recs, r), multiple: Math.exp(lm), odds, launch, implied: Math.max(1, Math.round(launch * odds)),
        band: band.map((q) => Math.max(1, Math.round(launch * Math.exp(q) * odds))),
        parts: { multiple: contributions(M, r), odds: contributions(O, r) },
      };
    });
    rows.sort((a, b) => b.implied - a.implied || (a.slug < b.slug ? -1 : 1));
    rows.forEach((r, i) => { r.rank = i + 1; });
    if (B > 0) bootstrapRanks(rows, comps, peers, fit, B, fnv(s.as_of));
    const groups = {};
    for (const g of GROUPS) groups[g] = recs.filter((r) => r.group === g).length;
    return { rows, groups, comps, peers: peers.length, multiple: ms, odds: fit.odds.summary };
  }
  // contributions: a row's linear predictor split by term (in ln multiple, or in log-odds).
  function contributions(m, r) {
    const e = encode(m.spec, r), by = { intercept: m.beta[0] };
    e.at.forEach((t, k) => { by[t] = (by[t] || 0) + m.beta[e.i[k + 1]] * e.v[k + 1]; });
    return by;
  }

  // bootstrapRanks: refit both models on peers resampled with replacement (seeded), re-rank the board,
  // and keep each row's 10th-90th percentile rank.
  function bootstrapRanks(rows, comps, peers, fit, B, seed) {
    const rand = rng(seed), ranks = rows.map(() => []), pick = (xs) => xs.map(() => xs[Math.floor(rand() * xs.length)]);
    for (let b = 0; b < B; b++) {
      const m = fitMultiple(pick(comps), fit.multiple.sel.kept, fit.multiple.K), o = fitOdds(pick(peers), fit.odds.sel.kept, fit.odds.K);
      rows.map((r, i) => ({ i, v: r.rec.tvl * Math.exp(m.predict(r.rec)) * o.predict(r.rec) })).sort((a, c) => c.v - a.v || a.i - c.i).forEach((x, k) => ranks[x.i].push(k + 1));
    }
    rows.forEach((r, i) => { const s = ranks[i].sort(asc); r.rank_lo = Math.round(quantile(s, 0.1)); r.rank_hi = Math.round(quantile(s, 0.9)); });
  }

  // farmEconomics: expected value of a farm net of fees. If `share` of the implied value goes to depositors
  // pro rata over the horizon, the plan's capital earns capital / (TVL + capital) of it. Fees are the plan's
  // one-off costs plus its weekly routine for each week of the horizon; hours likewise. Farm when the net
  // pays your hourly rate, Marginal when it pays a quarter of it, else Skip.
  const ASSUME = { share: 0.1, horizon: 90, hourly: 20 };
  function farmEconomics(row, plan, a) {
    const weeks = Math.round(a.horizon / 7), gross = (row.implied_value_usd * a.share * plan.capital) / (row.tvl_usd + plan.capital);
    const cost = plan.oneoff_cost + plan.weekly_cost * weeks, hours = (plan.oneoff_minutes + plan.weekly_minutes * weeks) / 60;
    const net = gross - cost, per = net / hours;
    return { gross, cost, hours, net, per_hour: per, verdict: net <= 0 || per < a.hourly / 4 ? 'Skip' : per >= a.hourly ? 'Farm' : 'Marginal' };
  }

  const api = { FAMILIES, TERMS, CANDIDATES, GROUPS, ASSUME, familyOf, exclusionOf, recordsToken, groupOf, prepare, fitMultiple, fitOdds, selectTerms, walkFolds, fitRadar, farmEconomics, boardChecksum };
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.RadarModel = api;
})(this);
