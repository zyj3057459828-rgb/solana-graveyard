// Shared helpers for the Solana Graveyard data pipeline.
// Loads CG_API_KEY from ../.env (never logs or prints the key value).
import { readFileSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

export function loadEnv() {
  const envPath = path.join(ROOT, '.env');
  if (!existsSync(envPath)) return {};
  const out = {};
  for (const line of readFileSync(envPath, 'utf8').split('\n')) {
    const m = line.match(/^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)\s*$/);
    if (m) out[m[1]] = m[2].replace(/^['"]|['"]$/g, '');
  }
  return out;
}

export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const BASES = {
  analyst: 'https://pro-api.coingecko.com/api/v3',
  public: 'https://api.coingecko.com/api/v3',
};

/** Minimal CoinGecko client. mode 'analyst' uses the pro API + key header; 'public' uses the free API. */
export function cgClient(mode, apiKey) {
  const base = BASES[mode];
  const headers = mode === 'analyst' ? { 'x-cg-pro-api-key': apiKey } : {};
  let calls = 0;
  async function get(path, { retries = 3 } = {}) {
    calls++;
    const res = await fetch(base + path, { headers });
    if (res.status === 429 && retries > 0) {
      const wait = 5000 * (4 - retries);
      console.error(`  429 on ${path} — waiting ${wait}ms`);
      await sleep(wait);
      return get(path, { retries: retries - 1 });
    }
    if (!res.ok) {
      const body = (await res.text()).slice(0, 300);
      throw new Error(`CoinGecko ${res.status} on ${path}: ${body}`);
    }
    return res.json();
  }
  return { get, calls: () => calls };
}

export function num(v) {
  const n = parseFloat(v);
  return Number.isFinite(n) ? n : 0;
}

export function median(arr) {
  const a = [...arr].sort((x, y) => x - y);
  if (!a.length) return 0;
  const m = Math.floor(a.length / 2);
  return a.length % 2 ? a[m] : (a[m - 1] + a[m]) / 2;
}

export function pct(n, d) {
  return d ? +(100 * (n / d)).toFixed(1) : 0;
}
