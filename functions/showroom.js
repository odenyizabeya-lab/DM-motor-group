/* =============================================================================
 * /showroom — server-rendered, crawlable vehicle listing page.
 * Google (and every other crawler) receives the complete inventory as real
 * HTML — names, years, prices, availability and one link per vehicle —
 * instead of an empty JavaScript shell. The interactive app showroom lives
 * at /vehicles; this page is its public, indexable twin.
 * ========================================================================== */
import L from '../shared/api-lib.js';
import { HTML_HEADERS } from '../shared/security.js';

const esc = (s) => String(s == null ? '' : s)
  .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
function absUrl(base, u) {
  const s = String(u || '').trim();
  if (!s) return '';
  if (/^https?:\/\//i.test(s)) return s;
  return base + (s.startsWith('/') ? s : '/' + s);
}
const money = (v) => (Number(v.price) > 0 ? `${v.currency || 'USD'} ${Number(v.price).toLocaleString('en-US')}` : 'Price on request');

export async function onRequest({ request, env }) {
  const url = new URL(request.url);
  const base = String(env.SITE_URL || `${url.protocol}//${url.hostname}`).replace(/\/+$/, '');
  let vehicles = [];
  try {
    vehicles = await L.rest.get(env, 'vehicles', {
      status: 'in.(published,reserved)',
      select: 'id,slug,brand,model,year,price,currency,status,body_type,fuel,is_featured',
      order: 'created_at.desc', limit: '500',
    }).catch(() => []) || [];
  } catch { vehicles = []; }
  vehicles.sort((a, b) => (Number(b.is_featured || 0) - Number(a.is_featured || 0)));

  /* first video (prefer the cover clip) per vehicle → genuine thumbnail */
  const thumbByVehicle = new Map();
  if (vehicles.length) {
    try {
      const ids = vehicles.map((v) => v.id).filter(Boolean);
      const media = await L.rest.get(env, 'media', {
        vehicle_id: `in.(${ids.join(',')})`, type: 'eq.video',
        select: 'vehicle_id,url,thumb_url,position,is_video_cover',
        order: 'position.asc,id.asc', limit: '1000',
      }).catch(() => []);
      for (const m of media || []) {
        const cur = thumbByVehicle.get(m.vehicle_id);
        if (!cur || (m.is_video_cover && !cur.thumb_url)) thumbByVehicle.set(m.vehicle_id, { thumb: absUrl(base, m.thumb_url), url: absUrl(base, m.url) });
      }
    } catch {}
  }

  const ld = {
    '@context': 'https://schema.org',
    '@type': 'ItemList',
    name: 'DM Motor Group — Vehicle Showroom',
    numberOfItems: vehicles.length,
    itemListElement: vehicles.map((v, i) => ({
      '@type': 'ListItem', position: i + 1,
      item: {
        '@type': 'Car',
        name: `${v.brand} ${v.model} ${v.year}`.trim(),
        url: `${base}/vehicles/${v.slug}`,
        ...(Number(v.price) > 0 ? { offers: { '@type': 'Offer', price: String(v.price), priceCurrency: v.currency || 'USD', availability: v.status === 'published' ? 'https://schema.org/InStock' : 'https://schema.org/LimitedAvailability' } } : {}),
      },
    })),
  };

  const cards = vehicles.map((v) => {
    const t = thumbByVehicle.get(v.id) || {};
    const mediaHtml = t.thumb
      ? `<img src="${esc(t.thumb)}" alt="${esc(`${v.brand} ${v.model} ${v.year}`)}" loading="lazy">`
      : `<div class="ph-empty"><span>DM</span><small>Video presentation</small></div>`;
    const meta = [v.body_type, v.fuel].filter(Boolean).join(' · ');
    return `<article class="card">
      <a class="ph" href="/vehicles/${esc(v.slug)}" aria-label="${esc(`${v.brand} ${v.model} ${v.year}`)}">${mediaHtml}</a>
      <div class="cb">
        <h2><a href="/vehicles/${esc(v.slug)}">${esc(v.brand)} ${esc(v.model)}</a></h2>
        <p class="meta">${esc(v.year || '')}${meta ? ' · ' + esc(meta) : ''}</p>
        <div class="row"><span class="price">${esc(money(v))}</span><span class="pill ${v.status === 'reserved' ? 'res' : ''}">${v.status === 'reserved' ? 'Reserved' : 'Available'}</span></div>
        <a class="view" href="/vehicles/${esc(v.slug)}">View vehicle →</a>
      </div>
    </article>`;
  }).join('\n');

  const html = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="tiktok-developers-site-verification" content="V7NSEG4gTaXiMtHzSBs020IR9no18Hs5">
<title>Vehicle Showroom — DM Motor Group | United States Automobile Dealership</title>
<meta name="description" content="Browse ${vehicles.length} vehicles at the DM Motor Group showroom — luxury, SUV, sports and electric automobiles with full-length video presentations, transparent pricing and verified availability.">
<link rel="canonical" href="${base}/showroom">
<meta property="og:title" content="Vehicle Showroom — DM Motor Group">
<meta property="og:description" content="${vehicles.length} vehicles presented with full-length walkaround videos, transparent pricing and verified availability at DM Motor Group, a United States automobile dealership.">
<meta property="og:type" content="website">
<meta property="og:url" content="${base}/showroom">
<meta property="og:image" content="${base}/assets/hero.svg">
<meta name="twitter:card" content="summary_large_image">
<meta name="twitter:title" content="Vehicle Showroom — DM Motor Group">
<meta name="twitter:description" content="${vehicles.length} vehicles with full-length video presentations at DM Motor Group.">
<link rel="icon" href="/assets/icon.svg" type="image/svg+xml">
<link rel="apple-touch-icon" href="/apple-touch-icon.png">
<script type="application/ld+json">${JSON.stringify(ld).replace(/</g, '\\u003c')}</script>
<style>
  *{box-sizing:border-box}body{margin:0;font-family:system-ui,-apple-system,'Segoe UI',Roboto,sans-serif;background:#fff;color:#20242a;line-height:1.55}
  a{color:inherit}
  .top{background:#17365d;color:#fff}
  .top-in{max-width:1240px;margin:0 auto;padding:16px 24px;display:flex;align-items:center;gap:18px;flex-wrap:wrap}
  .logo{font-weight:700;letter-spacing:2px;font-size:16px;color:#fff;text-decoration:none}
  .logo em{font-style:normal;color:#e9ce8f}
  .top nav{margin-left:auto;display:flex;gap:18px;flex-wrap:wrap}
  .top nav a{color:#c9d4e4;text-decoration:none;font-size:15px}
  .top nav a:hover{color:#fff}
  .wrap{max-width:1240px;margin:0 auto;padding:28px 24px 60px}
  .crumb{color:#707782;font-size:14px;margin-bottom:12px}.crumb a{color:#707782;text-decoration:none}.crumb a:hover{color:#17365d}
  h1{font-family:Georgia,'Times New Roman',serif;font-size:clamp(30px,5vw,44px);margin:0 0 10px;color:#17365d}
  .intro{color:#707782;max-width:68ch;margin:0 0 26px;font-size:16.5px}
  .grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(280px,1fr));gap:20px}
  .card{background:#fff;border:1px solid #dfe5ec;border-radius:16px;overflow:hidden;box-shadow:0 10px 30px -18px rgba(23,54,93,.28);display:flex;flex-direction:column}
  .ph{display:block;aspect-ratio:16/10;background:#0f2742;overflow:hidden}
  .ph img{width:100%;height:100%;object-fit:cover;display:block}
  .ph-empty{height:100%;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:4px;color:#e9ce8f;background:linear-gradient(150deg,#1d4470,#0f2742)}
  .ph-empty span{font-family:Georgia,serif;font-size:30px;font-weight:700}
  .ph-empty small{color:#9fb0c6;font-size:12px;letter-spacing:1.6px;text-transform:uppercase}
  .cb{padding:16px 18px 18px;display:flex;flex-direction:column;gap:6px;flex:1}
  .cb h2{font-size:19px;margin:0;line-height:1.25}
  .cb h2 a{text-decoration:none;color:#20242a}
  .cb h2 a:hover{color:#8f6e1f}
  .meta{margin:0;color:#707782;font-size:13.5px}
  .row{display:flex;align-items:center;justify-content:space-between;gap:10px;margin-top:auto;padding-top:10px}
  .price{font-family:Georgia,serif;font-size:20px;font-weight:700;color:#a9822f}
  .pill{font-size:11.5px;font-weight:700;letter-spacing:.6px;text-transform:uppercase;color:#1f7a4d;border:1px solid #bfe3d2;background:#eef8f3;border-radius:99px;padding:4px 10px}
  .pill.res{color:#8f6e1f;border-color:#e7d9ae;background:#fbf7ec}
  .view{margin-top:8px;display:inline-block;background:#17365d;color:#fff;text-decoration:none;font-weight:600;font-size:14px;padding:11px 18px;border-radius:10px;text-align:center}
  .view:hover{background:#0f2742}
  footer{background:#17365d;color:#c9d4e4;margin-top:20px}
  .foot{max-width:1240px;margin:0 auto;padding:30px 24px 44px;font-size:14px;line-height:1.7}
  .foot a{color:#e9ce8f;text-decoration:none}
  @media(max-width:640px){.wrap{padding:20px 16px 50px}.top-in{padding:14px 16px}}
</style>
</head>
<body>
<header class="top"><div class="top-in">
  <a class="logo" href="/">DM MOTOR <em>GROUP</em></a>
  <nav><a href="/">Home</a><a href="/showroom">Showroom</a><a href="/videos">Videos</a><a href="/company">Company</a><a href="/contact">Contact</a></nav>
</div></header>
<main class="wrap">
  <p class="crumb"><a href="/">Home</a> → Showroom</p>
  <h1>Vehicle Showroom</h1>
  <p class="intro">${vehicles.length} vehicles presented with full-length walkaround videos of the actual vehicle, transparent pricing and verified availability. Open any vehicle to watch its presentation, read the complete specification and enquire or purchase securely.</p>
  <div class="grid">
${cards}
  </div>
</main>
<footer><div class="foot">
  DM Motor Group · 3005 Flameleaf St, Garland, TX 75044-6539, USA · Texas Dealer License P171725 (TxDMV)<br>
  <a href="/company">Company information</a> · <a href="/privacy">Privacy Policy</a> · <a href="/terms">Terms</a> · <a href="/contact">Contact</a><br>
  © ${new Date().getUTCFullYear()} DM Motor Group. All vehicle listings are presented with their own video footage.
</div></footer>
</body>
</html>`;
  return new Response(html, { status: 200, headers: { ...HTML_HEADERS, 'Cache-Control': 'public, max-age=300' } });
}
