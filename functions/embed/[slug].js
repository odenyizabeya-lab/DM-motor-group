/* =============================================================================
 * Embed player — /embed/:slug
 * A minimal, dependency-free full-screen video page for one vehicle, used as
 * the Twitter/X player-card target and as a clean video-first landing for
 * shared links. Autoplays muted (the only autoplay browsers allow without a
 * gesture), loops, and carries the vehicle name, price and a View Details
 * link back to the full listing.
 * ========================================================================== */
import L from '../../shared/api-lib.js';
import { HTML_HEADERS } from '../../shared/security.js';

const esc = (s) => String(s == null ? '' : s)
  .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
function absUrl(base, u) {
  const s = String(u || '').trim();
  if (!s) return '';
  if (/^https?:\/\//i.test(s)) return s;
  return base + (s.startsWith('/') ? s : '/' + s);
}

export async function onRequest({ request, env, params }) {
  const slug = params.slug;
  const url = new URL(request.url);
  const base = String(env.SITE_URL || `${url.protocol}//${url.hostname}`).replace(/\/+$/, '');
  let v = null;
  try {
    const rows = await L.rest.get(env, 'vehicles', { slug: `eq.${slug}`, select: 'id,slug,brand,model,year,price,currency,status' });
    v = rows && rows[0];
  } catch {}
  if (!v || !['published', 'reserved'].includes(v.status)) {
    return new Response('<!doctype html><title>Vehicle not found — DM Motor Group</title>', { status: 404, headers: HTML_HEADERS });
  }
  let videoUrl = '';
  let poster = '';
  try {
    const vids = await L.rest.get(env, 'media', { vehicle_id: `eq.${v.id}`, type: 'eq.video', select: 'url,thumb_url', order: 'position.asc,id.asc', limit: '1' }).catch(() => []);
    const vid = vids && vids[0];
    if (vid && vid.url) videoUrl = absUrl(base, vid.url);
    if (vid && vid.thumb_url) poster = absUrl(base, vid.thumb_url);
  } catch {}
  if (!videoUrl) {
    return new Response('<!doctype html><title>Video unavailable — DM Motor Group</title>', { status: 404, headers: HTML_HEADERS });
  }
  const name = `${v.brand} ${v.model} ${v.year}`.trim();
  const price = Number(v.price) > 0 ? `${v.currency || 'USD'} ${Number(v.price).toLocaleString('en-US')}` : 'Price on request';
  const pageUrl = `${base}/vehicles/${v.slug}?shared=1`;
  /* YouTube-hosted videos (Supabase MP4 removed after publication) embed via iframe */
  const ytM = String(videoUrl).match(/(?:youtube\.com\/(?:watch\?v=|embed\/|shorts\/)|youtu\.be\/)([\w-]{6,})/i);
  const mediaHtml = ytM
    ? `<iframe src="https://www.youtube-nocookie.com/embed/${esc(ytM[1])}?autoplay=1&mute=1&loop=1&playlist=${esc(ytM[1])}&playsinline=1&controls=1&rel=0" title="${esc(name)}" allow="autoplay; encrypted-media; picture-in-picture; fullscreen" allowfullscreen referrerpolicy="strict-origin-when-same-origin"></iframe>`
    : `<video src="${esc(videoUrl)}"${poster ? ` poster="${esc(poster)}"` : ''} autoplay muted loop playsinline controls></video>`;
  const html = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<meta name="tiktok-developers-site-verification" content="V7NSEG4gTaXiMtHzSBs020IR9no18Hs5">
<title>${esc(name)} — DM Motor Group</title>
<meta name="robots" content="noindex">
<style>
  *{box-sizing:border-box}html,body{margin:0;height:100%;background:#05070a;font-family:system-ui,-apple-system,'Segoe UI',Roboto,sans-serif}
  .wrap{position:relative;height:100dvh}
  video,iframe{position:absolute;inset:0;width:100%;height:100%;object-fit:cover;background:#000;border:0}
  .bar{position:absolute;left:0;right:0;bottom:0;display:flex;align-items:center;gap:14px;padding:16px 20px calc(16px + env(safe-area-inset-bottom,0px));background:linear-gradient(180deg,transparent,rgba(5,8,12,.88) 45%);color:#fff}
  .bar .t{font-weight:700;font-size:17px;line-height:1.25}
  .bar .p{color:#e9ce8f;font-weight:700;font-size:16px;white-space:nowrap}
  .bar a{margin-left:auto;flex:none;background:#17365d;color:#fff;text-decoration:none;font-weight:600;font-size:14.5px;padding:12px 20px;border-radius:99px;border:1px solid rgba(233,206,143,.5)}
  .brand{position:absolute;top:14px;left:18px;color:#e9ce8f;font-size:11px;letter-spacing:2.6px;font-weight:700;text-transform:uppercase;text-shadow:0 1px 8px rgba(0,0,0,.7)}
</style>
</head>
<body>
<div class="wrap">
  <span class="brand">DM Motor Group</span>
  ${mediaHtml}
  <div class="bar">
    <div><div class="t">${esc(name)}</div><div class="p">${esc(price)}</div></div>
    <a href="${esc(pageUrl)}">View Details</a>
  </div>
</div>
</body>
</html>`;
  return new Response(html, { status: 200, headers: HTML_HEADERS });
}
