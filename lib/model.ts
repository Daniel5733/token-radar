// The value model: what a protocol's token would be worth if its record stayed as it is.
//
// 1. Calibrate. Every protocol whose record carries a traded token (mcap_usd > 0, CEX excluded: an
//    exchange token is not priced on the assets it holds) is a comparable. Its mcap/TVL ratio is
//    clipped to [0.01, 10] and taken in log space.
// 2. Pool. For each category the median log-ratio is shrunk toward its family's, and each family's toward
//    the all-comparable median: r = exp((n * ln m + K * ln parent) / (n + K)), K = 3. A category with
//    many comparables keeps its own multiple; a thin one leans on its family; an empty one takes the
//    parent outright. The family's inter-quartile spread (shrunk the same way) gives the low/high band.
// 3. Value. implied = TVL x category ratio x growth factor x track-record factor, where
//      growth factor = 1 + 0.6 x clamp(change_7d, -25, +40) / 100            (0.85 .. 1.24)
//      track factor  = 0.70 + 0.45 x min(days on record with no token, 730) / 730   (0.70 .. 1.15)
//    A missing change_7d counts as 0; a missing listed_at counts as 365 days.
//
// No protocol is named anywhere in the model: categories map to families, and figures do the rest.

import { byCode, daysOnRecord, recordsNoToken, tradesWithMcap, type Protocol, type Snapshot } from './snapshot.ts';

export const MODEL = {
  version: 'comparables-2',
  ratio_clip: [0.01, 10] as [number, number],
  shrink_k: 3,
  growth_clip: [-25, 40] as [number, number],
  growth_weight: 0.6,
  track_floor: 0.7,
  track_span: 0.45,
  track_full_days: 730,
  unknown_days: 365,
};

/** Categories grouped by what the protocol does, so thin categories borrow from their neighbours. */
const FAMILY_OF: Record<string, string> = {};
const FAMILIES: Record<string, string[]> = {
  'Vaults & curation': ['Risk Curators', 'Onchain Capital Allocator', 'Yield Aggregator', 'Yield', 'Liquidity Manager', 'Farm', 'Leveraged Farming', 'Options Vault', 'Indexes'],
  Credit: ['Lending', 'CDP', 'CDP Manager', 'Collateral Markets', 'Collateral Management', 'Uncollateralized Lending', 'Insurance'],
  'Dollars & RWA': ['RWA', 'Basis Trading', 'Stablecoin Wrapper', 'Dual-Token Stablecoin', 'Algo-Stables', 'Stablecoin Issuer', 'CeDeFi', 'Reserve Currency', 'Payments', 'Crypto Card Issuer'],
  Trading: ['Dexs', 'Derivatives', 'Prediction Market', 'Options', 'Interest Rate Derivatives', 'Synthetics', 'OTC Marketplace', 'NFT Marketplace', 'Launchpad'],
  'Chains & staking': ['Chain', 'Restaking', 'Staking Pool', 'Liquid Staking', 'Liquid Restaking', 'Restaked BTC', 'Anchor BTC', 'Decentralized BTC', 'Bridge', 'Cross Chain Bridge', 'Canonical Bridge', 'Governance Incentives'],
};
for (const [fam, cats] of Object.entries(FAMILIES)) for (const c of cats) FAMILY_OF[c] = fam;
export const familyOf = (category: string | null): string => (category !== null ? FAMILY_OF[category] : undefined) ?? 'Other';

/** The house's watchlist rule without its floor (and without parentProtocol, which the snapshot does not carry). */
const SET_ASIDE_CATEGORIES = new Set(['Bridge', 'Canonical Bridge', 'Liquid Staking', 'Liquid Restaking', 'Restaked BTC', 'CEX']);
const VERSIONED = /\s(V\d+(\.\d+)?|v\d+(\.\d+)?|\d+\.\d+)$/;
const WRAPPED = /\b(wrapped|staked|staking)\b/i;
const EXCHANGE = /^(Binance|Coinbase|Bybit|Kraken|Bitget|OKX|Bitfinex|Gemini)\b/;

export type Exclusion = 'set-aside category' | 'version marker' | 'wrapped or staked product' | 'exchange product' | null;
export function exclusionOf(p: Protocol): Exclusion {
  if (p.category !== null && SET_ASIDE_CATEGORIES.has(p.category)) return 'set-aside category';
  if (VERSIONED.test(p.name)) return 'version marker';
  if (WRAPPED.test(p.name)) return 'wrapped or staked product';
  if (EXCHANGE.test(p.name)) return 'exchange product';
  return null;
}

const r4 = (n: number): number => Math.round(n * 1e4) / 1e4;
const clamp = (x: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, x));

/** Linear-interpolated quantile of an ascending array. */
function quantile(sorted: number[], q: number): number {
  const at = (sorted.length - 1) * q;
  const lo = Math.floor(at);
  const hi = Math.ceil(at);
  return sorted[lo]! + (sorted[hi]! - sorted[lo]!) * (at - lo);
}

export interface Tier {
  n: number;
  /** exp(median log-ratio) of this tier's own comparables, null when it has none. */
  median: number | null;
  /** The pooled multiple the model uses, after shrinking toward the parent tier. */
  ratio: number;
  /** Half the pooled log inter-quartile range: the band is ratio x e^(+-spread). */
  spread: number;
}

