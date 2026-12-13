/* =================================================================
   YouTube Marketing Automation -------- server-side engine.
   Used by the Pages worker ([[path]].js routes and /api/internal/
   youtube/tick). AI is optional: metadata is built from real vehicle
   data with professional templates only -------- nothing is invented.
   YouTube's official Data API v3 is required; credentials live in the
   server-only ai_secrets table (refresh token) and Google Cloud
   (client id/secret). No token is ever sent to the browser.
   ================================================================= */
import L from './api-lib.js';
import { BRAND, getBrandingSettings, saveBrandingSettings, detectFormat, probeVideoUrl } from './branding.js';
const rest = L.rest;
const err = L.err;
const logActivity = L.logActivity;

const GAPI = 'https://www.googleapis.com';
export const YT_SCOPES = [
  'https://www.googleapis.com/auth/youtube.upload',
  'https://www.googleapis.com/auth/youtube.readonly',
  /* comment posting (first comment with the website link) + audience analytics */
  'https://www.googleapis.com/auth/youtube.force-ssl',
  'https://www.googleapis.com/auth/yt-analytics.readonly',
].join(' ');

export const SITE_URL = 'https://dmmotorgroup.com';
/* International target markets every upload is optimized for (relevant
 * buyer-search phrases, never unrelated stuffing). */
export const TARGET_MARKETS = [
  'United States', 'New York', 'Los Angeles', 'Miami', 'Houston', 'Dallas', 'Atlanta', 'Chicago', 'Washington DC', 'San Francisco', 'Las Vegas',
  'United Kingdom', 'London', 'Germany', 'France', 'Switzerland', 'Netherlands', 'Belgium', 'Italy', 'Spain', 'Sweden', 'Norway',
  'Singapore', 'Japan', 'South Korea', 'Saudi Arabia', 'Hong Kong', 'Australia', 'Canada',
];

const nowIso = () => new Date().toISOString();
const scopeErr = (code, message, extra) => Object.assign(err(503, message), { code, ...(extra || {}) });
const need = (v, name) => { if (!v) throw err(503, `${name} is not configured yet.`); return v; };

/* ------------------------------------------------------------------ settings */
export async function getSettings(env) {
  const rows = await rest.get(env, 'youtube_settings', { id: 'eq.1', select: '*' }).catch(() => []);
  return (rows && rows[0]) || null;
}
export async function getPublicSettings(env) {
  const s = await getSettings(env);
  if (!s) return null;
  const { last_error, ...rest } = s; /* internal error details stay staff-side */
  return {
    enabled: !!s.enabled, paused: !!s.paused,
    publishHour: s.publish_hour, publishMinute: s.publish_minute,
    timezone: s.timezone, videosPerDay: s.videos_per_day, frequencyDays: s.frequency_days,
    selectionMode: s.selection_mode, autoSelection: !!s.auto_selection, autoThumbnail: !!s.auto_thumbnail,
    privacyStatus: s.privacy_status, categoryId: s.category_id, tags: s.tags || [],
    lastRunAt: s.last_run_at, lastError: s.last_error || null,
  };
}
export async function saveSettings(env, patch) {
  const allowed = {
    enabled: (v) => !!v,
    paused: (v) => !!v,
    publish_hour: (v) => mathInt(v, 0, 23),
    publish_minute: (v) => mathInt(v, 0, 59),
    timezone: (v) => String(v || 'America/Chicago').slice(0, 64),
    videos_per_day: (v) => mathInt(v, 1, 4),
    frequency_days: (v) => mathInt(v, 1, 3650),
    selection_mode: (v) => (['auto', 'manual'].includes(v) ? v : 'auto'),
    auto_selection: (v) => !!v,
    auto_thumbnail: (v) => !!v,
    privacy_status: (v) => (['private', 'unlisted', 'public'].includes(v) ? v : 'private'),
    category_id: (v) => String(v || '2').slice(0, 8),
    tags: (v) => (Array.isArray(v) ? v.slice(0, 15).map((t) => String(t).slice(0, 40).trim()).filter(Boolean) : []),
  };
  const out = {};
  for (const [k, clean] of Object.entries(allowed)) {
    if (patch[k] !== undefined) { const v = clean(patch[k]); if (v !== null) out[k] = v; }
  }
  out.updated_at = nowIso();
  await rest.update(env, 'youtube_settings', { id: 1 }, out, true);
  return getSettings(env);
}
const mathInt = (v, lo, hi) => {
  const n = Math.round(Number(v));
  if (!Number.isFinite(n)) return lo;
  return Math.min(hi, Math.max(lo, n));
};

/* ------------------------------------------------------------------ secrets (ai_secrets, service-role only) */
const secretKeys = ['google_client_id', 'google_client_secret', 'youtube_refresh_token', 'youtube_channel_id', 'youtube_channel_title', 'youtube_oauth_state', 'branding_agent_url', 'branding_agent_secret'];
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
export async function deleteSecret(env, key) {
  if (!secretKeys.includes(key)) return;
  await rest.del(env, 'ai_secrets', { key });
}

/* ------------------------------------------------------------------ OAuth 2.0 (authorization code) */
export function buildAuthUrl(env, clientId, state, requestUrl) {
  const params = new URLSearchParams({
    client_id: clientId,
    redirect_uri: redirectUri(env, requestUrl),
    response_type: 'code',
    scope: YT_SCOPES,
    access_type: 'offline',
    prompt: 'consent', /* guarantees a refresh token on every (re)connect */
    state,
  });
  return `${GAPI.replace('www.googleapis.com', 'accounts.google.com')}/o/oauth2/v2/auth?${params.toString()}`;
}
/* The redirect URI sent to Google and the one exchanged at the callback
 * MUST be byte-identical. Deriving it from the actual request origin (when
 * it is our own domain) guarantees that; env values are only a fallback. */
