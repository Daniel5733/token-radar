# Token Radar

[![make.fun · token-radar-01](https://make.fun/badge/token-radar-01.svg)](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![rank](https://make.fun/badge/token-radar-01/Daniel5733/token-radar/rank.svg)](https://make.fun/bounty/token-radar-01/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![reward](https://make.fun/badge/token-radar-01/Daniel5733/token-radar/reward.svg)](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)

Entry for the make.fun bounty [Build the best token launch radar](https://make.fun/bounty/token-radar-01).


An entry for make.fun's "Build the best token launch radar" bounty (token-radar-01). It ranks protocols
whose DefiLlama record carries no token by what that token would be worth if the record held, tests that
value on held-out peers, separates them from the tokens that already trade, and gives each one a costed
farm plan with a Farm / Marginal / Skip verdict.

Node 22, standard library only, no network, deterministic (two runs write identical bytes), under a second.

```sh
mkdir -p out
MAKEFUN_OUTPUT_DIR=out node main.ts --input path/to/snapshot.json   # writes out/board.json, data.js, dashboard/, screenshots/, dossier.json
node tools/check.ts out path/to/snapshot.json                        # replays the gate's seven rows, plus the 64 KB and uncut-dossier budgets
node tools/shoot.mjs out                                             # re-renders screenshots/ with headless Chrome
```

In the grader it reads `/input/snapshot.json` and writes `/output`.

## The model (`dashboard/model.js`)

The model lives in one plain-JS file that both `main.ts` and the page run. The page refits everything
from the snapshot rows in `data.js` and checks the board against its own refit.

    implied value = value if launched × token odds

- **Value if launched** (`fitMultiple`): TVL × exp(ridge least squares of ln(mcap/TVL)), fitted on the
  119 protocols whose token trades with a market cap (exchanges excluded, ratio clipped to ×0.01–×10).
- **Token odds** (`fitOdds`): ridge logistic regression of "the record carries a token", fitted on the
  442 protocols that pass the house watchlist rule (token or not).
- **Term selection** (`selectTerms`): candidates are size (ln TVL), age (days since `listed_at`, plus an
  unlisted flag), 7-day TVL growth, chain count, family, category (both shrunk toward the pooled value
  by a ridge penalty K, tuned by `tuneK`) and a placebo (a hash of the slug). Starting from the flat
  model, a term joins only if it cuts the leave-one-out loss by 1% or more **and** cuts the walk-forward
  loss (fit on protocols listed before each of the last four tenths of listing dates, scored on that
  tenth). Leave-one-out is exact for least squares and one Newton step for the logistic fit.
- On this snapshot the multiple keeps **size** (held-out miss ×3.39 against ×4.86 flat in leave-one-out,
  ×2.99 against ×4.62 walk-forward); the odds keep **size, age, growth and category** (Brier 0.193
  against 0.249 for the base rate, AUC 0.77; walk-forward 0.213 against 0.304). The placebo is rejected
  by both.
- **Ranges**: P10/P25/P75/P90 bands from leave-one-out residual quantiles; 50% of held-out peers fall
  inside the 50% band and 79% inside the 80% band (57% and 77% walk-forward). Rank ranges are the
  P10–P90 rank over 200 bootstrap refits, seeded from the snapshot date.
- **Accounting** (`groupOf`): each of the 758 protocols lands in exactly one group: ranked watchlist (40),
  ranked below the floor (138), ranked at or above the floor but left off the list by the house's
  parent test (20), token trades and prices the multiple (119), token recorded with no market cap (288),
  set aside as bridge, liquid staking, exchange, versioned or wrapped (153).

No protocol is named in any rule. A protocol on the board *records no token*: its DefiLlama record carries
no market cap, CoinGecko id or ticker. A token the record does not carry may still exist; a ranked
protocol whose name leads with the same word as one that records a token is flagged as a namesake.
Implied values are this board's own claim, not a forecast that a token will launch.

## Farm plans and economics

`lib/farm.ts` picks a playbook by category, runs it on the cheapest of the first three chains the record
lists (from a per-chain gas table), sizes capital by TVL so gas stays under 1% of it, and holds for the
90-day horizon with an exit alert on a 20% weekly TVL drop. Every step states its capital, cost and time.

`farmEconomics` (in `model.js`): if a share of the implied value (default 10%) goes to depositors pro
rata, the plan's capital earns capital / (TVL + capital) of it; fees are the one-off costs plus the
weekly routine over the horizon (default 90 days). **Farm** when the net pays the reader's hour (default
$20), **Marginal** at a quarter of that, else **Skip**. The defaults are written to `board.json`; the
page's sliders change all three.

## Self-checks on the page

The board's evidence rail shows, computed in the browser: the refit equals `board.json` for every value
and rank range, ranks run 1..N with value never rising, the watchlist is covered, the groups add up to
758, the checksum (FNV-1a over rank, slug and value) matches, the total matches, and the placebo is
rejected.

## Layout

- `main.ts`: the entrypoint.
- `dashboard/model.js`: the value model, shared by `main.ts` and the page.
- `lib/snapshot.ts`, `lib/farm.ts`, `lib/radar.ts`: parsing, farm plans, the board and dataset.
- `dashboard/`: the static page (no framework, no network): board, detail, tests & method, all protocols.
- `screenshots/`: board, detail view and filtered view, rendered from the built page.
- `vendor/makefun-board.ts`: make.fun's dossier library, unchanged.
- `tools/`: the gate check and the screenshot renderer.

MIT licensed.
