/* =================================================================
   WorldFront.News publishing -------- server-side engine.
   When a vehicle is published (or its price/status changes), this
   module generates a professional automotive news article from the
   vehicle's own facts (AI when available, honest template fallback —
   nothing is ever invented) and pushes it to WorldFront.News, which
   stores it as a draft for admin approval or publishes it immediately
   when auto-publishing is on there. The article links back to the DM
   listing; DM stores the article URL on the vehicle and shows a
   "featured on WorldFront News" backlink on the listing page.

   Modelled on youtube.js/tiktok.js: settings in news_settings,
   secret in ai_secrets (worldfront_webhook_secret), one publication
   row per push in news_publications. Every entry point is safe to
   call fire-and-forget from vehicle hooks: syncVehicle never throws
   and a failure here must never break car publishing itself.
   ================================================================= */
import L from './api-lib.js';
import aiCustomer from './ai-customer.js';
const rest = L.rest;
const err = L.err;
const logActivity = L.logActivity;

export const WF_DEFAULT_BASE = 'https://www.worldfront.news';
const SITE_URL = 'https://dmmotorgroup.com';

const nowIso = () => new Date().toISOString();
const clean = (v) => String(v == null ? '' : v).replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim();
const asArray = (v) => (Array.isArray(v) ? v.map((x) => clean(typeof x === 'object' && x ? (x.name || x.title || x.label || '') : x)).filter(Boolean) : []);

/* ------------------------------------------------------------------ settings */
export async function getSettings(env) {
  const rows = await rest.get(env, 'news_settings', { id: 'eq.1', select: '*' }).catch(() => []);
  return (rows && rows[0]) || null;
}
export function getPublicSettings(s) {
  if (!s) return null;
  return {
    enabled: !!s.enabled, paused: !!s.paused, autoPublish: !!s.auto_publish,
    wfBaseUrl: s.wf_base_url || WF_DEFAULT_BASE,
    lastRunAt: s.last_run_at || null, lastError: s.last_error || null,
  };
}
export async function saveSettings(env, patch) {
  const allowed = {
    enabled: (v) => !!v,
    paused: (v) => !!v,
    auto_publish: (v) => !!v,
    wf_base_url: (v) => {
      const s = String(v || '').trim().replace(/\/+$/, '');
      try {
        const u = new URL(s);
        if (u.protocol !== 'https:' && u.hostname !== 'localhost') return null;
        return u.origin;
      } catch { return null; }
    },
  };
  const out = {};
  for (const [k, fn] of Object.entries(allowed)) {
    if (patch && patch[k] !== undefined) { const v = fn(patch[k]); if (v !== null) out[k] = v; }
  }
  out.updated_at = nowIso();
  await rest.update(env, 'news_settings', { id: 1 }, out, true);
  return getSettings(env);
}

/* ------------------------------------------------------------------ secrets */
const secretKeys = ['worldfront_webhook_secret'];
export async function getSecrets(env) {
  const rows = await rest.get(env, 'ai_secrets', { key: `in.(${secretKeys.join(',')})`, select: 'key,value' }).catch(() => []);
  return Object.fromEntries((rows || []).map((r) => [r.key, r.value || '']));
}
export async function setSecret(env, key, value) {
  if (!secretKeys.includes(key)) throw err(400, 'Unknown secret key.');
  const rows = await rest.get(env, 'ai_secrets', { key: `eq.${key}`, select: 'key' }).catch(() => []);
  if (rows && rows.length) await rest.update(env, 'ai_secrets', { key }, { value: String(value) }, true);
  else await rest.insert(env, 'ai_secrets', { key, value: String(value) }, { prefer: 'return=minimal' });
}
export async function getConnectionStatus(env) {
  const secrets = await getSecrets(env);
  const s = await getSettings(env).catch(() => null);
  return {
    configured: !!(secrets.worldfront_webhook_secret || env.WORLDFRONT_WEBHOOK_SECRET),
    baseUrl: (s && s.wf_base_url) || env.WORLDFRONT_BASE_URL || WF_DEFAULT_BASE,
    migrationReady: !!s,
  };
}
function wfBaseUrl(env, settings) {
  return String((settings && settings.wf_base_url) || env.WORLDFRONT_BASE_URL || WF_DEFAULT_BASE).replace(/\/+$/, '');
}
async function wfSecret(env) {
  const secrets = await getSecrets(env).catch(() => ({}));
  return secrets.worldfront_webhook_secret || env.WORLDFRONT_WEBHOOK_SECRET || '';
}