export const redirectUri = (env, requestUrl) => {
  try {
    if (requestUrl) {
      const u = new URL(requestUrl);
      if (/(^|\.)dmmotorgroup\.com$/i.test(u.hostname)) return `${u.origin}/api/youtube/callback`;
    }
  } catch {}
  return `${env.SITE_ORIGIN || env.PUBLIC_ORIGIN || 'https://dmmotorgroup.com'}/api/youtube/callback`;
};

async function oauthTokenRequest(env, clientId, clientSecret, params) {
  const r = await fetch(`${GAPI.replace('www.googleapis.com', 'oauth2.googleapis.com')}/token`, {
    method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ ...params, client_id: clientId, client_secret: clientSecret }).toString(),
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw err(400, `Google OAuth token exchange failed: ${String(j.error_description || j.error || r.status).slice(0, 240)}`);
  return j;
}

/** Exchange the callback authorization code for tokens; store refresh token + channel identity. */
export async function handleOAuthCallback(env, code, requestUrl) {
  const secrets = await getSecrets(env);
  const clientId = secrets.google_client_id || env.GOOGLE_CLIENT_ID || '';
  const clientSecret = secrets.google_client_secret || env.GOOGLE_CLIENT_SECRET || '';
  need(clientId, 'Google client id'); need(clientSecret, 'Google client secret');
  const tokens = await oauthTokenRequest(env, clientId, clientSecret, {
    code, grant_type: 'authorization_code', redirect_uri: redirectUri(env, requestUrl),
  });
  if (!tokens.refresh_token) {
    throw err(400, 'Google did not return a refresh token. Disconnect the channel and connect again (the consent screen must include offline access).');
  }
  await setSecret(env, 'youtube_refresh_token', tokens.refresh_token);
  /* channel identity for the admin panel (readonly scope) */
  const info = await channelsList(env, tokens.access_token).catch(() => null);
  if (info && info.items && info.items[0]) {
    await setSecret(env, 'youtube_channel_id', info.items[0].id || '');
    await setSecret(env, 'youtube_channel_title', (info.items[0].snippet && info.items[0].snippet.title) || '');
  }
  await logActivity(env, 'system', 'youtube_connected', `channel connected: ${(info && info.items && info.items[0] && info.items[0].snippet && info.items[0].snippet.title) || 'unknown'}`).catch(() => {});
  return { channelTitle: (info && info.items && info.items[0] && info.items[0].snippet && info.items[0].snippet.title) || '' };
}

/** Fresh access token from the stored refresh token. Throws reconnect-required on invalid_grant. */
export async function getAccessToken(env) {
  const secrets = await getSecrets(env);
  const clientId = secrets.google_client_id || env.GOOGLE_CLIENT_ID || '';
  const clientSecret = secrets.google_client_secret || env.GOOGLE_CLIENT_SECRET || '';
  const refresh = secrets.youtube_refresh_token;
  if (!refresh) throw scopeErr('NOT_CONNECTED', 'The YouTube channel is not connected yet. Use Admin -------- YouTube Automation -------- Connect YouTube Channel.');
  need(clientId, 'Google client id'); need(clientSecret, 'Google client secret');
  try {
    const j = await oauthTokenRequest(env, clientId, clientSecret, { grant_type: 'refresh_token', refresh_token: refresh });
    return j.access_token;
  } catch (e) {
    const msg = String(e.message || e);
    if (/invalid_grant|unauthorized|revoked/i.test(msg)) {
      throw scopeErr('NOT_CONNECTED', 'The YouTube connection has expired or been revoked. Please reconnect the channel in Admin -------- YouTube Automation.');
    }
    throw e;
  }
}

async function channelsList(env, accessToken) {
  const r = await fetch(`${GAPI}/youtube/v3/channels?part=snippet&mine=true`, {
    headers: { authorization: `Bearer ${accessToken}` },
  });
  return r.json().catch(() => null);
}

/** Public status for the admin dashboard (never includes tokens). */
export async function getConnectionStatus(env) {
  const secrets = await getSecrets(env);
  const clientId = secrets.google_client_id || env.GOOGLE_CLIENT_ID || '';
  const hasRefresh = !!secrets.youtube_refresh_token;
  const configured = !!(clientId && (secrets.google_client_secret || env.GOOGLE_CLIENT_SECRET || ''));
  return {
    connected: hasRefresh && configured,
    channelTitle: secrets.youtube_channel_title || '',
    channelId: secrets.youtube_channel_id || '',
    clientConfigured: !!clientId,
  };
}

/* ------------------------------------------------------------------ vehicle selection */
export async function eligibleVehicles(env, frequencyDays = 30, limit = 100) {
  const vehicles = await rest.get(env, 'vehicles', {
    select: 'id,slug,brand,model,year,price,currency,mileage,engine,transmission,fuel,body_type,exterior_color,interior_color,condition,location,category,status,is_featured,cover,updated_at',
    status: 'eq.published', order: 'updated_at.asc', limit: String(limit),
  }).catch(() => []);
  if (!vehicles || !vehicles.length) return [];
  const ids = vehicles.map((v) => v.id);
  const [vids, pubs] = await Promise.all([
    rest.get(env, 'media', { vehicle_id: `in.(${ids.join(',')})`, type: 'eq.video', select: 'id,vehicle_id,url,caption', order: 'position.asc,id.asc' }).catch(() => []),
    rest.get(env, 'youtube_publications', { vehicle_id: `in.(${ids.join(',')})`, select: 'vehicle_id,status,published_at,created_at', order: 'created_at.desc' }).catch(() => []),
  ]);
  const byVehicle = new Map(); for (const m of vids || []) { if (!byVehicle.has(m.vehicle_id)) byVehicle.set(m.vehicle_id, []); byVehicle.get(m.vehicle_id).push(m); }
  const recent = new Map(); const inflight = new Set();
  const cutoff = Date.now() - Math.max(1, frequencyDays) * 86400e3;
  for (const p of pubs || []) {
    if (p.status === 'queued' || p.status === 'uploading') inflight.add(p.vehicle_id);
    if (p.status === 'published' && p.published_at && Date.parse(p.published_at) > cutoff) recent.set(p.vehicle_id, true);
  }
  return vehicles
    .filter((v) => byVehicle.has(v.id) && !recent.has(v.id) && !inflight.has(v.id))
    .map((v) => ({ ...v, videos: byVehicle.get(v.id) }))
    .sort((a, b) => {
      const la = lastPub(a.id, pubs || []), lb = lastPub(b.id, pubs || []);
      if (la !== lb) return la - lb; /* least recently promoted first */
      if (!!b.is_featured !== !!a.is_featured) return b.is_featured ? 1 : -1;
      return String(a.updated_at || '').localeCompare(String(b.updated_at || ''));
    });
}
const lastPub = (id, pubs) => {
  let t = 0;
  for (const p of pubs) if (p.vehicle_id === id && p.status === 'published' && p.published_at) t = Math.max(t, Date.parse(p.published_at) || 0);
  return t;
};

