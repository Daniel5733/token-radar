// Token Radar's page. It reads window.RADAR, which main.ts writes to ../data.js from lib/radar.ts, and
// never touches the network. Every number on screen comes from that dataset, and the page does not just
// trust it: recalibrate() re-derives each category's mcap/TVL multiple from the traded comparables the
// dataset carries, and recompute() rebuilds every row's implied value from its TVL, 7-day change and
// days on record. The "Model check" figure on the board counts the rows whose value the page rebuilt to
// the dollar. No protocol name appears in this file or in the model: only categories and figures.
(function () {
  'use strict';
  var R = window.RADAR;
  var app = document.getElementById('app');
  if (!R) return;
  var M = R.model;
  var BY = {};
  R.rows.forEach(function (r) { BY[r.slug] = r; });
  var COMP = {};
  R.comparables.forEach(function (c) { COMP[c.slug] = c; });

  // ------------------------------------------------------------------ the model, re-derived in the page
  var r4 = function (n) { return Math.round(n * 1e4) / 1e4; };
  var clamp = function (x, lo, hi) { return Math.min(hi, Math.max(lo, x)); };
  function quantile(s, q) { var at = (s.length - 1) * q, lo = Math.floor(at), hi = Math.ceil(at); return s[lo] + (s[hi] - s[lo]) * (at - lo); }
  function tier(logs, parent) {
    var s = logs.slice().sort(function (a, b) { return a - b; }), n = s.length, k = M.shrink_k;
    var med = n > 0 ? quantile(s, 0.5) : null;
    var half = n > 1 ? (quantile(s, 0.75) - quantile(s, 0.25)) / 2 : null;
    if (!parent) return { n: n, ratio: r4(Math.exp(med === null ? 0 : med)), spread: r4(half === null ? 0 : half) };
    var pl = Math.log(parent.ratio);
    return {
      n: n,
      ratio: r4(Math.exp(med === null ? pl : (n * med + k * pl) / (n + k))),
      spread: r4(half === null ? parent.spread : (n * half + k * parent.spread) / (n + k)),
    };
  }
  function recalibrate() {
    var lg = function (c) { return Math.log(clamp(c.ratio, M.ratio_clip[0], M.ratio_clip[1])); };
    var g = tier(R.comparables.map(lg), null), fam = {}, cat = {};
    Object.keys(R.calibration.families).forEach(function (f) {
      fam[f] = tier(R.comparables.filter(function (c) { return c.family === f; }).map(lg), g);
    });
    Object.keys(R.calibration.categories).forEach(function (k) {
      var name = k === '(none)' ? null : k;
      cat[k] = tier(R.comparables.filter(function (c) { return c.category === name; }).map(lg), fam[R.calibration.categories[k].family]);
    });
    return { global: g, families: fam, categories: cat };
  }
  function daysOn(listed) {
    if (!listed) return null;
    return Math.max(0, Math.floor((Date.parse(R.as_of + 'T00:00:00Z') - Date.parse(listed + 'T00:00:00Z')) / 86400000));
  }
  function recompute(row, cal) {
    var ratio = cal.categories[row.category === null ? '(none)' : row.category].ratio;
    var g = r4(clamp(row.change_7d === null ? 0 : row.change_7d, M.growth_clip[0], M.growth_clip[1]));
    var gf = r4(1 + (M.growth_weight * g) / 100);
    var d = daysOn(row.listed_at);
    var tf = r4(M.track_floor + (M.track_span * Math.min(d === null ? M.unknown_days : d, M.track_full_days)) / M.track_full_days);
    return { ratio: ratio, growth_pct: g, gf: gf, days: d, tf: tf, implied: Math.max(1, Math.round(row.tvl_usd * ratio * gf * tf)) };
  }
  var CAL = recalibrate();
  var CHECK = R.rows.filter(function (r) {
    var x = recompute(r, CAL);
    return x.implied === r.implied_value_usd && x.ratio === r.model.ratio && x.gf === r.model.growth_factor && x.tf === r.model.track_factor;
  }).length;
  var ORDERED = R.rows.every(function (r, i) { return r.rank === i + 1 && (i === 0 || r.implied_value_usd <= R.rows[i - 1].implied_value_usd); });

  // ------------------------------------------------------------------ formatting
  function usd(n) {
    if (n === null || n === undefined) return 'n/a';
    var a = Math.abs(n);
    if (a >= 1e9) return '$' + (n / 1e9).toFixed(2) + 'B';
    if (a >= 1e6) return '$' + (n / 1e6).toFixed(a >= 1e8 ? 0 : 1) + 'M';
    if (a >= 1e4) return '$' + Math.round(n / 1e3) + 'K';
    if (a >= 100) return '$' + Math.round(n).toLocaleString('en-US');
    if (a >= 1) return '$' + n.toFixed(2).replace(/\.00$/, '');
    return a > 0 ? '$' + n.toFixed(2) : '$0';
  }
  function pct(n) { return n === null || n === undefined ? 'n/a' : (n > 0 ? '+' : '') + n.toFixed(1) + '%'; }
  function age(d) { return d === null || d === undefined ? 'unknown' : d >= 365 ? (d / 365).toFixed(1) + ' yr' : d + ' d'; }
  function x(n) { return '×' + n.toFixed(n < 0.1 ? 4 : 3); }
  function chains(list, max) { return list.length <= max ? list.join(', ') : list.slice(0, max).join(', ') + ' +' + (list.length - max); }

  // A small DOM builder: h('td.r.num', {title: 'x'}, 'text', child) -> element. Text is never parsed as HTML.
  function h(sel, attrs) {
    var parts = sel.split('.'), el = document.createElement(parts[0] || 'div');
    if (parts.length > 1) el.className = parts.slice(1).join(' ');
    var kids = Array.prototype.slice.call(arguments, 2);
    if (attrs && (typeof attrs !== 'object' || attrs.nodeType || Array.isArray(attrs))) { kids.unshift(attrs); attrs = null; }
    while (kids.some(Array.isArray)) kids = [].concat.apply([], kids);
    if (attrs) Object.keys(attrs).forEach(function (k) {
      if (k === 'style') el.setAttribute('style', attrs[k]);
      else if (k.slice(0, 2) === 'on') el.addEventListener(k.slice(2), attrs[k]);
      else if (attrs[k] !== null && attrs[k] !== undefined && attrs[k] !== false) el.setAttribute(k, attrs[k] === true ? '' : attrs[k]);
    });
    kids.forEach(function (c) { if (c !== null && c !== undefined && c !== false) el.appendChild(typeof c === 'object' ? c : document.createTextNode(String(c))); });
    return el;
  }
  function delta(n) { return h('span.num.' + (n === null ? 'mute' : n >= 0 ? 'up' : 'down'), pct(n)); }

  // ------------------------------------------------------------------ routing: #/board?..., #/p/<slug>, #/traded, #/method
  function parseHash() {
    var raw = location.hash.replace(/^#\/?/, ''), q = raw.indexOf('?');
    var path = (q < 0 ? raw : raw.slice(0, q)).split('/'), params = {};
    if (q >= 0) raw.slice(q + 1).split('&').forEach(function (kv) {
      var i = kv.indexOf('=');
      if (i > 0) params[decodeURIComponent(kv.slice(0, i))] = decodeURIComponent(kv.slice(i + 1).replace(/\+/g, ' '));
    });
    return { view: path[0] || 'board', arg: path[1] ? decodeURIComponent(path[1]) : null, p: params };
  }
  var DEFAULT = { q: '', fam: '', cat: '', chain: '', wl: '', min: '', sort: 'rank', dir: 'asc' };
  function boardHash(st) {
    var out = [];
    Object.keys(DEFAULT).forEach(function (k) { if (st[k] && st[k] !== DEFAULT[k]) out.push(k + '=' + encodeURIComponent(st[k])); });
    return '#/board' + (out.length ? '?' + out.join('&') : '');
  }
  var last = '#/board';

  // ------------------------------------------------------------------ the board
  var COLS = [
    { k: 'rank', t: '#', get: function (r) { return r.rank; }, dir: 'asc' },
    { k: 'name', t: 'Protocol', get: function (r) { return r.name.toLowerCase(); }, dir: 'asc' },
    { k: 'tvl', t: 'TVL', r: 1, get: function (r) { return r.tvl_usd; } },
    { k: 'ch7', t: '7d TVL', r: 1, get: function (r) { return r.change_7d === null ? -1e9 : r.change_7d; } },
    { k: 'days', t: 'No token for', r: 1, get: function (r) { return r.days_on_record === null ? -1 : r.days_on_record; } },
    { k: 'mult', t: 'Multiple', r: 1, get: function (r) { return r.model.ratio; } },
    { k: 'implied', t: 'Implied value (band: P25–P75)', get: function (r) { return r.implied_value_usd; } },
    { k: 'farm', t: 'Farm on', get: function (r) { return r.farm_capital_usd; } },
  ];
  function options(values, all) {
    return [h('option', { value: '' }, all)].concat(values.map(function (v) { return h('option', { value: v }, v); }));
  }
  function uniq(list) { return list.filter(function (v, i) { return list.indexOf(v) === i; }).sort(); }

  function board(p) {
    var st = {};
    Object.keys(DEFAULT).forEach(function (k) { st[k] = p[k] !== undefined ? p[k] : DEFAULT[k]; });
    var go = function (patch) { Object.keys(patch).forEach(function (k) { st[k] = patch[k]; }); location.replace(boardHash(st)); };
    var q = st.q.toLowerCase(), min = Number(st.min) || 0;
    var rows = R.rows.filter(function (r) {
      return (!q || (r.name + ' ' + r.slug + ' ' + (r.category || '')).toLowerCase().indexOf(q) >= 0) &&
        (!st.fam || r.family === st.fam) && (!st.cat || r.category === st.cat) &&
        (!st.chain || r.chains.indexOf(st.chain) >= 0) && (!st.wl || r.on_watchlist === (st.wl === '1')) && r.tvl_usd >= min;
    });
    var col = COLS.filter(function (c) { return c.k === st.sort; })[0] || COLS[0], sign = st.dir === 'asc' ? 1 : -1;
    rows.sort(function (a, b) { var x1 = col.get(a), x2 = col.get(b); return (x1 < x2 ? -1 : x1 > x2 ? 1 : 0) * sign || a.rank - b.rank; });

    var c = R.counts, top = R.rows[0].implied_value_usd, bottom = R.rows[R.rows.length - 1].implied_value_usd;
    var span = Math.log(top) - Math.log(bottom);
    var pos = function (v) { return clamp((Math.log(Math.max(v, bottom)) - Math.log(bottom)) / span, 0, 1) * 100; };
    var figs = h('section.figs', { 'aria-label': 'Headline figures' },
      h('div.fig', h('b.num', String(c.board)), h('span', c.watchlist + ' watchlist + ' + c.below_floor + ' below the floor, all recording no token')),
      h('div.fig', h('b.num', usd(R.rows.reduce(function (n, r) { return n + r.implied_value_usd; }, 0))), h('span', 'implied value across the board')),
      h('div.fig', h('b.num', String(R.comparables.length)), h('span', 'traded tokens calibrate the multiples (CEX excluded)')),
      h('div.fig', h('b.num', x(R.calibration.global.ratio)), h('span', 'median mcap/TVL of every comparable')),
      h('div.fig.' + (CHECK === R.rows.length && ORDERED ? 'ok' : 'bad'), h('b.num', CHECK + '/' + R.rows.length), h('span', 'values rebuilt in this page to the dollar' + (ORDERED ? ', ranks in order' : ', RANK ORDER BROKEN'))));

    var fams = uniq(R.rows.map(function (r) { return r.family; }));
    // One lane per family: tokens that already trade (teal, the yardstick) against rows still to come (red, ranked).
    var lanes = h('section.lanes', { 'aria-label': 'Families: traded against still to come' }, fams.map(function (f) {
      var live = R.comparables.filter(function (c) { return c.family === f; }).length;
      var pre = R.rows.filter(function (r) { return r.family === f; });
      var val = pre.reduce(function (n, r) { return n + r.implied_value_usd; }, 0);
      return h('button.lane' + (st.fam === f ? '.on' : ''), { type: 'button', 'aria-pressed': st.fam === f ? 'true' : 'false', onclick: function () { go({ fam: st.fam === f ? '' : f, cat: '' }); } },
        h('b', f), h('span.num.psub', x(R.calibration.families[f].ratio) + ' · ' + usd(val) + ' to come'),
        h('div.split', h('i', { style: 'flex:' + live }), h('i', { style: 'flex:' + pre.length })),
        h('small', h('span.t', live + ' trade'), h('span.p', pre.length + ' record no token')));
    }));
    var cats = uniq(R.rows.filter(function (r) { return !st.fam || r.family === st.fam; }).map(function (r) { return r.category || '(none)'; }));
    var chainCount = {};
    R.rows.forEach(function (r) { r.chains.forEach(function (ch) { chainCount[ch] = (chainCount[ch] || 0) + 1; }); });
    var chainList = Object.keys(chainCount).filter(function (ch) { return chainCount[ch] >= 3; }).sort();
    var sel = function (key, list, all) {
      var s = h('select', { onchange: function () { var pt = {}; pt[key] = s.value; if (key === 'fam') pt.cat = ''; go(pt); } }, options(list, all));
      s.value = st[key];
      return s;
    };
    var search = h('input', { type: 'search', placeholder: 'Name, slug or category', value: st.q });
    var timer;
    search.addEventListener('input', function () { clearTimeout(timer); timer = setTimeout(function () { go({ q: search.value }); }, 250); });
    var wl = h('select', { onchange: function () { go({ wl: wl.value }); } }, h('option', { value: '' }, 'All rows'), h('option', { value: '1' }, 'Watchlist only'), h('option', { value: '0' }, 'Below the floor only'));
    wl.value = st.wl;
    var mn = h('select', { onchange: function () { go({ min: mn.value }); } }, options(['10000000', '25000000', '50000000', '100000000', '500000000'], 'Any TVL'));
    Array.prototype.forEach.call(mn.options, function (o) { if (o.value) o.textContent = usd(Number(o.value)) + '+'; });
    mn.value = st.min;
    var filters = h('div.filters',
      h('label', 'Search', search), h('label', 'Family', sel('fam', fams, 'All families')), h('label', 'Category', sel('cat', cats, 'All categories')),
      h('label', 'Chain', sel('chain', chainList, 'All chains')), h('label', 'Rows', wl), h('label', 'Min TVL', mn),
      h('button.reset', { type: 'button', onclick: function () { location.replace('#/board'); } }, 'Reset'),
      h('div.count', 'Showing ', h('b', String(rows.length)), ' of ' + R.rows.length + ' · ', h('b', usd(rows.reduce(function (n, r) { return n + r.implied_value_usd; }, 0))), ' implied'));

    var head = h('tr', COLS.map(function (cc) {
      var sorted = cc.k === st.sort;
      return h('th' + (cc.r ? '.r' : ''), { 'aria-sort': sorted ? (st.dir === 'asc' ? 'ascending' : 'descending') : null, scope: 'col' },
        h('button', { type: 'button', onclick: function () { go({ sort: cc.k, dir: sorted ? (st.dir === 'asc' ? 'desc' : 'asc') : cc.dir || 'desc' }); } }, cc.t));
    }));
    var body = h('tbody', rows.map(function (r) {
      var open = function () { location.hash = '#/p/' + encodeURIComponent(r.slug); };
      return h('tr', { tabindex: 0, onclick: open, onkeydown: function (e) { if (e.key === 'Enter') open(); } },
        h('td.rank', String(r.rank)),
        h('td', h('div', h('span.pname', r.name), r.on_watchlist ? h('span.tag.wl', { title: 'On the house watchlist' }, 'watchlist') : null),
          h('div.psub', (r.category || 'No category') + ' · ' + chains(r.chains, 3))),
        h('td.r.num', usd(r.tvl_usd)),
        h('td.r', delta(r.change_7d)),
        h('td.r.num', age(r.days_on_record)),
        h('td.r.num.mult', { title: r.model.ratio_comparables + ' traded comparables in ' + (r.category || 'its category') }, x(r.model.ratio)),
        h('td.valcell', h('div.val', h('span.num', usd(r.implied_value_usd)),
          h('div.bar', { title: 'Band ' + usd(r.implied_low_usd) + ' to ' + usd(r.implied_high_usd) },
            h('i.band', { style: 'left:' + pos(r.implied_low_usd).toFixed(1) + '%;width:' + (pos(r.implied_high_usd) - pos(r.implied_low_usd)).toFixed(1) + '%' }),
            h('i.fill', { style: 'width:' + pos(r.implied_value_usd).toFixed(1) + '%' })))),
        h('td', h('div.num', usd(r.farm_capital_usd) + ' on ' + r.farm_chain), h('div.psub', r.plan.steps.length + ' steps · ~' + usd(r.farm_cost_usd) + ' cost · ' + r.farm_hold_days + ' d')));
    }));
    var table = rows.length ? h('table.ledger', h('thead', head), body) : h('p.empty', 'No protocol matches these filters.');
    return [figs, lanes, filters, table];
  }

  // ------------------------------------------------------------------ one protocol
  function detail(slug) {
    var r = BY[slug];
    if (!r) return [h('a.back', { href: last }, '← Board'), h('p.empty', 'No protocol ' + slug + ' on this board.')];
    var x0 = recompute(r, CAL), catT = R.calibration.categories[r.category === null ? '(none)' : r.category], famT = R.calibration.families[r.family];
    var steps = [
      { l: 'TVL', s: 'as DefiLlama records it', f: '', v: r.tvl_usd },
      { l: 'Category multiple', s: (r.category || 'no category') + ': ' + catT.n + ' comparable' + (catT.n === 1 ? '' : 's') + (catT.median !== null ? ', own median ' + x(catT.median) : '') + '; ' + r.family + ' ' + x(famT.ratio) + ' (' + famT.n + ')', f: x(r.model.ratio), v: r.tvl_usd * r.model.ratio },
      { l: '7-day growth', s: pct(r.change_7d) + ' reported, clipped to ' + pct(r.model.growth_pct), f: x(r.model.growth_factor), v: r.tvl_usd * r.model.ratio * r.model.growth_factor },
      { l: 'Track record', s: age(r.days_on_record) + ' on record with no token' + (r.days_on_record === null ? ' (counted as ' + M.unknown_days + ' d)' : ''), f: x(r.model.track_factor), v: r.implied_value_usd },
    ];
    var maxV = Math.max.apply(null, steps.map(function (s) { return s.v; }));
    var fall = h('div.fall', steps.map(function (s, i) {
      return [h('div.lbl', s.l, h('small', s.s)), h('div.f.num', s.f), h('div.track' + (i === steps.length - 1 ? '.end' : ''), h('i', { style: 'width:' + (s.v / maxV * 100).toFixed(1) + '%' })), h('div.v.num', usd(s.v))];
    }).reduce(function (a, b) { return a.concat(b); }, []),
    h('div.lbl.sum', 'Implied value'), h('div.f.sum'), h('div.sum.psub', 'band ' + usd(r.implied_low_usd) + ' – ' + usd(r.implied_high_usd) + ' (pooled P25–P75 spread)'), h('div.v.num.sum', usd(r.implied_value_usd)));
    var ok = x0.implied === r.implied_value_usd;

    var cmpRows = r.comparables.map(function (s) { return COMP[s]; }).filter(Boolean);
    var cmp = h('table.mini', h('thead', h('tr', h('th', 'Traded comparable'), h('th', 'Category'), h('th.r', 'TVL'), h('th.r', 'Mcap'), h('th.r', 'Mcap/TVL'))),
      h('tbody', cmpRows.map(function (c) {
        return h('tr', h('td', c.name, c.symbol ? h('span.tag.live', c.symbol) : null), h('td.psub', c.category || ''), h('td.r.num', usd(c.tvl_usd)), h('td.r.num', usd(c.mcap_usd)), h('td.r.num', x(c.ratio)));
      }), h('tr.self', h('td', r.name, h('span.tag.pre', 'records no token')), h('td.psub', r.category || ''), h('td.r.num', usd(r.tvl_usd)), h('td.r.num', usd(r.implied_value_usd)), h('td.r.num', x(r.implied_value_usd / r.tvl_usd)))));

    // Sensitivity: the same record under other readings of the model, each one the formula with one input swapped.
    var base = r.tvl_usd * r.model.growth_factor * r.model.track_factor, gm = R.calibration.global.ratio;
    var readings = [
      ['Category multiple ' + x(r.model.ratio) + ' (used)', r.implied_value_usd, true],
      ['Family multiple ' + x(famT.ratio), base * famT.ratio],
      ['All-comparable median ' + x(gm), base * gm],
      ['Pooled P25 / P75 band', null, false, usd(r.implied_low_usd) + ' / ' + usd(r.implied_high_usd)],
      ['No growth adjustment', r.tvl_usd * r.model.ratio * r.model.track_factor],
      ['Two full years with no token', r.tvl_usd * r.model.ratio * r.model.growth_factor * (M.track_floor + M.track_span)],
    ];
    var sens = h('table.mini.sens', h('tbody', readings.map(function (rd) {
      return h('tr' + (rd[2] ? '.used' : ''), h('td', rd[0]), h('td.r.num', rd[3] || usd(Math.round(rd[1]))), h('td.r.num', rd[1] ? x(rd[1] / r.tvl_usd) + ' TVL' : ''));
    })));

    var pl = r.plan, hands = pl.total_minutes;
    var plan = h('table.mini.plan', h('thead', h('tr', h('th', '#'), h('th', 'Step'), h('th.r', 'Capital'), h('th.r', 'Cost'), h('th.r', 'Time'))),
      h('tbody', pl.steps.map(function (s, i) {
        return h('tr', h('td', String(i + 1)), h('td', h('div.act', s.act), h('div.cost', s.cost)), h('td.r.num', s.capital ? usd(s.capital) : '–'), h('td.r.num', usd(s.cost_usd)), h('td.r.num', s.time));
      })),
      h('tfoot', h('tr', h('td'), h('td', 'Whole plan, ' + pl.hold_days + ' days'), h('td.r.num', usd(pl.capital)), h('td.r.num', usd(pl.total_cost_usd)), h('td.r.num', (hands / 60).toFixed(1) + ' h'))));
    var share = pl.capital / r.tvl_usd;

    return [
      h('a.back', { href: last }, '← Back to the board'),
      h('section.dhead',
        h('div', h('h2', r.name, r.on_watchlist ? h('span.tag.wl', 'watchlist') : null, h('span.tag.pre', 'records no token')),
          h('div.psub', (r.category || 'No category') + ' · ' + r.family + ' · ' + r.chains.join(', ')),
          h('div.psub', 'Listed by DefiLlama ' + (r.listed_at || 'on an unrecorded day') + ' · TVL ' + usd(r.tvl_usd) + ' · 7d ' + pct(r.change_7d) + ' · slug ' + r.slug)),
        h('div.headline', h('div.rk', 'Rank ' + r.rank + ' of ' + R.rows.length + ' · implied value'), h('div.big', usd(r.implied_value_usd)),
          h('div.range.num', usd(r.implied_low_usd) + ' – ' + usd(r.implied_high_usd)))),
      h('div.cols',
        h('div',
          h('section.panel', h('h3', 'How the value is built'),
            h('p.note', 'TVL × multiple × growth × track record. ' + (ok ? 'Rebuilt in this page from the comparables: matches to the dollar.' : 'Rebuilt in this page: ' + usd(x0.implied) + ', which DIFFERS from the board.')), fall),
          h('section.panel', h('h3', 'Traded comparables'),
            h('p.note', 'Tokens that already trade, nearest in TVL within ' + (r.category || 'the family') + ', then ' + r.family + '. The shaded row is this protocol at its implied value.'), cmp),
          h('section.panel', h('h3', 'Other readings'), h('p.note', 'The same record with one input of the formula swapped.'), sens)),
        h('section.panel', h('h3', 'Farm plan'),
          h('p.note', 'Playbook: ' + pl.playbook + ' · chain ' + pl.chain + ' (cheapest of its first listed chains, ~' + usd(pl.gas) + ' a tx in ' + pl.native + ') · indicative figures, not live quotes.'),
          h('div.kv', h('div', h('b.num', usd(pl.capital)), h('span', 'capital at work')), h('div', h('b.num', usd(pl.total_cost_usd)), h('span', 'gas and fees, ' + (pl.total_cost_usd / pl.capital * 100).toFixed(2) + '%')),
            h('div', h('b.num', pl.hold_days + ' d'), h('span', (hands / 60).toFixed(1) + ' h hands-on')), h('div', h('b.num', (share * 100).toFixed(share < 0.0001 ? 5 : 4) + '%'), h('span', 'of its TVL'))),
          plan,
          h('p.note', { style: 'margin-top:12px' }, 'If 10% of the implied value went to depositors pro rata to TVL, this position’s share would be about ' + usd(share * r.implied_value_usd * 0.1) + '. That is arithmetic on the model, not a forecast that a token will launch.'))),
    ];
  }

  // ------------------------------------------------------------------ the traded comparables and the calibration
  function traded() {
    var used = {};
    R.rows.forEach(function (r) { var k = r.category === null ? '(none)' : r.category; used[k] = (used[k] || 0) + 1; });
    var cats = Object.keys(R.calibration.categories).filter(function (k) { return used[k] || R.calibration.categories[k].n; })
      .sort(function (a, b) { return (used[b] || 0) - (used[a] || 0) || (a < b ? -1 : 1); });
    var calT = h('table.mini', h('thead', h('tr', h('th', 'Category'), h('th', 'Family'), h('th.r', 'Comparables'), h('th.r', 'Own median'), h('th.r', 'Multiple used'), h('th.r', 'Board rows'), h('th.r', 'Page check'))),
      h('tbody', cats.map(function (k) {
        var t = R.calibration.categories[k], same = CAL.categories[k].ratio === t.ratio;
        return h('tr', h('td', k), h('td.psub', t.family), h('td.r.num', String(t.n)), h('td.r.num', t.median === null ? '–' : x(t.median)), h('td.r.num', x(t.ratio)), h('td.r.num', String(used[k] || 0)), h('td.r', same ? '✓' : 'differs'));
      })));
    var list = h('table.mini', h('thead', h('tr', h('th', 'Protocol'), h('th', 'Category'), h('th', 'Chains'), h('th.r', 'TVL'), h('th.r', 'Market cap'), h('th.r', 'Mcap/TVL'), h('th.r', '7d TVL'))),
      h('tbody', R.comparables.map(function (c) {
        return h('tr', h('td', c.name, c.symbol ? h('span.tag.live', c.symbol) : null), h('td.psub', c.category || ''), h('td.psub', chains(c.chains, 3)), h('td.r.num', usd(c.tvl_usd)), h('td.r.num', usd(c.mcap_usd)), h('td.r.num', x(c.ratio)), h('td.r', delta(c.change_7d)));
      })));
    return [
      h('section.figs', h('div.fig', h('b.num', String(R.comparables.length)), h('span', 'protocols whose token trades with a market cap')),
        h('div.fig', h('b.num', String(R.counts.token_no_mcap)), h('span', 'record a token but no market cap: neither ranked nor used')),
        h('div.fig', h('b.num', x(R.calibration.global.ratio)), h('span', 'global median multiple')),
        h('div.fig', h('b.num', String(Object.keys(R.calibration.families).length)), h('span', 'families that thin categories lean on')),
        h('div.fig', h('b.num', String(R.counts.set_aside)), h('span', 'record no token but are set aside by the house rule'))),
      h('div.cols', h('section.panel', h('h3', 'Calibration by category'), h('p.note', 'Own median of mcap/TVL, shrunk toward its family (K = ' + M.shrink_k + '). Check: the page re-derives each multiple from the list on the right.'), calT),
        h('section.panel', h('h3', 'Tokens that already trade'), h('p.note', 'Live tokens are the yardstick, never ranked on the board. Ratios clipped to ' + M.ratio_clip.join('–') + ' before pooling.'), list)),
    ];
  }

  function method() {
    var c = R.counts;
    return [h('article.prose',
      h('h2', 'What the board claims'),
      h('p', 'Each row is a protocol whose DefiLlama record carries no token: no market cap, no CoinGecko id, no ticker. The board says such a protocol records no token; a token its record does not carry may still exist. The implied value is what its token would be worth if it traded at the multiple its traded peers trade at today and its record stayed as it is. It does not say whether or when a token launches.'),
      h('p', 'The board holds all ' + c.watchlist + ' watchlist protocols and ' + c.below_floor + ' more below the $' + (R.floor_usd / 1e6) + 'M floor that pass the same rule (not a bridge, liquid staking, restaked BTC or CEX product, no version marker, no wrapped or staked name).'),
      h('h2', 'The formula'),
      h('code.formula', 'implied = TVL × multiple(category) × growth × track\n' +
        'multiple = exp((n·ln median_cat + K·ln multiple_family) / (n + K)),  K = ' + M.shrink_k + '\n' +
        'growth   = 1 + ' + M.growth_weight + ' × clip(change_7d, ' + M.growth_clip.join(', ') + ') / 100\n' +
        'track    = ' + M.track_floor + ' + ' + M.track_span + ' × min(days on record with no token, ' + M.track_full_days + ') / ' + M.track_full_days),
      h('p', 'Multiples come from the ' + R.comparables.length + ' protocols whose token trades with a market cap (exchanges excluded): each one’s market cap over TVL, clipped to ' + M.ratio_clip.join('–') + ' and pooled in log space. A category with many comparables keeps its own median; a thin one leans on its family’s; an empty one takes the family’s outright, and families lean on the all-comparable median (' + x(R.calibration.global.ratio) + '). The band is the family’s inter-quartile spread.'),
      h('p', 'Growth rewards a rising week and discounts a falling one, capped both ways so one noisy week cannot dominate. Track record rewards a protocol that has kept its TVL for longer without a token (a record with no listing day counts as ' + M.unknown_days + ' days).'),
      h('h2', 'The farm plans'),
      h('p', 'The category chooses the playbook (vault, lending, CDP, DEX, perps, prediction, RWA, synthetic dollar, chain, BTC staking, staking pool, Lightning, insurance, vote incentives, CeDeFi). The plan runs on the cheapest of the first three chains the record lists, sizes capital by TVL and keeps gas under 1% of it, holds 60 to 90 days by how long the record has run, and sets its exit alert on the TVL’s weekly move. Costs are indicative gas and fees per chain, not live quotes.'),
      h('h2', 'Check it yourself'),
      h('p', 'This page re-derives every multiple from the comparables and rebuilds every implied value: ' + CHECK + ' of ' + R.rows.length + ' match to the dollar, and the ranks run 1..' + R.rows.length + ' with value never rising: ' + (ORDERED ? 'yes' : 'no') + '.'),
      h('p.psub', 'Source: ' + R.source + ' · snapshot ' + R.as_of + ' · model ' + M.version + '.'))];
  }

  // ------------------------------------------------------------------ render
  function render() {
    var r = parseHash(), view = r.view === 'p' ? 'board' : r.view;
    var out = r.view === 'p' ? detail(r.arg) : r.view === 'traded' ? traded() : r.view === 'method' ? method() : board(r.p);
    if (r.view === 'board') last = location.hash || '#/board';
    Array.prototype.forEach.call(document.querySelectorAll('.tabs a'), function (a) { a.setAttribute('aria-current', a.getAttribute('data-view') === view ? 'page' : 'false'); });
    var keep = document.activeElement && document.activeElement.type === 'search';
    app.textContent = '';
    out.forEach(function (n) { app.appendChild(n); });
    if (r.view === 'p') { window.scrollTo(0, 0); app.focus({ preventScroll: true }); } else if (r.view === 'board' && keep) {
      var s = app.querySelector('input[type="search"]'); s.focus(); s.setSelectionRange(s.value.length, s.value.length);
    }
  }
  document.getElementById('dek').textContent = R.rows.length + ' protocols that record no token, ranked by what their token would be worth if the record held — and how to farm each one.';
  document.getElementById('foot').textContent = 'Snapshot ' + R.as_of + ' · ' + R.counts.protocols + ' protocols · implied values are this board’s own claim, not a forecast · model ' + M.version;
  window.addEventListener('hashchange', render);
  render();
})();