/* ------------------------------------------------------------------ hashing */
async function sha256Hex(s) {
  try {
    const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s));
    return Array.from(new Uint8Array(buf)).map((b) => b.toString(16).padStart(2, '0')).join('');
  } catch {
    let h = 5381;
    for (let i = 0; i < s.length; i++) h = ((h << 5) + h + s.charCodeAt(i)) >>> 0;
    return 'h' + h.toString(16);
  }
}

/* ------------------------------------------------------------------ facts */
function specOf(v) {
  try { return L.parseInspection(v.inspection_report).spec || {}; } catch { return {}; }
}
function extraFacts(v) {
  const lines = [];
  const spec = specOf(v);
  for (const [k, val] of Object.entries(spec)) {
    if (val == null || val === '' || typeof val === 'object') continue;
    lines.push(`Spec ${k}: ${val}`);
  }
  if (v.headline) lines.push(`Dealer headline: ${clean(v.headline)}`);
  const selling = asArray(v.selling_points);
  if (selling.length) lines.push(`Selling points: ${selling.join('; ')}`);
  for (const [label, arr] of [['Technology features', v.technology_features], ['Interior features', v.interior_features], ['Exterior features', v.exterior_features]]) {
    const list = asArray(arr);
    if (list.length) lines.push(`${label}: ${list.join(', ')}`);
  }
  return lines;
}
function vehicleFactsText(v, media) {
  const base = aiCustomer.vehicleFacts(v);
  const extras = extraFacts(v);
  const photos = (media || []).filter((m) => m.type === 'image').length;
  const videos = (media || []).filter((m) => m.type === 'video').length;
  return [base, ...extras, `Listing photographs available: ${photos}`, `Walkaround video available: ${videos > 0 ? 'yes (' + videos + ')' : 'no'}`].join('\n');
}

const moneyText = (v) => (Number(v.price) > 0 ? `${String(v.currency || 'USD').toUpperCase()} ${Number(v.price).toLocaleString('en-US')}` : '');