/* ------------------------------------------------------------------ metadata (templates, no invention) */
const fmtKm = (v) => (v ? Number(v).toLocaleString() + ' km' : 'mileage on request');
export function buildMetadata(v, baseUrl, settings, opts = {}) {
  const branding = opts.branding || null;
  const slogan = (branding && branding.slogan) || BRAND.slogan;
  const cta = (branding && branding.cta) || BRAND.cta;
  const name = [v.brand, v.model, v.year].filter(Boolean).join(' ');
  const baseTitle = `${name} for sale in USA | DM Motor Group`;
  const isShorts = !!(opts.formatInfo && opts.formatInfo.isShorts);
  const title = isShorts
    ? (baseTitle.length + 8 <= 100 ? `${baseTitle} #Shorts` : `${baseTitle.slice(0, 91).trimEnd()} #Shorts`)
    : baseTitle.slice(0, 100);
  const site = String(baseUrl || SITE_URL).replace(/\/$/, '');
  const listing = `${site}/vehicles/${v.slug}?utm_source=youtube&utm_medium=video&utm_campaign=${encodeURIComponent(v.slug || '')}`;
  const priceLine = Number(v.price) > 0
    ? `Price: ${v.currency} ${Number(v.price).toLocaleString()} — final drive-away figure confirmed in writing before any payment.`
    : 'Price on request — our purchasing desk answers enquiries within one business day.';
  const specLines = [
    v.year ? `Year ${v.year}` : null,
    v.mileage ? `Mileage: ${fmtKm(v.mileage)}` : null,
    v.engine ? `Engine: ${v.engine}` : null,
    v.transmission ? `Transmission: ${v.transmission}` : null,
    v.fuel ? `Fuel: ${v.fuel}` : null,
    v.body_type ? `Body: ${v.body_type}` : null,
    v.condition ? `Condition: ${v.condition}` : null,
    v.exterior_color ? `Exterior: ${v.exterior_color}` : null,
    v.interior_color ? `Interior: ${v.interior_color}` : null,
    v.location ? `Location: ${v.location}` : null,
  ].filter(Boolean).join('\n');
  const hashtags = ['#DMMotorGroup', '#' + String(v.brand || '').replace(/[^A-Za-z0-9]/g, ''), '#' + String(v.model || '').replace(/[^A-Za-z0-9]/g, ''), v.year ? `#${v.year}Car` : null, '#CarsForSale', '#LuxuryCars', '#VehiclePresentation', '#InternationalShipping'].filter(Boolean).join(' ');
  const desc = [
    SITE_URL,
    '',
    slogan,
    cta,
    BRAND.promo,
    BRAND.bigPromo,
    '',
    ...BRAND.promoBlock.split('\n'),
    '',
    'Looking for your next luxury vehicle? Explore our collection and discover available vehicles at https://dmmotorgroup.com',
    '',
    `${name} — presented by DM Motor Group, a United States automobile dealership. Watch the full walkaround presentation of this exact vehicle, then view complete specifications, pricing and availability on our website.`,
    '',
    'View full details, specifications, price and availability:',
    listing,
    '',
    specLines,
    '',
    priceLine,
    '',
    'We welcome buyers across the United States — including New York, Los Angeles, Miami, Houston, Dallas, Atlanta, Chicago, Washington DC, San Francisco and Las Vegas — and from international markets including the United Kingdom, Europe, Singapore, Japan, South Korea, Saudi Arabia, Hong Kong, Australia and Canada. International shipping and export documentation can be arranged; transport cost, carrier and timing are confirmed in writing before dispatch.',
    '',
    `Browse the full collection: ${SITE_URL}/showroom`,
    `Contact DM Motor Group: ${SITE_URL}/vehicles/${v.slug}`,
    '',
    hashtags,
  ].join('\n');
  const tags = [...new Set([
    v.brand, v.model, `${v.brand} ${v.model} for sale`, v.year ? `${v.year} ${v.brand} ${v.model}` : null,
    `${v.brand} for sale USA`, `luxury ${v.body_type || 'cars'} for sale`, 'cars for sale in USA', 'buy cars from USA dealer',
    'international car shipping', 'export cars from USA', 'DM Motor Group', 'dmmotorgroup.com',
    'New York', 'Los Angeles', 'Miami', 'Houston', 'Dallas', 'Atlanta', 'London', 'Singapore',
    ...((settings && settings.tags) || []),
  ].filter(Boolean).map((t) => String(t).trim()).filter(Boolean))].slice(0, 24);
  return { title, description: desc, tags, listing };
}

/* Pre-publish quality gate: the website link MUST be present (auto-fixed by
 * the caller if not), title/description/tags must be complete. */
