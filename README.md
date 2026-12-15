# Solana Graveyard — how many launchpad tokens actually survive?

A live dashboard answering one question: **of the tokens launched on Solana's
major launchpads, how many are still alive a week — or a month — later?**

Built for the **Long Tail hackathon** (CoinGecko API × Superteam), track
**Analytics, Data & Media**. New project, built from scratch on **6–7 Dec 2026**
— everything in this repo was built during the hackathon window.

![Dashboard](docs/screenshots/01-dashboard-top.png)
![Survival-odds checker](docs/screenshots/03-checker-bonk.png)

## The headline (live data, refreshed 15 Dec 2026)

Sampled **712 tokens** across pump.fun, Raydium LaunchLab and Meteora DBC
(up to 100 pools per launchpad per age window, via the CoinGecko megafilter;
snapshot generated 2026-12-15 09:55 CST):

| | pump.fun | Raydium LaunchLab | Meteora DBC |
|---|---|---|---|
| Still trading at day 7 | **6%** (n=100) | 1% (n=100) | 35% (n=100) |
| Alive at day 30 | 15% (n=100) | 85.7% (n=7) | 40% (n=5) |
| Median drawdown from 30d high | 58.1% (n=2) | 77.5% (n=6) | 59.5% (n=5) |

In plain English: **on pump.fun and Raydium LaunchLab, 94–99% of sampled
tokens have zero trades within a week of launching**; Meteora DBC is the
exception, with 35% still trading at day 7. Day-30 samples for LaunchLab and
Meteora are small (n=7 and n=5), so treat those shares as indicative. The few
that survive a month are down ~58–78% from their 30-day high. Individual
tokens were spot-checked against the pool endpoint to confirm the zero-volume
readings are real, not an API artifact.

## What it does

- **Survival curve** — share of sampled tokens still trading at launch day,
  day 7 and day 30, per launchpad (hand-drawn SVG, no chart dependency).
- **Launchpad survival scores** — 0–100, from the 7-day and 30-day alive shares.
- **Survival-odds checker** — paste any Solana token address and get a 0–100
  score against the historical distribution: age, total reserve, 24h volume,
  top-10 holder share, mint/freeze authority. Every figure links to its
  CoinGecko / GeckoTerminal / Solscan source. Example: BONK scores 95/100
  ("Survivor"); a random 6-day-old pump.fun token scores 25/100.
- **The graveyard** — the 28–30-day (and 6–8-day) cohorts, largest first, with
  Dead / Zombie / Alive badges.
- **Live launches** — the newest pools across the three launchpads, refreshable
  from CoinGecko.
- **Methodology section** — definitions, endpoints, and the honest caveat that
  megafilter returns pools still indexed by GeckoTerminal, so survival shares
  are an upper bound.

## Setup

Requires Node.js 20+ (no dependencies to install).

```bash
# 1. Clone and enter the repo
git clone https://github.com/zyj3057459828-rgb/solana-graveyard.git
cd solana-graveyard

# 2. (Recommended) add your free CoinGecko Analyst key for the full product.
#    Without it, the site still works from the committed snapshot and the
#    checker falls back to DexScreener.
cp .env.example .env
#    then paste CG_API_KEY=... into .env (never commit .env)

# 3. Rebuild the snapshot (optional — data/snapshot.json is committed)
npm run fetch

# 4. Run it
npm start
#    -> http://localhost:3000
```

Opening `index.html` directly also works (snapshot data + DexScreener fallback
for the checker); the CoinGecko proxy endpoints need `npm start`.

## How CoinGecko API is used

CoinGecko data is the core of the product — every survival number comes from
it. Base URL `https://pro-api.coingecko.com/api/v3` with an Analyst key in
`x-cg-pro-api-key` (server-side only; the key never reaches the browser).

| Endpoint | Used for |
|---|---|
| `GET /onchain/pools/megafilter?networks=solana&dexes=…&pool_created_hour_min/max&sort=pool_created_at_desc` | Cohort intake — pools created in the 0–24h, 6–8d and 28–30d windows, per launchpad |
| `GET /onchain/networks/solana/tokens/multi/{addresses}` | Token-level survival: total reserve and 24h volume across all pools (so a graduated pump.fun token counts as alive through its PumpSwap pool) |
| `GET /onchain/networks/solana/pools/{address}/ohlcv/day` | 30-day drawdown from the daily high |
| `GET /onchain/networks/solana/tokens/{address}` + `…/pools` | Checker: live price, FDV, reserve, volume, pool age, launchpad |
| `GET /onchain/networks/solana/tokens/{address}/top_holders` | Checker: top-10 holder concentration |

Method in one line: for each launchpad × age window, sample up to 100 pools
from the megafilter, resolve each base token via `tokens/multi`, and classify
it: **liquid** = total reserve ≥ $5,000 (above pump.fun's ~$1.7k
virtual-reserve floor), **active** = 24h volume > $0, **alive** = liquid or
active, **zombie** = liquid but silent, **dead** = neither. The pipeline lives
in `scripts/fetch-snapshot.mjs` and writes `data/snapshot.json`; no number is
invented — everything is a live API response. Without a key, the public API
(`new_pools` pages 1–2) still feeds the live-launch refresh.

Attribution: "Data by CoinGecko" is shown in the footer and near each data
section, per the CoinGecko attribution guide.

## How Solana is used

- **Solana onchain data is the subject**: every token measured is a Solana
  SPL token launched on a Solana launchpad; pool age, reserves and volumes are
  Solana DEX data from the CoinGecko onchain (GeckoTerminal) feed.
- **Solana RPC, live**: the checker verifies mint/freeze authority by reading
  the token's mint account (`getAccountInfo`, SPL Token layout) from a public
  Solana RPC endpoint — server-side via `/api/authorities/:address`, with a
  direct-RPC fallback in the browser.
- No wallet connection or transaction is needed: the product is read-only
  analytics, so no SOL is ever spent.

## Project structure

```
index.html            dashboard (no build step)
app.js                rendering, charts, checker scoring
styles.css            dark "graveyard" theme
server.mjs            static server + CoinGecko proxy (key stays server-side)
scripts/
  fetch-snapshot.mjs  cohort pipeline -> data/snapshot.json
  lib.mjs             .env loader + CoinGecko client + stats helpers
data/snapshot.json    committed snapshot (712 tokens, generated 2026-12-15)
docs/screenshots/     screenshots used in this README
.env.example          CG_API_KEY= (no real key)
```

## Screenshots

![Survival curve and scores](docs/screenshots/02-scores.png)
![The graveyard table](docs/screenshots/04-graveyard.png)

## What was built from 1 Dec 2026

Everything: this is a new project started 6 Dec 2026 for the Long Tail
hackathon. No prior code, no reskinned Builder Kit recipe.

## License

MIT. Data © CoinGecko — see attribution above.
