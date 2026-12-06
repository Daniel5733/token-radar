// The sealed snapshot: its shape, a strict parser, and the date arithmetic the model needs.
// Nothing here knows any protocol by name; it only reads the ten fields DefiLlama's record carries.

export interface Protocol {
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  change_7d: number | null;
  mcap_usd: number | null;
  listed_at: string | null;
  gecko_id: string | null;
  symbol: string | null;
}

export interface Snapshot {
  as_of: string;
  source: string;
  floor_usd: number;
  protocols: Protocol[];
  watchlist: string[];
}

const DAY_MS = 86_400_000;
const DATE = /^\d{4}-\d{2}-\d{2}$/;

function fail(msg: string): never {
  throw new Error(`snapshot: ${msg}`);
}

const str = (v: unknown): string | null => (typeof v === 'string' && v.length > 0 ? v : null);
const num = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null);

/** Parse the snapshot text, refusing anything the model cannot score. */
export function parseSnapshot(text: string): Snapshot {
  const raw = JSON.parse(text) as Record<string, unknown>;
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) fail('not a JSON object');
  const as_of = str(raw.as_of);
  if (as_of === null || !DATE.test(as_of)) fail('as_of is not a YYYY-MM-DD date');
  const floor = num(raw.floor_usd);
  if (floor === null || floor <= 0) fail('floor_usd is missing');
  if (!Array.isArray(raw.protocols)) fail('protocols is not an array');
  if (!Array.isArray(raw.watchlist)) fail('watchlist is not an array');
  const seen = new Set<string>();
  const protocols: Protocol[] = raw.protocols.map((v: unknown, i: number) => {
    const p = v as Record<string, unknown>;
    const slug = str(p?.slug);
    const name = str(p?.name);
    const tvl = num(p?.tvl_usd);
    if (slug === null || name === null || tvl === null) fail(`protocol ${i} lacks slug, name or tvl_usd`);
    if (seen.has(slug)) fail(`slug ${slug} appears twice`);
    seen.add(slug);
    const listed = str(p.listed_at);
    return {
      slug,
      name,
      category: str(p.category),
      chains: Array.isArray(p.chains) ? p.chains.filter((c): c is string => typeof c === 'string' && c.length > 0) : [],
      tvl_usd: tvl,
      change_7d: num(p.change_7d),
      mcap_usd: num(p.mcap_usd),
      listed_at: listed !== null && DATE.test(listed) ? listed : null,
      gecko_id: str(p.gecko_id),
      symbol: str(p.symbol),
    };
  });
  const watchlist = (raw.watchlist as unknown[]).filter((s): s is string => typeof s === 'string');
  for (const s of watchlist) if (!seen.has(s)) fail(`watchlist slug ${s} is not among the protocols`);
  return { as_of, source: str(raw.source) ?? '', floor_usd: floor, protocols, watchlist };
}

/** Whole days from listed_at to as_of (never negative); null when the record carries no listing day. */
export function daysOnRecord(asOf: string, listedAt: string | null): number | null {
  if (listedAt === null) return null;
  const d = Math.floor((Date.parse(`${asOf}T00:00:00Z`) - Date.parse(`${listedAt}T00:00:00Z`)) / DAY_MS);
  return Number.isFinite(d) ? Math.max(0, d) : null;
}

/** The record carries no token at all: no market cap, no CoinGecko id, no ticker. */
export const recordsNoToken = (p: Protocol): boolean => p.mcap_usd === null && p.gecko_id === null && p.symbol === null;

/** The record carries a traded token with a positive market cap: a comparable for calibration. */
export const tradesWithMcap = (p: Protocol): boolean => p.mcap_usd !== null && p.mcap_usd > 0 && p.tvl_usd > 0;

/** Deterministic string order (code units), independent of locale. */
export const byCode = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);
