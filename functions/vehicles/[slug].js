/* =============================================================================
 * SEO shell injection — per-vehicle meta tags, canonical, Open Graph, JSON-LD.
 * Serves the same index.html shell that static pages use, with real database
 * values injected server-side so scrapers and social platforms see live data.
 * ========================================================================== */
import L from '../../shared/api-lib.js';
import { HTML_HEADERS } from '../../shared/security.js';

const esc = (s) => String(s == null ? '' : s)
  .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

function inject(html, map) {
  return html.replace(/__(TITLE|DESC|URL|IMG|TYPE|LD|OGVIDEO|TWCARD)__/g, (m, k) => map[k] || '');
}
function absUrl(base, u) {
  const s = String(u || '').trim();
  if (!s) return '';
  if (/^https?:\/\//i.test(s)) return s;
  return base + (s.startsWith('/') ? s : '/' + s);
}

export async function onRequest({ request, env, params, siteurl }) {
  const slug = params.slug;
  const url = new URL(request.url);
  const base = String(env.SITE_URL || `${url.protocol}//${url.hostname}`).replace(/\/+$/, '');

  let v = null;
  try {
    const rows = await L.rest.get(env, 'vehicles', { slug: `eq.${slug}`, select: 'id,slug,brand,model,year,price,currency,mileage,condition,description,location,vin,status,category,body_type,exterior_color,transmission,fuel' });
    v = rows && rows[0];
  } catch {}
  if (!v) {
    /* renamed slugs: permanently redirect old URLs to the clean address */
    try {
      const sr = await L.rest.get(env, 'settings', { key: 'eq.slug_redirects', select: 'value' });
      const map = JSON.parse((sr && sr[0] && sr[0].value) || '{}');
      const ns = map[slug];
      if (ns) {
        const rows2 = await L.rest.get(env, 'vehicles', { slug: `eq.${ns}`, select: 'id' });
        if (rows2 && rows2[0]) return new Response(null, { status: 301, headers: { location: `/vehicles/${ns}${url.search || ''}` } });
      }
    } catch {}
  }

  /* fetch shell from static assets (no extra network hop through the worker) */
  const shellUrl = new URL('/index.html', url.origin).toString();
  const shell = env && env.ASSETS
    ? await env.ASSETS.fetch(new Request(shellUrl)).then((r) => (r.ok ? r.text() : '')).catch(() => '')
    : await fetch(shellUrl).then((r) => r.text()).catch(() => '');

  if (!v || !['published', 'reserved'].includes(v.status)) {
    /* shell without vehicle data (404 semantics preserved) */
    const html = shell
      ? inject(shell, {
          TITLE: esc('Vehicle not found — DM Motor Group'),
          URL: esc(base + '/'),
          TYPE: 'website',
        })
      : '<!doctype html><title>Vehicle not found — DM Motor Group</title>';
    return new Response(html, { status: 404, headers: HTML_HEADERS });
  }

  /* media: the preview image is a genuine frame from THIS vehicle's own
   * video (its stored thumbnail), falling back to its first photo. The main
   * video itself is exposed via og:video so WhatsApp/Facebook can preview
   * and play it inline where supported. */
  let img = `${base}/assets/hero.svg`;
  let videoUrl = '';
  try {
    const vids = await L.rest.get(env, 'media', { vehicle_id: `eq.${v.id}`, type: 'eq.video', select: 'url,thumb_url', order: 'position.asc,id.asc', limit: '1' }).catch(() => []);
    const vid = vids && vids[0];
    if (vid && vid.url) videoUrl = absUrl(base, vid.url);
    if (vid && vid.thumb_url) img = absUrl(base, vid.thumb_url);
  } catch {}
  if (img === `${base}/assets/hero.svg`) {
    try {
      const md = await L.rest.get(env, 'media', { vehicle_id: `eq.${v.id}`, type: 'eq.image', select: 'url,thumb_url', order: 'position.asc,id.asc', limit: '1' });
      if (md && md[0]) img = absUrl(base, md[0].thumb_url || md[0].url);
    } catch {}
  }

  const clean = (x) => (x && !/^(not verified|not available|unknown|n\/a)$/i.test(String(x).trim()) ? String(x).trim() : '');
  const hasPrice = Number(v.price) > 0;
  const title = `${v.brand} ${v.model} ${v.year} — DM Motor Group`;
  const priceText = hasPrice ? `${v.currency || 'USD'} ${Number(v.price).toLocaleString('en-US')}` : 'Price on request';
  const rawDesc = String(v.description || `${v.year} ${v.brand} ${v.model} — ${priceText}`).replace(/\bnot verified\s*:?[^.]*/gi, '').replace(/\s+/g, ' ').trim();
  const desc = (rawDesc.includes(priceText) ? rawDesc : `${v.brand} ${v.model} ${v.year} · ${priceText} — ${rawDesc}`).slice(0, 300);
  const ogVideo = videoUrl && /\.mp4($|\?)/i.test(videoUrl)
    ? `<meta property="og:video" content="${esc(videoUrl)}">\n<meta property="og:video:secure_url" content="${esc(videoUrl)}">\n<meta property="og:video:type" content="video/mp4">\n<meta name="twitter:player" content="${esc(base + '/embed/' + v.slug)}">\n<meta name="twitter:player:width" content="1280">\n<meta name="twitter:player:height" content="720">`
    : '';

  const ld = {
    '@context': 'https://schema.org',
    '@type': 'Car',
    name: `${v.brand} ${v.model} ${v.year}`,
    brand: { '@type': 'Brand', name: v.brand },
    model: v.model,
    vehicleModelDate: String(v.year),
    url: `${base}/vehicles/${v.slug}`,
    image: [img],
    color: clean(v.exterior_color) || undefined,
    vehicleTransmission: clean(v.transmission) || undefined,
    fuelType: clean(v.fuel) || undefined,
    vehicleConfiguration: clean(v.body_type) || undefined,
    offers: {
      '@type': 'Offer',
      /* never advertise a price of zero: vehicles without a price are "on request" */
      ...(hasPrice ? { price: String(v.price), priceCurrency: v.currency || 'USD' } : {}),
      availability: v.status === 'published' ? 'https://schema.org/InStock' : 'https://schema.org/LimitedAvailability',
      url: `${base}/vehicles/${v.slug}`,
      seller: { '@type': 'AutoDealer', name: 'DM Motor Group', url: base },
    },
  };
  if (clean(v.condition)) ld.itemCondition = /new/i.test(clean(v.condition)) ? 'https://schema.org/NewCondition' : 'https://schema.org/UsedCondition';
  if (clean(v.vin)) ld.vehicleIdentificationNumber = clean(v.vin);
  if (Number(v.mileage) > 0) ld.mileageFromOdometer = { '@type': 'QuantitativeValue', value: v.mileage, unitCode: 'KMT' };

  const map = {
    TITLE: esc(title),
    DESC: esc(desc),
    URL: esc(`${base}/vehicles/${v.slug}`),
    IMG: esc(img),
    TYPE: esc('product'),
    OGVIDEO: ogVideo,
    TWCARD: esc(ogVideo ? 'player' : 'summary_large_image'),
    LD: JSON.stringify(ld).replace(/</g, '\\u003c'),
  };

  const html = shell ? inject(shell, map)
    : `<!doctype html><title>${map.TITLE}</title><meta name="description" content="${map.DESC}">`;

  return new Response(html, { status: 200, headers: HTML_HEADERS });
}
