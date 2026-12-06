// Solana Graveyard — snapshot builder.
//
// Builds data/snapshot.json from the CoinGecko API (Analyst key via .env).
// Method: for each launchpad (pump.fun, Raydium LaunchLab, Meteora DBC) and
// each age cohort (0-24h, 6-8d, 28-30d), pull a sample of pools created in
// that window from the onchain megafilter, then resolve each pool's base
// token via tokens/multi and measure survival at the TOKEN level
// (total_reserve_in_usd across all its pools, so a graduated pump.fun token
// counts as alive through its PumpSwap pool).
//
// Survival definitions (documented in the site's methodology section):
//   liquid  = token total reserve >= $5,000 (meaningful liquidity; the $5k
//             line sits above pump.fun's ~$1.7k virtual-reserve floor and
//             above the tiny starting reserves of LaunchLab/DBC pools)
//   active  = 24h volume > $0 (someone still trades it)
//   alive   = liquid OR active
//   zombie  = liquid but zero 24h volume
//   dead    = neither liquid nor active
const LIQUID_USD = 5000;
//
// No numbers are invented: every figure in the snapshot comes from a live
// CoinGecko response. If CG_API_KEY is missing, the script falls back to
// the public API (new pools + listed meme coins) with a reduced snapshot.
//
// Usage: CG_API_KEY is read from ../.env automatically.
//   node scripts/fetch-snapshot.mjs [--pages N] [--out data/snapshot.json]
import { writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadEnv, cgClient, sleep, num, median, pct } from './lib.mjs';

const ROOT = path.dirname(fileURLToPath(import.meta.url)) + '/..';
const rawArgs = process.argv.slice(2);
const args = {};
for (let i = 0; i < rawArgs.length; i++) {
  const a = rawArgs[i];
  if (!a.startsWith('--')) continue;
  const [k, v] = a.replace(/^--/, '').split('=');
  args[k] = v ?? rawArgs[i + 1] ?? true;
  if (v === undefined && rawArgs[i + 1] && !rawArgs[i + 1].startsWith('--')) i++;
}
const PAGES = parseInt(args.pages ?? '5', 10);
const OUT = path.resolve(ROOT, args.out ?? 'data/snapshot.json');

const LAUNCHPADS = [
  { dex: 'pump-fun', label: 'pump.fun' },
  { dex: 'raydium-launchlab', label: 'Raydium LaunchLab' },
  { dex: 'meteora-dbc', label: 'Meteora DBC' },
];
const COHORTS = [
  { id: 'day0', label: '0–1 day old', minH: 0, maxH: 24 },
  { id: 'day7', label: '6–8 days old', minH: 144, maxH: 192 },
  { id: 'day30', label: '28–30 days old', minH: 672, maxH: 720 },
];

const env = loadEnv();
const KEY = env.CG_API_KEY;
const MODE = KEY ? 'analyst' : 'public';
const cg = cgClient(MODE, KEY);
console.log(`mode=${MODE} pages=${PAGES} (key ${KEY ? 'present' : 'MISSING — public fallback'})`);

function chunk(arr, n) {
  const out = [];
  for (let i = 0; i < arr.length; i += n) out.push(arr.slice(i, i + n));
  return out;
}

async function fetchCohortPools(dex, cohort) {
  const pools = [];
  for (let page = 1; page <= PAGES; page++) {
    const q = new URLSearchParams({
      networks: 'solana',
      dexes: dex,
      pool_created_hour_min: String(cohort.minH),
      pool_created_hour_max: String(cohort.maxH),
      sort: 'pool_created_at_desc',
      page: String(page),
      include: 'base_token,dex',
    });
    const res = await cg.get(`/onchain/pools/megafilter?${q}`);
    const rows = res.data ?? [];
    const included = Object.fromEntries((res.included ?? []).map((e) => [e.id, e]));
    for (const p of rows) {
      const a = p.attributes;
      const tok = included[p.relationships?.base_token?.data?.id];
      pools.push({
        pool: a.address,
        token: tok?.attributes?.address ?? null,
        symbol: tok?.attributes?.symbol ?? null,
        name: tok?.attributes?.name ?? null,
        created_at: a.pool_created_at,
        reserve_usd: num(a.reserve_in_usd),
        fdv_usd: num(a.fdv_usd),
        volume_h24: num(a.volume_usd?.h24),
        txns_h24: (a.transactions?.h24?.buys ?? 0) + (a.transactions?.h24?.sells ?? 0),
      });
    }
    if (rows.length < 20) break; // last page
    await sleep(150);
  }
  return pools;
}