export interface Calibration {
  global: Tier;
  families: Record<string, Tier>;
  categories: Record<string, Tier & { family: string }>;
  comparables: number;
}

export interface Comparable {
  slug: string;
  name: string;
  category: string | null;
  family: string;
  chains: string[];
  symbol: string | null;
  tvl_usd: number;
  mcap_usd: number;
  ratio: number;
  change_7d: number | null;
}

export function comparablesOf(s: Snapshot): Comparable[] {
  return s.protocols
    .filter((p) => tradesWithMcap(p) && p.category !== 'CEX')
    .map((p) => ({
      slug: p.slug,
      name: p.name,
      category: p.category,
      family: familyOf(p.category),
      chains: p.chains,
      symbol: p.symbol,
      tvl_usd: p.tvl_usd,
      mcap_usd: p.mcap_usd!,
      ratio: r4(p.mcap_usd! / p.tvl_usd),
      change_7d: p.change_7d,
    }))
    .sort((a, b) => b.mcap_usd - a.mcap_usd || byCode(a.slug, b.slug));
}

function tierOf(logs: number[], parent: { ratio: number; spread: number } | null): Tier {
  const k = MODEL.shrink_k;
  const sorted = [...logs].sort((a, b) => a - b);
  const n = sorted.length;
  const med = n > 0 ? quantile(sorted, 0.5) : null;
  const half = n > 1 ? (quantile(sorted, 0.75) - quantile(sorted, 0.25)) / 2 : null;
  if (parent === null) return { n, median: med === null ? null : r4(Math.exp(med)), ratio: r4(Math.exp(med ?? 0)), spread: r4(half ?? 0) };
  const pl = Math.log(parent.ratio);
  const logRatio = med === null ? pl : (n * med + k * pl) / (n + k);
  const spread = half === null ? parent.spread : (n * half + k * parent.spread) / (n + k);
  return { n, median: med === null ? null : r4(Math.exp(med)), ratio: r4(Math.exp(logRatio)), spread: r4(spread) };
}

/** The multiples: global, then each family, then each category the snapshot names. */
export function calibrate(s: Snapshot, comps: Comparable[]): Calibration {
  const [lo, hi] = MODEL.ratio_clip;
  const logOf = (c: Comparable): number => Math.log(clamp(c.ratio, lo, hi));
  const global = tierOf(comps.map(logOf), null);
  const famNames = [...new Set([...Object.keys(FAMILIES), 'Other'])].sort(byCode);
  const families: Record<string, Tier> = {};
  for (const f of famNames) families[f] = tierOf(comps.filter((c) => c.family === f).map(logOf), global);
  const catNames = [...new Set(s.protocols.map((p) => p.category ?? '(none)'))].sort(byCode);
  const categories: Calibration['categories'] = {};
  for (const c of catNames) {
    const cat = c === '(none)' ? null : c;
    const family = familyOf(cat);
    categories[c] = { ...tierOf(comps.filter((x) => x.category === cat).map(logOf), families[family]!), family };
  }
  return { global, families, categories, comparables: comps.length };
}

export interface Valuation {
  ratio: number;
  growth_pct: number;
  growth_factor: number;
  days: number | null;
  track_factor: number;
  implied: number;
  low: number;
  high: number;
}

/** One protocol's implied value from its own figures and its category's multiple. */
export function valueOf(p: Protocol, asOf: string, cal: Calibration): Valuation {
  const tier = cal.categories[p.category ?? '(none)']!;
  const growth_pct = r4(clamp(p.change_7d ?? 0, MODEL.growth_clip[0], MODEL.growth_clip[1]));
  const growth_factor = r4(1 + (MODEL.growth_weight * growth_pct) / 100);
  const days = daysOnRecord(asOf, p.listed_at);
  const track_factor = r4(MODEL.track_floor + (MODEL.track_span * Math.min(days ?? MODEL.unknown_days, MODEL.track_full_days)) / MODEL.track_full_days);
  const exact = p.tvl_usd * tier.ratio * growth_factor * track_factor;
  const implied = Math.max(1, Math.round(exact));
  return {
    ratio: tier.ratio,
    growth_pct,
    growth_factor,
    days,
    track_factor,
    implied,
    low: Math.max(1, Math.round(exact * Math.exp(-tier.spread))),
    high: Math.max(1, Math.round(exact * Math.exp(tier.spread))),
  };
}

/** The traded protocols nearest a pre-token one: same category first, then family, by closeness of TVL. */
export function nearestComparables(p: Protocol, comps: Comparable[], max = 5): string[] {
  const fam = familyOf(p.category);
  const dist = (c: Comparable): number => Math.abs(Math.log(c.tvl_usd / Math.max(1, p.tvl_usd)));
  const pick = (pool: Comparable[]): Comparable[] => [...pool].sort((a, b) => dist(a) - dist(b) || byCode(a.slug, b.slug));
  const same = pick(comps.filter((c) => p.category !== null && c.category === p.category));
  const kin = pick(comps.filter((c) => c.family === fam && c.category !== p.category));
  return [...same, ...kin].slice(0, max).map((c) => c.slug);
}

/** Which pre-token protocols the board ranks: the whole watchlist, plus every protocol the house rule keeps below its floor. */
export function boardUniverse(s: Snapshot): Protocol[] {
  const watch = new Set(s.watchlist);
  return s.protocols.filter((p) => watch.has(p.slug) || (recordsNoToken(p) && exclusionOf(p) === null));
}