export function verifyMetadata(meta, branding) {
  const slogan = (branding && branding.slogan) || BRAND.slogan;
  const cta = (branding && branding.cta) || BRAND.cta;
  const issues = [];
  if (!meta || !String(meta.title || '').trim()) issues.push('missing title');
  if (String(meta.title || '').length > 100) issues.push('title too long');
  if (!String(meta.description || '').includes(SITE_URL)) issues.push('website link missing');
  if (!String(meta.description || '').includes(slogan)) issues.push('slogan missing');
  if (!String(meta.description || '').includes(cta)) issues.push('call to action missing');
  if (!Array.isArray(meta.tags) || meta.tags.length < 5) issues.push('too few tags');
  return { ok: issues.length === 0, issues };
}
export function fixMetadata(meta, branding) {
  const slogan = (branding && branding.slogan) || BRAND.slogan;
  const cta = (branding && branding.cta) || BRAND.cta;
  const m = { ...meta };
  const desc = String(m.description || '');
  const missing = [];
  if (!desc.includes(SITE_URL)) missing.push(SITE_URL);
  if (!desc.includes(slogan)) missing.push(slogan);
  if (!desc.includes(cta)) missing.push(cta);
  if (missing.length) {
    m.description = `${missing.join('\n')}\n\nLooking for your next luxury vehicle? Explore our collection and discover available vehicles at ${SITE_URL}\n\n${desc}`;
  }
  return m;
}

/* First (top) comment carrying the website link — posted automatically when
 * the token scope allows it; pinning itself is a YouTube Studio action. */
export async function postFirstComment(env, youtubeVideoId, text) {
  const accessToken = await getAccessToken(env);
  const r = await fetch(`${GAPI}/youtube/v3/commentThreads?part=snippet`, {
    method: 'POST',
    headers: { authorization: `Bearer ${accessToken}`, 'content-type': 'application/json' },
    body: JSON.stringify({ snippet: { videoId: youtubeVideoId, topLevelComment: { snippet: { textOriginal: String(text || '').slice(0, 900) } } } }),
  });
  if (!r.ok) {
    const t = await r.text().catch(() => '');
    return { posted: false, reason: `comment rejected (HTTP ${r.status})${r.status === 401 || r.status === 403 ? ' — reconnect with comment permission' : ''}: ${t.slice(0, 140)}` };
  }
  return { posted: true };
}

/* Views by country (YouTube Analytics, needs yt-analytics scope on the token). */
export async function analyticsByCountry(env) {
  const accessToken = await getAccessToken(env);
  const end = new Date(); const start = new Date(Date.now() - 28 * 86400e3);
  const fmt = (d) => d.toISOString().slice(0, 10);
  const qs = new URLSearchParams({
    ids: 'channel==MINE', startDate: fmt(start), endDate: fmt(end),
    metrics: 'views', dimensions: 'country', sort: '-views', maxResults: '15',
  });
  const r = await fetch(`${GAPI.replace('www.googleapis.com', 'youtubeanalytics.googleapis.com')}/v2/reports?${qs.toString()}`, {
    headers: { authorization: `Bearer ${accessToken}` },
  });
  if (!r.ok) {
    const t = await r.text().catch(() => '');
    return { enabled: false, reason: /insufficient|permission|403|401/i.test(t + r.status) ? 'Reconnect YouTube with Analytics permission to see views by country.' : `Analytics request failed (HTTP ${r.status}).` };
  }
  const j = await r.json().catch(() => ({}));
  const rows = ((j.rows || [])).map((r) => ({ country: String(r[0] || ''), views: Number(r[1] || 0) }));
  return { enabled: true, rows, totals: { views: rows.reduce((a, r) => a + r.views, 0) } };
}

