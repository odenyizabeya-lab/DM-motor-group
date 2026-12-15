'use strict';
/* DM Motor Group — HTTP server (zero dependencies) */
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
const require = createRequire(import.meta.url);
const http = require('http');
const fs = require('fs');
const path = require('path');
const { q, jparse } = require('./lib/db');
const api = require('./lib/api');

const PORT = process.env.PORT || 3000;
const ROOT = path.dirname(fileURLToPath(import.meta.url));
const PUBLIC = path.join(ROOT, 'public');
const ADMIN = path.join(ROOT, 'admin');
const UPLOADS = path.join(ROOT, 'uploads');

const MIME = {
  '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg',
  '.webp': 'image/webp', '.gif': 'image/gif', '.ico': 'image/x-icon', '.webmanifest': 'application/manifest+json',
  '.mp4': 'video/mp4', '.webm': 'video/webm', '.mov': 'video/quicktime', '.m4v': 'video/mp4',
  '.mp3': 'audio/mpeg', '.pdf': 'application/pdf', '.txt': 'text/plain; charset=utf-8', '.xml': 'application/xml',
};

/* ---------------- static file serving (with HTTP Range for video streaming) ---------------- */
function sendFile(req, res, filePath) {
  fs.stat(filePath, (err, st) => {
    if (err || !st.isFile()) { res.writeHead(404); return res.end('Not found'); }
    const ext = path.extname(filePath).toLowerCase();
    const mime = MIME[ext] || 'application/octet-stream';
    const size = st.size;
    const headers = {
      'Content-Type': mime,
      'Accept-Ranges': 'bytes',
      'Cache-Control': filePath.includes(path.join('uploads')) ? 'public, max-age=31536000, immutable' : 'public, max-age=3600',
    };
    if (req.method === 'HEAD') { res.writeHead(200, headers); return res.end(); }
    const range = req.headers.range;
    if (range && /^bytes=(\d*)-(\d*)$/.test(range) && size > 0) {
      const [, s, e] = range.match(/^bytes=(\d*)-(\d*)$/);
      let start = s === '' ? 0 : parseInt(s, 10);
      let end = e === '' ? size - 1 : Math.min(parseInt(e, 10), size - 1);
      if (start > end || start >= size) { res.writeHead(416, { 'Content-Range': `bytes */${size}` }); return res.end(); }
      headers['Content-Range'] = `bytes ${start}-${end}/${size}`;
      headers['Content-Length'] = end - start + 1;
      res.writeHead(206, headers);
      return fs.createReadStream(filePath, { start, end }).pipe(res);
    }
    headers['Content-Length'] = size;
    res.writeHead(200, headers);
    fs.createReadStream(filePath).pipe(res);
  });
}

function safeJoin(base, urlPath) {
  const p = path.normalize(decodeURIComponent(urlPath)).replace(/^([/\\])+/, '');
  const full = path.join(base, p);
  if (!full.startsWith(base)) return null;
  return full;
}

