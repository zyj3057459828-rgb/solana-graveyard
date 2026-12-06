// Solana Graveyard — front-end.
// Data source of first resort: data/snapshot.json (built by scripts/fetch-snapshot.mjs
// from the CoinGecko Pro API). Live refresh uses the local /api proxy when the
// site is served with `npm start`, otherwise the public CoinGecko API.
'use strict';

const $ = (s) => document.querySelector(s);
const LAUNCHPADS = [
  { dex: 'pump-fun', label: 'pump.fun', color: '#f26161' },
  { dex: 'raydium-launchlab', label: 'Raydium LaunchLab', color: '#5aa9ff' },
  { dex: 'meteora-dbc', label: 'Meteora DBC', color: '#b78cff' },
];
const CG_POOL = (a) => `https://www.geckoterminal.com/solana/pools/${a}`;
const CG_TOKEN = (a) => `https://www.geckoterminal.com/solana/tokens/${a}`;
const SOLSCAN = (a) => `https://solscan.io/token/${a}`;

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const fmtUSD = (n) => {
  if (n == null || !isFinite(n)) return '—';
  if (n >= 1e6) return '$' + (n / 1e6).toFixed(2) + 'M';
  if (n >= 1e3) return '$' + (n / 1e3).toFixed(1) + 'k';
  return '$' + Math.round(n).toLocaleString();
};
const fmtPrice = (p) => {
  if (p == null || !isFinite(p) || p <= 0) return '—';
  return '$' + (p < 0.01 ? p.toPrecision(3) : p.toFixed(p < 1 ? 4 : 2));
};
const fmtDate = (iso) => new Date(iso).toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
const timeAgo = (iso) => {
  const mins = Math.max(0, Math.round((Date.now() - new Date(iso)) / 60000));
  if (mins < 60) return mins + 'm ago';
  const h = Math.floor(mins / 60);
  if (h < 48) return h + 'h ago';
  return Math.floor(h / 24) + 'd ago';
};

let SNAP = null;