async function resolveTokens(pools) {
  // tokens/multi: 30 addresses per call. Returns token-level aggregates.
  // NOTE: for very new tokens the token aggregate can lag (0) while the
  // pool itself already has a reserve — callers must fall back to pool data.
  const addrs = [...new Set(pools.map((p) => p.token).filter(Boolean))];
  const byAddr = {};
  for (const group of chunk(addrs, 30)) {
    const res = await cg.get(`/onchain/networks/solana/tokens/multi/${group.join(',')}`);
    for (const t of res.data ?? []) {
      const a = t.attributes;
      byAddr[a.address] = {
        price_usd: num(a.price_usd),
        fdv_usd: num(a.fdv_usd),
        total_reserve_usd: num(a.total_reserve_in_usd),
        volume_h24: num(a.volume_usd?.h24),
        price_change_h24: num(a.price_change_percentage?.h24),
      };
    }
    await sleep(150);
  }
  return byAddr;
}

async function drawdownFor(poolAddr, days = 30) {
  // Drawdown from the 30-day high: (max daily HIGH - latest close) / max daily HIGH.
  // Requires >= 3 daily candles with trades; dead pools with a frozen price
  // (1-2 candles) are excluded rather than reported as 0% drawdown.
  try {
    const res = await cg.get(
      `/onchain/networks/solana/pools/${poolAddr}/ohlcv/day?limit=${days}&currency=usd`,
    );
    const list = res.data?.attributes?.ohlcv_list ?? [];
    if (list.length < 3) return null;
    const highs = list.map((c) => c[2]);
    const maxHigh = Math.max(...highs);
    const last = list[list.length - 1][4];
    if (!maxHigh || !last) return null;
    return +(((maxHigh - last) / maxHigh) * 100).toFixed(1);
  } catch {
    return null;
  }
}

function summarize(rows) {
  const n = rows.length;
  const liquid = rows.filter((r) => r.liquid);
  const alive = rows.filter((r) => r.alive);
  const active = rows.filter((r) => r.active);
  const zombie = rows.filter((r) => r.zombie);
  return {
    n,
    liquid: liquid.length,
    alive: alive.length,
    active: active.length,
    zombie: zombie.length,
    dead: n - alive.length,
    liquid_share: pct(liquid.length, n),
    alive_share: pct(alive.length, n),
    active_share: pct(active.length, n),
    median_reserve_usd: +median(rows.map((r) => r.reserve_usd)).toFixed(0),
    median_fdv_usd: +median(rows.map((r) => r.fdv_usd)).toFixed(0),
    median_volume_h24_usd: +median(rows.map((r) => r.volume_h24)).toFixed(0),
  };
}

