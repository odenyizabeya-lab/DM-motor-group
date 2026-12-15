/* =============================================================================
 * DM Motor Group — TikTok automation engine (server-side).
 *
 * Personal-account friendly by design:
 *  - Inbox mode (video.upload scope): uploads land in the creator's TikTok
 *    drafts/inbox ready to post from the app — works today with an
 *    unaudited app, no business account needed.
 *  - Direct mode (video.publish scope): unaudited apps are forced by
 *    TikTok to SELF_ONLY (private) posts to private accounts; PUBLIC_TO_EVERYONE
 *    is only sent after the app passes TikTok's audit (settings.audited).
 * Tokens live only in the service-role ai_secrets table; settings and
 * publication records are JSON in the settings table (no schema change).
 * ========================================================================== */
import L from './api-lib.js';
const rest = L.rest;
const err = L.err;
const logActivity = L.logActivity;

const apiBase = (env) => String(env.TIKTOK_API_BASE || 'https://open.tiktokapis.com').replace(/\/+$/, '');
export const SITE_URL = 'https://dmmotorgroup.com';
export const TIKTOK_SCOPES = ['user.info.basic', 'video.upload', 'video.publish', 'video.list'];
export const TARGET_MARKETS = [
  'United States', 'New York', 'Los Angeles', 'Miami', 'Houston', 'Dallas', 'Atlanta', 'Chicago', 'Washington DC', 'San Francisco', 'Las Vegas',
  'United Kingdom', 'London', 'Germany', 'France', 'Switzerland', 'Netherlands', 'Belgium', 'Italy', 'Spain', 'Sweden', 'Norway',
  'Singapore', 'Japan', 'South Korea', 'Saudi Arabia', 'Hong Kong', 'Australia', 'Canada',
];
const SECRET_KEYS = ['tiktok_client_key', 'tiktok_client_secret', 'tiktok_access_token', 'tiktok_refresh_token', 'tiktok_expires_at', 'tiktok_open_id', 'tiktok_display_name', 'tiktok_oauth_state'];
const SETTINGS_KEY = 'tiktok_settings';
const PUB_PREFIX = 'tiktok_publication:';
const nowIso = () => new Date().toISOString();
const need = (v, name) => { if (!v) throw err(503, `${name} is not configured yet.`); return v; };

/* ---------------- secrets (ai_secrets, service-role only) ---------------- */
export async function getSecrets(env) {
  const rows = await rest.get(env, 'ai_secrets', { key: `in.(${SECRET_KEYS.join(',')})`, select: 'key,value' }).catch(() => []);
  return Object.fromEntries((rows || []).map((r) => [r.key, r.value || '']));
}
export async function setSecret(env, key, value) {
  if (!SECRET_KEYS.includes(key)) throw err(400, 'Unknown secret key.');
  const rows = await rest.get(env, 'ai_secrets', { key: `eq.${key}`, select: 'key' }).catch(() => []);
  if (rows && rows.length) await rest.update(env, 'ai_secrets', { key }, { value: String(value) }, true);
  else await rest.insert(env, 'ai_secrets', { key, value: String(value) }, { prefer: 'return=minimal' });
}
export async function deleteSecret(env, key) {
  if (!SECRET_KEYS.includes(key)) return;
  await rest.del(env, 'ai_secrets', { key });
}