/* ------------------------------------------------------------------ automatic branding (renderer agent) */
async function getBrandingConfig(env) {
  const secrets = await getSecrets(env).catch(() => ({}));
  const agentUrl = String(secrets.branding_agent_url || env.BRANDING_AGENT_URL || '').replace(/\/+$/, '');
  const agentSecret = String(secrets.branding_agent_secret || env.BRANDING_AGENT_SECRET || '');
  return { agentUrl, agentSecret, configured: !!(agentUrl && agentSecret) };
}
export async function getBrandingStatus(env) {
  const [bs, cfg] = await Promise.all([getBrandingSettings(env), getBrandingConfig(env)]);
  let agentHost = '';
  try { agentHost = cfg.agentUrl ? new URL(cfg.agentUrl).host : ''; } catch { agentHost = ''; }
  return { ...bs, agentConfigured: cfg.configured, agentHost };
}
export async function saveBranding(env, patch = {}) {
  const out = await saveBrandingSettings(env, {
    enabled: patch.enabled, slogan: patch.slogan, cta: patch.cta,
    watermark: patch.watermark, introSeconds: patch.introSeconds, outroSeconds: patch.outroSeconds,
  });
  const agentUrl = String(patch.agentUrl || '').trim().replace(/\s+/g, '');
  if (agentUrl) {
    try { const u = new URL(agentUrl); if (!/^https?:$/.test(u.protocol)) throw new Error('bad protocol'); }
    catch { throw err(400, 'Branding agent URL must be a valid http(s) URL, e.g. http://192.168.1.50:8787'); }
    await setSecret(env, 'branding_agent_url', agentUrl.slice(0, 300));
  }
  const agentSecret = String(patch.agentSecret || '').replace(/\s+/g, '');
  if (agentSecret) await setSecret(env, 'branding_agent_secret', agentSecret.slice(0, 300));
  return getBrandingStatus(env);
}
export async function pingBrandingAgent(env) {
  const cfg = await getBrandingConfig(env);
  if (!cfg.configured) return { reachable: false, configured: false, reason: 'Branding renderer is not configured yet (Admin → YouTube Automation → Video branding).' };
  try {
    const r = await fetch(`${cfg.agentUrl}/health`, { headers: { authorization: `Bearer ${cfg.agentSecret}` }, signal: AbortSignal.timeout(6000) });
    const j = await r.json().catch(() => ({}));
    return { reachable: !!r.ok && j.ok !== false, configured: true, ffmpeg: !!j.ffmpeg, storage: !!j.storage, reason: r.ok ? '' : `agent answered HTTP ${r.status}` };
  } catch (e) {
    return { reachable: false, configured: true, reason: `Could not reach the branding agent at ${cfg.agentUrl} (${String(e && e.message || e).slice(0, 120)}). Make sure it is running and reachable from the internet.` };
  }
}
async function agentFetch(cfg, path, init = {}) {
  const r = await fetch(`${cfg.agentUrl}${path}`, {
    ...init,
    headers: { authorization: `Bearer ${cfg.agentSecret}`, 'x-branding-secret': cfg.agentSecret, 'content-type': 'application/json', ...(init.headers || {}) },
    signal: AbortSignal.timeout(init.timeoutMs || 30000),
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw err(502, `Branding agent ${path} failed (HTTP ${r.status}): ${String(j.error || '').slice(0, 200)}`);
  return j;
}
/**
 * Render (or reuse) the branded copy of a source video. When branding is
 * enabled this NEVER falls back to the raw file: publishing is refused
 * until a branded copy exists (see publishOne). Returns
 * { video, branded, formatInfo, branding }.
 */
export async function prepareBrandedVideo(env, vehicle, sourceVideo) {
  const bs = await getBrandingSettings(env);
  if (!bs.enabled) return { video: sourceVideo, branded: false, formatInfo: null, branding: bs };
  /* reuse an existing branded copy of this exact source video */
  const existing = await rest.get(env, 'media', {
    vehicle_id: `eq.${vehicle.id}`, type: 'eq.video',
    caption: `like.branded-from-${sourceVideo.id}%`, select: '*', order: 'created_at.desc', limit: '1',
  }).catch(() => []);
  if (existing && existing[0]) {
    const cap = String(existing[0].caption || '');
    const fm = cap.match(/\|(shorts|standard)/);
    const dm = cap.match(/\|(\d+x\d+)/);
    const [bw, bh] = dm ? dm[1].split('x').map(Number) : [0, 0];
    const formatInfo = { format: fm ? fm[1] : 'standard', isShorts: fm ? fm[1] === 'shorts' : false, width: bw || 0, height: bh || 0, durationSec: 0 };
    return { video: existing[0], branded: true, formatInfo, branding: bs };
  }
  const cfg = await getBrandingConfig(env);
  if (!cfg.configured) {
    throw err(503, 'Automatic branding is enabled but the branding renderer is not configured yet (Admin → YouTube Automation → Video branding). The raw video was NOT published.');
  }
  const started = await agentFetch(cfg, '/brand', {
    method: 'POST',
    body: JSON.stringify({
      sourceUrl: sourceVideo.url, vehicleId: vehicle.id, slug: vehicle.slug,
      vehicleLabel: [vehicle.brand, vehicle.model, vehicle.year].filter(Boolean).join(' '),
      brand: { slogan: bs.slogan, cta: bs.cta, introSeconds: bs.introSeconds, outroSeconds: bs.outroSeconds, watermark: bs.watermark },
    }),
  });
  const jobId = started.jobId;
  if (!jobId) throw err(502, 'Branding agent did not return a job id.');
  const deadline = Date.now() + 20 * 60e3;
  let last = null;
  while (Date.now() < deadline) {
    await new Promise((r) => setTimeout(r, 8000));
    last = await agentFetch(cfg, `/jobs/${encodeURIComponent(jobId)}`, { method: 'GET' }).catch((e) => { last = { status: 'poll-error', error: String(e.message || e) }; return last; });
    if (last.status === 'done') break;
    if (last.status === 'failed') throw err(502, `Branding render failed: ${String(last.error || 'unknown error').slice(0, 300)}`);
  }
  if (!last || last.status !== 'done') throw err(504, 'Branding render timed out after 20 minutes. The raw video was NOT published — fix the renderer agent and retry.');
  const result = last.result || {};
  if (!result.url) throw err(502, 'Branding agent finished without a file URL.');
  const posRows = await rest.get(env, 'media', { vehicle_id: `eq.${vehicle.id}`, select: 'position', order: 'position.desc', limit: '1' }).catch(() => []);
  let row = await rest.insert(env, 'media', {
    vehicle_id: vehicle.id, type: 'video', url: result.url,
    thumb_url: sourceVideo.thumb_url || '',
    caption: `branded-from-${sourceVideo.id}|${result.format || 'standard'}|${result.width || 0}x${result.height || 0}`.slice(0, 300),
    /* category stays 'video' (media_category_check has no 'branded' value);
     * branded copies are identified by the branded-from-<id> caption tag */
    category: 'video', position: posRows && posRows[0] ? Number(posRows[0].position || 0) + 1 : 900,
  });
  if (Array.isArray(row)) row = row[0];
  await logActivity(env, 'system', 'youtube_branded', `#${vehicle.id} ${vehicle.brand || ''} ${vehicle.model || ''} -------- format=${result.format || 'standard'} ${result.width || ''}x${result.height || ''}`).catch(() => {});
  return {
    video: row, branded: true, branding: bs,
    formatInfo: { format: result.format || 'standard', isShorts: result.format === 'shorts', width: result.width || 0, height: result.height || 0, durationSec: result.durationSec || 0 },
  };
}

/* ------------------------------------------------------------------ resumable upload (chunked + resumable) */
const CHUNK = 8 * 1024 * 1024;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function ytFetch(path, accessToken, init = {}) {
  const r = await fetch(`${GAPI}/upload/youtube/v3/${path}`, {
    ...init,
    headers: { authorization: `Bearer ${accessToken}`, ...(init.headers || {}) },
  });
  return r;
}

/** Start (or reuse) a resumable session for `pub`. Returns { sessionUrl }. */
async function ensureSession(env, accessToken, pub, meta, videoUrl, totalBytes, contentType) {
  if (pub.upload_session && pub.upload_session_expires && Date.parse(pub.upload_session_expires) > Date.now()) {
    return pub.upload_session;
  }
  const r = await ytFetch('videos?uploadType=resumable&part=snippet,status', accessToken, {
    method: 'POST',
    headers: {
      'content-type': 'application/json; charset=UTF-8',
      'x-upload-content-length': String(totalBytes),
      'x-upload-content-type': contentType,
    },
    body: JSON.stringify({
      snippet: { title: meta.title, description: meta.description, tags: meta.tags, categoryId: (pub.category_id || pub.categoryId || '2'), defaultLanguage: 'en', defaultAudioLanguage: 'en' },
      status: { privacyStatus: pub.privacy_status || 'private', selfDeclaredMadeForKids: false },
    }),
  });
  if (r.status !== 200) {
    const t = await r.text().catch(() => '');
    throw err(502, `YouTube did not open an upload session (HTTP ${r.status}): ${t.slice(0, 240)}`);
  }
  const session = r.headers.get('location');
  if (!session) throw err(502, 'YouTube did not return an upload session URL.');
  await rest.update(env, 'youtube_publications', { id: pub.id }, {
    upload_session: session, upload_session_expires: new Date(Date.now() + 6 * 3600e3).toISOString(),
    upload_offset: 0, status: 'uploading', updated_at: nowIso(),
  }, true);
  pub.upload_session = session; pub.upload_offset = 0;
  return session;
}

/** Ask YouTube where the upload cursor is (resume support). */
async function queryOffset(pub, totalBytes, accessToken) {
  const r = await fetch(pub.upload_session, {
    method: 'PUT', headers: { 'content-length': '0', 'content-range': `bytes */${totalBytes}` },
  });
  if (r.status === 308) {
    const range = r.headers.get('range');
    const end = range ? +range.split('-')[1] : -1;
    return Number.isFinite(end) ? end + 1 : 0;
  }
  if (r.status === 404) { const e = new Error('The YouTube upload session expired. Restarting the upload.'); e.code = 'SESSION_EXPIRED'; throw e; }
  const j = await r.json().catch(() => ({}));
  if (r.ok || r.status === 200 || r.status === 201) { const v = j.id || j.videoId; if (v) return { done: true, videoId: v }; }
  throw err(502, `YouTube resume query failed (HTTP ${r.status}).`);
}

/** Upload one chunk; returns YouTube's confirmed offset. */
async function uploadChunk(env, pub, accessToken, totalBytes, buffer, start, end) {
  const r = await fetch(pub.upload_session, {
    method: 'PUT',
    headers: { 'content-length': String(end - start + 1), 'content-range': `bytes ${start}-${end}/${totalBytes}` },
    body: buffer,
  });
  if (r.status === 308) {
    const range = r.headers.get('range');
    const sendEnd = range ? +range.split('-')[1] : end;
    const next = Number.isFinite(sendEnd) ? sendEnd + 1 : end + 1;
    await rest.update(env, 'youtube_publications', { id: pub.id }, { upload_offset: next, updated_at: nowIso() }, true);
    return next;
  }
  if (r.status === 200 || r.status === 201) {
    const j = await r.json().catch(() => ({}));
    const videoId = j.id || j.videoId;
    if (!videoId) throw err(502, 'YouTube accepted the upload but did not return a video id.');
    return { done: true, videoId };
  }
  if (r.status === 404) { const e = new Error('The YouTube upload session expired. Restarting the upload.'); e.code = 'SESSION_EXPIRED'; throw e; }
  const t = await r.text().catch(() => '');
  throw err(502, `YouTube chunk upload failed (HTTP ${r.status}): ${t.slice(0, 240)}`);
}

/** Upload the video for a claimed publication row, with resume support. */
async function uploadVideo(env, pub, videoUrl, sizeBytes, meta) {
  if (!sizeBytes || sizeBytes <= 0) throw err(502, 'The video file size could not be determined, so the upload was not started.');
  const accessToken = await getAccessToken(env);
  const contentType = 'video/mp4';
  let session = await ensureSession(env, accessToken, pub, meta, videoUrl, sizeBytes, contentType);
  let offset = pub.upload_offset || 0;
  /* ask YouTube for the real cursor first (handles partial previous runs) */
  try {
    const q = await queryOffset(pub, sizeBytes, accessToken);
    if (q && q.done) return q.videoId;
    if (typeof q === 'number') offset = Math.max(offset, q);
  } catch (e) {
    if (e.code === 'SESSION_EXPIRED') { session = null; offset = 0; pub.upload_session = null; }
    else throw e;
  }
  if (!session) { pub.upload_session = null; session = await ensureSession(env, accessToken, pub, meta, videoUrl, sizeBytes, contentType); offset = 0; }
  let pos = offset;
  while (pos < sizeBytes) {
    const end = Math.min(pos + CHUNK - 1, sizeBytes - 1);
    const r = await fetch(videoUrl, { headers: { Range: `bytes=${pos}-${end}` } });
    if (r.status !== 206 && r.status !== 200) throw err(502, `The video file could not be fetched from storage (HTTP ${r.status}).`);
    const buf = await r.arrayBuffer();
    const res = await uploadChunk(env, pub, accessToken, sizeBytes, buf, pos, end, meta);
    if (res && res.done) return res.videoId;
    pos = res;
  }
  /* the final chunk returns { done } -------- unreachable if YouTube answers 308 with
   * zero bytes left; query once to be safe */
  const q = await queryOffset(pub, sizeBytes, accessToken);
  if (q && q.done) return q.videoId;
  throw err(502, 'The upload did not finish -------- YouTube still reports pending bytes.');
}

/** Set the thumbnail from the vehicle's stored frames (skipped if none).
 * `mediaId` is OUR media row (to find the vehicle); `youtubeVideoId` is the
 * id YouTube assigned — thumbnails/set must target the YouTube id. */
export async function setThumbnailFromFrames(env, mediaId, youtubeVideoId) {
  try {
    const accessToken = await getAccessToken(env);
    const vids = await rest.get(env, 'media', { id: `eq.${mediaId}`, select: 'vehicle_id,thumb_url' }).catch(() => []);
    const thumbUrl = vids && vids[0] && vids[0].thumb_url;
    let url = thumbUrl || '';
    if (!url) {
      const rows = await rest.get(env, 'vehicle_frames', { vehicle_id: `eq.${vids[0] ? vids[0].vehicle_id : 0}`, select: 'url', order: 'position.asc', limit: '1' }).catch(() => []);
      url = (rows && rows[0] && rows[0].url) || '';
    }
    if (!url) return { set: false, reason: 'no stored frames' };
    const img = await fetch(url);
    if (!img.ok) return { set: false, reason: 'frame not reachable' };
    const type = (img.headers.get('content-type') || 'image/jpeg').split(';')[0].trim().toLowerCase();
    const body = await img.arrayBuffer();
    const r = await ytFetch(`thumbnails/set?uploadType=media&videoId=${encodeURIComponent(youtubeVideoId)}`, accessToken, {
      method: 'POST', headers: { 'content-type': /webp/.test(type) ? 'image/webp' : 'image/jpeg' }, body,
    });
    if (!r.ok) return { set: false, reason: `YouTube thumbnail rejected (HTTP ${r.status})` };
    return { set: true };
  } catch (e) {
    return { set: false, reason: String(e && e.message || e).slice(0, 120) };
  }
}

/* ------------------------------------------------------------------ tick (cron entry point) */
const tzParts = (date, timeZone) => {
  const fmt = new Intl.DateTimeFormat('en-GB', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
  const parts = Object.fromEntries(fmt.formatToParts(date).filter((p) => p.type !== 'literal').map((p) => [p.type, p.value]));
  return { dateStr: `${parts.year}-${parts.month}-${parts.day}`, minutes: (+parts.hour) * 60 + (+parts.minute) };
};
export async function tick(env, { force = false } = {}) {
  const s = await getSettings(env);
  if (!s) throw err(503, 'YouTube settings are not ready (migration 00010).');
  if (!s.enabled && !force) return { ok: true, skipped: 'disabled' };
  if (s.paused) return { ok: true, skipped: 'paused' };
  if (!force) {
    const tz = s.timezone || 'America/Chicago';
    const now = new Date();
    const here = tzParts(now, tz);
    const last = s.last_run_at ? tzParts(new Date(s.last_run_at), tz) : null;
    const dueTime = (s.publish_hour || 10) * 60 + (s.publish_minute || 0);
    /* run at/after the configured local time, at most one publication per invocation */
    const ranToday = last && last.dateStr === here.dateStr;
    if (here.minutes < dueTime) return { ok: true, skipped: 'not-due-yet' };
    if (ranToday) {
      /* may still publish more today if videos_per_day > already-published count */
      const since = here.dateStr + 'T00:00:00.000Z';
      const rows = await rest.get(env, 'youtube_publications', { status: 'eq.published', select: 'id', published_at: `gte.${here.dateStr}T00:00:00` }).catch(() => []);
      if ((rows || []).length >= (s.videos_per_day || 1)) return { ok: true, skipped: 'daily-quota-met' };
    }
  }
  const candidates = await eligibleVehicles(env, s.frequency_days || 30, 25);
  if (!candidates.length) {
    await rest.update(env, 'youtube_settings', { id: 1 }, { last_run_at: nowIso(), last_error: null, updated_at: nowIso() }, true);
    return { ok: true, skipped: 'no-eligible-vehicles' };
  }
  const vehicle = candidates[0];
  return publishOne(env, vehicle, { force });
}

/** Claim + upload + record a publication for one eligible vehicle. */
export async function publishOne(env, vehicle, { force = false } = {}) {
  const s = await getSettings(env);
  /* source = the vehicle's own (unbranded) video; a category=branded copy
   * may already exist and is reused by prepareBrandedVideo */
  const sourceVideo = (vehicle.videos || []).find((v) => !String(v.caption || '').startsWith('branded-from-')) || (vehicle.videos || [])[0];
  if (!sourceVideo) throw err(400, 'This vehicle has no video to publish.');
  /* AUTOMATIC BRANDING GATE: render the branded copy first (intro card,
   * watermark, outro card, Shorts/standard format). When branding is
   * enabled and no branded copy can be produced, nothing is uploaded. */
  let prepared;
  try {
    prepared = await prepareBrandedVideo(env, vehicle, sourceVideo);
  } catch (e) {
    const msg = String(e && e.message || e).slice(0, 500);
    await rest.update(env, 'youtube_settings', { id: 1 }, { last_run_at: nowIso(), last_error: msg, updated_at: nowIso() }, true).catch(() => {});
    await logActivity(env, 'system', 'youtube_branding_blocked', `#${vehicle.id} ${vehicle.brand || ''} ${vehicle.model || ''} -------- ${msg}`).catch(() => {});
    return { ok: false, published: false, branding: true, error: msg, vehicleId: vehicle.id };
  }
  const video = prepared.video;
  const formatInfo = prepared.formatInfo || detectFormat(await probeVideoUrl(sourceVideo.url).catch(() => ({})));
  let meta = buildMetadata(vehicle, env.SITE_ORIGIN || env.PUBLIC_ORIGIN || SITE_URL, s, { branding: prepared.branding, formatInfo });
  /* pre-publish quality gate: website link, slogan and CTA are mandatory — auto-fix if absent */
  meta = fixMetadata(meta, prepared.branding);
  const metaCheck = verifyMetadata(meta, prepared.branding);
  if (!metaCheck.ok && metaCheck.issues.some((i) => /website link|slogan|call to action/.test(i))) {
    return { ok: false, published: false, branding: true, error: `Pre-publish check failed: ${metaCheck.issues.join(', ')}. The video was NOT published.`, vehicleId: vehicle.id };
  }
  const sizeBytes = await videoSize(video.url).catch(() => 0);
  /* claim the in-flight slot (unique partial index blocks concurrent runs) */
  let pub;
  try {
    pub = await rest.insert(env, 'youtube_publications', {
      vehicle_id: vehicle.id, video_media_id: video.id, slug: vehicle.slug,
      video_title: meta.title, status: 'queued',
      privacy_status: (s && s.privacy_status) || 'private',
    }, { prefer: 'return=representation' });
    if (Array.isArray(pub)) pub = pub[0];
  } catch (e) {
    const msg = String(e.message || e);
    if (/duplicate key|unique/i.test(msg)) return { ok: true, skipped: 'in-flight' };
    throw e;
  }
  try {
    const videoId = await uploadVideo(env, { ...pub, upload_session: null, upload_offset: 0, category_id: s && s.category_id }, video.url, sizeBytes, { ...meta, category_id: s && s.category_id });
    await rest.update(env, 'youtube_publications', { id: pub.id }, {
      status: 'published', youtube_video_id: videoId, youtube_url: `https://youtu.be/${videoId}`,
      attempts: (pub.attempts || 0) + 1, published_at: nowIso(), updated_at: nowIso(), error_message: null,
    }, true);
    await rest.update(env, 'youtube_settings', { id: 1 }, { last_run_at: nowIso(), last_error: null, updated_at: nowIso() }, true);
    let thumb = null;
    if (s && s.auto_thumbnail !== false) thumb = await setThumbnailFromFrames(env, video.id, videoId).catch(() => null);
    await logActivity(env, 'system', 'youtube_published', `#${vehicle.id} ${vehicle.brand} ${vehicle.model} -------- ${videoId}`).catch(() => {});
    /* first comment with the website link (posts when the token scope allows) */
    const listingPlain = `${SITE_URL}/vehicles/${vehicle.slug}`;
    const bs = prepared.branding || {};
    const comment = await postFirstComment(env, videoId, `Explore this ${vehicle.brand} ${vehicle.model} ${vehicle.year || ''} and our full collection at ${SITE_URL} — full specifications, price and availability: ${listingPlain}\n${bs.slogan || BRAND.slogan} ${bs.cta || BRAND.cta}\n\n${BRAND.promoBlock}`).catch((e) => ({ posted: false, reason: String(e && e.message || e).slice(0, 160) }));
    return { ok: true, published: true, videoId, url: `https://youtu.be/${videoId}`, vehicleId: vehicle.id, thumbnail: thumb, linkVerified: true, commentPosted: !!comment.posted, commentReason: comment.posted ? undefined : comment.reason, branded: !!prepared.branded, format: formatInfo.format };
  } catch (e) {
    const msg = String(e && (e.message || e)).slice(0, 500);
    await rest.update(env, 'youtube_publications', { id: pub.id }, {
      status: 'failed', error_message: msg, attempts: (pub.attempts || 0) + 1, updated_at: nowIso(),
    }, true).catch(() => {});
    await rest.update(env, 'youtube_settings', { id: 1 }, { last_run_at: nowIso(), last_error: msg, updated_at: nowIso() }, true).catch(() => {});
    return { ok: false, published: false, error: msg, vehicleId: vehicle.id, publicationId: pub.id };
  }
}
const videoSize = async (url) => {
  try {
    const r = await fetch(url, { method: 'HEAD' });
    const len = +(r.headers.get('content-length') || 0);
    if (len) return len;
  } catch {}
  /* fallback: a 1-byte range request reveals the total in content-range */
  const r = await fetch(url, { headers: { Range: 'bytes=0-0' } });
  const m = String(r.headers.get('content-range') || '').match(/\/(\d+)$/);
  const len = m ? +m[1] : 0;
  if (!len) throw new Error('size unknown');
  return len;
};

/** Retry a failed publication in place. */
export async function retryPublication(env, id) {
  const rows = await rest.get(env, 'youtube_publications', { id: `eq.${+id || 0}`, select: '*' });
  const p = rows && rows[0];
  if (!p) throw err(404, 'Publication not found.');
  const vrows = await rest.get(env, 'vehicles', { id: `eq.${p.vehicle_id}`, select: '*' });
  const v = vrows && vrows[0];
  if (!v) throw err(404, 'Vehicle not found.');
  const vids = await rest.get(env, 'media', { vehicle_id: `eq.${v.id}`, type: 'eq.video', select: '*', order: 'position.asc,id.asc' });
  const sourceVideo = (vids || []).find((x) => !String(x.caption || '').startsWith('branded-from-')) || (vids && vids[0]);
  if (!sourceVideo) throw err(400, 'This vehicle no longer has a video.');
  const s = await getSettings(env);
  /* retry also goes through the branding gate (reuses the branded copy) */
  const prepared = await prepareBrandedVideo(env, v, sourceVideo);
  const video = prepared.video;
  const formatInfo = prepared.formatInfo || detectFormat(await probeVideoUrl(sourceVideo.url).catch(() => ({})));
  const meta = fixMetadata(buildMetadata(v, env.SITE_ORIGIN || env.PUBLIC_ORIGIN || SITE_URL, s, { branding: prepared.branding, formatInfo }), prepared.branding);
  await rest.update(env, 'youtube_publications', { id: p.id }, { status: 'uploading', error_message: null, updated_at: nowIso() }, true);
  try {
    const sizeBytes = await videoSize(video.url).catch(() => 0);
    const videoId = await uploadVideo(env, { ...p, status: 'uploading', category_id: s && s.category_id }, video.url, sizeBytes, { ...meta, category_id: s && s.category_id });
    await rest.update(env, 'youtube_publications', { id: p.id }, {
      status: 'published', youtube_video_id: videoId, youtube_url: `https://youtu.be/${videoId}`,
      published_at: nowIso(), updated_at: nowIso(), error_message: null,
    }, true);
    return { ok: true, published: true, videoId, url: `https://youtu.be/${videoId}` };
  } catch (e) {
    const msg = String(e && (e.message || e)).slice(0, 500);
    await rest.update(env, 'youtube_publications', { id: p.id }, { status: 'failed', error_message: msg, attempts: (p.attempts || 0) + 1, updated_at: nowIso() }, true).catch(() => {});
    return { ok: false, published: false, error: msg };
  }
}

export default {
  getSettings, getPublicSettings, saveSettings,
  getSecrets, setSecret, deleteSecret,
  buildAuthUrl, redirectUri, handleOAuthCallback, getAccessToken, getConnectionStatus,
  eligibleVehicles, buildMetadata, verifyMetadata, fixMetadata, postFirstComment, analyticsByCountry, TARGET_MARKETS, SITE_URL,
  tick, publishOne, retryPublication, setThumbnailFromFrames,
  getBrandingStatus, saveBranding, pingBrandingAgent, prepareBrandedVideo, BRAND,
};
