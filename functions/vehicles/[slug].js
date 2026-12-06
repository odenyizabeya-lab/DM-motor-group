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
  return html.replace(/__(TITLE|DESC|URL|IMG|TYPE|LD)__/g, (m, k) => map[k] || '');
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

  /* media (og:image from the real cover photo) */
  let img = `${base}/assets/hero.svg`;
  try {
    const md = await L.rest.get(env, 'media', { vehicle_id: `eq.${v.id}`, type: 'eq.image', select: 'url,thumb_url', order: 'position.asc,id.asc', limit: '1' });
    if (md && md[0]) img = md[0].url;
  } catch {}

  const clean = (x) => (x && !/^(not verified|not available|unknown|n\/a)$/i.test(String(x).trim()) ? String(x).trim() : '');
  const hasPrice = Number(v.price) > 0;
  const title = `${v.brand} ${v.model} ${v.year} — DM Motor Group`;
  const priceText = hasPrice ? `${v.currency || 'USD'} ${Number(v.price).toLocaleString('en-US')}` : 'Price on request';
  const desc = String(v.description || `${v.year} ${v.brand} ${v.model} — ${priceText}`).replace(/\bnot verified\s*:?[^.]*/gi, '').replace(/\s+/g, ' ').trim().slice(0, 300);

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
    LD: JSON.stringify(ld).replace(/</g, '\\u003c'),
  };

  const html = shell ? inject(shell, map)
    : `<!doctype html><title>${map.TITLE}</title><meta name="description" content="${map.DESC}">`;

  return new Response(html, { status: 200, headers: HTML_HEADERS });
}
