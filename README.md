# Signal Atlas — Token Launch Radar

[![make.fun · token-radar-01](https://make.fun/badge/token-radar-01.svg)](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![rank](https://make.fun/badge/token-radar-01/sayanoops/signal-atlas-token-radar/rank.svg)](https://make.fun/bounty/token-radar-01/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![reward](https://make.fun/badge/token-radar-01/sayanoops/signal-atlas-token-radar/reward.svg)](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)

An offline research dashboard for the sealed DefiLlama protocol snapshot. It covers all 40 watchlist protocols and 138 eligible smaller ones, ranks them by conditional implied value, shows observed traded peers separately, and gives every ranked protocol a research plan with time and cost considerations.

The value model blends each category's median traded market-cap-to-TVL ratio with the snapshot's global median. It shrinks small peer samples toward the global value, then adjusts for seven-day TVL change and observed age. Its inputs, peer counts, confidence label and result are visible in each detail view. “No token recorded” describes this snapshot, not a prediction of launch or rewards.

## Run it

```sh
mkdir -p out
MAKEFUN_OUTPUT_DIR=out node main.ts --input /path/to/kit/input/snapshot.json
```

Open `out/dashboard/index.html` in a browser. The page works without network access. `main.ts` also writes `board.json`, `data.js`, copies the three screenshots, and builds `dossier.json` through the kit's `vendor/makefun-board.ts`.

Entered on [make.fun](https://make.fun/bounty/token-radar-01).
