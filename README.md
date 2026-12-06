# Token Radar

[![make.fun · token-radar-01](https://make.fun/badge/token-radar-01.svg)](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![rank](https://make.fun/badge/token-radar-01/Daniel5733/token-radar/rank.svg)](https://make.fun/bounty/token-radar-01/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![reward](https://make.fun/badge/token-radar-01/Daniel5733/token-radar/reward.svg)](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)

Entry for the make.fun bounty [Build the best token launch radar](https://make.fun/bounty/token-radar-01).


An entry for make.fun's "Build the best token launch radar" bounty (token-radar-01). It ranks protocols
whose DefiLlama record carries no token by what that token would be worth if the record held, separates
them from the tokens that already trade, and gives each one a costed farm plan.

Node 22, standard library only, no network, deterministic.

```sh
mkdir -p out
MAKEFUN_OUTPUT_DIR=out node main.ts --input path/to/snapshot.json   # writes out/board.json, data.js, dashboard/, screenshots/, dossier.json
node tools/check.ts out path/to/snapshot.json                        # replays the gate's seven rows
node tools/shoot.mjs out                                             # re-renders screenshots/ with headless Chrome
```

In the grader it reads `/input/snapshot.json` and writes `/output`.

## The model

1. **Comparables.** Every protocol whose record carries a traded token (`mcap_usd > 0`, exchanges
   excluded) gives a market-cap-to-TVL ratio, clipped to 0.01..10.
2. **Multiples.** For each category, the median log-ratio is shrunk toward its family's (vaults, credit,
   dollars & RWA, trading, chains & staking, other), and each family's toward the all-comparable median:
   `exp((n ln m + K ln parent) / (n + K))`, K = 3. A category with many traded peers keeps its own
   multiple, a thin one leans on its family, and an empty one takes the family's outright. The pooled
   inter-quartile spread gives a low/high band.
3. **Implied value** = TVL x category multiple x growth x track record:
   - growth = 1 + 0.6 x clip(7-day TVL change, -25%, +40%), a 0.85..1.24 factor;
   - track record = 0.70 + 0.45 x min(days on record with no token, 730) / 730, a 0.70..1.15 factor
     (a record with no `listed_at` counts as 365 days).

The board holds all watchlist protocols plus every other protocol that records no token and passes the
house's watchlist rule without its $50M floor. No protocol is named anywhere in the rules. The page
re-derives every multiple and every implied value from the dataset and shows how many match.

A protocol on the board *records no token*: its DefiLlama record carries no market cap, CoinGecko id or
ticker. A token the record does not carry may still exist. Implied values are this board's own claim,
not a forecast that a token will launch.

## Farm plans

The category picks a playbook; the plan runs on the cheapest of the first three chains the record lists
(from a per-chain gas table), sizes capital by TVL so that gas stays under 1% of it, holds 60 to 90 days
depending on how long the record has run, and sets an exit alert on a 20% weekly TVL drop. Every step
states its capital, its cost (transactions x gas, plus fees or premiums) and its time. Costs are
indicative, not live quotes.

## Layout

- `main.ts`: the entrypoint.
- `lib/snapshot.ts`, `lib/model.ts`, `lib/farm.ts`, `lib/radar.ts`: parsing, valuation, farm plans, board.
- `dashboard/`: the static page (no framework, no network).
- `screenshots/`: board, detail view and filtered view, rendered from the built page.
- `vendor/makefun-board.ts`: make.fun's dossier library, unchanged.
- `tools/`: the gate check and the screenshot renderer.

MIT licensed.