async function loadSnapshot() {
  const res = await fetch('data/snapshot.json');
  if (!res.ok) throw new Error('snapshot.json not found — run: node scripts/fetch-snapshot.mjs');
  SNAP = await res.json();
  $('#snapTime').textContent = new Date(SNAP.generated_at).toLocaleString();
  $('#snapMode').textContent = SNAP.mode === 'analyst' ? 'CoinGecko Analyst (Pro API)' : 'CoinGecko public API';
  $('#dataStamp').textContent = 'Data: ' + new Date(SNAP.generated_at).toLocaleDateString('en-US', { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' });
}

// ---------- hero ----------
function renderHero() {
  const c = SNAP.cohorts;
  let n7 = 0, active7 = 0, n30 = 0, alive30 = 0, total = 0, c0total = 0;
  for (const lp of LAUNCHPADS) {
    total += c[lp.dex].day0.n + c[lp.dex].day7.n + c[lp.dex].day30.n;
    c0total += c[lp.dex].day0.n;
    n7 += c[lp.dex].day7.n; active7 += c[lp.dex].day7.active;
    n30 += c[lp.dex].day30.n; alive30 += c[lp.dex].day30.alive;
  }
  const silent7 = 100 - (100 * active7) / Math.max(1, n7);
  $('#heroN').textContent = total.toLocaleString();
  $('#heroStats').innerHTML = [
    { num: silent7.toFixed(0) + '%', cls: 'red', lbl: `of sampled tokens are silent — zero trades in 24h — just 7 days after launch (n=${n7})` },
    { num: (100 * alive30 / Math.max(1, n30)).toFixed(0) + '%', cls: 'amber', lbl: `still alive (liquid or trading) after 30 days (n=${n30})` },
    { num: SNAP.drawdown['pump-fun'].median_drawdown_from_ath_pct + '%', cls: 'blue', lbl: 'median drawdown from the 30-day high, largest pump.fun survivors' },
    { num: c0total, cls: 'green', lbl: 'tokens launched in the last 24h, sampled across the 3 launchpads' },
  ].map((s) => `<div class="hero-stat"><div class="num ${s.cls}">${s.num}</div><div class="lbl">${s.lbl}</div></div>`).join('');
  $('#heroNote').textContent = 'Samples: up to 100 pools per launchpad per age window (megafilter, newest-first). ' +
    '“Alive” = ≥$5,000 total reserve or still trading. Full method below.';
}

// ---------- survival curve (hand-rolled SVG) ----------
function renderCurve() {
  const W = 760, H = 340, PL = 46, PR = 16, PT = 16, PB = 34;
  const xs = { day0: PL + 40, day7: W / 2, day30: W - PR - 40 };
  const y = (v) => PT + (100 - v) * (H - PT - PB) / 100;
  let g = '';
  for (const v of [0, 25, 50, 75, 100]) {
    g += `<line x1="${PL}" x2="${W - PR}" y1="${y(v)}" y2="${y(v)}" stroke="#232a38" stroke-width="1"/>` +
      `<text x="${PL - 8}" y="${y(v) + 4}" fill="#6b7889" font-size="11" text-anchor="end">${v}%</text>`;
  }
  for (const [k, label] of [['day0', 'Launch day'], ['day7', 'Day 7'], ['day30', 'Day 30']]) {
    g += `<text x="${xs[k]}" y="${H - 10}" fill="#9aa7b8" font-size="12" text-anchor="middle">${label}</text>`;
  }
  for (const [li, lp] of LAUNCHPADS.entries()) {
    const pts = ['day0', 'day7', 'day30'].map((k) => [xs[k], y(SNAP.cohorts[lp.dex][k].active_share)]);
    g += `<polyline points="${pts.map((p) => p.join(',')).join(' ')}" fill="none" stroke="${lp.color}" stroke-width="2.5" stroke-linejoin="round"/>`;
    for (let i = 0; i < 3; i++) {
      const k = ['day0', 'day7', 'day30'][i];
      const v = SNAP.cohorts[lp.dex][k].active_share;
      // stagger labels per launchpad so coincident values (e.g. 100/100/100 at day 0)
      // don't overlap; labels go below the point when it sits near the top edge
      const below = pts[i][1] < 60;
      const dy = below ? 20 + li * 13 : -10 - li * 13;
      g += `<circle cx="${pts[i][0]}" cy="${pts[i][1]}" r="4.5" fill="${lp.color}"/>` +
        `<text x="${pts[i][0]}" y="${pts[i][1] + dy}" fill="${lp.color}" font-size="12" font-weight="700" text-anchor="middle">${v}%</text>`;
    }
  }
  $('#curveChart').innerHTML = g;
  $('#curveLegend').innerHTML = LAUNCHPADS.map((lp) =>
    `<span><span class="dot" style="background:${lp.color}"></span>${esc(lp.label)}</span>`).join('') +
    '<span style="margin-left:auto">metric: share with 24h volume &gt; $0</span>';

  $('#cohortTable').innerHTML = LAUNCHPADS.map((lp) => {
    const c7 = SNAP.cohorts[lp.dex].day7, c30 = SNAP.cohorts[lp.dex].day30;
    return `<div class="cohort-box"><h4>${esc(lp.label)}</h4>
      <div class="big ${c7.active_share < 5 ? 'red' : 'green'}">${c7.active_share}% still trading at day 7</div>
      <p>${c7.active} of ${c7.n} sampled tokens had any trade in the last 24h. At day 30: ${c30.active_share}% trading, ${c30.alive_share}% alive.</p>
      <p class="mono">median reserve day 30: ${fmtUSD(c30.median_reserve_usd)} · median 24h vol: ${fmtUSD(c30.median_volume_h24_usd)}</p>
    </div>`;
  }).join('');
}

// ---------- scores ----------
function renderScores() {
  $('#scoreGrid').innerHTML = LAUNCHPADS.map((lp) => {
    const s = SNAP.survival_scores[lp.dex];
    const c7 = SNAP.cohorts[lp.dex].day7, c30 = SNAP.cohorts[lp.dex].day30;
    const dd = SNAP.drawdown[lp.dex];
    return `<div class="score-card"><h3>${esc(lp.label)}</h3>
      <div class="score">${s}<span style="font-size:20px;color:var(--muted)"> / 100</span></div>
      <div class="score-bar"><i style="width:${s}%"></i></div>
      <dl>
        <dt>Alive at day 7</dt><dd>${c7.alive_share}% (n=${c7.n})</dd>
        <dt>Alive at day 30</dt><dd>${c30.alive_share}% (n=${c30.n})</dd>
        <dt>Trading at day 30</dt><dd>${c30.active_share}%</dd>
        <dt>Median drawdown (30d high)</dt><dd>${dd.median_drawdown_from_ath_pct}% (n=${dd.n})</dd>
      </dl></div>`;
  }).join('');
}

// ---------- graveyard table ----------
let graveCohort = 'day30';
function statusOf(r) {
  if (r.alive && r.active) return ['alive', 'Alive'];
  if (r.zombie) return ['zombie', 'Zombie'];
  return ['dead', 'Dead'];
}
function renderGrave() {
  const rows = [];
  for (const lp of LAUNCHPADS) {
    for (const r of SNAP.samples[`${lp.dex}__${graveCohort}`] ?? []) rows.push({ ...r, dex: lp.dex, label: lp.label });
  }
  rows.sort((a, b) => b.reserve_usd - a.reserve_usd);
  const shown = rows.slice(0, 30);
  $('#graveBody').innerHTML = shown.map((r) => {
    const [cls, txt] = statusOf(r);
    return `<tr><td class="sym">${esc(r.symbol || '???')}<small>${esc(r.token?.slice(0, 8) ?? '')}…</small></td>
      <td>${esc(r.label)}</td><td>${fmtDate(r.created_at)}</td>
      <td class="num">${fmtUSD(r.reserve_usd)}</td><td class="num">${fmtUSD(r.volume_h24)}</td>
      <td class="num">${fmtUSD(r.fdv_usd)}</td>
      <td><span class="status ${cls}">${txt}</span></td>
      <td><a href="${CG_POOL(r.pool)}" target="_blank" rel="noopener">pool ↗</a></td></tr>`;
  }).join('');
  const total = rows.length;
  const dead = rows.filter((r) => !r.alive).length;
  $('#graveNote').textContent = `Showing ${shown.length} of ${total} sampled tokens (${graveCohort === 'day30' ? '28–30' : '6–8'} days old). ${dead} of ${total} are dead. ` +
    'Source: CoinGecko megafilter + tokens/multi, ' + new Date(SNAP.generated_at).toLocaleString() + '.';
  document.querySelectorAll('.toggle button').forEach((b) => b.classList.toggle('on', b.dataset.cohort === graveCohort));
}

// ---------- live feed ----------
function renderFeed(rows, note) {
  $('#feedBody').innerHTML = rows.slice(0, 20).map((r) => `<tr>
    <td class="sym">${esc(r.symbol || '???')}<small>${esc(r.token?.slice(0, 8) ?? '')}…</small></td>
    <td>${esc(LAUNCHPADS.find((l) => l.dex === r.dex)?.label ?? r.dex ?? '—')}</td>
    <td>${timeAgo(r.created_at)}</td>
    <td class="num">${fmtUSD(r.reserve_usd)}</td><td class="num">${fmtUSD(r.volume_h24)}</td>
    <td class="num">${fmtPrice(r.price_usd)}</td>
    <td><a href="${CG_POOL(r.pool)}" target="_blank" rel="noopener">pool ↗</a></td></tr>`).join('');
  $('#feedNote').textContent = note;
}

async function refreshFeed() {
  const btn = $('#refreshFeed');
  btn.disabled = true; btn.textContent = 'Refreshing…';
  try {
    const res = await fetch('/api/feed');
    if (res.ok) {
      const j = await res.json();
      renderFeed(j.feed, 'Live — CoinGecko Pro API (megafilter), just now.');
      return;
    }
    throw new Error('no proxy');
  } catch {
    try {
      const out = [];
      for (const page of [1, 2]) {
        const res = await fetch(`https://api.coingecko.com/api/v3/onchain/networks/solana/new_pools?page=${page}`);
        if (!res.ok) break;
        const j = await res.json();
        const inc = Object.fromEntries((j.included ?? []).map((e) => [e.id, e]));
        for (const p of j.data ?? []) {
          const a = p.attributes;
          const tok = inc[p.relationships?.base_token?.data?.id];
          out.push({ pool: a.address, token: tok?.attributes?.address ?? null, symbol: tok?.attributes?.symbol ?? null,
            name: tok?.attributes?.name ?? null, dex: p.relationships?.dex?.data?.id ?? null,
            created_at: a.pool_created_at, reserve_usd: parseFloat(a.reserve_in_usd) || 0,
            volume_h24: parseFloat(a.volume_usd?.h24) || 0, fdv_usd: parseFloat(a.fdv_usd) || 0,
            price_usd: parseFloat(a.base_token_price_usd) || null });
        }
      }
      out.sort((a, b) => new Date(b.created_at) - new Date(a.created_at));
      renderFeed(out.slice(0, 20), 'Live — CoinGecko public API (new_pools, no key needed).');
    } catch (e) {
      renderFeed(SNAP.feed, 'Refresh failed (' + esc(e.message) + ') — showing snapshot feed.');
    }
  } finally {
    btn.disabled = false; btn.textContent = 'Refresh live';
  }
}

// ---------- survival-odds checker ----------
function scoreToken(t) {
  // Transparent rule-based score vs the snapshot distribution. Max 100.
  const breakdown = [];
  let score = 0;
  if (t.volume_h24 > 0) { score += 40; breakdown.push(['Still trading (24h volume > $0)', 40]); }
  else breakdown.push(['No trades in the last 24h', 0]);
  if (t.reserve_usd >= 5000) { score += 25; breakdown.push(['Meaningful liquidity (≥ $5k reserve)', 25]); }
  else if (t.reserve_usd >= 1000) { score += 10; breakdown.push(['Thin liquidity ($1k–$5k reserve)', 10]); }
  else breakdown.push(['Almost no liquidity (< $1k reserve)', 0]);
  if (t.age_days >= 30 && t.volume_h24 > 0) { score += 15; breakdown.push(['Proven survivor: 30+ days old and still trading', 15]); }
  else if (t.age_days < 1) { score += 10; breakdown.push(['Brand new (< 1 day) — too young to judge', 10]); }
  else if (t.volume_h24 > 0) { score += 10; breakdown.push(['Alive past launch day', 10]); }
  else breakdown.push(['Old enough to have died already', 0]);
  if (t.top10_share != null) {
    if (t.top10_share < 20) { score += 10; breakdown.push([`Top 10 holders own ${t.top10_share.toFixed(1)}% — spread out`, 10]); }
    else if (t.top10_share <= 50) { score += 5; breakdown.push([`Top 10 holders own ${t.top10_share.toFixed(1)}% — concentrated`, 5]); }
    else breakdown.push([`Top 10 holders own ${t.top10_share.toFixed(1)}% — very concentrated`, 0]);
  } else breakdown.push(['Holder concentration: unknown (proxy offline)', 5]), score += 5;
  if (t.mint_authority === false && t.freeze_authority === false) { score += 10; breakdown.push(['Mint & freeze authority revoked', 10]); }
  else if (t.mint_authority === true || t.freeze_authority === true) breakdown.push(['Mint or freeze authority still active — owner can change supply', 0]);
  else breakdown.push(['Mint/freeze authority: could not verify', 5]), score += 5;
  const verdict = score >= 75 ? ['good', 'Survivor — beats the odds']
    : score >= 50 ? ['mid', 'Fighting — alive, but fragile']
    : score >= 25 ? ['bad', 'On life support']
    : ['bad', 'Graveyard material'];
  return { score, breakdown, verdict };
}

async function fetchViaProxy(addr) {
  const res = await fetch('/api/token/' + addr);
  if (!res.ok) throw new Error('proxy ' + res.status);
  return res.json();
}

async function fetchViaDexScreener(addr) {
  const res = await fetch('https://api.dexscreener.com/latest/dex/tokens/' + addr);
  if (!res.ok) throw new Error('DexScreener ' + res.status);
  const j = await res.json();
  const pairs = (j.pairs ?? []).filter((p) => p.chainId === 'solana');
  if (!pairs.length) throw new Error('no Solana pairs found for this address');
  pairs.sort((a, b) => (b.liquidity?.usd ?? 0) - (a.liquidity?.usd ?? 0));
  const p = pairs[0];
  return {
    source: 'dexscreener',
    name: p.baseToken?.name, symbol: p.baseToken?.symbol,
    price_usd: parseFloat(p.priceUsd) || null,
    fdv_usd: p.fdv ?? null,
    reserve_usd: p.liquidity?.usd ?? 0,
    volume_h24: p.volume?.h24 ?? 0,
    price_change_h24: p.priceChange?.h24 ?? null,
    age_days: p.pairCreatedAt ? (Date.now() - p.pairCreatedAt) / 86400000 : null,
    pool_address: p.pairAddress, dex_id: p.dexId,
    top10_share: null, mint_authority: null, freeze_authority: null,
    pair_url: p.url,
  };
}

// Mint account layout (SPL Token, 82 bytes): u32 mint_authority_option @0,
// pubkey @4, u64 supply @36, u8 decimals @44, u8 is_initialized @45,
// u32 freeze_authority_option @46, pubkey @50.
const RPCS = ['https://solana-rpc.publicnode.com', 'https://api.mainnet-beta.solana.com'];
async function checkAuthorities(addr) {
  // Prefer the same-origin proxy (server-side RPC works where the browser's
  // network cannot reach RPC endpoints directly), then try direct RPCs.
  try {
    const res = await fetch('/api/authorities/' + addr);
    if (res.ok) {
      const j = await res.json();
      if (j.mint_authority !== null || j.freeze_authority !== null) return j;
    }
  } catch { /* fall through to direct RPC */ }
  for (const rpc of RPCS) {
    try {
      const ctl = new AbortController();
      const t = setTimeout(() => ctl.abort(), 6000);
      const res = await fetch(rpc, {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, signal: ctl.signal,
        body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'getAccountInfo', params: [addr, { encoding: 'base64' }] }),
      });
      clearTimeout(t);
      const j = await res.json();
      const b64 = j?.result?.value?.data?.[0];
      if (!b64) continue;
      const buf = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
      if (buf.length < 82) continue;
      const dv = new DataView(buf.buffer);
      return {
        mint_authority: dv.getUint32(0, true) === 1,
        freeze_authority: dv.getUint32(46, true) === 1,
      };
    } catch { /* try next RPC */ }
  }
  return { mint_authority: null, freeze_authority: null };
}