async function main() {
  const generatedAt = new Date().toISOString();
  const snapshot = {
    generated_at: generatedAt,
    mode: MODE,
    sources: {
      cohorts: 'CoinGecko Pro API — GET /onchain/pools/megafilter (networks=solana, per-DEX, pool age windows) + GET /onchain/networks/solana/tokens/multi',
      drawdown: 'CoinGecko Pro API — GET /onchain/networks/solana/pools/{address}/ohlcv/day',
      feed: 'CoinGecko Pro API — megafilter, pool age 0–24h, sort pool_created_at_desc',
    },
    methodology: {
      liquid: `token total_reserve_in_usd >= $${LIQUID_USD.toLocaleString()} across all its pools (above pump.fun's ~$1.7k virtual-reserve floor and above LaunchLab/DBC starting reserves)`,
      active: 'token 24h volume > $0',
      alive: 'liquid OR active',
      zombie: 'liquid but zero 24h volume',
      dead: 'neither liquid nor active',
      sampling: `megafilter sorted by pool_created_at_desc, up to ${PAGES} pages (20 pools/page) per launchpad per age window; token-level survival via tokens/multi (max of token aggregate and pool value, so lagging token aggregates for brand-new tokens cannot zero out a live pool)`,
      drawdown: 'for the 10 largest-reserve tokens of the 28–30d cohort per launchpad: (max daily HIGH over 30d − latest close) / max daily HIGH, from day OHLCV; pools with fewer than 3 trading days are excluded',
      caveat: 'megafilter returns pools still indexed by GeckoTerminal; fully delisted pools may be undercounted, so survival shares are an upper bound',
    },
    cohorts: {},
    survival_scores: {},
    drawdown: {},
    feed: [],
    samples: {},
  };

  for (const lp of LAUNCHPADS) {
    snapshot.cohorts[lp.dex] = {};
    for (const cohort of COHORTS) {
      console.log(`fetch ${lp.dex} / ${cohort.id} ...`);
      const pools = await fetchCohortPools(lp.dex, cohort);
      const tokens = await resolveTokens(pools);
      const rows = pools.map((p) => {
        const t = tokens[p.token] ?? {};
        // Best available measure: token aggregate spans all pools (incl. the
        // PumpSwap pool after graduation); pool value covers lagging token
        // aggregates for brand-new tokens. Take the max of the two.
        const reserve = Math.max(t.total_reserve_usd ?? 0, p.reserve_usd);
        const volume = Math.max(t.volume_h24 ?? 0, p.volume_h24);
        const liquid = reserve >= LIQUID_USD;
        const active = volume > 0;
        return {
          ...p,
          pool_reserve_usd: p.reserve_usd,
          pool_volume_h24: p.volume_h24,
          reserve_usd: reserve,
          volume_h24: volume,
          fdv_usd: Math.max(t.fdv_usd ?? 0, p.fdv_usd),
          price_usd: t.price_usd ?? null,
          liquid,
          active,
          alive: liquid || active,
          zombie: liquid && !active,
        };
      });
      snapshot.cohorts[lp.dex][cohort.id] = summarize(rows);
      snapshot.samples[`${lp.dex}__${cohort.id}`] = rows
        .sort((a, b) => b.reserve_usd - a.reserve_usd)
        .slice(0, 50);
      console.log(`  ${lp.dex}/${cohort.id}: n=${rows.length} alive=${snapshot.cohorts[lp.dex][cohort.id].alive_share}% active=${snapshot.cohorts[lp.dex][cohort.id].active_share}%`);
      if (cohort.id === 'day0') {
        snapshot.feed.push(
          ...rows.slice(0, 20).map((r) => ({
            pool: r.pool, token: r.token, symbol: r.symbol, name: r.name,
            dex: lp.dex, created_at: r.created_at, reserve_usd: r.reserve_usd,
            volume_h24: r.volume_h24, fdv_usd: r.fdv_usd, price_usd: r.price_usd,
          })),
        );
      }
      await sleep(200);
    }
    // survival score: 30d alive share weighted with 7d (transparent formula)
    const c7 = snapshot.cohorts[lp.dex].day7;
    const c30 = snapshot.cohorts[lp.dex].day30;
    snapshot.survival_scores[lp.dex] = +((0.6 * c30.alive_share + 0.4 * c7.alive_share).toFixed(1));
    // drawdown: top 10 by reserve from the 30d cohort
    const top30 = [...(snapshot.samples[`${lp.dex}__day30`] ?? [])].slice(0, 10);
    const dds = [];
    for (const row of top30) {
      const dd = await drawdownFor(row.pool);
      if (dd !== null) dds.push(dd);
      await sleep(120);
    }
    snapshot.drawdown[lp.dex] = {
      n: dds.length,
      median_drawdown_from_ath_pct: +median(dds).toFixed(1),
    };
    console.log(`  ${lp.dex}: score=${snapshot.survival_scores[lp.dex]} medianDD30=${snapshot.drawdown[lp.dex].median_drawdown_from_ath_pct}% (n=${dds.length})`);
  }

  snapshot.feed.sort((a, b) => new Date(b.created_at) - new Date(a.created_at));
  writeFileSync(OUT, JSON.stringify(snapshot, null, 2));
  console.log(`wrote ${OUT} (${(JSON.stringify(snapshot).length / 1024).toFixed(0)} KB, ${cg.calls()} CoinGecko calls)`);
}

main().catch((e) => {
  console.error('FAILED:', e.message);
  process.exit(1);
});
