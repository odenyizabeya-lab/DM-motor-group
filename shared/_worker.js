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
<link rel="stylesheet" href="/styles.css?v=73">
<script type="application/ld+json">${JSON.stringify(ld)}</script>
</head>
<body>
<header style="padding:18px 0;border-bottom:1px solid var(--line)"><div class="wrap" style="display:flex;justify-content:space-between;gap:16px;flex-wrap:wrap;align-items:center">
<a class="logo" href="/"><span class="logo-mark">DM</span><span class="logo-text">DM MOTOR <em>GROUP</em></span></a>
<nav style="display:flex;gap:18px;flex-wrap:wrap;font-size:15px">
<a href="/vehicles">Showroom</a><a href="/company">Company Information</a><a href="/privacy">Privacy Policy</a><a href="/contact">Contact</a>
</nav></div></header>
<main class="wrap-page">
${bodyHtml}
</main>
<footer style="padding:26px 0 40px;border-top:1px solid var(--line);margin-top:30px"><div class="wrap" style="color:var(--ink-faint);font-size:14.5px;line-height:1.7">
DM Motor Group · 3005 Flameleaf St, Garland, TX 75044-6539, USA · Documentation office: 1325 Money St, Apt 23A, Augusta, KS 67010-1664, USA<br>
<a href="/company">Company information</a> · <a href="/privacy">Privacy policy</a> · <a href="/terms">Terms</a> · <a href="/vehicles">Showroom</a>
</div></footer>
<script src="/app.js?v=112" defer></script>
</body>
</html>`;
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
  <p class="info-lede">How DM Motor Group collects, uses, protects and shares personal information. Effective December 8, 2026 · Version 1.2.</p>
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
  <p class="info-p">Card and online payments are processed by <b>PayPal</b>. We never receive or store full card numbers, CVV codes or card passwords. Wire and bank transfers go only to the verified company bank account shown at checkout; we never ask you to send money to a personal account, and we never request deposits by text message or messaging apps.</p>
  <h2 class="info-h2">4. How documents are protected</h2>
  <p class="info-p">Uploaded files travel over encrypted connections (TLS) and are stored in access-restricted storage. Only our accounts, documentation and compliance staff can open them. Documents are shared through controlled links or secure channels, not as open email attachments where that can be avoided. Access is logged and reviewed.</p>
  <h2 class="info-h2">5. Why we share data</h2>
  <p class="info-p">We share personal information only where it is needed to complete and move a vehicle: our payment service provider (PayPal), licensed transport carriers and freight forwarders, customs brokers, state titling and DMV offices, and our accountants or legal counsel. We do not sell personal information, and we do not share it for cross-context behavioural advertising. We may disclose information where United States or foreign law requires it.</p>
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
  <h2 class="info-h2">10. Cookies and local storage</h2>
  <p class="info-p">Essential cookies and local storage entries keep you signed in, hold your comparison list and remember a vehicle you were viewing. You can clear them in your browser at any time; clearing them may sign you out.</p>
  <h2 class="info-h2">11. Version history</h2>
  <ul class="info-ul">
    <li><b>v1.2 (December 8, 2026)</b> — Payment provider disclosure updated to PayPal.</li>
    <li><b>v1.1 (December 8, 2026)</b> — Updated to the United States operating entity and offices, document security and access rules, and retention periods.</li>
    <li><b>v1.0</b> — Initial policy.</li>
  </ul>
  <h2 class="info-h2">12. Contact</h2>
  <p class="info-p">Privacy questions or requests: <a href="mailto:privacy@dmmotorgroup.com">privacy@dmmotorgroup.com</a> · General enquiries: <a href="mailto:sales@dmmotorgroup.com">sales@dmmotorgroup.com</a> · Monday–Saturday, 09:00–19:00 Central Time.</p>`;
  return trustShell('Privacy Policy — DM Motor Group', 'Privacy policy of DM Motor Group, a Texas-licensed motor vehicle dealer: what we collect, payment processing by PayPal, document protection, retention and your privacy rights.', '/privacy', body, base, ld);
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

      /* server-rendered trust pages (crawlable company + privacy) */
      if (p === '/privacy') {
        const base = String(env.SITE_URL || `${url.protocol}//${url.hostname}`).replace(/\/+$/, '');
        return new Response(privacyTrustHtml(base), { status: 200, headers: HTML });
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
          const known = SPA_TITLES.has(p) || p === '/sourcing' || p === '/index.html' || /^\/(checkout|promotion|sourcing-deposit|bank-transfer)\//.test(p) || /\.[a-z0-9]+$/i.test(p);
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