async function checkToken(addr) {
  const box = $('#checkResult');
  box.hidden = false;
  box.innerHTML = '<p>Looking up live data…</p>';
  let t;
  try {
    t = await fetchViaProxy(addr);
  } catch {
    t = await fetchViaDexScreener(addr);
  }
  // Mint/freeze authority is not in CoinGecko's token data — verify it
  // directly against the Solana chain (best effort; stays "unverified" on failure).
  if (t.mint_authority == null || t.freeze_authority == null) {
    const auth = await checkAuthorities(addr);
    if (t.mint_authority == null) t.mint_authority = auth.mint_authority;
    if (t.freeze_authority == null) t.freeze_authority = auth.freeze_authority;
  }
  const { score, breakdown, verdict } = scoreToken(t);
  const lp = LAUNCHPADS.find((l) => l.dex === (t.dex_id === 'pumpfun' ? 'pump-fun' : t.dex_id === 'meteora' ? 'meteora-dbc' : t.dex_id === 'raydium' ? 'raydium-launchlab' : null));
  const c7 = lp ? SNAP.cohorts[lp.dex].day7 : null;
  const c30 = lp ? SNAP.cohorts[lp.dex].day30 : null;
  const ageTxt = t.age_days == null ? 'unknown' : t.age_days < 1 ? (t.age_days * 24).toFixed(1) + ' hours' : t.age_days.toFixed(1) + ' days';
  box.innerHTML = `
    <h3>${esc(t.symbol || '???')} ${t.name ? '· ' + esc(t.name) : ''}</h3>
    <span class="verdict ${verdict[0]}">${verdict[1]} — ${score}/100</span>
    <div class="fact-grid">
      <div><span>Age</span><span>${ageTxt}</span></div>
      <div><span>Price</span><span>${fmtPrice(t.price_usd)}</span></div>
      <div><span>Total reserve (all pools)</span><span>${fmtUSD(t.reserve_usd)}</span></div>
      <div><span>24h volume</span><span>${fmtUSD(t.volume_h24)}</span></div>
      <div><span>FDV</span><span>${fmtUSD(t.fdv_usd)}</span></div>
      <div><span>24h price change</span><span>${t.price_change_h24 == null ? '—' : t.price_change_h24.toFixed(1) + '%'}</span></div>
      <div><span>Top 10 holders</span><span>${t.top10_share == null ? 'unknown' : t.top10_share.toFixed(1) + '%'}</span></div>
      <div><span>Mint / freeze authority</span><span>${t.mint_authority == null ? 'unverified' : (t.mint_authority ? 'mint live' : 'mint revoked') + ' / ' + (t.freeze_authority ? 'freeze live' : 'freeze revoked')}</span></div>
    </div>
    <p class="score-line">Why this score: ${breakdown.map((b) => `${esc(b[0])} (+${b[1]})`).join(' · ')}</p>
    ${lp && c7 ? `<p class="score-line">Context: on ${esc(lp.label)}, only <b>${c7.active_share}%</b> of sampled tokens are still trading at day 7 and <b>${c30.alive_share}%</b> are alive at day 30. This token is being measured against that graveyard.</p>` : ''}
    <p class="src-links">Sources:
      ${t.pool_address ? `<a href="${CG_POOL(t.pool_address)}" target="_blank" rel="noopener">CoinGecko pool ↗</a>` : ''}
      <a href="${CG_TOKEN(addr)}" target="_blank" rel="noopener">CoinGecko token ↗</a>
      ${t.pair_url ? `<a href="${esc(t.pair_url)}" target="_blank" rel="noopener">DexScreener ↗</a>` : ''}
      <a href="${SOLSCAN(addr)}" target="_blank" rel="noopener">Solscan ↗</a>
      <span>· data via ${t.source === 'dexscreener' ? 'DexScreener (CoinGecko proxy offline)' : 'CoinGecko Pro API'}</span>
    </p>`;
}