/* ---------------- settings + publications (settings-table JSON) ---------------- */
const SETTINGS_DEFAULTS = {
  enabled: false, paused: false, mode: 'inbox', privacy: 'SELF_ONLY', audited: false,
  publish_hour: 10, publish_minute: 0, timezone: 'America/Chicago',
  videos_per_day: 1, frequency_days: 30, last_run_at: null, last_error: null,
};
export async function getSettings(env) {
  const rows = await rest.get(env, 'settings', { key: `eq.${SETTINGS_KEY}`, select: 'value' }).catch(() => []);
  try { return { ...SETTINGS_DEFAULTS, ...(rows && rows[0] ? JSON.parse(rows[0].value || '{}') : {}) }; }
  catch { return { ...SETTINGS_DEFAULTS }; }
}
export async function saveSettings(env, patch) {
  const cur = await getSettings(env);
  const allowed = {
    enabled: (v) => !!v, paused: (v) => !!v,
    mode: (v) => (['inbox', 'direct'].includes(v) ? v : cur.mode),
    privacy: (v) => (['SELF_ONLY', 'PUBLIC_TO_EVERYONE', 'MUTUAL_FOLLOW_FRIENDS'].includes(v) ? v : cur.privacy),
    audited: (v) => !!v,
    publish_hour: (v) => Math.min(23, Math.max(0, Math.round(Number(v) || 0))),
    publish_minute: (v) => Math.min(59, Math.max(0, Math.round(Number(v) || 0))),
    timezone: (v) => String(v || 'America/Chicago').slice(0, 64),
    videos_per_day: (v) => Math.min(4, Math.max(1, Math.round(Number(v) || 1))),
    frequency_days: (v) => Math.max(1, Math.round(Number(v) || 30)),
  };
  const out = { ...cur };
  for (const [k, fn] of Object.entries(allowed)) if (patch[k] !== undefined) out[k] = fn(patch[k]);
  /* Public posting is only attempted after TikTok audits the app; until then
   * TikTok forces SELF_ONLY anyway — we never ask for more than allowed. */
  if (!out.audited) out.privacy = 'SELF_ONLY';
  out.updated_at = nowIso();
  await rest.rpc(env, 'set_settings', { p: { [SETTINGS_KEY]: JSON.stringify(out).slice(0, 20000) } });
  return out;
}
export async function listPublications(env) {
  const rows = await rest.get(env, 'settings', { key: `like.${PUB_PREFIX}%`, select: 'key,value', limit: '500' }).catch(() => []);
  return (rows || []).map((r) => { try { return JSON.parse(r.value); } catch { return null; } }).filter(Boolean)
    .sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)));
}
async function savePublication(env, pub) {
  pub.updatedAt = nowIso();
  await rest.rpc(env, 'set_settings', { p: { [PUB_PREFIX + String(pub.ref).toLowerCase()]: JSON.stringify(pub).slice(0, 60000) } });
}

