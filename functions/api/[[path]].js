/* =============================================================================
 * DM Motor Group — /api/* Pages Function (Cloudflare Worker)
 * Single dispatcher for the website, the Android app and the admin dashboard.
 * Backed entirely by Supabase (Postgres + RLS, GoTrue auth, Storage).
 * ========================================================================== */
import L from '../../shared/api-lib.js';
import aiCustomer from '../../shared/ai-customer.js';
import emailService from '../../shared/email-service.js';
import { ORDER_STAGES, RESERVATION_STAGES, RESERVATION_TERMS, stageByKey, stageIndex, reservationStageByKey, buildPdf, invoiceNumber } from '../../shared/order-stages.js';
import aiService from '../../shared/ai-service.js';
import youtubeAutomation, { getConnectionStatus as youtubeConnectionStatus } from '../../shared/youtube.js';
import tiktokAutomation from '../../shared/tiktok.js';
import newsAutomation from '../../shared/news.js';
import { normalizeSettings, toDbSettingsPatch, publicSettings } from '../../shared/settings.js';
import aiChat from '../../lib/ai-chat.cjs';

const readJson = L.readJson;

/* --------------------------------------------------------------- dispatcher */
const routes = [];
const route = (method, pattern, fn) => routes.push({
  method,
  re: new RegExp('^' + pattern.replace(/:([A-Za-z0-9_]+)/g, '(?<$1>[^/]+)') + '/?$'),
  fn,
});

export async function onRequest({ request, env, params, ctx }) {
  const url = new URL(request.url);
  /* routes are registered with their full path (/api/...); re-attach the mount prefix */
  const pathname = ('/api/' + (params.path || []).join('/')).replace(/\/+$/, '') || '/';
  const ip = (request.headers.get('cf-connecting-ip') || '').split(',')[0].trim() || 'anon';
  const q = (k) => url.searchParams.get(k);

  for (const r of routes) {
    if (r.method.toLowerCase() !== request.method.toLowerCase()) continue;
    const m = pathname.match(r.re);
    if (!m) continue;
    try {
      return await r.fn({ request, env, url, ip, q, g: m.groups || {}, ctx });
    } catch (e) {
      const status = e.status || 500;
      /* Never leak storage/PostgREST/provider internals to the client. Admin
       * diagnostic routes can opt in with `expose` when the message is the
       * whole point of the call (for example a failed provider test). */
      if (status >= 500 && !e.expose) {
        console.error(`API ${request.method} ${pathname} -> ${status}:`, e && e.message);
        return L.json({ error: 'The service is temporarily unavailable. Please try again shortly.' }, status);
      }
      return L.json({ error: e.message || 'Request failed' }, status);
    }
  }
  return L.json({ error: 'Endpoint not found' }, 404);
}

/* ----------------------------------------------------------------- helpers */
/* neutralise PostgREST boolean-operator syntax characters in user input
 * (NO percent-encoding here: URLSearchParams already handles transport
 * encoding, and pre-encoding would corrupt the filter expression) */
function imp(s) {
  return String(s).replace(/[(,)"%\\]/g, ' ').replace(/\s+/g, ' ').trim();
}

/* array-count via Content-Range (exact count, no aggregation pitfalls) */
const countOf = (env, table, match = {}) => L.rest.count(env, table, match);

function sortExpr(sort) {
  const map = {
    newest: 'created_at.desc,id.desc', oldest: 'created_at.asc,id.asc',
    price_asc: 'price.asc,id.asc', price_desc: 'price.desc,id.desc',
    year_desc: 'year.desc,id.desc', year_asc: 'year.asc,id.desc',
    mileage_asc: 'mileage.asc,id.asc', updated: 'updated_at.desc,id.desc',
  };
  return map[sort] || map.newest;
}

async function uniqueSlug(env, b) {
  const base = L.slugify(`${b.brand}-${b.model}-${b.year}`);
  let slug = base, i = 1;
  for (;;) {
    const hit = await L.rest.get(env, 'vehicles', { slug: `eq.${slug}`, select: 'id' });
    if (!hit.length) return slug;
    slug = `${base}-${++i}`;
    if (i > 60) return `${base}-${Math.floor(Math.random() * 10000)}`;
  }
}

function updatedFields(b, currentVehicle) {
  const patch = {};
  const S = (k) => (b[k] != null ? String(b[k]).trim() : null);
  const set = (key, val) => { if (val !== null && val !== undefined) patch[key] = val; };
  set('brand', S('brand')); set('model', S('model'));
  if (b.year != null) patch.year = +b.year;
  if (b.price != null) patch.price = +b.price;
  if (b.currency != null) patch.currency = String(b.currency).slice(0, 4);
  if (b.mileage != null) patch.mileage = +b.mileage;
  set('engine', S('engine')); set('transmission', S('transmission')); set('fuel', S('fuel'));
  set('body_type', S('bodyType')); set('exterior_color', S('exteriorColor'));
  set('interior_color', S('interiorColor'));
  if (b.vin != null) patch.vin = String(b.vin).toUpperCase().trim();
  set('condition', S('condition')); set('registration', S('registration'));
  set('location', S('location')); set('description', S('description'));
  if (b.features != null) patch.features = Array.isArray(b.features)
    ? b.features : String(b.features).split('\n').map((x) => x.trim()).filter(Boolean);
  if (b.keyFeatures != null) patch.features = Array.isArray(b.keyFeatures)
    ? b.keyFeatures : String(b.keyFeatures).split('\n').map((x) => x.trim()).filter(Boolean);
  if (b.safetyFeatures != null) patch.safety_features = Array.isArray(b.safetyFeatures)
    ? b.safetyFeatures : String(b.safetyFeatures).split('\n').map((x) => x.trim()).filter(Boolean);
  set('ownership_info', S('ownershipInfo'));
  if (b.inspectionStatus != null) patch.inspection_status = String(b.inspectionStatus);
  if (b.spec != null && typeof b.spec === 'object') {
    /* the dealer-entered specification sheet is stored inside the
     * inspection_report column as JSON (no database migration needed) */
    const cur = L.parseInspection(currentVehicle && currentVehicle.inspection_report);
    patch.inspection_report = L.serialiseInspection(L.cleanSpec(b.spec), b.inspectionNotes != null ? String(b.inspectionNotes) : cur.notes);
  } else {
    set('inspection_report', S('inspectionReport'));
  }
  if (b.category != null) patch.category = String(b.category);
  if (b.isFeatured != null) patch.is_featured = !!b.isFeatured;
  /* market price and demonstration flag: market price is its own column;
   * the demo flag and the chassis/country identifiers live on the
   * specification sheet (merged here so the vehicle editor can set them
   * without a separate spec save) */
  if (b.marketValueEstimate !== undefined) {
    const n = Number(b.marketValueEstimate);
    patch.market_value_estimate = b.marketValueEstimate === null || b.marketValueEstimate === '' || !Number.isFinite(n) ? null : Math.round(n);
  }
  const specExtras = {};
  if (b.isDemo !== undefined) specExtras.isDemo = b.isDemo ? 'true' : '';
  if (b.chassisNumber !== undefined) specExtras.chassisNumber = String(b.chassisNumber || '').trim();
  if (b.countryOfOrigin !== undefined) specExtras.countryOfOrigin = String(b.countryOfOrigin || '').trim();
  if (Object.keys(specExtras).length) {
    const cur = L.parseInspection(currentVehicle && currentVehicle.inspection_report);
    const base = (b.spec != null && typeof b.spec === 'object') ? L.cleanSpec(b.spec) : (cur.spec || {});
    const merged = { ...base };
    for (const [k, val] of Object.entries(specExtras)) {
      if (val === '') delete merged[k]; else merged[k] = val;
    }
    patch.inspection_report = L.serialiseInspection(merged, b.inspectionNotes != null ? String(b.inspectionNotes) : (b.spec != null && typeof b.spec === 'object' ? cur.notes : (b.inspectionReport != null ? String(b.inspectionReport) : cur.notes)));
  }
  return patch;
}

/* =============================================================== PUBLIC API */

route('GET', '/api/meta', async ({ env }) => {
  const [brands, models, locs, price] = await Promise.all([
    L.rest.rpc(env, 'distinct_brands'),
    L.rest.get(env, 'vehicles', { select: 'brand,model', order: 'brand.asc,model.asc' }),
    L.rest.rpc(env, 'distinct_locations'),
    L.rest.rpc(env, 'public_price_range'),
  ]);
  return L.json({
    brands: (brands || []).map((b) => b.brand),
    models: models || [],
    locations: (locs || []).map((l) => l.location),
    priceRange: price || { min: 0, max: 0 },
    yearRange: { min: 1950, max: new Date().getFullYear() + 1 },
    transmissions: ['Automatic', 'Manual', 'Semi-Automatic', 'CVT', 'Dual-Clutch'],
    fuels: ['Petrol', 'Diesel', 'Hybrid', 'Plug-in Hybrid', 'Electric', 'LPG'],
    bodyTypes: ['SUV', 'Sedan', 'Coupe', 'Hatchback', 'Wagon', 'Convertible', 'Pickup', 'Van', 'Truck', 'Heavy Truck', 'Trailer', 'Motorcycle', 'Minibus', 'Bus', 'Coach', 'Commercial'],
    categories: [
      { key: 'featured', label: 'Featured' }, { key: 'luxury', label: 'Luxury' }, { key: 'suv', label: 'SUVs' },
      { key: 'sedan', label: 'Sedans' }, { key: 'sports', label: 'Sports Cars' }, { key: 'electric', label: 'Electric' },
      { key: 'truck', label: 'Pickup Trucks' }, { key: 'family', label: 'Family' },
      { key: 'motorcycle', label: 'Motorcycles' }, { key: 'heavy-truck', label: 'Heavy-Duty Trucks' },
      { key: 'trailer', label: 'Trailers' }, { key: 'van', label: 'Vans & Minibuses' },
      { key: 'bus', label: 'Buses & Coaches' }, { key: 'commercial', label: 'Commercial Vehicles' },
      { key: 'classic', label: 'Classic & Vintage' }, { key: 'other', label: 'Other Vehicles' },
    ],
  });
});

/* GET /api/geo/lang — IP country (Cloudflare edge) -> suggested language.
 * African countries are excluded from automatic switching (lang 'en'). */
const GEO_COUNTRY_LANG = {
  CN: 'zh', HK: 'zh', TW: 'zh', SG: 'zh', DE: 'de', AT: 'de', CH: 'de', FR: 'fr', BE: 'fr',
  ES: 'es', MX: 'es', IT: 'it', JP: 'ja', KR: 'ko', RU: 'ru', UA: 'ru', BY: 'ru', KZ: 'ru',
  SA: 'ar', AE: 'ar', QA: 'ar', KW: 'ar', OM: 'ar', BH: 'ar', JO: 'ar', LB: 'ar', IQ: 'ar',
  US: 'en', GB: 'en', CA: 'en', AU: 'en', NZ: 'en', IE: 'en',
};
const GEO_AFRICA = new Set('DZ AO BJ BW BF BI CV CM CF TD KM CG CD CI DJ EG GQ ER SZ ET GA GM GH GN GW KE LS LR LY MG MW ML MR MU MZ NA NE NG RW ST SN SC SL SO ZA SS SD TZ TG TN UG ZM ZW'.split(' '));
route('GET', '/api/geo/lang', async ({ env, request }) => {
  const cfCountry = String(((request && request.cf && request.cf.country) || request.headers.get('cf-ipcountry') || '')).toUpperCase();
  if (cfCountry && GEO_AFRICA.has(cfCountry)) return L.json({ ok: true, country: cfCountry, lang: 'en', auto: false });
  const byCountry = cfCountry ? GEO_COUNTRY_LANG[cfCountry] : '';
  if (byCountry) return L.json({ ok: true, country: cfCountry, lang: byCountry, auto: true });
  const accept = String(request.headers.get('accept-language') || '').toLowerCase();
  const byBrowser = accept.startsWith('zh') ? 'zh' : accept.startsWith('de') ? 'de' : accept.startsWith('fr') ? 'fr'
    : accept.startsWith('es') ? 'es' : accept.startsWith('it') ? 'it' : accept.startsWith('ja') ? 'ja'
    : accept.startsWith('ko') ? 'ko' : accept.startsWith('ru') ? 'ru' : accept.startsWith('ar') ? 'ar' : 'en';
  return L.json({ ok: true, country: cfCountry, lang: byBrowser, auto: !!cfCountry });
});

/* POST /api/translate {lang, texts[]} — server-side translation service
 * (Gemini, keys never leave the server) with per-string settings cache so
 * the same content is never translated twice. */
route('POST', '/api/translate', async ({ env, request, ip }) => {
  if (!L.rateLimit(`translate:${ip || 'x'}`, 300, 3600e3)) throw L.err(429, 'Too many translation requests. Please try again shortly.');
  const b = await readJson(request, 256 * 1024);
  const lang = String(b.lang || '').toLowerCase();
  const LANG_NAMES = { zh: 'Simplified Chinese', de: 'German', fr: 'French', es: 'Spanish', it: 'Italian', ja: 'Japanese', ko: 'Korean', ru: 'Russian', ar: 'Arabic' };
  if (!LANG_NAMES[lang]) throw L.err(400, 'Unsupported language.');
  const texts = (Array.isArray(b.texts) ? b.texts : []).map((t) => String(t || '').slice(0, 4000)).filter(Boolean).slice(0, 6);
  if (!texts.length) return L.json({ ok: true, translations: [] });
  const enc = new TextEncoder();
  const hashOf = async (s) => {
    const buf = await crypto.subtle.digest('SHA-256', enc.encode(s));
    return [...new Uint8Array(buf)].map((x) => x.toString(16).padStart(2, '0')).join('').slice(0, 20);
  };
  const hashes = [];
  for (const t of texts) hashes.push(await hashOf(t));
  const keys = hashes.map((h) => `i18n:${lang}:${h}`);
  const cachedRows = await L.rest.get(env, 'settings', { key: `in.(${keys.join(',')})`, select: 'key,value' }).catch(() => []);
  const cache = new Map(((cachedRows || [])).map((r) => [r.key, String(r.value || '')]));
  const out = new Array(texts.length).fill(null);
  const missingIdx = [];
  texts.forEach((t, i) => { const c = cache.get(keys[i]); if (c) out[i] = c; else missingIdx.push(i); });
  if (missingIdx.length) {
    const secrets = await L.rest.get(env, 'ai_secrets', { key: 'eq.gemini_api_key', select: 'value' }).catch(() => []);
    const apiKey = ((secrets && secrets[0] && secrets[0].value) || env.GEMINI_API_KEY || '');
    if (!apiKey) throw Object.assign(L.err(503, 'Translation is temporarily unavailable.'), { expose: true });
    const prompt = `Translate each numbered text into ${LANG_NAMES[lang]} for a car-marketplace website. Preserve vehicle brand/model names, numbers, prices, VINs and URLs exactly. Return ONLY JSON: {"translations":["...","..."]} with exactly ${missingIdx.length} items in the same order.\n${missingIdx.map((mi, n) => `${n + 1}. ${texts[mi]}`).join('\n')}`;
    let done = null, lastErr = '';
    for (const model of ['gemini-2.0-flash', 'gemini-3-flash-preview']) {
      try {
        const r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'x-goog-api-key': apiKey },
          body: JSON.stringify({ contents: [{ parts: [{ text: prompt }] }], generationConfig: { responseMimeType: 'application/json', temperature: 0.2 } }),
          signal: AbortSignal.timeout(30000),
        });
        const j = await r.json().catch(() => ({}));
        if (!r.ok) { lastErr = (j.error && j.error.message) || ('HTTP ' + r.status); continue; }
        const txt = ((j.candidates && j.candidates[0] && j.candidates[0].content && j.candidates[0].content.parts) || []).map((p) => p && p.text ? p.text : '').join('');
        const parsed = JSON.parse(txt.replace(/```json|```/g, '').trim());
        if (Array.isArray(parsed.translations)) { done = parsed.translations; break; }
      } catch (e) { lastErr = String(e.message || e).slice(0, 160); }
    }
    if (!done) throw Object.assign(L.err(503, `Translation failed: ${lastErr}`), { expose: true });
    const patch = {};
    missingIdx.forEach((mi, n) => {
      const tr = done[n] != null ? String(done[n]).slice(0, 4000) : '';
      out[mi] = tr || texts[mi];
      if (tr) patch[keys[mi]] = tr;
    });
    if (Object.keys(patch).length) await L.rest.rpc(env, 'set_settings', { p: patch }).catch(() => {});
  }
  return L.json({ ok: true, lang, translations: out.map((t, i) => t || texts[i]) });
});

route('GET', '/api/home', async ({ env }) => {
  const [banners, featured, latest, videos, testimonials, settings, stats] = await Promise.all([
    L.rest.get(env, 'banners', { select: '*', active: 'eq.true', order: 'position.asc,id.asc' }),
    L.rest.get(env, 'vehicles', { select: '*', is_featured: 'eq.true', order: 'updated_at.desc', limit: '8' }),
    L.rest.get(env, 'vehicles', { select: '*', order: 'created_at.desc', limit: '12' }),
    L.rest.get(env, 'media', {
      select: 'id,type,url,thumb_url,caption,category,vehicle_id,vehicles!media_vehicle_id_fkey(slug,brand,model,year)',
      type: 'eq.video', order: 'id.desc', limit: '8',
    }),
    L.rest.get(env, 'testimonials', { select: '*', status: 'eq.approved', order: 'id.desc', limit: '9' }),
    L.rest.get(env, 'settings', { select: '*' }),
    L.rest.rpc(env, 'home_stats'),
  ]);

  const ids = [...new Set([...featured.map((v) => v.id), ...latest.map((v) => v.id)])];
  const md = await L.mediaFor(env, ids);
  const mapV = (list) => list.map((v) => L.vehicleOut(v, md.get(v.id) || []));

  const cats = ['luxury', 'suv', 'sedan', 'sports', 'electric', 'truck', 'family', 'motorcycle', 'heavy-truck', 'trailer', 'van', 'bus', 'commercial', 'classic', 'other'];
  const catLists = await Promise.all(cats.map((c) =>
    L.rest.get(env, 'vehicles', { select: '*', category: `eq.${c}`, order: 'updated_at.desc', limit: '6' }).catch(() => [])));
  const cmd = await L.mediaFor(env, [...new Set(catLists.flat().map((v) => v.id))]);

  return L.json({
    banners: banners || [],
    featured: mapV(featured || []),
    latest: mapV(latest || []),
    byCategory: Object.fromEntries(cats.map((c, i) => [c, catLists[i].map((v) => L.vehicleOut(v, cmd.get(v.id) || []))])),
    videos: (videos || []).filter((v) => v.vehicles).map((v) => ({
      id: v.id, vehicleId: v.vehicle_id, type: 'video', url: v.url, thumbUrl: v.thumb_url || '',
      caption: v.caption, slug: v.vehicles.slug,
      title: `${v.vehicles.brand} ${v.vehicles.model} ${v.vehicles.year}`,
    })),
    testimonials: (testimonials || []).map((t) => ({
      id: t.id, name: t.name, location: t.location, rating: t.rating,
      text: t.body, vehicleLabel: t.vehicle_label, createdAt: t.created_at,
    })),
    settings: publicSettings(settings),
    stats: stats || { published: 0, brands: 0, photos: 0, videos: 0 },
  });
});

/* POST /api/search/visual — public AI visual vehicle search.
 * A customer uploads photographs (or frames extracted from their own video)
 * of a vehicle they are looking for. The configured AI provider identifies
 * the vehicle from what is actually visible and matches it against the REAL
 * published inventory. Nothing is invented: only inventory ids from the list
 * given to the model can be returned, and when nothing matches confidently
 * the customer is asked for more details instead of receiving a guess.
 * Keys are loaded server-side from the private ai_secrets table / worker env
 * and are never exposed to the frontend. */
/* GET /api/health — live infrastructure check: API, database, public storage.
 * Public, rate-limited, no private data; used by the admin System Health page
 * and by uptime monitors. Never caches (fresh measurement every call). */
route('GET', '/api/health', async ({ env, ip }) => {
  if (!L.rateLimit(`health:${ip || 'x'}`, 60, 10 * 60e3)) throw L.err(429, 'Too many health checks.');
  const t0 = Date.now();
  let db = { ok: false, ms: -1 };
  try { await L.rest.get(env, 'settings', { select: 'key', limit: '1' }); db = { ok: true, ms: Date.now() - t0 }; } catch { db = { ok: false, ms: Date.now() - t0 }; }
  const t1 = Date.now();
  let storage = { ok: false, ms: -1 };
  try {
    const vids = await L.rest.get(env, 'media', { type: 'eq.video', select: 'url', order: 'id.desc', limit: '1' });
    const u = vids && vids[0] && vids[0].url;
    if (u) {
      const r = await fetch(u, { method: 'HEAD' });
      storage = { ok: r.status === 200 || r.status === 206, ms: Date.now() - t1 };
    } else storage = { ok: true, ms: 0 };
  } catch { storage = { ok: false, ms: Date.now() - t1 }; }
  return L.json({ ok: db.ok, service: 'DM Motor Group API', engine: 'cloudflare+supabase', time: new Date().toISOString(), db, storage });
});

/* POST /api/telemetry — tiny client-side error beacon. Rate-limited, capped,
 * best-effort: never fails the page that reports it. Entries appear in the
 * activity log as client_client_error / client_network etc. */
route('POST', '/api/telemetry', async ({ env, request, ip }) => {
  if (!L.rateLimit(`telemetry:${ip || 'x'}`, 40, 10 * 60e3)) return L.json({ ok: true, limited: true });
  if (+(request.headers.get('content-length') || 0) > 2048) return L.json({ ok: true, ignored: true });
  const b = await L.readJson(request, 2048).catch(() => null);
  if (!b) return L.json({ ok: true, ignored: true });
  const kind = String(b.kind || 'client_error').replace(/[^a-z_]/gi, '').slice(0, 30) || 'client_error';
  const detail = JSON.stringify({
    path: String(b.path || '').slice(0, 120),
    status: b.status ? +b.status : undefined,
    error: String(b.error || '').slice(0, 90),
    online: 'online' in b ? !!b.online : undefined,
  }).slice(0, 300);
  await L.logActivity(env, 'client', `client_${kind}`.slice(0, 40), detail).catch(() => {});
  return L.json({ ok: true });
});

/* ============ Web Messaging (Customer Communication) — public API ============ */
import webChat from '../../shared/web-chat.js';

const webAuth = async (env, request, q, b) => {
  const user = await L.authUser(env, request).catch(() => null);
  const guestToken = String((q && q('token')) || (b && b.token) || '').slice(0, 80);
  return { user, guestToken };
};

/* POST /api/chat/conversation — open (or reuse) the conversation for a vehicle */
route('POST', '/api/chat/conversation', async ({ env, request, ip }) => {
  if (!L.rateLimit(`chatopen:${ip || 'x'}`, 30, 10 * 60e3)) throw L.err(429, 'A lot of requests — please wait a moment.');
  const b = await L.readJson(request, 64 * 1024);
  const user = await L.authUser(env, request).catch(() => null);
  const vehicleId = +(b.vehicleId || 0) || null;
  if (vehicleId) {
    const vr = await L.rest.get(env, 'vehicles', { id: `eq.${vehicleId}`, select: 'id' }).catch(() => []);
    if (!vr || !vr.length) throw L.err(404, 'Vehicle not found.');
  }
  const name = user && user.user_metadata && (user.user_metadata.full_name || user.user_metadata.name || user.user_metadata.display_name) || '';
  const { conversation, created } = await webChat.createOrGetConversation(env, { user, guestToken: String(b.token || ''), vehicleId, name });
  return L.json({
    ok: true,
    created,
    conversationId: conversation.id,
    token: conversation.reply_token || null,
    subject: conversation.subject || '',
    vehicleId: conversation.vehicle_id || null,
    humanTakeover: !!conversation.human_takeover,
    escalated: !!conversation.escalated,
    aiPaused: !!conversation.ai_paused,
    status: conversation.status || 'open',
  });
});

/* GET /api/chat/poll?conversationId=&token=&after= — messages + meta (customer-facing) */
route('GET', '/api/chat/poll', async ({ env, request, q, ip }) => {
  /* 4s polling = 150 requests/10min; leave headroom for reconnects and tabs */
  if (!L.rateLimit(`chatpoll:${ip || 'x'}`, 400, 10 * 60e3)) throw L.err(429, 'Too many requests.');
  const { user, guestToken } = await webAuth(env, request, q, null);
  const conversationId = String(q('conversationId') || '').trim();
  const access = await webChat.accessConversation(env, { user, guestToken, conversationId });
  if (!access) throw L.err(404, 'Conversation not found.');
  const after = +(q('after') || 0) || 0;
  /* reliable receipts: delivered on poll, read when the customer has the room open */
  await webChat.markDeliveredToCustomer(env, access.id);
  const messages = await webChat.listMessages(env, access.id, { after });
  return L.json({
    ok: true,
    conversationId: access.id,
    status: access.status,
    humanTakeover: !!access.human_takeover,
    escalated: !!access.escalated,
    aiPaused: !!access.ai_paused,
    important: !!access.important,
    messages,
    readThrough: await webChat.customerReadThrough(env, access.id),
  });
});

/* POST /api/chat/message — customer sends a message (AI replies synchronously) */
route('POST', '/api/chat/message', async ({ env, request, ip, ctx }) => {
  if (!L.rateLimit(`chatmsg:${ip || 'x'}`, 30, 10 * 60e3)) throw L.err(429, 'You are sending messages very quickly — please wait a moment.');
  const b = await L.readJson(request, 4 * 1024 * 1024);
  const { user, guestToken } = await webAuth(env, request, null, b);
  const conversationId = String(b.conversationId || '').trim();
  if (!conversationId) throw L.err(400, 'A conversation id is required.');
  const access = await webChat.accessConversation(env, { user, guestToken, conversationId });
  if (!access) throw L.err(404, 'Conversation not found.');
  const attachments = (Array.isArray(b.attachments) ? b.attachments : []).slice(0, 6);
  const { msg, duplicate } = await webChat.addCustomerMessage(env, access, { text: b.text, attachments });
  if (duplicate) {
    /* idempotent retry — return the original message without a second reply */
    return L.json({ ok: true, messageId: msg.id, conversationId: access.id, duplicate: true, status: access.status, ai: { skipped: true, reason: 'duplicate' } });
  }
  /* Reply instantly; the AI generates in the background (waitUntil) and the
   * customer picks the reply up on the next poll (<=4s). The customer message
   * is already stored above, so nothing can be lost while the AI thinks. */
  const aiWork = webChat.generateWebAiReply(env, { ...access, message_count: (access.message_count || 0) + 1 })
    .catch((e) => { L.logActivity(env, 'system', 'chat_ai_error', `conversation ${access.id}: ${String((e && e.message) || e).slice(0, 160)}`).catch(() => {}); });
  if (ctx) ctx.waitUntil(aiWork);
  return L.json({
    ok: true,
    messageId: msg.id,
    conversationId: access.id,
    status: access.status,
    humanTakeover: !!access.human_takeover,
    escalated: !!access.escalated,
    aiPaused: !!access.ai_paused,
    important: !!access.important,
    ai: { replied: false, pending: true },
  });
});

/* POST /api/chat/attachment — customer uploads a validated image/video */
route('POST', '/api/chat/attachment', async ({ env, request, ip }) => {
  if (!L.rateLimit(`chatattach:${ip || 'x'}`, 24, 10 * 60e3)) throw L.err(429, 'Too many uploads — please wait a moment.');
  if (+(request.headers.get('content-length') || 0) > 34 * 1024 * 1024) throw L.err(413, 'The file is too large.');
  const b = await L.readJson(request, 34 * 1024 * 1024);
  const { user, guestToken } = await webAuth(env, request, null, b);
  const conversationId = String(b.conversationId || '').trim();
  const access = await webChat.accessConversation(env, { user, guestToken, conversationId });
  if (!access) throw L.err(404, 'Conversation not found.');
  const saved = await webChat.saveAttachment(env, {
    conversationId: access.id,
    kind: null,
    mimeType: String(b.mimeType || ''),
    dataBase64: b.dataBase64,
    name: b.name,
  });
  return L.json({ ok: true, attachment: saved });
});

/* NOTE: the human-representative request endpoint has been removed.
 * The messaging room is one seamless dealership experience — the team
 * reviews every conversation in Admin → AI Conversations and replies here. */

/* ============ Web Messaging — staff/admin API ============ */

/* GET /api/admin/chat/conversations?status=&limit= — all web conversations */
route('GET', '/api/admin/chat/conversations', async ({ env, request, q }) => {
  await L.staff(env, request);
  const list = await webChat.adminListConversations(env, { status: String(q('status') || ''), limit: +(q('limit') || 50) });
  return L.json(list);
});

/* GET /api/admin/chat/conversations/:id — full history incl. attachments */
route('GET', '/api/admin/chat/conversations/:id', async ({ env, request, g }) => {
  await L.staff(env, request);
  const rows = await L.rest.get(env, 'ai_conversations', { id: `eq.${String(g.id).trim()}`, select: '*' }).catch(() => []);
  const c = rows && rows[0];
  if (!c) throw L.err(404, 'Conversation not found.');
  /* the team has opened the thread — give the customer honest read receipts */
  await webChat.markCustomerMessagesRead(env, c.id);
  const messages = await webChat.listMessages(env, c.id, { limit: 500 });
  const vehicle = c.vehicle_id
    ? (await L.rest.get(env, 'vehicles', { id: `eq.${c.vehicle_id}`, select: 'id,brand,model,year,slug,price,currency' }).catch(() => []))[0] || null
    : null;
  return L.json({ conversation: c, vehicle, messages });
});

/* POST /api/admin/chat/conversations/:id/reply — staff manual reply (takes over) */
route('POST', '/api/admin/chat/conversations/:id/reply', async ({ env, request, g }) => {
  const u = await L.staff(env, request);
  const id = String(g.id || '').trim();
  const rows = await L.rest.get(env, 'ai_conversations', { id: `eq.${id}`, select: '*' }).catch(() => []);
  const c = rows && rows[0];
  if (!c) throw L.err(404, 'Conversation not found.');
  const b = await L.readJson(request, 4 * 1024 * 1024);
  const text = String(b.text || '').trim();
  if (!text) throw L.err(400, 'A message is required.');
  const msg = await webChat.addDealershipMessage(env, id, { text, direction: 'outbound', status: 'sent' });
  await L.rest.update(env, 'ai_conversations', { id }, {
    human_takeover: true, ai_paused: true, updated_at: new Date().toISOString(),
    last_direction: 'outbound', last_message_at: new Date().toISOString(),
  }, true);
  if (u) L.logActivity(env, u.email, 'chat_admin_reply', `manual reply in conversation ${id}`).catch(() => {});
  return L.json({ ok: true, messageId: msg.id });
});

/* POST /api/admin/chat/conversations/:id/takeover — take over or release back to AI */
route('POST', '/api/admin/chat/conversations/:id/takeover', async ({ env, request, g }) => {
  const u = await L.staff(env, request);
  const id = String(g.id || '').trim();
  const rows = await L.rest.get(env, 'ai_conversations', { id: `eq.${id}`, select: 'id' }).catch(() => []);
  if (!rows || !rows.length) throw L.err(404, 'Conversation not found.');
  const b = await L.readJson(request, 16 * 1024);
  const on = b.on !== false;
  await L.rest.update(env, 'ai_conversations', { id }, {
    human_takeover: on, ai_paused: on, updated_at: new Date().toISOString(),
  }, true);
  if (u) L.logActivity(env, u.email, 'chat_takeover', `conversation ${id} → ${on ? 'human' : 'AI'}`).catch(() => {});
  return L.json({ ok: true, humanTakeover: on });
});

/* POST /api/admin/chat/conversations/:id/important — flag / unflag as important */
route('POST', '/api/admin/chat/conversations/:id/important', async ({ env, request, g }) => {
  const u = await L.staff(env, request);
  const id = String(g.id || '').trim();
  const b = await L.readJson(request, 16 * 1024).catch(() => ({}));
  const important = b.important !== undefined ? !!b.important : true;
  const patched = await L.rest.update(env, 'ai_conversations', { id: `eq.${id}` }, { important }, true).catch((e) => e);
  if (patched instanceof Error && /important|schema cache/i.test(String(patched.message || '') + String(patched.status || ''))) {
    throw Object.assign(L.err(503, 'The "important" flag needs one new database column. Run migration 00011_web_messaging.sql, then try again.'), { expose: true });
  }
  if (patched instanceof Error) throw patched;
  if (u) L.logActivity(env, u.email, 'chat_important', `conversation ${id} → important=${important}`).catch(() => {});
  return L.json({ ok: true, important });
});

/* POST /api/admin/chat/conversations/:id/close — close / reopen a conversation */
route('POST', '/api/admin/chat/conversations/:id/close', async ({ env, request, g }) => {
  const u = await L.staff(env, request);
  const id = String(g.id || '').trim();
  const rows = await L.rest.get(env, 'ai_conversations', { id: `eq.${id}`, select: 'id' }).catch(() => []);
  if (!rows || !rows.length) throw L.err(404, 'Conversation not found.');
  const b = await L.readJson(request, 16 * 1024);
  const close = b.close !== false;
  await L.rest.update(env, 'ai_conversations', { id }, { status: close ? 'closed' : 'open', updated_at: new Date().toISOString() }, true);
  if (u) L.logActivity(env, u.email, 'chat_close', `conversation ${id} → ${close ? 'closed' : 'reopened'}`).catch(() => {});
  return L.json({ ok: true, status: close ? 'closed' : 'open' });
});

/* ============ YouTube Marketing Automation (admin API) ============ */
const YT_JSON_ERR = (e) => (e && e.message) ? String(e.message).slice(0, 300) : 'YouTube automation error';

/* GET /api/admin/youtube/status — connection + schedule + next candidate */
route('GET', '/api/admin/youtube/status', async ({ env, request }) => {
  await L.staff(env, request);
  const [conn, s] = await Promise.all([
    youtubeAutomation.getConnectionStatus(env),
    youtubeAutomation.getPublicSettings(env),
  ]);
  let queue = [];
  try {
    const elig = await youtubeAutomation.eligibleVehicles(env, (s && s.frequencyDays) || 30, 8);
    queue = elig.map((v) => ({ id: v.id, slug: v.slug, brand: v.brand, model: v.model, year: v.year, price: v.price, currency: v.currency, featured: !!v.is_featured }));
  } catch { queue = []; }
  const secrets = await youtubeAutomation.getSecrets(env).catch(() => ({}));
  const cid = secrets.google_client_id || env.GOOGLE_CLIENT_ID || '';
  const branding = await youtubeAutomation.getBrandingStatus(env).catch(() => null);
  return L.json({
    ok: true, connection: conn, settings: s, queue, branding,
    google: {
      clientIdConfigured: !!cid,
      clientIdMasked: cid ? cid.slice(0, 6) + '…' + cid.slice(-12) : '',
      clientSecretConfigured: !!(secrets.google_client_secret || env.GOOGLE_CLIENT_SECRET),
    },
  });
});

/* PUT /api/admin/youtube/credentials — save Google OAuth client id/secret (server-only store) */
route('PUT', '/api/admin/youtube/credentials', async ({ env, request, ctx }) => {
  const u = await L.requireAuth(env, request, ['admin']);
  const b = await readJson(request, 16 * 1024);
  const clientId = String(b.clientId || '').trim();
  const clientSecret = String(b.clientSecret || '').trim();
  if (clientId) {
    if (!/^[a-z0-9-]+\.apps\.googleusercontent\.com$/i.test(clientId)) throw L.err(400, 'That does not look like a Google OAuth Client ID (it should end with .apps.googleusercontent.com).');
    await youtubeAutomation.setSecret(env, 'google_client_id', clientId);
  }
  if (clientSecret) await youtubeAutomation.setSecret(env, 'google_client_secret', clientSecret);
  if (ctx) ctx.waitUntil(L.logActivity(env, u.email, 'youtube_credentials_updated', `clientId=${clientId ? 'updated' : 'unchanged'} secret=${clientSecret ? 'updated' : 'unchanged'}`));
  const secrets = await youtubeAutomation.getSecrets(env).catch(() => ({}));
  return L.json({ ok: true, clientIdConfigured: !!(secrets.google_client_id || env.GOOGLE_CLIENT_ID), clientSecretConfigured: !!(secrets.google_client_secret || env.GOOGLE_CLIENT_SECRET) });
});

/* GET/PUT /api/admin/youtube/branding — automatic video branding settings */
route('GET', '/api/admin/youtube/branding', async ({ env, request }) => {
  await L.staff(env, request);
  const branding = await youtubeAutomation.getBrandingStatus(env);
  return L.json({ ok: true, branding });
});
route('PUT', '/api/admin/youtube/branding', async ({ env, request, ctx }) => {
  const u = await L.requireAuth(env, request, ['admin']);
  const b = await readJson(request, 16 * 1024);
  const branding = await youtubeAutomation.saveBranding(env, {
    enabled: b.enabled, slogan: b.slogan, cta: b.cta, watermark: b.watermark,
    introSeconds: b.introSeconds, outroSeconds: b.outroSeconds,
    agentUrl: b.agentUrl, agentSecret: b.agentSecret,
  });
  if (ctx) ctx.waitUntil(L.logActivity(env, u.email, 'youtube_branding_updated', `enabled=${branding.enabled} agent=${branding.agentConfigured ? 'configured' : 'unset'}`));
  return L.json({ ok: true, branding });
});
route('POST', '/api/admin/youtube/branding/test-agent', async ({ env, request }) => {
  await L.requireAuth(env, request, ['admin']);
  const out = await youtubeAutomation.pingBrandingAgent(env);
  return L.json({ ok: true, ...out });
});

/* GET /api/admin/youtube/connect — Google OAuth consent URL (staff only) */
route('GET', '/api/admin/youtube/connect', async ({ env, request }) => {
  await L.staff(env, request);
  const secrets = await youtubeAutomation.getSecrets(env);
  const clientId = secrets.google_client_id || env.GOOGLE_CLIENT_ID || '';
  if (!clientId) {
    throw L.err(503, 'Google OAuth is not configured yet. Add google_client_id and google_client_secret in Admin → Integrations (or GOOGLE_CLIENT_ID / GOOGLE_CLIENT_SECRET as Pages secrets).');
  }
  const state = crypto.randomUUID();
  await youtubeAutomation.setSecret(env, 'youtube_oauth_state', state);
  return L.json({ ok: true, url: youtubeAutomation.buildAuthUrl(env, clientId, state, request.url) });
});

/* GET /api/youtube/callback — Google OAuth redirect target (public, state-guarded) */
route('GET', '/api/youtube/callback', async ({ env, request, url }) => {
  const q = url.searchParams;
  const errParam = q.get('error');
  const code = q.get('code') || '';
  const state = q.get('state') || '';
  const redirect = (hash) => new Response(null, { status: 302, headers: { location: '/admin#/youtube?' + hash } });
  try {
    if (errParam) return redirect('error=' + encodeURIComponent(String(errParam)));
    if (!code || !state) return redirect('error=missing-code');
    const secrets = await youtubeAutomation.getSecrets(env);
    if (!secrets.youtube_oauth_state || secrets.youtube_oauth_state !== state) {
      return redirect('error=invalid-state');
    }
    await youtubeAutomation.setSecret(env, 'youtube_oauth_state', ''); /* one-time */
    const out = await youtubeAutomation.handleOAuthCallback(env, code, request.url);
    return redirect('connected=1&channel=' + encodeURIComponent(out.channelTitle || ''));
  } catch (e) {
    return redirect('error=' + encodeURIComponent(YT_JSON_ERR(e)).slice(0, 240));
  }
});

/* POST /api/admin/youtube/disconnect — clear channel credentials (keeps Google client keys) */
route('POST', '/api/admin/youtube/disconnect', async ({ env, request }) => {
  const u = await L.staff(env, request);
  for (const k of ['youtube_refresh_token', 'youtube_channel_id', 'youtube_channel_title']) {
    await youtubeAutomation.deleteSecret(env, k).catch(() => {});
  }
  if (u) L.logActivity(env, u.email, 'youtube_disconnected', 'channel disconnected').catch(() => {});
  return L.json({ ok: true });
});

/* PUT /api/admin/youtube/settings — save schedule + preferences */
route('PUT', '/api/admin/youtube/settings', async ({ env, request }) => {
  const u = await L.staff(env, request);
  const b = await L.readJson(request, 256 * 1024);
  const out = await youtubeAutomation.saveSettings(env, {
    enabled: b.enabled, paused: b.paused,
    publish_hour: b.publish_hour, publish_minute: b.publish_minute,
    timezone: b.timezone, videos_per_day: b.videos_per_day, frequency_days: b.frequency_days,
    selection_mode: b.selection_mode, auto_selection: b.auto_selection, auto_thumbnail: b.auto_thumbnail,
    privacy_status: b.privacy_status, category_id: b.category_id, tags: b.tags,
  });
  if (u) L.logActivity(env, u.email, 'youtube_settings', 'schedule updated').catch(() => {});
  return L.json({ ok: true, settings: out });
});

/* GET /api/admin/youtube/history — last 50 publications */
route('GET', '/api/admin/youtube/history', async ({ env, request }) => {
  await L.staff(env, request);
  const rows = await L.rest.get(env, 'youtube_publications', { select: '*', order: 'created_at.desc', limit: '50' }).catch(() => []);
  const ids = [...new Set((rows || []).map((r) => r.vehicle_id))];
  const vehicles = ids.length
    ? await L.rest.get(env, 'vehicles', { id: `in.(${ids.join(',')})`, select: 'id,brand,model,year,slug' }).catch(() => [])
    : [];
  const vmap = new Map((vehicles || []).map((v) => [v.id, v]));
  /* website-link verification against the live YouTube descriptions */
  const linkOk = new Map();
  try {
    const ids = (rows || []).filter((p) => p.youtube_video_id && p.status === 'published').map((p) => p.youtube_video_id);
    if (ids.length) {
      const tok = await youtubeAutomation.getAccessToken(env);
      const r = await fetch(`https://www.googleapis.com/youtube/v3/videos?part=snippet&id=${ids.join(',')}`, { headers: { authorization: `Bearer ${tok}` } });
      if (r.ok) {
        const j = await r.json().catch(() => ({}));
        for (const it of (j.items || [])) linkOk.set(it.id, String((it.snippet && it.snippet.description) || '').includes('dmmotorgroup.com'));
      }
    }
  } catch {}
  return L.json((rows || []).map((p) => ({
    id: p.id, vehicleId: p.vehicle_id,
    vehicle: (vmap.get(p.vehicle_id) || {}),
    slug: p.slug, videoTitle: p.video_title,
    status: p.status, privacyStatus: p.privacy_status,
    youtubeUrl: p.youtube_url, youtubeVideoId: p.youtube_video_id,
    linkVerified: p.youtube_video_id ? (linkOk.has(p.youtube_video_id) ? linkOk.get(p.youtube_video_id) : null) : null,
    error: p.error_message, attempts: p.attempts,
    publishedAt: p.published_at, createdAt: p.created_at,
  })));
});

/* GET /api/admin/youtube/analytics — views by country + audience insights
 * (watch time, CTR, subscribers; needs Analytics scope on the token) */
route('GET', '/api/admin/youtube/analytics', async ({ env, request }) => {
  await L.staff(env, request);
  const [out, insights] = await Promise.all([
    youtubeAutomation.analyticsByCountry(env).catch((e) => ({ enabled: false, reason: String((e && e.message || e).slice(0, 200)) })),
    youtubeAutomation.getAudienceInsights(env).catch(() => ({ enabled: false })),
  ]);
  return L.json({ ok: true, ...out, insights, markets: youtubeAutomation.TARGET_MARKETS });
});

/* GET /api/admin/youtube/queue — upcoming candidates (least recently promoted first) */
route('GET', '/api/admin/youtube/queue', async ({ env, request }) => {
  await L.staff(env, request);
  const s = await youtubeAutomation.getPublicSettings(env);
  const elig = await youtubeAutomation.eligibleVehicles(env, (s && s.frequencyDays) || 30, 20);
  return L.json(elig.map((v) => ({
    id: v.id, slug: v.slug, brand: v.brand, model: v.model, year: v.year,
    price: v.price, currency: v.currency, featured: !!v.is_featured,
    videos: v.videos.length, firstVideoCaption: (v.videos[0] && v.videos[0].caption) || '',
  })));
});

/* POST /api/admin/youtube/publish-now — publish one vehicle right now, or dry-run preview */
route('POST', '/api/admin/youtube/publish-now', async ({ env, request }) => {
  const u = await L.staff(env, request);
  const b = await L.readJson(request, 64 * 1024);
  const dryRun = !!b.dryRun;
  const s = await youtubeAutomation.getPublicSettings(env);
  let vehicleId = +b.vehicleId || 0;
  if (!vehicleId) {
    const elig = await youtubeAutomation.eligibleVehicles(env, (s && s.frequencyDays) || 30, 1);
    if (!elig.length) return L.json({ ok: true, skipped: true, reason: 'No eligible vehicles right now (all were published recently, or none have a video).' });
    vehicleId = elig[0].id;
  }
  const vrows = await L.rest.get(env, 'vehicles', { id: `eq.${vehicleId}`, select: '*' });
  const v = vrows && vrows[0];
  if (!v) throw L.err(404, 'Vehicle not found.');
  const vids = await L.rest.get(env, 'media', { vehicle_id: `eq.${v.id}`, type: 'eq.video', select: 'id,url,caption', order: 'position.asc,id.asc' });
  v.videos = vids || [];
  const videos = v.videos;
  if (!videos.length) throw L.err(400, 'This vehicle has no video to publish.');
  if (dryRun) {
    const meta = youtubeAutomation.buildMetadata(v, env.SITE_ORIGIN || 'https://dmmotorgroup.com', s);
    return L.json({ ok: true, dryRun: true, vehicleId, title: meta.title, description: meta.description, tags: meta.tags, listing: meta.listing });
  }
  const elig = await youtubeAutomation.eligibleVehicles(env, (s && s.frequencyDays) || 30, 200);
  const target = elig.find((x) => x.id === vehicleId);
  if (!target) {
    const anyPub = await L.rest.get(env, 'youtube_publications', { vehicle_id: `eq.${vehicleId}`, select: 'status,created_at', order: 'created_at.desc', limit: '1' }).catch(() => []);
    const st = anyPub && anyPub[0] && anyPub[0].status;
    throw L.err(409, st === 'queued' || st === 'uploading'
      ? 'This vehicle already has a publication in flight. Please wait for it to finish.'
      : 'This vehicle is not eligible right now (published recently, or not published/available). Use the queue to pick another vehicle.');
  }
  const out = await youtubeAutomation.publishOne(env, target, { force: true });
  if (u) L.logActivity(env, u.email, 'youtube_publish_now', `#${vehicleId} → ${out.published ? out.videoId : (out.error || 'not published')}`).catch(() => {});
  return L.json(out);
});

/* POST /api/admin/youtube/retry — retry one failed publication */
route('POST', '/api/admin/youtube/retry', async ({ env, request }) => {
  const u = await L.staff(env, request);
  const b = await L.readJson(request, 16 * 1024);
  const id = +b.id || 0;
  if (!id) throw L.err(400, 'A publication id is required.');
  const out = await youtubeAutomation.retryPublication(env, id);
  if (u) L.logActivity(env, u.email, 'youtube_retry', `#${id} → ${out.published ? out.videoId : (out.error || 'failed again')}`).catch(() => {});
  return L.json(out);
});

/* POST /api/internal/youtube/tick — cron entry point (internal key only) */
route('POST', '/api/internal/youtube/tick', async ({ env, request, url }) => {
  const supplied = request.headers.get('x-internal-key') || '';
  let cfg;
  try { cfg = await aiCustomer.loadConfig(env); } catch { throw L.err(503, 'AI database is not ready.'); }
  const expected = cfg.internalKey || env.AI_INTERNAL_KEY || env.INTERNAL_KEY || '';
  if (!expected || supplied.length !== expected.length) throw L.err(403, 'Forbidden.');
  let diff = 0;
  for (let i = 0; i < expected.length; i++) diff |= supplied.charCodeAt(i) ^ expected.charCodeAt(i);
  if (diff !== 0) throw L.err(403, 'Forbidden.');
  const force = url.searchParams.get('force') === '1';
  return L.json(await youtubeAutomation.tick(env, { force }));
});

/* ================= WorldFront.News automation ================= */
route('GET', '/api/admin/news/status', async ({ env, request }) => {
  await L.staff(env, request);
  const st = await newsAutomation.getStatus(env);
  const recent = await newsAutomation.history(env, 10).catch(() => []);
  return L.json({ ...st, recent });
});
route('PUT', '/api/admin/news/settings', async ({ env, request }) => {
  const u = await L.writeStaff(env, request);
  const b = await readJson(request);
  const row = await newsAutomation.saveSettings(env, {
    enabled: b.enabled, paused: b.paused, auto_publish: b.auto_publish, wf_base_url: b.wf_base_url,
  });
  if (u) L.logActivity(env, u.email, 'news_settings', `enabled=${!!row.enabled} paused=${!!row.paused} auto_publish=${!!row.auto_publish} base=${row.wf_base_url}`).catch(() => {});
  return L.json({ ok: true, settings: newsAutomation.getPublicSettings(row) });
});
route('PUT', '/api/admin/news/credentials', async ({ env, request }) => {
  const u = await L.writeStaff(env, request);
  const b = await readJson(request);
  const secret = String(b.secret || '').trim();
  if (secret) await newsAutomation.setSecret(env, 'worldfront_webhook_secret', secret);
  if (u) L.logActivity(env, u.email, 'news_credentials_updated', secret ? 'webhook secret updated' : 'unchanged').catch(() => {});
  const conn = await newsAutomation.getConnectionStatus(env);
  return L.json({ ok: true, connection: conn });
});
route('POST', '/api/admin/news/publish/:vehicleId', async ({ env, request, g }) => {
  const u = await L.writeStaff(env, request);
  const out = await newsAutomation.publishVehicle(env, +g.vehicleId || 0, { force: true });
  if (u) L.logActivity(env, u.email, 'news_publish_manual', `#${g.vehicleId} → ${out.ok ? (out.articleUrl || out.skipped || 'ok') : out.error}`).catch(() => {});
  return L.json(out);
});
route('POST', '/api/admin/news/tick', async ({ env, request }) => {
  const u = await L.writeStaff(env, request);
  const out = await newsAutomation.tick(env, { force: true });
  if (u) L.logActivity(env, u.email, 'news_tick_manual', JSON.stringify(out).slice(0, 200)).catch(() => {});
  return L.json(out);
});
route('GET', '/api/admin/news/history', async ({ env, request }) => {
  await L.staff(env, request);
  return L.json({ ok: true, items: await newsAutomation.history(env, 50) });
});
/* POST /api/internal/news/tick — cron entry point (internal key only) */
route('POST', '/api/internal/news/tick', async ({ env, request, url }) => {
  const supplied = request.headers.get('x-internal-key') || '';
  let cfg;
  try { cfg = await aiCustomer.loadConfig(env); } catch { throw L.err(503, 'AI database is not ready.'); }
  const expected = cfg.internalKey || env.AI_INTERNAL_KEY || env.INTERNAL_KEY || '';
  if (!expected || supplied.length !== expected.length) throw L.err(403, 'Forbidden.');
  let diff = 0;
  for (let i = 0; i < expected.length; i++) diff |= supplied.charCodeAt(i) ^ expected.charCodeAt(i);
  if (diff !== 0) throw L.err(403, 'Forbidden.');
  const force = url.searchParams.get('force') === '1';
  return L.json(await newsAutomation.tick(env, { force }));
});

/* ================= TikTok Automation ================= */
route('GET', '/api/admin/tiktok/status', async ({ env, request }) => {
  await L.staff(env, request);
  const [conn, s] = await Promise.all([
    tiktokAutomation.getConnectionStatus(env),
    tiktokAutomation.getSettings(env),
  ]);
  let queue = [];
  try {
    const elig = await tiktokAutomation.eligibleVehicles(env, s.frequency_days || 30, 8);
    queue = elig.map((v) => ({ id: v.id, slug: v.slug, brand: v.brand, model: v.model, year: v.year, price: v.price, currency: v.currency, featured: !!v.is_featured }));
  } catch { queue = []; }
  return L.json({ ok: true, connection: conn, settings: s, queue, markets: tiktokAutomation.TARGET_MARKETS });
});
route('GET', '/api/admin/tiktok/connect', async ({ env, request }) => {
  await L.staff(env, request);
  const secrets = await tiktokAutomation.getSecrets(env);
  const clientKey = secrets.tiktok_client_key || env.TIKTOK_CLIENT_KEY || '';
  const clientSecret = secrets.tiktok_client_secret || env.TIKTOK_CLIENT_SECRET || '';
  if (!clientKey || !clientSecret) {
    throw Object.assign(L.err(503, 'TikTok is not configured yet. Add the TikTok Client Key and Client Secret in Admin → TikTok Automation (server-side only).'), { expose: true });
  }
  const state = crypto.randomUUID();
  await tiktokAutomation.setSecret(env, 'tiktok_oauth_state', state);
  return L.json({ ok: true, url: tiktokAutomation.buildAuthUrl(env, clientKey, state, request.url) });
});
route('GET', '/api/tiktok/callback', async ({ env, request, url }) => {
  const q = url.searchParams;
  const errParam = q.get('error');
  const code = q.get('code') || '';
  const state = q.get('state') || '';
  const redirect = (hash) => new Response(null, { status: 302, headers: { location: '/admin#/tiktok?' + hash } });
  try {
    if (errParam) return redirect('error=' + encodeURIComponent(String(errParam)));
    if (!code || !state) return redirect('error=missing-code');
    const secrets = await tiktokAutomation.getSecrets(env);
    if (!secrets.tiktok_oauth_state || secrets.tiktok_oauth_state !== state) return redirect('error=invalid-state');
    await tiktokAutomation.setSecret(env, 'tiktok_oauth_state', '');
    const out = await tiktokAutomation.handleOAuthCallback(env, code, request.url);
    return redirect('connected=1&channel=' + encodeURIComponent(out.displayName || ''));
  } catch (e) {
    return redirect('error=' + encodeURIComponent(String((e && e.message) || e)).slice(0, 240));
  }
});
route('POST', '/api/admin/tiktok/disconnect', async ({ env, request }) => {
  const u = await L.staff(env, request);
  for (const k of ['tiktok_refresh_token', 'tiktok_access_token', 'tiktok_expires_at', 'tiktok_open_id', 'tiktok_display_name']) {
    await tiktokAutomation.deleteSecret(env, k).catch(() => {});
  }
  if (u) L.logActivity(env, u.email, 'tiktok_disconnected', 'account disconnected').catch(() => {});
  return L.json({ ok: true });
});
route('PUT', '/api/admin/tiktok/credentials', async ({ env, request, ctx }) => {
  const u = await L.requireAuth(env, request, ['admin']);
  const b = await readJson(request, 16 * 1024);
  /* strip ALL whitespace: a pasted line-break/space is the most common
   * cause of a "correct-looking" key being rejected by TikTok */
  const clientKey = String(b.clientKey || '').replace(/\s+/g, '');
  const clientSecret = String(b.clientSecret || '').replace(/\s+/g, '');
  if (!clientKey && !clientSecret) throw L.err(400, 'Paste a Client Key and/or Client Secret first — both fields are empty.');
  /* guard rails: reject Google-format values and malformed copies with a
   * clear message instead of silently saving something TikTok will reject */
  const looksGoogle = (v) => /apps\.googleusercontent\.com$/i.test(v) || v.startsWith('GOCSPX-') || /^\d{10,}-[a-z0-9]+\.apps\.googleusercontent\.com$/i.test(v);
  if (clientKey && looksGoogle(clientKey)) throw L.err(400, 'That looks like a GOOGLE Client ID, not a TikTok Client Key. The TikTok Client Key is the short code (starts with "aw") on your TikTok app settings page.');
  if (clientSecret && clientSecret.startsWith('GOCSPX-')) throw L.err(400, 'That looks like a GOOGLE Client Secret (GOCSPX-…), not a TikTok Client Secret. Copy the secret from your TikTok app settings instead.');
  if (clientKey && !/^[A-Za-z0-9_-]{8,64}$/.test(clientKey)) throw L.err(400, 'Client Key format looks wrong — copy it exactly from TikTok Developer (no spaces, nothing missing at the ends).');
  if (clientSecret && clientSecret.length < 16) throw L.err(400, 'Client Secret looks too short — copy the full value from your TikTok app settings.');
  if (clientKey) await tiktokAutomation.setSecret(env, 'tiktok_client_key', clientKey.slice(0, 120));
  if (clientSecret) await tiktokAutomation.setSecret(env, 'tiktok_client_secret', clientSecret.slice(0, 300));
  if (ctx) ctx.waitUntil(L.logActivity(env, u.email, 'tiktok_credentials_updated', `clientKey=${clientKey ? 'updated' : 'unchanged'} secret=${clientSecret ? 'updated' : 'unchanged'}`));
  /* re-read from storage and prove what is actually saved (masked key +
   * lengths only — the secret itself is never returned) */
  const conn = await tiktokAutomation.getConnectionStatus(env);
  if (clientKey && conn.clientKeyLength !== clientKey.length) throw L.err(500, 'The Client Key did not persist correctly — please save again.');
  return L.json({ ok: true, clientConfigured: conn.clientConfigured, clientSecretConfigured: conn.clientSecretConfigured, clientKeyMasked: conn.clientKeyMasked, clientKeyLength: conn.clientKeyLength });
});
route('PUT', '/api/admin/tiktok/settings', async ({ env, request, ctx }) => {
  const u = await L.staff(env, request);
  const b = await readJson(request, 64 * 1024);
  const out = await tiktokAutomation.saveSettings(env, {
    enabled: b.enabled, paused: b.paused, mode: b.mode, privacy: b.privacy, audited: b.audited,
    publish_hour: b.publish_hour, publish_minute: b.publish_minute, timezone: b.timezone,
    videos_per_day: b.videos_per_day, frequency_days: b.frequency_days,
  });
  if (ctx) ctx.waitUntil(L.logActivity(env, u.email, 'tiktok_settings', `mode=${out.mode} privacy=${out.privacy} enabled=${out.enabled}`));
  return L.json({ ok: true, settings: out });
});
route('GET', '/api/admin/tiktok/history', async ({ env, request }) => {
  await L.staff(env, request);
  let rows = await tiktokAutomation.listPublications(env).catch(() => []);
  /* refresh Processing → Published/Failed from TikTok before showing */
  rows = await tiktokAutomation.refreshStatuses(env, rows).catch(() => rows);
  const ids = [...new Set(rows.map((r) => r.vehicleId).filter(Boolean))];
  const vehicles = ids.length
    ? await L.rest.get(env, 'vehicles', { id: `in.(${ids.join(',')})`, select: 'id,brand,model,year,slug' }).catch(() => [])
    : [];
  const vmap = new Map((vehicles || []).map((v) => [v.id, v]));
  return L.json(rows.slice(0, 50).map((p) => ({
    ref: p.ref, vehicleId: p.vehicleId, vehicle: vmap.get(p.vehicleId) || null, slug: p.slug,
    mode: p.mode, privacy: p.privacy, status: p.status, publishId: p.publishId || '',
    caption: p.caption || '', linkVerified: !!p.linkVerified, error: p.error || null,
    createdAt: p.createdAt, updatedAt: p.updatedAt,
  })));
});
route('POST', '/api/admin/tiktok/publish-now', async ({ env, request, ctx }) => {
  const u = await L.staff(env, request);
  const b = await readJson(request, 64 * 1024);
  const dryRun = !!b.dryRun;
  const s = await tiktokAutomation.getSettings(env);
  let vehicleId = +b.vehicleId || 0;
  if (!vehicleId) {
    const elig = await tiktokAutomation.eligibleVehicles(env, s.frequency_days || 30, 1);
    if (!elig.length) return L.json({ ok: true, skipped: true, reason: 'No eligible vehicles right now (all were sent recently, or none have a video).' });
    vehicleId = elig[0].id;
  }
  const vrows = await L.rest.get(env, 'vehicles', { id: `eq.${vehicleId}`, select: '*' });
  const v = vrows && vrows[0];
  if (!v) throw L.err(404, 'Vehicle not found.');
  const vids = await L.rest.get(env, 'media', { vehicle_id: `eq.${v.id}`, type: 'eq.video', select: 'id,url,caption', order: 'position.asc,id.asc' });
  v.videos = vids || [];
  if (!v.videos.length) throw L.err(400, 'This vehicle has no video to publish.');
  if (dryRun) {
    const caption = tiktokAutomation.fixCaption(tiktokAutomation.buildCaption(v));
    return L.json({ ok: true, dryRun: true, vehicleId, caption, linkVerified: tiktokAutomation.verifyCaption(caption).ok, mode: String(b.mode || s.mode || 'inbox') });
  }
  const elig = await tiktokAutomation.eligibleVehicles(env, s.frequency_days || 30, 200);
  const target = elig.find((x) => x.id === vehicleId);
  if (!target) throw L.err(409, 'This vehicle is not eligible right now (already sent recently, or not published/available). Use the queue to pick another vehicle.');
  const out = await tiktokAutomation.publishOne(env, target, { mode: String(b.mode || '') || undefined, captionOverride: String(b.caption || '').slice(0, 2200) });
  if (u) L.logActivity(env, u.email, 'tiktok_publish_now', `#${vehicleId} → ${out.published ? out.publishId : (out.error || 'not published')}`).catch(() => {});
  return L.json(out);
});
route('POST', '/api/admin/tiktok/test-credentials', async ({ env, request }) => {
  await L.requireAuth(env, request, ['admin']);
  const out = await tiktokAutomation.testCredentials(env).catch((e) => ({ valid: false, reason: String((e && e.message) || e).slice(0, 200) }));
  return L.json({ ok: true, ...out });
});
route('GET', '/api/admin/tiktok/analytics', async ({ env, request }) => {
  await L.staff(env, request);
  const out = await tiktokAutomation.analytics(env).catch((e) => ({ enabled: false, reason: String((e && e.message) || e).slice(0, 200) }));
  return L.json({ ok: true, ...out, markets: tiktokAutomation.TARGET_MARKETS });
});
route('POST', '/api/internal/tiktok/tick', async ({ env, request, url }) => {
  const supplied = request.headers.get('x-internal-key') || '';
  let cfg;
  try { cfg = await aiCustomer.loadConfig(env); } catch { throw L.err(503, 'AI database is not ready.'); }
  const expected = cfg.internalKey || env.AI_INTERNAL_KEY || env.INTERNAL_KEY || '';
  if (!expected || supplied.length !== expected.length) throw L.err(403, 'Forbidden.');
  let diff = 0;
  for (let i = 0; i < expected.length; i++) diff |= supplied.charCodeAt(i) ^ expected.charCodeAt(i);
  if (diff !== 0) throw L.err(403, 'Forbidden.');
  const force = url.searchParams.get('force') === '1';
  return L.json(await tiktokAutomation.tick(env, { force }));
});

route('POST', '/api/search/visual', async ({ env, request, ip, ctx }) => {
  if (+(request.headers.get('content-length') || 0) > 40 * 1024 * 1024) {
    throw L.err(413, 'The upload is too large. Please use a smaller photograph or a shorter video.');
  }
  if (!L.rateLimit(`vissearch:${ip || 'x'}`, 12, 10 * 60e3)) {
    throw L.err(429, 'Several visual searches have been run from your connection recently. Please wait a few minutes.');
  }
  const b = await L.readJson(request, 40 * 1024 * 1024);
  const images = (Array.isArray(b.images) ? b.images : []).slice(0, 5);
  const IMAGE_MIME = { 'image/jpeg': 1, 'image/png': 1, 'image/webp': 1 };
  const b64Length = (v) => String(v || '').replace(/^data:[^;]+;base64,/, '').length;
  if (!images.length) throw L.err(400, 'Please upload a photograph or a video of the vehicle.');
  for (const im of images) {
    const mt = String((im && im.mimeType) || '').split(';')[0].trim().toLowerCase();
    if (!IMAGE_MIME[mt]) throw L.err(400, 'Search uploads must be JPEG, PNG or WebP images.');
    if (b64Length(im.dataBase64) > Math.ceil(6 * 1024 * 1024 * 4 / 3) + 4) {
      throw L.err(413, 'Each image must be 6 MB or smaller.');
    }
  }

  /* provider key: private ai_secrets first, worker env as fallback */
  const secrets = await L.rest.get(env, 'ai_secrets', { select: 'key,value' }).catch(() => []);
  const secret = (k) => { const row = (secrets || []).find((s) => s.key === k); return row && row.value ? String(row.value) : ''; };
  const geminiKey = secret('gemini_api_key') || env.GEMINI_API_KEY || '';
  const openaiKey = secret('openai_api_key') || env.OPENAI_API_KEY || '';
  if (!geminiKey && !openaiKey) {
    throw Object.assign(L.err(503, 'Visual search is being prepared. Text search is fully available, or contact the dealership and we will find the vehicle for you.'),
      { code: 'NO_KEY', expose: true });
  }
  const provider = geminiKey ? 'gemini' : 'openai';

  /* the REAL published inventory is the only thing the model may match to */
  const inventory = await L.rest.get(env, 'vehicles', {
    select: 'id,slug,brand,model,year,body_type,fuel,price,currency,mileage,condition',
    status: 'eq.published', order: 'updated_at.desc', limit: '300',
  }).catch(() => []);
  if (!inventory || !inventory.length) {
    return L.json({ ok: true, identified: null, confidence: 'none', matches: [], guidance: 'The showroom inventory is being updated. Please try again shortly or contact the dealership.' });
  }
  const invList = inventory.map((v, i) =>
    `${i + 1}. id=${v.id} | ${v.brand} ${v.model} ${v.year} | body: ${v.body_type || '?'} | fuel: ${v.fuel || '?'} | mileage: ${v.mileage || '?'} km | condition: ${v.condition || '?'} | ref: ${v.slug}`).join('\n');

  const fromVideo = !!b.fromVideo;
  const prompt = [
    'You are the vehicle identification specialist of an international car dealership.',
    fromVideo
      ? 'The customer uploaded a VIDEO of a vehicle they are looking for; the attached images are frames extracted from that video.'
      : 'The customer uploaded a PHOTOGRAPH of a vehicle they are looking for.',
    'Task: identify the vehicle from what is actually visible (badge, grille, lights, body shape, wheels, interior, any visible text), then match it against the dealership inventory listed below.',
    '',
    'INVENTORY (the only vehicles you may match to):',
    invList,
    '',
    'Return ONLY valid JSON with exactly this shape:',
    '{"visible":{"brand":"","model":"","year":null,"bodyType":"","notableDetails":""},"confidence":"high|medium|low|none","matches":[{"id":0,"reason":"why this inventory vehicle matches"}],"cannotIdentify":false,"guidanceForCustomer":""}',
    '',
    'Rules:',
    '- Base everything strictly on what is visible in the media. Never invent a brand, model or year.',
    '- matches may ONLY contain ids from the inventory list above (usually 1-3 best matches, may be empty).',
    '- If the vehicle is identifiable but no inventory vehicle is a reasonable match, return matches: [] and cannotIdentify: false, and in guidanceForCustomer say politely that this exact vehicle is not in the current collection and offer to source it.',
    '- If you cannot identify the vehicle confidently (dark/blurred/uninformative media), set cannotIdentify: true, confidence: "none", and write guidanceForCustomer telling the customer what extra details would help (e.g. a clearer photo of the grille or badge, the model name, the year).',
    '- guidanceForCustomer is a short, warm, professional sentence for the customer.',
  ].join('\n');

  let ai;
  try {
    ai = await L.aiGenerate(env, { provider, apiKey: provider === 'gemini' ? geminiKey : openaiKey, images, prompt });
  } catch (e) {
    throw Object.assign(L.err(503, `Visual search is temporarily unavailable: ${String(e.message || e).slice(0, 240)}`), { expose: true });
  }

  /* only inventory ids survive validation — the model cannot invent stock */
  const allowed = new Map(inventory.map((v) => [v.id, v]));
  const rawMatches = Array.isArray(ai && ai.matches) ? ai.matches : [];
  const matches = rawMatches
    .map((m) => ({ id: +m.id, reason: String(m.reason || '').slice(0, 220) }))
    .filter((m) => allowed.has(m.id))
    .slice(0, 4);
  /* deterministic fallback: if the model identified the vehicle but matched
   * nothing (or matched an id outside the list), score the real inventory
   * by brand/model/year so a correct in-stock vehicle is still found */
  if (!matches.length) {
    const vis = (ai && ai.visible) || {};
    const norm = (s) => String(s || '').toLowerCase().replace(/[^a-z0-9 ]/g, ' ').replace(/\s+/g, ' ').trim();
    const brandN = norm(vis.brand);
    const modelN = norm(vis.model);
    const yearN = Number(vis.year || 0);
    const scored = inventory.map((v) => {
      let score = 0;
      const vb = norm(v.brand);
      if (brandN && vb === brandN) score += 3;
      else if (brandN && (vb.includes(brandN) || brandN.includes(vb))) score += 2;
      const vm = norm(v.model);
      if (modelN) {
        if (vm === modelN) score += 3;
        else if (vm.includes(modelN) || modelN.includes(vm)) score += 2;
        else if (modelN.split(' ').some((t) => t.length > 2 && vm.includes(t))) score += 1;
      }
      const iy = Number(v.year || 0);
      if (yearN && iy) score += yearN === iy ? 1 : (Math.abs(yearN - iy) <= 1 ? 0.5 : 0);
      return { v, score };
    }).filter((x) => x.score >= 4).sort((a, b) => b.score - a.score).slice(0, 3);
    for (const s of scored) matches.push({ id: s.v.id, reason: `Matches the identified ${String(vis.brand || '').trim()} ${String(vis.model || '').trim()}`.trim() });
  }
  const md = await L.mediaFor(env, matches.map((m) => m.id));
  const shaped = matches.map((m) => {
    const v = allowed.get(m.id);
    const out = L.vehicleOut(v, md.get(v.id) || []);
    out.matchReason = m.reason;
    return out;
  });

  if (ctx) ctx.waitUntil(L.logActivity(env, 'public', 'visual_search', `${provider} · ${fromVideo ? 'video' : 'photo'} · ${String((ai && ai.visible && (ai.visible.brand + ' ' + ai.visible.model)) || '').trim().slice(0, 60) || 'unidentified'} · ${matches.length} match(es)`));

  return L.json({
    ok: true,
    provider,
    identified: (ai && ai.visible) || null,
    confidence: String((ai && ai.confidence) || 'none'),
    cannotIdentify: !!(ai && ai.cannotIdentify),
    guidance: String((ai && ai.guidanceForCustomer) || ''),
    matches: shaped,
    fromVideo,
  });
});

route('GET', '/api/vehicles', async ({ env, request, q }) => {
  const u = await L.authUser(env, request);
  const staffList = !!(u && ['admin', 'manager', 'viewer'].includes(u.role) && q('scope') === 'admin');

  const filters = {};
  /* No default status filter: every vehicle we hold is part of the collection.
   * A status is applied only when a caller explicitly asks for one. This means
   * a car added later is visible immediately, whatever stage it is in. */
  if (staffList && q('status')) filters.status = `eq.${imp(q('status'))}`;

  if (q('q')) {
    const w = `(brand.ilike."%${imp(q('q'))}%",model.ilike."%${imp(q('q'))}%",description.ilike."%${imp(q('q'))}%",vin.ilike."%${imp(q('q'))}%",location.ilike."%${imp(q('q'))}%")`;
    filters.or = w;
  }
  if (q('brand')) filters.brand = `eq.${imp(q('brand'))}`;
  if (q('model')) filters.model = `eq.${imp(q('model'))}`;
  if (q('yearMin')) filters.year = `gte.${+q('yearMin') || 0}`;
  if (q('yearMax')) filters.year = `lte.${+q('yearMax') || 9999}`;
  if (q('priceMin')) filters.price = `gte.${+q('priceMin') || 0}`;
  if (q('priceMax')) filters.price = `lte.${+q('priceMax') || 999999999}`;
  if (q('mileageMax')) filters.mileage = `lte.${+q('mileageMax') || 9e9}`;
  if (q('transmission')) filters.transmission = `eq.${imp(q('transmission'))}`;
  if (q('fuel')) filters.fuel = `eq.${imp(q('fuel'))}`;
  if (q('bodyType')) filters.body_type = `eq.${imp(q('bodyType'))}`;
  if (q('condition')) filters.condition = `eq.${imp(q('condition'))}`;
  if (q('location')) filters.location = `ilike."*${imp(q('location'))}*"`;
  if (q('category') === 'featured') filters.is_featured = 'eq.true';
  else if (q('category')) filters.category = `eq.${imp(q('category'))}`;

  const per = Math.min(Math.max(+(q('per')) || 12, 1), 100);
  const page = Math.max(+(q('page')) || 1, 1);

  const [total, rows] = await Promise.all([
    countOf(env, 'vehicles', filters),
    L.rest.get(env, 'vehicles', {
      ...filters, select: '*',
      order: sortExpr(q('sort')), limit: String(per), offset: String((page - 1) * per),
    }),
  ]);
  const md = await L.mediaFor(env, (rows || []).map((v) => v.id));
  return L.json({
    items: (rows || []).map((v) => L.vehicleOut(v, md.get(v.id) || [])),
    total, page, pages: Math.ceil(total / per) || 1, per,
  });
});

route('GET', '/api/vehicles/:slug', async ({ env, request, g, ctx }) => {
  let rows = await L.rest.get(env, 'vehicles', { slug: `eq.${imp(g.slug)}`, select: '*' });
  let v = rows && rows[0];
  if (!v) {
    /* renamed slugs (cleaned "not-verified" URLs): old links keep working */
    try {
      const sr = await L.rest.get(env, 'settings', { key: 'eq.slug_redirects', select: 'value' });
      const map = JSON.parse((sr && sr[0] && sr[0].value) || '{}');
      const ns = map[g.slug];
      if (ns) { rows = await L.rest.get(env, 'vehicles', { slug: `eq.${imp(ns)}`, select: '*' }); v = rows && rows[0]; }
    } catch {}
  }
  if (!v) throw L.err(404, 'Vehicle not found.');
  const u = await L.authUser(env, request);
  const isStaff = !!(u && ['admin', 'manager', 'viewer'].includes(u.role));
  /* Every car in the collection has a public detail page, including drafts and
   * sold cars — the listing links to them and the flag explains their status. */
  if (!isStaff && ctx) ctx.waitUntil(L.rest.rpc(env, 'vehicle_viewed', { p_id: v.id }).catch(() => {}));

  const [md, similar] = await Promise.all([
    L.rest.get(env, 'media', { vehicle_id: `eq.${v.id}`, select: '*', order: 'position.asc,id.asc' }),
    L.rest.get(env, 'vehicles', {
      select: '*', id: `neq.${v.id}`,
      or: `(category.eq.${imp(v.category)},brand.eq.${imp(v.brand)})`,
      order: 'price.asc,id.asc', limit: '8',
    }),
  ]);
  const sim = (similar || []).slice(0, 4).sort((a, b) => Math.abs(a.price - v.price) - Math.abs(b.price - v.price));
  const simMedia = await L.mediaFor(env, sim.map((s) => s.id));
  const out = L.vehicleDetailOut(v, md || []);
  /* decorative frames captured from this vehicle's own video; the table may
   * not exist yet (migration 00009) — then the page falls back to extracting
   * frames from the video in the visitor's browser. */
  try {
    const fr = await L.rest.get(env, 'vehicle_frames', { vehicle_id: `eq.${v.id}`, select: 'url', order: 'position.asc' });
    out.frames = (fr || []).map((f) => f.url);
  } catch { out.frames = []; }
  /* administrator-uploaded page banner picture, if set */
  try {
    const brow = (await L.rest.get(env, 'settings', { key: `eq.vehicle_banner:${String(v.slug).toLowerCase()}`, select: 'value' }).catch(() => []))[0];
    out.banner = brow ? (JSON.parse(brow.value || '{}').url || '') : '';
  } catch { out.banner = ''; }
  out.similar = sim.map((s) => L.vehicleOut(s, simMedia.get(s.id) || []));
  if (u) {
    const fav = await L.rest.get(env, 'favourites', { user_id: `eq.${u.id}`, vehicle_id: `eq.${v.id}`, select: 'vehicle_id' });
    out.favourited = fav.length > 0;
  }
  return L.json(out);
});

route('GET', '/api/videos', async ({ env, q }) => {
  const page = Math.max(+(q('page')) || 1, 1);
  const per = Math.min(+(q('per')) || 18, 50);
  /* Every video attached to a vehicle is part of the collection. Status is
   * applied only if explicitly requested, so newly uploaded footage is never
   * hidden by a publication stage. */
  const match = { type: 'eq.video' };
  if (q('status')) match['vehicles.status'] = `eq.${imp(q('status'))}`;
  const embed = q('status')
    ? 'vehicles!media_vehicle_id_fkey!inner(slug,brand,model,year,price,currency,status)'
    : 'vehicles!media_vehicle_id_fkey(slug,brand,model,year,price,currency,status)';
  const [total, rows] = await Promise.all([
    q('status')
      ? countOf(env, 'media', { ...match, select: 'id,vehicles!media_vehicle_id_fkey!inner(status)' })
      : L.rest.count(env, 'media', match),
    L.rest.get(env, 'media', {
      /* !inner filters parent media rows by vehicle status BEFORE limit/offset.
       * Without it pagination consumes unmatched videos and the JS filter then
       * drops them, leaving only a handful per page. */
      select: `id,url,thumb_url,caption,vehicle_id,${embed}`,
      ...match,
      order: 'id.desc', limit: String(per), offset: String((page - 1) * per),
    }),
  ]);
  return L.json({
    items: (rows || []).filter((v) => v.vehicles).map((v) => ({
      id: v.id, vehicleId: v.vehicle_id, url: v.url, thumbUrl: v.thumb_url || '', caption: v.caption,
      slug: v.vehicles.slug, title: `${v.vehicles.brand} ${v.vehicles.model} ${v.vehicles.year}`,
      price: v.vehicles.price, currency: v.vehicles.currency, status: v.vehicles.status,
    })),
    total, page, pages: Math.ceil(total / per) || 1,
  });
});

/* ---------- promotional click tracking ---------- */
const PROMO_KEY = 'promo_clicks';
async function promoClicksRead(env) {
  const rows = await L.rest.get(env, 'settings', { key: `eq.${PROMO_KEY}`, select: 'value' }).catch(() => []);
  try { return rows && rows[0] ? JSON.parse(rows[0].value || '{}') : {}; } catch { return {}; }
}
async function promoClicksWrite(env, x) {
  await L.rest.rpc(env, 'set_settings', { p: { [PROMO_KEY]: JSON.stringify(x).slice(0, 400000) } });
}
route('POST', '/api/promo-click', async ({ env, request, ip }) => {
  if (!L.rateLimit(`promoclick:${ip || 'x'}`, 120, 3600e3)) return L.json({ ok: false });
  let b = {}; try { b = await readJson(request); } catch { b = {}; }
  const slug = String(b.slug || '').trim().slice(0, 120);
  const title = String(b.title || '').trim().slice(0, 120);
  const target = String(b.target || 'open').trim().slice(0, 30);
  const session = String(b.sessionId || '').trim().slice(0, 60) || 'anon';
  const data = await promoClicksRead(env);
  data.total = (data.total || 0) + 1;
  data.sessions = Array.isArray(data.sessions) ? data.sessions : [];
  if (!data.sessions.includes(session)) { data.sessions.push(session); data.sessions = data.sessions.slice(-2000); }
  data.vehicles = data.vehicles || {};
  const key = slug || '(unknown)';
  const v = data.vehicles[key] || { title: title || key, count: 0, targets: {}, sessions: [], lastAt: '' };
  v.title = title || v.title;
  v.count = (v.count || 0) + 1;
  v.targets = v.targets || {};
  v.targets[target] = (v.targets[target] || 0) + 1;
  v.sessions = Array.isArray(v.sessions) ? v.sessions : [];
  if (!v.sessions.includes(session)) { v.sessions.push(session); v.sessions = v.sessions.slice(-500); }
  v.lastAt = new Date().toISOString();
  data.vehicles[key] = v;
  await promoClicksWrite(env, data);
  return L.json({ ok: true });
});
route('GET', '/api/admin/promo-clicks', async ({ env, request }) => {
  await L.staff(env, request);
  const data = await promoClicksRead(env);
  const perVehicle = Object.entries(data.vehicles || {}).map(([slug, v]) => ({
    slug, title: v.title || slug, count: v.count || 0, uniqueSessions: (v.sessions || []).length, targets: v.targets || {}, lastAt: v.lastAt || '',
  })).sort((a, b) => b.count - a.count);
  return L.json({ total: data.total || 0, uniqueSessions: (data.sessions || []).length, perVehicle });
});

/* ------------------------------------------------------------ enquiries */
route('POST', '/api/enquiries', async ({ env, request, ip, ctx }) => {
  /* Size is checked first: an oversized payload is rejected before it can
   * consume a rate-limit slot that belongs to a real customer. */
  if (+(request.headers.get('content-length') || 0) > 1024 * 1024) {
    throw L.err(413, 'Request body is too large.');
  }
  /* The limit is per IP and configurable: offices, hotels and mobile carriers
   * share one address, so a fixed low number would block real customers. */
  const rlRows = await L.rest.get(env, 'settings', {
    key: 'in.(enquiry_rate_limit,enquiry_rate_window_min)', select: 'key,value',
  }).catch(() => []);
  const rlMap = Object.fromEntries((rlRows || []).map((r) => [r.key, r.value]));
  const limit = Math.max(3, Math.min(+rlMap.enquiry_rate_limit || 12, 60));
  const windowMin = Math.max(1, Math.min(+rlMap.enquiry_rate_window_min || 10, 120));
  if (!L.rateLimit(`enq:${ip}`, limit, windowMin * 60e3)) {
    throw L.err(429, 'You have submitted several enquiries recently. Please wait a little while.');
  }
  const b = await readJson(request);
  if (b.website) return L.json({ ok: true }); /* honeypot: silently swallow bot spam */
  const message = String(b.message || '').trim();
  if (message.length < 5) throw L.err(400, 'Please write a short message.');
  if (message.length > 4000) throw L.err(400, 'Message is too long.');
  if (!b.name || String(b.name).trim().length < 2) throw L.err(400, 'Please enter your name.');
  const email = String(b.email || '').trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw L.err(400, 'Please enter a valid email address.');

  let vehicle = null;
  if (b.vehicleId) {
    const vr = await L.rest.get(env, 'vehicles', { id: `eq.${+b.vehicleId || 0}`, select: 'id,slug,brand,model,year,status' }).catch(() => []);
    const row = vr && vr[0];
    if (row && ['published', 'reserved'].includes(row.status)) vehicle = row;
  }
  const dup = await L.rest.rpc(env, 'enquiry_dup', { p_ip: ip, p_message: message, p_minutes: 30 });
  if (dup === true) return L.json({ ok: true, message: 'Your enquiry has been received.' });

  const u = await L.authUser(env, request);
  const TYPE_LABEL = { price: 'pricing & availability', inspection: 'physical inspection', testdrive: 'viewing / test drive', delivery: 'delivery & export', purchase: 'purchase & reservation', pictures: 'extra photographs', videos: 'extra videos', question: 'your question' };
  const type = L.ENQ_TYPES.includes(b.type) ? b.type : 'question';
  const saved = await L.rest.insert(env, 'enquiries', {
    vehicle_id: vehicle ? vehicle.id : null,
    user_id: u ? u.id : null,
    name: String(b.name).trim(),
    email,
    phone: String(b.phone || '').trim(),
    type,
    message,
    ip,
  });
  if (u && ctx) {
    const brand = vehicle ? ` about the ${vehicle.brand} ${vehicle.model}` : '';
    ctx.waitUntil(L.sendNotification(env, u.id, 'Enquiry received',
      `Thanks ${u.name} — our team has received your enquiry${brand} and will respond shortly.`,
      vehicle ? '/vehicles/' + vehicle.slug : '/'));
  }
  if (ctx) ctx.waitUntil(L.logActivity(env, email, 'enquiry_submitted',
    `${type} enquiry${vehicle ? ` — ${vehicle.brand} ${vehicle.model} (${vehicle.slug})` : ' (general)'}`));
  /* Hand the enquiry to the autonomous AI customer-relations engine. Failure
   * here must never lose the customer's enquiry: it is already saved. */
  if (ctx) ctx.waitUntil(
    aiCustomer.handleNewEnquiry(env, {
      enquiryId: saved && saved.id,
      name: String(b.name).trim(),
      email,
      vehicleId: vehicle ? vehicle.id : null,
      type,
      message,
      subject: `Website ${TYPE_LABEL[type] || 'enquiry'}`,
    }).catch((e) => console.error('AI enquiry intake failed:', e && e.message)),
  );
  return L.json({
    ok: true, id: saved && saved.id,
    message: `Thank you — your ${TYPE_LABEL[type]} request has been sent to our team. We respond within one business day.`,
  });
});

/* ----------------------------------------------------------- AI assistant */
/* The AI assistant is the first point of contact for vehicle questions,
 * prices, availability, delivery, payments and reservations. Conversations
 * are stored in ai_conversations + ai_messages; enquiries collected by the
 * AI are saved in enquiries and reach the admin dashboard. */
const aiGenRef = () => 'AIC-' + new Date().toISOString().slice(2, 10).replaceAll('-', '') + '-' + String(Math.floor(Math.random() * 999999)).padStart(6, '0');
/* Reference number shown in the admin enquiries list for AI-collected enquiries.
 * This schema has no enquiries.reference_id column; the reference is stored in
 * the conversation subject and embedded in the enquiry message text instead. */
const aiConvRef = (conv) => (conv && conv.subject) ? conv.subject : ('AIC-' + String(conv && conv.id != null ? conv.id : '').slice(0, 6));
const aiDirUser = (d) => (d === 'inbound' ? 'user' : 'ai');
async function aiSmap(env) {
  const rows = await L.rest.get(env, 'settings', { select: 'key,value' }).catch(() => []);
  return normalizeSettings(rows);
}
function aiKnowledge(smap, veh, vehs, media) {
  const lines = ['BUSINESS FACTS (from settings)',
    `Company: ${smap.company_name || 'DM Motor Group'}`,
    `Official email: ${smap.email_sales || ''}`,
    `Hours: ${smap.hours || ''}`,
    `Address: ${smap.address_primary || ''}`,
    `Currency: ${smap.currency || ''}`,
    `Payment policy: ${smap.payment_info || 'Payments are made by bank transfer to our verified company account; our accounts team confirms every transfer by hand before the order is completed.'}`,
    'Reservation policy: a deposit applies against the purchase price; one vehicle may be held with a reservation; terms are confirmed in writing before any payment.',
    'Delivery policy: our logistics partners arrange worldwide delivery; timing and cost are confirmed in writing by our team before payment.',
    'Payment progress: completed purchases and payment statuses are tracked in the CRM and shown to the customer on their account dashboard (/account); our team keeps the full payment history on file.',
    `Dealership-corrected notes (admin approved): ${smap.ai_knowledge || ''}`,
  ];
  const mf = aiChat.mediaFacts(media);
  if (mf) lines.push(mf);
  lines.push(''); lines.push(aiChat.vehicleFacts(veh));
  if (veh && veh.slug) lines.push('Vehicle page: https://dmmotorgroup.com/vehicles/' + veh.slug);
  lines.push(''); lines.push(aiChat.inventorySnapshot(vehs));
  return lines.join('\n');
}

route('POST', '/api/ai/start', async ({ env, request }) => {
  const b = await readJson(request);
  let vehicle = null;
  const wid = b && b.vehicleId ? +b.vehicleId : 0;
  if (wid) {
    const vr = await L.rest.get(env, 'vehicles', { id: `eq.${wid}`, select: 'id,status' }).catch(() => []);
    if (vr && vr[0] && ['published', 'reserved'].includes(vr[0].status)) vehicle = vr[0];
  }
  const token = 'ai_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 12);
  const ref = aiGenRef();
  const conv = await L.rest.insert(env, 'ai_conversations', {
    reply_token: token,
    customer_email: '',
    customer_name: '',
    vehicle_id: vehicle ? vehicle.id : null,
    status: 'open',
    subject: ref,
    channel: 'web',
  }).catch(() => null);
  const id = conv && conv.id;
  await L.logActivity(env, 'customer', 'ai_session_started', (conv && conv.subject) || ref);
  return L.json({ sessionToken: token, sessionId: id || null, referenceId: conv && conv.subject ? conv.subject : ref });
});

route('POST', '/api/ai/chat', async ({ env, request, ip }) => {
  const b = await readJson(request);
  const token = String(b && b.sessionToken || '').trim();
  if (!token) throw L.err(400, 'sessionToken is required.');
  const msg = String(b && b.message || '').trim().slice(0, 4000);
  if (!msg) throw L.err(400, 'Please write a message.');
  const smap = await aiSmap(env);
  if (smap.ai_assistant_enabled === '0') throw L.err(409, 'AI customer service is not enabled.');
  const rows = await L.rest.get(env, 'ai_conversations', { reply_token: `eq.${token}`, select: '*' }).catch(() => []);
  let conv = rows && rows[0];
  if (!conv) {
    conv = await L.rest.insert(env, 'ai_conversations', {
      reply_token: token,
      customer_email: '',
      customer_name: '',
      vehicle_id: b && b.vehicleId ? +b.vehicleId : null,
      status: 'open',
      subject: aiGenRef(),
      channel: 'web',
    }).catch(() => null);
  }
  if (!conv) throw L.err(500, 'Unable to start session.');
  const sel = conv.id;
  const ref = conv.subject || aiGenRef();
  await L.rest.insert(env, 'ai_messages', { conversation_id: sel, direction: 'inbound', body_text: msg }).catch(() => {});
  const veh = conv.vehicle_id ? await aiCustomer.getVehicle(env, conv.vehicle_id) : null;
  const media = veh && veh.id ? await L.rest.get(env, 'media', { vehicle_id: `eq.${veh.id}`, select: 'type,url,caption', order: 'id.asc', limit: '6' }).catch(() => []) : [];
  const vehs = await L.rest.get(env, 'vehicles', { status: 'in.(published,reserved)', select: 'brand,model,year,price,currency,status', order: 'year.desc', limit: '30' }).catch(() => []);
  const knowledge = aiKnowledge(smap, veh, vehs, media);
  const history = await L.rest.get(env, 'ai_messages', { conversation_id: `eq.${sel}`, select: 'direction,body_text', order: 'created_at.asc,id.asc', limit: '24' }).catch(() => []);
  const cfg = await aiCustomer.loadConfig(env).catch(() => ({ settings: {}, public: {}, geminiKey: smap.ai_gemini_key || '' }));
  const out = await aiChat.aiChat({
    apiKey: cfg.geminiKey || smap.ai_gemini_key,
    model: smap.ai_model || smap.gemini_model,
    system: aiChat.systemPrompt(knowledge),
    messages: [{ role: 'user', text: `Conversation so far (oldest first):\n${(history || []).map((m) => `${m.direction === 'inbound' ? 'Customer' : 'AI'}: ${m.body_text}`).join('\n')}\n\nCustomer message: ${msg}` }],
  });
  const reply = String(out.reply || '').trim() || 'Thank you for your message — our team will reply to you by email shortly.';
  await L.rest.insert(env, 'ai_messages', { conversation_id: sel, direction: 'outbound', body_text: reply }).catch(() => {});
  if (out.escalate) {
    await L.rest.update(env, 'ai_conversations', { id: sel }, { status: 'open', escalated: true, human_takeover: true, last_direction: 'inbound', last_message_at: new Date().toISOString(), updated_at: new Date().toISOString() }, true).catch(() => {});
    /* some schemas spell the column human_requested instead of human_takeover */
    await L.rest.update(env, 'ai_conversations', { id: sel }, { human_requested: true, updated_at: new Date().toISOString() }, true).catch(() => {});
    await L.rest.insert(env, 'enquiries', {
      vehicle_id: conv.vehicle_id,
      name: String(b && b.name || '').trim(),
      email: String(b && b.email || '').trim(),
      type: 'ai_chat',
      message: `AI assistant session ${ref}: ${msg}`,
      status: 'new',
      ip,
    }).catch(() => {});
    await aiCustomer.alertAdmin(env, cfg, `AI customer enquiry — ${String(b && b.name || b.email || 'website visitor')}`,
      `Session ${ref}: "${msg.slice(0, 200)}". Review in Admin → AI Conversations.`).catch(() => {});
  }
  const msgs = await L.rest.get(env, 'ai_messages', { conversation_id: `eq.${sel}`, select: 'direction,body_text,created_at', order: 'created_at.asc' }).catch(() => []);
  return L.json({ sessionId: sel, reply, escalated: !!out.escalate, messages: (msgs || []).map((m) => ({ direction: aiDirUser(m.direction), body_text: m.body_text, created_at: m.created_at })) });
});

route('GET', '/api/ai/chat/:token', async ({ env, g }) => {
  const conv = (await L.rest.get(env, 'ai_conversations', { reply_token: `eq.${g.token}`, select: '*' }).catch(() => []))[0];
  if (!conv) return L.json({ error: 'Session not found.' }, 404);
  const msgs = await L.rest.get(env, 'ai_messages', { conversation_id: `eq.${conv.id}`, select: 'direction,body_text,created_at', order: 'created_at.asc' }).catch(() => []);
  return L.json({ session: { id: conv.id, sessionToken: conv.reply_token, status: conv.status, escalated: !!conv.escalated, humanRequested: !!(conv.human_takeover || conv.human_requested), referenceId: aiConvRef(conv) }, messages: (msgs || []).map((m) => ({ direction: aiDirUser(m.direction), body_text: m.body_text, created_at: m.created_at })) });
});

route('POST', '/api/ai/escalate', async ({ env, request }) => {
  const b = await readJson(request);
  const token = String(b && b.sessionToken || '').trim();
  if (!token) throw L.err(400, 'sessionToken is required.');
  const conv = (await L.rest.get(env, 'ai_conversations', { reply_token: `eq.${token}`, select: '*' }).catch(() => []))[0];
  if (!conv) throw L.err(404, 'Session not found.');
  if (!conv.escalated) {
    await L.rest.update(env, 'ai_conversations', { id: conv.id }, { status: 'open', escalated: true, human_takeover: true, updated_at: new Date().toISOString() }, true).catch(() => {});
    await L.rest.update(env, 'ai_conversations', { id: conv.id }, { human_requested: true, updated_at: new Date().toISOString() }, true).catch(() => {});
    const ref = aiConvRef(conv);
    await L.rest.insert(env, 'enquiries', {
      name: String(b && b.name || '').trim(),
      email: String(b && b.email || '').trim(),
      type: 'ai_chat',
      message: `AI assistant session ${ref}: customer requested a human representative.`,
      status: 'new',
    }).catch(() => {});
    const cfg = await aiCustomer.loadConfig(env).catch(() => ({ settings: {}, public: {} }));
    await aiCustomer.alertAdmin(env, cfg, `AI customer enquiry — ${String(b && b.name || b.email || 'website visitor')}`, `Session ${ref}: customer requested a human representative. Review in Admin → AI Conversations.`).catch(() => {});
  }
  const smap = await aiSmap(env);
  return L.json({ ok: true, escalated: true, sessionId: conv.id, referenceId: aiConvRef(conv), officialEmail: smap.email_sales || '' });
});

route('GET', '/api/ai/sessions', async ({ env, request, url }) => {
  await L.staff(env, request);
  const status = url.searchParams.get('status') || '';
  const want = status === 'active' ? 'open' : status;
  let rows = await L.rest.get(env, 'ai_conversations', { select: '*', order: 'updated_at.desc', limit: '200' }).catch(() => []);
  rows = (rows || []).filter((s) => !want || s.status === want);
  const ids = rows.map((r) => r.vehicle_id).filter(Boolean);
  const vrows = ids.length ? await L.rest.get(env, 'vehicles', { id: `in.(${ids.join(',')})`, select: 'id,brand,model,year' }).catch(() => []) : [];
  const vmap = new Map(vrows.map((v) => [v.id, v]));
  const counts = Object.fromEntries((await L.rest.get(env, 'ai_messages', { select: 'conversation_id', limit: '500' }).catch(() => []) || []).reduce((acc, m) => { acc[m.conversation_id] = (acc[m.conversation_id] || 0) + 1; return acc; }, {}));
  return L.json(rows.map((s) => ({ ...s, status: s.status === 'open' ? 'active' : s.status, vehicle: s.vehicle_id ? (vmap.get(s.vehicle_id) || null) : null, messageCount: counts[s.id] || 0 })));
});

route('GET', '/api/ai/sessions/:id', async ({ env, request, g }) => {
  await L.staff(env, request);
  const conv = (await L.rest.get(env, 'ai_conversations', { id: `eq.${g.id}`, select: '*' }).catch(() => []))[0];
  if (!conv) return L.json({ error: 'Not found' }, 404);
  const msgs = await L.rest.get(env, 'ai_messages', { conversation_id: `eq.${conv.id}`, select: 'id,direction,body_text,created_at,corrected_by', order: 'created_at.asc' }).catch(() => []);
  const veh = conv.vehicle_id ? await L.rest.get(env, 'vehicles', { id: `eq.${conv.vehicle_id}`, select: 'brand,model,year,slug,status' }).catch(() => []) : [];
  return L.json({ session: { ...conv, vehicle: veh[0] || null, referenceId: aiConvRef(conv) }, messages: (msgs || []).map((m) => ({ ...m, direction: aiDirUser(m.direction) })) });
});

route('PUT', '/api/ai/sessions/:id', async ({ env, request, g }) => {
  await L.staff(env, request);
  const b = await readJson(request);
  if (typeof b.status === 'string') {
    await L.rest.update(env, 'ai_conversations', { id: g.id }, { status: b.status }, true).catch(() => {});
  }
  if (typeof b.admin_note === 'string') {
    await L.rest.update(env, 'ai_conversations', { id: g.id }, { admin_note: b.admin_note.slice(0, 1000) }, true).catch(() => {});
  }
  return L.json({ ok: true });
});

route('PUT', '/api/ai/messages/:id', async ({ env, request, g }) => {
  const u = await L.staff(env, request);
  const b = await readJson(request);
  if (typeof b.body_text !== 'string' || !String(b.body_text).trim()) throw L.err(400, 'body_text is required.');
  const m = (await L.rest.get(env, 'ai_messages', { id: `eq.${+g.id}`, select: '*' }).catch(() => []))[0];
  if (!m) throw L.err(404, 'Not found.');
  await L.rest.update(env, 'ai_messages', { id: m.id }, { body_text: String(b.body_text).slice(0, 4000), corrected_by: (u && u.email) || '' }, true).catch(() => {});
  await L.logActivity(env, 'admin', 'ai_message_corrected', `Session message #${m.id} (${m.direction}) corrected`);
  return L.json({ ok: true });
});

route('GET', '/api/ai/settings', async ({ env, request }) => {
  await L.staff(env, request);
  const rows = await L.rest.get(env, 'settings', { key: 'like.ai_%', select: 'key,value' }).catch(() => []);
  return L.json(Object.fromEntries((rows || []).map((r) => [r.key, r.value])));
});

route('PUT', '/api/ai/settings', async ({ env, request }) => {
  await L.requireAuth(env, request, ['admin']);
  const b = await readJson(request);
  const patch = toDbSettingsPatch(b);
  if (!Object.keys(patch).length) return L.json({ ok: true });
  await L.rest.rpc(env, 'set_settings', { p: patch }).catch(() => {});
  await L.logActivity(env, 'admin', 'ai_settings_updated', Object.keys(patch).join(', '));
  return L.json({ ok: true });
});

/* --------------------------------------------------------- testimonials */
route('GET', '/api/testimonials', async ({ env }) => {
  const rows = await L.rest.get(env, 'testimonials',
    { select: 'id,name,location,rating,body,vehicle_label,created_at', status: 'eq.approved', order: 'id.desc' });
  return L.json(rows || []);
});

/* ========================================================== AUTHENTICATION */

async function fetchToken(env, email, password) {
  const r = await fetch(`${env.SUPABASE_URL}/auth/v1/token?grant_type=password`, {
    method: 'POST',
    headers: { apikey: env.SUPABASE_ANON_KEY, 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, password }),
  });
  const d = await r.json().catch(() => ({}));
  return { token: d.access_token || null, status: r.status };
}

route('POST', '/api/auth/register', async ({ env, request, ip, ctx }) => {
  if (!L.rateLimit(`reg:${ip}`, 8, 3600e3)) throw L.err(429, 'Too many attempts. Try again later.');
  const b = await readJson(request);
  const email = String(b.email || '').trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw L.err(400, 'Please enter a valid email address.');
  if (!b.name || String(b.name).trim().length < 2) throw L.err(400, 'Please enter your full name.');
  if (String(b.password || '').length < 8) throw L.err(400, 'Password must be at least 8 characters.');
  if (String(b.password || '').length > 72) throw L.err(400, 'Password must be at most 72 characters.');

  let created;
  try {
    created = await L.sb(env, '/auth/v1/admin/users', {
      method: 'POST',
      body: { email, password: String(b.password), email_confirm: true, user_metadata: { name: String(b.name).trim() } },
    });
  } catch (e) {
    if (/already|exists/i.test(String(e.message))) throw L.err(409, 'An account with this email already exists. Please sign in.');
    throw e;
  }
  if (!created || !created.id) throw L.err(400, 'Registration failed. Please try again.');

  const payload = await fetchToken(env, email, String(b.password));
  if (!payload.token) throw L.err(500, 'Account created, but sign-in failed. Please try again.');
  const profile = (await L.rest.get(env, 'profiles', { id: `eq.${created.id}`, select: '*' }))[0] || {};
  if (ctx) ctx.waitUntil(L.logActivity(env, email, 'customer_registered',
    profile.role === 'admin' ? `Owner bootstrap account: ${email} (admin)` : `Customer account: ${email}`));
  return L.json({
    token: payload.token,
    user: { id: created.id, email, name: String(b.name).trim(), phone: String(b.phone || '').trim(), role: profile.role || 'customer' },
  });
});

route('POST', '/api/auth/login', async ({ env, request, ip, ctx }) => {
  const payload = await L.loginPayload(env, request, ip);
  if (ctx) ctx.waitUntil(L.logActivity(env, payload.user.email, 'login', `Sign-in (${payload.user.role})`));
  return L.json(payload);
});

route('POST', '/api/auth/refresh', async ({ env, request }) => {
  const b = await readJson(request);
  const r = await L.refreshToken(env, b && b.refreshToken);
  return L.json({ token: r.token, refreshToken: r.refreshToken || '', user: r.user || null });
});

route('POST', '/api/auth/logout', () => L.json({ ok: true }));

/* ---------- Google Sign-In (Google Identity Services ID-token flow) ----------
 * The browser receives a Google ID token; this server verifies it with
 * Google (audience, issuer, expiry, verified email), then finds or creates
 * the Supabase account and mints a normal session. No client secret is
 * ever needed or exposed: the Client ID is public, verification happens
 * server-side against Google's tokeninfo endpoint. */
async function googleClientIdProd(env) {
  try {
    const rows = await L.rest.get(env, 'settings', { key: 'eq.google_client_id', select: 'value' }).catch(() => []);
    const raw = rows && rows[0] ? String(rows[0].value || '').trim() : '';
    if (raw) {
      try { const p = JSON.parse(raw); if (typeof p === 'string' && p.trim()) return p.trim(); } catch {}
      return raw.replace(/^"|"$/g, '');
    }
  } catch {}
  return String(env.GOOGLE_CLIENT_ID || '').trim();
}
async function verifyGoogleCredentialProd(env, credential, clientId) {
  const base = String(env.GOOGLE_TOKENINFO_URL || 'https://oauth2.googleapis.com/tokeninfo').replace(/\/+$/, '');
  const r = await fetch(`${base}?id_token=${encodeURIComponent(credential)}`).catch(() => null);
  if (!r || !r.ok) throw L.err(401, 'Google sign-in could not be verified. Please try again.');
  const info = await r.json().catch(() => ({}));
  if (!info || info.aud !== clientId) throw L.err(401, 'This Google credential was not issued for this website.');
  if (!['accounts.google.com', 'https://accounts.google.com'].includes(info.iss || '')) throw L.err(401, 'This Google credential is not valid.');
  if (!(Number(info.exp || 0) > Date.now() / 1000)) throw L.err(401, 'Google sign-in has expired. Please try again.');
  if (String(info.email_verified) !== 'true' && info.email_verified !== true) throw L.err(401, 'Google did not verify this email address.');
  const email = String(info.email || '').trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || !info.sub) throw L.err(401, 'Google sign-in did not return a valid email address.');
  return { sub: String(info.sub), email, name: String(info.name || '').trim().slice(0, 120), picture: String(info.picture || '').trim().slice(0, 500) };
}
async function supabaseSessionForEmail(env, email) {
  const gen = await L.sb(env, '/auth/v1/admin/generate_link', { method: 'POST', body: { type: 'magiclink', email } }).catch(() => null);
  const tokenHash = gen && (gen.hashed_token || (gen.properties && gen.properties.hashed_token));
  if (!tokenHash) throw Object.assign(L.err(502, 'Sign-in could not be completed. Please try again.'), { expose: true });
  const r = await fetch(`${env.SUPABASE_URL}/auth/v1/verify`, {
    method: 'POST',
    headers: { apikey: env.SUPABASE_ANON_KEY, 'Content-Type': 'application/json' },
    body: JSON.stringify({ token_hash: tokenHash, type: 'magiclink' }),
  }).catch(() => null);
  const d = r ? await r.json().catch(() => ({})) : {};
  if (!r || !r.ok || !d.access_token) throw Object.assign(L.err(502, 'Sign-in could not be completed. Please try again.'), { expose: true });
  return d;
}
route('GET', '/api/auth/google/config', async ({ env }) => {
  const clientId = await googleClientIdProd(env);
  return L.json({ enabled: !!clientId, clientId: clientId || '' });
});
route('POST', '/api/auth/google', async ({ env, request, ip, ctx }) => {
  if (!L.rateLimit(`google:${ip}`, 10, 15 * 60e3)) throw L.err(429, 'Too many sign-in attempts. Please wait 15 minutes.');
  const clientId = await googleClientIdProd(env);
  if (!clientId) throw Object.assign(L.err(503, 'Google sign-in is not configured on this website yet. Please use email and password.'), { expose: true });
  const b = await readJson(request);
  const credential = String(b.credential || '').trim();
  if (!credential) throw L.err(400, 'Missing Google credential.');
  const g = await verifyGoogleCredentialProd(env, credential, clientId);
  const existing = (await L.rest.get(env, 'profiles', { email: `eq.${g.email}`, select: 'id,name,email,phone,role' }).catch(() => [])) || [];
  let userId = existing[0] && existing[0].id;
  let isNew = false;
  if (!userId) {
    let created = null;
    try {
      created = await L.sb(env, '/auth/v1/admin/users', {
        method: 'POST',
        body: {
          email: g.email,
          password: `${crypto.randomUUID()}${crypto.randomUUID().replace(/-/g, '').slice(0, 20)}`,
          email_confirm: true,
          user_metadata: { name: g.name || g.email.split('@')[0], avatar_url: g.picture || '', google_sub: g.sub },
        },
      });
    } catch (e) {
      if (!/already|exists/i.test(String(e && e.message))) throw e;
    }
    if (created && created.id) {
      userId = created.id;
      isNew = true;
      await L.rest.insert(env, 'profiles', { id: userId, name: g.name || g.email.split('@')[0], email: g.email, phone: '', role: 'customer' }).catch(() => {});
    } else {
      const again = (await L.rest.get(env, 'profiles', { email: `eq.${g.email}`, select: 'id' }).catch(() => [])) || [];
      userId = again[0] && again[0].id;
      if (!userId) throw L.err(409, 'An account with this email already exists. Please sign in with your password.');
    }
  } else {
    /* keep Google name/avatar fresh on the auth record (best effort) */
    L.sb(env, `/auth/v1/admin/users/${userId}`, { method: 'PUT', body: { user_metadata: { name: g.name || undefined, avatar_url: g.picture || undefined, google_sub: g.sub } } }).catch(() => {});
  }
  const session = await supabaseSessionForEmail(env, g.email);
  const profile = (await L.rest.get(env, 'profiles', { id: `eq.${userId}`, select: '*' }).catch(() => []))[0] || {};
  if (ctx) ctx.waitUntil(L.logActivity(env, g.email, isNew ? 'customer_registered_google' : 'login_google', isNew ? `Google account created: ${g.email}` : `Google sign-in (${profile.role || 'customer'})`));
  if (isNew && ctx) ctx.waitUntil(L.sendNotification(env, userId, 'Welcome to DM Motor Group', 'Your account was created with Google. Save favourites, compare vehicles and track orders from your account.', '/'));
  return L.json({
    token: session.access_token,
    refreshToken: session.refresh_token || '',
    isNew,
    user: {
      id: userId, email: g.email,
      name: profile.name || g.name || g.email,
      phone: profile.phone || '',
      role: profile.role || 'customer',
      avatarUrl: g.picture || '',
    },
  });
});
route('PUT', '/api/admin/google/config', async ({ env, request, ctx }) => {
  const u = await L.requireAuth(env, request, ['admin']);
  const b = await readJson(request);
  const clientId = String(b.clientId || '').trim().slice(0, 300);
  if (clientId && !/^[a-z0-9-]+\.apps\.googleusercontent\.com$/i.test(clientId)) throw L.err(400, 'That does not look like a Google OAuth Client ID — it should end with .apps.googleusercontent.com.');
  await L.rest.rpc(env, 'set_settings', { p: { google_client_id: JSON.stringify(clientId) } });
  if (ctx) ctx.waitUntil(L.logActivity(env, u.email, 'google_config_updated', clientId ? 'Google Client ID saved' : 'Google Client ID cleared'));
  return L.json({ ok: true, enabled: !!clientId, clientId });
});
/* Google Programmable Search (optional, owner-configured): fetched
 * server-side with the API key — never exposed to the browser. */
route('GET', '/api/search/google', async ({ env, request, q }) => {
  const query = String(q('q') || '').trim().slice(0, 200);
  const smap = await getSettingsMap(env).catch(() => ({}));
  const cx = String(smap.google_cse_id || env.GOOGLE_CSE_ID || '').trim();
  const key = String(smap.google_cse_key || env.GOOGLE_CSE_KEY || '').trim();
  if (!query) return L.json({ enabled: !!(cx && key), results: [] });
  if (!cx || !key) return L.json({ enabled: false, results: [] });
  const apiBase = String(env.GOOGLE_CSE_API_BASE || 'https://www.googleapis.com/customsearch/v1').replace(/\/+$/, '');
  const r = await fetch(`${apiBase}?key=${encodeURIComponent(key)}&cx=${encodeURIComponent(cx)}&q=${encodeURIComponent(query)}&num=5`).catch(() => null);
  if (!r || !r.ok) return L.json({ enabled: true, results: [], error: 'Google search is temporarily unavailable. Please try again.' });
  const j = await r.json().catch(() => ({}));
  return L.json({ enabled: true, results: (j.items || []).map((it) => ({ title: String(it.title || ''), link: String(it.link || ''), snippet: String(it.snippet || '').slice(0, 300), displayLink: String(it.displayLink || '') })).filter((it) => it.link) });
});
route('PUT', '/api/admin/google/cse', async ({ env, request, ctx }) => {
  const u = await L.requireAuth(env, request, ['admin']);
  const b = await readJson(request);
  const patch = {};
  if (b.cseId !== undefined) patch.google_cse_id = JSON.stringify(String(b.cseId || '').trim().slice(0, 300));
  if (b.cseKey !== undefined && String(b.cseKey).trim()) patch.google_cse_key = JSON.stringify(String(b.cseKey).trim().slice(0, 300));
  if (Array.isArray(b.clear)) for (const k of b.clear) { if (k === 'cseId') patch.google_cse_id = JSON.stringify(''); if (k === 'cseKey') patch.google_cse_key = JSON.stringify(''); }
  if (Object.keys(patch).length) await L.rest.rpc(env, 'set_settings', { p: patch });
  if (ctx) ctx.waitUntil(L.logActivity(env, u.email, 'google_cse_updated', 'Google Programmable Search settings updated'));
  const smap = await getSettingsMap(env).catch(() => ({}));
  return L.json({ ok: true, enabled: !!(smap.google_cse_id && smap.google_cse_key) });
});

route('GET', '/api/auth/me', async ({ env, request }) => {
  const u = await L.authUser(env, request);
  if (!u) return L.json({ user: null, favourites: [], unread: 0 });
  const [favs, unread] = await Promise.all([
    L.rest.get(env, 'favourites', { select: 'vehicle_id', user_id: `eq.${u.id}`, order: 'created_at.desc' }),
    countOf(env, 'notifications', { user_id: `eq.${u.id}`, is_read: 'eq.false' }),
  ]);
  return L.json({
    user: u,
    favourites: (favs || []).map((f) => f.vehicle_id),
    unread,
  });
});

route('PUT', '/api/auth/profile', async ({ env, request }) => {
  const u = await L.requireAuth(env, request);
  const b = await readJson(request);
  const patch = {};
  if (b.name && String(b.name).trim().length >= 2) patch.name = String(b.name).trim();
  if (typeof b.phone === 'string') patch.phone = b.phone.trim();
  if (typeof b.address === 'string') patch.address = b.address.trim();
  if (Object.keys(patch).length) {
    await L.rest.update(env, 'profiles', { id: u.id }, patch, true);
    L.invalidateAuthCache(u.id); /* the next request must see the new profile */
  }
  if (b.password) {
    if (String(b.password).length < 8) throw L.err(400, 'New password must be at least 8 characters.');
    const grant = await fetchToken(env, u.email, String(b.currentPassword || ''));
    if (!grant.token) throw L.err(403, 'Current password is incorrect.');
    await L.sb(env, `/auth/v1/admin/users/${u.id}`, { method: 'PUT', body: { password: String(b.password) } });
    L.invalidateAuthCache(u.id);
  }
  const fresh = await L.authUser(env, request);
  return L.json({ ok: true, user: fresh || null });
});

/* recovery → Supabase sends the reset email (SMTP configured in Supabase) */
route('POST', '/api/auth/forgot', async ({ env, request, ip }) => {
  if (!L.rateLimit(`forgot:${ip}`, 6, 3600e3)) throw L.err(429, 'Too many attempts. Try again later.');
  const b = await readJson(request);
  const email = String(b.email || '').trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    return L.json({ ok: true, message: 'If that email is registered, a secure reset link has been sent.' });
  }
  const redirectTo = `${String(env.SITE_URL || '').replace(/\/+$/, '')}/account?mode=reset`;
  try {
    const r = await fetch(`${env.SUPABASE_URL}/auth/v1/recover`, {
      method: 'POST',
      headers: { apikey: env.SUPABASE_ANON_KEY, 'Content-Type': 'application/json' },
      body: JSON.stringify({ email, redirect_to: redirectTo }),
    });
    if (!r.ok) console.error('reset email unavailable:', (await r.text()).slice(0, 300));
  } catch {}
  return L.json({ ok: true, message: 'If that email is registered, a secure reset link has been sent.' });
});

/* recovery link carries access_token → set a new password */
route('POST', '/api/auth/reset', async ({ env, request }) => {
  const b = await readJson(request);
  const token = String(b.token || '');
  if (!token) throw L.err(400, 'This recovery link is invalid or expired.');
  if (String(b.password || '').length < 8) throw L.err(400, 'Password must be at least 8 characters.');
  if (String(b.password || '').length > 72) throw L.err(400, 'Password must be at most 72 characters.');
  const me = await fetch(`${env.SUPABASE_URL}/auth/v1/user`, {
    headers: { apikey: env.SUPABASE_ANON_KEY, Authorization: `Bearer ${token}` },
  });
  if (!me.ok) throw L.err(400, 'This recovery link is invalid or expired.');
  const u = await me.json();
  await L.sb(env, `/auth/v1/admin/users/${u.id}`, { method: 'PUT', body: { password: String(b.password) } });
  return L.json({ ok: true, message: 'Password updated. You can now sign in.' });
});

/* =========================================================== CUSTOMER API */

route('GET', '/api/favourites', async ({ env, request }) => {
  const u = await L.requireAuth(env, request);
  const favs = await L.rest.get(env, 'favourites', { select: 'vehicle_id', user_id: `eq.${u.id}`, order: 'created_at.desc' });
  const ids = (favs || []).map((f) => f.vehicle_id);
  if (!ids.length) return L.json([]);
  const rows = await L.rest.get(env, 'vehicles', { select: '*', id: `in.(${ids.join(',')})` });
  const md = await L.mediaFor(env, ids);
  return L.json((rows || []).map((v) => L.vehicleOut(v, md.get(v.id) || [])));
});

route('POST', '/api/favourites', async ({ env, request }) => {
  const u = await L.requireAuth(env, request);
  const b = await readJson(request);
  const vr = await L.rest.get(env, 'vehicles', { id: `eq.${+b.vehicleId || 0}`, select: 'id' });
  if (!vr || !vr.length) throw L.err(404, 'Vehicle not found.');
  try { await L.rest.insert(env, 'favourites', { user_id: u.id, vehicle_id: +b.vehicleId }); } catch {}
  return L.json({ ok: true, favourited: true });
});

route('DELETE', '/api/favourites/:vehicleId', async ({ env, request, g }) => {
  const u = await L.requireAuth(env, request);
  await L.rest.del(env, 'favourites', { user_id: `eq.${u.id}`, vehicle_id: `eq.${+g.vehicleId || 0}` });
  return L.json({ ok: true, favourited: false });
});

route('GET', '/api/notifications', async ({ env, request }) => {
  const u = await L.requireAuth(env, request);
  const [rows, unread] = await Promise.all([
    L.rest.get(env, 'notifications', { select: '*', user_id: `eq.${u.id}`, order: 'id.desc', limit: '50' }),
    countOf(env, 'notifications', { user_id: `eq.${u.id}`, is_read: 'eq.false' }),
  ]);
  return L.json({ items: (rows || []).map((n) => ({ ...n, is_read: n.is_read ? 1 : 0 })), unread });
});

route('POST', '/api/notifications/read', async ({ env, request, ctx }) => {
  const u = await L.requireAuth(env, request);
  const b = await readJson(request);
  if (b.all) await L.rest.update(env, 'notifications', { user_id: u.id, is_read: 'eq.false' }, { is_read: true }, true);
  else if (Array.isArray(b.ids) && b.ids.length) {
    await L.rest.update(env, 'notifications', { user_id: u.id, id: `in.(${b.ids.join(',')})` }, { is_read: true }, true);
  }
  return L.json({ ok: true });
});

route('GET', '/api/my/enquiries', async ({ env, request }) => {
  const u = await L.requireAuth(env, request);
  const rows = await L.rest.get(env, 'enquiries', {
    select: '*,vehicles(slug,brand,model,year)', user_id: `eq.${u.id}`, order: 'id.desc', limit: '300',
  });
  return L.json((rows || []).map((e) => ({
    ...e,
    vehicleTitle: e.vehicles ? `${e.vehicles.brand} ${e.vehicles.model} ${e.vehicles.year}` : 'General enquiry',
    vehicleSlug: (e.vehicles && e.vehicles.slug) || '',
  })));
});

/* reservations — real orders table, inventory linkage, admin pipeline */
route('POST', '/api/orders', async ({ env, request, ctx }) => {
  const u = await L.requireAuth(env, request);
  const b = await readJson(request);
  const type = b.type === 'purchase' ? 'purchase' : 'reservation';
  const v = await checkoutVehicle(env, b, { requirePrice: false });
  if (!['published', 'reserved'].includes(v.status)) throw L.err(409, 'This vehicle is not available for orders.');
  const saved = await L.rest.insert(env, 'orders', {
    vehicle_id: v.id, user_id: u.id, type,
    amount: v.price, currency: v.currency,
    notes: String(b.notes || '').slice(0, 2000),
  });
  if (ctx) {
    ctx.waitUntil(L.logActivity(env, u.email, 'order_requested', `${type}: ${v.brand} ${v.model} (#${v.id})`));
    ctx.waitUntil(L.sendNotification(
      env, u.id, 'Reservation request received',
      `Thanks ${u.name} — your ${type} request for the ${v.brand} ${v.model} has been received. Our team will email you with the next steps and the reservation agreement.`,
      '/vehicles/' + v.slug));
  }
  return L.json({ ok: true, id: saved && saved.id, message: 'Thank you — your request has been received. Our team will email you with the next steps.' });
});

route('GET', '/api/my/orders', async ({ env, request }) => {
  const u = await L.requireAuth(env, request);
  const rows = await L.rest.get(env, 'orders', {
    select: '*,vehicles(slug,brand,model,year)', user_id: `eq.${u.id}`, order: 'id.desc', limit: '100',
  });
  return L.json((rows || []).map((o) => orderOut(o)));
});

/* ---------------------------------------------------------------- orders
   An order is a purchase or a reservation. The order row carries the
   lifecycle in its notes so that no database migration is required. */
function orderNotes(row) {
  try { return JSON.parse(row.notes || '{}'); } catch { return {}; }
}
/* Derive the honest current stage when staff have not set one explicitly.
 * An explicit stage (n.order.stage) is only ever written by the guarded
 * stage endpoint; otherwise the stage follows the real payment status —
 * an order awaiting payment must never display "payment confirmed". */
function deriveOrderStage(o, n) {
  const pay = (n && n.payment) || null;
  const explicit = n && n.order && n.order.stage;
  if (explicit && ORDER_STAGES.some((s) => s.key === explicit)) return explicit;
  if (pay) {
    if (pay.status === 'confirmed') return 'payment_confirmed';
    if (pay.status === 'payment_submitted' || pay.status === 'under_verification') return 'payment_awaiting';
    if (pay.status === 'rejected' || pay.status === 'refunded') return 'invoice_issued';
    return 'invoice_issued';
  }
  return o.status === 'completed' ? 'delivered' : 'enquiry_received';
}
function orderTracking(o, n, stage) {
  const idx = stageIndex(stage);
  const hist = {};
  for (const h of ((n && n.order && n.order.history) || [])) if (h && h.key && !hist[h.key]) hist[h.key] = h.at || '';
  const pay = (n && n.payment) || {};
  if (!hist.enquiry_received && o.created_at) hist.enquiry_received = o.created_at;
  if (!hist.payment_confirmed && pay.status === 'confirmed' && pay.reviewedAt) hist.payment_confirmed = pay.reviewedAt;
  return ORDER_STAGES.map((s, i) => ({
    key: s.key, label: s.label,
    state: i < idx ? 'done' : i === idx ? 'current' : 'todo',
    at: hist[s.key] || '',
  }));
}
function orderOut(o) {
  const n = orderNotes(o);
  const pay = n.payment || null;
  const res = n.reservation || null;
  const stage = deriveOrderStage(o, n);
  return {
    id: o.id, type: o.type, status: o.status,
    amount: Number(o.amount || 0), currency: o.currency, createdAt: o.created_at,
    vehicleTitle: o.vehicles ? `${o.vehicles.brand} ${o.vehicles.model} ${o.vehicles.year}` : '',
    vehicleSlug: o.vehicles ? o.vehicles.slug : '',
    stage, stageLabel: stageByKey(stage).label, stageIndex: stageIndex(stage),
    tracking: orderTracking(o, n, stage),
    stageUpdatedAt: (n.order && n.order.stageUpdatedAt) || '',
    reference: pay ? (pay.reference || '') : ((n.reservation && n.reservation.reference) || ''),
    paymentMethod: pay ? (pay.method || 'bank_transfer') : (n.reservation ? 'reservation' : ''),
    transactionReference: pay ? (pay.txRef || pay.flwRef || pay.transactionReference || '') : '',
    customer: pay ? (pay.customer || {}) : ((n.reservation && n.reservation.customer) || {}),
    delivery: pay ? (pay.customer || {}) : {},
    reviewedBy: pay ? (pay.reviewedBy || '') : '',
    reviewedAt: pay ? (pay.reviewedAt || '') : '',
    payment: pay ? { reference: pay.reference, status: pay.status, statusLabel: pay.statusLabel, bankName: pay.bankName, accountNumber: pay.accountNumber, submittedAt: pay.submittedAt, hasReceipt: !!pay.receiptPath } : null,
    reservation: res ? { stage: res.stage, stageLabel: reservationStageByKey(res.stage).label, deposit: res.deposit, reference: res.reference, terms: res.terms } : null,
  };
}

/* A buyer asks to reserve a vehicle. Only one live reservation may exist. */
route('POST', '/api/reservations', async ({ env, request, ctx }) => {
  const b = await readJson(request);
  const v = await checkoutVehicle(env, b, { requirePrice: false });
  const vehicleId = v.id;
  if (v.status === 'sold') throw L.err(409, 'That vehicle has already been sold.');
  const name = String(b.name || '').trim().slice(0, 120);
  const email = String(b.email || '').trim().slice(0, 160).toLowerCase();
  if (!name || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) {
    throw L.err(400, 'Please give your name and a valid email address so we can send the reservation terms.');
  }
  /* one live reservation per vehicle */
  const existing = await L.rest.get(env, 'orders', { vehicle_id: `eq.${vehicleId}`, type: 'eq.reservation', select: 'id,notes,status' }).catch(() => []);
  for (const o of existing || []) {
    const n = orderNotes(o);
    const st = (n.reservation && n.reservation.stage) || 'requested';
    if (!['declined', 'cancelled', 'completed'].includes(st) && o.status !== 'cancelled') {
      throw L.err(409, 'This vehicle already has a live reservation. Please contact us and we will let you know if it becomes free.');
    }
  }
  const depositPct = Number((await L.rest.get(env, 'settings', { key: 'policy_deposit_percent', select: 'value' }).catch(() => []))[0]?.value || 10);
  const deposit = b.deposit != null && b.deposit !== '' ? Number(b.deposit) : Math.round(Number(v.price || 0) * (depositPct / 100));
  const reference = 'RES-' + new Date().toISOString().slice(0, 10).replace(/-/g, '') + '-' + Math.random().toString(36).slice(2, 8).toUpperCase();
  const notes = JSON.stringify({
    reservation: {
      stage: 'requested', reference, deposit: Number.isFinite(deposit) ? deposit : 0,
      currency: v.currency || 'USD', customer: { name, email, phone: String(b.phone || '').slice(0, 60) },
      message: String(b.message || '').slice(0, 1000),
      terms: RESERVATION_TERMS, createdAt: new Date().toISOString(),
    },
  });
  const saved = await L.rest.insert(env, 'orders', {
    vehicle_id: v.id, user_id: null, type: 'reservation',
    amount: Number.isFinite(deposit) ? deposit : 0, currency: v.currency || 'USD',
    status: 'new', notes,
  });
  /* the enquiry pipeline shows it too, so nobody is missed */
  const enq = await L.rest.insert(env, 'enquiries', {
    vehicle_id: v.id, type: 'reservation', name, email, phone: String(b.phone || '').slice(0, 60),
    message: `Reservation request (reference ${reference}) for the ${v.brand} ${v.model} ${v.year}.${b.message ? ' ' + String(b.message).slice(0, 800) : ''}`,
    status: 'new',
  }).catch(() => null);
  if (enq && enq.id) {
    const n2 = orderNotes(saved);
    n2.reservation.enquiryId = enq.id;
    await L.rest.update(env, 'orders', { id: saved.id }, { notes: JSON.stringify(n2) }, true);
  }
  if (ctx) {
    ctx.waitUntil(L.logActivity(env, 'customer', 'reservation_requested', `${reference} - ${v.brand} ${v.model}`));
    ctx.waitUntil(paymentEmail(env, email,
      `Your reservation request for the ${v.brand} ${v.model}`,
      `Dear ${name},\n\nThank you. We have received your reservation request for the ${v.brand} ${v.model} ${v.year}.\n\n`
      + `Your reservation reference is ${reference}.\n`
      + (Number.isFinite(deposit) && deposit > 0 ? `The reservation deposit is ${v.currency} ${deposit.toLocaleString()}.\n` : '')
      + `Reservation terms:\n${RESERVATION_TERMS.map((t, i) => `${i + 1}. ${t}`).join('\n')}\n\n`
      + `We will send the reservation agreement and the payment instructions for the deposit. `
      + `A vehicle can hold only one live reservation at a time.\n\nKind regards,\nDM Motor Group`));
  }
  return L.json({
    ok: true, id: saved.id, reference, deposit, currency: v.currency || 'USD',
    terms: RESERVATION_TERMS,
    message: 'Your reservation request has been received. We will send the reservation agreement and deposit instructions.',
  });
});

/* Public status lookup for a reservation reference. */
route('GET', '/api/reservations/track', async ({ env, request, q, ip }) => {
  const reference = String(q('reference') || '').trim().toUpperCase();
  if (!/^RES-\d{8}-[A-Z0-9]{4,10}$/.test(reference)) throw L.err(400, 'That does not look like a reservation reference.');
  if (!L.rateLimit(`restrack:${ip || 'x'}:${reference}`, 20, 10 * 60e3)) throw L.err(429, 'Too many lookups. Please wait a few minutes.');
  const rows = await L.rest.get(env, 'orders', { type: 'eq.reservation', select: '*' }).catch(() => []);
  const row = (rows || []).find((r) => { const n = orderNotes(r); return n.reservation && n.reservation.reference === reference; });
  if (!row) throw L.err(404, 'We could not find a reservation with that reference.');
  const n = orderNotes(row);
  const st = reservationStageByKey(n.reservation && n.reservation.stage);
  return L.json({ ok: true, reference, stage: st.key, stageLabel: st.label, createdAt: row.created_at });
});

/* Customer order / reservation list for the account page. */
route('GET', '/api/my/reservations', async ({ env, request }) => {
  const u = await L.requireAuth(env, request);
  const rows = await L.rest.get(env, 'orders', {
    type: 'eq.reservation', select: '*,vehicles(slug,brand,model,year)', user_id: `eq.${u.id}`, order: 'id.desc', limit: '50',
  }).catch(() => []);
  return L.json((rows || []).map((o) => orderOut(o)));
});

/* ---------------- admin: reservations, orders and stage control --------- */
route('GET', '/api/admin/reservations', async ({ env, request }) => {
  await L.staff(env, request);
  const rows = await L.rest.get(env, 'orders', {
    type: 'eq.reservation', select: '*,vehicles(slug,brand,model,year,status)', order: 'id.desc', limit: '200',
  }).catch(() => []);
  const items = (rows || []).map((o) => {
    const n = orderNotes(o);
    return {
      id: o.id, createdAt: o.created_at, amount: Number(o.amount || 0), currency: o.currency,
      vehicle: o.vehicles ? `${o.vehicles.brand} ${o.vehicles.model} ${o.vehicles.year}` : '',
      vehicleId: o.vehicle_id, vehicleStatus: o.vehicles ? o.vehicles.status : '',
      vehicleSlug: o.vehicles ? o.vehicles.slug : '',
      reservation: n.reservation || null,
      stage: (n.reservation && n.reservation.stage) || 'requested',
      stageLabel: reservationStageByKey((n.reservation && n.reservation.stage) || 'requested').label,
    };
  });
  return L.json({ items, stages: RESERVATION_STAGES });
});

route('PUT', '/api/admin/reservations/:id', async ({ env, request, g, ctx }) => {
  const u = await L.writeStaff(env, request);
  const b = await readJson(request);
  const rows = await L.rest.get(env, 'orders', { id: `eq.${+g.id || 0}`, type: 'eq.reservation', select: '*' }).catch(() => []);
  const row = (rows || [])[0];
  if (!row) throw L.err(404, 'Reservation not found.');
  const n = orderNotes(row);
  const res = n.reservation || {};
  const action = String(b.action || '');
  const stage = RESERVATION_STAGES.some((s) => s.key === action) ? action : (RESERVATION_STAGES.some((s) => s.key === b.stage) ? b.stage : res.stage || 'requested');
  n.reservation = { ...res, stage, stageUpdatedAt: new Date().toISOString(), staffNote: String(b.note || '').slice(0, 1000) };
  const status = stage === 'declined' || stage === 'cancelled' ? 'cancelled' : stage === 'completed' ? 'completed' : stage === 'deposit_paid' ? 'deposit_paid' : 'new';
  await L.rest.update(env, 'orders', { id: row.id }, { status, notes: JSON.stringify(n) }, true);
  /* a confirmed reservation holds the vehicle */
  if (stage === 'confirmed' || stage === 'deposit_paid') {
    await L.rest.update(env, 'vehicles', { id: row.vehicle_id }, { status: 'reserved', updated_at: new Date().toISOString() }, true).catch(() => {});
  }
  if (stage === 'declined' || stage === 'cancelled') {
    const cur = await L.rest.get(env, 'vehicles', { id: `eq.${row.vehicle_id}`, select: 'status' }).catch(() => []);
    if (cur && cur[0] && cur[0].status === 'reserved') {
      await L.rest.update(env, 'vehicles', { id: row.vehicle_id }, { status: 'published', updated_at: new Date().toISOString() }, true).catch(() => {});
    }
  }
  if (ctx) {
    ctx.waitUntil(L.logActivity(env, u.email, 'reservation_updated', `${res.reference || ('#' + row.id)} -> ${stage}`));
    const customer = res.customer || {};
    if (customer.email) {
      ctx.waitUntil(paymentEmail(env, customer.email,
        `Reservation update - ${res.reference || ''}`,
        `Dear ${customer.name || 'customer'},\n\nYour reservation ${res.reference || ''} is now: ${reservationStageByKey(stage).label}.\n`
        + (b.note ? String(b.note) + '\n' : '')
        + `Kind regards,\nDM Motor Group`));
    }
  }
  return L.json({ ok: true, stage, stageLabel: reservationStageByKey(stage).label });
});

/* Advance an order through the ten delivery stages. */
route('PUT', '/api/admin/orders/:id/stage', async ({ env, request, g, ctx }) => {
  const u = await L.writeStaff(env, request);
  const b = await readJson(request);
  const rows = await L.rest.get(env, 'orders', { id: `eq.${+g.id || 0}`, select: '*' }).catch(() => []);
  const row = (rows || [])[0];
  if (!row) throw L.err(404, 'Order not found.');
  const key = String(b.stage || '');
  if (!ORDER_STAGES.some((s) => s.key === key)) throw L.err(400, 'Unknown order stage.');
  const n = orderNotes(row);
  /* honesty guards: stages never move backwards, and nothing past payment
   * may be claimed until the payment itself is confirmed */
  const currentStage = deriveOrderStage(row, n);
  if (stageIndex(key) < stageIndex(currentStage)) throw L.err(409, `This order is already at “${stageByKey(currentStage).label}” — stages cannot move backwards.`);
  const payNow = n.payment || {};
  if (stageIndex(key) >= stageIndex('payment_confirmed') && payNow.status !== 'confirmed') {
    throw L.err(409, 'The payment has not been verified yet, so the order cannot move to “Payment confirmed” or beyond. Verify the payment in Payments first.');
  }
  const history = Array.isArray(n.order && n.order.history) ? n.order.history : [];
  if (key !== currentStage) history.push({ key, at: new Date().toISOString(), by: u.email });
  n.order = { ...(n.order || {}), stage: key, stageUpdatedAt: new Date().toISOString(), staffNote: String(b.note || '').slice(0, 1000), history: history.slice(-30) };
  const status = key === 'delivered' ? 'completed' : key === 'payment_confirmed' ? 'deposit_paid' : 'in_progress';
  await L.rest.update(env, 'orders', { id: row.id }, { status, notes: JSON.stringify(n) }, true);
  if (ctx) {
    ctx.waitUntil(L.logActivity(env, u.email, 'order_stage_changed', `order #${row.id} -> ${key}`));
    if (row.user_id) {
      ctx.waitUntil(L.sendNotification(env, row.user_id, 'Order update: ' + stageByKey(key).label, stageByKey(key).customer, '/account'));
    }
    const n2 = orderNotes(row);
    if (n2.payment && n2.payment.customer && n2.payment.customer.email) {
      ctx.waitUntil(paymentEmail(env, n2.payment.customer.email,
        `Your order update - ${stageByKey(key).label}`,
        `Dear ${n2.payment.customer.name || 'customer'},\n\n${stageByKey(key).customer}\n`
        + (b.note ? String(b.note) + '\n' : '')
        + `Reference: ${n2.payment.reference || ''}\n\nKind regards,\nDM Motor Group`));
    }
  }
  return L.json({ ok: true, stage: key, stageLabel: stageByKey(key).label });
});

/* ---------------- invoices and receipts (PDF) --------------------------- */
function invoiceLines(o, n, kind) {
  const pay = n.payment || null;
  const res = n.reservation || null;
  const vehicle = o.vehicles ? `${o.vehicles.brand} ${o.vehicles.model} ${o.vehicles.year}` : 'Vehicle';
  const lines = [];
  lines.push({ text: 'VEHICLE', size: 10, bold: true, gap: 16 });
  lines.push(vehicle);
  if (o.vehicles && o.vehicles.slug) lines.push(`Reference: /vehicles/${o.vehicles.slug}`);
  lines.push({ text: '', gap: 8 });
  lines.push({ text: 'CUSTOMER', size: 10, bold: true, gap: 16 });
  const c = (pay && pay.customer) || (res && res.customer) || {};
  lines.push(c.name || 'Customer');
  if (c.email) lines.push(c.email);
  if (c.phone) lines.push(c.phone);
  lines.push({ text: '', gap: 8 });
  lines.push({ text: 'TRANSACTION', size: 10, bold: true, gap: 16 });
  lines.push(`Transaction reference: ${(pay && pay.reference) || (res && res.reference) || ('#' + o.id)}`);
  lines.push(`Payment method: ${(pay && pay.method === 'manual_bank_transfer') ? 'Manual bank transfer' : (o.type === 'reservation' ? 'Reservation deposit' : 'Order')}`);
  lines.push(`Status: ${(pay && pay.statusLabel) || (res && reservationStageByKey(res.stage).label) || o.status}`);
  lines.push(`Date: ${String(o.created_at || '').slice(0, 10)}`);
  if (res && res.deposit) lines.push(`Deposit agreed: ${o.currency} ${Number(res.deposit).toLocaleString()}`);
  if (pay && pay.bankName) {
    lines.push({ text: '', gap: 6 });
    lines.push(`Bank account used: ${pay.bankName}`);
    lines.push(`Account name: ${pay.accountName || ''}`);
    lines.push(`Account number: ${pay.accountNumber || ''}`);
  }
  lines.push({ text: '', gap: 10 });
  lines.push({ text: 'AMOUNTS', size: 10, bold: true, gap: 16 });
  lines.push(`Total payable: ${o.currency} ${Number(o.amount || 0).toLocaleString()}`);
  if (pay && pay.paidAmount && Number(pay.paidAmount) !== Number(o.amount)) {
    lines.push(`Amount received: ${o.currency} ${Number(pay.paidAmount).toLocaleString()}`);
  }
  if (pay && pay.reviewNote) lines.push(`Verification note: ${pay.reviewNote}`);
  lines.push({ text: '', gap: 8 });
  lines.push(kind === 'receipt'
    ? 'This receipt confirms that the payment above was verified in the company bank account by a member of staff.'
    : 'This invoice is issued for the vehicle named above. Payment is due within the agreed period.');
  lines.push('This document was generated automatically by DM Motor Group.');
  return lines;
}

route('GET', '/api/my/orders/:id/invoice.pdf', async ({ env, request, g }) => {
  const u = await L.requireAuth(env, request);
  const rows = await L.rest.get(env, 'orders', { id: `eq.${+g.id || 0}`, select: '*,vehicles(slug,brand,model,year)', user_id: `eq.${u.id}` });
  const o = (rows || [])[0];
  if (!o) throw L.err(404, 'Order not found.');
  const n = orderNotes(o);
  const pay = n.payment || null;
  const kind = pay && pay.status === 'confirmed' ? 'receipt' : 'invoice';
  const company = {
    name: 'DM Motor Group',
    address: 'Address as shown on the website - confirm in Admin > Settings > Legal & policies',
    contact: 'sales@dmmotorgroup.com',
  };
  const num = invoiceNumber(kind === 'receipt' ? 'RCPT' : 'INV', o.id);
  const bytes = buildPdf({
    title: kind === 'receipt' ? 'Payment receipt' : 'Invoice',
    subtitle: `${kind === 'receipt' ? 'Receipt' : 'Invoice'} number ${num}`,
    company,
    meta: { 'Invoice number': num, 'Order reference': '#' + o.id },
    lines: invoiceLines(o, n, kind),
  });
  return new Response(bytes, {
    headers: {
      'content-type': 'application/pdf',
      'content-disposition': `inline; filename="${kind}-${num}.pdf"`,
      'cache-control': 'no-store',
    },
  });
});

route('GET', '/api/admin/orders/:id/invoice.pdf', async ({ env, request, g }) => {
  await L.staff(env, request);
  const rows = await L.rest.get(env, 'orders', { id: `eq.${+g.id || 0}`, select: '*,vehicles(slug,brand,model,year)' });
  const o = (rows || [])[0];
  if (!o) throw L.err(404, 'Order not found.');
  const n = orderNotes(o);
  const pay = n.payment || null;
  const kind = pay && pay.status === 'confirmed' ? 'receipt' : 'invoice';
  const company = {
    name: 'DM Motor Group',
    address: 'Address as shown on the website - confirm in Admin > Settings > Legal & policies',
    contact: 'sales@dmmotorgroup.com',
  };
  const num = invoiceNumber(kind === 'receipt' ? 'RCPT' : 'INV', o.id);
  const bytes = buildPdf({
    title: kind === 'receipt' ? 'Payment receipt' : 'Invoice',
    subtitle: `${kind === 'receipt' ? 'Receipt' : 'Invoice'} number ${num}`,
    company,
    meta: { 'Invoice number': num, 'Order reference': '#' + o.id },
    lines: invoiceLines(o, n, kind),
  });
  return new Response(bytes, {
    headers: { 'content-type': 'application/pdf', 'content-disposition': `inline; filename="${kind}-${num}.pdf"`, 'cache-control': 'no-store' },
  });
});

/* =============================================================== ADMIN API */

const withMedia = async (env, rows) => {
  const md = await L.mediaFor(env, rows.map((v) => v.id));
  return rows.map((v) => L.vehicleOut(v, md.get(v.id) || []));
};

route('GET', '/api/admin/stats', async ({ env, request }) => {
  await L.staff(env, request);
  return L.json(await L.rest.rpc(env, 'admin_counts'));
});

/* ---------------- vehicles CRUD ---------------- */
route('GET', '/api/admin/vehicles', async ({ env, request, q }) => {
  await L.staff(env, request);
  const filters = {};
  if (q('status')) filters.status = `eq.${imp(q('status'))}`;
  if (q('q')) filters.or = `(brand.ilike."%${imp(q('q'))}%",model.ilike."%${imp(q('q'))}%",vin.ilike."%${imp(q('q'))}%")`;
  /* No arbitrary display cap: walk every page of the exact result set. The
   * 100-row chunk is only a transport page size, not a limit on what the
   * administrator can see. */
  const total = await L.rest.count(env, 'vehicles', filters);
  const rows = [];
  const CHUNK = 100;
  for (let offset = 0; offset < total || (offset === 0 && total === 0); offset += CHUNK) {
    const part = await L.rest.get(env, 'vehicles', {
      ...filters, select: '*', order: 'updated_at.desc,id.desc',
      limit: String(CHUNK), offset: String(offset),
    }).catch(() => []);
    rows.push(...(part || []));
    if (!part || part.length < CHUNK) break;
  }
  return L.json(await withMedia(env, rows));
});

route('POST', '/api/admin/vehicles', async ({ env, request, ctx }) => {
  const u = await L.writeStaff(env, request);
  const b = await readJson(request);
  if (!b.brand || !b.model) throw L.err(400, 'Brand and model are required.');
  const slug = await uniqueSlug(env, b);
  const row = await L.rest.insert(env, 'vehicles', {
    slug,
    status: L.VEHICLE_STATUSES.includes(b.status) ? b.status : 'draft',
    brand: String(b.brand).trim(),
    model: String(b.model).trim(),
    year: +b.year || 2000,
    price: +b.price || 0,
    currency: String(b.currency || 'USD').slice(0, 4),
    mileage: +b.mileage || 0,
    engine: String(b.engine || ''), transmission: String(b.transmission || ''),
    fuel: String(b.fuel || ''), body_type: String(b.bodyType || ''),
    exterior_color: String(b.exteriorColor || ''), interior_color: String(b.interiorColor || ''),
    vin: String(b.vin || '').toUpperCase().trim(),
    condition: String(b.condition || 'Used'),
    registration: String(b.registration || ''),
    location: String(b.location || ''),
    description: String(b.description || ''),
    features: Array.isArray(b.features) ? b.features : [],
    safety_features: Array.isArray(b.safetyFeatures) ? b.safetyFeatures : [],
    ownership_info: String(b.ownershipInfo || ''),
    inspection_status: ['none', 'dealership_inspected', 'third_party_inspected'].includes(b.inspectionStatus) ? b.inspectionStatus : 'none',
    inspection_report: String(b.inspectionReport || ''),
    category: String(b.category || 'sedan'),
    is_featured: !!b.isFeatured,
    market_value_estimate: b.marketValueEstimate != null && Number.isFinite(Number(b.marketValueEstimate)) && Number(b.marketValueEstimate) > 0 ? Math.round(Number(b.marketValueEstimate)) : null,
  });
  /* specification sheet + demonstration flag/chassis/country extras */
  if ((b.spec && typeof b.spec === 'object' && Object.keys(b.spec).length) || b.isDemo !== undefined || b.chassisNumber !== undefined || b.countryOfOrigin !== undefined) {
    const merged = L.cleanSpec(b.spec || {});
    if (b.isDemo) merged.isDemo = 'true';
    if (b.chassisNumber) merged.chassisNumber = String(b.chassisNumber).trim().slice(0, 4000);
    if (b.countryOfOrigin) merged.countryOfOrigin = String(b.countryOfOrigin).trim().slice(0, 4000);
    if (Object.keys(merged).length) {
      await L.rest.update(env, 'vehicles', { id: row.id }, { inspection_report: L.serialiseInspection(merged, String(b.inspectionReport || '')) }, true);
    }
  }
  if (ctx) ctx.waitUntil(L.logActivity(env, u.email, 'vehicle_created', `${b.brand} ${b.model} ${b.year} (#${row.id})`));
  return L.json({ ok: true, id: row.id, slug: row.slug });
});

/* POST /api/admin/vehicles/ai-fill — AI reads uploaded photos/video and
 * returns structured form values for the editor. Individual-vehicle facts
 * (VIN, mileage, registration) are filled ONLY when actually readable in
 * the media; factory specifications of an identified model may be filled
 * but are listed in `verify` for the administrator to confirm. */
route('POST', '/api/admin/vehicles/ai-fill', async ({ env, request }) => {
  await L.writeStaff(env, request);
  if (+(request.headers.get('content-length') || 0) > 24 * 1024 * 1024) throw L.err(413, 'The AI-fill upload is too large. Use smaller pictures or a shorter video.');
  const b = await readJson(request, 24 * 1024 * 1024);
  const images = (Array.isArray(b.images) ? b.images : []).slice(0, 5);
  const video = b.video && String(b.video.dataBase64 || '') ? b.video : null;
  if (!images.length && !video) throw L.err(400, 'Upload at least one picture or a video for AI fill.');
  const IMAGE_MIME = { 'image/jpeg': 1, 'image/png': 1, 'image/webp': 1 };
  const b64len = (v) => String(v || '').replace(/^data:[^;]+;base64,/, '').length;
  for (const im of images) {
    const mt = String((im && im.mimeType) || '').split(';')[0].trim().toLowerCase();
    if (!IMAGE_MIME[mt]) throw L.err(400, 'Pictures must be JPEG, PNG or WebP.');
    if (b64len(im.dataBase64) > Math.ceil(6 * 1024 * 1024 * 4 / 3) + 4) throw L.err(413, 'Each picture must be 6 MB or smaller.');
  }
  if (video) {
    const vt = String(video.mimeType || '').split(';')[0].trim().toLowerCase();
    if (!['video/mp4', 'video/webm', 'video/x-m4v', 'video/quicktime'].includes(vt)) throw L.err(400, 'Video must be MP4, WebM, M4V or MOV.');
    if (b64len(video.dataBase64) > Math.ceil(15 * 1024 * 1024 * 4 / 3) + 4) throw L.err(413, 'Video must be 15 MB or smaller for AI fill (use pictures for larger videos).');
  }
  const secrets = await L.rest.get(env, 'ai_secrets', { select: 'key,value' }).catch(() => []);
  const secret = (k) => { const row = (secrets || []).find((s) => s.key === k); return row && row.value ? String(row.value) : ''; };
  const geminiKey = secret('gemini_api_key') || env.GEMINI_API_KEY || '';
  const openaiKey = secret('openai_api_key') || env.OPENAI_API_KEY || '';
  if (!geminiKey && !openaiKey) throw Object.assign(L.err(503, 'AI fill is not configured yet (missing AI API key in AI API Settings).'), { expose: true });
  const provider = geminiKey ? 'gemini' : 'openai';
  const CATS = ['luxury', 'suv', 'sedan', 'sports', 'electric', 'truck', 'family', 'motorcycle', 'heavy-truck', 'trailer', 'van', 'bus', 'commercial', 'classic', 'other'];
  const prompt = [
    'You are filling a dealership vehicle-listing form from photos'+(video ? ' and a video' : '')+' of ONE vehicle. Identify everything you can and return ONLY valid JSON:',
    '{"category":"","brand":"","model":"","year":null,"trim":"","bodyType":"","engine":"","engineCc":"","bikeType":"","truckType":"","trailerType":"","vehicleClass":"","loadCapacity":"","payloadType":"","axleConfiguration":"","passengerCapacity":"","cargoVolume":"","batteryRange":"","motorPower":"","seats":"","drivetrain":"","transmission":"","fuel":"","exteriorColor":"","interiorColor":"","condition":"","mileage":null,"vin":"","priceEstimate":null,"priceBasis":"","confidence":"high|medium|low","verify":["field names the admin must confirm"],"notes":"short basis note"}',
    `category MUST be exactly one of: ${CATS.join(', ')}.`,
    'Rules: NEVER invent VIN, mileage, registration, accident or service history. mileage and vin ONLY when actually readable in the media (odometer/VIN plate photo); otherwise mileage=null and vin="". Factory specifications of a confidently identified model (e.g. engineCc for a known motorcycle, battery/motor for a known EV) MAY be filled from model knowledge but then list those field names in verify. year only when confidently identifiable. priceEstimate: a rough current market asking-price estimate for this vehicle in USD, or null if unsure; explain briefly in priceBasis. Use "" / null for anything unknown. All vehicles count: cars, SUVs, pickup and heavy trucks, trailers, vans, buses, commercial, motorcycles, classics, electric. If the exact model is uncertain between similar variants (e.g. Lexus NX vs UX, or model years), set confidence medium or low and list model and year in verify.',
  ].join('\n');
  let ai;
  try {
    ai = await L.aiGenerate(env, {
      provider, apiKey: provider === 'gemini' ? geminiKey : openaiKey,
      images, ...(video ? { video: { dataBase64: String(video.dataBase64).replace(/^data:[^;]+;base64,/, ''), mimeType: String(video.mimeType).split(';')[0], name: 'vehicle-video' } } : {}),
      prompt,
    });
  } catch (e) {
    throw Object.assign(L.err(503, `AI fill failed: ${String(e.message || e).slice(0, 240)}`), { expose: true });
  }
  const S = (k, max = 120) => String((ai && ai[k]) ?? '').replace(/\s+/g, ' ').trim().slice(0, max);
  const fields = {
    category: CATS.includes(S('category')) ? S('category') : '',
    brand: S('brand'), model: S('model'), trim: S('trim'),
    year: Number(ai && ai.year) > 1900 && Number(ai.year) < 2100 ? Math.round(Number(ai.year)) : '',
    bodyType: S('bodyType'), engine: S('engine'), transmission: S('transmission'), fuel: S('fuel'),
    drivetrain: S('drivetrain'), exteriorColor: S('exteriorColor'), interiorColor: S('interiorColor'),
    condition: S('condition'), vin: S('vin', 32).toUpperCase(),
    mileage: Number(ai && ai.mileage) > 0 ? Math.round(Number(ai.mileage)) : '',
    priceEstimate: Number(ai && ai.priceEstimate) > 0 ? Math.round(Number(ai.priceEstimate)) : '',
    spec: {
      engineCc: S('engineCc'), bikeType: S('bikeType'), truckType: S('truckType'), trailerType: S('trailerType'),
      vehicleClass: S('vehicleClass'), loadCapacity: S('loadCapacity'), payloadType: S('payloadType'),
      axleConfiguration: S('axleConfiguration'), passengerCapacity: S('passengerCapacity'), cargoVolume: S('cargoVolume'),
      batteryRange: S('batteryRange'), motorPower: S('motorPower'), seats: S('seats', 40), drivetrain: S('drivetrain'),
    },
  };
  return L.json({
    ok: true, fields,
    confidence: ['high', 'medium', 'low'].includes(S('confidence', 12)) ? S('confidence', 12) : 'low',
    verify: (Array.isArray(ai && ai.verify) ? ai.verify : []).map((x) => String(x).slice(0, 60)).slice(0, 12),
    notes: S('notes', 400), priceBasis: S('priceBasis', 300),
  });
});

route('GET', '/api/admin/vehicles/:id', async ({ env, request, g }) => {
  await L.staff(env, request);
  const rows = await L.rest.get(env, 'vehicles', { id: `eq.${+g.id || 0}`, select: '*' });
  if (!rows || !rows.length) throw L.err(404, 'Not found');
  const [out] = await withMedia(env, rows.slice(0, 1));
  const parsed = L.parseInspection(rows[0].inspection_report);
  out.spec = parsed.spec;
  out.inspectionReport = parsed.notes;
  const media = await L.rest.get(env, 'media', { vehicle_id: `eq.${+g.id}`, select: '*', order: 'position.asc,id.asc' });
  out.media = (media || []).map((m) => ({
    id: m.id, vehicleId: m.vehicle_id, type: m.type, url: m.url,
    thumbUrl: m.thumb_url || '', caption: m.caption || '',
    category: m.category || 'exterior', position: m.position || 0,
    isVideoCover: !!m.is_video_cover, createdAt: m.created_at,
  }));
  try {
    const brow = (await L.rest.get(env, 'settings', { key: `eq.vehicle_banner:${String(rows[0].slug).toLowerCase()}`, select: 'value' }).catch(() => []))[0];
    out.banner = brow ? (JSON.parse(brow.value || '{}').url || '') : '';
  } catch { out.banner = ''; }
  return L.json(out);
});

/* admin: upload/remove this vehicle's page banner picture */
route('POST', '/api/admin/vehicles/:id/banner', async ({ env, request, g, url, ctx }) => {
  const u = await L.writeStaff(env, request);
  const rows = await L.rest.get(env, 'vehicles', { id: `eq.${+g.id || 0}`, select: 'id,slug,brand,model' });
  const v = rows && rows[0];
  if (!v) throw L.err(404, 'Vehicle not found.');
  const fileName = String(url.searchParams.get('fileName') || 'banner.jpg').slice(0, 120);
  const ext = ((fileName.toLowerCase().match(/\.([a-z0-9]+)$/) || [])[1] || 'jpg').replace('jpeg', 'jpg');
  if (!['jpg', 'png', 'webp'].includes(ext)) throw L.err(400, 'Upload a JPG, PNG or WebP picture for the banner.');
  const declared = +(request.headers.get('content-length') || 0);
  if (declared > 8 * 1024 * 1024) throw L.err(413, 'The banner picture must be 8 MB or smaller.');
  await L.storageEnsureBucket(env, 'vehicle-media', true, 15);
  const objectPath = `banners/${String(v.slug).toLowerCase()}-${Date.now().toString(36)}.${ext}`;
  const contentType = { jpg: 'image/jpeg', png: 'image/png', webp: 'image/webp' }[ext];
  const outUrl = await L.storageUpload(env, 'vehicle-media', objectPath, request.body, contentType, true);
  await L.rest.rpc(env, 'set_settings', { p: { [`vehicle_banner:${String(v.slug).toLowerCase()}`]: JSON.stringify({ url: outUrl, updatedAt: new Date().toISOString() }).slice(0, 2000) } });
  if (ctx) ctx.waitUntil(L.logActivity(env, u.email, 'vehicle_banner_set', `${v.brand} ${v.model} (${v.slug})`));
  return L.json({ ok: true, url: outUrl });
});
route('DELETE', '/api/admin/vehicles/:id/banner', async ({ env, request, g }) => {
  await L.writeStaff(env, request);
  const rows = await L.rest.get(env, 'vehicles', { id: `eq.${+g.id || 0}`, select: 'id,slug' });
  const v = rows && rows[0];
  if (!v) throw L.err(404, 'Vehicle not found.');
  await L.rest.del(env, 'settings', { key: `eq.vehicle_banner:${String(v.slug).toLowerCase()}` });
  return L.json({ ok: true });
});

route('PUT', '/api/admin/vehicles/:id', async ({ env, request, g, ctx }) => {
  const u = await L.writeStaff(env, request);
  const b = await readJson(request);
  const rows = await L.rest.get(env, 'vehicles', { id: `eq.${+g.id || 0}`, select: '*' });
  const v = rows && rows[0];
  if (!v) throw L.err(404, 'Not found');
  const patch = updatedFields(b, v);
  if (!Object.keys(patch).length) return L.json({ ok: true });
  await L.rest.update(env, 'vehicles', { id: v.id }, { ...patch, updated_at: new Date().toISOString() }, true);
  if (ctx) ctx.waitUntil(L.logActivity(env, u.email, 'vehicle_updated', `${patch.brand || v.brand} ${patch.model || v.model} (#${v.id})`));
  if (ctx && patch.price != null && Number(patch.price) !== Number(v.price)) {
    ctx.waitUntil(aiCustomer.notifyVehicleChange(env, v.id, { priceFrom: v.price, priceTo: patch.price })
      .catch((e) => console.error('AI price notification failed:', e && e.message)));
  }
  /* WorldFront News: keep the automotive article in sync on price/status edits */
  if (ctx && (patch.price != null || patch.status != null)) {
    ctx.waitUntil(newsAutomation.syncVehicle(env, v.id)
      .catch((e) => console.error('WorldFront news sync failed:', e && e.message)));
  }
  return L.json({ ok: true });
});

/* ---------------------------------------------------------------------------
 * Dealer-entered specification sheet.
 *   PUT    /api/admin/vehicles/:id/spec  { spec: {...}, notes?: "..." }
 *   DELETE /api/admin/vehicles/:id/spec  (clears the dealer override and
 *                                          restores the generated defaults)
 * -------------------------------------------------------------------------- */
route('PUT', '/api/admin/vehicles/:id/spec', async ({ env, request, g, ctx }) => {
  const u = await L.writeStaff(env, request);
  const b = await readJson(request);
  const rows = await L.rest.get(env, 'vehicles', { id: `eq.${+g.id || 0}`, select: '*' });
  const v = rows && rows[0];
  if (!v) throw L.err(404, 'Not found.');
  const cur = L.parseInspection(v.inspection_report);
  const spec = L.cleanSpec(b && b.spec);
  if (!Object.keys(spec).length) throw L.err(400, 'No specification values were supplied.');
  const notes = b && b.notes != null ? String(b.notes).slice(0, 8000) : cur.notes;
  await L.rest.update(env, 'vehicles', { id: v.id }, {
    inspection_report: L.serialiseInspection(spec, notes),
    updated_at: new Date().toISOString(),
  }, true);
  if (ctx) ctx.waitUntil(L.logActivity(env, u.email, 'vehicle_spec_updated',
    `${v.brand} ${v.model} (${Object.keys(spec).length} specification fields)`));
  return L.json({ ok: true, spec, notes });
});

route('DELETE', '/api/admin/vehicles/:id/spec', async ({ env, request, g, ctx }) => {
  const u = await L.writeStaff(env, request);
  const rows = await L.rest.get(env, 'vehicles', { id: `eq.${+g.id || 0}`, select: '*' });
  const v = rows && rows[0];
  if (!v) throw L.err(404, 'Not found.');
  const cur = L.parseInspection(v.inspection_report);
  await L.rest.update(env, 'vehicles', { id: v.id }, {
    inspection_report: cur.notes, updated_at: new Date().toISOString(),
  }, true);
  if (ctx) ctx.waitUntil(L.logActivity(env, u.email, 'vehicle_spec_reset', `${v.brand} ${v.model}`));
  return L.json({ ok: true });
});

route('DELETE', '/api/admin/vehicles/:id', async ({ env, request, g, ctx }) => {
  const u = await L.writeStaff(env, request);
  const rows = await L.rest.get(env, 'vehicles', { id: `eq.${+g.id || 0}`, select: '*' });
  const v = rows && rows[0];
  if (!v) throw L.err(404, 'Not found');
  const media = await L.rest.get(env, 'media', { vehicle_id: `eq.${v.id}`, select: 'url,thumb_url' });
  const vframes = await L.rest.get(env, 'vehicle_frames', { vehicle_id: `eq.${v.id}`, select: 'url' }).catch(() => []);
  await L.rest.del(env, 'vehicles', { id: v.id }); /* cascades to media rows and vehicle_frames rows */
  if (ctx) ctx.waitUntil(newsAutomation.notifyDeleted(env, { id: v.id, slug: v.slug }));
  if (ctx) ctx.waitUntil(L.storageDelete(env, (media || []).flatMap((m) => [m.url, m.thumb_url]).concat((vframes || []).map((f) => f.url))));
  if (ctx) ctx.waitUntil(L.logActivity(env, u.email, 'vehicle_deleted', `${v.brand} ${v.model} (#${v.id})`));
  return L.json({ ok: true });
});

route('POST', '/api/admin/vehicles/:id/status', async ({ env, request, g, ctx }) => {
  const u = await L.writeStaff(env, request);
  const b = await readJson(request);
  if (!L.VEHICLE_STATUSES.includes(b.status)) throw L.err(400, 'Invalid status.');
  /* A vehicle can be published with a playable video OR at least one
   * photograph (motorcycles/trucks/commercial stock may be photo-led).
   * Any video that is present must actually play. */
  if (b.status === 'published') {
    const vids = await L.rest.get(env, 'media', { vehicle_id: `eq.${+g.id || 0}`, type: 'eq.video', select: 'id,url,caption' }, 'position.asc');
    if (!vids || !vids.length) {
      const imgs = await L.rest.get(env, 'media', { vehicle_id: `eq.${+g.id || 0}`, type: 'eq.image', select: 'id', limit: '1' }).catch(() => []);
      if (!imgs || !imgs.length) {
        throw L.err(409, 'This vehicle cannot be published yet: it has no video and no photographs. Upload a walkaround video or at least one vehicle picture first.');
      }
    }
    for (const vid of vids || []) {
      const check = await probeVideo(vid.url);
      if (!check.ok) {
        throw L.err(409, `This vehicle cannot be published yet: the video "${vid.caption || 'video ' + vid.id}" is not playable (${check.reason}).`);
      }
    }
  }
  const before = (await L.rest.get(env, 'vehicles', { id: `eq.${+g.id || 0}`, select: 'id,status,slug' }).catch(() => []))[0];
  await L.rest.update(env, 'vehicles', { id: +g.id || 0 }, { status: b.status, updated_at: new Date().toISOString() }, true);
  if (ctx) ctx.waitUntil(L.logActivity(env, u.email, 'vehicle_status', `#${g.id} → ${b.status}`));
  if (ctx && before && before.status !== b.status) {
    ctx.waitUntil(aiCustomer.notifyVehicleChange(env, before.id, { statusFrom: before.status, statusTo: b.status })
      .catch((e) => console.error('AI availability notification failed:', e && e.message)));
    /* WorldFront News: published/reserved/sold -> push or update the article;
     * back to draft -> take the article down. Never blocks the car publish. */
    ctx.waitUntil(newsAutomation.syncVehicle(env, before.id)
      .catch((e) => console.error('WorldFront news sync failed:', e && e.message)));
  }
  return L.json({ ok: true, status: b.status });
});

/* ---------- vehicle verification workflow ----------
 * Draft listings are "under verification". Staff fix the price/details and
 * either approve (which publishes the vehicle as Available immediately) or
 * reject it with a written reason. Every listing shows what blocks it. */
route('GET', '/api/admin/vehicle-verification', async ({ env, request }) => {
  await L.staff(env, request);
  const rows = await L.rest.get(env, 'vehicles', {
    status: 'in.(draft,under_verification)', select: '*', order: 'created_at.asc,id.asc', limit: '1000',
  }).catch(() => []);
  const ids = (rows || []).map((v) => v.id);
  const [media, rejects] = await Promise.all([
    ids.length
      ? L.rest.get(env, 'media', { vehicle_id: `in.(${ids.join(',')})`, select: 'vehicle_id,type', limit: '5000' }).catch(() => [])
      : [],
    L.rest.get(env, 'activities', { action: 'eq.vehicle_verification_rejected', select: 'detail,created_at', order: 'id.desc', limit: '1000' }).catch(() => []),
  ]);
  const photoCount = {}, videoCount = {};
  for (const mrow of media || []) {
    const bag = mrow.type === 'video' ? videoCount : photoCount;
    bag[mrow.vehicle_id] = (bag[mrow.vehicle_id] || 0) + 1;
  }
  const rejectByVehicle = {};
  for (const r of rejects || []) {
    const match = /^#(\d+) ([\s\S]*)$/.exec(String(r.detail || ''));
    if (match && !rejectByVehicle[match[1]]) rejectByVehicle[match[1]] = { reason: match[2], at: r.created_at };
  }
  return L.json({
    items: (rows || []).map((v) => {
      const photos = photoCount[v.id] || 0, videos = videoCount[v.id] || 0;
      const rejected = rejectByVehicle[v.id] || {};
      return {
        id: v.id, slug: v.slug, brand: v.brand, model: v.model, year: v.year, price: v.price, currency: v.currency,
        status: v.status, createdAt: v.created_at, photos, videos,
        rejectionReason: rejected.reason || '', rejectedAt: rejected.at || '',
        checks: {
          price: Number(v.price) > 0, video: videos > 0, photo: photos > 0,
          vin: !!String(v.vin || '').trim(), description: !!String(v.description || '').trim(), year: Number(v.year) > 1900,
        },
      };
    }),
  });
});
route('POST', '/api/admin/vehicle-verification/:id', async ({ env, request, g, ctx }) => {
  const u = await L.writeStaff(env, request);
  const b = await readJson(request);
  const id = +g.id || 0;
  const v = (await L.rest.get(env, 'vehicles', { id: `eq.${id}`, select: '*' }))[0];
  if (!v) throw L.err(404, 'Vehicle not found.');
  if (b.action === 'approve') {
    let price = Number(v.price);
    const patch = {};
    if (b.price != null && String(b.price) !== '') {
      price = Number(b.price);
      if (!(price >= 0)) throw L.err(400, 'The selling price must be a positive number.');
      patch.price = price;
    }
    /* a year confirmed during verification is written to the listing too */
    if (b.year != null && String(b.year) !== '' && +b.year > 1900 && +b.year < 2100) patch.year = +b.year;
    if (Object.keys(patch).length) {
      patch.updated_at = new Date().toISOString();
      await L.rest.update(env, 'vehicles', { id }, patch, true);
    }
    if (!(price > 0)) throw L.err(400, 'Set the selling price before approving this vehicle.');
    const vids = await L.rest.get(env, 'media', { vehicle_id: `eq.${id}`, type: 'eq.video', select: 'id,url,caption' });
    if (!vids || !vids.length) throw L.err(409, 'Upload at least one vehicle video before approving - the showroom is video-only.');
    for (const vid of vids) {
      const check = await probeVideo(vid.url);
      if (!check.ok) throw L.err(409, `This vehicle cannot be approved yet: the video "${vid.caption || 'video ' + vid.id}" is not playable (${check.reason}).`);
    }
    await L.rest.update(env, 'vehicles', { id }, { status: 'published', updated_at: new Date().toISOString() }, true);
    if (ctx) ctx.waitUntil(L.logActivity(env, u.email, 'vehicle_verification_approved', `#${id} ${v.brand} ${v.model} → available at ${price}`));
    if (ctx) ctx.waitUntil(newsAutomation.syncVehicle(env, id)
      .catch((e) => console.error('WorldFront news sync failed:', e && e.message)));
    return L.json({ ok: true, status: 'published' });
  }
  if (b.action === 'reject') {
    const reason = String(b.reason || '').trim();
    if (reason.length < 3) throw L.err(400, 'Give a short reason for rejecting this listing.');
    await L.rest.update(env, 'vehicles', { id }, { status: 'draft', updated_at: new Date().toISOString() }, true);
    if (ctx) ctx.waitUntil(L.logActivity(env, u.email, 'vehicle_verification_rejected', `#${id} ${reason.slice(0, 300)}`));
    return L.json({ ok: true, status: 'draft' });
  }
  throw L.err(400, 'Unknown verification action.');
});

/* AI market-price research for one listing: it only suggests a price with
 * sources; an administrator still approves it. */
route('POST', '/api/admin/vehicle-verification/:id/research-price', async ({ env, request, g, ctx }) => {
  const u = await L.writeStaff(env, request);
  const id = +g.id || 0;
  const v = (await L.rest.get(env, 'vehicles', { id: `eq.${id}`, select: '*' }))[0];
  if (!v) throw L.err(404, 'Vehicle not found.');
  if (Number(v.year) <= 1900 || /not verified/i.test(`${v.brand} ${v.model}`)) throw L.err(400, 'Complete the vehicle identity (brand, model and year) before researching a price.');
  const key = await aiCustomer.loadConfig(env).then((c) => c.secrets && c.secrets.gemini_api_key).catch(() => '') || env.GEMINI_API_KEY;
  if (!key) throw Object.assign(L.err(503, 'The AI service is not configured.'), { expose: true });
  const query = `${v.year} ${v.brand} ${v.model} ${v.mileage ? v.mileage + ' miles' : ''} ${v.condition || ''} ${v.body_type || ''} market price comparables sold listings`.replace(/\s+/g, ' ').trim();
  const prompt = `You are pricing a used vehicle for a United States dealership. Vehicle record: ${v.year} ${v.brand} ${v.model}; mileage ${v.mileage || 'unknown'}; condition ${v.condition || 'Used'}; engine ${v.engine || 'unknown'}; transmission ${v.transmission || 'unknown'}; fuel ${v.fuel || 'unknown'}; body ${v.body_type || 'unknown'}; location ${v.location || 'United States'}. Research current market value. Query: ${query}. Return ONLY JSON: {"status":"verified","range":[low,high],"recommended":number,"currency":"USD","confidence":"high|medium|low","sources":[{"title","url"}],"method":"short note"}. Prefer completed sale prices over asking prices. If you cannot find reliable source-backed comparables, return {"status":"PRICE NOT VERIFIED","sources":[],"method":"why"}. Never invent prices or sources.`;
  const call = async (withSearch, text) => {
    const r = await fetch('https://generativelanguage.googleapis.com/v1beta/models/gemini-flash-lite-latest:generateContent', {
      method: 'POST', headers: { 'x-goog-api-key': key, 'content-type': 'application/json' },
      body: JSON.stringify({ contents: [{ parts: [{ text }] }], ...(withSearch ? { tools: [{ google_search: {} }] } : {}) }),
    });
    const j = await r.json().catch(() => ({}));
    return { r, j };
  };
  let { r, j } = await call(true, prompt);
  let searched = true;
  if (!r.ok && (r.status === 429 || r.status === 503)) {
    /* live search may exceed the key's quota - fall back to a labelled
       estimate rather than failing the research entirely */
    ({ r, j } = await call(false, prompt + ' Web search is unavailable for this request: return a conservative estimate with "sources": [] and explain in method that it is an AI estimate without live sources.'));
    searched = false;
  }
  if (!r.ok) throw Object.assign(L.err(502, `AI research failed: ${String((j.error && j.error.message) || 'HTTP ' + r.status).slice(0, 160)}`), { expose: true });
  const txt = ((j.candidates && j.candidates[0] && j.candidates[0].content && j.candidates[0].content.parts) || []).map((p) => (p && p.text) || '').join('');
  let parsed = {};
  try { parsed = JSON.parse(String(txt).replace(/^```json\s*|```$/g, '').trim()); } catch { parsed = {}; }
  const chunks = (j.candidates && j.candidates[0] && j.candidates[0].groundingMetadata && j.candidates[0].groundingMetadata.groundingChunks) || [];
  const sources = !searched ? []
    : Array.isArray(parsed.sources) && parsed.sources.length
      ? parsed.sources.slice(0, 20).map((s) => ({ title: String((s && s.title) || 'Source').slice(0, 200), url: String((s && s.url) || '').slice(0, 500) })).filter((s) => s.url)
      : chunks.map((c) => ({ title: String((c.web && c.web.title) || 'Source').slice(0, 200), url: String((c.web && c.web.uri) || '').slice(0, 500) })).filter((s) => s.url);
  let priceResearch;
  if (!(Number(parsed.recommended) > 0)) {
    priceResearch = { status: 'PRICE NOT VERIFIED', range: [], recommended: 0, currency: 'USD', confidence: '', sources: [], researchedAt: new Date().toISOString(), method: String(parsed.method || 'Search did not return reliable, source-backed comparables.').slice(0, 400) };
  } else {
    priceResearch = {
      status: sources.length ? 'verified' : 'estimate',
      range: [Number(parsed.range && parsed.range[0]) || 0, Number(parsed.range && parsed.range[1]) || 0],
      recommended: Number(parsed.recommended), currency: String(parsed.currency || 'USD').slice(0, 8),
      confidence: ['high', 'medium', 'low'].includes(String(parsed.confidence)) ? String(parsed.confidence) : 'low',
      sources: sources.slice(0, 20), researchedAt: new Date().toISOString(),
      method: String(parsed.method || (sources.length ? 'web comparison research' : 'AI estimate without live sources')).slice(0, 400),
    };
  }
  if (ctx) ctx.waitUntil(L.logActivity(env, u.email, 'vehicle_price_researched', `#${id} ${v.brand} ${v.model}: ${priceResearch.status}${priceResearch.recommended ? ' ' + priceResearch.currency + ' ' + priceResearch.recommended : ''}`));
  return L.json({ ok: true, priceResearch });
});

/* ---------------- uploads (stream body → storage; no buffering) ------------ */
route('PUT', '/api/admin/upload', async ({ env, request, url, ctx }) => {
  const u = await L.writeStaff(env, request);
  const s = url.searchParams;
  const vehicleId = +s.get('vehicleId') || 0;
  const type = s.get('type') === 'video' ? 'video' : 'image';
  const mediaCategory = type === 'video' ? 'video' : (s.get('category') || 'exterior');
  const caption = String(s.get('caption') || '').slice(0, 300);
  const origName = String(s.get('filename') || 'file.bin');
  const bucket = s.get('bucket') === 'banners' ? 'banners' : 'vehicle-media';

  if (bucket === 'vehicle-media') {
    const vr = await L.rest.get(env, 'vehicles', { id: `eq.${vehicleId}`, select: 'id' });
    if (!vr || !vr.length) throw L.err(404, 'Save the vehicle first, then upload media.');
  }

  const ext = (origName.toLowerCase().match(/\.([a-z0-9]+)$/i) || [])[1] || 'bin';
  const allow = type === 'image' ? L.IMG_EXT : L.VID_EXT;
  if (!allow.includes(ext)) throw L.err(400, `Allowed ${type} formats: ${allow.map((x) => '.' + x).join(', ')}`);

  /* Never trust the browser-supplied Content-Type: it is forced from the
   * validated extension so an uploaded "photo" can never be served as HTML. */
  const MIME_BY_EXT = {
    jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', webp: 'image/webp', gif: 'image/gif',
    mp4: 'video/mp4', webm: 'video/webm', m4v: 'video/x-m4v', mov: 'video/quicktime',
  };
  const declared = String(request.headers.get('content-type') || '').split(';')[0].trim().toLowerCase();
  const contentType = MIME_BY_EXT[ext] || 'application/octet-stream';
  const family = contentType.split('/')[0];
  if (declared && declared !== 'application/octet-stream' && !declared.startsWith(family + '/')) {
    throw L.err(400, 'The uploaded file does not match its extension.');
  }
  /* size limits are configurable in Admin → Settings → Media */
  const limitRows = await L.rest.get(env, 'settings', {
    key: `in.(media_max_mb,media_max_video_mb)`, select: 'key,value',
  }).catch(() => []);
  const limitMap = Object.fromEntries((limitRows || []).map((r) => [r.key, r.value]));
  const clampMb = (v, def, max) => Math.min(Math.max(Number(v) || def, 1), max);
  const limitMb = type === 'image'
    ? clampMb(limitMap.media_max_mb, 25, 100)
    : clampMb(limitMap.media_max_video_mb, 95, 100);
  const declaredSize = +(request.headers.get('content-length') || 0);
  if (declaredSize > limitMb * 1024 * 1024) throw L.err(413, `Maximum ${limitMb} MB for ${type} uploads.`);
  const objectPath = bucket === 'vehicle-media'
    ? `v${vehicleId}/${Date.now().toString(36)}-${crypto.randomUUID().slice(0, 8)}.${ext}`
    : `banner-${Date.now().toString(36)}-${crypto.randomUUID().slice(0, 8)}.${ext}`;

  const publicUrl = await L.storageUpload(env, bucket, objectPath, request.body, contentType, true);

  if (bucket === 'vehicle-media') {
    const posRow = (await L.rest.get(env, 'media', { vehicle_id: `eq.${vehicleId}`, select: 'position', order: 'position.desc', limit: '1' }))[0];
    const existing = await L.rest.get(env, 'media', { vehicle_id: `eq.${vehicleId}`, type: `eq.${type}`, select: 'id', limit: '1' });
    const isCover = type === 'image' && (!existing || !existing.length);
    const saved = await L.rest.insert(env, 'media', {
      vehicle_id: vehicleId, type, url: publicUrl, thumb_url: '', caption,
      category: mediaCategory, position: posRow ? posRow.position + 1 : 0,
    });
    if (isCover) {
      await L.rest.update(env, 'vehicles', { id: vehicleId }, { cover_media_id: saved.id, cover: publicUrl, cover_full: publicUrl }, true);
    }
    const size = +(request.headers.get('content-length') || 0);
    if (ctx) ctx.waitUntil(L.logActivity(env, u.email, type === 'video' ? 'video_uploaded' : 'image_uploaded',
      `#${vehicleId} ${origName} (${Math.round(size / 104857.6) / 10}MB)`));
    return L.json({ ok: true, id: saved.id, url: publicUrl, cover: isCover });
  }

  if (ctx) ctx.waitUntil(L.logActivity(env, u.email, 'banner_uploaded', objectPath));
  return L.json({ ok: true, url: publicUrl });
});

/* POST /api/admin/vehicles/:id/frames — decorative screenshots captured from
 * the vehicle's OWN video by the uploader's browser (canvas from a local file,
 * so CORS is never involved). Idempotent: previous frames (rows + storage
 * objects) are replaced, so re-uploading a video re-decorates the page with
 * frames of the NEW video. Served publicly via /api/vehicles/:slug (frames).
 * Body: { frames: [{ mimeType, dataBase64, name? }] } — 3 to 6 frames. */
route('POST', '/api/admin/vehicles/:id/frames', async ({ env, request, g, ctx }) => {
  const u = await L.writeStaff(env, request);
  const vehicleId = +g.id || 0;
  if (!vehicleId) throw L.err(400, 'A valid vehicle id is required.');
  if (+(request.headers.get('content-length') || 0) > 24 * 1024 * 1024) {
    throw L.err(413, 'The frame upload is too large.');
  }
  const vr = await L.rest.get(env, 'vehicles', { id: `eq.${vehicleId}`, select: 'id' }).catch(() => []);
  if (!vr || !vr.length) throw L.err(404, 'Vehicle not found.');
  const b = await L.readJson(request, 24 * 1024 * 1024);
  const frames = (Array.isArray(b.frames) ? b.frames : []).slice(0, 6);
  const IMAGE_MIME = { 'image/jpeg': 'jpg', 'image/webp': 'webp', 'image/png': 'png' };
  const decode = (b64, maxBytes) => {
    const clean = String(b64 || '').replace(/^data:[^;]+;base64,/, '');
    if (clean.length > Math.ceil(maxBytes * 4 / 3) + 4) return null;
    try { return Uint8Array.from(atob(clean), (c) => c.charCodeAt(0)); } catch { return null; }
  };
  const decoded = [];
  for (const f of frames) {
    const mt = String((f && f.mimeType) || '').split(';')[0].trim().toLowerCase();
    const ext = IMAGE_MIME[mt];
    if (!ext) continue;
    const bytes = decode(f && f.dataBase64, 1500 * 1024);
    if (bytes && bytes.length) decoded.push({ bytes, mt, ext });
  }
  if (decoded.length < 3) throw L.err(400, 'At least 3 clear frames are required (got ' + decoded.length + ').');
  const old = await L.rest.get(env, 'vehicle_frames', { vehicle_id: `eq.${vehicleId}`, select: 'url' }).catch(() => null);
  if (old === null) {
    throw L.err(503, 'The vehicle frames storage is not ready yet. Run migration 00009_vehicle_frames.sql.');
  }
  const newUrls = [];
  for (let i = 0; i < decoded.length; i++) {
    const d = decoded[i];
    const objectPath = `frames/${vehicleId}/${Date.now().toString(36)}-${i + 1}-${crypto.randomUUID().slice(0, 6)}.${d.ext}`;
    newUrls.push(await L.storageUpload(env, 'vehicle-media', objectPath, d.bytes, d.mt, false));
  }
  if (old && old.length) {
    await L.storageDelete(env, old.map((o) => o.url));
    await L.rest.del(env, 'vehicle_frames', { vehicle_id: `eq.${vehicleId}` });
  }
  await L.rest.insert(env, 'vehicle_frames', decoded.map((_, i) => ({ vehicle_id: vehicleId, url: newUrls[i], position: i })));
  if (ctx) ctx.waitUntil(L.logActivity(env, u.email, 'vehicle_frames_saved', `#${vehicleId} · ${decoded.length} frames`));
  return L.json({ ok: true, count: decoded.length });
});

/* ---------------------------------------------------------------------------
 * Video playability probe.
 * A vehicle may only be published when its video can actually be played: the
 * file is fetched with a range request and its container signature checked.
 * -------------------------------------------------------------------------- */
async function probeVideo(url) {
  if (!url || typeof url !== 'string') return { ok: false, reason: 'No video file is attached.' };
  /* embedded YouTube presentations (e.g. labelled reference footage on
   * demonstration listings) are playable when YouTube allows embedding */
  if (/youtube\.com\/watch|youtu\.be\//i.test(url)) {
    try {
      const r = await fetch('https://www.youtube.com/oembed?url=' + encodeURIComponent(url) + '&format=json');
      if (r.ok) return { ok: true, status: r.status, contentType: 'youtube/embed' };
      return { ok: false, reason: 'This YouTube video cannot be embedded or played.' };
    } catch {
      return { ok: false, reason: 'This YouTube video could not be reached.' };
    }
  }
  try {
    const r = await fetch(url, { headers: { Range: 'bytes=0-1023' } });
    const ct = (r.headers.get('content-type') || '').toLowerCase();
    if (r.status !== 200 && r.status !== 206) {
      return { ok: false, reason: `The video file could not be fetched (HTTP ${r.status}).` };
    }
    if (ct && !ct.startsWith('video/')) {
      return { ok: false, reason: `The file is served as "${ct}" instead of a video.` };
    }
    const buf = new Uint8Array(await r.arrayBuffer());
    const tag = buf.length > 8 ? String.fromCharCode(buf[4], buf[5], buf[6], buf[7]) : '';
    if (tag !== 'ftyp') {
      return { ok: false, reason: 'The file is not a valid MP4 / MOV video container.' };
    }
    return { ok: true, status: r.status, contentType: ct, bytes: buf.length };
  } catch (e) {
    return { ok: false, reason: 'The video file could not be reached.' };
  }
}

route('GET', '/api/admin/media/:id/check', async ({ env, request, g }) => {
  await L.staff(env, request);
  const rows = await L.rest.get(env, 'media', { id: `eq.${+g.id || 0}`, select: '*' });
  const row = rows && rows[0];
  if (!row) throw L.err(404, 'Not found.');
  if (row.type !== 'video') return L.json({ ok: false, reason: 'This file is not a video.' });
  const res = await probeVideo(row.url);
  return L.json({ ok: res.ok, reason: res.reason || '', status: res.status || 0, contentType: res.contentType || '' });
});

/* Set the video that plays first on the vehicle page. */
route('POST', '/api/admin/media/:id/main', async ({ env, request, g, ctx }) => {
  const u = await L.writeStaff(env, request);
  const rows = await L.rest.get(env, 'media', { id: `eq.${+g.id || 0}`, select: '*' });
  const row = rows && rows[0];
  if (!row) throw L.err(404, 'Not found.');
  if (row.type !== 'video') throw L.err(400, 'Only a video can be the main video.');
  const vid = row.vehicle_id;
  const sibs = await L.rest.get(env, 'media', { vehicle_id: `eq.${vid}`, type: 'eq.video', select: 'id,position' }, 'position.asc');
  const ids = [row.id, ...(sibs || []).filter((m) => m.id !== row.id).map((m) => m.id)];
  for (let i = 0; i < ids.length; i++) {
    await L.rest.update(env, 'media', { id: ids[i] }, { position: i }, true);
  }
  await L.rest.update(env, 'vehicles', { id: vid }, { cover_media_id: row.id, cover: row.url, cover_full: row.url }, true);
  if (ctx) ctx.waitUntil(L.logActivity(env, u.email, 'vehicle_main_video', `#${vid} media ${row.id}`));
  return L.json({ ok: true, order: ids });
});

/* Replace the file of an existing video without losing its caption, order or
 * place in the playlist. */
route('PUT', '/api/admin/media/:id/file', async ({ env, request, url, g, ctx }) => {
  const u = await L.writeStaff(env, request);
  const rows = await L.rest.get(env, 'media', { id: `eq.${+g.id || 0}`, select: '*' });
  const row = rows && rows[0];
  if (!row) throw L.err(404, 'Not found.');
  if (row.type !== 'video' && row.type !== 'image') throw L.err(400, 'Unsupported media type.');
  const s = url.searchParams;
  const isImage = row.type === 'image';
  const origName = String(s.get('filename') || (isImage ? 'image.jpg' : 'video.mp4'));
  const ext = (origName.toLowerCase().match(/\.([a-z0-9]+)$/i) || [])[1] || (isImage ? 'jpg' : 'mp4');
  if (isImage) {
    if (!L.IMG_EXT.includes(ext)) throw L.err(400, `Allowed image formats: ${L.IMG_EXT.map((x) => '.' + x).join(', ')}`);
  } else if (!L.VID_EXT.includes(ext)) throw L.err(400, `Allowed video formats: ${L.VID_EXT.map((x) => '.' + x).join(', ')}`);
  const MIME_BY_EXT = { mp4: 'video/mp4', webm: 'video/webm', m4v: 'video/x-m4v', mov: 'video/quicktime', jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', webp: 'image/webp', gif: 'image/gif' };
  const contentType = MIME_BY_EXT[ext] || 'application/octet-stream';
  const limitRows = await L.rest.get(env, 'settings', { key: isImage ? 'media_max_mb' : 'media_max_video_mb', select: 'key,value' }).catch(() => []);
  const limitMb = Math.min(Math.max(Number((limitRows || [])[0] && limitRows[0].value) || (isImage ? 25 : 95), 1), 100);
  const declaredSize = +(request.headers.get('content-length') || 0);
  if (declaredSize > limitMb * 1024 * 1024) throw L.err(413, `Maximum ${limitMb} MB for video uploads.`);
  const objectPath = `v${row.vehicle_id}/${Date.now().toString(36)}-${crypto.randomUUID().slice(0, 8)}.${ext}`;
  const publicUrl = await L.storageUpload(env, 'vehicle-media', objectPath, request.body, contentType, true);
  const oldUrl = row.url;
  await L.rest.update(env, 'media', { id: row.id }, { url: publicUrl, thumb_url: '' }, true);
  if (row.cover_media_id === row.id || (await L.rest.get(env, 'vehicles', { id: `eq.${row.vehicle_id}`, select: 'cover_media_id' })).some((x) => x.cover_media_id === row.id)) {
    await L.rest.update(env, 'vehicles', { id: row.vehicle_id }, { cover: publicUrl, cover_full: publicUrl }, true);
  }
  if (ctx) ctx.waitUntil(Promise.all([
    L.storageDelete(env, [oldUrl]),
    L.logActivity(env, u.email, isImage ? 'image_replaced' : 'video_replaced', `media ${row.id} (${Math.round(declaredSize / 104857.6) / 10}MB)`),
  ]));
  if (isImage) return L.json({ ok: true, url: publicUrl, playable: true, reason: '' });
  const check = await probeVideo(publicUrl);
  return L.json({ ok: true, url: publicUrl, playable: check.ok, reason: check.reason || '' });
});

route('PUT', '/api/admin/media/:id/thumb', async ({ env, request, g }) => {
  await L.writeStaff(env, request);
  const rows = await L.rest.get(env, 'media', { id: `eq.${+g.id || 0}`, select: '*' });
  const row = rows && rows[0];
  if (!row) throw L.err(404, 'Not found');
  if (row.type !== 'image') throw L.err(400, 'Thumbnails can only be made from an image.');
  if (+(request.headers.get('content-length') || 0) > 5 * 1024 * 1024) throw L.err(413, 'Thumbnail is too large.');
  const access = L.extractStoragePath(row.url);
  if (!access) throw L.err(400, 'Unsupported media url');

  /* The browser supplies the thumbnail bytes, so the file signature is
   * checked before anything is stored: only a real WebP is accepted. */
  const buf = new Uint8Array(await request.arrayBuffer());
  if (buf.length < 12) throw L.err(400, 'The thumbnail file is empty or incomplete.');
  const ascii = (o, n) => String.fromCharCode(...buf.slice(o, o + n));
  const isWebp = ascii(0, 4) === 'RIFF' && ascii(8, 4) === 'WEBP';
  const isJpeg = buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff;
  const isPng = buf[0] === 0x89 && ascii(1, 3) === 'PNG';
  if (!isWebp && !isJpeg && !isPng) throw L.err(400, 'The thumbnail must be a WebP, JPEG or PNG image.');

  const ext = isWebp ? 'webp' : (isJpeg ? 'jpg' : 'png');
  const mime = isWebp ? 'image/webp' : (isJpeg ? 'image/jpeg' : 'image/png');
  const thumbPath = access.path.replace(/\.[a-z0-9]+$/i, '') + '-thumb.' + ext;
  await L.storageUpload(env, access.bucket, thumbPath, buf, mime, false);
  const thumb = L.storagePublic(env, access.bucket, thumbPath);
  await L.rest.update(env, 'media', { id: row.id }, { thumb_url: thumb }, true);
  return L.json({ ok: true, thumb_url: thumb });
});

route('PUT', '/api/admin/media/:id', async ({ env, request, g }) => {
  await L.writeStaff(env, request);
  const b = await readJson(request);
  const rows = await L.rest.get(env, 'media', { id: `eq.${+g.id || 0}`, select: '*' });
  const row = rows && rows[0];
  if (!row) throw L.err(404, 'Not found');
  const patch = {};
  if (b.caption != null) patch.caption = String(b.caption).slice(0, 300);
  if (b.category != null) patch.category = String(b.category);
  if (!Object.keys(patch).length) return L.json({ ok: true });
  await L.rest.update(env, 'media', { id: row.id }, patch, true);
  return L.json({ ok: true });
});

route('POST', '/api/admin/media/:id/cover', async ({ env, request, g, ctx }) => {
  const u = await L.writeStaff(env, request);
  const rows = await L.rest.get(env, 'media', { id: `eq.${+g.id || 0}`, select: '*' });
  const row = rows && rows[0];
  if (!row || row.type !== 'image') throw L.err(400, 'The cover photograph must be an image.');
  await L.rest.update(env, 'vehicles', { id: row.vehicle_id }, { cover_media_id: row.id, cover: row.url, cover_full: row.url }, true);
  if (ctx) ctx.waitUntil(L.logActivity(env, u.email, 'cover_set', `vehicle #${row.vehicle_id} cover → media #${row.id}`));
  return L.json({ ok: true });
});

route('DELETE', '/api/admin/media/:id', async ({ env, request, g, ctx }) => {
  await L.writeStaff(env, request);
  const rows = await L.rest.get(env, 'media', { id: `eq.${+g.id || 0}`, select: '*' });
  const row = rows && rows[0];
  if (!row) throw L.err(404, 'Not found');
  await L.rest.del(env, 'media', { id: row.id });
  if (ctx) ctx.waitUntil(L.storageDelete(env, [row.url, row.thumb_url]));
  const next = await L.rest.get(env, 'media', { vehicle_id: `eq.${row.vehicle_id}`, type: 'eq.image', select: '*', order: 'position.asc,id.asc', limit: '1' });
  const cv = next && next[0];
  await L.rest.update(env, 'vehicles', { id: row.vehicle_id }, {
    cover_media_id: cv ? cv.id : null, cover: cv ? cv.url : null, cover_full: cv ? cv.url : null,
  }, true);
  return L.json({ ok: true });
});

route('POST', '/api/admin/vehicles/:id/reorder', async ({ env, request, g }) => {
  await L.writeStaff(env, request);
  const b = await readJson(request);
  if (!Array.isArray(b.ids)) throw L.err(400, 'Provide media ids.');
  await L.rest.rpc(env, 'reorder_media', { p_vehicle: +g.id || 0, p_ids: b.ids.map(Number) });
  return L.json({ ok: true });
});

/* ---------------- enquiries management ---------------- */
route('GET', '/api/admin/enquiries', async ({ env, request, q }) => {
  await L.staff(env, request);
  const filters = {};
  if (q('status')) filters.status = `eq.${imp(q('status'))}`;
  const rows = await L.rest.get(env, 'enquiries', {
    ...filters, select: '*,vehicles(slug,brand,model,year)',
    order: 'id.desc', limit: '300',
  });
  const list = (rows || []).sort((a, b) => (a.status === 'new' ? -1 : 0) - (b.status === 'new' ? -1 : 0));
  const uidList = [...new Set(list.map((e) => e.user_id).filter(Boolean))];
  const profiles = uidList.length
    ? await L.rest.get(env, 'profiles', { select: 'id,name', id: `in.(${uidList.join(',')})` })
    : [];
  const pm = new Map((profiles || []).map((p) => [p.id, p.name]));
  return L.json(list.map((e) => {
    const v = e.vehicles || {};
    return {
      ...e,
      brand: v.brand || null, model: v.model || null, year: v.year || null, slug: v.slug || '',
      account_name: e.user_id ? pm.get(e.user_id) || '' : '',
    };
  }));
});

route('PUT', '/api/admin/enquiries/:id', async ({ env, request, g, ctx }) => {
  const u = await L.staff(env, request, ['admin', 'manager']);
  const b = await readJson(request);
  const rows = await L.rest.get(env, 'enquiries', { id: `eq.${+g.id || 0}`, select: '*' });
  const e = rows && rows[0];
  if (!e) throw L.err(404, 'Not found');
  const patch = {};
  if (b.status) patch.status = String(b.status);
  if (typeof b.adminNotes === 'string') patch.admin_notes = b.adminNotes;
  if (Object.keys(patch).length) await L.rest.update(env, 'enquiries', { id: e.id }, patch, true);
  if (b.respond) {
    let link = '/';
    if (e.vehicle_id) {
      const vr = await L.rest.get(env, 'vehicles', { id: `eq.${e.vehicle_id}`, select: 'slug' });
      if (vr && vr[0]) link = '/vehicles/' + vr[0].slug;
    }
    const body = String(b.respond).slice(0, 500);
    if (e.user_id) await L.sendNotification(env, e.user_id, 'Update from DM Motor Group', body, link);
    await L.rest.insert(env, 'enquiry_messages', { enquiry_id: e.id, sender: 'staff', body });
  }
  if (b.status && ctx) ctx.waitUntil(L.logActivity(env, u.email, 'enquiry_updated', `#${e.id} → ${b.status}`));
  return L.json({ ok: true });
});

/* ---------------- customers & staff ---------------- */
route('GET', '/api/admin/customers', async ({ env, request }) => {
  await L.staff(env, request);
  const list = await L.rest.rpc(env, 'customers_list');
  return L.json(list || []);
});

route('POST', '/api/admin/users', async ({ env, request, ctx }) => {
  const u = await L.requireAuth(env, request, ['admin']);
  const b = await readJson(request);
  const email = String(b.email || '').trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw L.err(400, 'Valid email required.');
  if (String(b.password || '').length < 8) throw L.err(400, 'Password at least 8 characters.');
  const role = ['admin', 'manager', 'viewer', 'customer'].includes(b.role) ? b.role : 'viewer';

  let created;
  try {
    created = await L.sb(env, '/auth/v1/admin/users', {
      method: 'POST',
      body: { email, password: String(b.password), email_confirm: true, user_metadata: { name: String(b.name || email).trim() } },
    });
  } catch (e) {
    if (/already/i.test(String(e.message))) throw L.err(409, 'Email already registered.');
    throw e;
  }
  await L.rest.update(env, 'profiles', { id: created.id }, { role, phone: String(b.phone || '') }, true);
  L.invalidateAuthCache(created.id);
  if (ctx) ctx.waitUntil(L.logActivity(env, u.email, 'staff_created', `${role}: ${email}`));
  return L.json({ ok: true, id: created.id });
});

route('PUT', '/api/admin/users/:id', async ({ env, request, g, ctx }) => {
  const u = await L.requireAuth(env, request, ['admin']);
  const b = await readJson(request);
  const prow = (await L.rest.get(env, 'profiles', { id: `eq.${g.id}`, select: '*' }))[0];
  if (!prow) throw L.err(404, 'Not found');
  if (prow.id === u.id && b.role && b.role !== 'admin') throw L.err(400, 'You cannot remove your own admin role.');
  const patch = {};
  if (b.role && ['admin', 'manager', 'viewer', 'customer'].includes(b.role)) patch.role = b.role;
  if (typeof b.name === 'string' && b.name.trim()) patch.name = b.name.trim();
  if (typeof b.phone === 'string') patch.phone = b.phone.trim();
  if (Object.keys(patch).length) {
    await L.rest.update(env, 'profiles', { id: prow.id }, patch, true);
    L.invalidateAuthCache(prow.id); /* a role change must take effect at once */
  }
  if (b.password) {
    if (String(b.password).length < 8) throw L.err(400, 'Password at least 8 characters.');
    await L.sb(env, `/auth/v1/admin/users/${prow.id}`, { method: 'PUT', body: { password: String(b.password) } });
  }
  if (ctx) ctx.waitUntil(L.logActivity(env, u.email, 'user_updated', `#${prow.id}`));
  return L.json({ ok: true });
});

route('DELETE', '/api/admin/users/:id', async ({ env, request, g, ctx }) => {
  const u = await L.requireAuth(env, request, ['admin']);
  if (g.id === u.id) throw L.err(400, 'You cannot delete your own account.');
  const prow = (await L.rest.get(env, 'profiles', { id: `eq.${g.id}`, select: 'id,email' }))[0];
  if (!prow) throw L.err(404, 'Not found');
  await L.sb(env, `/auth/v1/admin/users/${g.id}`, { method: 'DELETE' });
  if (ctx) ctx.waitUntil(L.logActivity(env, u.email, 'user_deleted', `#${g.id} (${prow.email})`));
  return L.json({ ok: true });
});

/* ---------------- testimonials management ---------------- */
route('GET', '/api/admin/testimonials', async ({ env, request }) => {
  await L.staff(env, request);
  const rows = await L.rest.get(env, 'testimonials', { select: '*', order: 'id.desc' });
  return L.json((rows || []).sort((a, b) => (a.status === 'pending' ? -1 : 0) - (b.status === 'pending' ? -1 : 0))
    .map((t) => ({ ...t, text: t.body })));
});

route('POST', '/api/admin/testimonials', async ({ env, request }) => {
  await L.writeStaff(env, request);
  const b = await readJson(request);
  if (!b.name || !b.text) throw L.err(400, 'Name and testimonial text are required.');
  const saved = await L.rest.insert(env, 'testimonials', {
    name: String(b.name).trim(),
    location: String(b.location || ''),
    rating: Math.min(Math.max(+(b.rating) || 5, 1), 5),
    body: String(b.text).trim(),
    status: b.status === 'approved' ? 'approved' : 'pending',
    vehicle_label: String(b.vehicle_label || ''),
  });
  return L.json({ ok: true, id: saved && saved.id });
});

route('PUT', '/api/admin/testimonials/:id', async ({ env, request, g }) => {
  await L.writeStaff(env, request);
  const b = await readJson(request);
  if (b.status && ['pending', 'approved', 'rejected'].includes(b.status)) {
    await L.rest.update(env, 'testimonials', { id: `eq.${+g.id || 0}` }, { status: b.status }, true);
  }
  return L.json({ ok: true });
});

route('DELETE', '/api/admin/testimonials/:id', async ({ env, request, g }) => {
  await L.writeStaff(env, request);
  await L.rest.del(env, 'testimonials', { id: `eq.${+g.id || 0}` });
  return L.json({ ok: true });
});

/* ---------------- banners ---------------- */
/* GET /api/promotions — active promotional slides for the site-wide strip
 * (admin banners, newest columns optional until migration 00015 is run) */
route('GET', '/api/promotions', async ({ env }) => {
  const rows = await L.rest.get(env, 'banners', { select: '*', active: 'eq.true', order: 'position.asc,id.asc', limit: '20' }).catch(() => []);
  const slides = ((rows || []).map((b) => ({
    id: b.id, title: String(b.title || ''), subtitle: String(b.subtitle || ''),
    image: String(b.image || ''), videoUrl: String(b.video_url || ''), link: String(b.link || ''),
    pages: String(b.pages || 'all'), position: b.position || 0,
  }))).slice(0, 5);
  let covers = [];
  try {
    const vs = await L.rest.get(env, 'vehicles', { select: 'cover_full,cover', status: 'eq.published', order: 'updated_at.desc', limit: '12' });
    covers = ((vs || []).map((v) => v.cover_full || v.cover || '').filter(Boolean)).slice(0, 5);
  } catch {}
  return L.json({ ok: true, slides, covers });
});

const PROMO_PAGES = ['all', 'home', 'showroom', 'vehicle', 'videos', 'sourcing', 'international', 'compare', 'about', 'contact', 'account', 'checkout', 'bank'];
function cleanPromoPages(v) {
  const parts = String(v == null ? 'all' : v).split(',').map((x) => x.trim().toLowerCase()).filter((x) => PROMO_PAGES.includes(x));
  return (parts.length ? [...new Set(parts)] : ['all']).join(',');
}
function cleanPromoVideo(v) {
  const s = String(v || '').trim().slice(0, 600);
  if (!s) return '';
  return /^(https?:\/\/|\/media\/|\/assets\/)/i.test(s) ? s : '';
}

route('GET', '/api/admin/banners', async ({ env, request }) => {
  await L.staff(env, request);
  const rows = await L.rest.get(env, 'banners', { select: '*', order: 'position.asc,id.asc' });
  return L.json((rows || []).map((b) => ({ ...b, active: !!b.active })));
});

route('POST', '/api/admin/banners', async ({ env, request }) => {
  await L.writeStaff(env, request);
  const b = await readJson(request);
  const base = {
    title: String(b.title || 'New banner'), subtitle: String(b.subtitle || ''),
    image: String(b.image || ''), link: String(b.link || ''),
    position: +b.position || 0, active: b.active !== false,
  };
  const ext = { pages: cleanPromoPages(b.pages), video_url: cleanPromoVideo(b.videoUrl) };
  try {
    const saved = await L.rest.insert(env, 'banners', { ...base, ...ext });
    return L.json({ ok: true, id: saved && saved.id });
  } catch (e) {
    /* migration 00015 not run yet: create with legacy columns instead */
    if (!/pages|video_url|column/i.test(String(e && e.message || e))) throw e;
    const saved = await L.rest.insert(env, 'banners', base);
    return L.json({ ok: true, id: saved && saved.id, warning: 'Run migration 00015 to enable page targeting and video banners.' });
  }
});

route('PUT', '/api/admin/banners/:id', async ({ env, request, g }) => {
  await L.writeStaff(env, request);
  const rows = await L.rest.get(env, 'banners', { id: `eq.${+g.id || 0}`, select: '*' });
  const c = rows && rows[0];
  if (!c) throw L.err(404, 'Not found');
  const b = await readJson(request);
  const patch = {};
  if (b.title != null) patch.title = String(b.title);
  if (b.subtitle != null) patch.subtitle = String(b.subtitle);
  if (b.image != null) patch.image = String(b.image);
  if (b.link != null) patch.link = String(b.link);
  if (b.position != null) patch.position = +b.position || 0;
  if (b.active != null) patch.active = !!b.active;
  if (b.pages != null) patch.pages = cleanPromoPages(b.pages);
  if (b.videoUrl != null) patch.video_url = cleanPromoVideo(b.videoUrl);
  if (Object.keys(patch).length) {
    try {
      await L.rest.update(env, 'banners', { id: c.id }, patch, true);
    } catch (e) {
      if (!/pages|video_url|column/i.test(String(e && e.message || e))) throw e;
      const legacy = { ...patch };
      delete legacy.pages; delete legacy.video_url;
      if (Object.keys(legacy).length) await L.rest.update(env, 'banners', { id: c.id }, legacy, true);
      return L.json({ ok: true, warning: 'Run migration 00015 to enable page targeting and video banners.' });
    }
  }
  return L.json({ ok: true });
});

route('DELETE', '/api/admin/banners/:id', async ({ env, request, g, ctx }) => {
  await L.writeStaff(env, request);
  const rows = await L.rest.get(env, 'banners', { id: `eq.${+g.id || 0}`, select: '*' });
  const c = rows && rows[0];
  if (!c) throw L.err(404, 'Not found');
  await L.rest.del(env, 'banners', { id: c.id });
  if (ctx) ctx.waitUntil(L.storageDelete(env, [c.image]));
  return L.json({ ok: true });
});

route('PUT', '/api/admin/banners/:id/image', async ({ env, request, g, ctx }) => {
  await L.writeStaff(env, request);
  const rows = await L.rest.get(env, 'banners', { id: `eq.${+g.id || 0}`, select: '*' });
  if (!rows || !rows.length) throw L.err(404, 'Not found');
  const BANNER_TYPES = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp', 'image/gif': 'gif' };
  const ct = String(request.headers.get('content-type') || '').split(';')[0].trim().toLowerCase();
  const ext = BANNER_TYPES[ct];
  if (!ext) throw L.err(400, 'Banner image must be a JPEG, PNG, WebP or GIF image.');
  if (+(request.headers.get('content-length') || 0) > 10 * 1024 * 1024) throw L.err(413, 'Maximum 10 MB for banner images.');
  const objectPath = `banner-${g.id}-${Date.now().toString(36)}.${ext}`;
  const publicUrl = await L.storageUpload(env, 'banners', objectPath, request.body, ct, true);
  await L.rest.update(env, 'banners', { id: +g.id || 0 }, { image: publicUrl }, true);
  if (ctx) ctx.waitUntil(L.logActivity(env, 'system', 'banner_uploaded', objectPath));
  return L.json({ ok: true, image: publicUrl });
});

/* PUT /api/admin/banners/:id/video — upload a promotional video file */
route('PUT', '/api/admin/banners/:id/video', async ({ env, request, g, ctx }) => {
  await L.writeStaff(env, request);
  const rows = await L.rest.get(env, 'banners', { id: `eq.${+g.id || 0}`, select: '*' });
  if (!rows || !rows.length) throw L.err(404, 'Not found');
  const VT = { 'video/mp4': 'mp4', 'video/webm': 'webm', 'video/quicktime': 'mov' };
  const ct = String(request.headers.get('content-type') || '').split(';')[0].trim().toLowerCase();
  const ext = VT[ct];
  if (!ext) throw L.err(400, 'Promotional video must be MP4, WebM or MOV.');
  if (+(request.headers.get('content-length') || 0) > 50 * 1024 * 1024) throw L.err(413, 'Maximum 50 MB for promotional videos.');
  const objectPath = `banner-video-${g.id}-${Date.now().toString(36)}.${ext}`;
  const publicUrl = await L.storageUpload(env, 'banners', objectPath, request.body, ct, true);
  try {
    await L.rest.update(env, 'banners', { id: +g.id || 0 }, { video_url: publicUrl }, true);
  } catch (e) {
    if (!/video_url|column/i.test(String(e && e.message || e))) throw e;
    return L.json({ ok: true, videoUrl: publicUrl, warning: 'Run migration 00015 so the video is stored on the banner.' });
  }
  if (ctx) ctx.waitUntil(L.logActivity(env, 'system', 'banner_video_uploaded', objectPath));
  return L.json({ ok: true, videoUrl: publicUrl });
});

/* ---------------- orders ---------------- */
route('GET', '/api/admin/orders', async ({ env, request }) => {
  await L.staff(env, request);
  const rows = await L.rest.get(env, 'orders', { select: '*,vehicles(slug,brand,model,year)', order: 'id.desc', limit: '300' });
  const stages = ORDER_STAGES.map((s) => ({ key: s.key, label: s.label }));
  return L.json((rows || []).map((o) => ({
    ...orderOut(o),
    id: o.id, type: o.type, status: o.status, notes: o.notes, createdAt: o.created_at,
    customer: (orderNotes(o).payment && orderNotes(o).payment.customer) || (orderNotes(o).reservation && orderNotes(o).reservation.customer) || {},
    vehicleTitle: o.vehicles ? `${o.vehicles.brand} ${o.vehicles.model} ${o.vehicles.year}` : '',
    stages,
  })));
});

route('PUT', '/api/admin/orders/:id', async ({ env, request, g, ctx }) => {
  await L.staff(env, request, ['admin', 'manager']);
  const b = await readJson(request);
  const patch = {};
  if (b.status && ['new', 'deposit_paid', 'in_progress', 'completed', 'cancelled'].includes(b.status)) patch.status = b.status;
  if (typeof b.notes === 'string') patch.notes = b.notes.slice(0, 2000);
  if (!Object.keys(patch).length) return L.json({ ok: true });
  const before = (await L.rest.get(env, 'orders', { id: `eq.${+g.id || 0}`, select: '*' }).catch(() => []))[0];
  await L.rest.update(env, 'orders', { id: `eq.${+g.id || 0}` }, patch, true);
  /* real inventory follows the order lifecycle */
  if (patch.status === 'deposit_paid' || patch.status === 'completed') {
    const or = (await L.rest.get(env, 'orders', { id: `eq.${+g.id || 0}`, select: 'vehicle_id' }))[0];
    if (or) {
      await L.rest.update(env, 'vehicles', { id: or.vehicle_id }, {
        status: patch.status === 'completed' ? 'sold' : 'reserved',
        updated_at: new Date().toISOString(),
      }, true);
    }
  }
  if (ctx && patch.status && before && before.status !== patch.status) {
    ctx.waitUntil(aiCustomer.notifyOrderUpdate(env, g.id, patch.status)
      .catch((e) => console.error('AI order notification failed:', e && e.message)));
  }
  return L.json({ ok: true });
});

/* ============================================================ BANK ACCOUNTS
   The dealership's own receiving accounts for manual bank transfers, managed
   entirely from the admin dashboard. They live in the settings table under
   "bank_account:<id>" so no database migration is required, and the public
   settings whitelist keeps them out of every public API response.
   ======================================================================== */
const BA_PREFIX = 'bank_account:';
const BA_CURRENCIES = ['USD', 'GBP', 'EUR', 'NGN', 'ZAR', 'KES', 'GHS', 'EGP', 'TZS', 'UGX', 'AED', 'SAR', 'QAR', 'KWD', 'OMR', 'BHD', 'CAD', 'AUD', 'NZD', 'JPY', 'CHF', 'CNY', 'HKD', 'SGD', 'INR', 'PKR', 'LKR', 'BDT', 'NPR', 'THB', 'MYR', 'IDR', 'PHP', 'VND', 'BRL', 'MXN', 'ARS', 'CLP', 'COP', 'TRY', 'PLN', 'CZK', 'SEK', 'NOK', 'DKK', 'ISK', 'RON', 'HUF'];
const BA_TYPES = ['current', 'savings', 'checking', 'business', 'domiciliary', 'foreign currency'];

async function readBankAccounts(env, onlyActive) {
  const rows = await L.rest.get(env, 'settings', { key: `like.${BA_PREFIX}%` }).catch(() => []);
  const out = [];
  for (const r of rows || []) {
    let a; try { a = JSON.parse(r.value); } catch { continue; }
    if (!a || !a.id) continue;
    if (onlyActive && a.active === false) continue;
    out.push(a);
  }
  return out.sort((x, y) => String(x.currency || '').localeCompare(String(y.currency || '')) || String(x.bankName || '').localeCompare(String(y.bankName || '')));
}
function cleanBankAccount(input, existing) {
  const b = input || {};
  const s = (v, max = 200) => (v == null ? '' : String(v).trim().slice(0, max));
  const currency = s(b.currency, 4).toUpperCase() || (existing && existing.currency) || 'USD';
  return {
    id: (existing && existing.id) || crypto.randomUUID(),
    label: s(b.label, 60) || (existing && existing.label) || '',
    bankName: s(b.bankName, 120),
    accountName: s(b.accountName, 120),
    accountNumber: s(b.accountNumber, 60),
    routingNumber: s(b.routingNumber, 40),
    accountType: BA_TYPES.includes(s(b.accountType, 30)) ? s(b.accountType, 30) : 'current',
    currency: BA_CURRENCIES.includes(currency) ? currency : 'USD',
    country: s(b.country, 60),
    branch: s(b.branch, 120),
    swift: s(b.swift, 20).toUpperCase(),
    iban: s(b.iban, 40).toUpperCase(),
    instructions: s(b.instructions, 2000),
    active: b.active === undefined ? (existing ? existing.active !== false : true) : !!b.active,
    createdAt: (existing && existing.createdAt) || new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  };
}
/* what a customer is allowed to see of an account */
function publicBankAccount(a) {
  return {
    id: a.id, label: a.label, bankName: a.bankName, accountName: a.accountName,
    accountNumber: a.accountNumber, routingNumber: a.routingNumber || '',
    accountType: a.accountType, currency: a.currency,
    country: a.country, branch: a.branch, swift: a.swift, iban: a.iban,
    instructions: a.instructions,
  };
}

route('GET', '/api/admin/bank-accounts', async ({ env, request }) => {
  await L.staff(env, request);
  return L.json({ accounts: await readBankAccounts(env, false), currencies: BA_CURRENCIES, types: BA_TYPES });
});

route('POST', '/api/admin/bank-accounts', async ({ env, request, ctx }) => {
  const u = await L.writeStaff(env, request);
  const b = await readJson(request);
  const a = cleanBankAccount(b, null);
  if (!a.bankName || !a.accountName || !a.accountNumber) {
    throw L.err(400, 'Bank name, account holder name and account number are required.');
  }
  await L.rest.insert(env, 'settings', { key: BA_PREFIX + a.id, value: JSON.stringify(a) })
    .catch(async () => {
      /* the row already exists (same id) - update it instead */
      await L.rest.update(env, 'settings', { key: BA_PREFIX + a.id }, {
        value: JSON.stringify(a), updated_at: new Date().toISOString(),
      }, true);
    });
  if (ctx) ctx.waitUntil(L.logActivity(env, u.email, 'bank_account_created',
    `${a.bankName} ${a.currency} ****${String(a.accountNumber).slice(-4)}`));
  return L.json({ ok: true, account: a });
});

route('PUT', '/api/admin/bank-accounts/:id', async ({ env, request, g, ctx }) => {
  const u = await L.writeStaff(env, request);
  const b = await readJson(request);
  const existing = (await readBankAccounts(env, false)).find((x) => x.id === g.id);
  if (!existing) throw L.err(404, 'Bank account not found.');
  const a = cleanBankAccount(b, existing);
  if (!a.bankName || !a.accountName || !a.accountNumber) {
    throw L.err(400, 'Bank name, account holder name and account number are required.');
  }
  await L.rest.update(env, 'settings', { key: BA_PREFIX + a.id }, {
    value: JSON.stringify(a), updated_at: new Date().toISOString(),
  }, true);
  if (ctx) ctx.waitUntil(L.logActivity(env, u.email, 'bank_account_updated',
    `${a.bankName} ${a.currency} ****${String(a.accountNumber).slice(-4)}${a.active ? '' : ' (deactivated)'}`));
  return L.json({ ok: true, account: a });
});

route('DELETE', '/api/admin/bank-accounts/:id', async ({ env, request, g, ctx }) => {
  const u = await L.writeStaff(env, request);
  const existing = (await readBankAccounts(env, false)).find((x) => x.id === g.id);
  if (!existing) throw L.err(404, 'Bank account not found.');
  await L.rest.del(env, 'settings', { key: BA_PREFIX + g.id });
  if (ctx) ctx.waitUntil(L.logActivity(env, u.email, 'bank_account_deleted',
    `${existing.bankName} ${existing.currency} ****${String(existing.accountNumber).slice(-4)}`));
  return L.json({ ok: true });
});

/* ---------------- customer facing: active accounts for a currency -------- */
route('GET', '/api/payment-methods/bank-accounts', async ({ env, q }) => {
  const currency = String(q('currency') || '').toUpperCase();
  const all = await readBankAccounts(env, true);
  const accounts = currency ? all.filter((a) => a.currency === currency) : all;
  return L.json({
    accounts: accounts.map(publicBankAccount),
    currencies: [...new Set([...BA_CURRENCIES, ...all.map((a) => a.currency)])],
    activeCurrencies: [...new Set(all.map((a) => a.currency))],
  });
});

/* ============================================================== PAYMENTS
   Two payment methods: Flutterwave (online — verified by the Flutterwave API
   on return from the checkout page) and a manual bank transfer (our verified
   company accounts — verified by staff). A payment is NEVER confirmed
   automatically: only a staff member can confirm a bank transfer after
   checking the money arrived, and a Flutterwave payment only after Flutterwave
   reports it successful.
   ======================================================================== */
const PAY_STATUSES = ['awaiting_payment', 'payment_submitted', 'under_verification', 'confirmed', 'rejected', 'refunded'];
const PAY_LABEL = {
  awaiting_payment: 'Awaiting Payment',
  payment_submitted: 'Payment Submitted',
  under_verification: 'Under Verification',
  confirmed: 'Payment Verified',
  rejected: 'Payment Rejected',
  refunded: 'Refunded',
};
/* The orders table only allows a fixed set of values, so the payment status is
 * kept in the notes and mirrored onto the order row. The notes are the
 * authority; the order status is only a summary. */
const ORDER_STATUS_FOR_PAYMENT = {
  awaiting_payment: 'new',
  payment_submitted: 'in_progress',
  under_verification: 'in_progress',
  confirmed: 'completed',
  rejected: 'cancelled',
  refunded: 'cancelled',
};
const PAYMENT_STATUS_FROM_ORDER = {
  new: 'awaiting_payment',
  in_progress: 'payment_submitted',
  deposit_paid: 'payment_submitted',
  completed: 'confirmed',
  cancelled: 'rejected',
};
function readPayment(row) {
  let p = null;
  try { p = JSON.parse(row.notes || '{}').payment || null; } catch { p = null; }
  const status = PAY_STATUSES.includes(p && p.status) ? p.status : (PAYMENT_STATUS_FROM_ORDER[row.status] || 'awaiting_payment');
  return {
    id: row.id, vehicleId: row.vehicle_id, userId: row.user_id,
    amount: Number(row.amount || 0), currency: row.currency || 'USD',
    status,
    statusLabel: PAY_LABEL[status] || PAY_LABEL.awaiting_payment,
    createdAt: row.created_at, payment: p || {},
  };
}
function newReference() {
  const d = new Date();
  const stamp = `${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, '0')}${String(d.getDate()).padStart(2, '0')}`;
  const rand = (crypto.randomUUID() || '').replace(/-/g, '').slice(0, 8).toUpperCase();
  return `DMG-${stamp}-${rand}`;
}

/* Payment emails. They never block a payment: if no provider key is
 * configured the buyer still sees everything on screen and the staff still
 * see it in the dashboard. */
async function paymentEmail(env, to, subject, text) {
  const recipient = String(to || '').trim();
  if (!recipient || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(recipient)) return { sent: false, reason: 'no valid recipient' };
  try {
    const rendered = emailService.renderEmail({
      businessName: 'DM Motor Group', teamName: 'Customer Relations Team', subject, text,
    });
    const sent = await emailService.sendEmail(env, L.rest, { to: recipient, subject, text, html: rendered.html });
    return { sent: true, provider: sent && sent.provider };
  } catch (e) {
    return { sent: false, reason: String((e && e.message) || e).slice(0, 200) };
  }
}
async function dealershipEmail(env) {
  const rows = await L.rest.get(env, 'settings', { key: 'in.(email_sales,email)', select: 'key,value' }).catch(() => []);
  for (const r of rows || []) if (r.value && /@/.test(r.value)) return r.value;
  return '';
}

/* One safe resolver for every purchase entry point. It accepts the numeric id
 * or the slug, and refuses vehicles that are not actually for sale. */
async function checkoutVehicle(env, input, { requirePrice = true } = {}) {
  const rawId = String(input && input.vehicleId != null ? input.vehicleId : '').trim();
  const slug = String((input && input.slug) || '').trim().toLowerCase();
  if (!/^\d+$/.test(rawId) && !slug) throw L.err(400, 'No vehicle was selected. Please choose a vehicle from the showroom.');
  const filter = /^\d+$/.test(rawId) ? { id: `eq.${Number(rawId)}` } : { slug: `eq.${imp(slug)}` };
  let rows;
  try {
    rows = await L.rest.get(env, 'vehicles', {
      ...filter, select: 'id,slug,brand,model,year,price,currency,status,vin,inspection_report',
    });
  } catch {
    throw Object.assign(L.err(503, 'Vehicle information is temporarily unavailable. Please try again shortly.'), { expose: true });
  }
  const vehicle = rows && rows[0];
  if (!vehicle) throw L.err(404, 'That vehicle could not be found. Please open the vehicle again from the showroom.');
  /* the id and the slug must identify the SAME car - a stale or edited link can
   * never send a customer to pay for a different vehicle */
  if (slug && String(vehicle.slug || '').toLowerCase() !== slug) throw L.err(409, 'The vehicle in this checkout does not match the link you opened. Please open the vehicle again from the showroom.');
  if (vehicle.status === 'reserved') throw L.err(409, `${vehicle.brand} ${vehicle.model} ${vehicle.year} is reserved for another buyer and cannot be purchased online.`);
  if (vehicle.status === 'sold') throw L.err(409, `${vehicle.brand} ${vehicle.model} ${vehicle.year} has been sold.`);
  if (vehicle.status === 'coming_soon') throw L.err(409, `${vehicle.brand} ${vehicle.model} ${vehicle.year} is coming soon and is not available for purchase yet.`);
  if (vehicle.status === 'draft' || vehicle.status === 'under_verification') throw L.err(409, `${vehicle.brand} ${vehicle.model} ${vehicle.year} is under verification and cannot be purchased yet.`);
  if (vehicle.status !== 'published') throw L.err(409, `${vehicle.brand} ${vehicle.model} ${vehicle.year} is not available for purchase right now.`);
  /* demonstration inventory can never be bought online: it becomes
   * purchasable only when a genuine vehicle replaces it (admin clears
   * the demonstration flag after verifying the real car's documents) */
  const spec = L.parseInspection(vehicle.inspection_report).spec || {};
  if (spec.isDemo === 'true' || spec.isDemo === true) throw L.err(409, `${vehicle.brand} ${vehicle.model} ${vehicle.year} is a demonstration listing and cannot be purchased online. Please contact the dealership to enquire about this model.`);
  if (requirePrice && !(Number(vehicle.price) > 0)) throw L.err(400, 'This vehicle has no confirmed selling price yet. Please contact the dealership rather than making a payment.');
  return vehicle;
}
const DELIVERY_METHODS = ['collection', 'delivery_quoted', 'international_shipping'];
function deliveryInfo(b) {
  const method = String((b && b.deliveryMethod) || '').trim();
  return {
    deliveryMethod: DELIVERY_METHODS.includes(method) ? method : 'delivery_quoted',
    address: String(b.address || '').trim().slice(0, 300),
    city: String(b.city || '').trim().slice(0, 120),
    state: String(b.state || '').trim().slice(0, 120),
    zip: String(b.zip || '').trim().slice(0, 30),
    country: String(b.country || '').trim().slice(0, 120),
    notes: String(b.deliveryNotes || '').trim().slice(0, 500),
  };
}

route('POST', '/api/payments', async ({ env, request, ip, ctx }) => {
  const b = await readJson(request);
  const vehicle = await checkoutVehicle(env, b);
  const vehicleId = vehicle.id;
  const name = String(b.name || '').trim().slice(0, 120);
  const email = String(b.email || '').trim().slice(0, 160).toLowerCase();
  if (!name || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) {
    throw L.err(400, 'Please give your name and a valid email address so we can send you the payment details.');
  }
  const currency = String(vehicle.currency || 'USD').toUpperCase().slice(0, 4);
  const amount = Number(vehicle.price);
  if (b.amount != null && Math.abs(Number(b.amount) - amount) > 0.01) throw L.err(400, 'The payment amount must match the vehicle selling price.');
  if (!(amount > 0)) throw L.err(400, 'This vehicle has no confirmed selling price yet. Please contact the dealership.');

  const accounts = await readBankAccounts(env, true);
  const chosen = b.accountId ? accounts.find((a) => a.id === b.accountId) : null;
  if (!chosen) throw L.err(400, 'That payment account is not available. Please pick one of the active accounts.');
  if (chosen.currency !== currency) {
    throw L.err(400, `That account is a ${chosen.currency} account. Please choose a ${currency} account.`);
  }

  const priorRows = await L.rest.get(env, 'orders', {
    vehicle_id: `eq.${vehicleId}`, type: 'eq.purchase', select: 'id,notes,status', order: 'id.desc', limit: '30',
  }).catch(() => []);
  const prior = (priorRows || []).find((o) => {
    try {
      const p = JSON.parse(o.notes || '{}').payment || {};
      return p.method === 'manual_bank_transfer' && p.customer && p.customer.email === email
        && o.status !== 'cancelled' && p.status !== 'rejected' && p.status !== 'refunded';
    } catch { return false; }
  });
  const reference = prior ? (JSON.parse(prior.notes || '{}').payment.reference || newReference()) : newReference();
  const u = await L.authUser(env, request);
  const notes = JSON.stringify({
    payment: {
      method: 'manual_bank_transfer',
      reference,
      bankAccountId: chosen.id,
      bankName: chosen.bankName,
      accountName: chosen.accountName,
      accountNumber: chosen.accountNumber,
      routingNumber: chosen.routingNumber || '',
      accountType: chosen.accountType,
      bankCurrency: chosen.currency,
      country: chosen.country,
      branch: chosen.branch,
      swift: chosen.swift,
      iban: chosen.iban,
      instructions: chosen.instructions,
      customer: { name, email, phone: String(b.phone || '').trim().slice(0, 60), ...deliveryInfo(b) },
      vehicle: { id: vehicle.id, slug: vehicle.slug, brand: vehicle.brand, model: vehicle.model, year: vehicle.year, price: Number(vehicle.price), currency: vehicle.currency },
      paidAmount: amount,
      submittedAt: '', receiptUrl: '', receiptPath: '', receiptName: '',
      reviewedAt: '', reviewedBy: '', reviewNote: '',
    },
  });
  let row;
  if (prior) {
    const priorStatus = readPayment(prior).status;
    /* never reset a paid order, and never wipe a receipt the customer
       already submitted: those orders are returned exactly as they are */
    if (priorStatus === 'confirmed') {
      return L.json({ ok: true, alreadyPaid: true, reference, id: prior.id, amount: Number(prior.amount || amount), currency: prior.currency || currency });
    }
    if (priorStatus === 'payment_submitted' || priorStatus === 'under_verification') {
      return L.json({ ok: true, reference, id: prior.id, amount: Number(prior.amount || amount), currency: prior.currency || currency,
        message: 'Your transfer receipt is already with our accounts team — they are verifying it.' });
    }
    /* a fresh attempt: rewrite the payment payload AND reopen the order so
       the customer can transfer and upload again */
    await L.rest.update(env, 'orders', { id: `eq.${prior.id}` },
      { notes, status: ORDER_STATUS_FOR_PAYMENT.awaiting_payment }, true);
    row = { id: prior.id };
  } else {
    row = await L.rest.insert(env, 'orders', {
      vehicle_id: vehicleId, user_id: u ? u.id : null, type: 'purchase',
      amount, currency, status: ORDER_STATUS_FOR_PAYMENT.awaiting_payment, notes,
    });
  }
  if (ctx) ctx.waitUntil(L.logActivity(env, 'customer', 'payment_created', `${reference} - ${vehicle.brand} ${vehicle.model}`));
  if (ctx && u && u.id) ctx.waitUntil(L.sendNotification(env, u.id, 'Order received', `Order ${reference} for the ${vehicle.brand} ${vehicle.model} ${vehicle.year} is recorded. Transfer ${currency} ${Number(amount).toLocaleString()} quoting your reference, then upload your receipt.`, '/account'));
  if (ctx) ctx.waitUntil(paymentEmail(env, email,
    `Your bank transfer details for the ${vehicle.brand} ${vehicle.model}`,
    `Dear ${name},\n\nThank you. Here are the bank transfer details for the ${vehicle.brand} ${vehicle.model} ${vehicle.year}.\n\n`
    + `Amount to transfer: ${currency} ${amount.toLocaleString()}\n`
    + `Bank: ${chosen.bankName}${chosen.branch ? ' - ' + chosen.branch : ''}\n`
    + `Account name: ${chosen.accountName}\n`
    + `Account number: ${chosen.accountNumber}\n`
    + (chosen.iban ? `IBAN: ${chosen.iban}\n` : '')
    + (chosen.swift ? `SWIFT / BIC: ${chosen.swift}\n` : '')
    + `Your transaction reference: ${reference}\n\n`
    + (chosen.instructions ? chosen.instructions + '\n\n' : '')
    + `Please quote the reference with your transfer and upload the receipt on the vehicle page.\n\n`
    + `We never confirm a payment automatically: our accounts team checks the money in our bank account and then confirms your order.\n\n`
    + `Kind regards,\nDM Motor Group`));
  return L.json({
    ok: true, reference, id: row.id, amount, currency, fees: 0,
    vehicle: { id: vehicle.id, slug: vehicle.slug, brand: vehicle.brand, model: vehicle.model, year: vehicle.year, price: Number(vehicle.price), currency: vehicle.currency },
    account: publicBankAccount(chosen),
    instructions: chosen.instructions,
    message: 'Transfer the exact amount to the account below, then upload your receipt. Our accounts team verifies every payment by hand.',
  });
});

route('POST', '/api/payments/:id/receipt', async ({ env, request, g, url, ctx }) => {
  const reference = String(url.searchParams.get('reference') || '').trim();
  const rows = await L.rest.get(env, 'orders', { id: `eq.${+g.id || 0}`, type: 'eq.purchase', select: '*' }).catch(() => []);
  const row = (rows || [])[0];
  if (!row) throw L.err(404, 'Payment not found.');
  const pay = readPayment(row).payment;
  if (!pay.reference) throw L.err(404, 'Payment not found.');
  if (!reference || reference !== pay.reference) throw L.err(403, 'The transaction reference does not match.');
  if (pay.status === 'confirmed') throw L.err(409, 'This payment has already been confirmed by our accounts team.');
  if (pay.status === 'rejected') throw L.err(409, 'This payment was rejected. Please contact the dealership for help.');
  /* duplicate protection */
  if (['payment_submitted', 'under_verification'].includes(pay.status)) throw L.err(409, 'Your payment confirmation has already been submitted and is awaiting verification. Please wait for our accounts team to review it.');
  const fileName = String(url.searchParams.get('fileName') || 'receipt.jpg').slice(0, 120);
  /* details the customer entered with the receipt */
  const customerReference = String(url.searchParams.get('customerReference') || '').trim().slice(0, 120);
  const amountTransferred = Number(url.searchParams.get('amountTransferred') || 0) || 0;
  const paymentDate = String(url.searchParams.get('paymentDate') || '').trim().slice(0, 30);
  const paymentNotes = String(url.searchParams.get('paymentNotes') || '').trim().slice(0, 1000);
  if (!customerReference) throw L.err(400, 'Please enter the payment reference.');
  if (!(amountTransferred > 0)) throw L.err(400, 'Please enter the amount you transferred.');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(paymentDate)) throw L.err(400, 'Please enter the date of your payment.');
  const ext = (fileName.toLowerCase().match(/\.([a-z0-9]+)$/i) || [])[1] || 'jpg';
  const allowed = ['jpg', 'jpeg', 'png', 'webp', 'pdf'];
  if (!allowed.includes(ext)) throw L.err(400, 'Upload a JPG, JPEG, PNG or PDF receipt.');
  const declared = +(request.headers.get('content-length') || 0);
  if (declared > 8 * 1024 * 1024) throw L.err(413, 'The receipt file must be 8 MB or smaller.');
  if (declared <= 0) throw L.err(400, 'Please choose your receipt file.');

  await L.storageEnsureBucket(env, 'payment-receipts', false, 8);
  const objectPath = `${pay.reference.replace(/[^A-Z0-9-]/gi, '')}-${Date.now().toString(36)}.${ext}`;
  const contentType = { jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', webp: 'image/webp', pdf: 'application/pdf' }[ext];
  await L.storageUpload(env, 'payment-receipts', objectPath, request.body, contentType, true);

  const next = {
    ...pay,
    receiptPath: objectPath,
    receiptUrl: '',
    receiptName: fileName.slice(0, 120),
    customerReference,
    amountTransferred,
    paymentDate,
    paymentNotes,
    submittedAt: new Date().toISOString(),
    status: 'payment_submitted',
  };
  await L.rest.update(env, 'orders', { id: row.id }, {
    status: ORDER_STATUS_FOR_PAYMENT.payment_submitted,
    notes: JSON.stringify({ payment: next }),
  }, true);
  if (ctx) ctx.waitUntil(L.logActivity(env, 'customer', 'payment_receipt_uploaded', pay.reference));
  if (ctx && row.user_id) ctx.waitUntil(L.sendNotification(env, row.user_id, 'Payment receipt received', `We received your transfer receipt for reference ${pay.reference}. Our accounts team will verify it against the bank account.`, '/account'));
  if (ctx) ctx.waitUntil((async () => {
    const dealer = await dealershipEmail(env);
    if (dealer) {
      await paymentEmail(env, dealer,
        `Payment receipt uploaded - ${pay.reference}`,
        `A customer uploaded a transfer receipt for reference ${pay.reference}.\n\n`
        + `Vehicle: ${row.vehicle_id}\nAmount expected: ${row.currency} ${Number(row.amount || 0).toLocaleString()}\n`
        + `Customer: ${(pay.customer && pay.customer.name) || ''} ${(pay.customer && pay.customer.email) || ''}\n`
        + `Bank account used: ${pay.bankName} ${pay.accountNumber}\n\n`
        + `Please verify the money in the bank account and confirm or reject the payment in the admin dashboard.`);
    }
    await paymentEmail(env, pay.customer && pay.customer.email,
      `We received your payment receipt - ${pay.reference}`,
      `Dear ${(pay.customer && pay.customer.name) || 'customer'},\n\n`
      + `Thank you - we have received your transfer receipt for reference ${pay.reference}.\n`
      + `Our accounts team will verify the payment in our bank account and confirm your order, usually within one working day.\n`
      + `You can check the status any time with your reference ${pay.reference}.\n\nKind regards,\nDM Motor Group`);
  })());
  return L.json({ ok: true, reference: pay.reference, status: 'payment_submitted', statusLabel: PAY_LABEL.payment_submitted });
});

/* =====================================================================
   VEHICLE SOURCING REQUESTS + DEPOSITS
   Stored as JSON records in the settings table (the same durable pattern
   used by the AI vehicle drafts), so no schema change is required.
   ===================================================================== */
const SOURCING_PREFIX = 'sourcing_request:';
const SOURCING_STATUSES = [
  ['awaiting_sourcing_deposit', 'Awaiting Sourcing Deposit'],
  ['payment_submitted', 'Payment Submitted'],
  ['deposit_under_verification', 'Deposit Under Verification'],
  ['deposit_confirmed', 'Deposit Confirmed'],
  ['sourcing_in_progress', 'Vehicle Sourcing in Progress'],
  ['vehicle_found', 'Vehicle Found'],
  ['awaiting_customer_approval', 'Awaiting Customer Approval'],
  ['sourcing_completed', 'Sourcing Completed'],
  ['request_cancelled', 'Request Cancelled'],
  ['refund_processing', 'Refund Processing'],
  ['refunded', 'Refunded'],
];
const sourcingStatusLabel = (s) => (SOURCING_STATUSES.find(([k]) => k === s) || [s, s])[1];
const SOURCING_TERMS = 'The sourcing deposit is refundable if we cannot source a matching vehicle. It is credited in full toward the purchase price when you approve a sourced vehicle. If you cancel before approving a vehicle, the deposit is refunded. Once you approve a vehicle, the deposit is applied to that purchase.';
const sourcingRef = () => `src-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
const sourcingKey = (ref) => SOURCING_PREFIX + String(ref || '').toLowerCase();
const sourcingAll = async (env) => {
  const rows = await L.rest.get(env, 'settings', { key: `like.${SOURCING_PREFIX}%`, select: 'key,value', limit: '1000' }).catch(() => []);
  return (rows || []).map((r) => { try { return JSON.parse(r.value); } catch { return null; } }).filter(Boolean);
};
const sourcingGet = async (env, ref) => {
  const rows = await L.rest.get(env, 'settings', { key: `eq.${sourcingKey(ref)}`, select: 'value' }).catch(() => []);
  try { return rows && rows[0] ? JSON.parse(rows[0].value) : null; } catch { return null; }
};
const sourcingSave = async (env, r) => {
  r.updatedAt = new Date().toISOString();
  await L.rest.rpc(env, 'set_settings', { p: { [sourcingKey(r.reference)]: JSON.stringify(r).slice(0, 100000) } });
};
const sourcingHistory = (r, by, from, to, note = '') => {
  r.history = Array.isArray(r.history) ? r.history : [];
  r.history.push({ at: new Date().toISOString(), by, from: from || '', to: to || '', note: String(note || '').slice(0, 500) });
  r.history = r.history.slice(-60);
};
const sourcingPublic = (r) => ({
  reference: r.reference, status: r.status, statusLabel: sourcingStatusLabel(r.status),
  requestedVehicle: r.requestedVehicle || null,
  customer: { name: r.customer.name, email: (r.customer.email || '').replace(/^(.).*(@.*)$/, '$1***$2') },
  preferences: r.preferences, foundVehicle: r.foundVehicle || null,
  deposit: r.deposit ? {
    amount: r.deposit.amount || 0, currency: r.deposit.currency || 'USD', terms: r.deposit.terms || '',
    termsAcceptedAt: r.deposit.termsAcceptedAt || '', hasReceipt: !!r.deposit.receiptPath,
    customerReference: r.deposit.customerReference || '', amountTransferred: r.deposit.amountTransferred || 0,
    paymentDate: r.deposit.paymentDate || '', submittedAt: r.deposit.submittedAt || '',
    verifiedAt: r.deposit.verifiedAt || '', reviewNote: r.deposit.reviewNote || '',
  } : null,
  quotation: r.quotation || null, customerNote: r.customerNote || '',
  purchaseDeposit: r.purchaseDeposit ? {
    state: r.purchaseDeposit.state, required: r.purchaseDeposit.required, currency: r.purchaseDeposit.currency,
    termsAcceptedAt: r.purchaseDeposit.termsAcceptedAt || '', submittedAt: r.purchaseDeposit.submittedAt || '',
    verifiedAt: r.purchaseDeposit.verifiedAt || '', customerReference: r.purchaseDeposit.customerReference || '',
    amountTransferred: r.purchaseDeposit.amountTransferred || 0,
  } : null,
  history: (r.history || []).map((h) => ({ at: h.at, to: h.to, toLabel: sourcingStatusLabel(h.to), note: h.note || '' })),
  createdAt: r.createdAt, updatedAt: r.updatedAt, approvedAt: r.approvedAt || '',
  balanceDue: r.foundVehicle && Number(r.foundVehicle.price) > 0 ? Math.max(0, Number(r.foundVehicle.price) - Number((r.deposit || {}).amount || 0)) : null,
});

route('POST', '/api/sourcing-requests', async ({ env, request, ip }) => {
  if (!L.rateLimit(`sourcing:${ip || 'x'}`, 6, 3600e3)) throw L.err(429, 'Too many requests. Please try again later.');
  const b = await readJson(request);
  const name = String(b.name || '').trim().slice(0, 120);
  const email = String(b.email || '').trim().toLowerCase().slice(0, 160);
  if (name.length < 2) throw L.err(400, 'Please enter your full name.');
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) throw L.err(400, 'Please enter a valid email address.');
  let source = null;
  if (b.vehicleId) {
    const rows = await L.rest.get(env, 'vehicles', { id: `eq.${+b.vehicleId || 0}`, select: 'id,slug,brand,model,year,status' }).catch(() => []);
    source = rows && rows[0];
  }
  const u = await L.authUser(env, request);
  const reference = sourcingRef();
  const nowIso = new Date().toISOString();
  const r = {
    reference, userId: u ? u.id : null,
    vehicleId: source ? source.id : null,
    requestedVehicle: source ? { id: source.id, slug: source.slug, title: `${source.brand} ${source.model} ${source.year}`, status: source.status } : null,
    customer: { name, email, phone: String(b.phone || '').trim().slice(0, 40) },
    preferences: {
      make: String(b.make || (source ? source.brand : '') || '').trim().slice(0, 80),
      model: String(b.model || (source ? source.model : '') || '').trim().slice(0, 80),
      year: String(b.year || '').trim().slice(0, 20),
      colour: String(b.colour || '').trim().slice(0, 60),
      budget: String(b.budget || '').trim().slice(0, 40),
      requirements: String(b.requirements || '').trim().slice(0, 2000),
    },
    status: 'awaiting_sourcing_deposit',
    deposit: { amount: 0, currency: 'USD', terms: SOURCING_TERMS, termsAcceptedAt: '', receiptUrl: '', receiptPath: '', receiptName: '', customerReference: '', amountTransferred: 0, paymentDate: '', paymentNotes: '', submittedAt: '', verifiedAt: '', verifiedBy: '', reviewNote: '' },
    foundVehicle: null, quotation: null,
    purchaseDeposit: { state: 'not_due', required: 0, currency: 'USD', termsAcceptedAt: '', receiptUrl: '', receiptPath: '', receiptName: '', customerReference: '', amountTransferred: 0, paymentDate: '', paymentNotes: '', submittedAt: '', verifiedAt: '', verifiedBy: '', reviewNote: '' },
    customerNote: '', adminNote: '',
    history: [{ at: nowIso, by: 'system', from: '', to: 'awaiting_sourcing_deposit', note: 'Request received. Our sourcing team will confirm the deposit amount.' }],
    createdAt: nowIso, updatedAt: nowIso, approvedAt: '', completedAt: '',
  };
  await sourcingSave(env, r);
  if (u) await L.sendNotification(env, u.id, 'Sourcing request received', `Your request ${reference} has been received. Our team will confirm the sourcing deposit amount shortly.`, '/sourcing-deposit/' + reference);
  return L.json({ ok: true, reference, status: r.status, statusLabel: sourcingStatusLabel(r.status) });
});

route('GET', '/api/sourcing-requests/lookup', async ({ env, q }) => {
  const ref = String(q('reference') || '').trim();
  if (!ref) throw L.err(400, 'A request reference is required.');
  const r = await sourcingGet(env, ref);
  if (!r) throw L.err(404, 'We could not find a sourcing request with that reference.');
  return L.json(sourcingPublic(r));
});

route('GET', '/api/sourcing-requests/mine', async ({ env, request }) => {
  const u = await L.requireAuth(env, request);
  const all = await sourcingAll(env);
  return L.json({ items: all.filter((r) => r.userId === u.id || r.customer.email === u.email).sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt))).map(sourcingPublic) });
});

route('POST', '/api/sourcing-requests/:reference/accept-terms', async ({ env, g }) => {
  const r = await sourcingGet(env, g.reference);
  if (!r) throw L.err(404, 'Sourcing request not found.');
  r.deposit = r.deposit || {};
  if (!r.deposit.termsAcceptedAt) r.deposit.termsAcceptedAt = new Date().toISOString();
  await sourcingSave(env, r);
  return L.json({ ok: true, acceptedAt: r.deposit.termsAcceptedAt });
});

route('POST', '/api/sourcing-requests/:reference/receipt', async ({ env, request, g, url, ctx }) => {
  const r = await sourcingGet(env, g.reference);
  if (!r) throw L.err(404, 'Sourcing request not found.');
  const kind = String(url.searchParams.get('kind') || 'sourcing') === 'purchase' ? 'purchase' : 'sourcing';
  if (kind === 'purchase') {
    r.purchaseDeposit = r.purchaseDeposit || {};
    if (!(Number(r.purchaseDeposit.required) > 0)) throw L.err(409, 'The 50% purchase deposit has not been requested yet.');
    if (!['due', 'receipt_submitted'].includes(r.purchaseDeposit.state)) throw L.err(409, 'This purchase deposit no longer accepts a receipt.');
  } else {
    if (!(Number(r.deposit && r.deposit.amount) > 0)) throw L.err(409, 'The sourcing deposit amount has not been set yet. Please contact the dealership.');
    if (!['awaiting_sourcing_deposit', 'payment_submitted', 'deposit_under_verification'].includes(r.status)) throw L.err(409, 'This request no longer accepts a deposit receipt.');
  }
  const fileName = String(url.searchParams.get('fileName') || 'receipt.jpg').slice(0, 120);
  const customerReference = String(url.searchParams.get('customerReference') || '').trim().slice(0, 120);
  const amountTransferred = Number(url.searchParams.get('amountTransferred') || 0) || 0;
  const paymentDate = String(url.searchParams.get('paymentDate') || '').trim().slice(0, 30);
  const paymentNotes = String(url.searchParams.get('paymentNotes') || '').trim().slice(0, 1000);
  if (!customerReference) throw L.err(400, 'Please enter the payment reference.');
  if (!(amountTransferred > 0)) throw L.err(400, 'Please enter the amount you transferred.');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(paymentDate)) throw L.err(400, 'Please enter the date of your payment.');
  const ext = (fileName.toLowerCase().match(/\.([a-z0-9]+)$/i) || [])[1] || 'jpg';
  if (!['jpg', 'jpeg', 'png', 'webp', 'pdf'].includes(ext)) throw L.err(400, 'Upload a JPG, JPEG, PNG or PDF receipt.');
  const declared = +(request.headers.get('content-length') || 0);
  if (declared > 8 * 1024 * 1024) throw L.err(413, 'The receipt file must be 8 MB or smaller.');
  if (declared <= 0) throw L.err(400, 'Please choose your receipt file.');
  await L.storageEnsureBucket(env, 'payment-receipts', false, 8);
  const objectPath = `sourcing-${kind}-${String(r.reference).toLowerCase()}-${Date.now().toString(36)}.${ext}`;
  const contentType = { jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', webp: 'image/webp', pdf: 'application/pdf' }[ext];
  await L.storageUpload(env, 'payment-receipts', objectPath, request.body, contentType, true);
  const from = r.status;
  const receipt = { receiptPath: objectPath, receiptUrl: '', receiptName: fileName, customerReference, amountTransferred, paymentDate, paymentNotes, submittedAt: new Date().toISOString() };
  if (kind === 'purchase') {
    r.purchaseDeposit = { ...r.purchaseDeposit, ...receipt, state: 'receipt_submitted' };
    sourcingHistory(r, r.customer.email, from, from, `50% purchase deposit receipt submitted (${customerReference}).`);
    await sourcingSave(env, r);
    if (ctx) ctx.waitUntil(L.logActivity(env, r.customer.email, 'sourcing_purchase_deposit_receipt', `${r.reference} ${customerReference}`));
    if (r.userId) await L.sendNotification(env, r.userId, 'Purchase deposit receipt received', 'Our accounts team will verify the 50% deposit and confirm it by hand.', '/sourcing-deposit/' + r.reference);
    return L.json({ ok: true, reference: r.reference, status: from, statusLabel: sourcingStatusLabel(from), purchaseDepositState: r.purchaseDeposit.state });
  }
  r.deposit = { ...r.deposit, ...receipt };
  r.status = 'payment_submitted';
  sourcingHistory(r, r.customer.email, from, r.status, `Deposit receipt submitted (${customerReference}).`);
  await sourcingSave(env, r);
  if (ctx) ctx.waitUntil(L.logActivity(env, r.customer.email, 'sourcing_deposit_receipt', `${r.reference} ${customerReference}`));
  if (r.userId) await L.sendNotification(env, r.userId, 'Sourcing deposit receipt received', 'Our accounts team will verify your deposit and confirm it by hand.', '/sourcing-deposit/' + r.reference);
  return L.json({ ok: true, reference: r.reference, status: r.status, statusLabel: sourcingStatusLabel(r.status) });
});

/* customer: accept the verified quotation and written purchase terms.
 * The 50% purchase deposit is requested only after this acceptance. */
route('POST', '/api/sourcing-requests/:reference/accept-quotation', async ({ env, request, g }) => {
  const r = await sourcingGet(env, g.reference);
  if (!r) throw L.err(404, 'Sourcing request not found.');
  const quote = r.quotation || {};
  if (!(Number(quote.amount) > 0)) throw L.err(409, 'No verified quotation has been issued yet.');
  const b = await readJson(request);
  if (!b.acceptTerms) throw L.err(400, 'Please accept the quotation and purchase terms to continue.');
  quote.acceptedAt = new Date().toISOString();
  r.quotation = quote;
  r.purchaseDeposit = { ...(r.purchaseDeposit || {}), state: 'due', required: Math.round(Number(quote.amount) * 0.5), currency: quote.currency || 'USD', termsAcceptedAt: new Date().toISOString() };
  sourcingHistory(r, r.customer.email, r.status, r.status, 'Customer accepted the quotation and purchase terms.');
  await sourcingSave(env, r);
  if (r.userId) await L.sendNotification(env, r.userId, 'Quotation accepted', 'The 50% purchase deposit is now due. Payment instructions are on your sourcing page.', '/sourcing-deposit/' + r.reference);
  return L.json({ ok: true, required: r.purchaseDeposit.required, currency: r.purchaseDeposit.currency });
});

route('POST', '/api/sourcing-requests/:reference/customer-action', async ({ env, request, g, ctx }) => {
  const r = await sourcingGet(env, g.reference);
  if (!r) throw L.err(404, 'Sourcing request not found.');
  if (r.status !== 'awaiting_customer_approval') throw L.err(409, 'This request is not awaiting your approval.');
  const b = await readJson(request);
  const note = String(b.note || '').trim().slice(0, 1000);
  const from = r.status;
  if (b.action === 'approve') { r.status = 'sourcing_completed'; r.approvedAt = new Date().toISOString(); r.completedAt = new Date().toISOString(); }
  else if (b.action === 'decline') { r.status = 'sourcing_in_progress'; r.customerNote = note; }
  else throw L.err(400, 'Unknown action.');
  sourcingHistory(r, r.customer.email, from, r.status, note || (b.action === 'approve' ? 'Customer approved the sourced vehicle.' : 'Customer declined the sourced vehicle.'));
  await sourcingSave(env, r);
  if (r.userId) await L.sendNotification(env, r.userId, b.action === 'approve' ? 'Sourced vehicle approved' : 'Sourced vehicle declined', b.action === 'approve' ? 'Our team will contact you about the purchase balance and delivery.' : 'Our team will continue searching for another matching vehicle.', '/sourcing-deposit/' + r.reference);
  return L.json({ ok: true, status: r.status, statusLabel: sourcingStatusLabel(r.status) });
});

route('GET', '/api/admin/sourcing-requests', async ({ env, request }) => {
  await L.staff(env, request);
  const items = (await sourcingAll(env)).sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)));
  return L.json({ items, statuses: SOURCING_STATUSES.map(([key, label]) => ({ key, label })) });
});

route('PUT', '/api/admin/sourcing-requests/:reference', async ({ env, request, g, ctx }) => {
  const u = await L.writeStaff(env, request);
  const r = await sourcingGet(env, g.reference);
  if (!r) throw L.err(404, 'Sourcing request not found.');
  const b = await readJson(request);
  const from = r.status;
  if (b.depositAmount != null) {
    const amount = Number(b.depositAmount);
    if (!(amount >= 0)) throw L.err(400, 'The deposit amount must be a positive number.');
    r.deposit = { ...(r.deposit || {}), amount, currency: String(b.depositCurrency || (r.deposit || {}).currency || 'USD').slice(0, 4) };
    if (b.depositTerms != null) r.deposit.terms = String(b.depositTerms).slice(0, 2000);
  } else if (b.depositTerms != null) {
    r.deposit = { ...(r.deposit || {}), terms: String(b.depositTerms).slice(0, 2000) };
  }
  if (b.status != null) {
    if (!SOURCING_STATUSES.some(([k]) => k === b.status)) throw L.err(400, 'Unknown sourcing status.');
    r.status = b.status;
  }
  if (b.customerNote != null) r.customerNote = String(b.customerNote).slice(0, 2000);
  if (b.adminNote != null) r.adminNote = String(b.adminNote).slice(0, 4000);
  if (b.foundVehicle != null && typeof b.foundVehicle === 'object') {
    const fv = b.foundVehicle;
    r.foundVehicle = {
      brand: String(fv.brand || '').slice(0, 80), model: String(fv.model || '').slice(0, 80), year: Number(fv.year) || 0,
      mileage: Number(fv.mileage) || 0, engine: String(fv.engine || '').slice(0, 80), transmission: String(fv.transmission || '').slice(0, 80),
      condition: String(fv.condition || '').slice(0, 80), price: Number(fv.price) || 0, currency: String(fv.currency || 'USD').slice(0, 4),
      description: String(fv.description || '').slice(0, 4000), delivery: String(fv.delivery || '').slice(0, 1000),
      photos: Array.isArray(fv.photos) ? fv.photos.slice(0, 24).map((x) => String(x).slice(0, 500)) : (r.foundVehicle || {}).photos || [],
    };
  }
  if (b.quotation != null && typeof b.quotation === 'object') {
    r.quotation = { amount: Number(b.quotation.amount) || 0, currency: String(b.quotation.currency || 'USD').slice(0, 4), note: String(b.quotation.note || '').slice(0, 2000), terms: String(b.quotation.terms || '').slice(0, 4000), url: String(b.quotation.url || '').slice(0, 500), sentAt: new Date().toISOString(), acceptedAt: '' };
    const quoted = Number(r.quotation.amount);
    r.purchaseDeposit = { ...(r.purchaseDeposit || {}), state: quoted > 0 ? 'awaiting_acceptance' : 'not_due', required: quoted > 0 ? Math.round(quoted * 0.5) : 0, currency: r.quotation.currency, termsAcceptedAt: '' };
  }
  if (r.status !== from) {
    sourcingHistory(r, u.email, from, r.status, String(b.note || 'Status updated by the dealership.').slice(0, 500));
    if (r.userId) await L.sendNotification(env, r.userId, 'Sourcing request update', `Your request ${r.reference} is now: ${sourcingStatusLabel(r.status)}.`, '/sourcing-deposit/' + r.reference);
  }
  await sourcingSave(env, r);
  if (ctx) ctx.waitUntil(L.logActivity(env, u.email, 'sourcing_request_updated', `${r.reference} ${from} -> ${r.status}`));
  return L.json({ ok: true, item: r });
});

route('POST', '/api/admin/sourcing-requests/:reference/verify-deposit', async ({ env, request, g, ctx }) => {
  const u = await L.writeStaff(env, request);
  const r = await sourcingGet(env, g.reference);
  if (!r) throw L.err(404, 'Sourcing request not found.');
  const b = await readJson(request);
  const from = r.status;
  if (!b.approved) {
    r.deposit = { ...(r.deposit || {}), reviewNote: String(b.note || '').slice(0, 1000) };
    r.status = 'awaiting_sourcing_deposit';
    sourcingHistory(r, u.email, from, r.status, 'Deposit not confirmed: ' + String(b.note || 'no reason given'));
  } else {
    const received = Number(b.amountReceived);
    if (!(received > 0)) throw L.err(400, 'Enter the amount you actually received in the bank account.');
    r.deposit = { ...(r.deposit || {}), verifiedAt: new Date().toISOString(), verifiedBy: u.email, reviewNote: String(b.note || `Bank verified: received ${received}`).slice(0, 1000) };
    r.status = 'deposit_confirmed';
    sourcingHistory(r, u.email, from, r.status, `Deposit confirmed after bank verification (received ${received}).`);
  }
  await sourcingSave(env, r);
  if (r.userId) await L.sendNotification(env, r.userId, b.approved ? 'Sourcing deposit confirmed' : 'Sourcing deposit needs attention', b.approved ? 'Your deposit has been verified. Vehicle sourcing is starting.' : 'We could not confirm your deposit yet. Please check the payment details.', '/sourcing-deposit/' + r.reference);
  if (ctx) ctx.waitUntil(L.logActivity(env, u.email, 'sourcing_deposit_verified', `${r.reference} ${b.approved ? 'confirmed' : 'not confirmed'}`));
  return L.json({ ok: true, status: r.status, statusLabel: sourcingStatusLabel(r.status) });
});

/* admin: verify the 50% purchase deposit after checking the bank account */
route('POST', '/api/admin/sourcing-requests/:reference/verify-purchase-deposit', async ({ env, request, g, ctx }) => {
  const u = await L.writeStaff(env, request);
  const r = await sourcingGet(env, g.reference);
  if (!r) throw L.err(404, 'Sourcing request not found.');
  const b = await readJson(request);
  r.purchaseDeposit = r.purchaseDeposit || {};
  const from = r.status;
  if (!b.approved) {
    r.purchaseDeposit.state = 'due';
    r.purchaseDeposit.reviewNote = String(b.note || '').slice(0, 1000);
    sourcingHistory(r, u.email, from, from, 'Purchase deposit not confirmed: ' + String(b.note || 'no reason given'));
  } else {
    const received = Number(b.amountReceived);
    if (!(received > 0)) throw L.err(400, 'Enter the amount you actually received in the bank account.');
    r.purchaseDeposit.state = 'verified';
    r.purchaseDeposit.verifiedAt = new Date().toISOString();
    r.purchaseDeposit.verifiedBy = u.email;
    r.purchaseDeposit.reviewNote = String(b.note || `Bank verified: received ${received}`).slice(0, 1000);
    r.status = 'sourcing_completed';
    r.completedAt = r.completedAt || new Date().toISOString();
    sourcingHistory(r, u.email, from, r.status, `50% purchase deposit confirmed after bank verification (received ${received}).`);
  }
  await sourcingSave(env, r);
  if (r.userId) await L.sendNotification(env, r.userId, b.approved ? '50% purchase deposit confirmed' : 'Purchase deposit needs attention', b.approved ? 'Your deposit has been verified. Our team will contact you about the remaining balance and delivery.' : 'We could not confirm your purchase deposit yet. Please check the payment details.', '/sourcing-deposit/' + r.reference);
  if (ctx) ctx.waitUntil(L.logActivity(env, u.email, 'sourcing_purchase_deposit_verified', `${r.reference} ${b.approved ? 'confirmed' : 'not confirmed'}`));
  return L.json({ ok: true, state: r.purchaseDeposit.state, status: r.status, statusLabel: sourcingStatusLabel(r.status) });
});

/* admin: short-lived signed URL for a sourcing deposit receipt */
route('GET', '/api/admin/sourcing-requests/:reference/receipt', async ({ env, request, g, url }) => {
  await L.staff(env, request);
  const r = await sourcingGet(env, g.reference);
  if (!r) throw L.err(404, 'Sourcing request not found.');
  const kind = String(url.searchParams.get('kind') || 'sourcing') === 'purchase' ? 'purchase' : 'sourcing';
  const rec = kind === 'purchase' ? (r.purchaseDeposit || {}) : (r.deposit || {});
  if (!rec.receiptPath) throw L.err(404, 'No receipt has been uploaded for this request.');
  const signed = await L.storageSignedUrl(env, 'payment-receipts', rec.receiptPath, 300);
  if (!signed) throw L.err(404, 'The receipt file could not be opened.');
  return L.json({ ok: true, url: signed, expiresIn: 300, name: rec.receiptName || 'receipt' });
});

route('POST', '/api/admin/sourcing-requests/:reference/photos', async ({ env, request, g, url }) => {
  await L.writeStaff(env, request);
  const r = await sourcingGet(env, g.reference);
  if (!r) throw L.err(404, 'Sourcing request not found.');
  const fileName = String(url.searchParams.get('fileName') || 'photo.jpg').slice(0, 120);
  const ext = ((fileName.toLowerCase().match(/\.([a-z0-9]+)$/) || [])[1] || 'jpg').replace('jpeg', 'jpg');
  if (!['jpg', 'png', 'webp'].includes(ext)) throw L.err(400, 'Upload a JPG, PNG or WebP photograph.');
  const declared = +(request.headers.get('content-length') || 0);
  if (declared > 8 * 1024 * 1024) throw L.err(413, 'Each photograph must be 8 MB or smaller.');
  await L.storageEnsureBucket(env, 'vehicle-media', true, 15);
  const objectPath = `sourcing/${String(r.reference).toLowerCase()}-${Date.now().toString(36)}.${ext}`;
  const contentType = { jpg: 'image/jpeg', png: 'image/png', webp: 'image/webp' }[ext];
  const outUrl = await L.storageUpload(env, 'vehicle-media', objectPath, request.body, contentType, true);
  r.foundVehicle = r.foundVehicle || { photos: [] };
  r.foundVehicle.photos = [...(r.foundVehicle.photos || []), outUrl].slice(-24);
  await sourcingSave(env, r);
  return L.json({ ok: true, url: outUrl, photos: r.foundVehicle.photos });
});


/* =====================================================================
   AI VEHICLE DISCOVERY — licensed stock video search, quality scoring,
   spec/price research, draft generation. Stock footage is never
   presented as a specific for-sale vehicle (mandatory reference
   captions unless the admin confirms the footage shows that vehicle).
   ===================================================================== */
const DISCOVERY_PREFIX = 'ai_discovery_video:';
const DISCOVERY_KEYS_KEY = 'ai_discovery_keys';
const DISCOVERY_MEMORY_KEY = 'ai_discovery_memory';
const DISCOVERY_HOSTS = /(^|\.)(pexels\.com|pixabay\.com)$/;
const DISCOVERY_MAKES = ['Toyota','Honda','Nissan','Ford','Chevrolet','Mercedes-Benz','BMW','Volkswagen','Hyundai','Kia','Tesla','Jeep','Land Rover','Porsche','Ferrari','Lamborghini','Bugatti','Cadillac','Lexus','Audi','Harley-Davidson','Ducati','Yamaha','Kawasaki','BMW Motorrad'];
const DISCOVERY_CATEGORIES = ['Cars and Sedans','SUVs and Crossovers','Pickup Trucks','Commercial Trucks','Motorcycles','Electric Vehicles','Luxury Vehicles','Vans','Trailers','Boats and Marine Vehicles','RVs and Motorhomes','Automotive Engines and Parts'];
async function discoveryGeminiKey(env) {
  try { const c = await aiCustomer.loadConfig(env); if (c && c.secrets && c.secrets.gemini_api_key) return c.secrets.gemini_api_key; } catch {}
  return env.GEMINI_API_KEY || '';
}
async function discoveryGemini(env, prompt) {
  const key = await discoveryGeminiKey(env);
  if (!key) throw Object.assign(L.err(503, 'AI service is not configured on this server.'), { expose: true });
  const r = await fetch('https://generativelanguage.googleapis.com/v1beta/models/gemini-flash-lite-latest:generateContent', {
    method: 'POST', headers: { 'x-goog-api-key': key, 'content-type': 'application/json' },
    body: JSON.stringify({ contents: [{ parts: [{ text: prompt }] }], generationConfig: { responseMimeType: 'application/json', temperature: 0.1 } }),
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw Object.assign(L.err(502, `AI request failed: ${String((j.error && j.error.message) || 'HTTP ' + r.status).slice(0, 160)}`), { expose: true });
  const txt = ((j.candidates && j.candidates[0] && j.candidates[0].content && j.candidates[0].content.parts) || []).map((p) => p.text || '').join('');
  try { return JSON.parse(txt.replace(/^```json\s*|```$/g, '').trim()); } catch { throw Object.assign(L.err(502, 'AI returned an unreadable answer. Please rephrase the command.'), { expose: true }); }
}
async function discoverySettingsGet(env, key, fallback) {
  const rows = await L.rest.get(env, 'settings', { key: `eq.${key}`, select: 'value' }).catch(() => []);
  try { return rows && rows[0] ? JSON.parse(rows[0].value || '') : fallback; } catch { return fallback; }
}
async function discoverySettingsSet(env, key, obj) {
  await L.rest.rpc(env, 'set_settings', { p: { [key]: JSON.stringify(obj).slice(0, 400000) } });
}
function discoveryHeuristicParseProd(text) {
  const t = String(text || ''); const lt = t.toLowerCase();
  const make = DISCOVERY_MAKES.find((m) => lt.includes(m.toLowerCase())) || '';
  const categoryByKeyword = [
    [/motorcycle|harley|ducati|yamaha|kawasaki|bike\b/, 'Motorcycles'],
    [/commercial truck|semi|box truck|fleet truck/, 'Commercial Trucks'],
    [/trailer/, 'Trailers'], [/boat|marine|yacht/, 'Boats and Marine Vehicles'],
    [/rv|motorhome|camper/, 'RVs and Motorhomes'], [/engine|parts|transmission/, 'Automotive Engines and Parts'],
    [/electric|ev\b|tesla/, 'Electric Vehicles'], [/luxury|premium|exotic|supercar/, 'Luxury Vehicles'],
    [/pickup|truck(?!sitter)/, 'Pickup Trucks'], [/suv|crossover/, 'SUVs and Crossovers'], [/van|minivan/, 'Vans'],
  ];
  let category = 'Cars and Sedans';
  for (const [re, c] of categoryByKeyword) { if (re.test(lt)) { category = c; break; } }
  const years = (t.match(/\b(19\d\d|20[0-2]\d)\b/g) || []).map(Number);
  const budget = (t.match(/\$\s?([\d,]+)\s*(k|m)?/i) || []);
  let budgetMax = 0;
  if (budget[1]) { budgetMax = Number(budget[1].replace(/,/g, '')); if (/k/i.test(budget[2] || '')) budgetMax *= 1000; if (/m/i.test(budget[2] || '')) budgetMax *= 1000000; }
  const under = /under|below|less than|max/i.test(lt);
  const modelPart = make ? t.slice(lt.indexOf(make.toLowerCase()) + make.length).trim() : '';
  const model = (modelPart.match(/^[A-Za-z][A-Za-z0-9\- ]{0,30}/) || [''])[0].trim().replace(/\b(from|to|under|videos?|footage|listings?|vehicles?)\b.*$/i, '').trim();
  const query = [make, model, years.length ? years[0] : '', /motorcycle/i.test(lt) ? 'motorcycle' : /truck/i.test(lt) ? 'truck' : 'car', 'walkaround'].filter(Boolean).join(' ');
  return { make, model, category, yearFrom: years.length ? Math.min(...years) : 0, yearTo: years.length > 1 ? Math.max(...years) : (years.length ? years[0] : 0), budgetMax: under ? budgetMax : 0, budgetMin: under ? 0 : budgetMax, query: query || t.slice(0, 120), vehicleType: /motorcycle/i.test(lt) ? 'motorcycle' : /truck|pickup/i.test(lt) ? 'truck' : 'car', aiParsed: false };
}
function discoveryScoreProd(x) {
  let score = 0; const why = [];
  const h = Number(x.height) || 0;
  if (h >= 2160) { score += 45; why.push('4K resolution'); } else if (h >= 1080) { score += 40; why.push('Full HD 1080p'); } else if (h >= 720) { score += 30; why.push('HD 720p'); } else if (h >= 480) { score += 18; why.push('Standard definition'); } else { score += 8; why.push('low resolution'); }
  const d = Number(x.duration) || 0;
  if (d >= 25 && d <= 240) { score += 20; why.push('ideal clip length'); } else if (d >= 10) { score += 11; why.push('usable length'); } else if (d > 0) { score += 5; why.push('very short clip'); }
  if (x.previewUrl) { score += 10; why.push('preview available'); }
  if ((x.width || 0) > (x.height || 0)) { score += 5; why.push('landscape'); }
  if (x.fps && Number(x.fps) >= 24) { score += 5; why.push(`${x.fps}fps`); }
  if (x.license) { score += 10; why.push('clear free licence'); }
  if (x.aiVision) {
    const v = x.aiVision;
    if (v.singleVehicle) { score += 8; why.push('one vehicle in frame'); } else if (v.singleVehicle === false) { score -= 12; why.push('multiple vehicles visible'); }
    if (v.exteriorVisible) { score += 6; why.push('exterior visible'); }
    if (v.interiorVisible) { score += 5; why.push('interior visible'); }
    if (v.watermark) { score -= 25; why.push('watermark detected'); }
    if (v.blurry) { score -= 15; why.push('blurry footage'); }
  }
  return { score: Math.max(0, Math.min(100, Math.round(score))), explanation: why.join(' · ') || 'Basic metadata only' };
}
async function discoveryVisionCheckProd(env, item) {
  if (!item.previewUrl) return null;
  let hostOk = false;
  try { const h = new URL(item.previewUrl).hostname; hostOk = /(^|\.)(pexels\.com|pixabay\.com|vimeocdn\.com)$/.test(h); } catch {}
  if (!hostOk) return null;
  const key = await discoveryGeminiKey(env);
  if (!key) return null;
  const imgRes = await fetch(item.previewUrl).catch(() => null);
  if (!imgRes || !imgRes.ok) return null;
  const buf = Buffer.from(await imgRes.arrayBuffer());
  if (!buf.length || buf.length > 2 * 1024 * 1024) return null;
  const prompt = `This is a still frame from a stock vehicle video. Answer ONLY JSON: {"singleVehicle":boolean,"exteriorVisible":boolean,"interiorVisible":boolean,"dashboardVisible":boolean,"engineVisible":boolean,"watermark":boolean,"blurry":boolean,"notes":"short"}. Judge only what is visible.`;
  const r = await fetch('https://generativelanguage.googleapis.com/v1beta/models/gemini-flash-lite-latest:generateContent', {
    method: 'POST', headers: { 'x-goog-api-key': key, 'content-type': 'application/json' },
    body: JSON.stringify({ contents: [{ parts: [{ text: prompt }, { inlineData: { mimeType: 'image/jpeg', data: buf.toString('base64') } }] }], generationConfig: { responseMimeType: 'application/json', temperature: 0 } }),
  });
  if (!r.ok) return null;
  const j = await r.json().catch(() => ({}));
  const txt = ((j.candidates && j.candidates[0] && j.candidates[0].content && j.candidates[0].content.parts) || []).map((p) => p.text || '').join('');
  try { return JSON.parse(txt.replace(/^```json\s*|```$/g, '').trim()); } catch { return null; }
}
async function searchPexelsDiscoveryProd(query, key, perPage) {
  const r = await fetch(`https://api.pexels.com/videos/search?query=${encodeURIComponent(query)}&per_page=${perPage}&orientation=landscape`, { headers: { Authorization: key } });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw Object.assign(L.err(502, `Pexels search failed (HTTP ${r.status}). Check the API key.`), { expose: true });
  return (j.videos || []).map((v) => {
    const files = (v.video_files || []).filter((f) => f.file_type === 'video/mp4' || /\.mp4($|\?)/i.test(f.link || ''));
    const best = [...files].sort((a, b) => (b.height || 0) - (a.height || 0))[0] || (v.video_files || [])[0] || {};
    return { source: 'Pexels', sourceId: String(v.id), title: `${query} — Pexels video`, pageUrl: v.url || '', author: (v.user && (v.user.name || v.user.url)) || '', license: 'Pexels License (free to use)', duration: v.duration || 0, width: best.width || v.width || 0, height: best.height || v.height || 0, fileUrl: best.link || '', fileType: best.file_type || 'video/mp4', previewUrl: v.image || '', fps: best.fps || null };
  }).filter((x) => x.fileUrl);
}
async function searchPixabayDiscoveryProd(query, key, perPage) {
  const r = await fetch(`https://pixabay.com/api/videos/?key=${encodeURIComponent(key)}&q=${encodeURIComponent(query)}&per_page=${Math.min(perPage, 200)}&video_type=all&safesearch=true`);
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw Object.assign(L.err(502, `Pixabay search failed (HTTP ${r.status}). Check the API key.`), { expose: true });
  return (j.hits || []).map((v) => {
    const vs = v.videos || {};
    const best = vs.large && vs.large.url ? vs.large : vs.medium && vs.medium.url ? vs.medium : vs.small || vs.tiny || {};
    return { source: 'Pixabay', sourceId: String(v.id), title: `${query} — Pixabay video`, pageUrl: v.pageURL || '', author: v.user || '', license: 'Pixabay Content License (free to use)', duration: v.duration || 0, width: best.width || 0, height: best.height || 0, fileUrl: best.url || '', fileType: 'video/mp4', previewUrl: v.picture_id ? `https://i.vimeocdn.com/video/${v.picture_id}_640x360.jpg` : '', fps: null };
  }).filter((x) => x.fileUrl);
}
const discoveryAllProd = async (env) => {
  const rows = await L.rest.get(env, 'settings', { key: `like.${DISCOVERY_PREFIX}%`, select: 'key,value', limit: '2000' }).catch(() => []);
  return (rows || []).map((r) => { try { return JSON.parse(r.value); } catch { return null; } }).filter(Boolean).sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)));
};
const discoveryGetProd = async (env, id) => {
  const rows = await L.rest.get(env, 'settings', { key: `eq.${DISCOVERY_PREFIX}${String(id || '').toLowerCase()}`, select: 'value' }).catch(() => []);
  try { return rows && rows[0] ? JSON.parse(rows[0].value) : null; } catch { return null; }
};
async function discoverySaveProd(env, r) {
  r.updatedAt = new Date().toISOString();
  await L.rest.rpc(env, 'set_settings', { p: { [DISCOVERY_PREFIX + String(r.id).toLowerCase()]: JSON.stringify(r).slice(0, 100000) } });
}
async function discoveryStoreFile(env, buf, objectPath) {
  await L.storageEnsureBucket(env, 'vehicle-media', true, 300);
  return L.storageUpload(env, 'vehicle-media', objectPath, buf, 'video/mp4', false);
}
route('GET', '/api/admin/ai-discovery/keys', async ({ env, request }) => {
  await L.staff(env, request);
  const k = await discoverySettingsGet(env, DISCOVERY_KEYS_KEY, {});
  const mask = (x) => x ? String(x).slice(0, 4) + '…' + String(x).slice(-2) : '';
  return L.json({ pexelsConfigured: !!k.pexels, pixabayConfigured: !!k.pixabay, pexelsMasked: mask(k.pexels || ''), pixabayMasked: mask(k.pixabay || '') });
});
route('PUT', '/api/admin/ai-discovery/keys', async ({ env, request }) => {
  await L.writeStaff(env, request);
  const b = await readJson(request);
  const cur = await discoverySettingsGet(env, DISCOVERY_KEYS_KEY, {});
  if (typeof b.pexels === 'string' && b.pexels.trim()) cur.pexels = b.pexels.trim();
  if (typeof b.pixabay === 'string' && b.pixabay.trim()) cur.pixabay = b.pixabay.trim();
  if (b.clearPexels) delete cur.pexels;
  if (b.clearPixabay) delete cur.pixabay;
  await discoverySettingsSet(env, DISCOVERY_KEYS_KEY, cur);
  return L.json({ ok: true });
});
route('POST', '/api/admin/ai-discovery/parse', async ({ env, request, ctx }) => {
  const u = await L.writeStaff(env, request);
  const b = await readJson(request);
  const command = String(b.command || '').trim().slice(0, 500);
  if (command.length < 3) throw L.err(400, 'Type a command, for example: Find Toyota Camry 2015 videos.');
  let parsed = null;
  try {
    parsed = await discoveryGemini(env, `Parse this vehicle-sourcing command into JSON only: {"make":"","model":"","category":"one of ${DISCOVERY_CATEGORIES.join(', ')}","yearFrom":0,"yearTo":0,"budgetMax":0,"budgetMin":0,"query":"short video search query","vehicleType":"car|motorcycle|truck|ev|other"}. Command: "${command}"`);
    if (parsed && typeof parsed === 'object') parsed.aiParsed = true;
  } catch { parsed = null; }
  if (!parsed || typeof parsed !== 'object') parsed = discoveryHeuristicParseProd(command);
  const out = {
    make: String(parsed.make || '').slice(0, 60), model: String(parsed.model || '').slice(0, 80),
    category: DISCOVERY_CATEGORIES.includes(parsed.category) ? parsed.category : 'Cars and Sedans',
    yearFrom: Number(parsed.yearFrom) || 0, yearTo: Number(parsed.yearTo) || 0,
    budgetMax: Number(parsed.budgetMax) || 0, budgetMin: Number(parsed.budgetMin) || 0,
    query: String(parsed.query || command).slice(0, 160),
    vehicleType: String(parsed.vehicleType || 'car').slice(0, 30), aiParsed: !!parsed.aiParsed,
  };
  const memory = await discoverySettingsGet(env, DISCOVERY_MEMORY_KEY, {});
  memory.searches = Array.isArray(memory.searches) ? memory.searches : [];
  memory.searches.unshift({ command: command.slice(0, 300), parsed: out, at: new Date().toISOString(), by: u.email });
  memory.searches = memory.searches.slice(0, 50);
  if (out.make) memory.lastMake = out.make;
  if (out.model) memory.lastModel = out.model;
  await discoverySettingsSet(env, DISCOVERY_MEMORY_KEY, memory);
  if (ctx) ctx.waitUntil(L.logActivity(env, u.email, 'ai_discovery_command', command.slice(0, 160)));
  return L.json({ ok: true, parsed: out });
});
route('POST', '/api/admin/ai-discovery/search', async ({ env, request }) => {
  const u = await L.writeStaff(env, request);
  const b = await readJson(request);
  const query = String(b.query || '').trim().slice(0, 160);
  if (query.length < 2) throw L.err(400, 'Enter a search query.');
  const keys = await discoverySettingsGet(env, DISCOVERY_KEYS_KEY, {});
  const sources = Array.isArray(b.sources) && b.sources.length ? b.sources : ['Pexels', 'Pixabay'];
  const perPage = Math.min(Math.max(Number(b.perPage) || 12, 1), 30);
  const minHeight = Number(b.minHeight) || 0;
  const errors = []; const found = [];
  if (sources.includes('Pexels')) {
    if (!keys.pexels) errors.push('Pexels API key not configured — add it in the keys panel.');
    else { try { found.push(...await searchPexelsDiscoveryProd(query, keys.pexels, perPage)); } catch (e) { errors.push(e.message); } }
  }
  if (sources.includes('Pixabay')) {
    if (!keys.pixabay) errors.push('Pixabay API key not configured — add it in the keys panel.');
    else { try { found.push(...await searchPixabayDiscoveryProd(query, keys.pixabay, perPage)); } catch (e) { errors.push(e.message); } }
  }
  const collected = await discoveryAllProd(env);
  const collectedKeys = new Set(collected.map((r) => `${r.source}:${r.sourceId}`));
  let items = found
    .filter((x) => !minHeight || (x.height || 0) >= minHeight)
    .map((x) => ({ ...x, alreadyCollected: collectedKeys.has(`${x.source}:${x.sourceId}`) }))
    .filter((x) => b.includeCollected || !x.alreadyCollected);
  items = items.map((x) => { const s = discoveryScoreProd(x); return { ...x, qualityScore: s.score, qualityWhy: s.explanation }; }).sort((a, b2) => b2.qualityScore - a.qualityScore);
  if (b.visualCheck) {
    for (const item of items.slice(0, 6)) {
      const vision = await discoveryVisionCheckProd(env, item).catch(() => null);
      if (vision) { item.aiVision = vision; const s = discoveryScoreProd(item); item.qualityScore = s.score; item.qualityWhy = s.explanation; }
    }
  }
  const memory = await discoverySettingsGet(env, DISCOVERY_MEMORY_KEY, {});
  memory.searches = Array.isArray(memory.searches) ? memory.searches : [];
  memory.searches.unshift({ command: `Search: ${query}`, parsed: { query }, at: new Date().toISOString(), by: u.email, results: items.length });
  memory.searches = memory.searches.slice(0, 50);
  await discoverySettingsSet(env, DISCOVERY_MEMORY_KEY, memory);
  return L.json({ ok: true, items, errors });
});
route('POST', '/api/admin/ai-discovery/download', async ({ env, request, ctx }) => {
  const u = await L.writeStaff(env, request);
  const b = await readJson(request);
  const fileUrl = String(b.fileUrl || '').trim();
  let hostOk = false;
  try { const h = new URL(fileUrl).hostname; hostOk = /(^|\.)pexels\.com$/.test(h) || /(^|\.)pixabay\.com$/.test(h); } catch {}
  if (!fileUrl || !hostOk) throw L.err(400, 'Only videos hosted on Pexels or Pixabay download servers can be collected. For other sources, use Import by URL after checking the licence.');
  const make = String(b.make || 'Unknown').trim().slice(0, 60) || 'Unknown';
  const model = String(b.model || 'Unknown').trim().slice(0, 80) || 'Unknown';
  const year = Number(b.year) > 1900 && Number(b.year) < 2100 ? Math.floor(Number(b.year)) : 0;
  const r = await fetch(fileUrl, { redirect: 'follow' });
  if (!r.ok) throw Object.assign(L.err(502, `Source returned HTTP ${r.status}.`), { expose: true });
  const buf = Buffer.from(await r.arrayBuffer());
  if (buf.length > 300 * 1024 * 1024) throw L.err(413, 'The video file is larger than 300 MB.');
  const safe = (x) => String(x || '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'vehicle';
  const objectPath = `collector/${safe(make)}/${safe(model)}/${year || 'unknown'}/${safe(b.source || 'video')}-${safe(b.sourceId || 'clip')}-${Date.now().toString(36)}.mp4`;
  const url = await discoveryStoreFile(env, buf, objectPath);
  const rec = {
    id: `vid-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`, status: 'downloaded',
    source: String(b.source || '').slice(0, 40), sourceId: String(b.sourceId || '').slice(0, 60),
    sourceUrl: String(b.pageUrl || fileUrl).slice(0, 500), license: String(b.license || '').slice(0, 160),
    author: String(b.author || '').slice(0, 120), title: String(b.title || 'Video').slice(0, 200),
    make, model, year, duration: Number(b.duration) || 0, width: Number(b.width) || 0, height: Number(b.height) || 0,
    fileType: String(b.fileType || 'video/mp4').slice(0, 40), fileSize: buf.length, fileUrl: url,
    previewUrl: String(b.previewUrl || '').slice(0, 500), qualityScore: Number(b.qualityScore) || 0, qualityWhy: String(b.qualityWhy || '').slice(0, 300),
    vehicleId: null, mediaId: null, createdAt: new Date().toISOString(), updatedAt: new Date().toISOString(),
  };
  await discoverySaveProd(env, rec);
  if (ctx) ctx.waitUntil(L.logActivity(env, u.email, 'ai_discovery_downloaded', `${rec.source} ${rec.sourceId} -> ${make} ${model} ${year || ''}`.trim()));
  return L.json({ ok: true, item: rec });
});
route('POST', '/api/admin/ai-discovery/import-url', async ({ env, request, ctx }) => {
  const u = await L.writeStaff(env, request);
  const b = await readJson(request);
  const pageUrl = String(b.url || '').trim();
  let host = '';
  try { host = new URL(pageUrl).hostname; } catch {}
  if (!/(^|\.)(pexels\.com|pixabay\.com)$/.test(host) && !/(^|\.)mixkit\.co$/.test(host)) throw L.err(400, 'Import by URL only supports Pexels, Pixabay and Mixkit pages. Paste the source video page link.');
  let source = '', license = '';
  if (/pexels\.com$/.test(host)) { source = 'Pexels'; license = 'Pexels License (free to use)'; }
  else if (/pixabay\.com$/.test(host)) { source = 'Pixabay'; license = 'Pixabay Content License (free to use)'; }
  else { source = 'Mixkit'; license = 'Mixkit Free License — verify attribution on the source page'; }
  let fileUrl = null;
  try {
    const r = await fetch(pageUrl, { headers: { 'User-Agent': 'Mozilla/5.0 DM-Motor-Group-Video-Collector' } });
    if (!r.ok) throw new Error('Source page returned HTTP ' + r.status);
    const html = await r.text();
    const m = html.match(/https?:\/\/[^"'\s]+?\.mp4[^"'\s]*/i);
    if (m) fileUrl = m[0].replace(/\\u0026/g, '&');
  } catch (e) { throw Object.assign(L.err(502, `Could not read that source page: ${String(e.message || e).slice(0, 140)}`), { expose: true }); }
  let hostOk = false;
  try { const h = new URL(fileUrl || '').hostname; hostOk = /(^|\.)pexels\.com$/.test(h) || /(^|\.)pixabay\.com$/.test(h) || /(^|\.)mixkit\.co$/.test(h); } catch {}
  if (!fileUrl || !hostOk) throw L.err(400, 'No downloadable video file was found on that page. Open the source page, check its licence, and paste a direct video link if the licence permits download.');
  const make = String(b.make || 'Unknown').trim().slice(0, 60) || 'Unknown';
  const model = String(b.model || 'Unknown').trim().slice(0, 80) || 'Unknown';
  const year = Number(b.year) > 1900 && Number(b.year) < 2100 ? Math.floor(Number(b.year)) : 0;
  const r2 = await fetch(fileUrl, { redirect: 'follow' });
  if (!r2.ok) throw Object.assign(L.err(502, `Source file returned HTTP ${r2.status}.`), { expose: true });
  const buf = Buffer.from(await r2.arrayBuffer());
  if (buf.length > 300 * 1024 * 1024) throw L.err(413, 'The video file is larger than 300 MB.');
  const safe = (x) => String(x || '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'vehicle';
  const objectPath = `collector/${safe(make)}/${safe(model)}/${year || 'unknown'}/${safe(source)}-import-${Date.now().toString(36)}.mp4`;
  const url = await discoveryStoreFile(env, buf, objectPath);
  const rec = {
    id: `vid-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`, status: 'downloaded', source, sourceId: 'url-import',
    sourceUrl: pageUrl.slice(0, 500), license, author: '', title: `${make} ${model} ${year || ''}`.trim() || 'Imported video',
    make, model, year, duration: 0, width: 0, height: 0, fileType: 'video/mp4', fileSize: buf.length, fileUrl: url,
    previewUrl: '', qualityScore: 0, qualityWhy: 'Imported by URL — check quality on preview', vehicleId: null, mediaId: null,
    createdAt: new Date().toISOString(), updatedAt: new Date().toISOString(),
  };
  await discoverySaveProd(env, rec);
  if (ctx) ctx.waitUntil(L.logActivity(env, u.email, 'ai_discovery_imported', `${source} URL -> ${make} ${model}`));
  return L.json({ ok: true, item: rec });
});
route('GET', '/api/admin/ai-discovery', async ({ env, request }) => {
  await L.staff(env, request);
  return L.json({ items: await discoveryAllProd(env), memory: await discoverySettingsGet(env, DISCOVERY_MEMORY_KEY, {}), categories: DISCOVERY_CATEGORIES });
});
route('POST', '/api/admin/ai-discovery/:id/approve', async ({ env, request, g, ctx }) => {
  const u = await L.writeStaff(env, request);
  const r = await discoveryGetProd(env, g.id);
  if (!r) throw L.err(404, 'Collected video not found.');
  r.status = r.status === 'added' ? 'added' : 'approved';
  await discoverySaveProd(env, r);
  if (ctx) ctx.waitUntil(L.logActivity(env, u.email, 'ai_discovery_approved', `${r.id} ${r.make} ${r.model}`));
  return L.json({ ok: true, item: r });
});
route('POST', '/api/admin/ai-discovery/research', async ({ env, request }) => {
  const u = await L.writeStaff(env, request);
  const b = await readJson(request);
  const make = String(b.make || '').trim().slice(0, 60), model = String(b.model || '').trim().slice(0, 80);
  const year = Number(b.year) || 0;
  if (!make || !model) throw L.err(400, 'Enter a make and model to research.');
  const research = await discoveryGemini(env, `You are an automotive researcher for a United States dealership. Research the ${year || 'model-year range'} ${make} ${model}. Return ONLY JSON: {"category":"${DISCOVERY_CATEGORIES.join('|')}","bodyType":"","engineType":"plain English e.g. 2.5L Turbocharged Inline-4","engineCapacity":"","transmission":"","fuelType":"Petrol|Diesel|Hybrid|Plug-in Hybrid|Electric","drivetrain":"","exteriorColor":"","interiorColor":"","features":["..."],"priceLow":0,"priceHigh":0,"currency":"USD","description":"2-3 professional sentences, honest and factual","confidence":"high|medium|low","basis":"short note on where these figures come from"}. Rules: standard factory specification for that model year; if unsure use "" - never invent VIN, mileage, history or exact options. Price fields are an ESTIMATE range, not a confirmed asking price.`);
  const clean = (x, n = 300) => (x == null || x === '' ? '' : String(x).slice(0, n));
  const fields = {
    brand: make, model, year: year && year > 1900 ? year : 0,
    category: DISCOVERY_CATEGORIES.includes(research.category) ? research.category : 'Cars and Sedans',
    bodyType: clean(research.bodyType, 60), engine: clean(research.engineType, 160), engineCapacity: clean(research.engineCapacity, 40),
    transmission: clean(research.transmission, 80), fuel: clean(research.fuelType, 40), drivetrain: clean(research.drivetrain, 60),
    exteriorColor: clean(research.exteriorColor, 80), interiorColor: clean(research.interiorColor, 80),
    features: Array.isArray(research.features) ? research.features.slice(0, 20).map((x) => clean(x, 120)) : [],
    priceLow: Math.round(Number(research.priceLow) || 0), priceHigh: Math.round(Number(research.priceHigh) || 0),
    currency: clean(research.currency, 4) || 'USD', description: clean(research.description, 1200),
    confidence: ['high', 'medium', 'low'].includes(String(research.confidence)) ? String(research.confidence) : 'low',
    basis: clean(research.basis, 300),
  };
  return L.json({ ok: true, fields, note: 'AI research estimate — verify every field before publishing. Price is an estimate range, not a confirmed asking price.' });
});
route('POST', '/api/admin/ai-discovery/create-draft', async ({ env, request, ctx }) => {
  const u = await L.writeStaff(env, request);
  const b = await readJson(request);
  const make = String(b.make || '').trim(), model = String(b.model || '').trim();
  if (!make || !model) throw L.err(400, 'Make and model are required to create the draft.');
  // validate the collected video BEFORE inserting anything, so a refused
  // attach can never leave an orphan draft behind
  let collected = null;
  if (b.collectedId) {
    collected = await discoveryGetProd(env, b.collectedId);
    if (!collected) throw L.err(404, 'Collected video not found.');
    if (collected.status !== 'approved') throw L.err(409, 'Approve the collected video before attaching it.');
  }
  const slugifyProd = (s) => String(s || '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
  const baseSlug = slugifyProd(`${make} ${model} ${Number(b.year) || ''}`) || 'vehicle';
  let slug = baseSlug, n = 1;
  for (;;) {
    const ex = await L.rest.get(env, 'vehicles', { slug: `eq.${slug}`, select: 'id' }).catch(() => []);
    if (!ex || !ex.length) break;
    slug = `${baseSlug}-${++n}`;
  }
  const catMap = { 'Cars and Sedans': 'sedan', 'SUVs and Crossovers': 'suv', 'Pickup Trucks': 'truck', 'Commercial Trucks': 'truck', 'Motorcycles': 'motorcycle', 'Electric Vehicles': 'electric', 'Luxury Vehicles': 'luxury', 'Vans': 'family' };
  const row = await L.rest.insert(env, 'vehicles', {
    slug, status: 'draft', brand: make, model, year: Number(b.year) || 0,
    price: Number(b.price) || 0, currency: String(b.currency || 'USD').slice(0, 4), mileage: Number(b.mileage) || 0,
    engine: String(b.engine || '').slice(0, 160), transmission: String(b.transmission || '').slice(0, 80), fuel: String(b.fuel || '').slice(0, 40),
    body_type: String(b.bodyType || '').slice(0, 60), exterior_color: String(b.exteriorColor || '').slice(0, 80), interior_color: String(b.interiorColor || '').slice(0, 80),
    vin: '', condition: 'Used', registration: '', location: String(b.location || '').slice(0, 120),
    description: String(b.description || '').slice(0, 4000),
    features: Array.isArray(b.features) ? b.features.slice(0, 40).map((x) => String(x).slice(0, 200)) : [],
    safety_features: [], ownership_info: '', inspection_status: 'none', inspection_report: '',
    category: catMap[b.category] || 'sedan', is_featured: false,
  });
  const vehicleId = row && row.id;
  let mediaId = null;
  if (collected) {
    const r = collected;
    const footageIsThisVehicle = !!b.footageIsThisVehicle;
    const caption = footageIsThisVehicle
      ? String(b.mediaCaption || 'Walkaround video of this vehicle').slice(0, 300)
      : `Reference stock footage (${r.source} — ${r.license}${r.sourceUrl ? '; source: ' + r.sourceUrl : ''}). This is not footage of the listed vehicle.`;
    const existing = await L.rest.get(env, 'media', { vehicle_id: `eq.${vehicleId}`, type: 'eq.video', select: 'position', order: 'position.desc', limit: '1' }).catch(() => []);
    const pos = ((existing && existing[0] && existing[0].position) || 0) + 1;
    const media = await L.rest.insert(env, 'media', { vehicle_id: vehicleId, type: 'video', url: r.fileUrl, thumb_url: r.previewUrl || '', caption: caption.slice(0, 500), category: 'video', position: pos });
    mediaId = media && media.id ? media.id : null;
    r.status = 'added'; r.vehicleId = vehicleId; r.mediaId = mediaId;
    await discoverySaveProd(env, r);
  }
  if (ctx) ctx.waitUntil(L.logActivity(env, u.email, 'ai_discovery_draft_created', `#${vehicleId} ${make} ${model} (draft)${mediaId ? ' + video #' + mediaId : ''}`));
  return L.json({ ok: true, vehicleId, slug, mediaId });
});
route('POST', '/api/admin/ai-discovery/:id/add', async ({ env, request, g, ctx }) => {
  const u = await L.writeStaff(env, request);
  const r = await discoveryGetProd(env, g.id);
  if (!r) throw L.err(404, 'Collected video not found.');
  if (r.status !== 'approved') throw L.err(409, 'Approve this video before adding it to a vehicle.');
  const b = await readJson(request);
  const rows = await L.rest.get(env, 'vehicles', { id: `eq.${+b.vehicleId || 0}`, select: 'id,brand,model,slug' });
  const v = rows && rows[0];
  if (!v) throw L.err(400, 'Choose a real vehicle listing to attach this reference video to.');
  const caption = `Reference stock footage (${r.source} — ${r.license}${r.sourceUrl ? '; source: ' + r.sourceUrl : ''}). This is not footage of the listed vehicle.`;
  const existing = await L.rest.get(env, 'media', { vehicle_id: `eq.${v.id}`, type: 'eq.video', select: 'position', order: 'position.desc', limit: '1' }).catch(() => []);
  const pos = ((existing && existing[0] && existing[0].position) || 0) + 1;
  const media = await L.rest.insert(env, 'media', { vehicle_id: v.id, type: 'video', url: r.fileUrl, thumb_url: r.previewUrl || '', caption: caption.slice(0, 500), category: 'video', position: pos });
  r.status = 'added'; r.vehicleId = v.id; r.mediaId = media && media.id ? media.id : null;
  await discoverySaveProd(env, r);
  if (ctx) ctx.waitUntil(L.logActivity(env, u.email, 'ai_discovery_added', `${r.id} attached to #${v.id} as labelled reference footage`));
  return L.json({ ok: true, item: r });
});

/* =====================================================================
   INTERNATIONAL VEHICLE SOURCING CATALOGUE
   ===================================================================== */
const CATALOG_PREFIX = 'sourcing_catalog:';
const CATALOG_CATEGORIES = ['Economy', 'Standard', 'Executive', 'Premium Luxury', 'Exotic / Supercar', 'Ultra-luxury', 'Collector / Classic', 'Commercial'];
const CATALOG_FUELS = ['Petrol', 'Diesel', 'Hybrid', 'Plug-in Hybrid', 'Electric', 'Other'];
const catalogAll = async (env) => {
  const rows = await L.rest.get(env, 'settings', { key: `like.${CATALOG_PREFIX}%`, select: 'key,value', limit: '2000' }).catch(() => []);
  return (rows || []).map((r) => { try { return JSON.parse(r.value); } catch { return null; } }).filter(Boolean)
    .sort((a, b) => `${a.make} ${a.model} ${a.yearFrom}`.localeCompare(`${b.make} ${b.model} ${b.yearFrom}`));
};
const catalogGet = async (env, id) => {
  const rows = await L.rest.get(env, 'settings', { key: `eq.${CATALOG_PREFIX}${String(id || '').toLowerCase()}`, select: 'value' }).catch(() => []);
  try { return rows && rows[0] ? JSON.parse(rows[0].value) : null; } catch { return null; }
};
const catalogSave = async (env, e) => {
  e.updatedAt = new Date().toISOString();
  await L.rest.rpc(env, 'set_settings', { p: { [CATALOG_PREFIX + String(e.id).toLowerCase()]: JSON.stringify(e).slice(0, 100000) } });
};
function catalogShape(b, existing) {
  const cur = existing || {};
  const str = (k, n) => (b[k] != null ? String(b[k]).trim().slice(0, n) : cur[k] || '');
  const yearOf = (x) => { const n = Number(x); return n > 1900 && n < 2100 ? Math.floor(n) : 0; };
  const make = str('make', 60), model = str('model', 80);
  if (!make || !model) throw L.err(400, 'Manufacturer and model are required.');
  const yearFrom = b.yearFrom != null ? yearOf(b.yearFrom) : (cur.yearFrom || 0);
  const yearTo = b.yearTo != null ? yearOf(b.yearTo) : (cur.yearTo || 0);
  let priceLow = b.priceLow != null ? Number(b.priceLow) : Number(cur.priceLow || 0);
  let priceHigh = b.priceHigh != null ? Number(b.priceHigh) : Number(cur.priceHigh || 0);
  if (!(priceLow >= 0) || !(priceHigh >= 0)) throw L.err(400, 'Prices must be positive numbers.');
  if (priceHigh && priceHigh < priceLow) [priceLow, priceHigh] = [priceHigh, priceLow];
  const priceApproved = b.priceApproved != null ? !!b.priceApproved : !!cur.priceApproved;
  if (priceApproved && !(priceLow > 0)) throw L.err(400, 'Enter an approved price estimate before marking the price approved.');
  return {
    id: cur.id, make, model, generation: str('generation', 80), variant: str('variant', 100),
    yearFrom: yearFrom || 0, yearTo: yearTo || 0,
    category: CATALOG_CATEGORIES.includes(b.category) ? b.category : (cur.category || CATALOG_CATEGORIES[1]),
    engineType: str('engineType', 120), engineCapacity: str('engineCapacity', 40),
    fuelType: CATALOG_FUELS.includes(b.fuelType) ? b.fuelType : (cur.fuelType || 'Petrol'),
    transmission: str('transmission', 60), drivetrain: str('drivetrain', 60), bodyStyle: str('bodyStyle', 60),
    priceLow: Math.round(priceLow), priceHigh: Math.round(priceHigh), currency: String(b.currency || cur.currency || 'USD').slice(0, 4),
    priceApproved: priceApproved && priceLow > 0, priceNote: str('priceNote', 300),
    active: b.active != null ? !!b.active : cur.active !== false,
    source: cur.source || 'admin',
    createdAt: cur.createdAt || new Date().toISOString(), updatedAt: new Date().toISOString(),
  };
}
route('GET', '/api/sourcing-catalog', async ({ env }) => {
  const items = (await catalogAll(env)).filter((e) => e.active !== false);
  return L.json({ items, categories: CATALOG_CATEGORIES,
    budgetBands: [[5000, 10000], [10000, 20000], [20000, 50000], [50000, 100000], [100000, 250000], [250000, 500000], [500000, 1000000], [1000000, 0]] });
});
route('GET', '/api/admin/sourcing-catalog', async ({ env, request }) => {
  await L.staff(env, request);
  return L.json({ items: await catalogAll(env), categories: CATALOG_CATEGORIES, fuels: CATALOG_FUELS });
});
route('POST', '/api/admin/sourcing-catalog', async ({ env, request, ctx }) => {
  const u = await L.writeStaff(env, request);
  const b = await readJson(request);
  const e = catalogShape(b, { id: `cat-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`, createdAt: new Date().toISOString() });
  await catalogSave(env, e);
  if (ctx) ctx.waitUntil(L.logActivity(env, u.email, 'catalog_entry_created', `${e.make} ${e.model} ${e.variant || ''}`.trim()));
  return L.json({ ok: true, item: e });
});
route('PUT', '/api/admin/sourcing-catalog/:id', async ({ env, request, g, ctx }) => {
  const u = await L.writeStaff(env, request);
  const cur = await catalogGet(env, g.id);
  if (!cur) throw L.err(404, 'Catalogue entry not found.');
  const b = await readJson(request);
  const e = catalogShape(b, cur);
  await catalogSave(env, e);
  if (ctx) ctx.waitUntil(L.logActivity(env, u.email, 'catalog_entry_updated', `${e.make} ${e.model} ${e.variant || ''}`.trim()));
  return L.json({ ok: true, item: e });
});
route('DELETE', '/api/admin/sourcing-catalog/:id', async ({ env, request, g, ctx }) => {
  const u = await L.writeStaff(env, request);
  const cur = await catalogGet(env, g.id);
  if (!cur) throw L.err(404, 'Catalogue entry not found.');
  await L.rest.del(env, 'settings', { key: `eq.${CATALOG_PREFIX}${String(g.id).toLowerCase()}` });
  if (ctx) ctx.waitUntil(L.logActivity(env, u.email, 'catalog_entry_deleted', `${cur.make} ${cur.model}`));
  return L.json({ ok: true });
});
route('POST', '/api/admin/sourcing-catalog/import-inventory', async ({ env, request, ctx }) => {
  const u = await L.writeStaff(env, request);
  const existing = new Set((await catalogAll(env)).map((e) => `${String(e.make).toLowerCase()}|${String(e.model).toLowerCase()}`));
  const vehicles = await L.rest.get(env, 'vehicles', { select: '*', limit: '2000' }).catch(() => []);
  let added = 0, skipped = 0;
  for (const v of vehicles || []) {
    const key = `${String(v.brand).toLowerCase()}|${String(v.model).toLowerCase()}`;
    if (existing.has(key)) { skipped++; continue; }
    existing.add(key);
    const price = Number(v.price) > 0 ? Number(v.price) : 0;
    const cat = price >= 500000 ? 'Ultra-luxury' : price >= 100000 ? 'Exotic / Supercar' : price >= 80000 ? 'Premium Luxury' : price >= 30000 ? 'Executive' : price > 0 ? 'Economy' : 'Standard';
    const e = catalogShape({
      make: v.brand, model: v.model, generation: '', variant: v.body_type || '',
      yearFrom: v.year, yearTo: v.year, category: cat,
      engineType: v.engine || '', fuelType: /electric/i.test(v.fuel || '') ? 'Electric' : /hybrid/i.test(v.fuel || '') ? 'Hybrid' : /diesel/i.test(v.fuel || '') ? 'Diesel' : 'Petrol',
      transmission: /not verified/i.test(v.transmission || '') ? '' : (v.transmission || ''), bodyStyle: v.body_type || '',
      priceLow: price, priceHigh: price, priceApproved: price > 0,
      priceNote: price > 0 ? 'Taken from the live showroom listing price.' : 'No price recorded - the administrator must approve an estimate.',
    }, { id: `cat-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`, createdAt: new Date().toISOString(), source: 'inventory' });
    await catalogSave(env, e);
    added++;
  }
  if (ctx) ctx.waitUntil(L.logActivity(env, u.email, 'catalog_imported_inventory', `${added} added, ${skipped} duplicates skipped`));
  return L.json({ ok: true, added, skipped });
});

/* A buyer can look up their own payment with the transaction reference.
 * The reference carries its own random token, and the lookup is rate limited
 * so it cannot be used to probe the system. (Registered before the :id route
 * so that "lookup" is not read as an order id.) */
route('GET', '/api/payments/lookup', async ({ env, request, q, ip }) => {
  const reference = String(q('reference') || '').trim().toUpperCase();
  if (!/^DMG-\d{8}-[A-Z0-9]{6,12}$/.test(reference)) {
    throw L.err(400, 'That does not look like a transaction reference.');
  }
  if (!L.rateLimit(`paylookup:${ip || 'x'}:${reference}`, 20, 10 * 60e3)) {
    throw L.err(429, 'Too many lookups. Please wait a few minutes and try again.');
  }
  const rows = await L.rest.get(env, 'orders', { type: 'eq.purchase', select: '*' }).catch(() => []);
  const row = (rows || []).find((r) => {
    try { return (JSON.parse(r.notes || '{}').payment || {}).reference === reference; } catch { return false; }
  });
  if (!row) throw L.err(404, 'We could not find a payment with that reference.');
  const pay = readPayment(row);
  const veh = row.vehicle_id
    ? (await L.rest.get(env, 'vehicles', { id: `eq.${row.vehicle_id}`, select: 'id,slug,brand,model,year' }).catch(() => []))[0] || null
    : null;
  const bp = pay.payment || {};
  return L.json({
    ok: true, id: row.id, reference, status: pay.status, statusLabel: pay.statusLabel,
    amount: Number(row.amount || 0), currency: row.currency,
    vehicle: veh ? { id: veh.id, slug: veh.slug, brand: veh.brand, model: veh.model, year: veh.year } : null,
    /* the bank account this order was placed against (never typed by hand) */
    bank: bp.bankName ? {
      bankName: bp.bankName, accountHolder: bp.accountName || '', accountNumber: bp.accountNumber || '',
      routingNumber: bp.routingNumber || '', accountType: bp.accountType || '',
      swift: bp.swift || '', iban: bp.iban || '', bankAddress: bp.branch || '',
      instructions: bp.instructions || '',
    } : null,
    submittedAt: bp.submittedAt || '', reviewedAt: bp.reviewedAt || '',
    reviewNote: bp.reviewedAt ? bp.reviewNote : '',
  });
});

route('GET', '/api/payments/:id', async ({ env, request, g, q }) => {
  const reference = String(q('reference') || '').trim();
  const rows = await L.rest.get(env, 'orders', { id: `eq.${+g.id || 0}`, type: 'eq.purchase', select: '*' }).catch(() => []);
  const row = (rows || [])[0];
  if (!row) throw L.err(404, 'Payment not found.');
  const pay = readPayment(row);
  if (!pay.payment.reference) throw L.err(404, 'Payment not found.');
  if (!reference || reference !== pay.payment.reference) throw L.err(403, 'The transaction reference does not match.');
  return L.json({
    ok: true, reference: pay.payment.reference, status: pay.status, statusLabel: pay.statusLabel,
    amount: Number(row.amount || 0), currency: row.currency, submittedAt: pay.payment.submittedAt || '',
    reviewedAt: pay.payment.reviewedAt || '', reviewNote: pay.payment.reviewedAt ? pay.payment.reviewNote : '',
  });
});

/* --------------------------------------------------------- ONLINE PAYMENT (Flutterwave)
   Flutterwave hosted checkout: the customer pays on a Flutterwave-hosted page
   (cards, bank transfers, mobile money and other supported methods) and is
   redirected back to our site. Successful payments are verified through the
   Flutterwave API (`GET /v3/transactions/verify_by_reference`) — we never mark
   an order paid on the strength of the redirect alone. */

async function getSettingsMap(env) {
  const rows = await L.rest.get(env, 'settings', { select: 'key,value' }).catch(() => []);
  return Object.fromEntries((rows || []).map((r) => [r.key, String(r.value || '')]));
}

/* Online payments are on only when the dealership saved Flutterwave plus its
 * server-side secret — the secret itself is never exposed to customer routes. */
function onlinePaymentConfig(settings) {
  const provider = String((settings && settings.payment_provider) || '').trim();
  const secret = String((settings && settings.flutterwave_secret_key) || '').trim();
  const cards = String((settings && settings.card_payments_enabled) || 'yes').trim() !== 'no';
  return (provider === 'flutterwave' && cards && secret) ? { provider, secret } : null;
}

/* Flutterwave v3 charges amounts in minor units (kobo for NGN, cents for USD):
 * scale the major-unit amount the customer entered into minor units. */
function flutterwaveAmountMinor(amount, currency) {
  const a = Math.max(Number(amount) || 0, 0);
  const scale = String(currency || '').toUpperCase() === 'JPY' ? 1 : 100;
  return Math.max(Math.round(a * scale), 1);
}

/* Flutterwave API base — production default; tests can point the worker at a
 * mock by setting the FLUTTERWAVE_API_BASE environment variable. */
function fwApiBase(env) {
  return String((env && env.FLUTTERWAVE_API_BASE) || 'https://api.flutterwave.com').replace(/\/+$/, '');
}

/* Create the hosted checkout: POST /v3/payments → { data: { link } } */
async function createFlutterwaveCheckout(cfg, { txRef, amountMinor, currency, customerEmail, customerName, customerPhone, redirectUrl, productName }, env) {
  const r = await fetch(fwApiBase(env) + '/v3/payments', {
    method: 'POST',
    headers: {
      'Authorization': `Bearer ${cfg.secret}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      tx_ref: txRef,
      amount: String(amountMinor),
      currency: String(currency).toUpperCase(),
      redirect_url: redirectUrl,
      customer: { email: customerEmail, name: customerName, phonenumber: customerPhone },
      customizations: { title: productName, description: `${productName} — DM Motor Group` },
      configurations: { session_duration: 1440, max_retry_attempt: 5 },
    }),
  });
  const data = await r.json().catch(() => ({}));
  const link = data && data.data && data.data.link;
  if (!r.ok || !link) {
    throw Object.assign(L.err(502, (data && data.message) || 'Could not start the payment — please try again.'), { expose: true });
  }
  return { link };
}

/* Verify a transaction with Flutterwave by the reference we generated:
 * GET /v3/transactions/verify_by_reference?tx_ref=... → { data: { status, ... } } */
async function verifyFlutterwaveTransaction(cfg, reference, env) {
  const r = await fetch(fwApiBase(env) + '/v3/transactions/verify_by_reference?tx_ref=' + encodeURIComponent(reference), {
    headers: { 'Authorization': `Bearer ${cfg.secret}` },
  });
  const data = await r.json().catch(() => ({}));
  if (!r.ok) throw Object.assign(L.err(502, 'Could not verify the payment.'), { expose: true });
  return (data && data.data) || {};
}

route('POST', '/api/payments/online', async ({ env, request, ctx }) => {
  const b = await readJson(request);
  const v = await checkoutVehicle(env, b);
  const vehicleId = v.id;
  const name = String(b.name || '').trim().slice(0, 120);
  const email = String(b.email || '').trim().slice(0, 160).toLowerCase();
  if (!name || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) throw L.err(400, 'Please give your name and a valid email address.');
  /* The price always comes from the vehicle record — a client can never set
   * its own amount (no $1 placeholder orders). */
  const currency = String(v.currency || 'USD').toUpperCase().slice(0, 4);
  if (b.currency && String(b.currency).toUpperCase() !== currency) throw L.err(400, `Please pay in ${currency} for this vehicle.`);
  const amount = Number(v.price);
  if (b.amount != null && Math.abs(Number(b.amount) - amount) > 0.01) throw L.err(400, 'The payment amount must match the vehicle selling price.');

  const cfg = onlinePaymentConfig(await getSettingsMap(env));
  if (!cfg) throw Object.assign(L.err(503, 'Online card payments are not available at the moment. Please contact our team or pay by bank transfer.'), { expose: true });

  const u = await L.authUser(env, request);
  const priorRows = await L.rest.get(env, 'orders', {
    vehicle_id: `eq.${vehicleId}`, type: 'eq.purchase', select: 'id,notes,status', order: 'id.desc', limit: '30',
  }).catch(() => []);
  const prior = (priorRows || []).find((o) => {
    try {
      const p = JSON.parse(o.notes || '{}').payment || {};
      /* One vehicle, one buyer: reuse an existing order even after it was
       * confirmed, so a retry can never create a second paid order. */
      return p.method === 'flutterwave' && p.customer && p.customer.email === email
        && o.status !== 'cancelled' && p.status !== 'rejected' && p.status !== 'refunded';
    } catch { return false; }
  });
  const priorPayment = prior ? (JSON.parse(prior.notes || '{}').payment || {}) : null;
  const reference = prior ? (priorPayment.reference || newReference()) : newReference();
  const vehicleOutSummary = { id: v.id, slug: v.slug, brand: v.brand, model: v.model, year: v.year, price: amount, currency };
  if (priorPayment && priorPayment.status === 'confirmed') {
    return L.json({ ok: true, alreadyPaid: true, status: 'confirmed', reference, id: prior.id, amount, currency, fees: 0, vehicleSlug: v.slug, vehicle: vehicleOutSummary });
  }
  const origin = new URL(request.url, 'http://x').origin;
  const slug = v.slug || String(v.id);
  const session = await createFlutterwaveCheckout(cfg, {
    txRef: reference,
    amountMinor: flutterwaveAmountMinor(amount, currency),
    currency,
    customerEmail: email,
    customerName: name,
    customerPhone: String(b.phone || '').trim().slice(0, 60),
    redirectUrl: `${origin}/vehicles/${encodeURIComponent(slug)}?dm_paid=${encodeURIComponent(reference)}`,
    productName: `${v.brand} ${v.model} ${v.year}`,
  }, env);
  const notes = JSON.stringify({
    payment: {
      method: 'flutterwave',
      reference,
      txRef: reference,
      paidAmount: amount,
      status: 'awaiting_payment',
      customer: { name, email, phone: String(b.phone || '').trim().slice(0, 60), ...deliveryInfo(b) },
      vehicle: { id: v.id, slug: v.slug, brand: v.brand, model: v.model, year: v.year, price: amount, currency },
    },
  });
  let row;
  if (prior) {
    await L.rest.update(env, 'orders', { id: `eq.${prior.id}` }, { notes }, true);
    row = { id: prior.id };
  } else {
    row = await L.rest.insert(env, 'orders', {
      vehicle_id: vehicleId, user_id: u ? u.id : null, type: 'purchase',
      amount, currency, status: 'new', notes,
    });
  }
  if (ctx) ctx.waitUntil(L.logActivity(env, u ? u.email : email, 'payment_created_flutterwave', `${reference} - ${v.brand} ${v.model} (flutterwave)`));
  return L.json({
    ok: true, reference, id: row.id, amount, currency, fees: 0,
    redirectUrl: session.link, vehicleSlug: v.slug,
    vehicle: { id: v.id, slug: v.slug, brand: v.brand, model: v.model, year: v.year, price: amount, currency },
  });
});

/* Verify a Flutterwave payment: the customer returns to our site after paying
 * on the checkout page. We ask Flutterwave (the backend) whether the payment
 * succeeded and only then mark the order paid — never on the redirect alone. */
route('POST', '/api/payments/flutterwave/verify', async ({ env, request, ctx }) => {
  const b = await readJson(request);
  const reference = String(b.reference || '').trim();
  if (!reference) throw L.err(400, 'Missing transaction reference.');
  const rows = await L.rest.get(env, 'orders', { type: 'eq.purchase', select: 'id,notes,status,currency,amount' }).catch(() => []);
  const row = (rows || []).find((r) => { try { return (JSON.parse(r.notes || '{}').payment || {}).reference === reference; } catch { return false; } });
  if (!row) throw L.err(404, 'We could not find a payment with that reference.');
  const pay = readPayment(row).payment;
  const cfg = onlinePaymentConfig(await getSettingsMap(env));
  if (!cfg) throw Object.assign(L.err(503, 'Online card payments are not available.'), { expose: true });
  /* idempotent: a confirmed payment is never verified twice */
  if (pay.status === 'confirmed') {
    return L.json({ ok: true, status: 'confirmed', reference, id: row.id, amount: Number(pay.paidAmount || 0), currency: row.currency || '' });
  }
  const tx = await verifyFlutterwaveTransaction(cfg, reference, env);
  if (String(tx.status) !== 'successful') {
    /* the payment is still in flight or the customer cancelled — come back later */
    return L.json({ ok: true, status: 'pending', reference });
  }
  const notes = JSON.parse(row.notes || '{}');
  notes.payment.status = 'confirmed';
  notes.payment.confirmedAt = new Date().toISOString();
  notes.payment.flwRef = String(tx.flw_ref || notes.payment.flwRef || '');
  /* Flutterwave reports the charged amount in minor units; the order stores the major unit */
  const fwPaidMajor = Math.abs(Number(tx.amount) || 0) / 100;
  notes.payment.paidAmount = Math.max(fwPaidMajor, Number(notes.payment.paidAmount || 0), Number(pay.paidAmount || 0));
  await L.rest.update(env, 'orders', { id: `eq.${row.id}` }, { notes: JSON.stringify(notes), status: 'completed' }, true);
  if (ctx) ctx.waitUntil(L.logActivity(env, 'customer', 'flutterwave_payment_verified', `${reference} - ${notes.payment.flwRef}`));
  return L.json({ ok: true, status: 'confirmed', reference, id: row.id, amount: Number(notes.payment.paidAmount || 0), currency: row.currency || '' });
});

/* ---------------- admin: payments dashboard ---------------- */
route('GET', '/api/admin/payments', async ({ env, request, q }) => {
  await L.staff(env, request);
  const status = q('status');
  const rows = await L.rest.get(env, 'orders', {
    type: 'eq.purchase', select: '*', order: 'created_at.desc', limit: '300',
  }).catch(() => []);
  const ids = [...new Set((rows || []).map((r) => r.vehicle_id))];
  const vs = await L.rest.get(env, 'vehicles', { id: `in.(${ids.join(',') || 0})`, select: 'id,brand,model,year,slug' }).catch(() => []);
  const map = Object.fromEntries((vs || []).map((v) => [v.id, v]));
  const all = (rows || []).map((r) => {
    const p = readPayment(r);
    const v = map[r.vehicle_id] || {};
    return {
      id: p.id, reference: p.payment.reference || '', status: p.status, statusLabel: p.statusLabel,
      amount: p.amount, currency: p.currency, createdAt: p.createdAt,
      submittedAt: p.payment.submittedAt || '', paidAmount: p.payment.paidAmount || 0,
      customer: p.payment.customer || {}, bankAccountId: p.payment.bankAccountId || '',
      bankName: p.payment.bankName || '', accountNumber: p.payment.accountNumber || '',
      accountName: p.payment.accountName || '', accountCurrency: p.payment.bankCurrency || '',
      receiptName: p.payment.receiptName || '', hasReceipt: !!p.payment.receiptPath,
      receiptPath: p.payment.receiptPath || '',
      customerReference: p.payment.customerReference || '',
      amountTransferred: Number(p.payment.amountTransferred || 0),
      paymentDate: p.payment.paymentDate || '',
      paymentNotes: p.payment.paymentNotes || '',
      method: p.payment.method || 'manual_bank_transfer',
      reviewedAt: p.payment.reviewedAt || '', reviewedBy: p.payment.reviewedBy || '',
      reviewNote: p.payment.reviewNote || '', internalNote: p.payment.internalNote || '',
      vehicle: { id: v.id || r.vehicle_id, brand: v.brand || '', model: v.model || '', year: v.year || '', slug: v.slug || '' },
    };
  }).filter((p) => p.reference);   /* manual bank transfer + online Flutterwave payments */
  const payments = status ? all.filter((p) => p.status === status) : all;
  return L.json({
    payments,
    statuses: PAY_STATUSES.map((s) => ({ key: s, label: PAY_LABEL[s] })),
  });
});

route('PUT', '/api/admin/payments/:id', async ({ env, request, g, ctx }) => {
  const u = await L.writeStaff(env, request);
  const b = await readJson(request);
  const rows = await L.rest.get(env, 'orders', { id: `eq.${+g.id || 0}`, type: 'eq.purchase', select: '*' }).catch(() => []);
  const row = (rows || [])[0];
  if (!row) throw L.err(404, 'Payment not found.');
  if (!PAY_STATUSES.includes(b.status)) throw L.err(400, 'Unknown payment status.');
  const pay = readPayment(row).payment;
  /* a receipt is never enough: confirming always records who confirmed it */
  const next = {
    ...pay,
    status: b.status,
    reviewedAt: b.status === 'awaiting_payment' ? '' : new Date().toISOString(),
    reviewedBy: b.status === 'awaiting_payment' ? '' : u.email,
    reviewNote: b.reviewNote !== undefined ? String(b.reviewNote || '').slice(0, 1000) : (pay.reviewNote || ''),
    internalNote: b.internalNote !== undefined ? String(b.internalNote || '').slice(0, 2000) : (pay.internalNote || ''),
  };
  /* every approval and rejection is kept on the record */
  const auditTrail = Array.isArray(pay.audit) ? pay.audit : [];
  if (b.status !== pay.status) auditTrail.push({ at: new Date().toISOString(), by: u.email, from: pay.status || '', to: b.status, note: String(b.reviewNote || '').slice(0, 500) });
  next.audit = auditTrail.slice(-50);
  await L.rest.update(env, 'orders', { id: row.id }, {
    status: ORDER_STATUS_FOR_PAYMENT[b.status] || 'new',
    notes: JSON.stringify({ payment: next }),
  }, true);
  if (ctx) ctx.waitUntil(L.logActivity(env, u.email, 'payment_status_changed',
    `${pay.reference || ('order #' + row.id)}: ${row.status} -> ${b.status}`));
  if (ctx && row.user_id) {
    const notifCopy = {
      confirmed: ['Payment verified', `Your payment of ${row.currency} ${Number(row.amount || 0).toLocaleString()} has been verified in our bank account.`],
      rejected: ['Payment problem', 'We could not verify your payment. Please contact the dealership so we can help.'],
      refunded: ['Refund update', 'A refund has been processed for your order.'],
    }[b.status];
    if (notifCopy) ctx.waitUntil(L.sendNotification(env, row.user_id, notifCopy[0], notifCopy[1], '/account'));
  }
  if (ctx) ctx.waitUntil(paymentEmail(env, pay.customer && pay.customer.email,
    b.status === 'confirmed' ? 'Payment confirmed - ' + (pay.reference || '')
      : b.status === 'rejected' ? 'Payment not confirmed - ' + (pay.reference || '')
      : b.status === 'refunded' ? 'Refund update - ' + (pay.reference || '')
      : 'Payment update - ' + (pay.reference || ''),
    `Dear ${(pay.customer && pay.customer.name) || 'customer'},\n\n`
    + (b.status === 'confirmed'
      ? `We have verified your payment of ${row.currency} ${Number(row.amount || 0).toLocaleString()} and it is confirmed.${next.reviewNote ? ' ' + next.reviewNote : ''}\nYour purchase is confirmed. Delivery preparation begins next, and every step is shown in My Account.`
      : b.status === 'rejected'
        ? `We were not able to verify your payment.${next.reviewNote ? ' ' + next.reviewNote : ''}\nPlease check the reference and amount on your transfer, then contact the dealership so we can help.`
        : b.status === 'refunded'
          ? `A refund of ${row.currency} ${Number(row.amount || 0).toLocaleString()} has been processed for this order.${next.reviewNote ? ' ' + next.reviewNote : ''}\nPlease allow your bank's processing time for the funds to arrive. If anything looks wrong, contact the dealership.`
          : `Your payment is now: ${PAY_LABEL[b.status]}.${next.reviewNote ? ' ' + next.reviewNote : ''}`)
    + `\n\nReference: ${pay.reference || ''}\n\nKind regards,\nDM Motor Group`));
  return L.json({ ok: true, status: b.status, statusLabel: PAY_LABEL[b.status] });
});

route('GET', '/api/admin/payments/:id/receipt', async ({ env, request, g }) => {
  await L.staff(env, request);
  const rows = await L.rest.get(env, 'orders', { id: `eq.${+g.id || 0}`, type: 'eq.purchase', select: '*' }).catch(() => []);
  const row = (rows || [])[0];
  if (!row) throw L.err(404, 'Payment not found.');
  const pay = readPayment(row).payment;
  if (!pay.receiptPath) throw L.err(404, 'No receipt has been uploaded for this payment.');
  const url = await L.storageSignedUrl(env, 'payment-receipts', pay.receiptPath, 300);
  if (!url) throw L.err(404, 'The receipt file could not be opened.');
  return L.json({ ok: true, url, expiresIn: 300, name: pay.receiptName || 'receipt' });
});


/* =====================================================================
   FINANCE APPLICATIONS
   Customers apply online, upload documents and track the application.
   No approval is ever automatic: a lender decides outside this system,
   and staff only record the lender's actual terms (PUT .../terms) for
   the customer to review and accept. Accepting creates a normal
   purchase order for the down payment, payable by bank transfer under
   the same admin-verification rules as every other payment.
   Records live in the settings table as JSON (same durable pattern as
   sourcing requests), so no schema change is required.
   ===================================================================== */
const FIN_PREFIX = 'financing_application:';
const FIN_STATUSES = ['submitted', 'under_review', 'documents_requested', 'terms_offered', 'accepted', 'order_created', 'declined'];
const FIN_STATUS_LABEL = {
  submitted: 'Application received', under_review: 'Under review', documents_requested: 'Documents requested',
  terms_offered: 'Lender terms offered', accepted: 'Terms accepted', order_created: 'Order created — down payment awaited', declined: 'Application declined',
};
const finStatusLabel = (s) => FIN_STATUS_LABEL[s] || (s || '').replace(/_/g, ' ');
const financingAllProd = async (env) => {
  const rows = await L.rest.get(env, 'settings', { key: `like.${FIN_PREFIX}%`, select: 'key,value', limit: '2000' }).catch(() => []);
  return (rows || []).map((r) => { try { return JSON.parse(r.value); } catch { return null; } }).filter(Boolean)
    .sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)));
};
const financingGetProd = async (env, ref) => {
  const rows = await L.rest.get(env, 'settings', { key: `eq.${FIN_PREFIX}${String(ref || '').toLowerCase()}`, select: 'value' }).catch(() => []);
  try { return rows && rows[0] ? JSON.parse(rows[0].value) : null; } catch { return null; }
};
async function financingSaveProd(env, app) {
  app.updatedAt = new Date().toISOString();
  await L.rest.rpc(env, 'set_settings', { p: { [FIN_PREFIX + String(app.ref).toLowerCase()]: JSON.stringify(app).slice(0, 400000) } });
}
function financingTouch(app, by, note) {
  app.history = Array.isArray(app.history) ? app.history : [];
  app.history.push({ at: new Date().toISOString(), by: by || 'system', status: app.status, note: String(note || '').slice(0, 300) });
  app.history = app.history.slice(-40);
}
function financingIsOwner(app, u, email) {
  if (u && app.userId && String(app.userId) === String(u.id)) return true;
  if (u && u.email && String(u.email).toLowerCase() === String(app.customer.email || '').toLowerCase()) return true;
  return !!email && String(email).trim().toLowerCase() === String(app.customer.email || '').toLowerCase();
}
async function financingNotify(env, ctx, app, subject, text, notifTitle, notifBody) {
  if (app.customer && app.customer.email) {
    const send = paymentEmail(env, app.customer.email, subject, text);
    if (ctx) ctx.waitUntil(send); else await send.catch(() => {});
  }
  if (ctx && app.userId) ctx.waitUntil(L.sendNotification(env, app.userId, notifTitle || subject, notifBody || text.slice(0, 200), '/account'));
}
route('POST', '/api/financing/apply', async ({ env, request, ctx }) => {
  const b = await readJson(request);
  const vehicle = await checkoutVehicle(env, b);
  const name = String(b.name || '').trim().slice(0, 120);
  const email = String(b.email || '').trim().slice(0, 160).toLowerCase();
  if (!name || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) throw L.err(400, 'Please give your full name and a valid email address for your finance application.');
  const price = Number(vehicle.price || 0);
  const downPayment = Math.round(Number(b.downPayment || 0) * 100) / 100;
  if (!(downPayment > 0) || downPayment >= price) throw L.err(400, 'Enter a down payment greater than $0 and less than the vehicle price. The down payment reserves the vehicle and is credited against the purchase price.');
  let termMonths = Math.floor(Number(b.termMonths || 60));
  if (!(termMonths >= 6 && termMonths <= 96)) termMonths = 60;
  const u = await L.authUser(env, request).catch(() => null);
  const stamp = new Date().toISOString().slice(0, 10).replace(/-/g, '');
  const ref = `fin-${stamp}-${(crypto.randomUUID() || '').replace(/-/g, '').slice(0, 8)}`;
  const app = {
    ref, status: 'submitted', createdAt: new Date().toISOString(), updatedAt: new Date().toISOString(),
    userId: u ? u.id : null,
    customer: { name, email, phone: String(b.phone || '').trim().slice(0, 60), ...deliveryInfo(b) },
    vehicle: { id: vehicle.id, slug: vehicle.slug, brand: vehicle.brand, model: vehicle.model, year: vehicle.year, price, currency: vehicle.currency || 'USD' },
    downPayment, amountFinanced: Math.round((price - downPayment) * 100) / 100, termMonths,
    employmentStatus: String(b.employmentStatus || '').trim().slice(0, 60),
    monthlyIncome: Number(b.monthlyIncome) > 0 ? Number(b.monthlyIncome) : 0,
    lenderTerms: null, reviewNote: '', documents: [], orderReference: '', orderId: null, history: [],
  };
  financingTouch(app, email, 'Finance application submitted online');
  await financingSaveProd(env, app);
  if (ctx) {
    ctx.waitUntil(L.logActivity(env, email, 'financing_application_submitted', `${ref} - ${vehicle.brand} ${vehicle.model}`));
    ctx.waitUntil((async () => {
      const dealer = await dealershipEmail(env);
      if (dealer) await paymentEmail(env, dealer, `Finance application received - ${ref}`,
        `A finance application was submitted for the ${vehicle.brand} ${vehicle.model} ${vehicle.year}.\n\nReference: ${ref}\nCustomer: ${name} <${email}>\nVehicle price: ${vehicle.currency} ${price.toLocaleString()}\nDown payment: ${vehicle.currency} ${downPayment.toLocaleString()}\nAmount to finance: ${vehicle.currency} ${app.amountFinanced.toLocaleString()} over ${termMonths} months (requested)\n\nReview it in Admin → Financing applications. No approval exists until a lender provides one.`);
    })());
  }
  return L.json({
    ok: true, reference: ref, status: app.status, statusLabel: finStatusLabel(app.status),
    vehicle: app.vehicle, downPayment, amountFinanced: app.amountFinanced, termMonths,
    message: 'Your finance application has been received. This is not a loan approval — a lender reviews every application, and you will see the status and any lender terms in your account.',
  });
});
route('GET', '/api/financing/mine', async ({ env, request }) => {
  const u = await L.authUser(env, request).catch(() => null);
  if (!u) throw L.err(401, 'Please sign in to view your finance applications.');
  const mine = (await financingAllProd(env)).filter((a) => String(a.userId || '') === String(u.id) || String(a.customer.email || '').toLowerCase() === String(u.email || '').toLowerCase());
  return L.json({ ok: true, applications: mine.map((a) => ({ ...a, statusLabel: finStatusLabel(a.status) })) });
});
route('GET', '/api/financing/:ref', async ({ env, request, g }) => {
  const u = await L.authUser(env, request).catch(() => null);
  const app = await financingGetProd(env, g.ref);
  if (!app) throw L.err(404, 'Finance application not found.');
  const staffRole = u && ['admin', 'manager', 'viewer'].includes(u.role);
  if (!staffRole && !financingIsOwner(app, u, '')) throw L.err(403, 'This application belongs to another customer.');
  return L.json({ ok: true, application: { ...app, statusLabel: finStatusLabel(app.status) } });
});
route('POST', '/api/financing/:ref/documents', async ({ env, request, g, url, ctx }) => {
  const app = await financingGetProd(env, g.ref);
  if (!app) throw L.err(404, 'Finance application not found.');
  if (['order_created', 'declined'].includes(app.status)) throw L.err(409, 'This application is closed and can no longer accept documents.');
  const u = await L.authUser(env, request).catch(() => null);
  const email = String(url.searchParams.get('email') || '').trim();
  if (!financingIsOwner(app, u, email)) throw L.err(403, 'Verify your email address to upload documents for this application.');
  const fileName = String(url.searchParams.get('fileName') || 'document.jpg').slice(0, 120);
  const ext = (fileName.toLowerCase().match(/\.([a-z0-9]+)$/i) || [])[1] || 'jpg';
  if (!['jpg', 'jpeg', 'png', 'webp', 'pdf'].includes(ext)) throw L.err(400, 'Upload a JPG, JPEG, PNG, WebP or PDF document.');
  const declared = +(request.headers.get('content-length') || 0);
  if (declared > 8 * 1024 * 1024) throw L.err(413, 'The document must be 8 MB or smaller.');
  if (declared <= 0) throw L.err(400, 'Please choose your document file.');
  await L.storageEnsureBucket(env, 'financing-documents', false, 8);
  const objectPath = `${String(app.ref).replace(/[^A-Z0-9-]/gi, '')}-${Date.now().toString(36)}.${ext}`;
  const contentType = { jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', webp: 'image/webp', pdf: 'application/pdf' }[ext];
  await L.storageUpload(env, 'financing-documents', objectPath, request.body, contentType, true);
  app.documents = Array.isArray(app.documents) ? app.documents : [];
  app.documents.push({ name: fileName, path: objectPath, ext, size: declared, uploadedAt: new Date().toISOString() });
  financingTouch(app, app.customer.email, `Document uploaded: ${fileName}`);
  await financingSaveProd(env, app);
  if (ctx) {
    ctx.waitUntil(L.logActivity(env, app.customer.email, 'financing_document_uploaded', `${app.ref} - ${fileName}`));
    ctx.waitUntil((async () => {
      const dealer = await dealershipEmail(env);
      if (dealer) await paymentEmail(env, dealer, `Finance document uploaded - ${app.ref}`, `The customer uploaded a supporting document for finance application ${app.ref} (${fileName}). Review it in Admin → Financing applications.`);
    })());
  }
  return L.json({ ok: true, reference: app.ref, documents: app.documents });
});
route('POST', '/api/financing/:ref/accept', async ({ env, request, g, ctx }) => {
  const b = await readJson(request);
  const app = await financingGetProd(env, g.ref);
  if (!app) throw L.err(404, 'Finance application not found.');
  const u = await L.authUser(env, request).catch(() => null);
  if (!financingIsOwner(app, u, String(b.email || ''))) throw L.err(403, 'Only the applicant can accept these terms.');
  if (app.status !== 'terms_offered' || !app.lenderTerms) throw L.err(409, 'There are no lender terms awaiting your acceptance yet. Your application status is: ' + finStatusLabel(app.status) + '.');
  const currency = String(app.vehicle.currency || 'USD').toUpperCase();
  const accounts = await readBankAccounts(env, true).catch(() => []);
  const chosen = (accounts || []).find((a) => String(a.currency || '').toUpperCase() === currency);
  if (!chosen) throw Object.assign(L.err(503, 'No active receiving bank account is configured for ' + currency + ' yet. Please contact the dealership to complete your purchase.'), { expose: true });
  const reference = newReference();
  const notes = JSON.stringify({
    payment: {
      method: 'financing', reference, status: 'awaiting_payment',
      bankAccountId: chosen.id, bankName: chosen.bankName, accountName: chosen.accountName,
      accountNumber: chosen.accountNumber, routingNumber: chosen.routingNumber || '',
      accountType: chosen.accountType, bankCurrency: chosen.currency, country: chosen.country,
      branch: chosen.branch, swift: chosen.swift, iban: chosen.iban, instructions: chosen.instructions,
      customer: app.customer,
      vehicle: app.vehicle,
      paidAmount: app.downPayment, downPayment: app.downPayment, amountFinanced: app.amountFinanced,
      lenderTerms: app.lenderTerms, financingRef: app.ref,
      submittedAt: '', receiptUrl: '', receiptPath: '', receiptName: '', reviewedAt: '', reviewedBy: '', reviewNote: '',
    },
  });
  const row = await L.rest.insert(env, 'orders', {
    vehicle_id: app.vehicle.id, user_id: app.userId || (u ? u.id : null), type: 'purchase',
    amount: app.downPayment, currency, status: ORDER_STATUS_FOR_PAYMENT.awaiting_payment, notes,
  });
  app.status = 'order_created'; app.orderReference = reference; app.orderId = row && row.id ? row.id : null;
  financingTouch(app, app.customer.email, 'Customer accepted lender terms; down-payment order created');
  await financingSaveProd(env, app);
  if (ctx) {
    ctx.waitUntil(L.logActivity(env, app.customer.email, 'financing_terms_accepted', `${app.ref} -> order ${reference}`));
    ctx.waitUntil((async () => {
      await paymentEmail(env, app.customer.email, `Vehicle reserved - down payment details ${reference}`,
        `Dear ${app.customer.name || 'customer'},\n\nThank you for accepting the lender terms. Your order ${reference} is created for the ${app.vehicle.brand} ${app.vehicle.model} ${app.vehicle.year}.\n\n`
        + `The balance of ${currency} ${Number(app.amountFinanced).toLocaleString()} is financed under the accepted lender terms. To reserve the vehicle, please transfer the down payment:\n\n`
        + `Amount to transfer: ${currency} ${Number(app.downPayment).toLocaleString()}\nBank: ${chosen.bankName}${chosen.branch ? ' - ' + chosen.branch : ''}\nAccount name: ${chosen.accountName}\nAccount number: ${chosen.accountNumber}\n`
        + (chosen.iban ? `IBAN: ${chosen.iban}\n` : '') + (chosen.swift ? `SWIFT / BIC: ${chosen.swift}\n` : '')
        + `Reference to quote: ${reference}\n\n`
        + (chosen.instructions ? chosen.instructions + '\n\n' : '')
        + `Our accounts team verifies every transfer in the bank account by hand before confirming. Upload your receipt on the bank transfer page using reference ${reference}.\n\nKind regards,\nDM Motor Group`);
      const dealer = await dealershipEmail(env);
      if (dealer) await paymentEmail(env, dealer, `Finance terms accepted - down payment awaited ${reference}`, `Finance application ${app.ref} was accepted by the customer. Down-payment order ${reference} (${currency} ${Number(app.downPayment).toLocaleString()}) awaits transfer and admin verification.`);
    })());
    if (app.userId) ctx.waitUntil(L.sendNotification(env, app.userId, 'Finance terms accepted', `Order ${reference} created. Transfer your down payment quoting the reference to reserve the vehicle.`, '/account'));
  }
  return L.json({
    ok: true, reference, financingRef: app.ref, amount: app.downPayment, currency,
    account: publicBankAccount(chosen),
    message: 'Terms accepted. Transfer the down payment quoting your reference, then upload your receipt.',
  });
});
route('POST', '/api/financing/:ref/decline', async ({ env, request, g, ctx }) => {
  const b = await readJson(request).catch(() => ({}));
  const app = await financingGetProd(env, g.ref);
  if (!app) throw L.err(404, 'Finance application not found.');
  const u = await L.authUser(env, request).catch(() => null);
  if (!financingIsOwner(app, u, String(b.email || ''))) throw L.err(403, 'Only the applicant can decline these terms.');
  if (!['terms_offered', 'submitted', 'under_review', 'documents_requested'].includes(app.status)) throw L.err(409, 'This application can no longer be declined online.');
  app.status = 'declined';
  financingTouch(app, app.customer.email, 'Customer declined the offered terms');
  await financingSaveProd(env, app);
  if (ctx) ctx.waitUntil(L.logActivity(env, app.customer.email, 'financing_declined_by_customer', app.ref));
  return L.json({ ok: true, reference: app.ref, status: app.status, statusLabel: finStatusLabel(app.status) });
});
route('GET', '/api/admin/financing', async ({ env, request }) => {
  await L.staff(env, request);
  const items = await financingAllProd(env);
  return L.json({ ok: true, applications: items.map((a) => ({ ...a, statusLabel: finStatusLabel(a.status) })) });
});
route('PUT', '/api/admin/financing/:ref/review', async ({ env, request, g, ctx }) => {
  const u = await L.writeStaff(env, request);
  const b = await readJson(request);
  const app = await financingGetProd(env, g.ref);
  if (!app) throw L.err(404, 'Finance application not found.');
  const status = String(b.status || '');
  if (!['under_review', 'documents_requested', 'declined'].includes(status)) throw L.err(400, 'Invalid review status. Use under_review, documents_requested or declined.');
  if (['order_created', 'accepted'].includes(app.status)) throw L.err(409, 'This application has already been accepted by the customer.');
  app.status = status;
  if (b.note !== undefined) app.reviewNote = String(b.note || '').slice(0, 1000);
  financingTouch(app, u.email, String(b.note || ''));
  await financingSaveProd(env, app);
  if (ctx) {
    ctx.waitUntil(L.logActivity(env, u.email, 'financing_review', `${app.ref} -> ${status}`));
    ctx.waitUntil(financingNotify(env, ctx, app,
      `Finance application update - ${app.ref}`,
      `Dear ${app.customer.name || 'customer'},\n\nYour finance application ${app.ref} for the ${app.vehicle.brand} ${app.vehicle.model} is now: ${finStatusLabel(status)}.${app.reviewNote ? '\n\n' + app.reviewNote : ''}\n\nYou can follow your application in My Account. Kind regards,\nDM Motor Group`,
      'Finance application update', `Your finance application ${app.ref} is now: ${finStatusLabel(status)}.`));
  }
  return L.json({ ok: true, application: { ...app, statusLabel: finStatusLabel(app.status) } });
});
route('PUT', '/api/admin/financing/:ref/terms', async ({ env, request, g, ctx }) => {
  const u = await L.writeStaff(env, request);
  const b = await readJson(request);
  const app = await financingGetProd(env, g.ref);
  if (!app) throw L.err(404, 'Finance application not found.');
  if (['order_created', 'accepted', 'declined', 'terms_offered'].includes(app.status)) throw L.err(409, 'Terms can only be offered once, while the application is being reviewed.');
  const lenderName = String(b.lenderName || '').trim().slice(0, 120);
  if (!lenderName) throw L.err(400, 'Enter the lender name exactly as it appears on the lender decision.');
  const aprPercent = Number(b.aprPercent);
  const termMonths = Math.floor(Number(b.termMonths || app.termMonths || 60));
  const monthlyPayment = Number(b.monthlyPayment);
  if (!(aprPercent >= 0 && aprPercent <= 100)) throw L.err(400, 'Enter the lender APR percent from the decision letter.');
  if (!(monthlyPayment > 0)) throw L.err(400, 'Enter the lender monthly payment from the decision letter.');
  if (!(termMonths >= 6 && termMonths <= 96)) throw L.err(400, 'Enter a term between 6 and 96 months.');
  app.lenderTerms = {
    lenderName, aprPercent, termMonths, monthlyPayment,
    note: String(b.note || '').trim().slice(0, 1000),
    offeredAt: new Date().toISOString(), offeredBy: u.email,
  };
  app.status = 'terms_offered';
  financingTouch(app, u.email, `Lender terms offered by ${lenderName}`);
  await financingSaveProd(env, app);
  if (ctx) {
    ctx.waitUntil(L.logActivity(env, u.email, 'financing_terms_offered', `${app.ref} - ${lenderName}`));
    ctx.waitUntil(financingNotify(env, ctx, app,
      `Lender terms offered - ${app.ref}`,
      `Dear ${app.customer.name || 'customer'},\n\nGood news: ${lenderName} has provided terms for your finance application ${app.ref} (${app.vehicle.brand} ${app.vehicle.model}).\n\nAmount financed: ${app.vehicle.currency} ${Number(app.amountFinanced).toLocaleString()}\nAPR: ${aprPercent}%\nTerm: ${termMonths} months\nMonthly payment: ${app.vehicle.currency} ${Number(monthlyPayment).toLocaleString()}${app.lenderTerms.note ? '\n\n' + app.lenderTerms.note : ''}\n\nPlease review these terms in My Account. Nothing is charged and no order is created until you accept them.\n\nKind regards,\nDM Motor Group`,
      'Lender terms offered', `Lender terms for ${app.ref} are ready to review in My Account.`));
  }
  return L.json({ ok: true, application: { ...app, statusLabel: finStatusLabel(app.status) } });
});
route('GET', '/api/admin/financing/:ref/documents/:idx', async ({ env, request, g }) => {
  await L.staff(env, request);
  const app = await financingGetProd(env, g.ref);
  if (!app) throw L.err(404, 'Finance application not found.');
  const doc = (app.documents || [])[+g.idx || 0];
  if (!doc || !doc.path) throw L.err(404, 'Document not found.');
  const url = await L.storageSignedUrl(env, 'financing-documents', doc.path, 300);
  if (!url) throw L.err(404, 'The document file could not be opened.');
  return L.json({ ok: true, url, expiresIn: 300, name: doc.name || 'document' });
});

/* ---------------- settings & activity ----------------
   Secret material never leaves the server through the general settings API.
   Payment credentials are managed exclusively by /api/admin/payment-settings. */
const SENSITIVE_SETTING_KEY = /(secret|api_key|apikey|token|password|private_key|encryption_key|credential|ein|documents)/i;
const FLW_MODES = ['test', 'live'];
const FLW_CLEARABLE = ['flutterwave_secret_key', 'flutterwave_encryption_key', 'flutterwave_webhook_secret'];

function validateCredential(value, label) {
  const v = String(value || '').trim();
  if (!v) throw L.err(400, `${label} cannot be empty.`);
  if (/\s/.test(v)) throw L.err(400, `${label} cannot contain spaces.`);
  if (v.length < 12 || v.length > 300) throw L.err(400, `${label} must be between 12 and 300 characters.`);
  return v;
}

async function paymentSettingsConfig(env, request) {
  const s = await getSettingsMap(env);
  const origin = new URL(request.url, 'http://x').origin;
  return {
    provider: s.payment_provider || 'none',
    mode: FLW_MODES.includes(s.flutterwave_mode) ? s.flutterwave_mode : 'live',
    cardPayments: (s.payment_provider || 'none') === 'flutterwave' && s.card_payments_enabled !== 'no',
    publicKey: s.flutterwave_public_key || '',
    secretConfigured: !!s.flutterwave_secret_key,
    secretMasked: maskSecret(s.flutterwave_secret_key),
    encryptionConfigured: !!s.flutterwave_encryption_key,
    encryptionMasked: maskSecret(s.flutterwave_encryption_key),
    webhookSecretConfigured: !!s.flutterwave_webhook_secret,
    webhookSecretMasked: maskSecret(s.flutterwave_webhook_secret),
    webhookUrl: `${origin}/api/webhooks/flutterwave`,
    /* Verification is always performed by the provider's server-side API.
       There is deliberately no switch to weaken this. */
    verification: 'server',
  };
}

route('GET', '/api/admin/settings', async ({ env, request }) => {
  await L.staff(env, request);
  const rows = await L.rest.get(env, 'settings', { select: '*' });
  const safe = (rows || []).filter((r) => !SENSITIVE_SETTING_KEY.test(r.key));
  return L.json(normalizeSettings(safe));
});

route('PUT', '/api/admin/settings', async ({ env, request, ctx }) => {
  const u = await L.requireAuth(env, request, ['admin']);
  const b = await readJson(request);
  const clean = {};
  for (const [k, v] of Object.entries(b || {})) {
    if (SENSITIVE_SETTING_KEY.test(k)) throw L.err(400, `${k} is a secret — change it on the Payment Settings or Integrations page.`);
    if (typeof v === 'string') clean[k] = v.slice(0, 500);
  }
  if (!Object.keys(clean).length) throw L.err(400, 'Nothing to update.');
  /* canonical UI keys -> existing settings rows, so no duplicate keys appear */
  await L.rest.rpc(env, 'set_settings', { p: toDbSettingsPatch(clean) });
  if (ctx) ctx.waitUntil(L.logActivity(env, u.email, 'settings_updated', Object.keys(clean).join(', ')));
  return L.json({ ok: true });
});

/* =================================================================
   COMPANY INFORMATION & BUSINESS VERIFICATION
   Company facts live in the settings table (one key per field). Private
   fields (EIN, document metadata) are never returned by the public API.
   Documents live in a PRIVATE storage bucket and are only reachable by an
   administrator through short-lived signed URLs.
   ================================================================= */
const COMPANY_BUCKET = 'company-documents';
const COMPANY_DOC_KINDS = {
  state_registration: 'State Business Registration Certificate',
  articles_organization: 'Articles of Organization',
  articles_incorporation: 'Articles of Incorporation',
  business_license: 'Business License',
  tax_registration: 'Tax Registration Document',
  international_registration: 'International Registration Document (optional — only if applicable)',
};
const COMPANY_PUBLIC_KEYS = [
  'biz_legal_name', 'biz_legal_entity', 'biz_type', 'biz_registration_no', 'biz_dealer_license',
  'biz_license_type', 'biz_license_status', 'biz_license_expires', 'biz_license_authority',
  'biz_address_street', 'biz_address_unit',
  'biz_building_number', 'biz_plot_number', 'biz_po_box', 'biz_city', 'biz_state', 'biz_zip',
  'biz_country', 'biz_email', 'biz_phone', 'biz_website', 'biz_show_registration',
  'biz_show_address_details', 'biz_show_website', 'biz_verified', 'biz_verified_at',
];
const COMPANY_EDIT_KEYS = [...COMPANY_PUBLIC_KEYS, 'biz_ein', 'biz_verification_note'];

async function companyMap(env) {
  const rows = await L.rest.get(env, 'settings', { key: 'like.biz_%', select: 'key,value' }).catch(() => []);
  return Object.fromEntries((rows || []).map((r) => [r.key, String(r.value || '')]));
}
function companyDocs(m) {
  try { const d = JSON.parse(m.biz_documents || '[]'); return Array.isArray(d) ? d : []; } catch { return []; }
}
function companyPublic(m) {
  const out = {};
  for (const k of COMPANY_PUBLIC_KEYS) out[k] = m[k] || '';
  /* Never publish an identifier unless an administrator explicitly enabled it. */
  if (out.biz_show_registration !== '1') out.biz_registration_no = '';
  if (out.biz_show_address_details !== '1') {
    out.biz_address_unit = ''; out.biz_building_number = ''; out.biz_plot_number = ''; out.biz_po_box = '';
  }
  if (out.biz_show_website !== '1') out.biz_website = '';
  out.biz_verified = out.biz_verified === '1' && !!out.biz_verified_at;
  return out;
}
function companyPatch(body) {
  const clean = {};
  for (const k of COMPANY_EDIT_KEYS) {
    if (!(k in (body || {}))) continue;
    clean[k] = String(body[k] == null ? '' : body[k]).trim().slice(0, 300);
  }
  if ('biz_type' in clean && clean.biz_type && !['LLC', 'Corporation', 'Sole Proprietorship', 'Partnership', 'Other'].includes(clean.biz_type)) throw L.err(400, 'Choose a valid business type.');
  if ('biz_state' in clean && clean.biz_state && !/^[A-Za-z]{2}$/.test(clean.biz_state)) throw L.err(400, 'State must be a two-letter code.');
  if ('biz_zip' in clean && clean.biz_zip && !/^\d{5}(-\d{4})?$/.test(clean.biz_zip)) throw L.err(400, 'ZIP must be 12345 or 12345-6789.');
  if ('biz_email' in clean && clean.biz_email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(clean.biz_email)) throw L.err(400, 'Enter a valid business email.');
  if ('biz_phone' in clean && clean.biz_phone && !/^[+()\d\s.-]{7,25}$/.test(clean.biz_phone)) throw L.err(400, 'Enter a valid business phone.');
  if ('biz_website' in clean && clean.biz_website && !/^https?:\/\/[^\s]+\.[^\s]+$/i.test(clean.biz_website)) throw L.err(400, 'Website must start with https:// or http://.');
  if ('biz_ein' in clean && clean.biz_ein && !/^\d{2}-?\d{7}$/.test(clean.biz_ein)) throw L.err(400, 'EIN must be 9 digits (12-3456789).');
  for (const k of ['biz_show_registration', 'biz_show_address_details', 'biz_show_website']) {
    if (k in clean) clean[k] = clean[k] === '1' || clean[k] === 'true' || clean[k] === 'on' ? '1' : '0';
  }
  if ('biz_verified' in clean) clean.biz_verified = clean.biz_verified === '1' || clean.biz_verified === 'true' ? '1' : '0';
  return clean;
}

route('GET', '/api/company', async ({ env }) => L.json(companyPublic(await companyMap(env))));

route('GET', '/api/admin/company', async ({ env, request }) => {
  const u = await L.staff(env, request, ['admin']);
  void u;
  const m = await companyMap(env);
  const docs = companyDocs(m).map((d) => ({ ...d, url: '' }));
  return L.json({ ...companyPublic(m), biz_ein: m.biz_ein || '', biz_verification_note: m.biz_verification_note || '', documents: docs });
});

route('PUT', '/api/admin/company', async ({ env, request, ctx }) => {
  const u = await L.staff(env, request, ['admin']);
  const clean = companyPatch(await readJson(request));
  if (!Object.keys(clean).length) throw L.err(400, 'Nothing to update.');
  await L.rest.rpc(env, 'set_settings', { p: clean });
  if (ctx) ctx.waitUntil(L.logActivity(env, u.email, 'company_info_updated', Object.keys(clean).join(', ')));
  return L.json({ ok: true, updated: Object.keys(clean) });
});

route('PUT', '/api/admin/company/document', async ({ env, request, url, ctx }) => {
  const u = await L.staff(env, request, ['admin']);
  const q = url.searchParams;
  const kind = String(q.get('kind') || '');
  if (!COMPANY_DOC_KINDS[kind]) throw L.err(400, 'Unknown document type.');
  const orig = String(q.get('filename') || 'document.pdf');
  const ext = (orig.toLowerCase().match(/\.([a-z0-9]+)$/i) || [])[1] || 'pdf';
  const MIME = { pdf: 'application/pdf', jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png' };
  const contentType = MIME[ext];
  if (!contentType) throw L.err(400, 'Allowed formats: PDF, JPG, PNG.');
  const declared = String(request.headers.get('content-type') || '').split(';')[0].trim().toLowerCase();
  if (declared && declared !== 'application/octet-stream' && !declared.startsWith(contentType.split('/')[0] + '/')) throw L.err(400, 'File type does not match its extension.');
  if (+(request.headers.get('content-length') || 0) > 10 * 1024 * 1024) throw L.err(413, 'Maximum document size is 10 MB.');
  await L.storageEnsureBucket(env, COMPANY_BUCKET, false, 10);
  const id = String(q.get('id') || '').slice(0, 80) || crypto.randomUUID();
  const path = `company/${kind}/${id}-${Date.now().toString(36)}.${ext}`;
  await L.storageUpload(env, COMPANY_BUCKET, path, request.body, contentType, true);
  const now = new Date().toISOString();
  const docs = companyDocs(await companyMap(env)).map((d) => d.id === id ? { ...d, active: false, replacedAt: now } : d);
  docs.push({
    id, kind, label: COMPANY_DOC_KINDS[kind], fileName: orig.slice(0, 200), mimeType: contentType,
    size: +(request.headers.get('content-length') || 0) || 0, path, uploadedAt: now,
    expiresAt: String(q.get('expiresAt') || ''), active: true,
  });
  await L.rest.rpc(env, 'set_settings', { p: { biz_documents: JSON.stringify(docs) } });
  if (ctx) ctx.waitUntil(L.logActivity(env, u.email, 'company_document_uploaded', `${kind} (${id})`));
  return L.json({ ok: true, id, kind });
});

route('PATCH', '/api/admin/company/document/:id', async ({ env, request, g, ctx }) => {
  const u = await L.staff(env, request, ['admin']);
  const b = await readJson(request);
  const id = String(g.id || '');
  const docs = companyDocs(await companyMap(env));
  const doc = docs.find((d) => d.id === id);
  if (!doc) throw L.err(404, 'Document not found.');
  if ('expiresAt' in b) doc.expiresAt = String(b.expiresAt || '').slice(0, 20);
  if ('label' in b) doc.label = String(b.label || '').slice(0, 120);
  await L.rest.rpc(env, 'set_settings', { p: { biz_documents: JSON.stringify(docs) } });
  if (ctx) ctx.waitUntil(L.logActivity(env, u.email, 'company_document_updated', id));
  return L.json({ ok: true });
});

route('DELETE', '/api/admin/company/document/:id', async ({ env, request, g, ctx }) => {
  const u = await L.staff(env, request, ['admin']);
  const id = String(g.id || '');
  const docs = companyDocs(await companyMap(env));
  const doc = docs.find((d) => d.id === id);
  if (!doc) throw L.err(404, 'Document not found.');
  await fetch(L.storageUrl(env, COMPANY_BUCKET, doc.path), { method: 'DELETE', headers: L.storageHeaders(env) }).catch(() => {});
  await L.rest.rpc(env, 'set_settings', { p: { biz_documents: JSON.stringify(docs.filter((d) => d.id !== id)) } });
  if (ctx) ctx.waitUntil(L.logActivity(env, u.email, 'company_document_deleted', id));
  return L.json({ ok: true });
});

route('GET', '/api/admin/company/document/:id/url', async ({ env, request, g }) => {
  await L.staff(env, request, ['admin']);
  const doc = companyDocs(await companyMap(env)).find((d) => d.id === String(g.id || ''));
  if (!doc) throw L.err(404, 'Document not found.');
  const signed = await L.storageSignedUrl(env, COMPANY_BUCKET, doc.path, 300);
  if (!signed) throw L.err(503, 'Could not create a secure link. Please try again.');
  return L.json({ url: signed });
});

/* ---------------- AI vehicle video scanner ----------------
   Reports are produced by the local laptop scanner (a Worker cannot read
   files from a customer's computer). Only structured, reviewed data is
   accepted here; the Worker never fabricates a vehicle or a price. */
const SCAN_PREFIX = 'vehicle_video_report:';

async function scanReports(env) {
  /* Read every scan report. Supabase caps a single read at 1000 rows, so page
   * through the settings table instead of trusting one request. */
  const all = [];
  const CHUNK = 200;
  for (let offset = 0; ; offset += CHUNK) {
    const part = await L.rest.get(env, 'settings', {
      key: `like.${SCAN_PREFIX}%`, select: 'key,value',
      order: 'key.asc', limit: String(CHUNK), offset: String(offset),
    }).catch(() => []);
    all.push(...(part || []));
    if (!part || part.length < CHUNK) break;
  }
  return all.map((r) => { try { return JSON.parse(r.value); } catch { return null; } }).filter(Boolean);
}
route('GET', '/api/admin/video-scan/overview', async ({ env, request }) => {
  await L.requireAuth(env, request, ['admin']);
  const reports = await scanReports(env);
  const identity = (r) => `${String((r.identified && r.identified.make) || '').toLowerCase()}|${String((r.identified && r.identified.model) || '').toLowerCase()}|${String((r.identified && r.identified.year) || '').toLowerCase()}|${String((r.identified && r.identified.trim) || '').toLowerCase()}`;
  const ids = new Set(reports.filter((r) => r.status !== 'rejected').map(identity));
  const counted = new Set();
  for (const r of reports) {
    const key = identity(r);
    if (counted.has(key)) { r.duplicateOf = r.duplicateOf || 'duplicate identity'; }
    counted.add(key);
  }
  const notVerified = (s) => !s || /^not verified$/i.test(String(s).trim());
  const fullyIdentified = reports.filter((r) => !notVerified(r.identified?.make) && !notVerified(r.identified?.model)).length;
  return L.json({
    reports,
    stats: {
      /* Every scanned video is one car in the collection — never collapse the
       * count by identity. Repeats are reported separately as duplicates. */
      vehiclesIdentified: reports.length,
      fullyIdentified,
      needsIdentification: reports.length - fullyIdentified,
      uniqueModels: ids.size,
      totalReports: reports.length,
      videosProcessed: reports.filter((r) => r.status !== 'queued').length,
      duplicates: reports.filter((r) => !!r.duplicateOf || r.duplicate === true).length,
      needsReview: reports.filter((r) => r.status === 'needs_review' || !r.priceResearch || r.priceResearch.status !== 'verified').length,
      priceVerified: reports.filter((r) => r.priceResearch && r.priceResearch.status === 'verified').length,
      sources: reports.reduce((n, r) => n + ((r.priceResearch && r.priceResearch.sources && r.priceResearch.sources.length) || 0), 0),
      approved: reports.filter((r) => r.status === 'approved' || r.status === 'published').length,
    },
  });
});
route('POST', '/api/admin/video-scan/scan', async ({ env, request }) => {
  await L.requireAuth(env, request, ['admin']);
  throw Object.assign(L.err(400, 'Video files live on your computer, so scanning must be started there. Run: node scripts/vehicle-video-scanner.mjs --folder "C:\\Users\\HP\\Downloads" --api'), { expose: true });
});
route('POST', '/api/admin/video-scan/import', async ({ env, request, ctx }) => {
  const u = await L.requireAuth(env, request, ['admin']);
  const b = await L.readJson(request);
  const list = Array.isArray(b.reports) ? b.reports : (b.report ? [b.report] : []);
  if (!list.length) throw L.err(400, 'No reports supplied.');
  let saved = 0;
  for (const r of list) {
    if (!r || !r.hash || !/^[a-f0-9]{16,64}$/.test(String(r.hash))) continue;
    await L.rest.rpc(env, 'set_settings', { p: { [`${SCAN_PREFIX}${r.hash}`]: JSON.stringify({ ...r, importedAt: new Date().toISOString() }).slice(0, 20000) } });
    saved++;
  }
  if (ctx) ctx.waitUntil(L.logActivity(env, u.email, 'video_scan_imported', `${saved} report(s)`));
  return L.json({ ok: true, saved });
});
route('PUT', '/api/admin/video-scan/report/:hash', async ({ env, request, g, ctx }) => {
  const u = await L.requireAuth(env, request, ['admin']);
  const hash = String(g.hash || '').toLowerCase();
  if (!/^[a-f0-9]{16,64}$/.test(hash)) throw L.err(400, 'Invalid report id.');
  const rows = await L.rest.get(env, 'settings', { key: `eq.${SCAN_PREFIX}${hash}`, select: 'value' }).catch(() => []);
  const current = rows && rows[0] ? JSON.parse(rows[0].value || '{}') : null;
  if (!current) throw L.err(404, 'Scan report not found.');
  const b = await L.readJson(request);
  const updated = { ...current };
  if (b.status && ['needs_review', 'reviewed', 'approved', 'published', 'rejected'].includes(b.status)) updated.status = b.status;
  if (b.priceResearch && typeof b.priceResearch === 'object') {
    updated.priceResearch = {
      status: b.priceResearch.status === 'verified' ? 'verified' : 'PRICE NOT VERIFIED',
      range: b.priceResearch.range || [], recommended: Number(b.priceResearch.recommended) || 0,
      currency: String(b.priceResearch.currency || 'USD').slice(0, 8),
      sources: Array.isArray(b.priceResearch.sources) ? b.priceResearch.sources.slice(0, 20) : [],
      researchedAt: String(b.priceResearch.researchedAt || new Date().toISOString()),
      method: String(b.priceResearch.method || 'manual comparison research').slice(0, 400),
    };
  }
  if (typeof b.reviewNote === 'string') updated.reviewNote = b.reviewNote.slice(0, 1000);
  await L.rest.rpc(env, 'set_settings', { p: { [`${SCAN_PREFIX}${hash}`]: JSON.stringify(updated).slice(0, 20000) } });
  if (ctx) ctx.waitUntil(L.logActivity(env, u.email, 'video_scan_report_updated', `${hash}: ${updated.status}`));
  return L.json({ ok: true, report: updated });
});
route('POST', '/api/admin/video-scan/publish/:hash', async ({ env, request, g, ctx }) => {
  const u = await L.requireAuth(env, request, ['admin']);
  const hash = String(g.hash || '').toLowerCase();
  if (!/^[a-f0-9]{16,64}$/.test(hash)) throw L.err(400, 'Invalid report id.');
  const rows = await L.rest.get(env, 'settings', { key: `eq.${SCAN_PREFIX}${hash}`, select: 'value' }).catch(() => []);
  const r = rows && rows[0] ? JSON.parse(rows[0].value || '{}') : null;
  if (!r) throw L.err(404, 'Scan report not found.');
  if (r.status !== 'approved') throw L.err(409, 'Approve this vehicle before publishing it.');
  if (!r.priceResearch || r.priceResearch.status !== 'verified' || !(Number(r.priceResearch.recommended) > 0)) throw L.err(409, 'PRICE NOT VERIFIED — add researched price and sources before publishing.');
  if (r.videoUrl && r.videoUrl.startsWith('http')) {
    const exists = await L.rest.get(env, 'vehicles', { slug: `eq.${imp(r.slug || hash)}`, select: 'id' }).catch(() => []);
    if (exists && exists.length) throw L.err(409, 'A vehicle with this slug already exists.');
  }
  const id = r.identified || {};
  const inserted = await L.rest.insert(env, 'vehicles', {
    slug: String(r.slug || `${id.make || 'vehicle'}-${id.model || 'unknown'}-${id.year || 'unknown'}-${hash.slice(0, 6)}`).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 80),
    status: 'draft', brand: String(id.make || 'Not verified').slice(0, 120), model: String(id.model || 'Not verified').slice(0, 120),
    year: /^\d{4}$/.test(String(id.year)) ? +id.year : null, body_type: String(id.body || '').slice(0, 80),
    price: Number(r.priceResearch.recommended), currency: String(r.priceResearch.currency || 'USD').slice(0, 8),
    vin: String(id.vin || '').slice(0, 80),
    description: `Prepared from video scan ${r.sourceFile || ''}. ${r.evidence || ''}`.slice(0, 2000),
    ownership_info: `Source: ${r.sourceFile || ''}. Review before publishing.`.slice(0, 1000),
  });
  /* Attach the ORIGINAL uploaded video — never a generated image or a copy. */
  if (inserted && inserted.id && r.videoUrl && String(r.videoUrl).startsWith('http')) {
    await L.rest.insert(env, 'media', {
      vehicle_id: inserted.id, type: 'video', url: String(r.videoUrl).slice(0, 1000),
      thumb_url: '', category: 'video', position: 0, is_video_cover: true,
    }).catch(() => {});
  }
  r.status = 'published'; r.publishedVehicleId = inserted && inserted.id; r.publishedAt = new Date().toISOString();
  await L.rest.rpc(env, 'set_settings', { p: { [`${SCAN_PREFIX}${hash}`]: JSON.stringify(r).slice(0, 20000) } });
  if (ctx) ctx.waitUntil(L.logActivity(env, u.email, 'video_scan_published', `${hash} -> vehicle #${(inserted && inserted.id) || ''}`));
  return L.json({ ok: true, id: inserted && inserted.id, status: 'draft' });
});

/* ==========================================================================
   VEHICLE PARTS GALLERY — classify frames taken from the vehicle's own video.
   The browser samples the original video; the server asks the configured AI
   provider which components actually appear in each frame. No component is
   assigned to a vehicle without visible evidence.
   ========================================================================== */
route('POST', '/api/vehicle-parts/classify', async ({ env, request, ip }) => {
  if (!L.rateLimit(`parts:${ip}`, 60, 60000)) throw L.err(429, 'Too many part scans. Please wait a minute.');
  const b = await L.readJson(request, 8 * 1024 * 1024);
  const frames = (Array.isArray(b.frames) ? b.frames : []).slice(0, 10);
  if (!frames.length) throw L.err(400, 'No video frames supplied.');
  const images = [];
  for (const f of frames) {
    const clean = String((f && f.dataBase64) || '').replace(/^data:[^;]+;base64,/, '');
    if (!clean || clean.length > Math.ceil(1.2 * 1024 * 1024 * 4 / 3)) throw L.err(413, 'A sampled frame is too large.');
    images.push({ name: String((f && f.name) || 'frame'), mimeType: 'image/jpeg', dataBase64: clean });
  }
  const parts = ['tyres','wheels','engine','transmission','brakes','seats','dashboard','steering','headlights','taillights','front bumper','rear bumper','body','suspension','exhaust','battery','interior','air conditioning','sunroof','cameras sensors'];
  const prompt = [
    'You are inspecting frames sampled from ONE vehicle walkaround video. I will send ' + images.length + ' JPEG images in the exact order 0,1,2,...',
    'For each image, list ONLY the components actually visible from this list: ' + parts.join(', ') + '.',
    'Ignore blurry, dark, cropped, obstructed or poorly framed views. Never identify a component you cannot see clearly.',
    'Return ONLY valid JSON: {"frames":[{"index":0,"components":["tyres"],"quality":"clear"}],"best":{"tyres":{"index":0,"quality":"clear"}}}.',
    'In "best", choose ONE frame per component where that component is sharply focused, well lit, unobstructed and clearly the subject. Omit any component without such a frame.',
    'Never guess, never name a manufacturer or model, and never assign a frame where the component is unclear.',
  ].join(' ');
  /* provider key: private ai_secrets first, worker env as fallback */
  const secrets = await L.rest.get(env, 'ai_secrets', { select: 'key,value' }).catch(() => []);
  const secret = (k) => { const row = (secrets || []).find((s) => s.key === k); return row && row.value ? String(row.value) : ''; };
  const geminiKey = secret('gemini_api_key') || env.GEMINI_API_KEY || '';
  const openaiKey = secret('openai_api_key') || env.OPENAI_API_KEY || '';
  const provider = geminiKey ? 'gemini' : 'openai';
  const apiKey = provider === 'gemini' ? geminiKey : openaiKey;
  if (!apiKey) throw Object.assign(L.err(503, 'AI part scan is being prepared.'), { expose: true });
  let result;
  try { result = await L.aiGenerate(env, { provider, apiKey, images, prompt }); }
  catch (e) { throw Object.assign(L.err(503, `AI part scan unavailable: ${String(e.message || e).slice(0, 200)}`), { expose: true }); }
  const rows = (result && Array.isArray(result.frames) ? result.frames : []).filter((x) => x && Number.isInteger(Number(x.index)))
    .map((x) => ({ index: Number(x.index), components: Array.isArray(x.components) ? x.components.map(String).filter((c) => parts.includes(c)).slice(0, 10) : [], quality: String(x.quality || 'clear').slice(0, 10) }));
  const best = {};
  const rawBest = (result && result.best && typeof result.best === 'object') ? result.best : {};
  for (const [c, info] of Object.entries(rawBest)) {
    if (!parts.includes(c) || !info) continue;
    const idx = Number(info.index);
    if (Number.isInteger(idx) && idx >= 0 && idx < images.length && String(info.quality || '').toLowerCase() === 'clear') best[c] = { index: idx, quality: 'clear' };
  }
  return L.json({ frames: rows, best });
});

/* ==========================================================================
   ADD MOTOR — video-first upload, AI listing draft, document scan, valuation
   and human review. Nothing is published automatically; every inferred fact
   is labelled Not Verified, and no price is invented by the AI.
   ========================================================================== */
const ADD_MOTOR_PREFIX = 'add_motor_draft:';
const ADD_MOTOR_FIELDS = ['brand', 'model', 'year', 'registrationYear', 'trim', 'engineCapacity', 'engineType', 'transmission', 'fuelType', 'mileage', 'exteriorColor', 'interiorColor', 'vin', 'engineNumber', 'condition', 'bodyType', 'description', 'features', 'visibleDamage', 'interiorNotes', 'exteriorNotes', 'documentFindings', 'evidence', 'confidence', 'unverified'];
const addMotorDrafts = async (env) => {
  const rows = await L.rest.get(env, 'settings', { key: `like.${ADD_MOTOR_PREFIX}%`, select: 'key,value' }).catch(() => []);
  return rows.map((r) => { try { return JSON.parse(r.value); } catch { return null; } }).filter(Boolean);
};
const saveAddMotorDraft = async (env, draft) => L.rest.rpc(env, 'set_settings', {
  p: { [`${ADD_MOTOR_PREFIX}${draft.id}`]: JSON.stringify(draft).slice(0, 40000) },
});
const NV = (v) => (v == null || v === '' || /^not verified$/i.test(String(v)) ? 'Not Verified' : String(v));

route('POST', '/api/admin/add-motor/scan', async ({ env, request, ctx }) => {
  const u = await L.staff(env, request, ['admin', 'manager']);
  const MAX = 100 * 1024 * 1024;
  if (+(request.headers.get('content-length') || 0) > MAX) throw L.err(413, 'Upload too large. The video limit is 100 MB.');
  const b = await L.readJson(request, MAX);
  const video = b.video && typeof b.video.dataBase64 === 'string' ? b.video : null;
  if (!video) throw L.err(400, 'A video is required. Add Motor uploads videos, not photographs.');
  const VIDEO_MIME = { 'video/mp4': 'mp4', 'video/webm': 'webm', 'video/x-m4v': 'm4v', 'video/quicktime': 'mov' };
  const DOC_MIME = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp', 'application/pdf': 'pdf' };
  const mt = String(video.mimeType || '').split(';')[0].trim().toLowerCase();
  if (!VIDEO_MIME[mt]) throw L.err(400, 'Upload an MP4, WebM, M4V or MOV car video.');
  const decode = (value, limit) => {
    const clean = String(value || '').replace(/^data:[^;]+;base64,/, '');
    if (!clean || clean.length > Math.ceil(limit * 4 / 3) + 4) return null;
    try { return Uint8Array.from(atob(clean), (c) => c.charCodeAt(0)); } catch { return null; }
  };
  const videoBytes = decode(video.dataBase64, 90 * 1024 * 1024);
  if (!videoBytes || !videoBytes.length) throw L.err(413, 'Video is empty or larger than 90 MB.');
  const frames = (Array.isArray(b.frames) ? b.frames : []).slice(0, 12);
  const frameParts = [];
  for (const fr of frames) {
    const fm = String((fr && fr.mimeType) || '').split(';')[0].trim().toLowerCase();
    if (fm !== 'image/jpeg') throw L.err(400, 'Video frames must be JPEG images.');
    const clean = String((fr && fr.dataBase64) || '').replace(/^data:[^;]+;base64,/, '');
    if (!clean || clean.length > Math.ceil((8 * 1024 * 1024) * 4 / 3) + 4) throw L.err(413, 'A sampled video frame is too large.');
    frameParts.push({ name: String((fr && fr.name) || 'frame'), mimeType: fm, dataBase64: clean });
  }
  const docs = (Array.isArray(b.documents) ? b.documents : []).slice(0, 8);
  const docParts = [];
  const docUrls = [];
  for (const d of docs) {
    const dm = String((d && d.mimeType) || '').split(';')[0].trim().toLowerCase();
    if (!DOC_MIME[dm]) throw L.err(400, 'Documents must be JPEG, PNG, WebP or PDF.');
    const bytes = decode(d && d.dataBase64, 8 * 1024 * 1024);
    if (!bytes || !bytes.length) throw L.err(413, 'Each document must be 8 MB or smaller.');
    docParts.push({ name: String(d.name || 'document'), mimeType: dm, dataBase64: String(d.dataBase64) });
    try {
      const path = `v-docs/${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}.${DOC_MIME[dm]}`;
      docUrls.push(await L.storageUpload(env, 'vehicle-media', path, bytes, dm, false));
    } catch {}
  }

  const prompt = [
    'You are a professional automotive data extractor for DM Motor Group.',
    'Analyse ALL the supplied frames sampled from across the ENTIRE video, plus the video itself where the provider supports it. If documents are also supplied, read them and cross-check the video.',
    'Return ONLY valid JSON (no markdown, no commentary) with exactly these keys:',
    '{"brand","model","generation","year","yearRange","registrationYear","trim","specialEdition","bodyType","engineCapacity","engineConfiguration","horsepower","torque","transmission","drivetrain","fuelType","mileage","exteriorColor","interiorColor","seatingCapacity","doors","dimensions","fuelEconomy","safetyFeatures":[],"interiorFeatures":[],"exteriorFeatures":[],"technologyFeatures":[],"entertainmentFeatures":[],"performanceFeatures":[],"drivingModes":[],"specialFeatures":[],"condition","location","vin","engineNumber","serviceHistory","accidentHistory","visualCoverage":{},"features":[],"visibleDamage":[],"interiorNotes":[],"exteriorNotes":[],"documentFindings":[],"description","evidence","evidenceMap":{},"confidence","missingInformation":[],"researchNeeded":[],"unverified":[]}',
    'HARD RULES: (1) Use exactly "Not Verified" for any individual-vehicle value you cannot confirm from the video or documents. (2) Distinguish standard model specifications (from visible model identification) from facts proven about THIS individual vehicle. (3) year must be a four-digit number only if clearly proven; yearRange may be a likely generation range when the exact year is not visible. (4) Never provide a price, valuation or currency — that is researched separately. (5) mileage, VIN, engine number, service history and accident history only if visibly shown or documented. (6) evidenceMap must state which frames support each major identification. (7) visualCoverage must record which areas were actually seen: front, rear, side, dashboard, frontSeats, rearSeats, wheels, engineBay, infotainment. (8) missingInformation lists critical fields still needed before publishing. (9) researchNeeded lists model facts that should be checked against official sources. (10) description must read like a luxury dealership wrote it: identity, performance, interior, exterior, technology, safety, condition based only on evidence — never invent features, history, mileage or condition.',
  ].join(' ');

  let scan;
  try {
    /* Pass 1 — vehicle identity from frames across the whole video only. */
    scan = await L.aiGenerate(env, { provider: b.provider, images: frameParts, video, prompt });
  } catch (e) {
    throw Object.assign(L.err(503, `AI scan failed: ${String(e.message || e).slice(0, 300)}. Check AI API Settings and quota.`), { expose: true });
  }
  if (!scan || scan.raw) throw Object.assign(L.err(502, 'AI scanner returned an unreadable response. Please retry.'), { expose: true });
  /* Pass 2 — documents are read separately so they cannot confuse the visual
   * identification. Only concrete values fill fields the video could not prove. */
  if (docParts.length) {
    try {
      const docPrompt = 'Read these vehicle documents. Return ONLY JSON: {"documentFindings":[],"registrationYear":null,"vin":"","engineNumber":"","mileage":null,"year":null}. Use exactly "Not Verified" for anything not clearly legible. Never invent values or prices. List each legible fact in documentFindings with its source document name.';
      const parsed = await L.aiGenerate(env, { provider: b.provider, images: docParts, prompt: docPrompt });
      const val = (k) => (parsed && parsed[k] != null && !/^not verified$/i.test(String(parsed[k])) ? parsed[k] : '');
      const concrete = (key, fallback) => {
        const v = val(key);
        return v === '' ? fallback : v;
      };
      for (const k of ['brand', 'model', 'year', 'registrationYear', 'engineCapacity', 'engineType', 'transmission', 'fuelType', 'mileage', 'exteriorColor', 'interiorColor', 'vin', 'engineNumber']) {
        if (scan[k] == null || /^not verified$/i.test(String(scan[k]))) scan[k] = concrete(k, scan[k]);
      }
      scan.documentFindings = Array.isArray(parsed && parsed.documentFindings) ? parsed.documentFindings : [];
      if (Array.isArray(scan.unverified)) scan.unverified = scan.unverified.filter((k) => !['vin', 'engineNumber', 'registrationYear', 'mileage'].includes(k) || !val(k));
    } catch {}
  }

  const list = (k) => (Array.isArray(scan[k]) ? scan[k].map(String).slice(0, 40) : []);
  const num = (k) => (/^\d{4}$/.test(String(scan[k] || '')) ? +scan[k] : null);
  const listing = {
    brand: NV(scan.brand), model: NV(scan.model), generation: NV(scan.generation), year: num('year'),
    yearRange: NV(scan.yearRange), registrationYear: num('registrationYear'), trim: NV(scan.trim),
    specialEdition: NV(scan.specialEdition), bodyType: NV(scan.bodyType),
    engineCapacity: NV(scan.engineCapacity), engineType: NV(scan.engineType), engineConfiguration: NV(scan.engineConfiguration),
    horsepower: NV(scan.horsepower), torque: NV(scan.torque), transmission: NV(scan.transmission), drivetrain: NV(scan.drivetrain),
    fuelType: NV(scan.fuelType), mileage: /^\d+$/.test(String(scan.mileage || '')) ? +scan.mileage : null,
    exteriorColor: NV(scan.exteriorColor), interiorColor: NV(scan.interiorColor),
    seatingCapacity: NV(scan.seatingCapacity), doors: NV(scan.doors), dimensions: NV(scan.dimensions), fuelEconomy: NV(scan.fuelEconomy),
    vin: NV(scan.vin), engineNumber: NV(scan.engineNumber), condition: NV(scan.condition || 'Used'), location: NV(scan.location),
    serviceHistory: NV(scan.serviceHistory), accidentHistory: NV(scan.accidentHistory),
    safetyFeatures: list('safetyFeatures'), interiorFeatures: list('interiorFeatures'), exteriorFeatures: list('exteriorFeatures'),
    technologyFeatures: list('technologyFeatures'), entertainmentFeatures: list('entertainmentFeatures'),
    performanceFeatures: list('performanceFeatures'), drivingModes: list('drivingModes'), specialFeatures: list('specialFeatures'),
    features: list('features'), visibleDamage: list('visibleDamage'), interiorNotes: list('interiorNotes'), exteriorNotes: list('exteriorNotes'),
    documentFindings: list('documentFindings'),
    visualCoverage: (scan.visualCoverage && typeof scan.visualCoverage === 'object' ? scan.visualCoverage : {}),
    evidenceMap: (scan.evidenceMap && typeof scan.evidenceMap === 'object' ? scan.evidenceMap : {}),
    missingInformation: list('missingInformation'), researchNeeded: list('researchNeeded'),
    description: String(scan.description || '').slice(0, 4000),
    evidence: String(scan.evidence || '').slice(0, 2000), confidence: NV(scan.confidence),
    unverified: list('unverified'),
  };
  const specFile = {
    generatedAt: new Date().toISOString(), sourceFile: String(video.name || 'uploaded video'),
    identification: listing, researchedSpecifications: {}, researchSources: [], researchStatus: 'NOT RESEARCHED',
    documentaryEvidence: docUrls, confidence: listing.confidence, approvalStatus: 'needs_review',
  };
  const fullDescription = [
    listing.description,
    listing.evidence ? `Scan evidence: ${listing.evidence}` : '',
    listing.visibleDamage.length ? `Visible damage: ${listing.visibleDamage.join('; ')}` : '',
    listing.missingInformation.length ? `Pending confirmation: ${listing.missingInformation.join(', ')}.` : '',
  ].filter(Boolean).join('\n\n').slice(0, 5000);

  const id = (crypto.randomUUID() || '').replace(/-/g, '').slice(0, 24);
  let vehicleId = null, videoUrl = '';
  try {
    const objectPath = `v-pending-${id}/${Date.now().toString(36)}.${VIDEO_MIME[mt]}`;
    videoUrl = await L.storageUpload(env, 'vehicle-media', objectPath, videoBytes, mt, false);
    const slug = `${listing.brand}-${listing.model}-${listing.year || 'unknown'}-${id.slice(0, 6)}`.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 80);
    const inserted = await L.rest.insert(env, 'vehicles', {
      slug, status: 'draft', brand: listing.brand === 'Not Verified' ? 'Not Verified' : listing.brand,
      model: listing.model === 'Not Verified' ? 'Not Verified' : listing.model,
      year: listing.year, price: 0, currency: 'USD', mileage: listing.mileage || 0,
      engine: listing.engineCapacity, transmission: listing.transmission, fuel: listing.fuelType,
      body_type: listing.bodyType, exterior_color: listing.exteriorColor, interior_color: listing.interiorColor,
      vin: listing.vin === 'Not Verified' ? '' : listing.vin, condition: listing.condition,
      description: fullDescription, features: listing.features,
    });
    vehicleId = inserted && inserted.id;
    if (vehicleId && videoUrl) {
      await L.rest.insert(env, 'media', { vehicle_id: vehicleId, type: 'video', url: videoUrl, thumb_url: '', caption: String(video.name || '').slice(0, 300), category: 'video', position: 0, is_video_cover: true });
      await L.rest.update(env, 'vehicles', { id: `eq.${vehicleId}` }, { cover: videoUrl, updated_at: new Date().toISOString() }, true);
    }
  } catch (e) {
    throw Object.assign(L.err(502, `Vehicle/media save failed: ${String(e.message || e).slice(0, 200)}`), { expose: true });
  }

  const draft = {
    id, vehicleId, sourceFile: String(video.name || 'uploaded video'), videoUrl, documentUrls: docUrls,
    listing, specFile, description: fullDescription, status: 'needs_review',
    priceResearch: { status: 'PRICE NOT VERIFIED', range: [], recommended: 0, currency: 'USD', location: '', sources: [], researchedAt: null, method: 'Not yet researched' },
    createdAt: new Date().toISOString(), createdBy: u.email,
  };
  await saveAddMotorDraft(env, draft);
  if (ctx) ctx.waitUntil(L.logActivity(env, u.email, 'add_motor_scanned', `${id} → vehicle #${vehicleId || 'none'}`));
  return L.json({ ok: true, draft, vehicleId });
});

route('GET', '/api/admin/add-motor/drafts', async ({ env, request }) => {
  await L.staff(env, request, ['admin', 'manager']);
  const drafts = await addMotorDrafts(env);
  return L.json(drafts.sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt))));
});

route('PUT', '/api/admin/add-motor/draft/:id', async ({ env, request, g, ctx }) => {
  const u = await L.staff(env, request, ['admin', 'manager']);
  const id = String(g.id || '').toLowerCase();
  if (!/^[a-f0-9]{12,40}$/.test(id)) throw L.err(400, 'Invalid draft id.');
  const rows = await L.rest.get(env, 'settings', { key: `eq.${ADD_MOTOR_PREFIX}${id}`, select: 'value' }).catch(() => []);
  const draft = rows && rows[0] ? JSON.parse(rows[0].value || '{}') : null;
  if (!draft) throw L.err(404, 'Draft not found.');
  const b = await L.readJson(request);
  for (const k of ADD_MOTOR_FIELDS) if (b.listing && Object.prototype.hasOwnProperty.call(b.listing, k)) draft.listing[k] = b.listing[k];
  if (typeof b.description === 'string') draft.description = b.description.slice(0, 5000);
  if (b.priceResearch && typeof b.priceResearch === 'object') {
    draft.priceResearch = {
      status: b.priceResearch.status === 'verified' ? 'verified' : 'PRICE NOT VERIFIED',
      range: Array.isArray(b.priceResearch.range) ? b.priceResearch.range.slice(0, 2) : [],
      recommended: Number(b.priceResearch.recommended) || 0,
      currency: String(b.priceResearch.currency || 'USD').slice(0, 8),
      location: String(b.priceResearch.location || '').slice(0, 120),
      sources: Array.isArray(b.priceResearch.sources) ? b.priceResearch.sources.slice(0, 20) : [],
      researchedAt: String(b.priceResearch.researchedAt || new Date().toISOString()),
      method: String(b.priceResearch.method || 'manual comparison research').slice(0, 500),
    };
  }
  if (['needs_review', 'reviewed', 'approved', 'published', 'rejected'].includes(b.status)) draft.status = b.status;
  if (typeof b.reviewNote === 'string') draft.reviewNote = b.reviewNote.slice(0, 1000);
  await saveAddMotorDraft(env, draft);
  if (ctx) ctx.waitUntil(L.logActivity(env, u.email, 'add_motor_draft_updated', `${id}: ${draft.status}`));
  return L.json({ ok: true, draft });
});

route('POST', '/api/admin/add-motor/research/:id', async ({ env, request, g }) => {
  await L.staff(env, request, ['admin', 'manager']);
  const id = String(g.id || '').toLowerCase();
  const rows = await L.rest.get(env, 'settings', { key: `eq.${ADD_MOTOR_PREFIX}${id}`, select: 'value' }).catch(() => []);
  const draft = rows && rows[0] ? JSON.parse(rows[0].value || '{}') : null;
  if (!draft) throw L.err(404, 'Draft not found.');
  const l = draft.listing || {};
  if (l.brand === 'Not Verified' || l.model === 'Not Verified') throw L.err(400, 'Vehicle identity is not verified — complete the review first.');
  const query = `${l.year && l.year !== 'Not Verified' ? l.year + ' ' : ''}${l.brand} ${l.model}${l.trim && l.trim !== 'Not Verified' ? ' ' + l.trim : ''} market price comparables listings auction sold prices`;
  const prompt = `Research current market value using web search. Query: ${query}. Return ONLY JSON: {"status":"verified","range":[low,high],"recommended":number,"currency":"USD","location":"market used","sources":[{"title","url"}],"method":"short note"}. Distinguish completed sale prices from asking prices. If you cannot find reliable comparable evidence, return {"status":"PRICE NOT VERIFIED","sources":[]}. Never invent prices.`;
  try {
    const key = await aiCustomer.loadConfig(env).then((c) => c.secrets && c.secrets.gemini_api_key).catch(() => '') || env.GEMINI_API_KEY;
    if (!key) throw new Error('Gemini API key is not configured.');
    const r = await fetch('https://generativelanguage.googleapis.com/v1beta/models/gemini-3.1-flash-lite-preview:generateContent', {
      method: 'POST', headers: { 'x-goog-api-key': key, 'content-type': 'application/json' },
      body: JSON.stringify({ contents: [{ parts: [{ text: prompt }] }], tools: [{ google_search: {} }] }),
    });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(j && j.error && j.error.message ? String(j.error.message).slice(0, 160) : `Search provider HTTP ${r.status}`);
    const txt = ((j.candidates && j.candidates[0] && j.candidates[0].content && j.candidates[0].content.parts) || []).map((p) => p && p.text ? p.text : '').join('');
    const parsed = JSON.parse(String(txt).replace(/^```json\s*|```$/g, '').trim());
    const chunks = (j.candidates && j.candidates[0] && j.candidates[0].groundingMetadata && j.candidates[0].groundingMetadata.groundingChunks) || [];
    const sources = Array.isArray(parsed.sources) && parsed.sources.length
      ? parsed.sources
      : chunks.map((c) => ({ title: String((c.web && c.web.title) || 'Source').slice(0, 200), url: String((c.web && c.web.uri) || '').slice(0, 500) })).filter((s) => s.url);
    if (parsed.status !== 'verified' || !(Number(parsed.recommended) > 0) || !sources.length) {
      draft.priceResearch = { status: 'PRICE NOT VERIFIED', range: [], recommended: 0, currency: 'USD', location: '', sources: [], researchedAt: new Date().toISOString(), method: 'Search did not return reliable, source-backed comparables.' };
    } else {
      draft.priceResearch = {
        status: 'verified', range: [Number(parsed.range && parsed.range[0]) || 0, Number(parsed.range && parsed.range[1]) || 0],
        recommended: Number(parsed.recommended), currency: String(parsed.currency || 'USD').slice(0, 8),
        location: String(parsed.location || '').slice(0, 120), sources: sources.slice(0, 20),
        researchedAt: new Date().toISOString(), method: String(parsed.method || 'web comparison research').slice(0, 500),
      };
    }
  } catch (e) {
    draft.priceResearch = { status: 'PRICE NOT VERIFIED', range: [], recommended: 0, currency: 'USD', location: '', sources: [], researchedAt: new Date().toISOString(), method: `Automatic research unavailable: ${String(e.message || e).slice(0, 160)}` };
  }
  await saveAddMotorDraft(env, draft);
  return L.json({ ok: true, priceResearch: draft.priceResearch });
});

route('POST', '/api/admin/add-motor/publish/:id', async ({ env, request, g, ctx }) => {
  const u = await L.staff(env, request, ['admin', 'manager']);
  const id = String(g.id || '').toLowerCase();
  if (!/^[a-f0-9]{12,40}$/.test(id)) throw L.err(400, 'Invalid draft id.');
  const rows = await L.rest.get(env, 'settings', { key: `eq.${ADD_MOTOR_PREFIX}${id}`, select: 'value' }).catch(() => []);
  const draft = rows && rows[0] ? JSON.parse(rows[0].value || '{}') : null;
  if (!draft) throw L.err(404, 'Draft not found.');
  if (draft.status !== 'approved') throw L.err(409, 'Approve this listing before publishing it.');
  const l = draft.listing || {};
  if (!l.brand || l.brand === 'Not Verified' || !l.model || l.model === 'Not Verified') throw L.err(409, 'Vehicle identity is not verified — review before publishing.');
  const pr = draft.priceResearch || {};
  const price = pr.status === 'verified' ? Number(pr.recommended) : 0;
  if (!(price > 0)) throw L.err(409, 'PRICE NOT VERIFIED — add a source-backed price before publishing.');
  if (!draft.vehicleId) throw L.err(409, 'The draft vehicle record is missing. Re-upload the video.');
  const patch = {
    brand: l.brand, model: l.model, year: l.year || null, price, currency: pr.currency || 'USD',
    mileage: l.mileage || 0, engine: l.engineCapacity === 'Not Verified' ? '' : l.engineCapacity,
    transmission: l.transmission === 'Not Verified' ? '' : l.transmission,
    fuel: l.fuelType === 'Not Verified' ? '' : l.fuelType,
    body_type: l.bodyType === 'Not Verified' ? '' : l.bodyType,
    exterior_color: l.exteriorColor === 'Not Verified' ? '' : l.exteriorColor,
    interior_color: l.interiorColor === 'Not Verified' ? '' : l.interiorColor,
    vin: l.vin === 'Not Verified' ? '' : l.vin,
    condition: l.condition === 'Not Verified' ? 'Used' : l.condition,
    description: String(draft.description || '').slice(0, 5000), features: Array.isArray(l.features) ? l.features : [],
    status: 'published', updated_at: new Date().toISOString(),
  };
  await L.rest.update(env, 'vehicles', { id: `eq.${Number(draft.vehicleId)}` }, patch, true);
  draft.status = 'published'; draft.publishedAt = new Date().toISOString();
  await saveAddMotorDraft(env, draft);
  if (ctx) ctx.waitUntil(L.logActivity(env, u.email, 'add_motor_published', `${id} → vehicle #${draft.vehicleId}`));
  return L.json({ ok: true, vehicleId: draft.vehicleId, status: 'published' });
});

/* ---------------- payment settings (admin only, masked reads) ------------- */
route('GET', '/api/admin/payment-settings', async ({ env, request }) => {
  await L.requireAuth(env, request, ['admin']);
  return L.json(await paymentSettingsConfig(env, request));
});

route('PUT', '/api/admin/payment-settings', async ({ env, request, ctx }) => {
  const u = await L.requireAuth(env, request, ['admin']);
  const b = await readJson(request);
  const patch = {};
  const clear = Array.isArray(b.clear) ? b.clear.filter((k) => FLW_CLEARABLE.includes(k)) : [];

  if (b.provider !== undefined) {
    if (!['none', 'flutterwave'].includes(b.provider)) throw L.err(400, 'Unknown payment provider.');
    patch.payment_provider = b.provider;
  }
  if (b.mode !== undefined) {
    if (!FLW_MODES.includes(b.mode)) throw L.err(400, 'Choose test or live mode.');
    patch.flutterwave_mode = b.mode;
  }
  if (b.cardPayments !== undefined) patch.card_payments_enabled = b.cardPayments ? 'yes' : 'no';
  if (typeof b.publicKey === 'string' && b.publicKey.trim()) patch.flutterwave_public_key = validateCredential(b.publicKey, 'Flutterwave public key');
  if (typeof b.secretKey === 'string' && b.secretKey.trim()) patch.flutterwave_secret_key = validateCredential(b.secretKey, 'Flutterwave secret key');
  if (typeof b.encryptionKey === 'string' && b.encryptionKey.trim()) patch.flutterwave_encryption_key = validateCredential(b.encryptionKey, 'Flutterwave encryption key');
  if (typeof b.webhookSecret === 'string' && b.webhookSecret.trim()) patch.flutterwave_webhook_secret = validateCredential(b.webhookSecret, 'Webhook verification secret');

  const current = await getSettingsMap(env);
  const provider = patch.payment_provider || current.payment_provider || 'none';
  const secret = clear.includes('flutterwave_secret_key')
    ? ''
    : (patch.flutterwave_secret_key || current.flutterwave_secret_key || '');
  if (provider === 'flutterwave' && !secret) throw L.err(400, 'Save the Flutterwave secret key before enabling online card payments.');
  const mode = patch.flutterwave_mode || current.flutterwave_mode || 'live';
  if (provider === 'flutterwave' && mode === 'test' && secret.toUpperCase().startsWith('FLWSECK-')) {
    throw L.err(400, 'This is a live secret key. Switch to live mode or use a FLWSECK_TEST key.');
  }
  if (provider === 'flutterwave' && mode === 'live' && secret.toUpperCase().startsWith('FLWSECK_TEST-')) {
    throw L.err(400, 'This is a test key. Switch to test mode or use a live FLWSECK key.');
  }

  for (const k of clear) delete patch[k];
  if (!Object.keys(patch).length && !clear.length) throw L.err(400, 'Nothing to update.');
  if (Object.keys(patch).length) await L.rest.rpc(env, 'set_settings', { p: toDbSettingsPatch(patch) });
  for (const k of clear) await L.rest.del(env, 'settings', { key: `eq.${k}` }).catch(() => {});
  const changed = [...Object.keys(patch), ...clear.map((k) => `cleared:${k}`)];
  if (ctx) ctx.waitUntil(L.logActivity(env, u.email, 'payment_settings_updated', changed.join(', ')));
  return L.json({ ok: true, updated: changed.length });
});

route('POST', '/api/admin/payment-settings/test', async ({ env, request, ctx }) => {
  const u = await L.requireAuth(env, request, ['admin']);
  const s = await getSettingsMap(env);
  const secret = String(s.flutterwave_secret_key || '').trim();
  const detail = { ok: true, provider: 'flutterwave', testedAt: new Date().toISOString() };
  if (!secret) return L.json({ ...detail, status: 'error', detail: 'No Flutterwave secret key is saved yet.' });
  try {
    const r = await fetch(`${fwApiBase(env)}/v3/banks/NG`, { headers: { Authorization: `Bearer ${secret}` } });
    if (r.ok) return L.json({ ...detail, status: 'connected', detail: 'Flutterwave API accepted the secret key.' });
    return L.json({ ...detail, status: 'error', detail: `Flutterwave rejected the key (HTTP ${r.status}).` });
  } catch (e) {
    return L.json({ ...detail, status: 'error', detail: 'Could not reach the Flutterwave API.' });
  } finally {
    if (ctx) ctx.waitUntil(L.logActivity(env, u.email, 'payment_connection_tested', `flutterwave: ${r && r.ok ? 'connected' : 'failed'}`));
  }
});

/* Flutterwave webhook: signature-checked, then the transaction is re-verified
   against Flutterwave's server before anything is marked as paid. A redirect or
   a webhook payload on its own is never treated as proof of payment. */
async function flutterwaveHash(value) {
  const bytes = new TextEncoder().encode(String(value || ''));
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('');
}
route('POST', '/api/webhooks/flutterwave', async ({ env, request, ctx }) => {
  const s = await getSettingsMap(env);
  const secret = String(s.flutterwave_secret_key || '').trim();
  if (!secret) throw L.err(503, 'Flutterwave is not configured.');
  const signature = String(request.headers.get('verified-by-flutterwave') || request.headers.get('x-flutterwave-signature') || '');
  const accepted = [s.flutterwave_webhook_secret, await flutterwaveHash(secret)].filter(Boolean);
  if (!signature || !accepted.includes(signature)) throw L.err(401, 'Invalid webhook signature.');

  const body = await readJson(request);
  const event = String((body && body.event && body.event.type) || body.event || '');
  const data = (body && body.data) || {};
  if (event !== 'charge.completed' || String(data.status) !== 'successful') return L.json({ ok: true, ignored: true });
  const reference = String(data.tx_ref || '').trim();
  if (!reference) return L.json({ ok: true, ignored: true });

  const rows = await L.rest.get(env, 'orders', { type: 'eq.purchase', select: 'id,notes,status,currency,amount' }).catch(() => []);
  const row = (rows || []).find((r) => { try { return (JSON.parse(r.notes || '{}').payment || {}).reference === reference; } catch { return false; } });
  if (!row) return L.json({ ok: true, ignored: true, reason: 'unknown reference' });
  const pay = readPayment(row).payment;
  if (pay.status === 'confirmed') return L.json({ ok: true, status: 'confirmed', id: row.id });

  const tx = await verifyFlutterwaveTransaction({ secret }, reference, env);
  if (String(tx.status) !== 'successful') return L.json({ ok: true, status: 'pending', reference });
  const paidMajor = Math.abs(Number(tx.amount) || 0) / 100;
  if (paidMajor + 0.01 < Number(row.amount || 0)) throw L.err(400, 'Webhook amount does not match the order.');
  const notes = JSON.parse(row.notes || '{}');
  notes.payment.status = 'confirmed';
  notes.payment.confirmedAt = new Date().toISOString();
  notes.payment.confirmedBy = 'flutterwave_webhook';
  notes.payment.flwRef = String(tx.flw_ref || notes.payment.flwRef || '');
  notes.payment.paidAmount = Math.max(paidMajor, Number(notes.payment.paidAmount || 0));
  await L.rest.update(env, 'orders', { id: `eq.${row.id}` }, { notes: JSON.stringify(notes), status: 'completed' }, true);
  if (ctx) ctx.waitUntil(L.logActivity(env, 'flutterwave_webhook', 'online_payment_confirmed', `${reference} - ${notes.payment.flwRef}`));
  return L.json({ ok: true, status: 'confirmed', id: row.id, reference });
});

route('GET', '/api/admin/activity', async ({ env, request, q }) => {
  await L.staff(env, request);
  const rows = await L.rest.get(env, 'activity_logs', {
    select: '*', order: 'id.desc', limit: String(Math.min(+(q('limit')) || 200, 500)),
  });
  return L.json(rows || []);
});

/* ================================================================== AI SCANNER */
/* POST /api/admin/scan — real AI scan of uploaded car images /
 * full-length video via the configured provider (Gemini primary, OpenAI alternative).
 * Generates a professional listing draft. Body:
 *   { vehicleId?, provider?, images: [{ name, mimeType, dataBase64 }], video?: { name, mimeType, dataBase64 } | null, price?, currency? }
 * Auth: staff. Uses server-only AI provider keys; model configurable per provider.
 */
route('POST', '/api/admin/scan', async ({ env, request, waitUntil, ctx }) => {
  const u = await L.staff(env, request, ['admin', 'manager']);

  /* A scan may carry several base64 photographs plus a full-length video, so the
   * body needs a firm ceiling before it is parsed into memory. */
  const MAX_SCAN_BYTES = 120 * 1024 * 1024;
  if (+(request.headers.get('content-length') || 0) > MAX_SCAN_BYTES) {
    throw L.err(413, 'The scan upload is too large. Use smaller photographs or a shorter video.');
  }

  const b = await L.readJson(request, MAX_SCAN_BYTES);
  const images = (Array.isArray(b.images) ? b.images : []).slice(0, 12);
  const video = b.video && typeof b.video.dataBase64 === 'string' ? b.video : null;
  const providerId = L.aiProviderId(env, b.provider);

  /* Media is validated BEFORE the provider is called: never spend an AI request
   * on an unsupported file, and never trust a browser-supplied MIME type. */
  const IMAGE_MIME = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp', 'image/gif': 'gif' };
  const VIDEO_MIME = { 'video/mp4': 'mp4', 'video/webm': 'webm', 'video/x-m4v': 'm4v', 'video/quicktime': 'mov' };
  const MAX_IMAGE_BYTES = 8 * 1024 * 1024;
  const MAX_VIDEO_BYTES = 90 * 1024 * 1024;
  const b64Length = (v) => String(v || '').replace(/^data:[^;]+;base64,/, '').length;

  for (const im of images) {
    const mt = String((im && im.mimeType) || '').split(';')[0].trim().toLowerCase();
    if (!IMAGE_MIME[mt]) throw L.err(400, 'Scanned photographs must be JPEG, PNG, WebP or GIF images.');
    if (b64Length(im.dataBase64) > Math.ceil(MAX_IMAGE_BYTES * 4 / 3) + 4) {
      throw L.err(413, 'Each photograph must be 8 MB or smaller.');
    }
  }
  if (video) {
    const mt = String(video.mimeType || '').split(';')[0].trim().toLowerCase();
    if (!VIDEO_MIME[mt]) throw L.err(400, 'Scanned videos must be MP4, WebM, M4V or MOV.');
    if (b64Length(video.dataBase64) > Math.ceil(MAX_VIDEO_BYTES * 4 / 3) + 4) {
      throw L.err(413, 'The video must be 90 MB or smaller.');
    }
  }

  const prompt = [
    'You are an expert automotive listing assistant for an international car dealership.',
    'You will receive one or more photographs and/or one full-length video of a car.',
    'Analyze carefully and return ONLY valid JSON (no markdown fences, no extra text) with this shape:',
    '{"brand":"","model":"","year":null,"price":null,"mileage":null,"transmission":"","fuel":"","engine":"","bodyType":"","exteriorColor":"","interiorColor":"","vin":"","condition":"Used","location":"","description":"","headline":"","sellingPoints":[],"keyFeatures":[],"safetyFeatures":[],"technologyFeatures":[],"interiorFeatures":[],"exteriorFeatures":[],"damage":[],"marketValueEstimate":null,"seoTitle":"","seoDescription":"","ownershipInfo":"","inspectionStatus":"none","inspectionReport":"","category":"sedan","isFeatured":false}',
    'Rules: base all facts strictly on what is visible/provided; never invent specifications or claim verification that did not occur; use null/empty strings for unknowns; mileage only if visibly inferable or provided.',
  ].join(' ');

  let scan;
  try {
    scan = await L.aiGenerate(env, { provider: providerId, images, video, prompt });
  } catch (e) {
    /* Admin-facing diagnostic: the provider reason matters (missing key, quota,
     * suspended account), so surface it without leaking server configuration. */
    throw Object.assign(L.err(503, `AI provider error: ${String(e.message || e).slice(0, 400)}`), { expose: true });
  }

  /* normalize AI output into listing fields */
  const S = (k) => (scan && scan[k] != null ? scan[k] : null);
  const listing = {
    brand: String(S('brand') || '').trim(),
    model: String(S('model') || '').trim(),
    year: S('year') ? +S('year') : null,
    price: S('price') ?? (b.price != null ? +b.price : 0),
    currency: b.currency || 'USD',
    mileage: S('mileage') != null ? +S('mileage') : 0,
    engine: String(S('engine') || ''),
    transmission: String(S('transmission') || ''),
    fuel: String(S('fuel') || ''),
    bodyType: String(S('bodyType') || ''),
    exteriorColor: String(S('exteriorColor') || ''),
    interiorColor: String(S('interiorColor') || ''),
    vin: String(S('vin') || ''),
    condition: String(S('condition') || 'Used'),
    location: String(S('location') || ''),
    description: String(S('description') || ''),
    headline: String(S('headline') || ''),
    sellingPoints: Array.isArray(S('sellingPoints')) ? S('sellingPoints').map(String) : [],
    features: Array.isArray(S('keyFeatures')) ? S('keyFeatures').map(String) : [],
    safetyFeatures: Array.isArray(S('safetyFeatures')) ? S('safetyFeatures').map(String) : [],
    technologyFeatures: Array.isArray(S('technologyFeatures')) ? S('technologyFeatures').map(String) : [],
    interiorFeatures: Array.isArray(S('interiorFeatures')) ? S('interiorFeatures').map(String) : [],
    exteriorFeatures: Array.isArray(S('exteriorFeatures')) ? S('exteriorFeatures').map(String) : [],
    damage: Array.isArray(S('damage')) ? S('damage').map(String) : [],
    marketValueEstimate: S('marketValueEstimate') != null ? +S('marketValueEstimate') : null,
    seoTitle: String(S('seoTitle') || ''),
    seoDescription: String(S('seoDescription') || ''),
    ownershipInfo: String(S('ownershipInfo') || ''),
    inspectionStatus: String(S('inspectionStatus') || 'none'),
    inspectionReport: String(S('inspectionReport') || ''),
    category: String(S('category') || 'sedan'),
    isFeatured: !!S('isFeatured'),
  };

  /* map the AI result into REAL database columns (snake_case) — the scan must
   * never send unknown keys to PostgREST or the insert/update fails */
  const dbListing = {
    brand: listing.brand, model: listing.model, year: listing.year, price: listing.price, currency: listing.currency,
    mileage: listing.mileage, engine: listing.engine, transmission: listing.transmission, fuel: listing.fuel,
    body_type: listing.bodyType, exterior_color: listing.exteriorColor, interior_color: listing.interiorColor,
    vin: listing.vin, condition: listing.condition, location: listing.location, description: listing.description,
    features: listing.keyFeatures || listing.features || [], safety_features: listing.safetyFeatures || [],
    ownership_info: listing.ownershipInfo, inspection_status: listing.inspectionStatus, inspection_report: listing.inspectionReport,
    category: listing.category, is_featured: listing.isFeatured,
  };

  let vehicleId = null;
  if (b.vehicleId) {
    await L.rest.update(env, 'vehicles', { id: `eq.${+b.vehicleId || 0}` }, { ...dbListing, updated_at: new Date().toISOString() }, true);
    vehicleId = +b.vehicleId;
  } else {
    const slug = L.slugify(`${listing.brand}-${listing.model}-${listing.year}`.replace(/[^a-z0-9]+/gi, '-'));
    const row = await L.rest.insert(env, 'vehicles', { ...dbListing, slug, status: 'draft' });
    vehicleId = row && row.id ? row.id : null;
  }

  /* best-effort: store scanned media in Supabase Storage + record media rows on
   * the vehicle.  MIME type and extension come only from the whitelist above. */
  try {
    if (vehicleId) {
      const decode = (b64, maxBytes) => {
        const clean = String(b64 || '').replace(/^data:[^;]+;base64,/, '');
        if (!clean) return null;
        /* base64 expands by ~4/3; reject before decoding to avoid huge allocations */
        if (clean.length > Math.ceil(maxBytes * 4 / 3) + 4) return null;
        try { return Uint8Array.from(atob(clean), (c) => c.charCodeAt(0)); } catch { return null; }
      };

      for (const im of images) {
        const mt = String((im && im.mimeType) || '').split(';')[0].trim().toLowerCase();
        const ext = IMAGE_MIME[mt];
        if (!ext) continue; /* unknown image type: never store it */
        const bytes = decode(im && im.dataBase64, MAX_IMAGE_BYTES);
        if (!bytes || !bytes.length) continue;
        const objectPath = `v${vehicleId}/${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}.${ext}`;
        const publicUrl = await L.storageUpload(env, 'vehicle-media', objectPath, bytes, mt, false);
        const saved = await L.rest.insert(env, 'media', { vehicle_id: vehicleId, type: 'image', url: publicUrl, thumb_url: '', caption: String(im.name || '').slice(0, 300), category: 'exterior', position: 0 });
        await L.rest.update(env, 'vehicles', { id: `eq.${vehicleId}` }, { cover_media_id: saved && saved.id, cover: publicUrl, cover_full: publicUrl }, true);
      }

      if (video) {
        const mt = String(video.mimeType || '').split(';')[0].trim().toLowerCase();
        const ext = VIDEO_MIME[mt];
        const bytes = ext ? decode(video.dataBase64, MAX_VIDEO_BYTES) : null;
        if (ext && bytes && bytes.length) {
          const objectPath = `v${vehicleId}/${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}.${ext}`;
          const publicUrl = await L.storageUpload(env, 'vehicle-media', objectPath, bytes, mt, false);
          await L.rest.insert(env, 'media', { vehicle_id: vehicleId, type: 'video', url: publicUrl, thumb_url: '', caption: String(video.name || '').slice(0, 300), category: 'video', position: 0 });
        }
      }
    }
  } catch (me) { /* media persistence is best-effort; the AI listing itself is authoritative */ }

  if (ctx) ctx.waitUntil(L.logActivity(env, u.email, 'ai_scan', `${providerId} scan → vehicle #${vehicleId || 'new'}`));
  return L.json({ ok: true, provider: providerId, scan: listing, vehicleId, mediaReceived: { images: images.length, video: !!video } });
});

/* GET /api/admin/ai/status — AI provider health/availability for the scanner. */
route('GET', '/api/admin/ai/status', async ({ env, request }) => {
  await L.staff(env, request, ['admin', 'manager']);
  const provider = L.aiProviderId(env, null);
  const keyEnvName = provider === 'openai' ? 'OPENAI_API_KEY' : 'GEMINI_API_KEY';
  const modelEnvName = provider === 'openai' ? 'OPENAI_MODEL' : 'GEMINI_MODEL';
  const model = String(env[modelEnvName] || (provider === 'openai' ? 'gpt-4o-mini' : 'gemini-3.1-flash-lite-preview') || '').trim();
  const configured = !!env[keyEnvName];
  let status = 'disconnected';
  let last_error = configured ? '' : `No API key configured for the ${provider === 'openai' ? 'OpenAI' : 'Gemini'} provider.`;
  let detail = configured ? '' : 'Add the API key in Admin → Integrations / AI settings to enable scanning.';
  if (configured) {
    try {
      const probe = await L.aiGenerate(env, { provider, images: [], video: null, prompt: 'Return the JSON object {"ok":true}.' });
      status = (probe && (probe.ok === true || probe.raw)) ? 'connected' : 'error';
      if (status === 'connected') detail = `${provider === 'openai' ? 'OpenAI' : 'Gemini'} responded successfully (model: ${model}).`;
    } catch (e) { status = 'error'; last_error = e.message || 'AI provider probe failed.'; }
  }
  return L.json({ ok: true, provider, status, model, configured, detail, last_error, checked_at: new Date().toISOString() });
});

/* ================================================== API KEYS & INTEGRATIONS CENTRE */
const INTEGRATION_KINDS = ['ai', 'database', 'infra', 'email', 'payment', 'social', 'other'];
const INTEGRATION_PRESETS = [
  { id: 'gemini', name: 'Google Gemini AI', kind: 'ai', hasSecret: true, secretEnv: 'GEMINI_API_KEY', description: 'Primary vehicle image / video analysis engine (Google AI).' },
  { id: 'openai', name: 'OpenAI AI', kind: 'ai', hasSecret: true, secretEnv: 'OPENAI_API_KEY', description: 'Alternative vehicle image / video analysis engine (OpenAI). Switchable in AI settings.' },
  { id: 'supabase', name: 'Supabase', kind: 'database', hasSecret: true, secretEnv: 'SUPABASE_SERVICE_KEY', description: 'Postgres + auth + storage backend.' },
  { id: 'cloudflare', name: 'Cloudflare', kind: 'infra', hasSecret: true, secretEnv: 'CLOUDFLARE_API_TOKEN', description: 'Pages hosting, Workers, R2 and DNS.' },
];

/* Real configuration status for every integration the platform actually uses.
   Only booleans and masked values are returned — no key material. */
route('GET', '/api/admin/integrations/overview', async ({ env, request }) => {
  await L.requireAuth(env, request, ['admin']);
  const [creds, pay, yt, acts] = await Promise.all([
    aiCustomer.loadConfig(env).then((c) => c.secrets || {}).catch(() => ({})),
    paymentSettingsConfig(env, request),
    youtubeConnectionStatus(env).catch(() => ({ connected: false })),
    L.rest.get(env, 'activity_logs', { select: 'action,detail,created_at', order: 'id.desc', limit: '40' }).catch(() => []),
  ]);
  const envOn = (...keys) => keys.every((k) => !!env[k]);
  const secret = (k) => !!(creds[k] || AI_ENV_KEY[k] && env[AI_ENV_KEY[k]]);
  const integrations = [
    { id: 'flutterwave', name: 'Flutterwave', kind: 'payment', purpose: 'Online card payments, hosted checkout and server-side verification', configured: pay.secretConfigured, masked: pay.secretMasked, source: 'settings', testable: true, manage: '#/payment_settings', status: pay.provider === 'flutterwave' && pay.cardPayments && pay.secretConfigured ? 'connected' : 'disconnected' },
    { id: 'gemini', name: 'Google Gemini AI', kind: 'ai', purpose: 'Vehicle image and video analysis (primary AI provider)', configured: secret('gemini_api_key'), masked: creds.gemini_api_key ? maskSecret(creds.gemini_api_key) : '', source: creds.gemini_api_key ? 'database' : 'environment', testable: true, manage: '#/ai_service' },
    { id: 'openai', name: 'OpenAI', kind: 'ai', purpose: 'Alternative vehicle analysis and AI reply provider', configured: secret('openai_api_key'), masked: creds.openai_api_key ? maskSecret(creds.openai_api_key) : '', source: creds.openai_api_key ? 'database' : 'environment', testable: true, manage: '#/ai_service' },
    { id: 'resend', name: 'Resend', kind: 'email', purpose: 'Transactional email delivery and inbound reply handling', configured: secret('resend_api_key'), masked: creds.resend_api_key ? maskSecret(creds.resend_api_key) : '', source: creds.resend_api_key ? 'database' : 'environment', testable: true, manage: '#/ai_service' },
    { id: 'brevo', name: 'Brevo', kind: 'email', purpose: 'Fallback email delivery provider', configured: secret('brevo_api_key'), masked: creds.brevo_api_key ? maskSecret(creds.brevo_api_key) : '', source: creds.brevo_api_key ? 'database' : 'environment', testable: false, manage: '#/ai_service' },
    { id: 'supabase', name: 'Supabase', kind: 'database', purpose: 'Postgres database, authentication and application data', configured: envOn('SUPABASE_URL', 'SUPABASE_SERVICE_KEY'), source: 'environment', testable: true },
    { id: 'storage', name: 'Supabase Storage', kind: 'storage', purpose: 'Vehicle media, banners and private payment receipts', configured: envOn('SUPABASE_URL', 'SUPABASE_SERVICE_KEY'), source: 'environment', testable: true },
    { id: 'cloudflare', name: 'Cloudflare', kind: 'infra', purpose: 'Pages hosting, Workers, DNS and edge caching', configured: envOn('CLOUDFLARE_API_TOKEN', 'CLOUDFLARE_ACCOUNT_ID'), source: 'environment', testable: true },
    { id: 'youtube', name: 'YouTube', kind: 'social', purpose: 'Automated publishing of vehicle video presentations', configured: !!yt.connected, source: 'oauth', testable: false, manage: '#/youtube' },
  ];
  for (const item of integrations) if (!item.status) item.status = item.configured ? 'connected' : 'disconnected';
  const last = (acts || []).find((a) => ['integration_test', 'payment_connection_tested'].includes(a.action)) || null;
  return L.json({ integrations, lastTest: last ? { action: last.action, detail: last.detail, at: last.created_at } : null });
});

route('GET', '/api/admin/integrations', async ({ env, request }) => {
  await L.staff(env, request, ['admin']);
  const rows = await L.rest.get(env, 'admin_integrations', { select: '*', order: 'created_at.desc' });
  return L.json(rows || []);
});

route('POST', '/api/admin/integrations', async ({ env, request, ctx }) => {
  const u = await L.staff(env, request, ['admin']);
  const b = await L.readJson(request);
  const provider = String(b.provider || 'gemini').slice(0, 60);
  const name = String(b.name || provider).slice(0, 120);
  const kind = INTEGRATION_KINDS.includes(b.kind) ? b.kind : 'other';
  const status = b.status === 'connected' ? 'connected' : 'disconnected';
  const masked_value = b.masked_value ? String(b.masked_value).slice(0, 120) : '';
  const config = b.config && typeof b.config === 'object' ? b.config : {};
  const cleanConfig = {};
  for (const [k, v] of Object.entries(config)) { if (typeof v === 'string') cleanConfig[k] = v.slice(0, 300); else if (v != null) cleanConfig[k] = String(v); }
  const row = await L.rest.insert(env, 'admin_integrations', { owner_id: u.id, provider, name, kind, status, masked_value, config: cleanConfig });
  if (ctx) ctx.waitUntil(L.logActivity(env, u.email, 'integration_saved', `${provider} (${name})`));
  return L.json({ ok: true, id: row && row.id });
});

route('PUT', '/api/admin/integrations/:id', async ({ env, request, g, ctx }) => {
  const u = await L.staff(env, request, ['admin']);
  /* admin_integrations.id is a uuid — it must not be coerced to a number. */
  const id = String(g.id || '').trim().toLowerCase();
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(id)) throw L.err(400, 'Invalid integration id.');
  const b = await L.readJson(request);
  const patch = {};
  if (b.name !== undefined) patch.name = String(b.name).slice(0, 120);
  if (b.kind !== undefined) patch.kind = INTEGRATION_KINDS.includes(b.kind) ? b.kind : 'other';
  if (b.status !== undefined) patch.status = b.status === 'connected' ? 'connected' : 'disconnected';
  if (b.masked_value !== undefined) patch.masked_value = String(b.masked_value).slice(0, 120);
  if (b.config !== undefined) { const c = {}; for (const [k, v] of Object.entries(b.config || {})) c[k] = typeof v === 'string' ? v.slice(0, 300) : String(v); patch.config = c; }
  if (b.last_error !== undefined) patch.last_error = String(b.last_error || '').slice(0, 300);
  patch.updated_at = new Date().toISOString();
  await L.rest.update(env, 'admin_integrations', { id: `eq.${id}` }, patch, true);
  if (ctx) ctx.waitUntil(L.logActivity(env, u.email, 'integration_updated', `#${id}`));
  return L.json({ ok: true });
});

route('DELETE', '/api/admin/integrations/:id', async ({ env, request, g, ctx }) => {
  const u = await L.staff(env, request, ['admin']);
  const id = String(g.id || '').trim().toLowerCase();
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(id)) throw L.err(400, 'Invalid integration id.');
  await L.rest.del(env, 'admin_integrations', { id: `eq.${id}` });
  if (ctx) ctx.waitUntil(L.logActivity(env, u.email, 'integration_deleted', `#${id}`));
  return L.json({ ok: true });
});

route('POST', '/api/admin/integrations/test', async ({ env, request, ctx }) => {
  const u = await L.requireAuth(env, request, ['admin']);
  const b = await L.readJson(request);
  const provider = String(b.provider || 'gemini').slice(0, 60);
  /* Keys are only ever read from server-side configuration. The browser cannot
   * supply a key to this endpoint — that would defeat secure key storage. */
  const secrets = await aiCustomer.loadConfig(env).then((c) => c.secrets || {}).catch(() => ({}));
  const serverKey = (key, envKey) => secrets[key] || env[envKey] || '';
  let status = 'disconnected';
  let last_error = '';
  let detail = '';
  if (provider === 'flutterwave') {
    const s = await getSettingsMap(env);
    const key = String(s.flutterwave_secret_key || '');
    if (!key) { status = 'error'; last_error = 'Flutterwave secret key is not configured.'; }
    else {
      const r = await fetch(`${fwApiBase(env)}/v3/banks/NG`, { headers: { Authorization: `Bearer ${key}` } }).catch(() => null);
      if (r && r.ok) { status = 'connected'; detail = 'Flutterwave API accepted the configured secret key.'; }
      else { status = 'error'; last_error = `Flutterwave test failed${r ? ` (HTTP ${r.status})` : ''}.`; }
    }
  } else if (provider === 'resend') {
    const key = serverKey('resend_api_key', 'RESEND_API_KEY');
    if (!key) { status = 'error'; last_error = 'Resend API key is not configured.'; }
    else {
      const r = await fetch('https://api.resend.com/domains', { headers: { Authorization: `Bearer ${key}` } }).catch(() => null);
      if (r && r.ok) { status = 'connected'; detail = 'Resend API accepted the configured key.'; }
      else { status = 'error'; last_error = `Resend test failed${r ? ` (HTTP ${r.status})` : ''}.`; }
    }
  } else if (provider === 'storage') {
    if (!env.SUPABASE_URL || !env.SUPABASE_SERVICE_KEY) { status = 'error'; last_error = 'Supabase storage credentials are not configured on the server.'; }
    else {
      const r = await fetch(`${env.SUPABASE_URL}/storage/v1/bucket`, { headers: { apikey: env.SUPABASE_SERVICE_KEY, Authorization: `Bearer ${env.SUPABASE_SERVICE_KEY}` } }).catch(() => null);
      if (r && r.ok) { status = 'connected'; detail = 'Storage buckets are reachable.'; }
      else { status = 'error'; last_error = `Storage test failed${r ? ` (HTTP ${r.status})` : ''}.`; }
    }
  } else if (provider === 'gemini') {
    const apiKey = serverKey('gemini_api_key', 'GEMINI_API_KEY');
    if (!apiKey) { status = 'error'; last_error = 'Gemini API key is missing.'; }
    else {
      const mr = await fetch('https://generativelanguage.googleapis.com/v1beta/models?pageSize=20', { headers: { 'x-goog-api-key': apiKey, 'Content-Type': 'application/json' } });
      const mj = await mr.json().catch(() => ({}));
      if (mr.ok) { status = 'connected'; detail = `Gemini models reachable (${(mj.models || []).length} returned).`; }
      else { status = 'error'; last_error = mj && mj.error && mj.error.message ? mj.error.message : `Gemini test failed (${mr.status}).`; }
    }
  } else if (provider === 'openai') {
    const okey = serverKey('openai_api_key', 'OPENAI_API_KEY');
    if (!okey) { status = 'error'; last_error = 'OpenAI API key is missing.'; }
    else {
      const or2 = await fetch('https://api.openai.com/v1/models', { headers: { Authorization: `Bearer ${okey}`, 'Content-Type': 'application/json' } });
      const oj = await or2.json().catch(() => ({}));
      if (or2.ok) { status = 'connected'; detail = `OpenAI API reachable (${(oj.data || []).length} models listed).`; }
      else { status = 'error'; last_error = (oj && oj.error && oj.error.message) || `OpenAI test failed (${or2.status}).`; }
    }
  } else if (provider === 'supabase') {
    if (!env.SUPABASE_URL) { status = 'error'; last_error = 'Supabase URL is not configured.'; }
    else { const sr = await fetch(`${env.SUPABASE_URL}/rest/v1/`, { headers: { apikey: env.SUPABASE_SERVICE_KEY, Authorization: `Bearer ${env.SUPABASE_SERVICE_KEY}` } }); if (sr.ok) { status = 'connected'; detail = 'Supabase REST reachable.'; } else { status = 'error'; last_error = `Supabase test failed (${sr.status}).`; } }
  } else if (provider === 'cloudflare') {
    if (!env.CLOUDFLARE_API_TOKEN || !env.CLOUDFLARE_ACCOUNT_ID) { status = 'error'; last_error = 'Cloudflare credentials are not configured on the server.'; }
    else {
      const cr = await fetch(`https://api.cloudflare.com/client/v4/accounts/${env.CLOUDFLARE_ACCOUNT_ID}/workers/scripts`, { headers: { Authorization: `Bearer ${env.CLOUDFLARE_API_TOKEN}`, 'Content-Type': 'application/json' } });
      const cj = await cr.json().catch(() => ({}));
      if (cr.ok && cj.success) { status = 'connected'; detail = 'Cloudflare API reachable.'; } else { status = 'error'; last_error = (cj && cj.errors && cj.errors[0] && cj.errors[0].message) || `Cloudflare test failed (${cr.status}).`; }
    }
  } else { status = 'error'; last_error = `No test implementation for provider "${provider}".`; }
  if (ctx) ctx.waitUntil(L.logActivity(env, u.email, 'integration_test', `${provider}: ${status}`));
  return L.json({ ok: true, provider, status, detail, last_error: status === 'connected' ? '' : last_error, tested_at: new Date().toISOString() });
});

/* ============================================================================
 * AI CUSTOMER SERVICE — public intake, inbound email webhook, cron tick and
 * the admin control centre. All credentials stay server-side.
 * ========================================================================== */

const AI_SECRET_KEYS = ['gemini_api_key', 'openai_api_key', 'resend_api_key', 'brevo_api_key', 'resend_webhook_secret', 'internal_key'];
const AI_ENV_KEY = {
  gemini_api_key: 'GEMINI_API_KEY',
  openai_api_key: 'OPENAI_API_KEY',
  resend_api_key: 'RESEND_API_KEY',
  brevo_api_key: 'BREVO_API_KEY',
  resend_webhook_secret: 'RESEND_WEBHOOK_SECRET',
  internal_key: 'AI_INTERNAL_KEY',
};
const maskSecret = (v) => {
  const s = String(v || '');
  if (!s) return '';
  if (s.length <= 8) return '••••';
  return `${s.slice(0, 4)}…${s.slice(-4)}`;
};

async function putSecrets(env, obj) {
  const rows = Object.entries(obj || {})
    .filter(([k, v]) => AI_SECRET_KEYS.includes(k) && typeof v === 'string' && v.trim() !== '')
    .map(([key, value]) => ({ key, value: value.trim(), updated_at: new Date().toISOString() }));
  if (!rows.length) return 0;
  await L.sb(env, '/rest/v1/ai_secrets', {
    method: 'POST',
    body: rows,
    prefer: 'resolution=merge-duplicates,return=representation',
  });
  return rows.length;
}

/* -------------------------------------------------- public inspection form */
route('POST', '/api/inspections', async ({ env, request, ip, ctx }) => {
  if (!L.rateLimit(`insp:${ip}`, 5, 10 * 60e3)) throw L.err(429, 'You have submitted several requests recently. Please wait a little while.');
  const b = await readJson(request);
  if (b.website) return L.json({ ok: true });

  const name = String(b.name || '').trim();
  const email = String(b.email || '').trim().toLowerCase();
  const message = String(b.message || '').trim();
  if (name.length < 2) throw L.err(400, 'Please enter your full name.');
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw L.err(400, 'Please enter a valid email address.');
  if (message.length > 3000) throw L.err(400, 'Your message is too long.');

  let vehicle = null;
  if (b.vehicleId) {
    const rows = await L.rest.get(env, 'vehicles', { id: `eq.${+b.vehicleId || 0}`, select: 'id,brand,model,year,status,slug' }).catch(() => []);
    vehicle = (rows && rows[0]) || null;
  } else if (b.vehicleSlug) {
    const rows = await L.rest.get(env, 'vehicles', { slug: `eq.${String(b.vehicleSlug).slice(0, 120)}`, select: 'id,brand,model,year,status,slug' }).catch(() => []);
    vehicle = (rows && rows[0]) || null;
  }
  if (!vehicle || !['published', 'reserved'].includes(vehicle.status)) {
    throw L.err(400, 'Please choose a vehicle that is currently available.');
  }

  const preferredDate = String(b.preferredDate || '').trim();
  if (preferredDate && !/^\d{4}-\d{2}-\d{2}$/.test(preferredDate)) throw L.err(400, 'Please choose a valid inspection date.');
  if (preferredDate && preferredDate < new Date().toISOString().slice(0, 10)) throw L.err(400, 'Please choose a date in the future.');
  const preferredTime = String(b.preferredTime || '').trim().slice(0, 40);

  const result = await aiCustomer.handleInspectionRequest(env, {
    name, email,
    vehicleId: vehicle.id,
    preferredDate, preferredTime,
    message,
  });
  if (ctx) ctx.waitUntil(L.logActivity(env, email, 'inspection_requested', `${vehicle.brand} ${vehicle.model} (#${vehicle.id}) ${preferredDate || ''} ${preferredTime || ''}`.trim()));
  return L.json({
    ok: true,
    id: result.inspection && result.inspection.id,
    status: 'requested',
    message: 'Your inspection request has been received. This is a request only — our team will email you to confirm the appointment.',
  });
});

/* ------------------------------------------------------- inbound email hook */
route('POST', '/api/webhooks/resend', async ({ env, request }) => {
  const rawBody = await request.text();
  let cfg;
  try { cfg = await aiCustomer.loadConfig(env); } catch { throw L.err(503, 'AI database is not ready.'); }
  const secret = cfg.webhookSecret;
  if (!secret) throw L.err(503, 'Inbound webhook secret is not configured.');

  const valid = await emailService.verifyWebhook(secret, rawBody, request.headers);
  if (!valid) throw L.err(401, 'Invalid webhook signature.');

  let event;
  try { event = JSON.parse(rawBody); } catch { throw L.err(400, 'Invalid JSON.'); }
  const type = String(event.type || '').slice(0, 60);
  const data = event.data || {};
  const providerId = String(data.email_id || data.id || '');

  try {
    await L.rest.insert(env, 'ai_email_events', { provider: 'resend', event_type: type, provider_id: providerId, payload: event });
  } catch {
    return L.json({ ok: true, duplicate: true });
  }

  try {
    if (type === 'email.received') {
      const full = providerId ? await emailService.fetchReceivedEmail(env, L.rest, providerId) : data;
      const out = await aiCustomer.handleInboundEmail(env, full || data);
      await L.rest.update(env, 'ai_email_events', { provider: 'resend', event_type: type, provider_id: providerId }, { processed: true }, true).catch(() => {});
      return L.json({ ok: true, ...out });
    }

    const statusMap = {
      'email.sent': 'sent',
      'email.delivered': 'delivered',
      'email.delivery_delayed': 'sent',
      'email.bounced': 'bounced',
      'email.failed': 'failed',
      'email.complained': 'failed',
    };
    const mapped = statusMap[type];
    if (mapped && providerId) {
      const patch = { status: mapped, updated_at: new Date().toISOString() };
      if (type === 'email.bounced' || type === 'email.failed' || type === 'email.complained') {
        patch.error = String(data.bounce?.message || data.reason || type).slice(0, 900);
      }
      await L.rest.update(env, 'ai_messages', { provider_message_id: `eq.${providerId}` }, patch, true).catch(() => {});
    }
    await L.rest.update(env, 'ai_email_events', { provider: 'resend', event_type: type, provider_id: providerId }, { processed: true }, true).catch(() => {});
    return L.json({ ok: true });
  } catch (e) {
    await L.rest.update(env, 'ai_email_events', { provider: 'resend', event_type: type, provider_id: providerId }, { error: String(e.message || e).slice(0, 900) }, true).catch(() => {});
    throw L.err(500, e.message || 'Webhook processing failed.');
  }
});

/* -------------------------------------------------------------- cron ticker */
route('POST', '/api/internal/ai/tick', async ({ env, request }) => {
  const supplied = request.headers.get('x-internal-key') || '';
  let cfg;
  try { cfg = await aiCustomer.loadConfig(env); } catch { throw L.err(503, 'AI database is not ready.'); }
  const expected = cfg.internalKey || env.AI_INTERNAL_KEY || '';
  if (!expected || supplied.length !== expected.length) throw L.err(403, 'Forbidden.');
  let diff = 0;
  for (let i = 0; i < expected.length; i++) diff |= supplied.charCodeAt(i) ^ expected.charCodeAt(i);
  if (diff !== 0) throw L.err(403, 'Forbidden.');

  const results = await aiCustomer.processJobs(env, 12);
  const followups = await aiCustomer.scheduleFollowups(env).catch(() => ({ skipped: true }));
  return L.json({ ok: true, processed: results.length, results, followups, at: new Date().toISOString() });
});

/* ---------------------------------------------------------------- overview */
route('GET', '/api/admin/ai/overview', async ({ env, request }) => {
  await L.staff(env, request);

  /* The AI tables live in migration 00007. Probe them up-front so the
   * dashboard can say "apply the migration" instead of silently reporting
   * zero conversations, zero jobs and a green status. */
  const AI_TABLES = ['ai_settings', 'ai_secrets', 'ai_conversations', 'ai_messages', 'ai_inspections', 'ai_jobs', 'ai_email_events'];
  const missingTables = await L.missingTables(env, AI_TABLES);
  const dbReady = missingTables.length === 0;

  const cfg = await aiCustomer.loadConfig(env);
  const s = cfg.settings || {};
  const [open, escalated, requested, pendingJobs, failedJobs, emailsToday, conversations, jobs] = await Promise.all([
    L.rest.count(env, 'ai_conversations', { status: 'in.(open,pending)' }).catch(() => 0),
    L.rest.count(env, 'ai_conversations', { escalated: 'eq.true', status: 'neq.closed' }).catch(() => 0),
    L.rest.count(env, 'ai_inspections', { status: 'eq.requested' }).catch(() => 0),
    L.rest.count(env, 'ai_jobs', { status: 'eq.pending' }).catch(() => 0),
    L.rest.count(env, 'ai_jobs', { status: 'eq.failed' }).catch(() => 0),
    aiCustomer.outboundToday(env).catch(() => 0),
    L.rest.get(env, 'ai_conversations', { select: 'id,customer_name,customer_email,vehicle_id,status,ai_paused,human_takeover,escalated,last_message_at,updated_at,vehicles(brand,model,year,slug)', order: 'updated_at.desc', limit: '8' }).catch(() => []),
    L.rest.get(env, 'ai_jobs', { select: 'id,kind,status,attempts,run_after,last_error,created_at', order: 'id.desc', limit: '10' }).catch(() => []),
  ]);

  const configured = (k) => !!(cfg.secrets && cfg.secrets[k]);
  const envConfigured = (k) => !!(env[k] && String(env[k]).trim());
  const status = {
    enabled: !!s.enabled,
    aiConfigured: !!(cfg.geminiKey || cfg.openaiKey),
    geminiConfigured: !!(cfg.geminiKey),
    openaiConfigured: !!(cfg.openaiKey),
    emailConfigured: !!(cfg.resendKey || cfg.brevoKey),
    resendConfigured: !!cfg.resendKey,
    brevoConfigured: !!cfg.brevoKey,
    inboundConfigured: !!(cfg.webhookSecret && s.reply_domain && s.from_email),
    fromEmail: s.from_email || '',
    replyDomain: s.reply_domain || '',
    provider: s.ai_provider || 'gemini',
    model: (s.ai_provider === 'openai' ? s.openai_model : s.gemini_model) || '',
  };
  const missing = [];
  if (!dbReady) missing.push(`Apply migration 00007_ai_customer_service.sql — missing tables: ${missingTables.join(', ')}.`);
  if (!status.aiConfigured) missing.push('Add a Gemini API key (free tier) in Credentials.');
  if (!status.emailConfigured) missing.push('Add a Resend API key in Credentials.');
  if (!s.from_email) missing.push('Set the sender email address in Settings.');
  if (!s.reply_domain) missing.push('Set the inbound reply domain in Settings.');
  if (!cfg.webhookSecret) missing.push('Add the Resend webhook signing secret in Credentials.');
  if (!s.enabled) missing.push('Activate the assistant when the checks above are complete.');

  const secretStatus = Object.fromEntries(AI_SECRET_KEYS.map((k) => [k, {
    configured: configured(k) || envConfigured(AI_ENV_KEY[k]),
    masked: configured(k) ? maskSecret(cfg.secrets[k]) : '',
    source: configured(k) ? 'database' : (envConfigured(AI_ENV_KEY[k]) ? 'environment' : ''),
  }]));

  return L.json({
    settings: s,
    status,
    missing,
    db: { ready: dbReady, missingTables },
    secrets: secretStatus,
    stats: { open, escalated, requested, pendingJobs, failedJobs, emailsToday },
    conversations: conversations || [],
    jobs: jobs || [],
  });
});

/* ---------------------------------------------------------------- settings */
route('GET', '/api/admin/ai/settings', async ({ env, request }) => {
  await L.staff(env, request);
  return L.json(await aiCustomer.getSettings(env));
});

route('PUT', '/api/admin/ai/settings', async ({ env, request, ctx }) => {
  const u = await L.requireAuth(env, request, ['admin']);
  const b = await readJson(request);
  const patch = {};
  const str = (k, max = 500) => { if (typeof b[k] === 'string') patch[k] = b[k].trim().slice(0, max); };
  const int = (k, min, max) => { if (b[k] != null && Number.isFinite(+b[k])) patch[k] = Math.max(min, Math.min(max, Math.trunc(+b[k]))); };
  if (typeof b.enabled === 'boolean') patch.enabled = b.enabled;
  str('business_name', 120); str('team_name', 120); str('from_name', 120);
  str('from_email', 200); str('admin_email', 200); str('reply_domain', 200);
  str('timezone', 80); str('tone', 400); str('instructions', 5000); str('signature', 400);
  str('gemini_model', 80); str('openai_model', 80);
  if (b.ai_provider != null) patch.ai_provider = b.ai_provider === 'openai' ? 'openai' : 'gemini';
  int('daily_email_cap', 0, 500); int('reply_delay_seconds', 0, 86400); int('followup_hours', 0, 720);

  if (patch.from_email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(patch.from_email)) throw L.err(400, 'Sender email is not valid.');
  if (patch.admin_email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(patch.admin_email)) throw L.err(400, 'Admin notification email is not valid.');
  if (patch.reply_domain) patch.reply_domain = patch.reply_domain.replace(/^https?:\/\//i, '').replace(/^@/, '').replace(/\/.*$/, '').toLowerCase();

  if (!Object.keys(patch).length) throw L.err(400, 'Nothing to update.');
  await aiCustomer.saveSettings(env, patch);
  if (ctx) ctx.waitUntil(L.logActivity(env, u.email, 'ai_settings_updated', Object.keys(patch).join(', ')));
  return L.json({ ok: true, settings: await aiCustomer.getSettings(env) });
});

/* ------------------------------------------------------------- credentials */
route('GET', '/api/admin/ai/credentials', async ({ env, request }) => {
  await L.staff(env, request, ['admin']);
  const cfg = await aiCustomer.loadConfig(env);
  const out = {};
  for (const k of AI_SECRET_KEYS) {
    const db = cfg.secrets && cfg.secrets[k];
    const envKey = AI_ENV_KEY[k];
    out[k] = {
      configured: !!(db || env[envKey]),
      masked: db ? maskSecret(db) : (env[envKey] ? maskSecret(env[envKey]) : ''),
      source: db ? 'database' : (env[envKey] ? 'environment' : ''),
    };
  }
  return L.json(out);
});

route('PUT', '/api/admin/ai/credentials', async ({ env, request, ctx }) => {
  const u = await L.requireAuth(env, request, ['admin']);
  const b = await readJson(request);
  const updated = await putSecrets(env, b);
  const clear = Array.isArray(b.clear) ? b.clear.filter((k) => AI_SECRET_KEYS.includes(k)) : [];
  for (const k of clear) await L.rest.del(env, 'ai_secrets', { key: k }).catch(() => {});
  if (ctx) ctx.waitUntil(L.logActivity(env, u.email, 'ai_credentials_updated', `${updated} updated${clear.length ? `, ${clear.length} cleared` : ''}`));
  return L.json({ ok: true, updated, cleared: clear });
});

/* ------------------------------------------------------------ conversations */
route('GET', '/api/admin/ai/conversations', async ({ env, request, q }) => {
  await L.staff(env, request);
  const per = Math.max(1, Math.min(50, +q('per') || 20));
  const page = Math.max(0, +q('page') || 0);
  const status = String(q('status') || '').trim();
  const search = imp(String(q('q') || '').trim());
  const filters = {};
  if (['open', 'pending', 'closed'].includes(status)) filters.status = `eq.${status}`;
  if (search) filters.or = `(customer_email.ilike.*${search}*,customer_name.ilike.*${search}*)`;
  const [rows, total] = await Promise.all([
    L.rest.get(env, 'ai_conversations', {
      ...filters,
      select: '*,vehicles(brand,model,year,slug,status,price,currency)',
      order: 'updated_at.desc',
      limit: String(per),
      offset: String(page * per),
    }),
    L.rest.count(env, 'ai_conversations', filters),
  ]);
  return L.json({ items: rows || [], total, page, per });
});

route('GET', '/api/admin/ai/conversations/:id', async ({ env, request, g }) => {
  await L.staff(env, request);
  const id = String(g.id).replace(/[^a-f0-9-]/gi, '');
  const rows = await L.rest.get(env, 'ai_conversations', {
    id: `eq.${id}`, select: '*,vehicles(id,slug,brand,model,year,status,price,currency,mileage,engine,transmission,fuel,condition,location)',
  }).catch(() => []);
  const conversation = rows && rows[0];
  if (!conversation) throw L.err(404, 'Conversation not found.');
  const [messages, inspections] = await Promise.all([
    L.rest.get(env, 'ai_messages', { conversation_id: `eq.${id}`, select: '*', order: 'created_at.asc', limit: '400' }).catch(() => []),
    L.rest.get(env, 'ai_inspections', { conversation_id: `eq.${id}`, select: '*', order: 'id.desc' }).catch(() => []),
  ]);
  return L.json({ conversation, messages: messages || [], inspections: inspections || [] });
});

route('POST', '/api/admin/ai/conversations/:id/reply', async ({ env, request, g, ctx }) => {
  const u = await L.writeStaff(env, request);
  const b = await readJson(request);
  const text = String(b.text || '').trim();
  if (text.length < 2) throw L.err(400, 'Write a reply first.');
  if (text.length > 12000) throw L.err(400, 'Reply is too long.');
  const id = String(g.id).replace(/[^a-f0-9-]/gi, '');
  const conv = (await L.rest.get(env, 'ai_conversations', { id: `eq.${id}`, select: '*' }).catch(() => []))[0];
  if (!conv) throw L.err(404, 'Conversation not found.');
  const settings = await aiCustomer.getSettings(env);
  const subject = String(b.subject || '').trim().slice(0, 240) || `Re: ${conv.subject || 'Your enquiry — DM Motor Group'}`;
  const msg = await aiCustomer.recordMessage(env, id, {
    direction: 'outbound',
    fromEmail: settings.from_email || '',
    toEmail: conv.customer_email,
    subject,
    bodyText: text,
    status: 'queued',
  });
  await L.rest.update(env, 'ai_conversations', { id }, { human_takeover: true, ai_paused: true, updated_at: new Date().toISOString() }, true);
  const sent = await aiCustomer.processJob(env, { kind: 'send_manual', payload: { messageId: msg.id } });
  if (ctx) ctx.waitUntil(L.logActivity(env, u.email, 'ai_manual_reply', `${conv.customer_email} — ${subject}`));
  return L.json({ ok: true, messageId: msg.id, sent });
});

route('POST', '/api/admin/ai/conversations/:id/pause', async ({ env, request, g }) => {
  await L.writeStaff(env, request);
  const b = await readJson(request);
  const id = String(g.id).replace(/[^a-f0-9-]/gi, '');
  await L.rest.update(env, 'ai_conversations', { id }, { ai_paused: !!b.paused, updated_at: new Date().toISOString() }, true);
  return L.json({ ok: true, paused: !!b.paused });
});

route('POST', '/api/admin/ai/conversations/:id/takeover', async ({ env, request, g }) => {
  await L.writeStaff(env, request);
  const b = await readJson(request);
  const id = String(g.id).replace(/[^a-f0-9-]/gi, '');
  await L.rest.update(env, 'ai_conversations', { id }, {
    human_takeover: !!b.takeover,
    ai_paused: !!b.takeover,
    updated_at: new Date().toISOString(),
  }, true);
  return L.json({ ok: true, takeover: !!b.takeover });
});

route('POST', '/api/admin/ai/conversations/:id/close', async ({ env, request, g }) => {
  await L.writeStaff(env, request);
  const id = String(g.id).replace(/[^a-f0-9-]/gi, '');
  await L.rest.update(env, 'ai_conversations', { id }, { status: 'closed', updated_at: new Date().toISOString() }, true);
  return L.json({ ok: true, status: 'closed' });
});

/* -------------------------------------------------------------- inspections */
route('GET', '/api/admin/ai/inspections', async ({ env, request, q }) => {
  await L.staff(env, request);
  const status = String(q('status') || '').trim();
  const filters = {};
  if (['requested', 'confirmed', 'rescheduled', 'cancelled', 'completed'].includes(status)) filters.status = `eq.${status}`;
  const rows = await L.rest.get(env, 'ai_inspections', {
    ...filters,
    select: '*,vehicles(brand,model,year,slug,status)',
    order: 'id.desc',
    limit: '200',
  }).catch(() => []);
  return L.json({ items: rows || [] });
});

route('PUT', '/api/admin/ai/inspections/:id', async ({ env, request, g, ctx }) => {
  const u = await L.writeStaff(env, request);
  const b = await readJson(request);
  const rows = await L.rest.get(env, 'ai_inspections', { id: `eq.${+g.id || 0}`, select: '*' }).catch(() => []);
  const inspection = rows && rows[0];
  if (!inspection) throw L.err(404, 'Inspection request not found.');
  const allowed = ['requested', 'confirmed', 'rescheduled', 'cancelled', 'completed'];
  if (b.status != null && !allowed.includes(b.status)) throw L.err(400, 'Invalid inspection status.');
  const patch = { updated_at: new Date().toISOString() };
  if (b.status != null) patch.status = b.status;
  if (typeof b.admin_notes === 'string') patch.admin_notes = b.admin_notes.trim().slice(0, 2000);
  if (typeof b.confirmedDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(b.confirmedDate)) patch.confirmed_date = b.confirmedDate;
  if (typeof b.confirmedTime === 'string') patch.confirmed_time = b.confirmedTime.trim().slice(0, 40);
  if (patch.status === 'confirmed' || patch.status === 'rescheduled') {
    if (!patch.confirmed_date && inspection.preferred_date) patch.confirmed_date = inspection.preferred_date;
    if (!patch.confirmed_time && inspection.preferred_time) patch.confirmed_time = inspection.preferred_time;
    if (!patch.confirmed_date) throw L.err(400, 'Set a confirmed date before confirming or rescheduling.');
    if (!patch.confirmed_time) throw L.err(400, 'Set a confirmed time before confirming or rescheduling.');
  }
  await L.rest.update(env, 'ai_inspections', { id: inspection.id }, patch, true);
  if (patch.status && patch.status !== inspection.status) {
    await aiCustomer.enqueue(env, 'inspection_status', {
      inspectionId: inspection.id,
      status: patch.status,
    }, { idempotencyKey: `inspection:${inspection.id}:${patch.status}:${patch.confirmed_date || ''}:${patch.confirmed_time || ''}` });
  }
  if (ctx) ctx.waitUntil(L.logActivity(env, u.email, 'inspection_updated', `#${inspection.id} ${inspection.status} → ${patch.status || inspection.status}`));
  const updated = (await L.rest.get(env, 'ai_inspections', { id: `eq.${inspection.id}`, select: '*' }))[0];
  return L.json({ ok: true, inspection: updated });
});

/* --------------------------------------------------------------------- jobs */
route('GET', '/api/admin/ai/jobs', async ({ env, request, q }) => {
  await L.staff(env, request);
  const status = String(q('status') || '').trim();
  const filters = {};
  if (['pending', 'processing', 'done', 'failed'].includes(status)) filters.status = `eq.${status}`;
  const rows = await L.rest.get(env, 'ai_jobs', { ...filters, select: '*', order: 'id.desc', limit: '120' }).catch(() => []);
  return L.json({ items: rows || [] });
});

route('POST', '/api/admin/ai/jobs/:id/retry', async ({ env, request, g }) => {
  await L.requireAuth(env, request, ['admin']);
  await L.rest.update(env, 'ai_jobs', { id: `eq.${+g.id || 0}` }, {
    status: 'pending', attempts: 0, run_after: new Date().toISOString(), last_error: '', updated_at: new Date().toISOString(),
  }, true);
  return L.json({ ok: true });
});

route('POST', '/api/admin/ai/tick', async ({ env, request }) => {
  await L.requireAuth(env, request, ['admin']);
  const results = await aiCustomer.processJobs(env, 12);
  const followups = await aiCustomer.scheduleFollowups(env).catch(() => ({ skipped: true }));
  return L.json({ ok: true, processed: results.length, results, followups });
});

/* -------------------------------------------------------------------- tests */
route('POST', '/api/admin/ai/test', async ({ env, request }) => {
  await L.requireAuth(env, request, ['admin']);
  const cfg = await aiCustomer.loadConfig(env);
  const s = cfg.settings || {};
  const decision = await aiService.generateReply({
    geminiKey: cfg.geminiKey,
    openaiKey: cfg.openaiKey,
    provider: s.ai_provider || 'gemini',
    geminiModel: s.gemini_model,
    openaiModel: s.openai_model,
    system: 'You are the customer relations team at a premium car dealership. Return only the required JSON. Never invent vehicle facts. Never ask for a phone number.',
    messages: [{
      role: 'user',
      text: 'A customer named Sara asks: "Is the vehicle still available and can I book an inspection?" There is no specific vehicle attached to this test, and no inspection is confirmed. Write a short warm reply that says you will help and that an inspection can be requested, without confirming any appointment. Return JSON with keys subject, reply, intent, escalate, pause_ai, suggested_inspection_status.',
    }],
    temperature: 0.4,
  }).catch((e) => {
    throw Object.assign(L.err(503, `AI test failed: ${String(e.message || e).slice(0, 400)}`), { expose: true });
  });
  return L.json({ ok: true, decision });
});

route('POST', '/api/admin/ai/test-email', async ({ env, request }) => {
  const u = await L.requireAuth(env, request, ['admin']);
  const b = await readJson(request);
  const to = String(b.to || u.email || '').trim();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(to)) throw L.err(400, 'Enter a valid test recipient address.');
  const rendered = emailService.renderEmail({
    businessName: 'DM Motor Group',
    teamName: 'Customer Relations Team',
    subject: 'DM Motor Group — email delivery test',
    text: `Dear ${u.name || 'Team'},\n\nThis is a real test email sent from the DM Motor Group AI Customer Service system. If you received it, outbound email delivery is working correctly.\n\nYou can reply to this message to test inbound email handling.`,
  });
  const sent = await emailService.sendEmail(env, L.rest, {
    to,
    subject: 'DM Motor Group — email delivery test',
    text: `Dear ${u.name || 'Team'},\n\nThis is a real test email sent from the DM Motor Group AI Customer Service system. If you received it, outbound email delivery is working correctly.\n\nYou can reply to this message to test inbound email handling.`,
    html: rendered.html,
  }).catch((e) => {
    throw Object.assign(L.err(503, `Email delivery failed: ${String(e.message || e).slice(0, 400)}`), { expose: true });
  });
  return L.json({ ok: true, provider: sent.provider, id: sent.id, to });
});
