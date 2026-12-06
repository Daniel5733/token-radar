# Token Radar: where the page's numbers come from

The page is static. `main.ts` reads `/input/snapshot.json`, builds the board with the code in `lib/`, writes
`/output/board.json` and `/output/data.js` (`window.RADAR`), and this page renders that dataset.
Nothing is fetched and no protocol is named in any rule: categories and figures only.

## Value model (lib/model.ts)

- `comparablesOf`: every protocol whose record carries a traded token (`mcap_usd > 0`), exchanges (CEX)
  excluded. 119 on this snapshot. Each gives `mcap / TVL`, clipped to 0.01..10.
- `calibrate`: median log-ratio per category, shrunk toward its family, families toward the global
  median: `exp((n ln m + 3 ln parent) / (n + 3))`. Thin categories lean on their family, empty ones take
  it outright. Half the pooled log inter-quartile range gives the low/high band.
- `valueOf`: `implied = TVL x multiple x growth x track`, with
  `growth = 1 + 0.6 x clip(change_7d, -25, 40) / 100` and
  `track = 0.70 + 0.45 x min(days on record with no token, 730) / 730` (no `listed_at`: 365 days).
- `boardUniverse`: all 40 watchlist slugs plus every protocol that records no token and passes the
  house watchlist rule without its floor (no bridge / liquid staking / restaked BTC / CEX category, no
  version marker, no wrapped or staked name, no exchange prefix): 198 rows, ranked by implied value.
- `nearestComparables`: up to five traded protocols, same category first, then family, by TVL distance.

`app.js` does not take these on trust: `recalibrate()` re-derives every multiple from the comparables in
the dataset and `recompute()` rebuilds every implied value; the board's "Model check" counts exact matches.

## Farm plans (lib/farm.ts)

- `farmPlan`: the category picks a playbook (vault, lending, CDP, DEX, perps, prediction, RWA, synthetic
  dollar, chain, BTC staking, staking pool, Lightning, insurance, vote incentives, CeDeFi).
- `farmChain`: the cheapest of the first three chains the record lists, from a per-chain gas table
  (indicative USD per transaction).
- Capital: $500 / $1,000 / $2,500 / $5,000 by TVL tier, raised until the plan's gas is under 1% of it.
- Hold: 90 days for a record under 180 days old, 75 under a year, else 60. Exit alert: TVL down 20% in a week.
- Every step carries capital, cost (gas x transactions, plus fees or premiums) and time; `board.json`
  carries the same steps as text.