/* ---------------- OAuth (Login Kit) ---------------- */
export const redirectUri = (env, requestUrl) => {
  /* The ONLY production redirect URI ever sent to TikTok is the canonical
   * apex URL registered in the developer portal. Deriving it from the
   * request origin meant www-admin sessions sent a www redirect_uri that
   * TikTok does not recognise — it then returns no code (missing-code).
   * Localhost stays dynamic for development/testing. */
  try {
    if (requestUrl) {
      const u = new URL(requestUrl);
      if (u.hostname === 'localhost' || u.hostname === '127.0.0.1' || u.hostname.endsWith('.localhost')) return `${u.origin}/api/tiktok/callback`;
    }
  } catch {}
  return `${SITE_URL}/api/tiktok/callback`;
};
export function buildAuthUrl(env, clientKey, state, requestUrl) {
  const params = new URLSearchParams({
    client_key: clientKey,
    scope: TIKTOK_SCOPES.join(','),
    response_type: 'code',
    redirect_uri: redirectUri(env, requestUrl),
    state,
  });
  return `https://www.tiktok.com/v2/auth/authorize/?${params.toString()}`;
}
async function tokenRequest(env, body) {
  const r = await fetch(`${apiBase(env)}/v2/oauth/token/`, {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams(body).toString(),
    signal: AbortSignal.timeout(20000),
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok || j.error) {
    const e = err(400, `TikTok token exchange failed: ${String(j.error_description || j.error || r.status).slice(0, 240)}`);
    e.tiktokError = String(j.error || '');
    e.tiktokDescription = String(j.error_description || '');
    throw e;
  }
  return j;
}
export async function handleOAuthCallback(env, code, requestUrl) {
  const secrets = await getSecrets(env);
  const clientKey = secrets.tiktok_client_key || env.TIKTOK_CLIENT_KEY || '';
  const clientSecret = secrets.tiktok_client_secret || env.TIKTOK_CLIENT_SECRET || '';
  need(clientKey, 'TikTok client key'); need(clientSecret, 'TikTok client secret');
  const tokens = await tokenRequest(env, {
    client_key: clientKey, client_secret: clientSecret, code,
    grant_type: 'authorization_code', redirect_uri: redirectUri(env, requestUrl),
  });
  if (!tokens.access_token) throw err(400, 'TikTok did not return an access token.');
  await setSecret(env, 'tiktok_access_token', tokens.access_token);
  if (tokens.refresh_token) await setSecret(env, 'tiktok_refresh_token', tokens.refresh_token);
  await setSecret(env, 'tiktok_expires_at', String(Date.now() + Number(tokens.expires_in || 86400) * 1000));
  /* display name / open_id for the admin panel (user.info.basic scope) */
  let profile = {};
  try {
    const r = await fetch(`${apiBase(env)}/v2/user/info/?fields=display_name,avatar_url`, { headers: { authorization: `Bearer ${tokens.access_token}` } });
    const j = await r.json().catch(() => ({}));
    profile = (j.data && j.data.user) || {};
  } catch {}
  if (profile.open_id) await setSecret(env, 'tiktok_open_id', profile.open_id);
  if (profile.display_name) await setSecret(env, 'tiktok_display_name', profile.display_name);
  await logActivity(env, 'system', 'tiktok_connected', `channel connected: ${profile.display_name || 'unknown'}`).catch(() => {});
  return { displayName: profile.display_name || '' };
}
export async function getAccessToken(env) {
  const secrets = await getSecrets(env);
  const clientKey = secrets.tiktok_client_key || env.TIKTOK_CLIENT_KEY || '';
  const clientSecret = secrets.tiktok_client_secret || env.TIKTOK_CLIENT_SECRET || '';
  const refresh = secrets.tiktok_refresh_token;
  if (!refresh) throw Object.assign(err(503, 'TikTok is not connected yet. Use Admin → TikTok Automation → Connect TikTok Account.'), { code: 'NOT_CONNECTED' });
  const expiresAt = Number(secrets.tiktok_expires_at || 0);
  if (secrets.tiktok_access_token && expiresAt > Date.now() + 5 * 60e3) return secrets.tiktok_access_token;
  need(clientKey, 'TikTok client key'); need(clientSecret, 'TikTok client secret');
  const j = await tokenRequest(env, { client_key: clientKey, client_secret: clientSecret, grant_type: 'refresh_token', refresh_token: refresh });
  await setSecret(env, 'tiktok_access_token', j.access_token);
  if (j.refresh_token) await setSecret(env, 'tiktok_refresh_token', j.refresh_token);
  await setSecret(env, 'tiktok_expires_at', String(Date.now() + Number(j.expires_in || 86400) * 1000));
  return j.access_token;
}
export async function getConnectionStatus(env) {
  const secrets = await getSecrets(env);
  const clientKey = secrets.tiktok_client_key || env.TIKTOK_CLIENT_KEY || '';
  const hasSecret = !!(secrets.tiktok_client_secret || env.TIKTOK_CLIENT_SECRET || '');
  const expiresAt = Number(secrets.tiktok_expires_at || 0);
  return {
    connected: !!secrets.tiktok_refresh_token,
    displayName: secrets.tiktok_display_name || '',
    openId: secrets.tiktok_open_id || '',
    clientConfigured: !!clientKey,
    clientSecretConfigured: hasSecret,
    clientKeyMasked: clientKey ? clientKey.slice(0, 6) + '…' + clientKey.slice(-6) : '',
    tokenExpiresAt: expiresAt ? new Date(expiresAt).toISOString() : null,
    tokenValid: !!secrets.tiktok_access_token && expiresAt > Date.now(),
    clientKeyLength: clientKey.length,
  };
}
/* Live pair check without logging in: TikTok's token endpoint tells us
 * whether the key/secret pair itself is recognized (a dummy code must fail
 * with a CODE error, not a CLIENT error). */
export async function testCredentials(env) {
  const secrets = await getSecrets(env);
  const ck = secrets.tiktok_client_key || env.TIKTOK_CLIENT_KEY || '';
  const cs = secrets.tiktok_client_secret || env.TIKTOK_CLIENT_SECRET || '';
  if (!ck || !cs) return { valid: false, reason: 'Client Key and Client Secret are not both saved yet.' };
  try {
    await tokenRequest(env, {
      client_key: ck, client_secret: cs, code: 'diagnostic-check',
      grant_type: 'authorization_code', redirect_uri: redirectUri(env),
    });
    return { valid: true, reason: 'TikTok accepted the key pair (a dummy code should never succeed — if you see this, re-check the app settings).' };
  } catch (e) {
    const code = String((e && e.tiktokError) || '').toLowerCase();
    const msg = String((e && (e.tiktokDescription || e.message)) || '');
    /* TikTok answers an unrecognized/mismatched key pair with an
     * invalid_client-style error; an invalid dummy CODE means the pair
     * itself was accepted and only the code was rejected, as expected. */
    if (/client/.test(code) || (/client/i.test(msg) && !/code/i.test(code))) {
      return { valid: false, reason: 'TikTok rejected this Client Key/Secret pair' + (msg ? ` (${msg.slice(0, 180)})` : '') + '. Re-copy BOTH values from the SAME app in TikTok Developer (App settings → Client key / Client secret), keep them in the same environment (both Sandbox or both Production), and confirm Login Kit is enabled on that app.' };
    }
    return { valid: true, reason: 'TikTok recognizes this key pair — it only rejected the dummy test code, exactly as expected.' + (msg ? ` (TikTok said: ${msg.slice(0, 180)})` : '') + ' If login still fails with "client_key", the app environment or Login Kit enablement on that app is the problem, not the saved values.' };
  }
}

export async function creatorInfo(env) {
  const accessToken = await getAccessToken(env);
  const r = await fetch(`${apiBase(env)}/v2/post/publish/creator_info/query/`, {
    method: 'POST', headers: { authorization: `Bearer ${accessToken}`, 'content-type': 'application/json' }, body: JSON.stringify({}),
  });
  const j = await r.json().catch(() => ({}));
  return j.data || {};
}

/* ---------------- captions (international marketing, no invention) ---------------- */
export function buildCaption(v) {
  const name = [v.brand, v.model, v.year].filter(Boolean).join(' ');
  const price = Number(v.price) > 0 ? `${v.currency || 'USD'} ${Number(v.price).toLocaleString('en-US')}` : 'Price on request';
  const specs = [v.body_type, v.fuel, v.engine].filter(Boolean).join(' · ');
  const hashtags = ['#DMMotorGroup', '#' + String(v.brand || '').replace(/[^A-Za-z0-9]/g, ''), '#' + String(v.model || '').replace(/[^A-Za-z0-9]/g, ''), '#CarsForSale', '#LuxuryCars', '#CarTok', '#USA', '#DMV'].filter(Boolean).join(' ');
  const caption = [
    `${name} — full walkthrough by DM Motor Group 🇺🇸`,
    `${price}${specs ? ` · ${specs}` : ''}`,
    `🌐 ${SITE_URL} — full details, specs, price & availability on our website (link in bio)`,
    `We welcome buyers from New York, Los Angeles, Miami, Houston, Dallas, Atlanta, Chicago, London, Germany, Singapore, Japan, Australia & Canada — international shipping arranged.`,
    hashtags,
  ].join('\n');
  return caption.slice(0, 2200);
}
export function verifyCaption(caption) {
  const issues = [];
  if (!String(caption || '').includes(SITE_URL)) issues.push('website link missing');
  if (String(caption || '').length > 2200) issues.push('caption too long');
  return { ok: issues.length === 0, issues };
}
export function fixCaption(caption) {
  const c = String(caption || '');
  return c.includes(SITE_URL) ? c.slice(0, 2200) : `🌐 ${SITE_URL} — link in bio\n${c}`.slice(0, 2200);
}

/* ---------------- vehicle selection ---------------- */
export async function eligibleVehicles(env, frequencyDays = 30, limit = 100) {
  const vehicles = await rest.get(env, 'vehicles', {
    select: 'id,slug,brand,model,year,price,currency,mileage,engine,transmission,fuel,body_type,exterior_color,condition,location,status,is_featured,updated_at',
    status: 'eq.published', order: 'updated_at.asc', limit: String(limit),
  }).catch(() => []);
  if (!vehicles || !vehicles.length) return [];
  const ids = vehicles.map((v) => v.id);
  const vids = await rest.get(env, 'media', { vehicle_id: `in.(${ids.join(',')})`, type: 'eq.video', select: 'id,vehicle_id,url,caption', order: 'position.asc,id.asc' }).catch(() => []);
  const byVehicle = new Map();
  for (const m of vids || []) { if (!byVehicle.has(m.vehicle_id)) byVehicle.set(m.vehicle_id, []); byVehicle.get(m.vehicle_id).push(m); }
  const pubs = await listPublications(env).catch(() => []);
  const cutoff = Date.now() - Math.max(1, frequencyDays) * 86400e3;
  const recent = new Set();
  for (const p of pubs) {
    if ((p.status === 'uploaded' || p.status === 'publishing') && Date.parse(p.createdAt || 0) > cutoff) recent.add(p.vehicleId);
  }
  return vehicles
    .filter((v) => byVehicle.has(v.id) && !recent.has(v.id))
    .map((v) => ({ ...v, videos: byVehicle.get(v.id) }))
    .sort((a, b) => {
      if (!!b.is_featured !== !!a.is_featured) return b.is_featured ? 1 : -1;
      return String(a.updated_at || '').localeCompare(String(b.updated_at || ''));
    });
}

/* ---------------- upload (FILE_UPLOAD, chunked) ---------------- */
const CHUNK = 10 * 1024 * 1024;
const videoSize = async (url) => {
  try {
    const r = await fetch(url, { method: 'HEAD' });
    const len = +(r.headers.get('content-length') || 0);
    if (len) return len;
  } catch {}
  const r = await fetch(url, { headers: { Range: 'bytes=0-0' } });
  const m = String(r.headers.get('content-range') || '').match(/\/(\d+)$/);
  const len = m ? +m[1] : 0;
  if (!len) throw new Error('size unknown');
  return len;
};
async function uploadVideoFile(env, accessToken, mode, vehicle, video, caption, privacy) {
  const sizeBytes = await videoSize(video.url).catch(() => 0);
  if (!sizeBytes || sizeBytes <= 0) throw err(502, 'The video file size could not be determined, so the upload was not started.');
  const totalChunks = Math.max(1, Math.ceil(sizeBytes / CHUNK));
  const endpoint = mode === 'inbox' ? '/v2/post/publish/inbox/video/init/' : '/v2/post/publish/video/init/';
  const body = mode === 'inbox'
    ? { source_info: { source: 'FILE_UPLOAD', video_size: sizeBytes, chunk_size: CHUNK, total_chunk_count: totalChunks } }
    : {
        post_info: {
          title: caption,
          privacy_level: privacy,
          disable_comment: false, disable_duet: false, disable_stitch: false,
          video_cover_timestamp_ms: 1000,
        },
        source_info: { source: 'FILE_UPLOAD', video_size: sizeBytes, chunk_size: CHUNK, total_chunk_count: totalChunks },
      };
  const r = await fetch(`${apiBase(env)}${endpoint}`, {
    method: 'POST', headers: { authorization: `Bearer ${accessToken}`, 'content-type': 'application/json' }, body: JSON.stringify(body),
    signal: AbortSignal.timeout(30000),
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok || !(j.data && j.data.upload_url)) {
    throw err(502, `TikTok did not open an upload session (HTTP ${r.status}): ${String((j.error && (j.error.message || j.error.code)) || '').slice(0, 200)}`);
  }
  const uploadUrl = j.data.upload_url;
  const publishId = j.data.publish_id || '';
  for (let i = 0; i < totalChunks; i++) {
    const start = i * CHUNK;
    const end = Math.min(start + CHUNK - 1, sizeBytes - 1);
    const chunkRes = await fetch(video.url, { headers: { Range: `bytes=${start}-${end}` } });
    if (chunkRes.status !== 206 && chunkRes.status !== 200) throw err(502, `The video file could not be fetched from storage (HTTP ${chunkRes.status}).`);
    const buf = await chunkRes.arrayBuffer();
    const put = await fetch(uploadUrl, {
      method: 'PUT',
      headers: {
        'content-type': 'video/mp4',
        'content-length': String(end - start + 1),
        'content-range': `bytes ${start}-${end}/${sizeBytes}`,
      },
      body: buf,
    });
    if (!put.ok && put.status !== 200 && put.status !== 201 && put.status !== 204 && put.status !== 206) {
      const t = await put.text().catch(() => '');
      throw err(502, `TikTok chunk upload failed (HTTP ${put.status}): ${t.slice(0, 200)}`);
    }
  }
  return { publishId };
}

/* ---------------- direct-post status checks ---------------- */
export async function checkStatus(env, pub) {
  if (!pub || pub.mode !== 'direct' || !pub.publishId) return pub;
  try {
    const accessToken = await getAccessToken(env);
    const r = await fetch(`${apiBase(env)}/v2/post/publish/status/fetch/`, {
      method: 'POST', headers: { authorization: `Bearer ${accessToken}`, 'content-type': 'application/json' },
      body: JSON.stringify({ publish_id: pub.publishId }), signal: AbortSignal.timeout(20000),
    });
    const j = await r.json().catch(() => ({}));
    const d = (j.data || {});
    const st = String(d.status || '').toUpperCase();
    if (st === 'PUBLISH_COMPLETE') {
      pub.status = 'published';
      if (d.public_video_url) pub.publicUrl = d.public_video_url;
      pub.error = null;
    } else if (st.startsWith('FAILED')) {
      pub.status = 'failed';
      pub.error = String(d.fail_reason || st).slice(0, 300);
    } else if (st) {
      pub.status = 'processing';
    }
    await savePublication(env, pub);
  } catch {}
  return pub;
}
export async function refreshStatuses(env, pubs) {
  const pending = (pubs || []).filter((p) => p.mode === 'direct' && p.publishId && (p.status === 'uploaded' || p.status === 'processing')).slice(0, 10);
  for (const p of pending) await checkStatus(env, p).catch(() => {});
  return pubs;
}

/* ---------------- publish one vehicle ---------------- */
export async function publishOne(env, vehicle, { mode, captionOverride } = {}) {
  const s = await getSettings(env);
  const useMode = mode === 'direct' || mode === 'inbox' ? mode : (s.mode || 'inbox');
  const sourceVideo = (vehicle.videos || []).find((v) => !/^branded\d*-from-/.test(String(v.caption || ''))) || (vehicle.videos || [])[0];
  if (!sourceVideo) throw err(400, 'This vehicle has no video to publish.');
  /* branded copy with the big promotional overlays (same renderer as
   * YouTube); if the agent is unavailable, publish the source video
   * unbranded rather than failing the TikTok post */
  let video = sourceVideo;
  try {
    const yt = await import('./youtube.js');
    const prepared = await yt.prepareBrandedVideo(env, vehicle, sourceVideo);
    if (prepared && prepared.video) video = prepared.video;
  } catch { /* fall back to the source video */ }
  let caption = fixCaption(String(captionOverride || '').trim() || buildCaption(vehicle));
  const check = verifyCaption(caption);
  if (!check.ok) caption = fixCaption(caption);
  const ref = 'tt' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
  const privacy = useMode === 'direct' ? (s.audited ? (s.privacy || 'SELF_ONLY') : 'SELF_ONLY') : 'SELF_ONLY';
  const pub = {
    ref, vehicleId: vehicle.id, slug: vehicle.slug, mode: useMode, privacy,
    title: caption.slice(0, 2200), caption, status: 'publishing', publishId: '', error: null,
    linkVerified: String(caption).includes(SITE_URL), createdAt: nowIso(),
  };
  await savePublication(env, pub);
  try {
    const accessToken = await getAccessToken(env);
    const { publishId } = await uploadVideoFile(env, accessToken, useMode, vehicle, video, caption, privacy);
    pub.publishId = publishId;
    pub.status = 'uploaded';
    await savePublication(env, pub);
    await logActivity(env, 'system', 'tiktok_published', `#${vehicle.id} ${vehicle.brand} ${vehicle.model} -------- mode=${useMode} publish_id=${publishId}`).catch(() => {});
    return { ok: true, published: true, mode: useMode, publishId, ref, caption, linkVerified: pub.linkVerified };
  } catch (e) {
    pub.status = 'failed';
    pub.error = String((e && e.message) || e).slice(0, 500);
    await savePublication(env, pub).catch(() => {});
    await rest.rpc(env, 'set_settings', { p: { [SETTINGS_KEY]: JSON.stringify({ ...s, last_run_at: nowIso(), last_error: pub.error }).slice(0, 20000) } }).catch(() => {});
    return { ok: false, published: false, mode: useMode, ref, error: pub.error };
  }
}

/* ---------------- scheduling tick ---------------- */
const tzParts = (date, timeZone) => {
  const fmt = new Intl.DateTimeFormat('en-GB', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
  const parts = Object.fromEntries(fmt.formatToParts(date).filter((p) => p.type !== 'literal').map((p) => [p.type, p.value]));
  return { dateStr: `${parts.year}-${parts.month}-${parts.day}`, minutes: (+parts.hour) * 60 + (+parts.minute) };
};
export async function tick(env, { force = false } = {}) {
  const s = await getSettings(env);
  if (!s.enabled && !force) return { ok: true, skipped: 'disabled' };
  if (s.paused && !force) return { ok: true, skipped: 'paused' };
  if (!force) {
    const tz = s.timezone || 'America/Chicago';
    const here = tzParts(new Date(), tz);
    const dueTime = (s.publish_hour || 10) * 60 + (s.publish_minute || 0);
    if (here.minutes < dueTime) return { ok: true, skipped: 'not-due-yet' };
    const pubs = await listPublications(env).catch(() => []);
    const todayCount = pubs.filter((p) => String(p.createdAt || '').startsWith(here.dateStr) && p.status === 'uploaded').length;
    if (todayCount >= (s.videos_per_day || 1)) return { ok: true, skipped: 'daily-quota-met' };
  }
  const candidates = await eligibleVehicles(env, s.frequency_days || 30, 25);
  if (!candidates.length) return { ok: true, skipped: 'no-eligible-vehicles' };
  return publishOne(env, candidates[0], {});
}

/* ---------------- analytics (views/likes/etc; countries need Research API) ---------------- */
export async function analytics(env) {
  const accessToken = await getAccessToken(env);
  const r = await fetch(`${apiBase(env)}/v2/video/list/?fields=view_count,like_count,comment_count,share_count`, {
    method: 'POST', headers: { authorization: `Bearer ${accessToken}`, 'content-type': 'application/json' },
    body: JSON.stringify({ max_count: 20 }),
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) return { enabled: false, reason: 'TikTok analytics could not be loaded right now.' };
  const videos = ((j.data && j.data.videos) || []).map((v) => ({
    id: v.id || '', title: String(v.title || '').slice(0, 120),
    views: Number(v.view_count || 0), likes: Number(v.like_count || 0),
    comments: Number(v.comment_count || 0), shares: Number(v.share_count || 0),
  }));
  return {
    enabled: true, videos,
    totals: videos.reduce((a, v) => ({ views: a.views + v.views, likes: a.likes + v.likes, comments: a.comments + v.comments, shares: a.shares + v.shares }), { views: 0, likes: 0, comments: 0, shares: 0 }),
    countriesNote: 'Per-country audience data requires TikTok Research API approval; totals above cover all published videos TikTok reports.',
    markets: TARGET_MARKETS,
  };
}

export default {
  getSecrets, setSecret, deleteSecret, getSettings, saveSettings, listPublications,
  buildAuthUrl, redirectUri, handleOAuthCallback, getAccessToken, getConnectionStatus, creatorInfo,
  buildCaption, verifyCaption, fixCaption, eligibleVehicles, publishOne, checkStatus, refreshStatuses, tick, analytics, testCredentials,
  /* (exports appended below) */
  TARGET_MARKETS, SITE_URL, TIKTOK_SCOPES,
};
