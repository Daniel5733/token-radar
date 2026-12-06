// The radar: the snapshot in, the ranked board (board.json) and the page's dataset (data.js) out.

import { farmPlan, stepLine, type Plan } from './farm.ts';
import { boardUniverse, calibrate, comparablesOf, exclusionOf, familyOf, MODEL, nearestComparables, valueOf, type Calibration, type Comparable } from './model.ts';
import { byCode, recordsNoToken, tradesWithMcap, type Snapshot } from './snapshot.ts';

export interface BoardRow {
  rank: number;
  slug: string;
  name: string;
  category: string | null;
  family: string;
  chains: string[];
  tvl_usd: number;
  change_7d: number | null;
  listed_at: string | null;
  days_on_record: number | null;
  on_watchlist: boolean;
  token_status: 'records no token';
  implied_value_usd: number;
  implied_low_usd: number;
  implied_high_usd: number;
  model: { ratio: number; ratio_comparables: number; growth_pct: number; growth_factor: number; track_factor: number };
  comparables: string[];
  farm_chain: string;
  farm_capital_usd: number;
  farm_cost_usd: number;
  farm_hold_days: number;
  farm_steps: string[];
}

export interface Radar {
  board: BoardRow[];
  data: {
    as_of: string;
    source: string;
    floor_usd: number;
    model: typeof MODEL;
    counts: { protocols: number; watchlist: number; board: number; below_floor: number; traded: number; token_no_mcap: number; set_aside: number };
    calibration: Calibration;
    rows: (Omit<BoardRow, 'farm_steps'> & { plan: Plan })[];
    comparables: Comparable[];
  };
}

export function buildRadar(s: Snapshot): Radar {
  const comps = comparablesOf(s);
  const cal = calibrate(s, comps);
  const watch = new Set(s.watchlist);
  const scored = boardUniverse(s).map((p) => ({ p, v: valueOf(p, s.as_of, cal) }));
  scored.sort((a, b) => b.v.implied - a.v.implied || byCode(a.p.slug, b.p.slug));
  const rows = scored.map(({ p, v }, i) => {
    const plan = farmPlan(p, v.days);
    const tier = cal.categories[p.category ?? '(none)']!;
    const row: Omit<BoardRow, 'farm_steps'> = {
      rank: i + 1,
      slug: p.slug,
      name: p.name,
      category: p.category,
      family: familyOf(p.category),
      chains: p.chains,
      tvl_usd: p.tvl_usd,
      change_7d: p.change_7d,
      listed_at: p.listed_at,
      days_on_record: v.days,
      on_watchlist: watch.has(p.slug),
      token_status: 'records no token',
      implied_value_usd: v.implied,
      implied_low_usd: v.low,
      implied_high_usd: v.high,
      model: { ratio: v.ratio, ratio_comparables: tier.n, growth_pct: v.growth_pct, growth_factor: v.growth_factor, track_factor: v.track_factor },
      comparables: nearestComparables(p, comps),
      farm_chain: plan.chain,
      farm_capital_usd: plan.capital,
      farm_cost_usd: plan.total_cost_usd,
      farm_hold_days: plan.hold_days,
    };
    return { row, plan };
  });
  const board: BoardRow[] = rows.map(({ row, plan }) => ({ ...row, farm_steps: plan.steps.map(stepLine) }));
  const traded = s.protocols.filter(tradesWithMcap).length;
  return {
    board,
    data: {
      as_of: s.as_of,
      source: s.source,
      floor_usd: s.floor_usd,
      model: MODEL,
      counts: {
        protocols: s.protocols.length,
        watchlist: s.watchlist.length,
        board: board.length,
        below_floor: board.filter((r) => !r.on_watchlist).length,
        traded,
        token_no_mcap: s.protocols.filter((p) => !recordsNoToken(p) && !tradesWithMcap(p)).length,
        set_aside: s.protocols.filter((p) => recordsNoToken(p) && !watch.has(p.slug) && exclusionOf(p) !== null).length,
      },
      calibration: cal,
      rows: rows.map(({ row, plan }) => ({ ...row, plan })),
      comparables: comps,
    },
  };
}

/** Why the gate would refuse this board, or null. Mirrors the scorer's board_file, sorted_by_value, coverage and farm_steps rows. */
export function boardIssue(board: BoardRow[], s: Snapshot): string | null {
  if (board.length < 100 || board.length > 4000) return `${board.length} rows, not 100..4000`;
  const known = new Set(s.protocols.map((p) => p.slug));
  const slugs = new Set<string>();
  for (const r of board) {
    if (!known.has(r.slug)) return `invented slug ${r.slug}`;
    if (slugs.has(r.slug)) return `slug ${r.slug} twice`;
    slugs.add(r.slug);
    if (!Number.isSafeInteger(r.implied_value_usd) || r.implied_value_usd < 1 || r.implied_value_usd > 1e14) return `${r.slug}: implied ${r.implied_value_usd}`;
    if (r.farm_steps.length < 3 || r.farm_steps.length > 12) return `${r.slug}: ${r.farm_steps.length} farm steps`;
    for (const t of r.farm_steps) if (t.trim().length < 20 || t.trim().length > 600) return `${r.slug}: a step of ${t.trim().length} chars`;
  }
  const missing = s.watchlist.filter((w) => !slugs.has(w));
  if (missing.length > 0) return `watchlist not covered: ${missing.join(', ')}`;
  for (let i = 0; i < board.length; i++) {
    if (board[i]!.rank !== i + 1) return `rank ${board[i]!.rank} at position ${i + 1}`;
    if (i > 0 && board[i]!.implied_value_usd > board[i - 1]!.implied_value_usd) return `rank ${i + 1} is worth more than rank ${i}`;
  }
  if (new Set(board.map((r) => r.implied_value_usd)).size === 1) return 'every row has the same implied value';
  return null;
}