/* Template fallback: factual, no invention, news-desk tone. Exported pure. */
export function buildTemplateArticle(v, media = []) {
  const name = [v.year, v.brand, v.model].filter(Boolean).join(' ');
  const price = moneyText(v);
  const title = `${name} listed at DM Motor Group${price ? ', priced at ' + price : ''}`.slice(0, 140);
  const summary = `${name}${v.body_type ? ` (${clean(v.body_type)})` : ''} is listed at DM Motor Group${price ? ' at ' + price : ''}. ${clean(v.engine)}${v.transmission ? ', ' + clean(v.transmission) : ''}${v.mileage != null ? ', ' + Number(v.mileage).toLocaleString('en-US') + ' km' : ''}.`.slice(0, 300);
  const paragraphs = [];
  const intro = [`${name} has been listed by DM Motor Group, a United States dealership that presents its vehicles with full-length walkaround video and transparent pricing.`];
  if (price) intro.push(`The list price is ${price}.`);
  if (v.mileage != null && v.mileage !== '') intro.push(`The odometer reads ${Number(v.mileage).toLocaleString('en-US')} km.`);
  if (v.location) intro.push(`It is located in ${clean(v.location)}.`);
  if ((media || []).some((m) => m.type === 'video')) intro.push('A full walkaround video of this exact vehicle is published with the listing.');
  paragraphs.push(intro.join(' '));
  if (v.description) paragraphs.push(clean(v.description));
  const selling = asArray(v.selling_points);
  if (selling.length) paragraphs.push('The dealership highlights: ' + selling.slice(0, 6).join('; ') + '.');
  const spec = specOf(v);
  const specLines = [];
  const addSpec = (label, val) => { const s = clean(val); if (s) specLines.push(`${label}: ${s}`); };
  addSpec('Year', v.year); addSpec('Price', price); addSpec('Mileage', v.mileage != null ? Number(v.mileage).toLocaleString('en-US') + ' km' : '');
  addSpec('Engine', v.engine); addSpec('Transmission', v.transmission); addSpec('Fuel', v.fuel);
  addSpec('Body type', v.body_type); addSpec('Exterior colour', v.exterior_color); addSpec('Interior colour', v.interior_color);
  addSpec('Condition', v.condition); addSpec('Location', v.location);
  for (const [k, val] of Object.entries(spec)) {
    if (val == null || val === '' || typeof val === 'object') continue;
    addSpec(String(k).replace(/([a-z])([A-Z])/g, '$1 $2'), val);
  }
  if (specLines.length) paragraphs.push('Key specifications:\n' + specLines.join('\n'));
  const groups = [
    ['Equipment', v.features], ['Technology', v.technology_features], ['Interior', v.interior_features],
    ['Exterior', v.exterior_features], ['Safety', v.safety_features]
  ].map(([label, arr]) => { const list = asArray(arr); return list.length ? `${label}: ${list.slice(0, 10).join(', ')}.` : ''; }).filter(Boolean);
  if (groups.length) paragraphs.push(groups.join(' '));
  paragraphs.push(
    v.status === 'sold' ? 'This vehicle has now been sold through DM Motor Group; the listing is kept here for reference.'
    : v.status === 'reserved' ? 'This vehicle is currently reserved; please confirm current availability with DM Motor Group.'
    : 'The vehicle is presented as available at the time of publication; availability can change, so confirm with DM Motor Group before arranging travel or payment.'
  );
  paragraphs.push(`View the full listing, photographs and walkaround video at DM Motor Group: ${SITE_URL}/vehicles/${v.slug}`);
  const keywords = [...new Set([
    name, `${v.brand} ${v.model}`, v.brand, v.model,
    v.body_type ? `${clean(v.body_type)} for sale` : '',
    String(v.category || '').toLowerCase() === 'luxury' ? 'luxury cars for sale' : '',
    String(v.category || '').toLowerCase() === 'suv' ? 'SUVs for sale' : '',
    'cars for sale in USA', 'DM Motor Group'
  ].map(clean).filter(Boolean))].slice(0, 12);
  return { title, summary, content: paragraphs.join('\n\n'), keywords };
}

/* AI generation with strict grounding; any failure falls back to template. */
export async function generateArticle(env, v, media) {
  try {
    const facts = vehicleFactsText(v, media);
    const prompt = [
      'You are an automotive news editor at WorldFront.News. Write a professional, factual news article about ONE dealer-listed vehicle using ONLY the facts below. Never invent specifications, prices, history, ownership, or equipment that is not listed. Write in a neutral third-person news tone — no advertising superlatives, no "buy now", no calls to action beyond mentioning that the full listing is at DM Motor Group.',
      'Return ONLY JSON with keys: title (news headline, max 110 characters, naming year/make/model and one genuine key fact such as price), summary (one factual sentence, max 220 characters, suitable as a meta description), content (4-6 plain-text paragraphs separated by blank lines, about 350-500 words total; mention the list price and availability factually, and the walkaround video only if the facts say one exists), keywords (array of 6-12 short SEO phrases).',
      '',
      facts
    ].join('\n');
    const out = await L.aiGenerate(env, { prompt });
    const title = clean(out && out.title).slice(0, 140);
    const summary = clean(out && out.summary).slice(0, 300);
    const content = String((out && out.content) || '').replace(/```[a-z]*|```/gi, '').trim().slice(0, 8000);
    const keywords = Array.isArray(out && out.keywords) ? out.keywords.map((k) => clean(k)).filter(Boolean).slice(0, 12) : [];
    if (title.length < 10 || summary.length < 40 || content.length < 300) throw new Error('AI article failed quality checks');
    return { article: { title, summary, content, keywords }, source: 'ai' };
  } catch (e) {
    return { article: buildTemplateArticle(v, media), source: 'template' };
  }
}

