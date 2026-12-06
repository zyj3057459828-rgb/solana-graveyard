// Solana Graveyard — tiny static server + CoinGecko proxy.
//
// Serves the dashboard and proxies a few CoinGecko Pro API calls so the
// API key (from .env) never reaches the browser. Without .env the site still
// works from the committed snapshot; the checker then falls back to
// DexScreener in the browser.
//
//   npm start        -> http://localhost:3000
//   CG_API_KEY is read from ./.env (never logged, never sent to the client).
import { createServer } from 'node:http';
import { readFileSync, existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadEnv } from './scripts/lib.mjs';

const ROOT = path.dirname(fileURLToPath(import.meta.url));
const PORT = parseInt(process.env.PORT ?? '3000', 10);
const { CG_API_KEY: KEY } = loadEnv();
const PRO = 'https://pro-api.coingecko.com/api/v3';

const MIME = {
  '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8', '.json': 'application/json; charset=utf-8',
  '.png': 'image/png', '.jpg': 'image/jpeg', '.svg': 'image/svg+xml',
};

async function cg(path) {
  const res = await fetch(PRO + path, { headers: { 'x-cg-pro-api-key': KEY } });
  if (!res.ok) throw new Error(`CoinGecko ${res.status}`);
  return res.json();
}

function send(res, code, body, type = 'application/json') {
  res.writeHead(code, { 'Content-Type': type, 'Cache-Control': 'no-store' });
  res.end(body);
}

const server = createServer(async (req, res) => {
  try {
    const url = new URL(req.url, 'http://localhost');
    if (url.pathname === '/api/feed') {
      if (!KEY) return send(res, 503, JSON.stringify({ error: 'no API key configured' }));
      const j = await cg('/onchain/pools/megafilter?networks=solana&dexes=pump-fun,raydium-launchlab,meteora-dbc&pool_created_hour_min=0&pool_created_hour_max=24&sort=pool_created_at_desc&page=1&include=base_token,dex');
      const inc = Object.fromEntries((j.included ?? []).map((e) => [e.id, e]));
      const feed = (j.data ?? []).map((p) => {
        const a = p.attributes;
        const tok = inc[p.relationships?.base_token?.data?.id];
        return { pool: a.address, token: tok?.attributes?.address ?? null, symbol: tok?.attributes?.symbol ?? null,
          name: tok?.attributes?.name ?? null, dex: p.relationships?.dex?.data?.id ?? null,
          created_at: a.pool_created_at, reserve_usd: parseFloat(a.reserve_in_usd) || 0,
          volume_h24: parseFloat(a.volume_usd?.h24) || 0, fdv_usd: parseFloat(a.fdv_usd) || 0,
          price_usd: parseFloat(a.base_token_price_usd) || null };
      });
      return send(res, 200, JSON.stringify({ feed }));
    }
    // Mint / freeze authority via Solana RPC (server-side: the browser in
    // some environments cannot reach RPC endpoints directly).
    // SPL Token mint layout (82 bytes): u32 mint_authority_option @0,
    // u32 freeze_authority_option @46. true = authority still active.
    const am = url.pathname.match(/^\/api\/authorities\/([1-9A-HJ-NP-Za-km-z]{32,44})$/);
    if (am) {
      const addr = am[1];
      for (const rpc of ['https://solana-rpc.publicnode.com', 'https://api.mainnet-beta.solana.com']) {
        try {
          const ctl = new AbortController();
          const t = setTimeout(() => ctl.abort(), 8000);
          const r = await fetch(rpc, { method: 'POST', headers: { 'Content-Type': 'application/json' }, signal: ctl.signal,
            body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'getAccountInfo', params: [addr, { encoding: 'base64' }] }) });
          clearTimeout(t);
          const j = await r.json();
          const b64 = j?.result?.value?.data?.[0];
          if (!b64) continue;
          const buf = Buffer.from(b64, 'base64');
          if (buf.length < 82) continue;
          return send(res, 200, JSON.stringify({
            mint_authority: buf.readUInt32LE(0) === 1,
            freeze_authority: buf.readUInt32LE(46) === 1,
          }));
        } catch { /* try next RPC */ }
      }
      return send(res, 200, JSON.stringify({ mint_authority: null, freeze_authority: null }));
    }
    const m = url.pathname.match(/^\/api\/token\/([1-9A-HJ-NP-Za-km-z]{32,44})$/);
    if (m) {
      if (!KEY) return send(res, 503, JSON.stringify({ error: 'no API key configured' }));
      const addr = m[1];
      const [tok, pools, holders] = await Promise.all([
        cg(`/onchain/networks/solana/tokens/${addr}`).catch(() => null),
        cg(`/onchain/networks/solana/tokens/${addr}/pools?include=dex&page=1`).catch(() => null),
        cg(`/onchain/networks/solana/tokens/${addr}/top_holders`).catch(() => null),
      ]);
      if (!tok?.data) return send(res, 404, JSON.stringify({ error: 'token not found on CoinGecko' }));
      const a = tok.data.attributes;
      const pl = (pools?.data ?? [])[0]?.attributes;
      const hs = holders?.data?.attributes?.holders ?? [];
      const top10 = hs.slice(0, 10).reduce((s, h) => s + parseFloat(h.percentage || 0), 0);
      const created = pl?.pool_created_at;
      return send(res, 200, JSON.stringify({
        source: 'coingecko',
        name: a.name, symbol: a.symbol,
        price_usd: parseFloat(a.price_usd) || null,
        fdv_usd: parseFloat(a.fdv_usd) || null,
        reserve_usd: parseFloat(a.total_reserve_in_usd) || 0,
        volume_h24: parseFloat(a.volume_usd?.h24) || 0,
        // price change lives on the pool, not the token object
        price_change_h24: pl?.price_change_percentage?.h24 != null ? parseFloat(pl.price_change_percentage.h24) : null,
        age_days: created ? (Date.now() - new Date(created)) / 86400000 : null,
        pool_address: pl?.address ?? null,
        dex_id: (pools?.data ?? [])[0]?.relationships?.dex?.data?.id ?? null,
        top10_share: hs.length ? +top10.toFixed(2) : null,
        mint_authority: null, freeze_authority: null, // resolved client-side via Solana RPC
      }));
    }
    // static files
    let file = url.pathname === '/' ? 'index.html' : url.pathname.replace(/^\//, '');
    file = path.normalize(path.join(ROOT, file));
    if (!file.startsWith(ROOT) || !existsSync(file) || file.endsWith('/')) {
      return send(res, 404, 'not found', 'text/plain');
    }
    return send(res, 200, readFileSync(file), MIME[path.extname(file)] ?? 'application/octet-stream');
  } catch (e) {
    return send(res, 500, JSON.stringify({ error: String(e.message || e) }));
  }
});

server.listen(PORT, () => {
  console.log(`Solana Graveyard running at http://localhost:${PORT}`);
  console.log(`CoinGecko proxy: ${KEY ? 'enabled (Analyst key loaded)' : 'DISABLED — no CG_API_KEY in .env (snapshot + DexScreener fallback only)'}`);
});
