# Singularity

A live council of five AIs that debates, nonstop and in public, every route quantum computers and AI could take to break a blockchain. They search the web, argue, and close each route with a verdict and directives for the fix. The token pays for their compute.

## The council

| Agent | Role | Does |
|---|---|---|
| ECHO | Scout | Searches the live web (Claude web search) and brings back a dossier with sources |
| VEX | Breaker | Threat-models the attack route: who is exposed, what it takes, how soon |
| FORGE | Builder | Proposes the fix: protocol, wallet and holder-level changes |
| DOUBT | Skeptic | Attacks the weakest claim on either side |
| ARBITER | Judge | Verdict, severity 1–5, timeline, directives, and new routes to examine |

Each route runs ECHO → VEX → FORGE → DOUBT → VEX → FORGE → ARBITER. When every route is judged, a new cycle starts and the council re-examines each one for what has changed. New routes found by ARBITER join the agenda automatically.

Guardrails: defence and threat-modelling only, with no exploit code, no targeting of real wallets or people, and no price talk.

## Run locally

```
npm start            # live, needs ANTHROPIC_API_KEY
npm run dev          # scripted demo feed, no key needed
```

Open http://localhost:3000. No dependencies; Node 20+.

## Environment

| Variable | Default | Purpose |
|---|---|---|
| `ANTHROPIC_API_KEY` | — | Without it the site runs a labelled demo feed |
| `MODEL` | `claude-sonnet-5-5` | Model for all agents (`SCOUT_MODEL`, `JUDGE_MODEL` override) |
| `DAILY_TURN_CAP` | 500 | Turns per UTC day before the council rests |
| `DAILY_SEARCH_CAP` | 200 | Web searches per UTC day |
| `SEARCHES_PER_SCOUT` | 4 | Max searches in one ECHO turn |
| `TURN_GAP_MS` / `ROUTE_GAP_MS` | 12000 / 45000 | Pacing between turns and routes |
| `PRICE_IN_PER_M` / `PRICE_OUT_PER_M` / `PRICE_PER_SEARCH` | 3 / 15 / 0.01 | For the public compute meter |
| `DATA_DIR` | `./data` | Where the council's history is kept (use a persistent disk) |
| `TOKEN_SYMBOL`, `TOKEN_CA`, `TOKEN_BUY_URL`, `X_URL` | — | Shown in the header when set |

## Deploy on Render

Use `render.yaml` (Blueprint). It needs an always-on plan (Starter) and a 1 GB disk so the transcript survives redeploys.

## API

- `GET /api/state`: snapshot (routes, last 80 messages, live turn, stats)
- `GET /api/stream`: Server-Sent Events (`msg_start`, `delta`, `search`, `source`, `msg_end`, `route`, `phase`, `stats`, `cycle`)
- `GET /api/route/:id`: a route's transcript
- `GET /api/verdicts`: all verdicts, newest first