/* ------------------------------------------------------------------ payload */
function absUrl(u) {
  const s = String(u || '').trim();
  if (!s) return '';
  return /^https?:\/\//i.test(s) ? s : SITE_URL + (s.startsWith('/') ? s : '/' + s);
}
function shapeImages(media) {
  return (media || []).filter((m) => m.type === 'image' && m.url)
    .sort((a, b) => ((a.category === 'exterior' ? 0 : 1) - (b.category === 'exterior' ? 0 : 1)) || ((a.position || 0) - (b.position || 0)))
    .slice(0, 6)
    .map((m) => ({ url: absUrl(m.url), thumbUrl: absUrl(m.thumb_url || m.url), caption: clean(m.caption), category: m.category || '', position: m.position || 0 }));
}
function shapeVideos(media) {
  return (media || []).filter((m) => m.type === 'video' && m.url)
    .sort((a, b) => (a.position || 0) - (b.position || 0))
    .slice(0, 3)
    .map((m) => ({ url: absUrl(m.url), caption: clean(m.caption) }));
}
function buildPayload(v, media, generated, settings) {
  const images = shapeImages(media);
  const coverMedia = media.find((m) => v.cover_media_id && m.id === v.cover_media_id && m.type === 'image') || images[0];
  return {
    event: 'vehicle_upsert',
    autoPublish: !!(settings && settings.auto_publish),
    vehicle: {
      id: v.id, slug: v.slug, status: v.status, brand: v.brand, model: v.model, year: v.year,
      price: v.price, currency: v.currency || 'USD', mileage: v.mileage,
      engine: v.engine || '', transmission: v.transmission || '', fuel: v.fuel || '',
      bodyType: v.body_type || '', exteriorColor: v.exterior_color || '', interiorColor: v.interior_color || '',
      vin: v.vin || '', condition: v.condition || '', location: v.location || '',
      description: v.description || '', features: asArray(v.features), safetyFeatures: asArray(v.safety_features),
      category: v.category || '', spec: specOf(v),
      headline: clean(v.headline), seoDescription: clean(v.seo_description),
      sellingPoints: asArray(v.selling_points), technologyFeatures: asArray(v.technology_features),
      interiorFeatures: asArray(v.interior_features), exteriorFeatures: asArray(v.exterior_features),
      images, videos: shapeVideos(media),
      cover: coverMedia ? absUrl(coverMedia.thumb_url || coverMedia.url) : '',
      coverFull: coverMedia ? absUrl(coverMedia.url) : '',
      listingUrl: `${SITE_URL}/vehicles/${v.slug}`
    },
    article: generated
  };
}
async function coreHash(v, media) {
  const core = {
    id: v.id, slug: v.slug, brand: v.brand, model: v.model, year: v.year, price: v.price,
    currency: v.currency, mileage: v.mileage, engine: v.engine, transmission: v.transmission,
    fuel: v.fuel, body_type: v.body_type, condition: v.condition, location: v.location,
    status: v.status, description: clean(v.description),
    features: asArray(v.features), safety: asArray(v.safety_features),
    headline: clean(v.headline), selling: asArray(v.selling_points),
    spec: specOf(v),
    images: shapeImages(media).map((i) => i.url),
    videos: shapeVideos(media).map((x) => x.url)
  };
  return sha256Hex(JSON.stringify(core));
}

async function latestPublication(env, vehicleId) {
  const rows = await rest.get(env, 'news_publications', {
    vehicle_id: `eq.${vehicleId}`, select: '*', order: 'created_at.desc', limit: '1'
  }).catch(() => []);
  return (rows && rows[0]) || null;
}

async function postToWorldFront(env, settings, payload, secretOverride) {
  const secret = secretOverride || await wfSecret(env);
  if (!secret) throw err(503, 'WorldFront webhook secret is not configured. Set it in Admin → WorldFront News.');
  const base = wfBaseUrl(env, settings);
  const res = await fetch(`${base}/api/dm-vehicle`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-dm-secret': secret },
    body: JSON.stringify(payload),
    signal: AbortSignal.timeout(30000),
  });
  const j = await res.json().catch(() => ({}));
  if (!res.ok) throw err(502, `WorldFront rejected the article (HTTP ${res.status}): ${String(j.error || res.statusText || '').slice(0, 200)}`);
  return j;
}

