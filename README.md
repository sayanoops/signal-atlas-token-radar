# Signal Atlas — Token Launch Radar

[![make.fun · token-radar-01](https://make.fun/badge/token-radar-01.svg)](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![rank](https://make.fun/badge/token-radar-01/sayanoops/signal-atlas-token-radar/rank.svg)](https://make.fun/bounty/token-radar-01/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![reward](https://make.fun/badge/token-radar-01/sayanoops/signal-atlas-token-radar/reward.svg)](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)

An offline research workspace for the sealed DefiLlama snapshot. The ranked radar covers the house watchlist and other candidates with no recorded token. The universe view classifies every snapshot row and explains why it was ranked, set aside or associated with an existing token.

Open **Model evidence** to see the priced peer sample, the previous model and flat multiple benchmarks, outcomes on grouped older peers and a newer-listing holdout, and the largest valuation misses. The detail view explains each price, its residual band, and its rank under alternative fits that beat the flat benchmark on both tests. The wider residual band is reported alongside the previous band so readers can see the cost of improved coverage. Token record rates describe the snapshot's peer cohorts.

Adjust the farm assumptions to see modeled fees, time, cash hurdle, break-even wallet share and low/base/high outcomes. These are planning scenarios. Gas, route and minimum capital assumptions are editable or disclosed. Token distribution, wallet allocation and eligibility need separate verification.

Research basis: [DefiLlama data definitions](https://docs.llama.fi/analysts/data-definitions) and [token rights taxonomy](https://docs.llama.fi/list-your-project/token-rights).

Open **Market map** to explore the filtered rankings as a scatter plot. Switch between conditional value and net after time, then select a point or use the protocol picker. Protocol details include a wallet-share slider, and pinned comparisons plot the valuation ranges on a shared scale. Chart animation respects the browser’s reduced-motion setting.

## Run it

```sh
mkdir -p out
MAKEFUN_OUTPUT_DIR=out node main.ts --input /path/to/kit/input/snapshot.json
```

Open `out/dashboard/index.html` in a browser. The page works without network access. `main.ts` also writes `board.json`, `data.js`, copies the three screenshots, and builds `dossier.json` through the kit's `vendor/makefun-board.ts`.

Entered on [make.fun](https://make.fun/bounty/token-radar-01).