/* ---------------- SEO ---------------- */
function esc(s) { return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;'); }

function serveShell(req, res, seo = {}) {
  let html = fs.readFileSync(path.join(PUBLIC, 'index.html'), 'utf8');
  const BASE = seo.base || '';
  const meta = {
    TITLE: esc(seo.title || 'DM Motor Group — Premium International Automobile Dealership'),
    DESC: esc(seo.desc || 'Browse premium, luxury, SUV, sports and electric vehicles with full specifications, photography and video presentations. Trusted international motor dealership.'),
    URL: esc(seo.url || BASE + '/'),
    IMG: esc(seo.img || BASE + '/assets/hero.svg'),
    TYPE: esc(typeof seo.type === 'undefined' ? 'website' : seo.type),
    LD: seo.ld || '',
  };
  html = html.replace(/__TITLE__|__DESC__|__URL__|__IMG__|__TYPE__|__LD__|__OGVIDEO__|__TWCARD__/g, (m) => ({ TITLE: meta.TITLE, DESC: meta.DESC, URL: meta.URL, IMG: meta.IMG, TYPE: meta.TYPE, LD: meta.LD, OGVIDEO: '', TWCARD: 'summary_large_image' }[m.slice(2, -2)] || ''));
  if (seo.ssrSections) {
    const marker = '<main id="app" class="wrap-page"></main>';
    if (html.includes(marker)) html = html.replace(marker, `<main id="app" class="wrap-page">${seo.ssrSections}</main>`);
  }
  res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-cache' });
  res.end(html);
}

function serveSitemap(req, res) {
  const rows = q.all(`SELECT slug, updated_at FROM vehicles WHERE status IN ('published','reserved','sold') ORDER BY updated_at DESC`);
  const today = new Date().toISOString().slice(0, 10);
  const urls = ['', 'vehicles', 'showroom', 'videos', 'compare', 'contact']
    .map((p) => `  <url><loc>${esc(HOST + '/' + p)}</loc><changefreq>daily</changefreq><priority>${p ? '0.8' : '1.0'}</priority></url>`)
    .join('\n');
  const veh = rows.map((r) =>
    `  <url><loc>${esc(HOST + '/vehicles/' + r.slug)}</loc><lastmod>${(r.updated_at || today).replace(' ', 'T') + 'Z'}</lastmod><changefreq>daily</changefreq><priority>0.9</priority></url>`).join('\n');
  const xml = `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls}\n${veh}\n</urlset>`;
  res.writeHead(200, { 'Content-Type': 'application/xml; charset=utf-8' });
  res.end(xml);
}

let HOST = '';
/* ---------------- request handler ---------------- */
const server = http.createServer((req, res) => {
  const url = new URL(req.url, 'http://x');
  let p = url.pathname;
  HOST = process.env.PUBLIC_URL || `${req.headers['x-forwarded-proto'] || 'http'}://${req.headers.host || 'localhost:' + PORT}`;

  if (p.startsWith('/api/')) return api.handle(req, res, url).catch((e) => {
    console.error('[api]', e);
    if (!res.headersSent) { res.writeHead(500, { 'Content-Type': 'application/json' }); }
    res.end(JSON.stringify({ error: 'Server error' }));
  });

  if (p === '/robots.txt') { res.writeHead(200, { 'Content-Type': 'text/plain' }); return res.end('User-agent: *\nAllow: /\nDisallow: /admin\nSitemap: ' + HOST + '/sitemap.xml\n'); }
  if (p === '/sitemap.xml') return serveSitemap(req, res);

  // uploads → /media/... (receipts are private: staff endpoint only)
  if (p.startsWith('/media/receipts/')) { res.writeHead(404); return res.end('Not found'); }
  if (p.startsWith('/media/financing/')) { res.writeHead(404); return res.end('Not found'); }
  if (p.startsWith('/media/')) {
    const f = safeJoin(UPLOADS, p.slice('/media/'.length));
    return f ? sendFile(req, res, f) : (res.writeHead(404), res.end());
  }
  // admin app
  if (p === '/admin' || p.startsWith('/admin/')) {
    const f = safeJoin(ADMIN, p === '/admin' ? 'index.html' : p.slice('/admin/'.length));
    return f ? sendFile(req, res, f) : (res.writeHead(404), res.end());
  }
  // static assets from /public
  const staticF = safeJoin(PUBLIC, p);
  if (staticF && fs.existsSync(staticF) && fs.statSync(staticF).isFile()) return sendFile(req, res, staticF);

  // server-rendered homepage sections (local parity with the production worker)
  if (p === '/') {
    const rows = q.all(`SELECT v.id, v.slug, v.brand, v.model, v.year, v.price, v.currency, v.status, v.body_type, v.fuel,
      (SELECT thumb_url FROM media WHERE vehicle_id = v.id AND type = 'video' ORDER BY is_video_cover DESC, position ASC, id ASC LIMIT 1) AS thumb
      FROM vehicles v WHERE v.status IN ('published','reserved') ORDER BY v.is_featured DESC, v.created_at DESC LIMIT 500`);
    const tst = q.all(`SELECT name, location, rating, text FROM testimonials WHERE status = 'approved' ORDER BY id ASC LIMIT 12`);
    const money = (v) => (Number(v.price) > 0 ? `${v.currency || 'USD'} ${Number(v.price).toLocaleString('en-US')}` : 'Price on request');
    const cards = rows.map((v) => `<article class="ssr-card"><a class="ssr-ph-link" href="/vehicles/${esc(v.slug)}">${v.thumb ? `<img src="${esc(HOST + v.thumb)}" alt="${esc(v.brand + ' ' + v.model + ' ' + v.year)}" loading="lazy">` : '<div class="ssr-ph"><span>DM</span><small>Video presentation</small></div>'}</a><div class="ssr-cb"><h3><a href="/vehicles/${esc(v.slug)}">${esc(v.brand)} ${esc(v.model)}</a></h3><p class="ssr-meta">${esc(v.year || '')}${v.body_type ? ' · ' + esc(v.body_type) : ''}${v.fuel ? ' · ' + esc(v.fuel) : ''}</p><div class="ssr-row"><span class="ssr-price">${esc(money(v))}</span><span class="ssr-pill">${v.status === 'reserved' ? 'Reserved' : 'Available'}</span></div><a class="ssr-view" href="/vehicles/${esc(v.slug)}">View vehicle →</a></div></article>`).join('\n');
    const tstHtml = tst.length ? `<section class="ssr-sec"><div class="ssr-head"><span class="ssr-eyebrow">Customer experiences</span><h2>What our customers say</h2></div><div class="ssr-tcards">${tst.map((t) => `<blockquote class="ssr-tcard"><div class="ssr-stars">${'★'.repeat(Math.max(0, Math.min(5, Number(t.rating || 5))))}</div><p>“${esc(t.text)}”</p><footer><b>${esc(t.name)}</b>${t.location ? `<span>${esc(t.location)}</span>` : ''}</footer></blockquote>`).join('')}</div></section>` : '';
    const ssrSections = `<style>.ssr-hero{background:linear-gradient(150deg,#17365d,#0f2742);color:#fff;border-radius:22px;padding:56px 28px;text-align:center;margin-bottom:30px}.ssr-kicker{color:#e9ce8f;letter-spacing:3px;font-size:12px;text-transform:uppercase;font-weight:700}.ssr-hero h1{font-family:Georgia,serif;font-size:clamp(36px,6vw,58px);margin:12px 0 6px;color:#fff}.ssr-tag{font-family:Georgia,serif;font-style:italic;color:#e9ce8f;font-size:clamp(17px,2.6vw,23px);margin:0 0 14px}.ssr-desc{color:#c9d4e4;max-width:62ch;margin:0 auto 22px}.ssr-cta{display:flex;gap:12px;justify-content:center;flex-wrap:wrap}.ssr-btn{display:inline-block;padding:13px 26px;border-radius:10px;font-weight:600;text-decoration:none}.ssr-btn.p{background:#17365d;color:#fff;border:1px solid #e9ce8f}.ssr-btn.g{background:transparent;color:#fff;border:1px solid rgba(255,255,255,.45)}.ssr-sec{margin:34px 0}.ssr-head{text-align:center;margin-bottom:20px}.ssr-eyebrow{color:#8f6e1f;letter-spacing:2.6px;font-size:12px;text-transform:uppercase;font-weight:700}.ssr-head h2{font-family:Georgia,serif;font-size:30px;margin:8px 0 4px;color:#17365d}.ssr-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(270px,1fr));gap:20px}.ssr-card{background:#fff;border:1px solid #dfe5ec;border-radius:16px;overflow:hidden;display:flex;flex-direction:column}.ssr-ph-link{display:block;aspect-ratio:16/10;background:#0f2742}.ssr-ph-link img{width:100%;height:100%;object-fit:cover;display:block}.ssr-ph{height:100%;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:4px;color:#e9ce8f;background:linear-gradient(150deg,#1d4470,#0f2742)}.ssr-ph span{font-family:Georgia,serif;font-size:28px;font-weight:700}.ssr-ph small{color:#9fb0c6;font-size:11px;letter-spacing:1.6px;text-transform:uppercase}.ssr-cb{padding:16px 18px 18px;display:flex;flex-direction:column;gap:6px;flex:1}.ssr-cb h3{margin:0;font-size:19px}.ssr-cb h3 a{text-decoration:none;color:#20242a}.ssr-meta{margin:0;color:#707782;font-size:13.5px}.ssr-row{display:flex;justify-content:space-between;align-items:center;margin-top:auto;padding-top:8px}.ssr-price{font-family:Georgia,serif;font-size:20px;font-weight:700;color:#a9822f}.ssr-pill{font-size:11.5px;font-weight:700;text-transform:uppercase;color:#1f7a4d;border:1px solid #bfe3d2;background:#eef8f3;border-radius:99px;padding:4px 10px}.ssr-view{margin-top:10px;background:#17365d;color:#fff;text-decoration:none;text-align:center;font-weight:600;font-size:14px;padding:11px;border-radius:10px}.ssr-tcards{display:grid;grid-template-columns:repeat(auto-fill,minmax(270px,1fr));gap:18px}.ssr-tcard{margin:0;background:#fff;border:1px solid #dfe5ec;border-radius:16px;padding:20px}.ssr-stars{color:#c5a253;letter-spacing:2px}.ssr-tcard footer{color:#707782;font-size:13.5px}.ssr-tcard footer b{color:#17365d;display:block}</style>
  <section class="ssr-hero"><div class="ssr-kicker">United States Automobile Dealership</div><h1>DM Motor Group</h1><p class="ssr-tag">Exceptional Automobiles. Distinctive Standards.</p><p class="ssr-desc">Discover a carefully presented collection of exceptional automobiles from a United States-based dealership, with detailed vehicle presentations, transparent information and personalised purchasing assistance.</p><div class="ssr-cta"><a class="ssr-btn p" href="/vehicles">Explore the Collection</a><a class="ssr-btn g" href="/videos">Watch the Presentations</a></div></section>
  <section class="ssr-sec" id="allInventory"><div class="ssr-head"><span class="ssr-eyebrow">The Collection</span><h2>Discover Your Next Drive</h2><p>${rows.length} vehicles presented with full-length walkaround videos, transparent pricing and verified availability.</p></div><div class="ssr-grid">${cards}</div></section>
  ${tstHtml}`;
    return serveShell(req, res, { base: HOST, ssrSections });
  }

  // server-rendered showroom (local parity with production functions/showroom.js)
  if (p === '/showroom' || p === '/showroom/') {
    const rows = q.all(`SELECT v.id, v.slug, v.brand, v.model, v.year, v.price, v.currency, v.status, v.body_type, v.fuel,
      (SELECT thumb_url FROM media WHERE vehicle_id = v.id AND type = 'video' ORDER BY is_video_cover DESC, position ASC, id ASC LIMIT 1) AS thumb
      FROM vehicles v WHERE v.status IN ('published','reserved') ORDER BY v.is_featured DESC, v.created_at DESC`);
    const money = (v) => (Number(v.price) > 0 ? `${v.currency || 'USD'} ${Number(v.price).toLocaleString('en-US')}` : 'Price on request');
    const cards = rows.map((v) => `<article class="card"><a class="ph" href="/vehicles/${esc(v.slug)}">${v.thumb ? `<img src="${esc(v.thumb)}" alt="${esc(v.brand + ' ' + v.model + ' ' + v.year)}" loading="lazy">` : '<div class="ph-empty"><span>DM</span><small>Video presentation</small></div>'}</a><div class="cb"><h2><a href="/vehicles/${esc(v.slug)}">${esc(v.brand)} ${esc(v.model)}</a></h2><p class="meta">${esc(v.year || '')}${v.body_type ? ' · ' + esc(v.body_type) : ''}${v.fuel ? ' · ' + esc(v.fuel) : ''}</p><div class="row"><span class="price">${esc(money(v))}</span><span class="pill">${v.status === 'reserved' ? 'Reserved' : 'Available'}</span></div><a class="view" href="/vehicles/${esc(v.slug)}">View vehicle →</a></div></article>`).join('\n');
    const ld = { '@context': 'https://schema.org', '@type': 'ItemList', name: 'DM Motor Group — Vehicle Showroom', numberOfItems: rows.length, itemListElement: rows.map((v, i) => ({ '@type': 'ListItem', position: i + 1, item: { '@type': 'Car', name: `${v.brand} ${v.model} ${v.year}`.trim(), url: HOST + '/vehicles/' + v.slug } })) };
    const html = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Vehicle Showroom — DM Motor Group | United States Automobile Dealership</title><meta name="description" content="Browse ${rows.length} vehicles at the DM Motor Group showroom with full-length video presentations and transparent pricing."><link rel="canonical" href="${HOST}/showroom"><meta property="og:title" content="Vehicle Showroom — DM Motor Group"><meta property="og:type" content="website"><meta property="og:url" content="${HOST}/showroom"><script type="application/ld+json">${JSON.stringify(ld).replace(/</g, '\\u003c')}</script><style>*{box-sizing:border-box}body{margin:0;font-family:system-ui,sans-serif;color:#20242a}.top{background:#17365d;color:#fff}.top-in{max-width:1240px;margin:0 auto;padding:16px 24px;display:flex;gap:18px;flex-wrap:wrap}.logo{color:#fff;text-decoration:none;font-weight:700;letter-spacing:2px}.top nav{margin-left:auto;display:flex;gap:18px}.top nav a{color:#c9d4e4;text-decoration:none}.wrap{max-width:1240px;margin:0 auto;padding:28px 24px 60px}h1{color:#17365d;margin:0 0 10px}.intro{color:#707782;max-width:68ch}.grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(280px,1fr));gap:20px;margin-top:22px}.card{border:1px solid #dfe5ec;border-radius:16px;overflow:hidden;display:flex;flex-direction:column}.ph{display:block;aspect-ratio:16/10;background:#0f2742}.ph img{width:100%;height:100%;object-fit:cover;display:block}.ph-empty{height:100%;display:flex;flex-direction:column;align-items:center;justify-content:center;color:#e9ce8f;background:linear-gradient(150deg,#1d4470,#0f2742)}.cb{padding:16px 18px;display:flex;flex-direction:column;gap:6px}.cb h2{margin:0;font-size:19px}.cb h2 a{text-decoration:none;color:#20242a}.meta{margin:0;color:#707782;font-size:13.5px}.row{display:flex;justify-content:space-between;align-items:center;margin-top:8px}.price{color:#a9822f;font-weight:700;font-size:20px}.pill{font-size:11.5px;font-weight:700;text-transform:uppercase;color:#1f7a4d;border:1px solid #bfe3d2;background:#eef8f3;border-radius:99px;padding:4px 10px}.view{margin-top:10px;background:#17365d;color:#fff;text-decoration:none;text-align:center;padding:11px;border-radius:10px;font-weight:600}footer{background:#17365d;color:#c9d4e4}.foot{max-width:1240px;margin:0 auto;padding:28px 24px;font-size:14px;line-height:1.7}footer a{color:#e9ce8f}</style></head><body><header class="top"><div class="top-in"><a class="logo" href="/">DM MOTOR GROUP</a><nav><a href="/">Home</a><a href="/showroom">Showroom</a><a href="/videos">Videos</a><a href="/company">Company</a><a href="/contact">Contact</a></nav></div></header><main class="wrap"><h1>Vehicle Showroom</h1><p class="intro">${rows.length} vehicles presented with full-length walkaround videos, transparent pricing and verified availability.</p><div class="grid">${cards}</div></main><footer><div class="foot">DM Motor Group · 3005 Flameleaf St, Garland, TX 75044-6539, USA · Texas Dealer License P171725 (TxDMV)<br><a href="/company">Company information</a> · <a href="/privacy">Privacy Policy</a> · <a href="/terms">Terms</a> · <a href="/contact">Contact</a></div></footer></body></html>`;
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'public, max-age=300' });
    return res.end(html);
  }

  // SEO for vehicle detail pages (renders into app shell)
  const mVeh = p.match(/^\/vehicles\/([a-z0-9-]+)\/?$/i);
  if (mVeh) {
    const v = q.get(`SELECT slug, brand, model, year, price, currency, description, status FROM vehicles WHERE slug = ?`, mVeh[1]);
    if (v) {
      const cover = q.get(`SELECT url FROM media WHERE vehicle_id = (SELECT id FROM vehicles WHERE slug = ?) ORDER BY is_video_cover DESC, position ASC LIMIT 1`, v.slug);
      const base = HOST;
      const ld = {
        '@context': 'https://schema.org', '@type': 'Car',
        name: `${v.brand} ${v.model} ${v.year}`, vehicleModelDate: String(v.year),
        brand: { '@type': 'Brand', name: v.brand }, model: v.model,
        offers: { '@type': 'Offer', price: v.price, priceCurrency: v.currency, availability: v.status === 'published' ? 'https://schema.org/InStock' : 'https://schema.org/OutOfStock' },
        image: cover && cover.url ? base + cover.url : undefined,
        itemCondition: v.condition === 'New' ? 'https://schema.org/NewCondition' : 'https://schema.org/UsedCondition',
      };
      const seoDesc = String(v.description || '').replace(/\bnot verified\s*:?[^.]*/gi, '').replace(/\s+/g, ' ').trim();
      if (!seoDesc) ld.description = `View the ${v.brand} ${v.model} ${v.year} at DM Motor Group.`;
      else ld.description = seoDesc.slice(0, 300);
      return serveShell(req, res, {
        title: `${v.brand} ${v.model} ${v.year} — DM Motor Group`,
        desc: v.description ? String(v.description).slice(0, 180) : `View the ${v.brand} ${v.model} ${v.year} at DM Motor Group.`,
        url: base + '/vehicles/' + v.slug, img: cover && cover.url ? base + cover.url : undefined,
        type: 'product', base, ld: JSON.stringify(ld),
      });
    }
  }
  return serveShell(req, res, { base: HOST });
});

server.listen(PORT, () => console.log(`✦ DM Motor Group platform running → http://localhost:${PORT}  (admin: /admin)`));