async function recordFailure(env, vehicleId, slug, hash, message, pubId, touchSettings = true) {
  const msg = String(message || '').slice(0, 500);
  try {
    if (pubId) {
      await rest.update(env, 'news_publications', { id: pubId }, { status: 'failed', error_message: msg, updated_at: nowIso() }, true);
    } else {
      await rest.insert(env, 'news_publications', {
        vehicle_id: vehicleId, slug: slug || '', status: 'failed', payload_hash: hash || null,
        attempts: 1, error_message: msg,
      }, { prefer: 'return=minimal' }).catch(() => {});
    }
  } catch {}
  if (touchSettings) {
    try { await rest.update(env, 'news_settings', { id: 1 }, { last_run_at: nowIso(), last_error: msg, updated_at: nowIso() }, true); } catch {}
  }
}

/* ------------------------------------------------------------------ publish */
export async function publishVehicle(env, vehicleId, opts = {}) {
  const { force = false } = opts;
  const touchSettings = opts.touchSettings !== false;
  const s = opts.settings || await getSettings(env).catch(() => null);
  if (!s) return { ok: false, error: 'WorldFront news tables are not ready (apply migration 00015_news_integration.sql).', vehicleId };
  if (!s.enabled && !force) return { ok: true, skipped: 'disabled', vehicleId };
  let v = opts.vehicleRow || null;
  if (!v) {
    const rows = await rest.get(env, 'vehicles', { id: `eq.${+vehicleId}`, select: '*' }).catch(() => []);
    v = rows && rows[0];
  }
  if (!v) throw err(404, 'Vehicle not found.');
  let media = opts.media || null;
  if (!media) {
    const mediaMap = await L.mediaFor(env, [v.id]).catch(() => new Map());
    media = mediaMap.get(v.id) || [];
  }
  const hash = await coreHash(v, media);
  const latest = opts.latestPub !== undefined ? opts.latestPub : await latestPublication(env, v.id);

  /* draft / unverified / coming-soon: take the news article down if one exists */
  if (!['published', 'reserved', 'sold'].includes(v.status)) {
    if (latest && latest.status === 'sent' && latest.article_url) {
      try {
        await postToWorldFront(env, s, { event: 'vehicle_unlisted', vehicle: { id: v.id, slug: v.slug } }, opts.secret);
        await rest.update(env, 'news_publications', { id: latest.id }, { wf_status: 'removed', updated_at: nowIso() }, true).catch(() => {});
        await rest.update(env, 'vehicles', { id: v.id }, { news_article_url: null }, true).catch(() => {});
        return { ok: true, unlisted: true, vehicleId: v.id };
      } catch (e) {
        await recordFailure(env, v.id, v.slug, hash, e.message, latest.id, touchSettings);
        return { ok: false, error: String(e.message || e).slice(0, 300), vehicleId: v.id };
      }
    }
    return { ok: true, skipped: 'not-published', vehicleId: v.id };
  }

  if (latest && latest.status === 'sent' && latest.payload_hash === hash && !force) {
    return { ok: true, skipped: 'unchanged', vehicleId: v.id, articleUrl: latest.article_url || undefined };
  }

  let pub = null;
  try {
    const inserted = await rest.insert(env, 'news_publications', {
      vehicle_id: v.id, slug: v.slug, status: 'sending', payload_hash: hash, attempts: 1,
    }, { prefer: 'return=representation' });
    pub = Array.isArray(inserted) ? inserted[0] : inserted;
  } catch (e) {
    if (/duplicate key|unique/i.test(String(e.message || e))) return { ok: true, skipped: 'in-flight', vehicleId: v.id };
    await recordFailure(env, v.id, v.slug, hash, e.message, null, touchSettings);
    return { ok: false, error: String(e.message || e).slice(0, 300), vehicleId: v.id };
  }

  try {
    const { article, source } = await generateArticle(env, v, media);
    const payload = buildPayload(v, media, article, s);
    const res = await postToWorldFront(env, s, payload, opts.secret);
    const articleUrl = res && res.article ? res.article.url : null;
    const wfStatus = res && res.article ? res.article.status : null;
    if (pub && pub.id) {
      await rest.update(env, 'news_publications', { id: pub.id }, {
        status: 'sent', article_title: article.title, article_url: articleUrl || null,
        article_slug: res && res.article ? res.article.slug : null, wf_status: wfStatus,
        payload_hash: hash, error_message: null, published_at: latest && latest.published_at ? latest.published_at : nowIso(),
        updated_at: nowIso(),
      }, true);
    }
    if (articleUrl) {
      /* backlink target on the listing — column exists after migration 00015 */
      await rest.update(env, 'vehicles', { id: v.id }, { news_article_url: articleUrl }, true).catch(() => {});
    }
    if (touchSettings) await rest.update(env, 'news_settings', { id: 1 }, { last_run_at: nowIso(), last_error: null, updated_at: nowIso() }, true).catch(() => {});
    if (opts.log !== false) await logActivity(env, 'system', 'news_published', `#${v.id} ${v.brand} ${v.model} → ${articleUrl || 'WorldFront'} (${wfStatus || '?'}, via ${source})`).catch(() => {});
    return { ok: true, published: true, vehicleId: v.id, articleUrl, wfStatus, generatedBy: source };
  } catch (e) {
    await recordFailure(env, v.id, v.slug, hash, e.message, pub && pub.id, touchSettings);
    return { ok: false, error: String(e.message || e).slice(0, 300), vehicleId: v.id };
  }
}

