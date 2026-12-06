// The radar: the snapshot in, the ranked board (board.json) and the page's dataset (data.js) out.
// The value model lives in dashboard/model.js so the page runs the very same code; this file adds the
// costed farm plans (lib/farm.ts) and the farm economics at the default assumptions.

import { createRequire } from 'node:module';
import { farmPlan, stepLine, type Plan } from './farm.ts';
import type { Snapshot } from './snapshot.ts';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const RM: any = createRequire(import.meta.url)('../dashboard/model.js');

const r = (n: number, d: number): number => Math.round(n * 10 ** d) / 10 ** d;

export interface BoardRow {
  rank: number;
  rank_range: [number, number];
  slug: string;
  name: string;
  category: string | null;
  family: string;
  chains: string[];
  tvl_usd: number;
  change_7d: number | null;
  listed_at: string | null;
  days_on_record: number | null;
  group: 'watchlist' | 'early' | 'offlist';
  on_watchlist: boolean;
  token_status: 'records no token';
  namesake_with_token: string | null;
  implied_value_usd: number;
  value_if_launch_usd: number;
  token_odds: number;
  multiple: number;
  band_usd: { p10: number; p25: number; p75: number; p90: number };
  farm: { verdict: string; net_usd: number; net_per_hour_usd: number; gross_usd: number; cost_usd: number; hours: number; capital_usd: number; chain: string; hold_days: number };
  farm_steps: string[];
}

export function buildRadar(s: Snapshot): { board: Record<string, unknown>; rows: BoardRow[]; data: Record<string, unknown> } {
  const fit = RM.fitRadar(s, { boot: 200 });
  const A = RM.ASSUME;
  const plans: Record<string, Plan> = {};
  const rows: BoardRow[] = fit.rows.map((x: any): BoardRow => {
    const p = x.rec.p;
    const plan = farmPlan(p, A.horizon);
    plans[p.slug] = plan;
    const base = { implied_value_usd: x.implied, tvl_usd: p.tvl_usd };
    const e = RM.farmEconomics(base, plan, A);
    return {
      rank: x.rank,
      rank_range: [x.rank_lo, x.rank_hi],
      slug: p.slug,
      name: p.name,
      category: p.category,
      family: x.rec.fam,
      chains: p.chains,
      tvl_usd: p.tvl_usd,
      change_7d: p.change_7d,
      listed_at: p.listed_at,
      days_on_record: x.rec.days,
      group: x.rec.group,
      on_watchlist: x.rec.group === 'watchlist',
      token_status: 'records no token',
      namesake_with_token: x.namesake,
      implied_value_usd: x.implied,
      value_if_launch_usd: Math.round(x.launch),
      token_odds: r(x.odds, 4),
      multiple: r(x.multiple, 5),
      band_usd: { p10: x.band[0], p25: x.band[1], p75: x.band[2], p90: x.band[3] },
      farm: {
        verdict: e.verdict,
        net_usd: r(e.net, 2),
        net_per_hour_usd: r(e.per_hour, 2),
        gross_usd: r(e.gross, 2),
        cost_usd: r(e.cost, 2),
        hours: r(e.hours, 2),
        capital_usd: plan.capital,
        chain: plan.chain,
        hold_days: plan.hold_days,
      },
      farm_steps: plan.steps.map(stepLine),
    };
  });
  const checksum: string = RM.boardChecksum(rows);
  const total = rows.reduce((n, x) => n + x.implied_value_usd, 0);
  const validation = { multiple: strip(fit.multiple), odds: strip(fit.odds), peers: fit.peers, comparables: fit.comps.length };
  const board = {
    as_of: s.as_of,
    model: 'launch-x-odds-1',
    formula: 'implied_value_usd = value_if_launch_usd x token_odds; value_if_launch = TVL x exp(ridge fit of ln(mcap/TVL) on traded peers); token_odds = ridge logistic fit of "records a token" on peers',
    assumptions: { airdrop_share: A.share, horizon_days: A.horizon, hourly_usd: A.hourly },
    accounting: fit.groups,
    checksum,
    total_implied_usd: total,
    validation,
    rows,
  };
  const data = {
    as_of: s.as_of,
    source: s.source,
    floor_usd: s.floor_usd,
    snapshot: { as_of: s.as_of, floor_usd: s.floor_usd, watchlist: s.watchlist, protocols: s.protocols },
    checksum,
    total_implied_usd: total,
    validation,
    accounting: fit.groups,
    rows: rows.map(({ farm_steps: _, ...row }) => ({ ...row, plan: plans[row.slug] })),
  };
  return { board, rows, data };
}

/** The validation summary as board.json carries it: numbers rounded to 4 significant figures. */
function strip(m: any): unknown {
  return JSON.parse(JSON.stringify(m, (_k, v) => (typeof v === 'number' && !Number.isInteger(v) ? Number(v.toPrecision(4)) : v)));
}

/** Why the gate would refuse this board, or null. Mirrors the scorer's board_file, sorted_by_value, coverage and farm_steps rows. */
export function boardIssue(board: BoardRow[], s: Snapshot): string | null {
  if (board.length < 100 || board.length > 4000) return `${board.length} rows, not 100..4000`;
  const known = new Set(s.protocols.map((p) => p.slug));
  const slugs = new Set<string>();
  for (const x of board) {
    if (!known.has(x.slug)) return `invented slug ${x.slug}`;
    if (slugs.has(x.slug)) return `slug ${x.slug} twice`;
    slugs.add(x.slug);
    if (!Number.isSafeInteger(x.implied_value_usd) || x.implied_value_usd < 1 || x.implied_value_usd > 1e14) return `${x.slug}: implied ${x.implied_value_usd}`;
    if (x.farm_steps.length < 3 || x.farm_steps.length > 12) return `${x.slug}: ${x.farm_steps.length} farm steps`;
    for (const t of x.farm_steps) if (t.trim().length < 20 || t.trim().length > 600) return `${x.slug}: a step of ${t.trim().length} chars`;
  }
  const missing = s.watchlist.filter((w) => !slugs.has(w));
  if (missing.length > 0) return `watchlist not covered: ${missing.join(', ')}`;
  for (let i = 0; i < board.length; i++) {
    if (board[i]!.rank !== i + 1) return `rank ${board[i]!.rank} at position ${i + 1}`;
    if (i > 0 && board[i]!.implied_value_usd > board[i - 1]!.implied_value_usd) return `rank ${i + 1} is worth more than rank ${i}`;
  }
  if (new Set(board.map((x) => x.implied_value_usd)).size === 1) return 'every row has the same implied value';
  return null;
}
