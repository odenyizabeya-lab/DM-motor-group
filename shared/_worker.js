/* =============================================================================
 * DM Motor Group — advanced-mode _worker.js
 * One Worker handles everything on the domain:
 *   /api/*          → REST API (Supabase-shaped dispatcher in functions/api)
 *   /sitemap.xml    → live sitemap from Supabase
 *   /vehicles/:slug → SEO shell with real vehicle data
 *   everything else → static asset → admin shell → SPA shell
 * Built into dist/_worker.js by build.mjs (esbuild).
 * ========================================================================== */
import { onRequest as apiOnRequest } from '../functions/api/[[path]].js';
import { onRequest as vehicleOnRequest } from '../functions/vehicles/[slug].js';
import { onRequest as embedOnRequest } from '../functions/embed/[slug].js';
import { onRequest as showroomOnRequest } from '../functions/showroom.js';
import { onRequest as sitemapOnRequest } from '../functions/sitemap.xml.js';
import { HTML_HEADERS } from './security.js';

const esc = (s) => String(s == null ? '' : s)
  .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

const SPA_TITLES = new Map([
  ['/', 'DM Motor Group — United States Automobile Dealership'],
  ['/vehicles', 'Vehicle Showroom — DM Motor Group'],
  ['/videos', 'Video Presentations — DM Motor Group'],
  ['/compare', 'Compare Vehicles — DM Motor Group'],
  ['/contact', 'Contact Us — DM Motor Group'],
  ['/account', 'Customer Account — DM Motor Group'],
  ['/about', 'About DM Motor Group | United States Automobile Dealership'],
  ['/faq', 'Frequently Asked Questions | DM Motor Group'],
  ['/terms', 'Terms and Conditions of Sale | DM Motor Group'],
  ['/privacy', 'Privacy Policy | DM Motor Group'],
  ['/refund', 'Refund and Cancellation Policy | DM Motor Group'],
  ['/delivery', 'Delivery Information | DM Motor Group'],
  ['/international', 'International Shipping & Delivery | DM Motor Group'],
  ['/inspection', 'Vehicle Inspection Policy | DM Motor Group'],
  ['/trust', 'Customer Trust | DM Motor Group'],
  ['/support', 'Customer Support | DM Motor Group'],
  ['/verification', 'Business Verification — DM Motor Group'],
  ['/company', 'Company Information — DM Motor Group'],
  ['/sourcing', 'International Vehicle Sourcing — DM Motor Group'],
  ['/reviews', 'Customer Reviews — DM Motor Group'],
]);

const HTML = HTML_HEADERS;

const SPA_DESC = 'United States automobile dealership presenting exceptional luxury, SUV, sports and electric vehicles with full specifications, photography and full-length video presentations for domestic and international customers.';

/* Replace the SEO placeholders in a served HTML document.  This must run for
 * every HTML response, including index.html returned by the static asset
 * handler — otherwise routes ship literal __TITLE__ tags. */