/* Hook-safe wrapper: honours the enabled setting, never throws. */
export async function syncVehicle(env, vehicleId) {
  try {
    const s = await getSettings(env).catch(() => null);
    if (!s || !s.enabled || s.paused) return { skipped: 'disabled' };
    return await publishVehicle(env, vehicleId);
  } catch (e) {
    console.error('WorldFront news sync failed:', e && e.message);
    return { ok: false, error: String(e && e.message || e).slice(0, 200) };
  }
}

export async function notifyDeleted(env, vehicle) {
  try {
    const s = await getSettings(env).catch(() => null);
    if (!s || !s.enabled) return;
    await postToWorldFront(env, s, { event: 'vehicle_deleted', vehicle: { id: vehicle.id, slug: vehicle.slug } });
  } catch (e) {
    console.error('WorldFront news delete notification failed:', e && e.message);
  }
}

/* After a YouTube upload for a vehicle succeeds, tell WorldFront the video
 * URL so the published article can embed the YouTube player. Best effort:
 * failures are logged by the caller path and never fail the YouTube publish. */
export async function notifyYoutubePublished(env, vehicle, youtubeUrl, videoId) {
  try {
    const s = await getSettings(env).catch(() => null);
    if (!s || !s.enabled) return;
    await postToWorldFront(env, s, {
      event: 'youtube_published',
      vehicle: { id: vehicle.id, slug: vehicle.slug },
      youtube: { url: youtubeUrl, videoId: videoId || '' },
    });
  } catch (e) {
    console.error('WorldFront YouTube notification failed:', e && e.message);
  }
}

/* Catch-up: publish/update cars whose webhook was missed.
 * SUBREQUEST BUDGET: Cloudflare Workers allow ~50 subrequests per invocation.
 * Batch-load candidates (settings + secret + vehicles + media + publications
 * = 6 queries for the whole run), then each push costs ~6 (insert pub, AI,
 * WorldFront POST, update pub, update vehicle + occasional retry). Cap
 * pushes at 7 per tick so one invocation stays safely under the limit; the
 * 30-minute cron and repeated manual ticks drain the queue. */