// ---------- method ----------
function renderMethod() {
  const m = SNAP.methodology;
  $('#methodList').innerHTML = [
    `<b>Sample:</b> ${esc(m.sampling)}`,
    `<b>Liquid:</b> ${esc(m.liquid)}`,
    `<b>Active:</b> ${esc(m.active)} — alive = liquid or active; zombie = liquid but silent; dead = neither.`,
    `<b>Drawdown:</b> ${esc(m.drawdown)}`,
    `<b>Snapshot:</b> generated ${new Date(SNAP.generated_at).toLocaleString()} (${SNAP.mode} mode). Rebuild any time with <code>node scripts/fetch-snapshot.mjs</code>.`,
  ].map((x) => `<li>${x}</li>`).join('');
}

// ---------- boot ----------
document.addEventListener('DOMContentLoaded', async () => {
  try {
    await loadSnapshot();
    renderHero(); renderCurve(); renderScores(); renderGrave();
    renderFeed(SNAP.feed, 'Snapshot feed — CoinGecko Pro API (megafilter), ' + new Date(SNAP.generated_at).toLocaleString() + '. Hit “Refresh live” for the newest pools.');
    renderMethod();
  } catch (e) {
    document.querySelector('main').insertAdjacentHTML('afterbegin',
      `<div class="card" style="border-color:var(--red)"><h2>Could not load data</h2><p>${esc(e.message)}</p></div>`);
    return;
  }
  document.querySelectorAll('.toggle button').forEach((b) =>
    b.addEventListener('click', () => { graveCohort = b.dataset.cohort; renderGrave(); }));
  $('#refreshFeed').addEventListener('click', refreshFeed);
  $('#checkForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const addr = $('#tokenInput').value.trim();
    if (!/^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(addr)) {
      const box = $('#checkResult');
      box.hidden = false;
      box.innerHTML = '<p>That does not look like a Solana token address (base58, 32–44 chars). Paste the mint address, not a pool address.</p>';
      return;
    }
    const btn = $('#checkBtn');
    btn.disabled = true; btn.textContent = 'Checking…';
    try { await checkToken(addr); } catch (err) {
      const box = $('#checkResult');
      box.hidden = false;
      box.innerHTML = '<p>Lookup failed: ' + esc(err.message) + '. The token may not exist on Solana, or the data services are rate-limiting — try again in a minute.</p>';
    } finally { btn.disabled = false; btn.textContent = 'Check survival odds'; }
  });
});
