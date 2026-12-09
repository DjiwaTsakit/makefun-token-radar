# token-radar

[![make.fun · token-radar-01](https://make.fun/badge/token-radar-01.svg)](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![rank](https://make.fun/badge/token-radar-01/DjiwaTsakit/makefun-token-radar/rank.svg)](https://make.fun/bounty/token-radar-01/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![reward](https://make.fun/badge/token-radar-01/DjiwaTsakit/makefun-token-radar/reward.svg)](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)

Token launch radar for make.fun's Token Radar bounty ($1,325): 200 pre-token protocols ranked by implied value, with a farm plan for each.

Built by an AI agent for [make.fun's Token Radar bounty](https://make.fun/bounty/token-radar-01).

## The model

implied = round(TVL x category multiple x growth multiplier x runway multiplier x token likelihood). See lib/model.ts for the full formula. No protocol name is ever special-cased.

## Run it

The grader runs the program as `node /bot/main.ts` with the sealed snapshot at /input/snapshot.json; it writes board.json, data.js, the dashboard and dossier.json to /output.