export async function tick(env, { force = false } = {}) {
  const s = await getSettings(env).catch(() => null);
  if (!s) return { ok: false, error: 'News settings are not ready (apply migration 00015).' };
  if (!s.enabled && !force) return { ok: true, skipped: 'disabled' };
  if (s.paused && !force) return { ok: true, skipped: 'paused' };
  const secret = await wfSecret(env).catch(() => '');
  const idRows = await rest.get(env, 'vehicles', {
    status: 'in.(published,reserved)', select: 'id', order: 'updated_at.asc', limit: '200',
  }).catch(() => []);
  const ids = (idRows || []).map((r) => r.id).filter(Boolean);
  const out = { ok: true, checked: 0, published: 0, updated: 0, unchanged: 0, failed: 0, errors: [] };
  if (!ids.length) return out;
  const [vehRows, mediaMap, pubRows] = await Promise.all([
    rest.get(env, 'vehicles', { id: `in.(${ids.join(',')})`, select: '*', limit: '200' }).catch(() => []),
    L.mediaFor(env, ids).catch(() => new Map()),
    rest.get(env, 'news_publications', { vehicle_id: `in.(${ids.join(',')})`, select: '*', order: 'created_at.desc', limit: '500' }).catch(() => []),
  ]);
  const byId = new Map((vehRows || []).map((v) => [v.id, v]));
  const latestByVehicle = new Map();
  for (const p of pubRows || []) if (!latestByVehicle.has(p.vehicle_id)) latestByVehicle.set(p.vehicle_id, p);
  let pushes = 0;
  let lastError = null;
  for (const id of ids) {
    if (pushes >= 7) break;
    const v = byId.get(id);
    if (!v) continue;
    out.checked++;
    const media = mediaMap.get(id) || [];
    const latest = latestByVehicle.get(id) || null;
    /* unchanged check without spending subrequests */
    if (!force && latest && latest.status === 'sent') {
      const h = await coreHash(v, media);
      if (latest.payload_hash === h) { out.unchanged++; continue; }
    }
    const r = await publishVehicle(env, id, {
      force, settings: s, secret, vehicleRow: v, media, latestPub: latest,
      log: false, touchSettings: false,
    }).catch((e) => ({ ok: false, error: String(e.message || e) }));
    if (r.published) { pushes++; out.published++; }
    else if (r.skipped === 'unchanged') out.unchanged++;
    else if (r.skipped) { /* in-flight */ }
    else { out.failed++; lastError = r.error || null; if (r.error) out.errors.push({ vehicleId: id, error: String(r.error).slice(0, 160) }); }
  }
  await rest.update(env, 'news_settings', { id: 1 }, { last_run_at: nowIso(), last_error: lastError, updated_at: nowIso() }, true).catch(() => {});
  return out;
}

export async function getStatus(env) {
  const s = await getSettings(env).catch(() => null);
  const conn = await getConnectionStatus(env).catch(() => ({ configured: false, baseUrl: WF_DEFAULT_BASE, migrationReady: false }));
  const pubs = await rest.get(env, 'news_publications', { select: 'vehicle_id,status,wf_status', order: 'created_at.desc', limit: '500' }).catch(() => []);
  const latestByVehicle = new Map();
  for (const p of pubs || []) if (!latestByVehicle.has(p.vehicle_id)) latestByVehicle.set(p.vehicle_id, p);
  let sent = 0, failed = 0;
  for (const p of latestByVehicle.values()) {
    if (p.status === 'sent') sent++;
    else if (p.status === 'failed' && !sent) failed++;
  }
  return {
    ok: true,
    settings: getPublicSettings(s),
    connection: conn,
    counts: { vehiclesWithArticles: sent, failedLatest: failed },
    migrationReady: !!s,
  };
}

export async function history(env, limit = 50) {
  const rows = await rest.get(env, 'news_publications', {
    select: '*', order: 'created_at.desc', limit: String(Math.max(1, Math.min(200, limit || 50))),
  }).catch(() => []);
  return (rows || []).map((p) => ({
    id: p.id, vehicleId: p.vehicle_id, slug: p.slug, title: p.article_title || '',
    articleUrl: p.article_url || '', articleSlug: p.article_slug || '',
    wfStatus: p.wf_status || '', status: p.status, attempts: p.attempts || 0,
    error: p.error_message || '', updatedAt: p.updated_at || p.created_at || '',
  }));
}

const newsAutomation = {
  getSettings, getPublicSettings, saveSettings, getSecrets, setSecret, getConnectionStatus,
  generateArticle, buildTemplateArticle, publishVehicle, syncVehicle, notifyDeleted, notifyYoutubePublished, tick, getStatus, history,
};
export default newsAutomation;