function renderHtml(html, pathname, base, notFound = false) {
  const title = notFound
    ? 'Page not found — DM Motor Group'
    : (SPA_TITLES.get(pathname) || (/^\/promotion\//.test(pathname) ? 'Featured Vehicle — DM Motor Group' : (/^\/sourcing-deposit\//.test(pathname) ? 'Vehicle Sourcing Deposit — DM Motor Group' : (/^\/checkout\//.test(pathname) ? 'Secure Checkout — DM Motor Group' : 'DM Motor Group — United States Automobile Dealership'))));
  return String(html).replace(/__(TITLE|DESC|URL|IMG|TYPE|LD|OGVIDEO|TWCARD)__/g, (m, k) => ({
    TITLE: esc(title),
    DESC: esc(SPA_DESC),
    URL: esc(base + pathname),
    IMG: esc(`${base}/assets/hero.svg`),
    TYPE: esc('website'),
    LD: '',
    OGVIDEO: '',
    TWCARD: esc('summary_large_image'),
  }[k] || ''));
}

/* Maintenance mode: read the flag through the edge cache so ordinary page
 * views do not hit the database. Fails open — a database hiccup must never
 * take the public site offline. */
async function maintenanceOn(env, ctx) {
  if (!env.SUPABASE_URL || !env.SUPABASE_SERVICE_KEY) return false;
  try {
    const cache = caches.default;
    const key = new Request('https://dm-maintenance.internal/flag');
    let hit = await cache.match(key);
    if (!hit) {
      const r = await fetch(`${env.SUPABASE_URL}/rest/v1/settings?key=eq.maintenance_mode&select=value`, {
        headers: { apikey: env.SUPABASE_SERVICE_KEY, Authorization: `Bearer ${env.SUPABASE_SERVICE_KEY}` },
      });
      const rows = r.ok ? await r.json().catch(() => []) : [];
      const on = String((rows && rows[0] && rows[0].value) || '').toLowerCase() === 'yes';
      hit = new Response(on ? '1' : '0', { headers: { 'Cache-Control': 'max-age=60' } });
      if (ctx) ctx.waitUntil(cache.put(key, hit.clone()));
    }
    return (await hit.text()) === '1';
  } catch { return false; }
}


/* -------------------------------------------------------------------------
 * Server-rendered trust pages (/company, /privacy): search engines and
 * visitors without JavaScript get the complete, crawlable content directly.
 * Facts match the settings-backed /api/company record exactly.
 * ------------------------------------------------------------------------- */
function trustShell(title, desc, path, bodyHtml, base, ld) {
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="tiktok-developers-site-verification" content="V7NSEG4gTaXiMtHzSBs020IR9no18Hs5">
<title>${esc(title)}</title>
<meta name="description" content="${esc(desc)}">
<link rel="canonical" href="${esc(base + path)}">
<meta property="og:title" content="${esc(title)}">
<meta property="og:description" content="${esc(desc)}">
<meta property="og:type" content="website">
<meta property="og:url" content="${esc(base + path)}">
<meta name="twitter:card" content="summary">
<link rel="icon" href="/assets/icon.svg" type="image/svg+xml">
<link rel="apple-touch-icon" href="/apple-touch-icon.png">
<link rel="stylesheet" href="/styles.css?v=106">
<script type="application/ld+json">${JSON.stringify(ld)}</script>
</head>
<body>
<header style="padding:18px 0;border-bottom:1px solid var(--line)"><div class="wrap" style="display:flex;justify-content:space-between;gap:16px;flex-wrap:wrap;align-items:center">
<a class="logo" href="/"><span class="logo-mark">DM</span><span class="logo-text">DM MOTOR <em>GROUP</em></span></a>
<nav style="display:flex;gap:18px;flex-wrap:wrap;font-size:15px">
<a href="/#showroom">Showroom</a><a href="/company">Company Information</a><a href="/privacy">Privacy Policy</a><a href="/contact">Contact</a>
</nav></div></header>
<main class="wrap-page">
${bodyHtml}
</main>
<footer style="padding:26px 0 40px;border-top:1px solid var(--line);margin-top:30px"><div class="wrap" style="color:var(--ink-faint);font-size:14.5px;line-height:1.7">
DM Motor Group · 3005 Flameleaf St, Garland, TX 75044-6539, USA · Documentation office: 1325 Money St, Apt 23A, Augusta, KS 67010-1664, USA<br>
<a href="/company">Company information</a> · <a href="/privacy">Privacy policy</a> · <a href="/terms">Terms</a> · <a href="/#showroom">Showroom</a>
</div></footer>
<script src="/app.js?v=157" defer></script>
</body>
</html>`;
}

/* Homepage SSR sections: hero identity + the live collection (real vehicle
 * links/prices) + approved testimonials only. Crawlers and no-JS visitors
 * get complete, readable content; with JavaScript the SPA re-renders #app
 * interactively. Empty sections are omitted — never placeholder text. */
async function homeSsrSections(env, base) {
  if (!env.SUPABASE_URL || !env.SUPABASE_SERVICE_KEY) return null;
  const H = { apikey: env.SUPABASE_SERVICE_KEY, Authorization: 'Bearer ' + env.SUPABASE_SERVICE_KEY };
  const get = async (path) => {
    const r = await fetch(`${env.SUPABASE_URL}/rest/v1/${path}`, { headers: H });
    return r.ok ? r.json() : [];
  };
  const [vehicles, media, testimonials] = await Promise.all([
    get('vehicles?status=in.(published,reserved)&select=id,slug,brand,model,year,price,currency,status,body_type,fuel,is_featured&order=is_featured.desc,created_at.desc&limit=500'),
    get('media?type=eq.video&select=vehicle_id,thumb_url,position,is_video_cover&order=position.asc,id.asc&limit=1000'),
    get('testimonials?status=eq.approved&select=name,location,rating,text&order=id.asc&limit=12'),
  ]);
  if (!vehicles || !vehicles.length) return null;
  const thumbByVehicle = new Map();
  for (const m of media || []) {
    const cur = thumbByVehicle.get(m.vehicle_id);
    if (!cur || (m.is_video_cover && !cur)) thumbByVehicle.set(m.vehicle_id, String(m.thumb_url || '').trim());
  }
  const abs = (u) => { const s = String(u || '').trim(); if (!s) return ''; return /^https?:\/\//i.test(s) ? s : base + (s.startsWith('/') ? s : '/' + s); };
  const money = (v) => (Number(v.price) > 0 ? `${v.currency || 'USD'} ${Number(v.price).toLocaleString('en-US')}` : 'Price on request');
  const cards = vehicles.map((v) => {
    const t = thumbByVehicle.get(v.id) || '';
    const mediaHtml = t ? `<img src="${esc(abs(t))}" alt="${esc(`${v.brand} ${v.model} ${v.year}`)}" loading="lazy">` : `<div class="ssr-ph"><span>DM</span><small>Video presentation</small></div>`;
    const meta = [v.body_type, v.fuel].filter(Boolean).join(' · ');
    return `<article class="ssr-card"><a class="ssr-ph-link" href="/vehicles/${esc(v.slug)}">${mediaHtml}</a><div class="ssr-cb"><h3><a href="/vehicles/${esc(v.slug)}">${esc(v.brand)} ${esc(v.model)}</a></h3><p class="ssr-meta">${esc(v.year || '')}${meta ? ' · ' + esc(meta) : ''}</p><div class="ssr-row"><span class="ssr-price">${esc(money(v))}</span><span class="ssr-pill">${v.status === 'reserved' ? 'Reserved' : 'Available'}</span></div><a class="ssr-view" href="/vehicles/${esc(v.slug)}">View vehicle →</a></div></article>`;
  }).join('\n');
  const testimonialsHtml = (testimonials && testimonials.length)
    ? `<section class="ssr-sec"><div class="ssr-head"><span class="ssr-eyebrow">Customer experiences</span><h2>What our customers say</h2></div><div class="ssr-tcards">${testimonials.map((t) => `<blockquote class="ssr-tcard"><div class="ssr-stars">${'★'.repeat(Math.max(0, Math.min(5, Number(t.rating || 5))))}</div><p>“${esc(t.text)}”</p><footer><b>${esc(t.name)}</b>${t.location ? `<span>${esc(t.location)}</span>` : ''}</footer></blockquote>`).join('')}</div></section>`
    : '';
  return `<style>
  .ssr-hero{background:linear-gradient(150deg,#17365d,#0f2742);color:#fff;border-radius:22px;padding:56px 28px;text-align:center;margin-bottom:30px}
  .ssr-kicker{color:#e9ce8f;letter-spacing:3px;font-size:12px;text-transform:uppercase;font-weight:700}
  .ssr-hero h1{font-family:Georgia,serif;font-size:clamp(36px,6vw,58px);margin:12px 0 6px;color:#fff}
  .ssr-tag{font-family:Georgia,serif;font-style:italic;color:#e9ce8f;font-size:clamp(17px,2.6vw,23px);margin:0 0 14px}
  .ssr-desc{color:#c9d4e4;max-width:62ch;margin:0 auto 22px}
  .ssr-cta{display:flex;gap:12px;justify-content:center;flex-wrap:wrap}
  .ssr-btn{display:inline-block;padding:13px 26px;border-radius:10px;font-weight:600;text-decoration:none}
  .ssr-btn.p{background:#17365d;color:#fff;border:1px solid #e9ce8f}
  .ssr-btn.g{background:transparent;color:#fff;border:1px solid rgba(255,255,255,.45)}
  .ssr-sec{margin:34px 0}
  .ssr-head{text-align:center;margin-bottom:20px}
  .ssr-eyebrow{color:#8f6e1f;letter-spacing:2.6px;font-size:12px;text-transform:uppercase;font-weight:700}
  .ssr-head h2{font-family:Georgia,serif;font-size:30px;margin:8px 0 4px;color:#17365d}
  .ssr-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(270px,1fr));gap:20px}
  .ssr-card{background:#fff;border:1px solid #dfe5ec;border-radius:16px;overflow:hidden;display:flex;flex-direction:column;box-shadow:0 10px 30px -18px rgba(23,54,93,.28)}
  .ssr-ph-link{display:block;aspect-ratio:16/10;background:#0f2742}
  .ssr-ph-link img{width:100%;height:100%;object-fit:cover;display:block}
  .ssr-ph{height:100%;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:4px;color:#e9ce8f;background:linear-gradient(150deg,#1d4470,#0f2742)}
  .ssr-ph span{font-family:Georgia,serif;font-size:28px;font-weight:700}
  .ssr-ph small{color:#9fb0c6;font-size:11px;letter-spacing:1.6px;text-transform:uppercase}
  .ssr-cb{padding:16px 18px 18px;display:flex;flex-direction:column;gap:6px;flex:1}
  .ssr-cb h3{margin:0;font-size:19px}.ssr-cb h3 a{text-decoration:none;color:#20242a}
  .ssr-meta{margin:0;color:#707782;font-size:13.5px}
  .ssr-row{display:flex;justify-content:space-between;align-items:center;margin-top:auto;padding-top:8px}
  .ssr-price{font-family:Georgia,serif;font-size:20px;font-weight:700;color:#a9822f}
  .ssr-pill{font-size:11.5px;font-weight:700;text-transform:uppercase;color:#1f7a4d;border:1px solid #bfe3d2;background:#eef8f3;border-radius:99px;padding:4px 10px}
  .ssr-view{margin-top:10px;background:#17365d;color:#fff;text-decoration:none;text-align:center;font-weight:600;font-size:14px;padding:11px;border-radius:10px}
  .ssr-tcards{display:grid;grid-template-columns:repeat(auto-fill,minmax(270px,1fr));gap:18px}
  .ssr-tcard{margin:0;background:#fff;border:1px solid #dfe5ec;border-radius:16px;padding:20px;box-shadow:0 10px 30px -18px rgba(23,54,93,.25)}
  .ssr-stars{color:#c5a253;letter-spacing:2px}
  .ssr-tcard p{color:#20242a;line-height:1.6}
  .ssr-tcard footer{color:#707782;font-size:13.5px}.ssr-tcard footer b{color:#17365d;display:block}
  </style>
  <section class="ssr-hero">
    <div class="ssr-kicker">United States Automobile Dealership</div>
    <h1>DM Motor Group</h1>
    <p class="ssr-tag">Exceptional Automobiles. Distinctive Standards.</p>
    <p class="ssr-desc">Discover a carefully presented collection of exceptional automobiles from a United States-based dealership, with detailed vehicle presentations, transparent information and personalised purchasing assistance.</p>
    <div class="ssr-cta"><a class="ssr-btn p" href="/#showroom">Explore the Collection</a><a class="ssr-btn g" href="/videos">Watch the Presentations</a></div>
  </section>
  <section class="ssr-sec" id="allInventory">
    <div class="ssr-head"><span class="ssr-eyebrow">The Collection</span><h2>Discover Your Next Drive</h2><p>${vehicles.length} vehicles presented with full-length walkaround videos, transparent pricing and verified availability.</p></div>
    <div class="ssr-grid">
${cards}
    </div>
  </section>
  ${testimonialsHtml}`;
}

function companyTrustHtml(base) {
  const ld = {
    '@context': 'https://schema.org', '@type': 'AutoDealer',
    name: 'DM Motor Group', legalName: 'DM Motor Group', url: base + '/',
    email: 'sales@dmmotorgroup.com', priceRange: '$$$',
    address: { '@type': 'PostalAddress', streetAddress: '3005 Flameleaf St', addressLocality: 'Garland', addressRegion: 'TX', postalCode: '75044-6539', addressCountry: 'US' },
    openingHours: 'Mo-Sa 09:00-19:00',
    identifier: { '@type': 'PropertyValue', propertyID: 'Texas Dealer License (GDN)', value: 'P171725' },
  };
  const body = `
  <div class="crumb"><a href="/">Home</a> → Company Information</div>
  <h1 class="info-title">Company information</h1>
  <p class="info-lede">Official business details published by DM Motor Group, a United States motor vehicle dealer. Confidential identifiers and registration documents are never displayed publicly.</p>
  <div class="co-public-grid">
    <div class="co-public-card"><span class="co-ico">▣</span><h3>Registered company</h3>
      <div class="info-rows" style="margin-top:8px">
        <div><span>Company name</span><b>DM Motor Group</b></div>
        <div><span>Owner</span><b>Donna Mourra</b></div>
        <div><span>Business type</span><b>LLC</b></div>
        <div><span>License verified</span><b>November 25, 2026</b></div>
      </div>
    </div>
    <div class="co-public-card"><span class="co-ico">◈</span><h3>Dealer licensing</h3>
      <div class="info-rows" style="margin-top:8px">
        <div><span>Legal entity</span><b>THANVI HOLDINGS LLC</b></div>
        <div><span>Texas dealer license (GDN)</span><b>P171725</b></div>
        <div><span>License type</span><b>Motor Vehicle</b></div>
        <div><span>License status</span><b>Active (verified November 25, 2026)</b></div>
        <div><span>Expiration date</span><b>November 30, 2028</b></div>
        <div><span>Licensing authority</span><b>Texas Department of Motor Vehicles (TxDMV)</b></div>
      </div>
    </div>
    <div class="co-public-card"><span class="co-ico">⌖</span><h3>Business address</h3>
      <p class="detail-desc" style="margin-top:8px">3005 Flameleaf St, Garland, TX 75044-6539, USA</p>
      <p class="detail-desc">Documentation office: 1325 Money St, Apt 23A, Augusta, KS 67010-1664, USA</p>
      <div class="info-rows" style="margin-top:8px">
        <div><span>Email</span><b><a href="mailto:sales@dmmotorgroup.com">sales@dmmotorgroup.com</a></b></div>
        <div><span>Hours</span><b>Mon – Sat · 09:00 – 19:00 Central Time</b></div>
      </div>
    </div>
  </div>
  <section style="margin-top:26px">
    <h2 class="info-h2">Leadership &amp; operations</h2>
    <p class="info-p">DM Motor Group is a United States motor vehicle dealer. Our team handles every stage of a purchase, from acquisition and title work to export documentation.</p>
    <div class="team-grid">
      <div class="team-card"><b>Dealer Principal</b><span>Management &amp; compliance</span><p>Oversees inventory acquisition, title release and compliance.</p></div>
      <div class="team-card"><b>Sales &amp; Export</b><span>Sales department</span><p>Handles vehicle walkarounds, quotations and buyer verification.</p></div>
      <div class="team-card"><b>Accounts &amp; Documentation</b><span>Accounts department</span><p>Confirms incoming wires, bills of sale and title/export packets.</p></div>
    </div>
    <p class="info-p" style="margin-top:14px"><b>Offices:</b> 3005 Flameleaf St, Garland, TX 75044-6539 (principal) · 1325 Money St, Apt 23A, Augusta, KS 67010-1664 (documentation) · Monday–Saturday 09:00–19:00 Central Time.</p>
    <p class="info-p">Check our dealer licence with the Texas Department of Motor Vehicles dealer licensing lookup and our entity status with the Texas Secretary of State registry before any transfer. We provide both in writing with every purchase.</p>
  </section>
  <section style="margin-top:26px">
    <h2 class="info-h2">Verification</h2>
    <p class="info-p">Dealer license P171725 was verified on November 25, 2026 and expires November 30, 2028. EIN, private registration identifiers and uploaded documents are kept secure and are not shown on any public page. See our <a href="/privacy">Privacy Policy</a> for how personal information is handled.</p>
  </section>`;
  return trustShell('Company Information — DM Motor Group', 'Official company information for DM Motor Group: Texas dealer license P171725 (TxDMV), legal entity THANVI HOLDINGS LLC, offices in Garland, Texas and Augusta, Kansas, and our leadership team.', '/company', body, base, ld);
}

function privacyTrustHtml(base) {
  const ld = { '@context': 'https://schema.org', '@type': 'WebPage', name: 'Privacy Policy — DM Motor Group', url: base + '/privacy' };
  const body = `
  <div class="crumb"><a href="/">Home</a> → Privacy Policy</div>
  <h1 class="info-title">Privacy policy</h1>
  <p class="info-lede">How DM Motor Group collects, uses, protects and shares personal information. Effective December 12, 2026 · Version 1.4.</p>
  <h2 class="info-h2">1. Data controller</h2>
  <p class="info-p">This website and our vehicle sales, sourcing and export services are operated by <b>DM Motor Group</b> ("we", "us"), a United States motor vehicle dealer licensed in Texas (Dealer License P171725). Our principal office is <b>3005 Flameleaf St, Garland, TX 75044-6539, USA</b>. Our documentation and title office is <b>1325 Money St, Apt 23A, Augusta, KS 67010-1664, USA</b>. Privacy contact: <a href="mailto:privacy@dmmotorgroup.com">privacy@dmmotorgroup.com</a>.</p>
  <h2 class="info-h2">2. What we collect</h2>
  <ul class="info-ul">
    <li><b>Inquiry details</b> — your name, email address, telephone number, destination port or state, and the vehicles or sourcing preferences you ask about.</li>
    <li><b>Transaction details</b> — billing address, wire or transfer reference numbers, the amount transferred and payment status. We do not store full card numbers.</li>
    <li><b>Verification and title documents</b> — government-issued identification where required for title transfer, export filing or fraud checks, and proof of funds or wire confirmation. Buyers do not send prior ownership documents unless they are trading in a vehicle or proving authority to act for a company.</li>
    <li><b>Website information</b> — the pages you view, the vehicle videos you play and basic device information used to keep the site secure and to show you relevant vehicles. We use cookies and local storage to keep you signed in; there is no third-party advertising tracking.</li>
  </ul>
  <h2 class="info-h2">3. Payment processing</h2>
  <p class="info-p">Card and online payments are processed by <b>Flutterwave</b>. We never receive or store full card numbers, CVV codes or card passwords. Wire and bank transfers go only to the bank account details shown at checkout for your order, and we never request deposits by text message or messaging apps.</p>
  <h2 class="info-h2">4. How documents are protected</h2>
  <p class="info-p">Uploaded files travel over encrypted connections (TLS) and are stored in access-restricted storage. Only our accounts, documentation and compliance staff can open them. Documents are shared through controlled links or secure channels, not as open email attachments where that can be avoided. Access is logged and reviewed.</p>
  <h2 class="info-h2">5. Why we share data</h2>
  <p class="info-p">We share personal information only where it is needed to complete and move a vehicle: our payment service provider (Flutterwave), licensed transport carriers and freight forwarders, customs brokers, state titling and DMV offices, and our accountants or legal counsel. We do not sell personal information, and we do not share it for cross-context behavioural advertising. We may disclose information where United States or foreign law requires it.</p>
  <h2 class="info-h2">6. Retention</h2>
  <ul class="info-ul">
    <li><b>Unconverted inquiries</b> are deleted after 12 months.</li>
    <li><b>Completed sales, bills of sale, titles and tax records</b> are kept for 7 years to meet United States federal (IRS) and state dealer and tax record-keeping rules, then deleted.</li>
    <li><b>Trade-in or identity verification files</b> are deleted 90 days after delivery and title completion unless state dealer law requires a longer period.</li>
    <li><b>Uploaded payment receipts</b> are kept while the order is open and for the tax period required, then deleted.</li>
  </ul>
  <h2 class="info-h2">7. Your privacy rights</h2>
  <p class="info-p">You may ask what personal information we hold about you, request a copy, ask us to correct it, or ask us to delete it where we are not required to keep it. You may also object to certain uses. Write to <a href="mailto:privacy@dmmotorgroup.com">privacy@dmmotorgroup.com</a> or to either office address above. We respond within 30 days and honour rights available under applicable United States state privacy laws, including California, Texas, Virginia, Colorado, Connecticut and Utah. We will not discriminate against you for exercising a privacy right.</p>
  <h2 class="info-h2">8. Children</h2>
  <p class="info-p">Our services are for adults. We do not knowingly collect personal information from anyone under 16. If you believe a minor has given us information, contact us and we will delete it.</p>
  <h2 class="info-h2">9. International customers</h2>
  <p class="info-p">If you contact us from outside the United States, your information is processed in the United States, where data protection rules may differ from those in your country. We rely on the necessity of processing to perform a contract or respond to your request, and we apply the safeguards described in this policy.</p>
  <h2 class="info-h2">10. TikTok account connection</h2>
  <p class="info-p">Our administrator may connect the dealership's own TikTok account using TikTok Login Kit (OAuth). When connected, TikTok provides an account identifier (open ID), display name and avatar URL, plus OAuth access and refresh tokens. Tokens are stored only on our server in access-restricted storage, are refreshed automatically server-side, and are never exposed to your browser. We use this connection solely to upload and publish DM Motor Group vehicle videos (to drafts or directly, subject to TikTok's app approval) and to read basic statistics for our own posts (views, likes, comments, shares). We do not sell TikTok account data. You can disconnect at any time in TikTok → Settings → Security → Apps, or ask us at <a href="mailto:privacy@dmmotorgroup.com">privacy@dmmotorgroup.com</a> to delete the stored tokens and any remaining TikTok account data we hold; disconnecting in our Admin deletes the stored tokens immediately.</p>
  <h2 class="info-h2">11. Cookies and local storage</h2>
  <p class="info-p">Essential cookies and local storage entries keep you signed in, hold your comparison list and remember a vehicle you were viewing. You can clear them in your browser at any time; clearing them may sign you out.</p>
  <h2 class="info-h2">12. Version history</h2>
  <ul class="info-ul">
    <li><b>v1.4 (December 12, 2026)</b> — Payment provider disclosure corrected to Flutterwave (card payments); bank-transfer wording corrected to the account shown at checkout.</li>
    <li><b>v1.3 (December 10, 2026)</b> — Added TikTok account connection disclosure (OAuth data, token storage, disconnection and deletion).</li>
    <li><b>v1.2 (December 8, 2026)</b> — Payment provider disclosure updated to PayPal.</li>
    <li><b>v1.1 (December 8, 2026)</b> — Updated to the United States operating entity and offices, document security and access rules, and retention periods.</li>
    <li><b>v1.0</b> — Initial policy.</li>
  </ul>
  <h2 class="info-h2">13. Contact</h2>
  <p class="info-p">Privacy questions or requests: <a href="mailto:privacy@dmmotorgroup.com">privacy@dmmotorgroup.com</a> · General enquiries: <a href="mailto:sales@dmmotorgroup.com">sales@dmmotorgroup.com</a> · Monday–Saturday, 09:00–19:00 Central Time.</p>`;
  return trustShell('Privacy Policy — DM Motor Group', 'Privacy policy of DM Motor Group, a Texas-licensed motor vehicle dealer: what we collect, payment processing by Flutterwave, document protection, retention and your privacy rights.', '/privacy', body, base, ld);
}

/* Server-rendered Terms of Service (public, no login, no JavaScript needed).
 * Text mirrors the in-app terms page; admin-editable legal settings are read
 * live so the two never drift apart on the figures that can be edited. */
async function termsTrustHtml(env, base) {
  const ld = { '@context': 'https://schema.org', '@type': 'WebPage', name: 'Terms and Conditions of Sale — DM Motor Group', url: base + '/terms' };
  let st = {};
  try {
    const r = await fetch(`${env.SUPABASE_URL}/rest/v1/settings?select=key,value&key=like.policy_%25`, {
      headers: { apikey: env.SUPABASE_SERVICE_KEY, Authorization: `Bearer ${env.SUPABASE_SERVICE_KEY}` },
    });
    if (r.ok) { const rows = await r.json(); for (const row of rows || []) st[row.key] = String(row.value || ''); }
  } catch {}
  const depositPct = st.policy_deposit_percent || '10';
  const body = `
  <div class="crumb"><a href="/">Home</a> → Terms and Conditions</div>
  <h1 class="info-title">Terms and conditions of sale</h1>
  <p class="info-lede">These terms apply to every vehicle listed by DM Motor Group.</p>
  <h2 class="info-h2">1. Who you are contracting with</h2>
  <p class="info-p">The seller is DM Motor Group. These terms govern the sale of vehicles and the use of this website. Registered business details are available from our contact page before you enter into a sale.</p>
  <h2 class="info-h2">2. Vehicle information and video</h2>
  <p class="info-p">Each listing describes one vehicle. The video attached to a listing is supplied with it. Information is drawn from the video, manufacturer data and any supplied documents. Details that cannot be established are omitted, and vehicles with unresolved essential details are not published. Photographs are not used in place of video. We may correct a listing at any time, and a correction is not a change to these terms.</p>
  <h2 class="info-h2">3. Prices, currency and taxes</h2>
  <p class="info-p">The asking price is shown in the currency stated on the listing. Where you pay in a currency other than the listing currency, the amount you must transfer is calculated at the rate confirmed to you in writing. Registration, import duty, taxes, transport, insurance and any third-party inspection costs are not included unless we say so in writing.</p>
  <h2 class="info-h2">4. Reservations and deposits</h2>
  <p class="info-p">A reservation holds a vehicle once we have accepted the reservation terms in writing and received the agreed deposit (normally ${esc(depositPct)}% of the purchase price). The deposit is held against the purchase price and is refundable in the circumstances described in our refund and cancellation policy. A vehicle may carry only one live reservation.</p>
  <h2 class="info-h2">5. Confirmation and records</h2>
  <p class="info-p">Your order, reservation and enquiry history are recorded in your account. The agreed price, vehicle details and any deposit terms are confirmed in writing before the sale proceeds. We never ask you to send card numbers or passwords through messages.</p>
  <h2 class="info-h2">6. Delivery, risk and insurance</h2>
  <p class="info-p">Delivery or transport is arranged by agreement in writing. Risk passes to you when the vehicle is handed over or, where the vehicle is shipped, when it is loaded for carriage unless the parties agree otherwise in writing. Insurance during transit is arranged for the vehicle's value unless we agree a different amount with you.</p>
  <h2 class="info-h2">7. Title, documents and condition</h2>
  <p class="info-p">The vehicle is sold with the documents listed on the invoice. Ownership history, service records and inspection reports are provided where they are held and are marked as verified or unverified. Where a document has not been independently verified we say so. Vehicles are sold in the condition shown in the video and at handover, not as a representation of a condition we have not inspected.</p>
  <h2 class="info-h2">8. Warranties and liability</h2>
  <p class="info-p">No warranty is given as to the condition, suitability or fitness of a vehicle except as required by law or as expressly set out in the purchase agreement. Nothing in these terms limits your statutory rights or our liability for fraud or for anything that cannot lawfully be limited.</p>
  <h2 class="info-h2">9. Your account and the website</h2>
  <p class="info-p">You are responsible for keeping your account credentials confidential. You may not use the website to upload unlawful content, to interfere with its operation, or to scrape vehicle data for commercial republication.</p>
  <h2 class="info-h2">10. Governing law</h2>
  <p class="info-p">These terms are governed by the law of the place where the seller is established. If any part of these terms is found to be unenforceable, the rest continues to apply.</p>
  <h2 class="info-h2">11. Changes</h2>
  <p class="info-p">We may update these terms. The version in force at the time of your purchase is the version that applies to that purchase.</p>
  <h2 class="info-h2">12. Social media publishing</h2>
  <p class="info-p">Vehicle videos may be published to DM Motor Group's own YouTube and TikTok accounts through their official APIs after the account holder authorizes the connection. Videos are published only after a staff preview and explicit confirmation in our admin dashboard. Until TikTok approves our app for public posting, TikTok restricts API posts to private visibility and our admin interface says so. Vehicle information in social posts is drawn from the same listing record shown on this website; the listing page is the authoritative description and price.</p>
  <h2 class="info-h2">13. How to contact us</h2>
  <p class="info-p">Enquiries about these terms: <a href="mailto:sales@dmmotorgroup.com">sales@dmmotorgroup.com</a> or the <a href="/contact">contact page</a>.</p>`;
  return trustShell('Terms and Conditions of Sale — DM Motor Group', 'Terms and conditions of sale of DM Motor Group, a United States automobile dealership: vehicle information, prices, reservations and deposits, delivery, title documents, warranties and social media publishing.', '/terms', body, base, ld);
}

const MAINTENANCE_HTML = `<!doctype html><html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1"><meta name="robots" content="noindex">
<title>Scheduled maintenance — DM Motor Group</title>
<style>body{margin:0;min-height:100vh;display:grid;place-items:center;background:#0b0d10;color:#f4f1ea;font:16px/1.6 system-ui,-apple-system,Segoe UI,sans-serif}
main{max-width:560px;padding:40px 24px;text-align:center}h1{font-size:28px;margin:0 0 14px;color:#d4b26a}p{margin:0 0 10px;color:#b9b4aa}a{color:#d4b26a}</style></head>
<body><main><h1>Scheduled maintenance</h1>
<p>We are updating the showroom right now. The website will be back shortly.</p>
<p>For urgent enquiries, email <a href="mailto:sales@dmmotorgroup.com">sales@dmmotorgroup.com</a>.</p>
</main></body></html>`;

export default {
  async fetch(request, env, ctx) {
    try {
      const url = new URL(request.url);
      const p = url.pathname.replace(/\/+$/, '') || '/';

      /* API */
      if (p === '/api' || p.startsWith('/api/')) {
        const segs = p === '/api' ? [] : p.slice(4).split('/').filter(Boolean);
        return await apiOnRequest({ request, env, params: { path: segs }, ctx });
      }

      /* public media from Cloudflare R2 (/media/<bucket>/<path>) — active only
         when the MEDIA_BUCKET binding is configured; object paths are
         timestamp-unique, so long-lived immutable caching is safe. */
      if (p.startsWith('/media/')) {
        if (!env.MEDIA_BUCKET) return new Response('Not found', { status: 404 });
        let key = url.pathname.slice('/media/'.length);
        try { key = decodeURIComponent(key); } catch {}
        const range = request.headers.get('range');
        const obj = await env.MEDIA_BUCKET.get(key, range ? { range: request.headers } : undefined);
        if (!obj) return new Response('Not found', { status: 404 });
        const headers = new Headers();
        obj.writeHttpMetadata(headers);
        headers.set('etag', obj.httpEtag);
        headers.set('Cache-Control', 'public, max-age=31536000, immutable');
        if (obj.range) {
          headers.set('content-range', `bytes ${obj.range.offset}-${obj.range.offset + obj.range.length - 1}/${obj.size}`);
        }
        if (request.method === 'HEAD') return new Response(null, { status: range ? 206 : 200, headers });
        return new Response(obj.body, { status: range ? 206 : 200, headers });
      }

      /* sitemap */
      if (p === '/sitemap.xml') {
        return await sitemapOnRequest({ request, env, params: {} });
      }

      /* maintenance notice for public HTML pages (admin + API stay available) */
      const wantsHtml = (request.headers.get('accept') || '').includes('text/html');
      if (wantsHtml && (p === '/' || SPA_TITLES.has(p) || /^\/vehicles\/[^/]+$/.test(p))) {
        if (await maintenanceOn(env, ctx)) {
          return new Response(MAINTENANCE_HTML, { status: 503, headers: { ...HTML, 'Retry-After': '300' } });
        }
      }

      /* server-rendered homepage sections (crawlable hero + collection +
       * approved testimonials; the SPA replaces #app when JavaScript runs) */
      if (p === '/') {
        const base = String(env.SITE_URL || `${url.protocol}//${url.hostname}`).replace(/\/+$/, '');
        const ssr = await homeSsrSections(env, base).catch(() => null);
        if (ssr) {
          const shellRes = env.ASSETS ? await env.ASSETS.fetch(new Request(`${url.origin}/index.html`, { method: 'GET' })) : null;
          if (shellRes && shellRes.ok) {
            const html = renderHtml(await shellRes.text(), p, base);
            const marker = '<main id="app" class="wrap-page"></main>';
            if (html.includes(marker)) {
              return new Response(html.replace(marker, `<main id="app" class="wrap-page">${ssr}</main>`), { status: 200, headers: HTML });
            }
          }
        }
      }

      /* server-rendered trust pages (crawlable company + privacy) */
      if (p === '/privacy') {
        const base = String(env.SITE_URL || `${url.protocol}//${url.hostname}`).replace(/\/+$/, '');
        return new Response(privacyTrustHtml(base), { status: 200, headers: HTML });
      }
      if (p === '/terms') {
        const base = String(env.SITE_URL || `${url.protocol}//${url.hostname}`).replace(/\/+$/, '');
        return new Response(await termsTrustHtml(env, base), { status: 200, headers: HTML });
      }
      if (p === '/company' || p === '/verification') {
        const base = String(env.SITE_URL || `${url.protocol}//${url.hostname}`).replace(/\/+$/, '');
        return new Response(companyTrustHtml(base), { status: 200, headers: HTML });
      }

      /* server-rendered showroom (indexable vehicle listings for crawlers) */
      if (p === '/showroom' || p === '/showroom/') {
        return await showroomOnRequest({ request, env, params: {}, ctx });
      }

      /* embed player page (Twitter/X player card + video-first landing) */
      const em = p.match(/^\/embed\/([^/]+)\/?$/);
      if (em) {
        return await embedOnRequest({ request, env, params: { slug: em[1] }, ctx });
      }

      /* per-vehicle SEO page */
      const vm = p.match(/^\/vehicles\/([^/]+)\/?$/);
      if (vm) {
        return await vehicleOnRequest({ request, env, params: { slug: vm[1] }, ctx });
      }

      /* admin static files */
      if (p === '/admin' || p.startsWith('/admin/')) {
        if (p === '/admin' || p === '/admin/') {
          const sh = await env.ASSETS.fetch(new Request(`${url.origin}/admin/index.html`, { method: 'GET' }));
          if (sh.status !== 404) return sh;
        }
        const a = await env.ASSETS.fetch(new Request(url.origin + url.pathname, { method: 'GET' }));
        if (a.status !== 404) return a;
        const sh = await env.ASSETS.fetch(new Request(`${url.origin}/admin/index.html`, { method: 'GET' }));
        if (sh.status !== 404) return sh;
      }

      /* static assets (styles, scripts, images, manifest, sw, robots, avatars) */
      const asset = await env.ASSETS.fetch(new Request(url.origin + url.pathname, {
        method: 'GET', headers: { 'accept-encoding': request.headers.get('accept-encoding') || '' },
      }));
      const base = String(env.SITE_URL || `${url.protocol}//${url.hostname}`).replace(/\/+$/, '');

      /* Any HTML asset (including the "/" -> index.html and SPA fallback) must
       * be rendered so the SEO placeholders are replaced. */
      if (asset.status !== 404) {
        const type = asset.headers.get('content-type') || '';
        if (type.includes('text/html')) {
          const known = SPA_TITLES.has(p) || p === '/sourcing' || p === '/index.html' || /^\/(checkout|promotion|sourcing-deposit|bank-transfer|reviews)(\/|$)/.test(p) || /\.[a-z0-9]+$/i.test(p);
          const html = await asset.text();
          return new Response(renderHtml(html, p, base, !known), { status: known ? 200 : 404, headers: HTML });
        }
        return asset;
      }

      /* SPA shell fallback */
      const shell = await env.ASSETS.fetch(new Request(`${url.origin}/index.html`, { method: 'GET' }));
      if (shell.status === 404) return new Response('Deployment incomplete: index.html missing', { status: 500 });
      return new Response(renderHtml(await shell.text(), p, base), { status: 200, headers: HTML });
    } catch (e) {
      return new Response(`DM Motor Group — temporary error: ${String(e && e.message || e).slice(0, 200)}`, {
        status: 500, headers: { 'Content-Type': 'text/plain; charset=utf-8' },
      });
    }
  },
};
