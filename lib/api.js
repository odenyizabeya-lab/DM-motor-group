'use strict';
/* DM Motor Group — REST API (website + mobile app + admin dashboard share this) */
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { q, jparse, hashPassword, verifyPassword, signToken, verifyToken, logActivity } = require('./db');

const UPLOADS = path.join(__dirname, '..', 'uploads');
const COOKIE = 'dm_token';
const TOKEN_DAYS = 30;
const IMG_EXT = ['.jpg', '.jpeg', '.png', '.webp', '.gif'];
const VID_EXT = ['.mp4', '.webm', '.m4v', '.mov'];

const err = (status, message) => { const e = new Error(message); e.status = status; return e; };
const now = () => new Date().toISOString().replace('T', ' ').slice(0, 19);
const slugify = (s) => String(s).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 80) || 'item';
const esc = (s) => String(s == null ? '' : s);

/* ---------- tiny utilities ---------- */
function json(res, code, obj, headers = {}) {
  res.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8', ...headers });
  res.end(JSON.stringify(obj));
}
function readJson(req, max = 1_000_000) {
  return new Promise((resolve, reject) => {
    let size = 0; const chunks = [];
    req.on('data', (c) => { size += c.length; if (size > max) { reject(err(413, 'Payload too large')); req.destroy(); } else chunks.push(c); });
    req.on('end', () => {
      if (!chunks.length) return resolve({});
      try { resolve(JSON.parse(Buffer.concat(chunks).toString('utf8'))); }
      catch { reject(err(400, 'Invalid JSON body')); }
    });
    req.on('error', reject);
  });
}
function readRawToFile(req, dest, max) {
  return new Promise((resolve, reject) => {
    let size = 0; const out = fs.createWriteStream(dest);
    req.on('data', (c) => {
      size += c.length;
      if (size > max) { out.destroy(); fs.unlinkSync(dest); reject(err(413, 'File too large')); req.destroy(); return; }
      out.write(c);
    });
    req.on('end', () => out.end());
    out.on('finish', () => resolve(size));
    req.on('error', reject); out.on('error', reject);
  });
}
const ipOf = (req) => (req.headers['x-forwarded-for'] || req.socket.remoteAddress || '').toString().split(',')[0].trim();
const rateMap = new Map();
function rateLimit(key, limit, windowMs) {
  const t = Date.now(); const a = rateMap.get(key) || [];
  const fresh = a.filter((x) => t - x < windowMs);
  if (fresh.length >= limit) { rateMap.set(key, fresh); return false; }
  fresh.push(t); rateMap.set(key, fresh); return true;
}

/* ---------- auth ---------- */
function parseCookies(req) {
  const h = req.headers.cookie || ''; const out = {};
  h.split(';').forEach((p) => { const i = p.indexOf('='); if (i > 0) out[p.slice(0, i).trim()] = decodeURIComponent(p.slice(i + 1).trim()); });
  return out;
}
function setAuthCookie(res, token) {
  res.setHeader('Set-Cookie', `${COOKIE}=${encodeURIComponent(token)}; HttpOnly; Path=/; SameSite=Lax; Max-Age=${TOKEN_DAYS * 86400}`);
}
function clearAuthCookie(res) { res.setHeader('Set-Cookie', `${COOKIE}=; HttpOnly; Path=/; SameSite=Lax; Max-Age=0`); }
function authUser(req) {
  const bearer = (req.headers.authorization || '').replace(/^Bearer\s+/i, '');
  const token = bearer || parseCookies(req)[COOKIE];
  const p = verifyToken(token);
  if (!p) return null;
  const u = q.get('SELECT id, email, name, phone, role, created_at, google_sub, avatar_url FROM users WHERE id = ?', p.uid);
  if (!u) return null;
  return { ...u, avatarUrl: u.avatar_url || '', authProvider: u.google_sub ? 'google' : 'password' };
}
function requireAuth(req, roles) {
  const u = authUser(req);
  if (!u) throw err(401, 'Please sign in.');
  if (roles && !roles.includes(u.role)) throw err(403, 'You do not have permission to do that.');
  return u;
}
/** CSRF: cookie-authenticated mutating requests must carry one of the app headers (bearer-bound apps exempt) */
const APP_HEADERS = new Set(['DMFetch', 'DMAdmin']);
function csrfGuard(req) {
  if (['POST', 'PUT', 'DELETE', 'PATCH'].includes(req.method)) {
    const usingCookie = !String(req.headers.authorization || '').startsWith('Bearer ') && parseCookies(req)[COOKIE];
    if (usingCookie && !APP_HEADERS.has(req.headers['x-requested-with'])) throw err(403, 'Blocked request (CSRF).');
  }
}

/* ---------- vehicle helpers ---------- */
function mediaRows(vehicleId) {
  return q.all('SELECT * FROM media WHERE vehicle_id = ? ORDER BY is_video_cover DESC, position ASC, id ASC', vehicleId)
    .map((m) => ({ ...m, is_video_cover: !!m.is_video_cover }));
}
function vehicleOut(v, { includeMedia = false } = {}) {
  const features = jparse(v.features), safety = jparse(v.safety_features);
  const bannerRow = q.get('SELECT value FROM settings WHERE key = ?', 'vehicle_banner:' + String(v.slug || '').toLowerCase());
  let banner = '';
  try { banner = bannerRow ? (JSON.parse(bannerRow.value || '{}').url || '') : ''; } catch { banner = ''; }
  const cover = q.get(`SELECT url, thumb_url FROM media WHERE vehicle_id = ? AND type = 'image' ORDER BY (id = ?) DESC, position ASC, id ASC LIMIT 1`, v.id, v.cover_media_id || 0);
  const videos = q.get(`SELECT COUNT(*) AS n FROM media WHERE vehicle_id = ? AND type = 'video'`, v.id).n;
  const photos = q.get(`SELECT COUNT(*) AS n FROM media WHERE vehicle_id = ? AND type = 'image'`, v.id).n;
  const out = {
    id: v.id, slug: v.slug, status: v.status, brand: v.brand, model: v.model, year: v.year,
    price: v.price, currency: v.currency, mileage: v.mileage, engine: v.engine, transmission: v.transmission,
    fuel: v.fuel, bodyType: v.body_type, exteriorColor: v.exterior_color, interiorColor: v.interior_color,
    vin: v.vin, condition: v.condition, registration: v.registration, location: v.location,
    description: v.description, features, safetyFeatures: safety,
    ownershipInfo: v.ownership_info, inspectionStatus: v.inspection_status, inspectionReport: v.inspection_report,
    category: v.category, isFeatured: !!v.is_featured, views: v.views,
    createdAt: v.created_at, updatedAt: v.updated_at,
    cover: cover ? cover.thumb_url || cover.url : '', coverFull: cover ? cover.url : '', banner,
    photoCount: photos, videoCount: videos,
  };
  if (includeMedia) out.media = mediaRows(v.id);
  return out;
}
function uniqueSlug(v) {
  let base = slugify(`${v.brand}-${v.model}-${v.year}`); let slug = base; let i = 1;
  while (q.get('SELECT id FROM vehicles WHERE slug = ?', slug)) slug = `${base}-${++i}`;
  return slug;
}
function sendNotification(userId, title, body = '', link = '') {
  q.run('INSERT INTO notifications (user_id, title, body, link, created_at) VALUES (?,?,?,?,?)', userId, title, body, link, now());
}

/* ==================================================================== routes */
const routes = [];
const route = (method, pattern, fn) => routes.push({ method, re: new RegExp('^' + pattern.replace(/:(\w+)/g, '(?<$1>[a-z0-9-]+)') + '$'), fn });

/* ---------------- meta (filters for web + mobile app) ---------------- */
route('GET', '/api/meta', () => {
  const rows = q.all(`SELECT DISTINCT brand FROM vehicles WHERE status = 'published' ORDER BY brand`);
  const brands = rows.map((r) => r.brand);
  const models = q.all(`SELECT DISTINCT brand, model FROM vehicles WHERE status = 'published' ORDER BY brand, model`);
  const locs = q.all(`SELECT DISTINCT location FROM vehicles WHERE status = 'published' AND location != '' ORDER BY location`).map((r) => r.location);
  const price = q.get(`SELECT MIN(price) AS min, MAX(price) AS max FROM vehicles WHERE status='published'`) || { min: 0, max: 0 };
  const year = q.get(`SELECT MIN(year) AS min, MAX(year) AS max FROM vehicles WHERE status='published'`) || { min: 2000, max: new Date().getFullYear() };
  return { brands, models, locations: locs, priceRange: price || {}, yearRange: year || {},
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
    ] };
});

/* ---------------- home page payload ---------------- */
route('GET', '/api/home', () => {
  const pub = `status = 'published'`;
  const banners = q.all(`SELECT * FROM banners WHERE active = 1 ORDER BY position ASC, id ASC`);
  const featured = q.all(`SELECT * FROM vehicles WHERE ${pub} AND is_featured = 1 ORDER BY updated_at DESC LIMIT 8`);
  const latest = q.all(`SELECT * FROM vehicles WHERE ${pub} ORDER BY created_at DESC LIMIT 12`);
  const cats = ['luxury', 'suv', 'sedan', 'sports', 'electric', 'truck', 'family', 'motorcycle', 'heavy-truck', 'trailer', 'van', 'bus', 'commercial', 'classic', 'other'];
  const byCategory = {};
  for (const c of cats) byCategory[c] = q.all(`SELECT * FROM vehicles WHERE ${pub} AND category = ? ORDER BY updated_at DESC LIMIT 6`, c);
  const videos = q.all(`SELECT m.*, v.slug, v.brand, v.model, v.year FROM media m JOIN vehicles v ON v.id = m.vehicle_id AND v.status='published' WHERE m.type='video' ORDER BY m.id DESC LIMIT 8`);
  const testimonials = q.all(`SELECT * FROM testimonials WHERE status='approved' ORDER BY id DESC LIMIT 9`);
  const settings = Object.fromEntries(q.all('SELECT key, value FROM settings').map((r) => [r.key, r.value]));
  const stats = {
    published: q.get(`SELECT COUNT(*) AS n FROM vehicles WHERE ${pub}`).n,
    brands: q.get(`SELECT COUNT(DISTINCT brand) AS n FROM vehicles WHERE ${pub}`).n,
    photos: q.get('SELECT COUNT(*) AS n FROM media WHERE type = \'image\'').n,
    videos: q.get('SELECT COUNT(*) AS n FROM media WHERE type=\'video\'').n,
  };
  return { banners, featured: featured.map((v) => vehicleOut(v)), latest: latest.map((v) => vehicleOut(v)),
    byCategory: Object.fromEntries(Object.entries(byCategory).map(([k, list]) => [k, list.map((v) => vehicleOut(v))])),
    videos: videos.map((v) => ({ id: v.id, vehicleId: v.vehicle_id, type: v.type, url: v.url, thumbUrl: v.thumb_url,
      caption: v.caption, category: v.category, slug: v.slug, title: `${v.brand} ${v.model} ${v.year}` })),
    testimonials, settings, stats };
});

/* ---------------- vehicle search (shared by web + app) ---------------- */
route('GET', '/api/vehicles', (req, res, _g, url) => {
  const s = url.searchParams;
  const isAdminList = authUser(req) && ['admin', 'manager', 'viewer'].includes(authUser(req).role) && s.get('scope') === 'admin';
  const where = []; const params = [];
  /* No default status filter: every vehicle we hold is part of the collection,
   * exactly like production. A status is applied only when a caller asks. */
  if (isAdminList && s.get('status')) { where.push('status = ?'); params.push(s.get('status')); }
  if (s.get('q')) { const like = `%${s.get('q')}%`; where.push('(brand LIKE ? OR model LIKE ? OR description LIKE ? OR vin LIKE ?)'); params.push(like, like, like, like); }
  if (s.get('brand')) { where.push('brand = ?'); params.push(s.get('brand')); }
  if (s.get('model')) { where.push('model = ?'); params.push(s.get('model')); }
  if (s.get('yearMin')) { where.push('year >= ?'); params.push(+s.get('yearMin') || 0); }
  if (s.get('yearMax')) { where.push('year <= ?'); params.push(+s.get('yearMax') || 9999); }
  if (s.get('priceMin')) { where.push('price >= ?'); params.push(+s.get('priceMin') || 0); }
  if (s.get('priceMax')) { where.push('price <= ?'); params.push(+s.get('priceMax') || 9e15); }
  if (s.get('mileageMax')) { where.push('mileage <= ?'); params.push(+s.get('mileageMax') || 9e9); }
  if (s.get('transmission')) { where.push('transmission = ?'); params.push(s.get('transmission')); }
  if (s.get('fuel')) { where.push('fuel = ?'); params.push(s.get('fuel')); }
  if (s.get('bodyType')) { where.push('body_type = ?'); params.push(s.get('bodyType')); }
  if (s.get('condition')) { where.push('condition = ?'); params.push(s.get('condition')); }
  if (s.get('location')) { where.push('location LIKE ?'); params.push(`%${s.get('location')}%`); }
  if (s.get('category')) {
    if (s.get('category') === 'featured') where.push('is_featured = 1');
    else { where.push('category = ?'); params.push(s.get('category')); }
  }
  const sortMap = {
    newest: 'created_at DESC, id DESC', oldest: 'created_at ASC', price_asc: 'price ASC',
    price_desc: 'price DESC', year_desc: 'year DESC', year_asc: 'year ASC', mileage_asc: 'mileage ASC',
  };
  const order = sortMap[s.get('sort')] || sortMap.newest;
  const per = Math.min(Math.max(+s.get('per') || 12, 1), 100);
  const page = Math.max(+s.get('page') || 1, 1);
  const whereSql = where.length ? 'WHERE ' + where.join(' AND ') : '';
  const total = q.get(`SELECT COUNT(*) AS n FROM vehicles ${whereSql}`, ...params).n;
  const rows = q.all(`SELECT * FROM vehicles ${whereSql} ORDER BY ${order} LIMIT ? OFFSET ?`, ...params, per, (page - 1) * per);
  return { items: rows.map((v) => vehicleOut(v)), total, page, pages: Math.ceil(total / per) || 1, per };
});

/* ---------------- vehicle detail ---------------- */
route('GET', '/api/vehicles/:slug', (req, res, m) => {
  let v = q.get('SELECT * FROM vehicles WHERE slug = ?', m.slug);
  if (!v) {
    try {
      const row = q.get("SELECT value FROM settings WHERE key = 'slug_redirects'");
      const map = row ? JSON.parse(row.value || '{}') : {};
      if (map[m.slug]) v = q.get('SELECT * FROM vehicles WHERE slug = ?', map[m.slug]);
    } catch {}
  }
  if (!v) throw err(404, 'Vehicle not found.');
  const u = authUser(req);
  /* Every car has a public detail page, whatever stage it is in - the listing
   * links to it and the availability panel explains its status. Staff see the
   * same record plus admin-only fields. */
  if (!u || !['admin', 'manager', 'viewer'].includes(u.role)) q.run('UPDATE vehicles SET views = views + 1 WHERE id = ?', v.id);
  const out = vehicleOut(v, { includeMedia: true });
  out.similar = q.all(`SELECT * FROM vehicles WHERE status='published' AND id != ? AND (category = ? OR brand = ?) ORDER BY ABS(price - ?) ASC LIMIT 4`, v.id, v.category, v.brand, v.price)
    .map((x) => vehicleOut(x));
  if (u) out.favourited = !!q.get('SELECT 1 AS x FROM favourites WHERE user_id = ? AND vehicle_id = ?', u.id, v.id);
  return out;
});

/* ---------------- public video showroom ---------------- */
route('GET', '/api/videos', (req, res, _g, url) => {
  const page = Math.max(+url.searchParams.get('page') || 1, 1);
  const per = Math.min(+url.searchParams.get('per') || 18, 50);
  /* every video in the collection is listed - the availability of its vehicle
   * is shown on the card, never hidden by a publication stage */
  const total = q.get(`SELECT COUNT(*) AS n FROM media m JOIN vehicles v ON v.id = m.vehicle_id WHERE m.type='video'`).n;
  const rows = q.all(`SELECT m.*, v.slug, v.brand, v.model, v.year, v.price, v.currency, v.status FROM media m JOIN vehicles v ON v.id = m.vehicle_id
    WHERE m.type='video' ORDER BY m.id DESC LIMIT ? OFFSET ?`, per, (page - 1) * per);
  return { items: rows.map((v) => ({ id: v.id, vehicleId: v.vehicle_id, url: v.url, thumbUrl: v.thumb_url, caption: v.caption,
    slug: v.slug, title: `${v.brand} ${v.model} ${v.year}`, price: v.price, currency: v.currency, status: v.status })), total, page, pages: Math.ceil(total / per) || 1 };
});

/* ---------------- auth ---------------- */
route('POST', '/api/auth/register', async (req, res) => {
  if (!rateLimit('reg:' + ipOf(req), 8, 3600e3)) throw err(429, 'Too many attempts. Try again later.');
  const b = await readJson(req);
  const email = String(b.email || '').trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw err(400, 'Please enter a valid email address.');
  if (!b.name || String(b.name).trim().length < 2) throw err(400, 'Please enter your full name.');
  if (String(b.password || '').length < 8) throw err(400, 'Password must be at least 8 characters.');
  if (String(b.password || '').length > 72) throw err(400, 'Password must be at most 72 characters.');
  if (q.get('SELECT id FROM users WHERE email = ?', email)) throw err(409, 'An account with this email already exists. Please sign in.');
  const r = q.run('INSERT INTO users (email, password_hash, name, phone, role, created_at) VALUES (?,?,?,?,?,?)',
    email, hashPassword(b.password), String(b.name).trim(), String(b.phone || '').trim(), 'customer', now());
  sendNotification(r.lastInsertRowid, 'Welcome to DM Motor Group', 'Your customer account is ready. Save favourites, compare vehicles and request inspections right from your account.', '/');
  logActivity(email, 'customer_registered', `Customer account created: ${email}`);
  const token = signToken({ uid: r.lastInsertRowid, role: 'customer', exp: Date.now() + TOKEN_DAYS * 86400e3 });
  setAuthCookie(res, token);
  return { token, user: { id: r.lastInsertRowid, email, name: String(b.name).trim(), phone: b.phone || '', role: 'customer' } };
});
route('POST', '/api/auth/login', async (req, res) => {
  const ip = ipOf(req);
  if (!rateLimit('login:' + ip, 12, 15 * 60e3)) throw err(429, 'Too many sign-in attempts. Please wait 15 minutes.');
  const b = await readJson(req);
  const email = String(b.email || '').trim().toLowerCase();
  const u = q.get('SELECT * FROM users WHERE email = ?', email);
  if (!u || !verifyPassword(String(b.password || ''), u.password_hash)) throw err(401, 'Incorrect email or password.');
  const token = signToken({ uid: u.id, role: u.role, exp: Date.now() + TOKEN_DAYS * 86400e3 });
  setAuthCookie(res, token);
  logActivity(email, 'login', `Sign-in (${u.role})`);
  return { token, user: { id: u.id, email: u.email, name: u.name, phone: u.phone, role: u.role } };
});
route('POST', '/api/auth/logout', (req, res) => { clearAuthCookie(res); return { ok: true }; });

/* ---------- Google Sign-In (Google Identity Services ID-token flow) ----------
 * The browser receives a Google ID token; this server verifies it with
 * Google (audience, issuer, expiry, verified email) before creating or
 * linking the account. No client secret is ever needed or exposed: the
 * Client ID is public, the credential is verified server-side. */
function googleClientIdLocal() {
  return (getSetting('google_client_id') || process.env.GOOGLE_CLIENT_ID || '').trim();
}
async function verifyGoogleCredentialLocal(credential, clientId) {
  const base = (process.env.GOOGLE_TOKENINFO_URL || 'https://oauth2.googleapis.com/tokeninfo').replace(/\/+$/, '');
  const r = await fetch(`${base}?id_token=${encodeURIComponent(credential)}`).catch(() => null);
  if (!r || !r.ok) throw err(401, 'Google sign-in could not be verified. Please try again.');
  const info = await r.json().catch(() => ({}));
  if (!info || info.aud !== clientId) throw err(401, 'This Google credential was not issued for this website.');
  if (!['accounts.google.com', 'https://accounts.google.com'].includes(info.iss || '')) throw err(401, 'This Google credential is not valid.');
  if (!(Number(info.exp || 0) > Date.now() / 1000)) throw err(401, 'Google sign-in has expired. Please try again.');
  if (String(info.email_verified) !== 'true' && info.email_verified !== true) throw err(401, 'Google did not verify this email address.');
  const email = String(info.email || '').trim().toLowerCase();
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email) || !info.sub) throw err(401, 'Google sign-in did not return a valid email address.');
  return { sub: String(info.sub), email, name: String(info.name || '').trim().slice(0, 120), picture: String(info.picture || '').trim().slice(0, 500) };
}
route('GET', '/api/auth/google/config', () => {
  const clientId = googleClientIdLocal();
  return { enabled: !!clientId, clientId: clientId || '' };
});
route('POST', '/api/auth/google', async (req, res) => {
  const ip = ipOf(req);
  if (!rateLimit('google:' + ip, 10, 15 * 60e3)) throw err(429, 'Too many sign-in attempts. Please wait 15 minutes.');
  const clientId = googleClientIdLocal();
  if (!clientId) throw err(503, 'Google sign-in is not configured on this website yet. Please use email and password.');
  const b = await readJson(req, 64 * 1024);
  const credential = String(b.credential || '').trim();
  if (!credential) throw err(400, 'Missing Google credential.');
  const g = await verifyGoogleCredentialLocal(credential, clientId);
  let u = q.get('SELECT * FROM users WHERE google_sub = ?', g.sub) || q.get('SELECT * FROM users WHERE email = ?', g.email);
  let isNew = false;
  if (!u) {
    const ins = q.run('INSERT INTO users (email, password_hash, name, phone, role, google_sub, avatar_url, created_at) VALUES (?,?,?,?,?,?,?,?)',
      g.email, hashPassword(crypto.randomBytes(32).toString('hex')), g.name || g.email.split('@')[0], '', 'customer', g.sub, g.picture, now());
    u = q.get('SELECT * FROM users WHERE id = ?', ins.lastInsertRowid);
    isNew = true;
    sendNotification(u.id, 'Welcome to DM Motor Group', 'Your account was created with Google. Save favourites, compare vehicles and track orders from your account.', '/');
    logActivity(g.email, 'customer_registered_google', `Google account created: ${g.email}`);
  } else {
    /* link the verified Google identity to the existing password account */
    const patch = {};
    if (!u.google_sub) patch.google_sub = g.sub;
    if (g.picture && g.picture !== u.avatar_url) patch.avatar_url = g.picture;
    if (g.name && !u.name) patch.name = g.name;
    const keys = Object.keys(patch);
    if (keys.length) {
      q.run(`UPDATE users SET ${keys.map((k) => k + ' = ?').join(', ')} WHERE id = ?`, ...Object.values(patch), u.id);
      u = { ...u, ...patch };
    }
    logActivity(g.email, 'login_google', `Google sign-in (${u.role})`);
  }
  const token = signToken({ uid: u.id, role: u.role, exp: Date.now() + TOKEN_DAYS * 86400e3 });
  setAuthCookie(res, token);
  return { token, isNew, user: { id: u.id, email: u.email, name: u.name, phone: u.phone || '', role: u.role, avatarUrl: u.avatar_url || g.picture || '' } };
});
route('PUT', '/api/admin/google/config', async (req) => {
  const u = requireAuth(req, ['admin']);
  const b = await readJson(req, 16 * 1024);
  const clientId = String(b.clientId || '').trim().slice(0, 300);
  if (clientId && !/^[a-z0-9-]+\.apps\.googleusercontent\.com$/i.test(clientId)) throw err(400, 'That does not look like a Google OAuth Client ID — it should end with .apps.googleusercontent.com.');
  q.run('INSERT INTO settings (key,value) VALUES (?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value', 'google_client_id', clientId);
  logActivity(u.email, 'google_config_updated', clientId ? 'Google Client ID saved' : 'Google Client ID cleared');
  return { ok: true, enabled: !!clientId, clientId };
});
/* Google Programmable Search (optional, owner-configured): results are
 * fetched server-side with the API key — never exposed to the browser.
 * Until a CSE id + key are saved in Admin, this reports enabled:false and
 * the UI simply keeps its direct Google links. */
route('GET', '/api/search/google', async (req, res, _g, url) => {
  const q = String(url.searchParams.get('q') || '').trim().slice(0, 200);
  const cx = (getSetting('google_cse_id') || process.env.GOOGLE_CSE_ID || '').trim();
  const key = (getSetting('google_cse_key') || process.env.GOOGLE_CSE_KEY || '').trim();
  if (!q) return { enabled: !!(cx && key), results: [] };
  if (!cx || !key) return { enabled: false, results: [] };
  const apiBase = (process.env.GOOGLE_CSE_API_BASE || 'https://www.googleapis.com/customsearch/v1').replace(/\/+$/, '');
  const r = await fetch(`${apiBase}?key=${encodeURIComponent(key)}&cx=${encodeURIComponent(cx)}&q=${encodeURIComponent(q)}&num=5`).catch(() => null);
  if (!r || !r.ok) return { enabled: true, results: [], error: 'Google search is temporarily unavailable. Please try again.' };
  const j = await r.json().catch(() => ({}));
  return { enabled: true, results: (j.items || []).map((it) => ({ title: String(it.title || ''), link: String(it.link || ''), snippet: String(it.snippet || '').slice(0, 300), displayLink: String(it.displayLink || '') })).filter((it) => it.link) };
});
route('PUT', '/api/admin/google/cse', async (req) => {
  const u = requireAuth(req, ['admin']);
  const b = await readJson(req, 16 * 1024);
  const set = (k, v) => q.run('INSERT INTO settings (key,value) VALUES (?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value', k, String(v || '').trim().slice(0, 300));
  if (b.cseId !== undefined) set('google_cse_id', b.cseId);
  if (b.cseKey !== undefined && String(b.cseKey).trim()) set('google_cse_key', b.cseKey);
  if (Array.isArray(b.clear)) for (const k of b.clear) { if (k === 'cseId') set('google_cse_id', ''); if (k === 'cseKey') set('google_cse_key', ''); }
  logActivity(u.email, 'google_cse_updated', 'Google Programmable Search settings updated');
  return { ok: true, enabled: !!(getSetting('google_cse_id') && getSetting('google_cse_key')) };
});
route('GET', '/api/auth/me', (req) => {
  const u = authUser(req);
  if (!u) return { user: null, favourites: [], unread: 0 };
  const favourites = q.all('SELECT vehicle_id FROM favourites WHERE user_id = ?', u.id).map((r) => r.vehicle_id);
  const unread = q.get('SELECT COUNT(*) AS n FROM notifications WHERE user_id = ? AND is_read = 0', u.id).n;
  return { user: u, favourites, unread };
});
route('PUT', '/api/auth/profile', (req) => {
  csrfGuard(req);
  const u = requireAuth(req);
  return (async () => {
    const b = await readJson(req);
    if (b.name && String(b.name).trim().length >= 2) q.run('UPDATE users SET name = ? WHERE id = ?', String(b.name).trim(), u.id);
    if (typeof b.phone === 'string') q.run('UPDATE users SET phone = ? WHERE id = ?', b.phone.trim(), u.id);
    if (b.password) {
      if (String(b.password).length < 8) throw err(400, 'New password must be at least 8 characters.');
      const cur = q.get('SELECT password_hash FROM users WHERE id = ?', u.id);
      if (!verifyPassword(String(b.currentPassword || ''), cur.password_hash)) throw err(403, 'Current password is incorrect.');
      q.run('UPDATE users SET password_hash = ? WHERE id = ?', hashPassword(b.password), u.id);
    }
    return { ok: true };
  })();
});
route('POST', '/api/auth/forgot', async (req, res) => {
  if (!rateLimit('forgot:' + ipOf(req), 6, 3600e3)) throw err(429, 'Too many attempts. Try again later.');
  const b = await readJson(req);
  const email = String(b.email || '').trim().toLowerCase();
  const u = q.get('SELECT * FROM users WHERE email = ?', email);
  let devToken;
  if (u) {
    const token = crypto.randomBytes(24).toString('hex');
    q.run('INSERT INTO reset_tokens (token, user_id, created_at) VALUES (?,?,?)', token, u.id, now());
    logActivity(email, 'password_reset_requested', 'Reset token issued');
    if (String(Object.fromEntries(q.all('SELECT key,value FROM settings')).dev_reset_tokens) === '1') devToken = token;
  }
  const out = { ok: true, message: 'If that email is registered, a secure reset link has been issued.' };
  if (devToken) out.message += ' (Development mode: use this recovery code) ', out.devToken = devToken;
  return out;
});
route('POST', '/api/auth/reset', async (req) => {
  const b = await readJson(req);
  const row = q.get('SELECT * FROM reset_tokens WHERE token = ? AND used = 0', String(b.token || ''));
  if (!row || Date.now() - Date.parse(row.created_at.replace(' ', 'T') + 'Z') > 3600e3) throw err(400, 'This recovery code is invalid or expired.');
  if (String(b.password || '').length < 8) throw err(400, 'Password must be at least 8 characters.');
  if (String(b.password || '').length > 72) throw err(400, 'Password must be at most 72 characters.');
  q.run('UPDATE users SET password_hash = ? WHERE id = ?', hashPassword(b.password), row.user_id);
  q.run('UPDATE reset_tokens SET used = 1 WHERE token = ?', row.token);
  logActivity('system', 'password_reset_completed', `User #${row.user_id} password changed`);
  return { ok: true, message: 'Password updated. You can now sign in.' };
});

/* ---------------- enquiries (anti-fraud protected) ---------------- */
route('POST', '/api/enquiries', async (req, res) => {
  const ip = ipOf(req);
  if (!rateLimit('enq:' + ip, 6, 10 * 60e3)) throw err(429, 'You have submitted several enquiries recently. Please wait a little while.');
  const b = await readJson(req);
  if (b.website) return { ok: true }; // honeypot — silently accept bot spam
  const message = String(b.message || '').trim();
  if (message.length < 5) throw err(400, 'Please write a short message.');
  if (message.length > 4000) throw err(400, 'Message is too long.');
  if (!b.name || String(b.name).trim().length < 2) throw err(400, 'Please enter your name.');
  const email = String(b.email || '').trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw err(400, 'Please enter a valid email address.');
  let vehicle = null;
  if (b.vehicleId) {
    vehicle = q.get(`SELECT id, slug, brand, model, year, status FROM vehicles WHERE id = ?`, b.vehicleId);
    if (vehicle && !['published', 'reserved'].includes(vehicle.status)) vehicle = null;
  }
  const u = authUser(req);
  const dup = q.get(`SELECT id FROM enquiries WHERE ip = ? AND message = ? AND created_at > datetime('now','-30 minutes')`, ip, message);
  if (dup) return { ok: true, id: dup.id, message: 'Your enquiry has been received.' };
  const types = ['price', 'question', 'pictures', 'videos', 'inspection', 'testdrive', 'delivery', 'purchase'];
  const type = types.includes(b.type) ? b.type : 'question';
  const r = q.run(`INSERT INTO enquiries (vehicle_id, user_id, name, email, phone, type, message, ip, created_at)
    VALUES (?,?,?,?,?,?,?,?,?)`, vehicle ? vehicle.id : null, u ? u.id : null,
    String(b.name).trim(), email, String(b.phone || '').trim(), type, message, ip, now());
  if (u) sendNotification(u.id, 'Enquiry received', `Thanks ${u.name} — our team has received your enquiry${vehicle ? ` about the ${vehicle.brand} ${vehicle.model}` : ''} and will respond shortly.`, vehicle ? '/vehicles/' + vehicle.slug : '/');
  logActivity(email, 'enquiry_submitted', `${type} enquiry${vehicle ? ` — ${vehicle.brand} ${vehicle.model} (${vehicle.slug})` : ' (general)'}`);
  return { ok: true, id: r.lastInsertRowid, message: 'Thank you — your enquiry has been sent to our team. We respond within one business day.' };
});

/* ---------------- AI customer service ----------------
 * The AI assistant is the first point of contact for vehicle questions,
 * prices, availability, delivery, payments and reservations. Conversations
 * are stored in ai_conversations / ai_messages; enquiries collected by the
 * AI are saved with a generated reference number and reach the admin
 * dashboard. Knowledge comes only from the database/settings — the AI never
 * invents prices, stock, availability, delivery costs or payments.
 *
 * Sessions live in ai_conversations + ai_messages (the shared web-messaging
 * tables), with inbound/outbound directions; the assistant-facing API still
 * speaks 'user'/'ai' for history text. */

function aiGenRef() {
  const ts = new Date().toISOString().slice(2, 10).replaceAll('-', '');
  return 'AIC-' + ts + '-' + String(Math.floor(Math.random() * 9999)).padStart(4, '0');
}
const aiA = require('./ai-chat.cjs');
const aiConvRef = (conv) => (conv && conv.subject) ? conv.subject : ('AIC-' + String(conv && conv.id != null ? conv.id : '').slice(0, 6));
const aiDirUser = (d) => (d === 'inbound' ? 'user' : 'ai');
const aiMsg = (rows) => rows.map((m) => `${aiDirUser(m.direction) === 'user' ? 'Customer' : 'AI'}: ${m.body_text}`).join('\n');
function aiVeh(id) {
  return id ? q.get('SELECT * FROM vehicles WHERE id = ?', +id) : null;
}
function aiKnowledge(s, veh, vehs) {
  const media = veh && veh.id ? q.all('SELECT type,url,caption FROM media WHERE vehicle_id = ? ORDER BY id ASC LIMIT 6', veh.id) : [];
  const lines = ['BUSINESS FACTS (from settings)',
    `Company: ${s.company_name || 'DM Motor Group'}`,
    `Official email: ${s.email_sales || ''}`,
    `Hours: ${s.hours || ''}`,
    `Address: ${s.address_primary || ''}`,
    `Currency: ${s.currency || ''}`,
    `Payment policy: ${s.payment_info || 'Payments are made by bank transfer to our verified company account; our accounts team confirms every transfer by hand before the order is completed.'}`,
    `Reservation policy: a deposit applies against the purchase price; one vehicle may be held with a reservation; terms are confirmed in writing before any payment.`,
    `Delivery policy: our logistics partners arrange worldwide delivery; timing and cost are confirmed in writing by our team before payment.`,
    `Payment progress: completed purchases and payment statuses are tracked in the CRM and shown to the customer on their account dashboard (/account); our team keeps the full payment history on file.`,
    `Dealership-corrected notes (admin approved): ${s.ai_knowledge || ''}`,
  ];
  const mf = aiA.mediaFacts(media);
  if (mf) lines.push(mf);
  lines.push('');
  lines.push(aiA.vehicleFacts(veh));
  if (veh && veh.slug) lines.push('Vehicle page: https://dmmotorgroup.com/vehicles/' + veh.slug);
  lines.push('');
  lines.push(aiA.inventorySnapshot(vehs));
  return lines.join('\n');
}

route('POST', '/api/ai/start', async (req, res) => {
  const b = await readJson(req);
  let vehicle = null;
  const wid = b && b.vehicleId ? +b.vehicleId : null;
  if (wid) {
    const row = q.get("SELECT * FROM vehicles WHERE id = ? AND status IN ('published','reserved')", wid);
    if (row) vehicle = row;
  }
  const token = 'ai_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 12);
  const ref = aiGenRef();
  const r = q.run('INSERT INTO ai_conversations (reply_token, vehicle_id, status, subject, channel, created_at, updated_at) VALUES (?,?,?,?,?,?,?)',
    token, vehicle ? vehicle.id : null, 'open', ref, 'web', now(), now());
  const conv = q.get('SELECT * FROM ai_conversations WHERE id = ?', r.lastInsertRowid);
  logActivity('customer', 'ai_session_started', aiConvRef(conv));
  return json(res, 200, { sessionToken: token, sessionId: conv.id, referenceId: aiConvRef(conv) });
});

route('POST', '/api/ai/chat', async (req, res) => {
  const b = await readJson(req);
  const token = String(b && b.sessionToken || '').trim();
  if (!token) throw err(400, 'sessionToken is required.');
  const msg = String(b && b.message || '').trim().slice(0, 4000);
  if (!msg) throw err(400, 'Please write a message.');
  const s = Object.fromEntries(q.all('SELECT key, value FROM settings').map((r) => [r.key, r.value]));
  if (s.ai_assistant_enabled === '0') throw err(409, 'AI customer service is not enabled.');
  let conv = q.get('SELECT * FROM ai_conversations WHERE reply_token = ?', token);
  if (!conv) {
    const r = q.run('INSERT INTO ai_conversations (reply_token, vehicle_id, status, subject, channel, created_at, updated_at) VALUES (?,?,?,?,?,?,?)',
      token, b && b.vehicleId ? +b.vehicleId : null, 'open', aiGenRef(), 'web', now(), now());
    conv = q.get('SELECT * FROM ai_conversations WHERE id = ?', r.lastInsertRowid);
  }
  const sel = conv.id;
  const ref = aiConvRef(conv);
  q.run('INSERT INTO ai_messages (conversation_id, direction, body_text, created_at, updated_at) VALUES (?,?,?,?,?)', sel, 'inbound', msg, now(), now());
  const veh = q.get('SELECT * FROM vehicles WHERE id = ?', conv.vehicle_id);
  const vehs = q.all("SELECT brand, model, year, price, currency, status, slug FROM vehicles WHERE status IN ('published','reserved') ORDER BY price ASC LIMIT 200");
  const knowledge = aiKnowledge(s, veh, vehs);
  const history = q.all('SELECT direction, body_text FROM ai_messages WHERE conversation_id = ? ORDER BY created_at ASC, id ASC LIMIT 24', sel);
  const o = await aiA.aiChat({
    apiKey: s.ai_gemini_key,
    model: s.ai_model,
    system: aiA.systemPrompt(knowledge),
    messages: [{ role: 'user', text: `Conversation so far (oldest first):\n${aiMsg(history)}\n\nCustomer message: ${msg}` }],
  });
  const reply = String(o.reply || '').trim() || 'Thank you for your message — our team will reply to you by email shortly.';
  q.run('INSERT INTO ai_messages (conversation_id, direction, body_text, created_at, updated_at) VALUES (?,?,?,?,?)', sel, 'outbound', reply, now(), now());
  if (o.escalate) {
    q.run('UPDATE ai_conversations SET status = ?, escalated = 1, human_takeover = 1, message_count = (SELECT COUNT(*) FROM ai_messages WHERE conversation_id = ?), updated_at = ? WHERE id = ?',
      'open', sel, now(), sel);
    q.run('INSERT INTO enquiries (vehicle_id, name, email, type, message, status, reference_id, ip, created_at) VALUES (?,?,?,?,?,?,?,?,?)',
      conv.vehicle_id, String(b && b.name || '').trim(), String(b && b.email || '').trim(), 'ai_chat',
      `AI assistant session ${ref}: ${msg}`, 'new', ref, '', now());
    logActivity('system', 'ai_chat_escalation', ref);
  }
  const msgs = q.all('SELECT direction, body_text, created_at FROM ai_messages WHERE conversation_id = ? ORDER BY created_at ASC, id ASC', sel);
  return json(res, 200, { sessionId: sel, reply, escalated: !!o.escalate, messages: msgs.map((m) => ({ direction: aiDirUser(m.direction), body_text: m.body_text, created_at: m.created_at })) });
});

route('GET', '/api/ai/chat/:token', (req, res, m) => {
  const conv = q.get('SELECT * FROM ai_conversations WHERE reply_token = ?', m.token);
  if (!conv) return json(res, 404, { error: 'Session not found.' });
  const msgs = q.all('SELECT direction, body_text, created_at FROM ai_messages WHERE conversation_id = ? ORDER BY created_at ASC, id ASC', conv.id);
  return json(res, 200, { session: { id: conv.id, sessionToken: conv.reply_token, status: conv.status, escalated: !!conv.escalated, humanRequested: !!(conv.human_takeover || conv.human_requested), referenceId: aiConvRef(conv) }, messages: msgs.map((x) => ({ direction: aiDirUser(x.direction), body_text: x.body_text, created_at: x.created_at })) });
});

route('POST', '/api/ai/escalate', (req, res) => {
  return readJson(req).then((b) => {
    const token = String(b && b.sessionToken || '').trim();
    if (!token) throw err(400, 'sessionToken is required.');
    const conv = q.get('SELECT * FROM ai_conversations WHERE reply_token = ?', token);
    if (!conv) throw err(404, 'Session not found.');
    if (!(conv.escalated || conv.human_takeover)) {
      q.run('UPDATE ai_conversations SET status = ?, escalated = 1, human_takeover = 1, message_count = (SELECT COUNT(*) FROM ai_messages WHERE conversation_id = ?), updated_at = ? WHERE id = ?', 'open', conv.id, now(), conv.id);
      const ref = aiConvRef(conv);
      q.run('INSERT INTO enquiries (name, email, type, message, status, reference_id, ip, created_at) VALUES (?,?,?,?,?,?,?,?)',
        String(b && b.name || '').trim(), String(b && b.email || '').trim(), 'ai_chat',
        `AI assistant session ${ref}: customer requested a human representative.`, 'new', ref, '', now());
      logActivity('system', 'ai_chat_escalation', ref);
    }
    return json(res, 200, { ok: true, escalated: true, sessionId: conv.id, referenceId: aiConvRef(conv), officialEmail: (q.get('SELECT value FROM settings WHERE key = ?', 'email_sales') || {}).value || 'sales@dmmotorgroup.com' });
  }).catch((e) => json(res, e.status || 500, { error: e.message }));
});

route('GET', '/api/ai/sessions', (req, res, _m, url) => { staff(req);
  const status = url.searchParams.get('status') || '';
  const want = status === 'active' ? 'open' : status;
  const base = 'SELECT s.*, v.brand AS vehicle_brand, v.model AS vehicle_model FROM ai_conversations s LEFT JOIN vehicles v ON v.id = s.vehicle_id';
  let rows = want ? q.all(base + ' WHERE s.status = ? ORDER BY s.updated_at DESC LIMIT 200', want) : q.all(base + ' ORDER BY s.updated_at DESC LIMIT 200');
  const counts = Object.fromEntries(q.all('SELECT conversation_id AS session_id, COUNT(*) AS n FROM ai_messages GROUP BY conversation_id').map((r) => [r.session_id, r.n]));
  rows = rows.map((r) => ({ ...r, status: r.status === 'open' ? 'active' : r.status, vehicle: r.vehicle_brand ? `${r.vehicle_brand} ${r.vehicle_model}` : null, messageCount: counts[r.id] || 0 }));
  return json(res, 200, rows);
});

route('GET', '/api/ai/sessions/:id', (req, res, m) => { staff(req);
  const conv = q.get('SELECT * FROM ai_conversations WHERE id = ?', +m.id);
  if (!conv) return json(res, 404, { error: 'Not found' });
  const msgs = q.all('SELECT id, direction, body_text, created_at, corrected_by FROM ai_messages WHERE conversation_id = ? ORDER BY created_at ASC, id ASC', conv.id);
  const veh = q.get('SELECT brand, model, year, slug, status FROM vehicles WHERE id = ?', conv.vehicle_id);
  return json(res, 200, { session: { ...conv, vehicle: veh ? { brand: veh.brand, model: veh.model, year: veh.year, slug: veh.slug, status: veh.status } : null, referenceId: aiConvRef(conv) }, messages: msgs.map((x) => ({ ...x, direction: aiDirUser(x.direction) })) });
});

route('PUT', '/api/ai/sessions/:id', async (req, res, m) => { csrfGuard(req); requireAuth(req, ['admin']);
  const b = await readJson(req);
  const patch = {};
  if (typeof b.status === 'string') patch.status = b.status;
  if (typeof b.admin_note === 'string') patch.admin_note = b.admin_note.slice(0, 1000);
  if (Object.keys(patch).length) {
    q.run('UPDATE ai_conversations SET ' + Object.entries(patch).map(([k]) => `${k} = ?`).join(', ') + ', updated_at = ? WHERE id = ?', ...Object.values(patch), now(), +m.id);
  }
  return json(res, 200, { ok: true });
});

route('PUT', '/api/ai/messages/:id', async (req, res, m) => { csrfGuard(req); const u = requireAuth(req, ['admin']);
  const b = await readJson(req);
  if (typeof b.body_text !== 'string') throw err(400, 'body_text is required.');
  const mRow = q.get('SELECT * FROM ai_messages WHERE id = ?', +m.id);
  if (!mRow) throw err(404, 'Not found.');
  q.run('UPDATE ai_messages SET body_text = ?, corrected_by = ? WHERE id = ?', b.body_text.slice(0, 4000), u.email, +m.id);
  logActivity('admin', 'ai_message_corrected', `Session message #${mRow.id} (${mRow.direction}) corrected`);
  return json(res, 200, { ok: true });
});

route('GET', '/api/ai/settings', (req, res) => { staff(req);
  const rows = q.all("SELECT key, value FROM settings WHERE key LIKE 'ai_%'");
  return json(res, 200, Object.fromEntries(rows.map((r) => [r.key, r.value])));
});

route('PUT', '/api/ai/settings', (req, res, _m, url) => { csrfGuard(req); requireAuth(req, ['admin']);
  return readJson(req).then((b) => {
    const keys = ['ai_assistant_enabled', 'ai_provider', 'ai_model', 'ai_knowledge', 'ai_gemini_key'];
    for (const k of keys) if (typeof b[k] === 'string') q.run('INSERT INTO settings (key, value) VALUES (?,?) ON CONFLICT(key) DO UPDATE SET value = excluded.value', k, b[k]);
    logActivity('admin', 'ai_settings_updated', keys.join(', '));
    return json(res, 200, { ok: true });
  }).catch((e) => json(res, e.status || 500, { error: e.message }));
});

/* ====================================================================
   CUSTOMER CHAT (web messaging) — SQLite local implementation
   Mirrors the Supabase/Pages Functions chat routes so the chat works
   both locally and in production. =================================== */
const HOLDING_MSG = 'Thanks for your message — I\'ve noted it and our dealership team will confirm the details with you right here during showroom hours. While you wait, is there anything else you\'d like to know about our vehicles?';

function chatRandToken() {
  const bytes = crypto.getRandomValues(new Uint8Array(18));
  return [...bytes].map((b) => b.toString(16).padStart(2, '0')).join('');
}
function chatNow() { return new Date().toISOString(); }

function chatCreateOrGetConversation({ user = null, guestToken = '', vehicleId = null, name = '' }) {
  const vid = +vehicleId || null;
  const email = (user && user.email) ? String(user.email).trim().toLowerCase() : '';
  const token = String(guestToken || '').trim() || chatRandToken();

  if (email) {
    const rows = q.all('SELECT * FROM ai_conversations WHERE customer_email = ? AND channel = ? AND vehicle_id IS ? AND status != ? ORDER BY updated_at DESC LIMIT 1', email, 'web', vid, 'closed');
    if (rows.length) return { conversation: rows[0], created: false };
  } else {
    const rows = q.all('SELECT * FROM ai_conversations WHERE reply_token = ? AND channel = ? AND vehicle_id IS ? ORDER BY updated_at DESC LIMIT 1', token, 'web', vid);
    if (rows.length) return { conversation: rows[0], created: false };
  }

  let vehicle = null;
  if (vid) vehicle = q.get('SELECT brand,model,year FROM vehicles WHERE id = ?', vid);
  const subject = vehicle ? `Enquiry about ${vehicle.brand} ${vehicle.model} ${vehicle.year}` : 'General enquiry';
  const r = q.run(`INSERT INTO ai_conversations (reply_token, customer_email, customer_name, vehicle_id, subject, channel, status)
    VALUES (?,?,?,?,?,?,?)`, token, email, String(name || '').slice(0, 120), vid, subject, 'web', 'open');
  const conversation = q.get('SELECT * FROM ai_conversations WHERE id = ?', r.lastInsertRowid);
  return { conversation, created: true };
}

function chatAccessConversation({ user = null, guestToken = '', conversationId = '' }) {
  const id = String(conversationId || '').trim();
  if (!id) return null;
  const c = q.get('SELECT * FROM ai_conversations WHERE id = ?', id);
  if (!c) return null;
  const email = (user && user.email) ? String(user.email).trim().toLowerCase() : '';
  if (email && String(c.customer_email).toLowerCase() === email) return c;
  const token = String(guestToken || '').trim();
  if (token && c.reply_token && token === c.reply_token) return c;
  return null;
}

function chatMapMessage(m) {
  return {
    id: m.id,
    direction: m.direction,
    body: m.body_text,
    attachments: (() => { try { return JSON.parse(m.meta || '{}').attachments || []; } catch { return []; } })(),
    status: m.status,
    read: m.status === 'read',
    createdAt: m.created_at,
  };
}

/* Customer information protection: never store card numbers or passwords in a
 * conversation transcript. */
function chatSanitizeText(s) {
  return String(s || '')
    .replace(/\b(?:\d[ -]?){13,19}\b/g, '[number removed]')
    .replace(/\b(password|pin|cvv|card number)\s*[:=]\s*\S+/gi, '$1: [removed]');
}

function chatListMessages(conversationId, { after = 0, limit = 200 } = {}) {
  const rows = q.all('SELECT * FROM ai_messages WHERE conversation_id = ? ORDER BY created_at ASC, id ASC LIMIT ?', conversationId, Math.min(+limit || 200, 400));
  return (rows || []).filter((m) => !after || m.id > +after).map(chatMapMessage);
}

function chatAddCustomerMessage(conversation, { text = '', attachments = [] }) {
  const clean = chatSanitizeText(text).trim().slice(0, 8000);
  const files = (attachments || []).slice(0, 6);
  if (!clean && !files.length) throw err(400, 'Please write a message or attach a file.');
  /* idempotency: a double-tap or a retried request must not create a duplicate message */
  /* stored created_at uses SQLite datetime('now') — "YYYY-MM-DD HH:MM:SS" */
  const since = new Date(Date.now() - 8000).toISOString().replace('T', ' ').slice(0, 19);
  const dup = q.get("SELECT * FROM ai_messages WHERE conversation_id = ? AND direction = 'inbound' AND body_text = ? AND created_at >= ? ORDER BY id DESC LIMIT 1",
    conversation.id, clean, since);
  let dupAtt = [];
  try { dupAtt = JSON.parse((dup && dup.meta) || '{}').attachments || []; } catch {}
  if (dup && (!files.length || dupAtt.length === files.length)) return { msg: dup, duplicate: true };
  const r = q.run(`INSERT INTO ai_messages (conversation_id, direction, channel, from_email, body_text, status, meta)
    VALUES (?,?,?,?,?,?,?)`, conversation.id, 'inbound', 'web', conversation.customer_email || '', clean, 'sent', files.length ? JSON.stringify({ attachments: files }) : '{}');
  const msg = q.get('SELECT * FROM ai_messages WHERE id = ?', r.lastInsertRowid);
  q.run(`UPDATE ai_conversations SET updated_at = ?, last_direction = 'inbound', last_message_at = ?, message_count = message_count + 1 WHERE id = ?`, chatNow(), chatNow(), conversation.id);
  return { msg, duplicate: false };
}

function chatAddDealershipMessage(conversationId, { text = '', attachments = [], direction = 'outbound', status = 'sent' }) {
  const clean = String(text || '').trim().slice(0, 8000);
  const files = (attachments || []).slice(0, 6);
  const r = q.run(`INSERT INTO ai_messages (conversation_id, direction, channel, body_text, status, meta)
    VALUES (?,?,?,?,?,?)`, conversationId, direction, 'web', clean, status, files.length ? JSON.stringify({ attachments: files }) : '{}');
  const msg = q.get('SELECT * FROM ai_messages WHERE id = ?', r.lastInsertRowid);
  const ld = direction === 'internal' ? 'internal' : 'outbound';
  q.run(`UPDATE ai_conversations SET updated_at = ?, last_direction = ?, last_message_at = ? WHERE id = ?`, chatNow(), ld, chatNow(), conversationId);
  return msg;
}

function chatAdminListConversations({ status = '', limit = 50 } = {}) {
  let sql = `SELECT * FROM ai_conversations WHERE channel = 'web'`;
  const params = [];
  if (status) { sql += ` AND status = ?`; params.push(status); }
  sql += ` ORDER BY updated_at DESC LIMIT ?`;
  params.push(Math.min(+limit || 50, 100));
  const rows = q.all(sql, ...params);
  const ids = [...new Set((rows || []).map((r) => r.vehicle_id).filter(Boolean))];
  const vehicles = ids.length ? q.all(`SELECT id,brand,model,year,slug FROM vehicles WHERE id IN (${ids.map(() => '?').join(',')})`, ...ids) : [];
  const vmap = new Map((vehicles || []).map((v) => [v.id, v]));
  return (rows || []).map((c) => ({
    id: c.id,
    customerName: c.customer_name || 'Website visitor',
    customerEmail: c.customer_email || '',
    vehicleId: c.vehicle_id,
    vehicle: vmap.get(c.vehicle_id) || null,
    status: c.status,
    important: !!c.important,
    humanTakeover: !!c.human_takeover,
    escalated: !!c.escalated,
    escalationReason: c.escalation_reason || '',
    aiPaused: !!c.ai_paused,
    messageCount: c.message_count || 0,
    lastMessageAt: c.last_message_at,
    createdAt: c.created_at,
  }));
}

route('POST', '/api/chat/conversation', async (req, res) => {
  if (!rateLimit(`chatopen:${ipOf(req) || 'x'}`, 30, 10 * 60e3)) throw err(429, 'A lot of requests — please wait a moment.');
  const b = await readJson(req, 64 * 1024);
  const u = authUser(req);
  const vehicleId = +(b.vehicleId || 0) || null;
  if (vehicleId) {
    const vr = q.get('SELECT id FROM vehicles WHERE id = ?', vehicleId);
    if (!vr) throw err(404, 'Vehicle not found.');
  }
  const name = u && u.user_metadata ? (u.user_metadata.full_name || u.user_metadata.name || u.user_metadata.display_name || '') : '';
  const { conversation, created } = chatCreateOrGetConversation({ user: u, guestToken: String(b.token || ''), vehicleId, name });
  return {
    ok: true, created,
    conversationId: conversation.id,
    token: conversation.reply_token || null,
    subject: conversation.subject || '',
    vehicleId: conversation.vehicle_id || null,
    humanTakeover: !!conversation.human_takeover,
    escalated: !!conversation.escalated,
    aiPaused: !!conversation.ai_paused,
    status: conversation.status || 'open',
  };
});

route('GET', '/api/chat/poll', (req, res, _g, url) => {
  /* polling runs every 4s (150/10min); allow headroom for reconnects and multiple tabs */
  if (!rateLimit(`chatpoll:${ipOf(req) || 'x'}`, 400, 10 * 60e3)) throw err(429, 'Too many requests.');
  const u = authUser(req);
  const s = url.searchParams;
  const conversationId = String(s.get('conversationId') || '').trim();
  const guestToken = String(s.get('token') || '').trim();
  const access = chatAccessConversation({ user: u, guestToken, conversationId });
  if (!access) throw err(404, 'Conversation not found.');
  const after = +(s.get('after') || 0) || 0;
  /* reliable delivery: a delivered team reply is acknowledged when the customer polls */
  const sent = q.all("SELECT id FROM ai_messages WHERE conversation_id = ? AND direction = 'outbound' AND status = 'sent'", access.id);
  if (sent.length) {
    const ids = sent.map((r) => r.id);
    q.run(`UPDATE ai_messages SET status = 'delivered', updated_at = ? WHERE id IN (${ids.map(() => '?').join(',')})`, chatNow(), ...ids);
  }
  const messages = chatListMessages(access.id, { after });
  /* read receipts from the team's perspective: the highest customer message the
     team has opened in the admin dashboard */
  const rt = q.get("SELECT MAX(id) AS id FROM ai_messages WHERE conversation_id = ? AND direction = 'inbound' AND status = 'read'", access.id);
  return {
    ok: true, conversationId: access.id, status: access.status,
    humanTakeover: !!access.human_takeover, escalated: !!access.escalated, aiPaused: !!access.ai_paused,
    important: !!access.important, messages, readThrough: rt ? (+rt.id || 0) : 0,
  };
});

route('POST', '/api/chat/message', async (req, res) => {
  if (!rateLimit(`chatmsg:${ipOf(req) || 'x'}`, 30, 10 * 60e3)) throw err(429, 'You are sending messages very quickly — please wait a moment.');
  const b = await readJson(req, 4 * 1024 * 1024);
  const u = authUser(req);
  const conversationId = String(b.conversationId || '').trim();
  if (!conversationId) throw err(400, 'A conversation id is required.');
  const access = chatAccessConversation({ user: u, guestToken: String(b.token || ''), conversationId });
  if (!access) throw err(404, 'Conversation not found.');
  const attachments = (Array.isArray(b.attachments) ? b.attachments : []).slice(0, 6);
  const { msg, duplicate } = chatAddCustomerMessage(access, { text: b.text, attachments });
  if (duplicate) {
    /* idempotent retry: return the original message, no duplicate and no second reply */
    return { ok: true, messageId: msg.id, conversationId: access.id, duplicate: true, status: access.status, ai: { skipped: true, reason: 'duplicate' } };
  }

  /* AI reply — a real, context-aware answer grounded in dealership data.
   * The provider is retried by ai-chat.cjs; if it remains unavailable, one
   * professional notification is sent and the thread is flagged for the team. */
  const fresh = q.get('SELECT * FROM ai_conversations WHERE id = ?', access.id);
  const aiOff = q.get("SELECT value FROM settings WHERE key = 'ai_assistant_enabled'");
  const canReply = !fresh.ai_paused && !fresh.human_takeover && fresh.status !== 'closed' && (!aiOff || aiOff.value !== '0');
  let aiResult = { skipped: true, reason: 'paused' };
  if (canReply) {
    const s = Object.fromEntries(q.all('SELECT key, value FROM settings').map((r) => [r.key, r.value]));
    const veh = fresh.vehicle_id ? q.get('SELECT * FROM vehicles WHERE id = ?', fresh.vehicle_id) : null;
    const vehs = q.all("SELECT brand, model, year, price, currency, status, slug FROM vehicles WHERE status IN ('published','reserved') ORDER BY price ASC LIMIT 200");
    const knowledge = aiKnowledge(s, veh, vehs);
    const history = q.all('SELECT direction, body_text FROM ai_messages WHERE conversation_id = ? ORDER BY created_at ASC, id ASC LIMIT 24', access.id);
    try {
      const o = await aiA.aiChat({
        apiKey: s.ai_gemini_key || s.gemini_api_key || '',
        model: s.ai_model || s.gemini_model,
        system: aiA.systemPrompt(knowledge),
        messages: [{ role: 'user', text: `Conversation so far (oldest first):\n${aiMsg(history)}\n\nCustomer message: ${chatSanitizeText(b.text || '')}` }],
      });
      const reply = String(o.reply || '').trim();
      if (reply) {
        /* one notification only: never repeat the same service message per customer message */
        const lastOut = q.get("SELECT body_text, created_at FROM ai_messages WHERE conversation_id = ? AND direction = 'outbound' ORDER BY id DESC LIMIT 1", access.id);
        const repeated = lastOut && lastOut.body_text === reply && (Date.now() - Date.parse((lastOut.created_at || '').replace(' ', 'T') + 'Z')) < 15 * 60 * 1000;
        if (!repeated) chatAddDealershipMessage(access.id, { text: reply, direction: 'outbound', status: 'sent' });
        aiResult = { replied: true, escalated: !!o.escalate, suppressed: !!repeated };
        if (o.escalate) {
          q.run(`UPDATE ai_conversations SET escalated = 1, escalation_reason = 'ai_service_unavailable', updated_at = ? WHERE id = ?`, chatNow(), access.id);
          logActivity('system', 'chat_escalation', `conversation ${access.id}: AI service unavailable — review in admin`);
        }
      }
    } catch (e) {
      aiResult = { skipped: true, reason: 'provider_error' };
      logActivity('system', 'chat_ai_error', `conversation ${access.id}: ${String(e.message || 'error').slice(0, 120)}`);
    }
  }
  if (aiResult.skipped && aiResult.reason !== 'paused') {
    /* one professional note when no AI reply could be generated */
    const recent = q.all("SELECT id, body_text, created_at FROM ai_messages WHERE conversation_id = ? AND direction = 'outbound' ORDER BY id DESC LIMIT 1", access.id);
    let holdNeeded = true;
    if (recent.length) {
      const last = recent[0];
      const diff = Date.now() - Date.parse((last.created_at || '').replace(' ', 'T') + 'Z');
      if (last.body_text === HOLDING_MSG && diff < 15 * 60 * 1000) holdNeeded = false;
    }
    if (holdNeeded) {
      chatAddDealershipMessage(access.id, { text: HOLDING_MSG, direction: 'outbound', status: 'sent' });
      q.run(`UPDATE ai_conversations SET escalated = 1, escalation_reason = 'ai_disabled', updated_at = ? WHERE id = ?`, chatNow(), access.id);
      aiResult = { replied: false, skipped: true, reason: 'ai_disabled', fallback: true };
    }
  }

  const f2 = q.get('SELECT status,human_takeover,escalated,ai_paused,important,message_count FROM ai_conversations WHERE id = ?', access.id);
  return {
    ok: true, messageId: msg.id, conversationId: access.id,
    status: f2 ? f2.status : access.status,
    humanTakeover: !!(f2 ? f2.human_takeover : access.human_takeover),
    escalated: !!(f2 ? f2.escalated : access.escalated),
    aiPaused: !!(f2 ? f2.ai_paused : access.ai_paused),
    ai: aiResult,
  };
});

route('POST', '/api/chat/attachment', async (req, res) => {
  if (!rateLimit(`chatattach:${ipOf(req) || 'x'}`, 24, 10 * 60e3)) throw err(429, 'Too many uploads — please wait a moment.');
  const b = await readJson(req, 34 * 1024 * 1024);
  const u = authUser(req);
  const conversationId = String(b.conversationId || '').trim();
  const access = chatAccessConversation({ user: u, guestToken: String(b.token || ''), conversationId });
  if (!access) throw err(404, 'Conversation not found.');
  const mime = String(b.mimeType || '').slice(0, 80);
  const ext = { 'image/jpeg': '.jpg', 'image/png': '.png', 'image/webp': '.webp', 'video/mp4': '.mp4', 'video/webm': '.webm', 'video/quicktime': '.mov' }[mime] || '';
  if (!ext) throw err(415, 'That file type is not supported.');
  const raw = String(b.dataBase64 || '').replace(/^data:[^;]+;base64,/, '');
  if (!raw || raw.length > 34 * 1024 * 1024 * 1.4) throw err(413, 'The file is too large.');
  const bytes = Buffer.from(raw, 'base64');
  const isVideo = mime.startsWith('video/');
  if (bytes.length > (isVideo ? 24 * 1024 * 1024 : 6 * 1024 * 1024)) throw err(413, isVideo ? 'Videos must be 24 MB or smaller.' : 'Photos must be 6 MB or smaller.');
  const dir = path.join(UPLOADS, 'chat');
  fs.mkdirSync(dir, { recursive: true });
  const file = `chat-${Date.now().toString(36)}-${crypto.randomBytes(6).toString('hex')}${ext}`;
  fs.writeFileSync(path.join(dir, file), bytes);
  return { ok: true, attachment: { url: '/media/chat/' + file, kind: isVideo ? 'video' : 'image', mime, name: String(b.name || 'attachment').slice(0, 120), size: bytes.length } };
});

/* NOTE: the human-representative request flow has been removed. Conversations
 * are one seamless dealership experience; the team reviews all threads in the
 * admin dashboard and replies here directly. */

/* ---------------- admin chat routes ---------------- */
route('GET', '/api/admin/chat/conversations', (req) => {
  staff(req);
  const s = req.url ? new URL(req.url, 'http://x').searchParams : new URLSearchParams();
  return chatAdminListConversations({ status: String(s.get('status') || ''), limit: +(s.get('limit') || 50) });
});

route('GET', '/api/admin/chat/conversations/:id', (req, res, m) => {
  staff(req);
  const c = q.get('SELECT * FROM ai_conversations WHERE id = ?', m.id);
  if (!c) throw err(404, 'Conversation not found.');
  /* the team has now read the thread: mark customer messages as read so the
     customer sees an honest read receipt on their own messages */
  q.run("UPDATE ai_messages SET status = 'read', updated_at = ? WHERE conversation_id = ? AND direction = 'inbound' AND status IN ('sent','received','delivered')", chatNow(), c.id);
  const messages = chatListMessages(c.id, { limit: 500 });
  const vehicle = c.vehicle_id ? q.get('SELECT id,brand,model,year,slug,price,currency FROM vehicles WHERE id = ?', c.vehicle_id) : null;
  return { conversation: c, vehicle, messages };
});

route('POST', '/api/admin/chat/conversations/:id/reply', async (req, res, m) => {
  const u = staff(req);
  const id = String(m.id || '').trim();
  const c = q.get('SELECT * FROM ai_conversations WHERE id = ?', id);
  if (!c) throw err(404, 'Conversation not found.');
  const b = await readJson(req, 4 * 1024 * 1024);
  const text = String(b.text || '').trim();
  if (!text) throw err(400, 'A message is required.');
  chatAddDealershipMessage(id, { text, direction: 'outbound', status: 'sent' });
  q.run(`UPDATE ai_conversations SET human_takeover = 1, ai_paused = 1, updated_at = ?, last_direction = 'outbound', last_message_at = ? WHERE id = ?`, chatNow(), chatNow(), id);
  logActivity(u.email, 'chat_admin_reply', `manual reply in conversation ${id}`);
  return { ok: true };
});

route('POST', '/api/admin/chat/conversations/:id/takeover', async (req, res, m) => {
  const u = staff(req);
  const id = String(m.id || '').trim();
  const c = q.get('SELECT id FROM ai_conversations WHERE id = ?', id);
  if (!c) throw err(404, 'Conversation not found.');
  const b = await readJson(req, 16 * 1024);
  const on = b.on !== false;
  q.run(`UPDATE ai_conversations SET human_takeover = ${on ? 1 : 0}, ai_paused = ${on ? 1 : 0}, updated_at = ? WHERE id = ?`, chatNow(), id);
  logActivity(u.email, 'chat_takeover', `conversation ${id} → ${on ? 'human' : 'AI'}`);
  return { ok: true, humanTakeover: on };
});

route('POST', '/api/admin/chat/conversations/:id/important', async (req, res, m) => {
  const u = staff(req);
  const id = String(m.id || '').trim();
  const b = await readJson(req, 16 * 1024).catch(() => ({}));
  const important = b.important !== undefined ? !!b.important : true;
  q.run(`UPDATE ai_conversations SET important = ${important ? 1 : 0} WHERE id = ?`, id);
  logActivity(u.email, 'chat_important', `conversation ${id} → important=${important}`);
  return { ok: true, important };
});

route('POST', '/api/admin/chat/conversations/:id/close', async (req, res, m) => {
  const u = staff(req);
  const id = String(m.id || '').trim();
  const c = q.get('SELECT id FROM ai_conversations WHERE id = ?', id);
  if (!c) throw err(404, 'Conversation not found.');
  const b = await readJson(req, 16 * 1024);
  const close = b.close !== false;
  q.run(`UPDATE ai_conversations SET status = ${close ? "'closed'" : "'open'"}, updated_at = ? WHERE id = ?`, chatNow(), id);
  logActivity(u.email, 'chat_close', `conversation ${id} → ${close ? 'closed' : 'reopened'}`);
  return { ok: true, status: close ? 'closed' : 'open' };
});
// INSERT_POINT
/* ====================================================================
   VEHICLE PURCHASE & PAYMENT SYSTEM
   Customer-facing purchase flow and admin sales/payments management.
   ==================================================================== */

const PURCHASE_STATUSES = ['reserved', 'payment_awaiting', 'partially_paid', 'paid', 'completed', 'cancelled', 'refunded'];
const PAYMENT_TYPES = ['deposit', 'instalment', 'full_payment', 'balance'];
const PAYMENT_STATUSES = ['pending', 'awaiting_verification', 'under_verification', 'verified', 'rejected', 'failed', 'refunded'];
/* customer-facing labels for each payment status
 * (Awaiting Payment / Payment Submitted / Under Verification / Paid / Rejected) */
const PAYMENT_STATUS_LABELS = {
  pending: 'Awaiting Payment',
  awaiting_verification: 'Payment Submitted',
  under_verification: 'Under Verification',
  verified: 'Payment Verified',
  rejected: 'Payment Rejected',
  failed: 'Payment Rejected',
  refunded: 'Refunded',
};
const PAYMENT_STATUS_LABEL = (s) => PAYMENT_STATUS_LABELS[s] || (s || '').replace(/_/g, ' ');

/* ---- ten-stage order tracker (local mirror of shared/order-stages.js) ---- */
const ORDER_STAGES_LOCAL = [
  { key: 'enquiry_received', label: 'Enquiry received', customer: 'We have received your order and recorded your details.' },
  { key: 'availability_confirmed', label: 'Vehicle availability confirmed', customer: 'The vehicle is confirmed as available.' },
  { key: 'invoice_issued', label: 'Invoice issued', customer: 'Your order reference and payment instructions have been issued.' },
  { key: 'payment_awaiting', label: 'Payment awaiting verification', customer: 'We have your payment confirmation and are checking it against our bank account.' },
  { key: 'payment_confirmed', label: 'Payment confirmed', customer: 'Your payment has been verified and confirmed. Your receipt is available to download.' },
  { key: 'preparation', label: 'Vehicle preparation', customer: 'The vehicle is being prepared: service check, detailing and document checks.' },
  { key: 'documentation', label: 'Documentation', customer: 'The purchase agreement, export documents and the vehicle file are being completed.' },
  { key: 'shipping', label: 'Shipping or delivery arranged', customer: 'The carrier, insurance and route have been agreed with you in writing.' },
  { key: 'in_transit', label: 'In transit', customer: 'Your vehicle is on its way. Tracking details are recorded on the order.' },
  { key: 'delivered', label: 'Delivered', customer: 'The vehicle has been handed over with the keys and documents.' },
];
const orderStageIndexLocal = (key) => Math.max(0, ORDER_STAGES_LOCAL.findIndex((s) => s.key === key));
const orderStageByKeyLocal = (key) => ORDER_STAGES_LOCAL.find((s) => s.key === key) || ORDER_STAGES_LOCAL[0];
const DELIVERY_METHODS_LOCAL = ['collection', 'delivery_quoted', 'international_shipping'];

/* order extras (delivery method/address, explicit stage + history) live in
 * the settings table as JSON, so no schema change is needed — the same
 * durable pattern as sourcing requests and AI discovery records. */
function orderMetaGet(ref) {
  try { return JSON.parse(q.get('SELECT value FROM settings WHERE key = ?', 'order_meta:' + String(ref || '').toLowerCase())?.value || '{}'); } catch { return {}; }
}
function orderMetaSave(ref, patch) {
  const meta = { ...orderMetaGet(ref), ...patch };
  q.run('INSERT INTO settings (key,value) VALUES (?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value', 'order_meta:' + String(ref).toLowerCase(), JSON.stringify(meta));
  return meta;
}
function derivePurchaseStage(p, meta) {
  if (meta && meta.stage && ORDER_STAGES_LOCAL.some((s) => s.key === meta.stage)) return meta.stage;
  const pays = q.all('SELECT status, verified_at FROM purchase_payments WHERE purchase_id = ?', p.id);
  if (pays.some((x) => x.status === 'verified')) return 'payment_confirmed';
  if (pays.some((x) => ['awaiting_verification', 'under_verification'].includes(x.status))) return 'payment_awaiting';
  if (p.status === 'completed' || p.delivery_status === 'delivered') return 'delivered';
  return 'invoice_issued';
}
function purchaseTracking(p, meta, stage) {
  const idx = orderStageIndexLocal(stage);
  const hist = {};
  for (const h of ((meta && meta.stageHistory) || [])) if (h && h.key && !hist[h.key]) hist[h.key] = h.at || '';
  if (!hist.enquiry_received && p.created_at) hist.enquiry_received = p.created_at;
  const verified = q.get("SELECT verified_at FROM purchase_payments WHERE purchase_id = ? AND status = 'verified' ORDER BY id ASC LIMIT 1", p.id);
  if (!hist.payment_confirmed && verified && verified.verified_at) hist.payment_confirmed = verified.verified_at;
  return ORDER_STAGES_LOCAL.map((s, i) => ({
    key: s.key, label: s.label,
    state: i < idx ? 'done' : i === idx ? 'current' : 'todo',
    at: hist[s.key] || '',
  }));
}
/* Best-effort customer email (Resend first, then Brevo, using the same
 * server-side settings as production). Never throws and never blocks an
 * order: if no provider is configured the failure is logged honestly. */
async function sendMailLocal(to, subject, text) {
  const recipient = String(to || '').trim();
  if (!recipient || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(recipient)) return { sent: false, reason: 'no valid recipient' };
  const fromEmail = (getSetting('from_email') || 'sales@dmmotorgroup.com').trim();
  const from = `DM Motor Group <${fromEmail}>`;
  const resendKey = getSetting('resend_api_key');
  const brevoKey = getSetting('brevo_api_key');
  try {
    if (resendKey) {
      const r = await fetch('https://api.resend.com/emails', {
        method: 'POST',
        headers: { Authorization: `Bearer ${resendKey}`, 'content-type': 'application/json' },
        body: JSON.stringify({ from, to: recipient, subject, text }),
      });
      const j = await r.json().catch(() => ({}));
      if (r.ok && j.id) { logActivity('system', 'email_sent', `${subject} -> ${recipient} (resend)`); return { sent: true, provider: 'resend' }; }
      throw new Error(`Resend ${r.status}: ${(j && (j.message || j.error)) || 'rejected'}`);
    }
    if (brevoKey) {
      const r = await fetch('https://api.brevo.com/v3/smtp/email', {
        method: 'POST',
        headers: { 'api-key': brevoKey, 'content-type': 'application/json', accept: 'application/json' },
        body: JSON.stringify({ sender: { email: fromEmail, name: 'DM Motor Group' }, to: [{ email: recipient }], subject, textContent: text }),
      });
      const j = await r.json().catch(() => ({}));
      if (r.ok && j.messageId) { logActivity('system', 'email_sent', `${subject} -> ${recipient} (brevo)`); return { sent: true, provider: 'brevo' }; }
      throw new Error(`Brevo ${r.status}: ${(j && (j.message || j.code)) || 'rejected'}`);
    }
    throw new Error('No email provider key is configured (resend_api_key / brevo_api_key).');
  } catch (e) {
    logActivity('system', 'email_failed', `${subject} -> ${recipient}: ${String(e.message || e).slice(0, 200)}`);
    return { sent: false, reason: String(e.message || e) };
  }
}
function notifyPurchase(p, subject, text, notifBody) {
  if (!p) return;
  if (p.customer_id) { try { sendNotification(p.customer_id, subject, notifBody || String(text).slice(0, 200), '/account'); } catch {} }
  if (p.customer_email) sendMailLocal(p.customer_email, subject, text).catch(() => {});
}
function purchaseVehicleTitle(p) {
  const v = p && p.vehicle_id ? q.get('SELECT brand,model,year FROM vehicles WHERE id = ?', p.vehicle_id) : null;
  return v ? `${v.brand} ${v.model} ${v.year}` : 'your vehicle';
}

function genRef(prefix) {
  const ts = Date.now().toString(36);
  const rand = Math.random().toString(36).slice(2, 8);
  return `${prefix.toLowerCase()}-${ts}-${rand}`;
}

/* ---- customer: payment terms for a vehicle ---- */
route('GET', '/api/purchase/terms/:vehicleId', (req, res, m) => {
  const vid = +m.vehicleId;
  const v = q.get('SELECT * FROM vehicles WHERE id = ?', vid);
  if (!v) throw err(404, 'Vehicle not found.');
  const terms = q.get('SELECT * FROM vehicle_payment_terms WHERE vehicle_id = ?', vid);
  const price = Number(v.price || 0);
  const depositPercent = terms ? Number(terms.deposit_percent) : 10;
  const depositAmount = price > 0 ? Math.round((price * depositPercent) / 100 * 100) / 100 : 0;
  return {
    vehicleId: v.id,
    price, currency: v.currency,
    purchaseEnabled: terms ? !!terms.purchase_enabled : v.status === 'published',
    instalmentAllowed: terms ? !!terms.instalment_allowed : false,
    depositRequired: terms ? !!terms.deposit_required : false,
    depositAmount,
    depositPercent,
    depositMinAmount: terms ? Number(terms.deposit_min_amount) : 0,
    depositRefundable: terms ? !!terms.deposit_refundable : true,
    refundWindowDays: terms ? Number(terms.deposit_refund_window_days) : 7,
    reservationExpiryDays: terms ? Number(terms.reservation_expiry_days) : 14,
    status: v.status,
  };
});

/* ---- customer: start a purchase ---- */
route('POST', '/api/purchase/start', async (req, res) => {
  const u = requireAuth(req);
  const b = await readJson(req, 16 * 1024);
  const vehicleId = +(b.vehicleId || 0);
  const paymentType = String(b.paymentType || 'deposit');
  if (!PAYMENT_TYPES.includes(paymentType)) throw err(400, 'Invalid payment type.');
  const v = q.get('SELECT * FROM vehicles WHERE id = ?', vehicleId);
  if (!v) throw err(404, 'Vehicle not found.');
  if (v.status !== 'published') throw err(400, 'This vehicle is not available for purchase.');
  const terms = q.get('SELECT * FROM vehicle_payment_terms WHERE vehicle_id = ?', vehicleId);
  if (terms && !terms.purchase_enabled) throw err(400, 'Purchasing is not enabled for this vehicle.');

  const price = Number(v.price || 0);
  const depositPercent = terms ? Number(terms.deposit_percent) : 10;
  const depositAmount = price > 0 ? Math.round((price * depositPercent) / 100 * 100) / 100 : 0;
  const amountToPay = paymentType === 'full_payment' ? price : depositAmount;
  if (price > 0 && amountToPay <= 0) throw err(400, 'Invalid purchase amount.');

  const reference = genRef('PUR');
  const expiry = terms ? new Date(Date.now() + Number(terms.reservation_expiry_days) * 86400e3).toISOString() : null;
  const initialStatus = paymentType === 'full_payment' ? 'payment_awaiting' : 'reserved';

  q.run(`INSERT INTO vehicle_purchases (purchase_reference, vehicle_id, customer_id, customer_name, customer_email,
    vehicle_price, currency, deposit_amount, total_paid, status, payment_method, reservation_expires_at, created_at, updated_at)
    VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
    reference, vehicleId, u.id, String(u.name || u.email), String(u.email || ''),
    price, v.currency, depositAmount, 0, initialStatus, 'bank_transfer', expiry,
    new Date().toISOString(), new Date().toISOString());
  const purchase = q.get('SELECT * FROM vehicle_purchases WHERE purchase_reference = ?', reference);

  const payRef = genRef('PAY');
  q.run(`INSERT INTO purchase_payments (purchase_id, payment_reference, amount, currency, payment_type, status, payment_method, created_at, updated_at)
    VALUES (?,?,?,?,?,?,?,?,?)`,
    purchase.id, payRef, amountToPay, v.currency, paymentType, 'pending', 'bank_transfer',
    new Date().toISOString(), new Date().toISOString());

  logActivity(u.email, 'purchase_started', `purchase ${reference} for vehicle #${vehicleId}`);
  return {
    ok: true,
    purchaseReference: reference,
    purchaseId: purchase.id,
    vehiclePrice: price,
    currency: v.currency,
    depositAmount,
    amountToPay,
    paymentType,
    status: initialStatus,
    reservationExpiresAt: expiry,
  };
});

/* ---- customer: list my purchases ---- */
route('GET', '/api/purchases/mine', (req) => {
  const u = requireAuth(req);
  const rows = q.all('SELECT * FROM vehicle_purchases WHERE customer_id = ? ORDER BY created_at DESC', u.id);
  return rows.map((p) => {
    const v = q.get('SELECT brand,model,year,slug,price,currency FROM vehicles WHERE id = ?', p.vehicle_id);
    const balance = Number(p.vehicle_price) - Number(p.total_paid);
    const pct = p.vehicle_price > 0 ? Math.round((Number(p.total_paid) / Number(p.vehicle_price)) * 100) : 0;
    return { ...p, vehicle: v, balance: balance > 0 ? balance : 0, paymentPercent: pct, fullyPaid: balance <= 0 };
  });
});

/* Local mirror of the production "my orders" view used by the account pages. */
route('GET', '/api/my/orders', (req) => {
  const u = requireAuth(req);
  const rows = q.all('SELECT * FROM vehicle_purchases WHERE customer_id = ? ORDER BY created_at DESC', u.id);
  return rows.map((p) => {
    const v = q.get('SELECT brand,model,year,slug,price,currency FROM vehicles WHERE id = ?', p.vehicle_id) || {};
    const last = q.get('SELECT * FROM purchase_payments WHERE purchase_id = ? ORDER BY id DESC LIMIT 1', p.id) || {};
    const confirmed = last.status === 'verified';
    const meta = orderMetaGet(p.purchase_reference);
    const stage = derivePurchaseStage(p, meta);
    return {
      id: p.id, type: 'purchase', status: p.status, amount: Number(p.vehicle_price || 0), currency: p.currency,
      createdAt: p.created_at, vehicleTitle: v.brand ? `${v.brand} ${v.model} ${v.year}` : '', vehicleSlug: v.slug || '',
      reference: p.purchase_reference, paymentMethod: last.payment_method === 'flutterwave' ? 'flutterwave' : 'bank_transfer',
      transactionReference: last.transaction_reference || '', stageLabel: orderStageByKeyLocal(stage).label,
      stage, stageIndex: orderStageIndexLocal(stage), tracking: purchaseTracking(p, meta, stage),
      deliveryMethod: meta.deliveryMethod || 'delivery_quoted',
      delivery: { address: meta.address || '', city: meta.city || '', state: meta.state || '', zip: meta.zip || '', country: meta.country || '', notes: meta.notes || '', phone: meta.phone || '' },
      payment: last.id ? {
        reference: p.purchase_reference, status: confirmed ? 'confirmed' : (last.status || 'awaiting_payment'),
        statusLabel: confirmed ? 'Confirmed' : 'Awaiting Bank Transfer Verification',
        bankName: '', accountNumber: '', submittedAt: last.created_at, hasReceipt: false,
        method: last.payment_method === 'flutterwave' ? 'flutterwave' : 'bank_transfer',
      } : null,
    };
  });
});

/* ---- customer: view own purchase ---- */
route('GET', '/api/purchase/view/:reference', (req, res, m) => {
  const u = requireAuth(req);
  const ref = String(m.reference || '').trim();
  const p = q.get('SELECT * FROM vehicle_purchases WHERE purchase_reference = ?', ref);
  if (!p) throw err(404, 'Purchase not found.');
  if (String(p.customer_id) !== String(u.id) && u.role !== 'admin' && u.role !== 'manager') throw err(403, 'Not your purchase.');
  const v = q.get('SELECT brand,model,year,slug,vin,status FROM vehicles WHERE id = ?', p.vehicle_id);
  const payments = q.all('SELECT * FROM purchase_payments WHERE purchase_id = ? ORDER BY created_at DESC', p.id);
  const balance = Number(p.vehicle_price) - Number(p.total_paid);
  const pct = p.vehicle_price > 0 ? Math.round((Number(p.total_paid) / Number(p.vehicle_price)) * 100) : 0;
  const terms = q.get('SELECT * FROM vehicle_payment_terms WHERE vehicle_id = ?', p.vehicle_id);
  return {
    purchase: { ...p, vehicle: v, balance: balance > 0 ? balance : 0, paymentPercent: pct, fullyPaid: balance <= 0 },
    payments: payments.map((pm) => ({ ...pm })),
    terms,
  };
});

/* ---- customer: record a payment ---- */
route('POST', '/api/purchase/:reference/payment', async (req, res, m) => {
  const u = requireAuth(req);
  const ref = String(m.reference || '').trim();
  const p = q.get('SELECT * FROM vehicle_purchases WHERE purchase_reference = ?', ref);
  if (!p) throw err(404, 'Purchase not found.');
  if (String(p.customer_id) !== String(u.id)) throw err(403, 'Not your purchase.');
  if (p.status === 'completed' || p.status === 'cancelled' || p.status === 'refunded') throw err(400, 'This purchase cannot accept further payments.');

  const b = await readJson(req, 16 * 1024);
  const amount = +(b.amount || 0);
  const paymentType = String(b.paymentType || 'instalment');
  if (!PAYMENT_TYPES.includes(paymentType)) throw err(400, 'Invalid payment type.');
  if (amount <= 0) throw err(400, 'Amount must be greater than zero.');

  const balance = Number(p.vehicle_price) - Number(p.total_paid);
  if (amount > balance + 1) throw err(400, 'Amount exceeds the outstanding balance.');

  const payRef = genRef('PAY');
  q.run(`INSERT INTO purchase_payments (purchase_id, payment_reference, amount, currency, payment_type, status, payment_method, created_at, updated_at)
    VALUES (?,?,?,?,?,?,?,?,?)`,
    p.id, payRef, amount, p.currency, paymentType, 'awaiting_verification', 'bank_transfer',
    new Date().toISOString(), new Date().toISOString());

  logActivity(u.email, 'purchase_payment_submitted', `purchase ${ref} payment ${payRef} ${amount}`);
  return {
    ok: true,
    paymentReference: payRef,
    amount,
    status: 'awaiting_verification',
    statusLabel: PAYMENT_STATUS_LABEL('awaiting_verification'),
    message: 'Payment submitted. Our team will verify the transfer and confirm by hand.',
  };
});

/* ---------- customer: online card payment (Flutterwave hosted checkout) ---------- */

function getSetting(key) {
  const r = q.get('SELECT value FROM settings WHERE key = ?', key);
  return r ? String(r.value || '').trim() : '';
}

/* Online payments are on only when the dealership saved Flutterwave plus its
 * server-side secret — the secret itself is never exposed to customer routes. */
function onlinePaymentConfig() {
  const provider = getSetting('payment_provider');
  const secret = getSetting('flutterwave_secret_key');
  const cards = getSetting('card_payments_enabled') !== 'no';
  return (provider === 'flutterwave' && cards && secret) ? { provider, secret } : null;
}

/* Flutterwave v3 charges amounts in minor units (kobo for NGN, cents for USD):
 * scale the major-unit amount the customer entered into minor units. */
function flutterwaveAmountMinor(amount, currency) {
  const a = Math.max(Number(amount) || 0, 0);
  const scale = String(currency || '').toUpperCase() === 'JPY' ? 1 : 100;
  return Math.max(Math.round(a * scale), 1);
}

/* Flutterwave API base — production default; tests can point the local server
 * at a mock by setting the FLUTTERWAVE_API_BASE environment variable. */
function flutterwaveApiBase() {
  const envBase = (typeof process !== 'undefined' && process.env && process.env.FLUTTERWAVE_API_BASE) || '';
  return String(envBase || 'https://api.flutterwave.com').replace(/\/+$/, '');
}

/* Create the hosted checkout: POST /v3/payments → { data: { link } } */
async function createFlutterwaveCheckout(cfg, { txRef, amountMinor, currency, customerEmail, customerName, customerPhone, redirectUrl, productName }) {
  const r = await fetch(flutterwaveApiBase() + '/v3/payments', {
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
    throw Object.assign(err(502, (data && data.message) || 'Could not start the payment — please try again.'), { expose: true });
  }
  return { link };
}

/* Verify a transaction with Flutterwave by the reference we generated:
 * GET /v3/transactions/verify_by_reference?tx_ref=... → { data: { status, ... } } */
async function verifyFlutterwaveTransaction(cfg, reference) {
  const r = await fetch(flutterwaveApiBase() + '/v3/transactions/verify_by_reference?tx_ref=' + encodeURIComponent(reference), {
    headers: { 'Authorization': `Bearer ${cfg.secret}` },
  });
  const data = await r.json().catch(() => ({}));
  if (!r.ok) throw Object.assign(err(502, 'Could not verify the payment.'), { expose: true });
  return (data && data.data) || {};
}

route('POST', '/api/purchase/:reference/pay/online', async (req, res, m) => {
  const u = requireAuth(req);
  const ref = String(m.reference || '').trim();
  const p = q.get('SELECT * FROM vehicle_purchases WHERE purchase_reference = ?', ref);
  if (!p) throw err(404, 'Purchase not found.');
  if (String(p.customer_id) !== String(u.id)) throw err(403, 'Not your purchase.');
  const cfg = onlinePaymentConfig();
  if (!cfg) throw err(503, 'Online card payments are not available at the moment. Please contact our team or pay by bank transfer.');
  if (p.status === 'completed' || p.status === 'cancelled' || p.status === 'refunded') throw err(400, 'This purchase is already finished.');
  const v = q.get('SELECT brand, model, year, slug FROM vehicles WHERE id = ?', p.vehicle_id);
  const balance = Number(p.vehicle_price || 0) - Number(p.total_paid || 0);
  if (balance <= 0) throw err(400, 'This purchase is already fully paid.');

  /* Flutterwave creates a hosted checkout page — the browser is sent there and
   * the payment is charged through Flutterwave's own UI, with cards, bank
   * transfers and other supported methods. */
  const origin = new URL(req.url, 'http://x').origin;
  const slug = v && v.slug ? v.slug : String(p.vehicle_id);
  const session = await createFlutterwaveCheckout(cfg, {
    txRef: ref,
    amountMinor: flutterwaveAmountMinor(balance, p.currency),
    currency: p.currency,
    customerEmail: String(p.customer_email || u.email || ''),
    customerName: String(u.name || p.customer_name || ''),
    customerPhone: String(u.phone || ''),
    redirectUrl: `${origin}/vehicles/${encodeURIComponent(slug)}?dm_paid=${encodeURIComponent(ref)}`,
    productName: v ? `${v.brand} ${v.model} ${v.year}` : 'Vehicle',
  });
  logActivity(u.email, 'online_payment_started', `purchase ${ref} flutterwave`);
  return { ok: true, provider: 'flutterwave', redirectUrl: session.link, amount: balance, currency: p.currency || 'USD', reference: ref };
});

route('POST', '/api/purchase/:reference/pay/online/confirm', async (req, res, m) => {
  const u = requireAuth(req);
  const ref = String(m.reference || '').trim();
  const p = q.get('SELECT * FROM vehicle_purchases WHERE purchase_reference = ?', ref);
  if (!p) throw err(404, 'Purchase not found.');
  if (String(p.customer_id) !== String(u.id)) throw err(403, 'Not your purchase.');
  const cfg = onlinePaymentConfig();
  if (!cfg) throw err(503, 'Online card payment is not available.');

  /* Ask Flutterwave (the backend) whether the payment succeeded — never on
   * the strength of the redirect alone. */
  const tx = await verifyFlutterwaveTransaction(cfg, ref);
  if (String(tx.status) !== 'successful') {
    return { ok: true, status: 'pending', message: 'The card payment is still completing — you will be back when it is done.' };
  }

  /* idempotent: a confirmed Flutterwave payment is recorded once, even on retry */
  const already = q.get('SELECT id FROM purchase_payments WHERE purchase_id = ? AND payment_method = ? AND status = ?', p.id, 'flutterwave', 'verified');
  if (already) {
    const rc = q.get('SELECT receipt_number FROM payment_receipts WHERE purchase_id = ? ORDER BY issued_at DESC LIMIT 1', p.id);
    return { ok: true, status: p.status || 'paid', amount: Number(p.total_paid || 0), receipt: rc ? String(rc.receipt_number) : '' };
  }

  /* Flutterwave reports the charged amount in minor units; the order stores the major unit */
  const amount = Math.max(Math.abs(Number(tx.amount) || 0) / 100, 0);
  const now = new Date().toISOString();
  let paymentId;
  const pending = q.get('SELECT * FROM purchase_payments WHERE purchase_id = ? AND status = ? ORDER BY id DESC LIMIT 1', p.id, 'pending');
  if (pending) {
    /* the pending payment row created at purchase start becomes the verified
     * Flutterwave payment — one payment per purchase, updated in place */
    q.run(`UPDATE purchase_payments SET status = 'verified', payment_method = 'flutterwave', transaction_reference = ?, verified_at = ?, verified_by = ? WHERE id = ?`,
      String(tx.flw_ref || ref), now, u.email, pending.id);
    paymentId = pending.id;
  } else {
    const payRef = genRef('PAY');
    const ins = q.run(`INSERT INTO purchase_payments (purchase_id, payment_reference, amount, currency, payment_type, status, payment_method, transaction_reference, verified_at, verified_by, created_at, updated_at)
      VALUES (?,?,?,?,?,?,?,?,?,?,?,?)`,
      p.id, payRef, amount, p.currency || 'USD', 'balance', 'verified', 'flutterwave', String(tx.flw_ref || ref), now, u.email, now, now);
    paymentId = ins.lastInsertRowid;
  }
  const newTotal = Number(p.total_paid || 0) + amount;
  const newStatus = newTotal >= Number(p.vehicle_price || 0) ? 'paid' : 'partially_paid';
  q.run(`UPDATE vehicle_purchases SET total_paid = ?, status = ?, updated_at = ? WHERE id = ?`, newTotal, newStatus, new Date().toISOString(), p.id);
  const receiptNumber = genRef('REC');
  q.run(`INSERT INTO payment_receipts (purchase_id, payment_id, receipt_number, amount, currency, issued_at)
    VALUES (?,?,?,?,?,?)`, p.id, paymentId, receiptNumber, amount, p.currency || 'USD', new Date().toISOString());
  logActivity(u.email, 'online_payment_confirmed', `purchase ${ref} flutterwave amount ${amount}`);
  return { ok: true, status: newStatus, amount, receipt: receiptNumber };
});

/* ---- customer: receipt ---- */
route('GET', '/api/purchase/:reference/receipt', (req, res, m) => {
  const u = requireAuth(req);
  const ref = String(m.reference || '').trim();
  const p = q.get('SELECT * FROM vehicle_purchases WHERE purchase_reference = ?', ref);
  if (!p) throw err(404, 'Purchase not found.');
  if (String(p.customer_id) !== String(u.id) && u.role !== 'admin' && u.role !== 'manager') throw err(403, 'Not your purchase.');
  const receipt = q.get('SELECT * FROM payment_receipts WHERE purchase_id = ? ORDER BY issued_at DESC LIMIT 1', p.id);
  if (!receipt) throw err(404, 'No receipt issued yet.');
  return { receipt, purchase: p };
});

/* ============ ADMIN: purchase & payment management ============ */

route('GET', '/api/admin/purchases', (req) => {
  staff(req);
  const s = req.url ? new URL(req.url, 'http://x').searchParams : new URLSearchParams();
  const status = s.get('status') || '';
  const where = status ? 'WHERE status = ?' : '';
  const params = status ? [status] : [];
  const rows = q.all(`SELECT * FROM vehicle_purchases ${where} ORDER BY created_at DESC LIMIT 500`, ...params);
  return rows.map((p) => {
    const v = q.get('SELECT brand,model,year,slug FROM vehicles WHERE id = ?', p.vehicle_id);
    const balance = Number(p.vehicle_price) - Number(p.total_paid);
    const pct = p.vehicle_price > 0 ? Math.round((Number(p.total_paid) / Number(p.vehicle_price)) * 100) : 0;
    return { ...p, vehicle: v, balance: balance > 0 ? balance : 0, paymentPercent: pct, fullyPaid: balance <= 0 };
  });
});

route('GET', '/api/admin/purchases/:id', (req, res, m) => {
  staff(req);
  const p = q.get('SELECT * FROM vehicle_purchases WHERE id = ?', m.id);
  if (!p) throw err(404, 'Purchase not found.');
  const v = q.get('SELECT * FROM vehicles WHERE id = ?', p.vehicle_id);
  const payments = q.all('SELECT * FROM purchase_payments WHERE purchase_id = ? ORDER BY created_at DESC', p.id);
  const balance = Number(p.vehicle_price) - Number(p.total_paid);
  return { purchase: { ...p, vehicle: v, balance: balance > 0 ? balance : 0 }, payments };
});

route('GET', '/api/admin/purchase-terms', (req) => {
  staff(req);
  const rows = q.all('SELECT * FROM vehicle_payment_terms ORDER BY created_at DESC');
  return rows.map((t) => {
    const v = q.get('SELECT brand,model,year,slug,price FROM vehicles WHERE id = ?', t.vehicle_id);
    return { ...t, vehicle: v };
  });
});

route('PUT', '/api/admin/purchase-terms/:vehicleId', async (req, res, m) => {
  const u = requireAuth(req, ['admin']);
  const vid = +m.vehicleId;
  const v = q.get('SELECT id FROM vehicles WHERE id = ?', vid);
  if (!v) throw err(404, 'Vehicle not found.');
  const b = await readJson(req, 16 * 1024);
  const exists = q.get('SELECT id FROM vehicle_payment_terms WHERE vehicle_id = ?', vid);
  if (exists) {
    q.run(`UPDATE vehicle_payment_terms SET purchase_enabled = ?, instalment_allowed = ?, deposit_required = ?,
      deposit_percent = ?, deposit_min_amount = ?, deposit_refundable = ?, deposit_refund_window_days = ?,
      reservation_expiry_days = ?, updated_at = ? WHERE vehicle_id = ?`,
      b.purchaseEnabled !== undefined ? (b.purchaseEnabled ? 1 : 0) : exists.purchase_enabled,
      b.instalmentAllowed !== undefined ? (b.instalmentAllowed ? 1 : 0) : exists.instalment_allowed,
      b.depositRequired !== undefined ? (b.depositRequired ? 1 : 0) : exists.deposit_required,
      b.depositPercent != null ? +b.depositPercent : exists.deposit_percent,
      b.depositMinAmount != null ? +b.depositMinAmount : exists.deposit_min_amount,
      b.depositRefundable !== undefined ? (b.depositRefundable ? 1 : 0) : exists.deposit_refundable,
      b.depositRefundWindowDays != null ? +b.depositRefundWindowDays : exists.deposit_refund_window_days,
      b.reservationExpiryDays != null ? +b.reservationExpiryDays : exists.reservation_expiry_days,
      new Date().toISOString(), vid);
  } else {
    q.run(`INSERT INTO vehicle_payment_terms (vehicle_id, purchase_enabled, instalment_allowed, deposit_required,
      deposit_percent, deposit_min_amount, deposit_refundable, deposit_refund_window_days, reservation_expiry_days,
      created_at, updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?)`,
      vid,
      b.purchaseEnabled !== undefined ? (b.purchaseEnabled ? 1 : 0) : 1,
      b.instalmentAllowed !== undefined ? (b.instalmentAllowed ? 1 : 0) : 0,
      b.depositRequired !== undefined ? (b.depositRequired ? 1 : 0) : 0,
      b.depositPercent != null ? +b.depositPercent : 10,
      b.depositMinAmount != null ? +b.depositMinAmount : 0,
      b.depositRefundable !== undefined ? (b.depositRefundable ? 1 : 0) : 1,
      b.depositRefundWindowDays != null ? +b.depositRefundWindowDays : 7,
      b.reservationExpiryDays != null ? +b.reservationExpiryDays : 14,
      new Date().toISOString(), new Date().toISOString());
  }
  logActivity(u.email, 'purchase_terms_updated', `vehicle #${vid}`);
  return { ok: true };
});

route('PUT', '/api/admin/purchases/:id/status', async (req, res, m) => {
  const u = requireAuth(req, ['admin', 'manager']);
  const id = +m.id;
  const p = q.get('SELECT * FROM vehicle_purchases WHERE id = ?', id);
  if (!p) throw err(404, 'Purchase not found.');
  const b = await readJson(req, 16 * 1024);
  const status = String(b.status || '');
  if (!PURCHASE_STATUSES.includes(status)) throw err(400, 'Invalid status.');
  const updates = { status, updated_at: new Date().toISOString() };
  if (status === 'completed') updates.completed_at = new Date().toISOString();
  if (status === 'paid') updates.fully_paid_at = new Date().toISOString();
  if (b.adminConfirmedBy) updates.admin_confirmed_by = String(b.adminConfirmedBy);
  if (b.internalNotes) updates.internal_notes = String(b.internalNotes);
  const setSql = Object.keys(updates).map((k) => k + ' = ?').join(', ');
  q.run(`UPDATE vehicle_purchases SET ${setSql} WHERE id = ?`, ...Object.values(updates), id);
  logActivity(u.email, 'purchase_status_updated', `purchase #${id} → ${status}`);
  if (['paid', 'completed', 'cancelled', 'refunded'].includes(status)) {
    const updated = q.get('SELECT * FROM vehicle_purchases WHERE id = ?', id);
    const labelText = { paid: 'fully paid', completed: 'completed', cancelled: 'cancelled', refunded: 'refunded' }[status];
    notifyPurchase(updated, `Order update - ${updated.purchase_reference}`,
      `Dear ${updated.customer_name || 'customer'},\n\nYour order ${updated.purchase_reference} for ${purchaseVehicleTitle(updated)} is now ${labelText}. You can follow every step in My Account.\n\nKind regards,\nDM Motor Group`,
      `Your order ${updated.purchase_reference} is now ${labelText}.`);
  }
  return { ok: true, status };
});

async function reviewPurchasePayment(u, id, b, requestedStatus) {
  const pm = q.get('SELECT * FROM purchase_payments WHERE id = ?', id);
  if (!pm) throw err(404, 'Payment not found.');
  const status = requestedStatus;
  if (!PAYMENT_STATUSES.includes(status)) throw err(400, 'Invalid payment status.');
  const updates = { status, updated_at: new Date().toISOString() };
  if (status === 'verified') {
    updates.verified_at = new Date().toISOString();
    updates.verified_by = u.email;
    if (b.transactionReference) updates.transaction_reference = String(b.transactionReference);
    const purchase = q.get('SELECT * FROM vehicle_purchases WHERE id = ?', pm.purchase_id);
    if (purchase) {
      const newTotal = Number(purchase.total_paid) + Number(pm.amount);
      const newStatus = newTotal >= Number(purchase.vehicle_price) ? 'paid' : 'partially_paid';
      q.run(`UPDATE vehicle_purchases SET total_paid = ?, status = ?, updated_at = ? WHERE id = ?`,
        newTotal, newStatus, new Date().toISOString(), purchase.id);
      const receiptNumber = genRef('REC');
      q.run(`INSERT INTO payment_receipts (purchase_id, payment_id, receipt_number, amount, currency, issued_at)
        VALUES (?,?,?,?,?,?)`,
        purchase.id, id, receiptNumber, Number(pm.amount), purchase.currency, new Date().toISOString());
    }
  }
  const rejectNote = b.rejectionReason || b.reviewNote || '';
  if (status === 'rejected' && rejectNote) updates.rejection_reason = String(rejectNote).slice(0, 1000);
  if (typeof b.internalNote === 'string') updates.internal_note = b.internalNote.slice(0, 2000);
  const setSql = Object.keys(updates).map((k) => k + ' = ?').join(', ');
  q.run(`UPDATE purchase_payments SET ${setSql} WHERE id = ?`, ...Object.values(updates), id);
  /* every approval / rejection stays on the record */
  logActivity(u.email, 'payment_verified', `payment #${id} (${pm.payment_reference}) ${pm.status} → ${status}${rejectNote ? ' · ' + String(rejectNote).slice(0, 200) : ''}`);
  /* automated customer communication on the outcome */
  const reviewedPurchase = q.get('SELECT * FROM vehicle_purchases WHERE id = ?', pm.purchase_id);
  if (reviewedPurchase && ['verified', 'rejected', 'refunded'].includes(status)) {
    const amtText = `${reviewedPurchase.currency || 'USD'} ${Number(pm.amount || 0).toLocaleString()}`;
    const copy = {
      verified: [`Payment confirmed - ${reviewedPurchase.purchase_reference}`, `We have verified your payment of ${amtText} in our bank account and it is confirmed. Your purchase is confirmed; delivery preparation begins next and every step is shown in My Account.`],
      rejected: [`Payment not confirmed - ${reviewedPurchase.purchase_reference}`, `We were not able to verify your payment.${rejectNote ? ' ' + String(rejectNote).slice(0, 300) : ''} Please check the reference and amount on your transfer, then contact the dealership so we can help.`],
      refunded: [`Refund update - ${reviewedPurchase.purchase_reference}`, `A refund has been processed for your payment of ${amtText}.${rejectNote ? ' ' + String(rejectNote).slice(0, 300) : ''} Please allow your bank's processing time for the funds to arrive.`],
    }[status];
    notifyPurchase(reviewedPurchase, copy[0], `Dear ${reviewedPurchase.customer_name || 'customer'},\n\n${copy[1]}\n\nReference: ${reviewedPurchase.purchase_reference}\n\nKind regards,\nDM Motor Group`, copy[1]);
  }
  return { ok: true, status, statusLabel: PAYMENT_STATUS_LABEL(status) };
}
route('PUT', '/api/admin/purchase-payments/:id/verify', async (req, res, m) => {
  const u = requireAuth(req, ['admin', 'manager']);
  const b = await readJson(req, 16 * 1024);
  return reviewPurchasePayment(u, +m.id, b, String(b.status || 'verified'));
});
/* the admin Payments page uses the production-shaped route; keep the local
 * server behaviour identical so the same dashboard works against both */
route('PUT', '/api/admin/payments/:id', async (req, res, m) => {
  const u = requireAuth(req, ['admin', 'manager']);
  const b = await readJson(req, 16 * 1024);
  const map = { under_verification: 'under_verification', confirmed: 'verified', verified: 'verified', rejected: 'rejected', refunded: 'refunded', awaiting_payment: 'pending' };
  const status = map[String(b.status || '')];
  if (!status) throw err(400, 'Unknown payment status.');
  return reviewPurchasePayment(u, +m.id, b, status);
});

route('GET', '/api/admin/payments', (req) => {
  staff(req);
  const s = req.url ? new URL(req.url, 'http://x').searchParams : new URLSearchParams();
  const filter = s.get('status') || '';
  const where = filter ? 'WHERE status = ?' : '';
  const params = filter ? [filter] : [];
  const rows = q.all(`SELECT * FROM purchase_payments ${where} ORDER BY created_at DESC LIMIT 500`, ...params);
  return {
    payments: rows.map((pm) => {
      const p = q.get('SELECT purchase_reference, customer_name, customer_email, vehicle_id FROM vehicle_purchases WHERE id = ?', pm.purchase_id);
      const v = p ? q.get('SELECT brand,model,year,slug FROM vehicles WHERE id = ?', p.vehicle_id) : null;
      return {
        ...pm,
        statusLabel: PAYMENT_STATUS_LABEL(pm.status),
        purchaseReference: p ? p.purchase_reference : '',
        customerName: p ? p.customer_name : '',
        customerEmail: p ? p.customer_email : '',
        vehicle: v ? `${v.brand} ${v.model} ${v.year}` : '',
        vehicleSlug: v ? v.slug : '',
        /* administrators only: the uploaded receipt is served by the staff route */
        receiptUrl: pm.receipt_url ? `/api/admin/payments/${pm.id}/receipt-file` : '',
      };
    }),
    statuses: PAYMENT_STATUSES.map((s) => ({ key: s, label: s.charAt(0).toUpperCase() + s.slice(1) })),
  };
});

route('GET', '/api/admin/reservations', (req) => {
  staff(req);
  const rows = q.all("SELECT * FROM vehicle_purchases WHERE status IN ('reserved','payment_awaiting','partially_paid') ORDER BY created_at DESC LIMIT 500");
  const stages = [
    { key: 'deposit_awaited', label: 'Deposit Awaited' },
    { key: 'deposit_paid', label: 'Deposit Received' },
    { key: 'confirmed', label: 'Confirmed' },
    { key: 'cancelled', label: 'Cancelled' },
    { key: 'completed', label: 'Converted to Sale' },
  ];
  return {
    items: rows.map((p) => {
      const v = q.get('SELECT brand,model,year,slug FROM vehicles WHERE id = ?', p.vehicle_id);
      const balance = Number(p.vehicle_price) - Number(p.total_paid);
      return {
        id: p.id,
        reservation: { reference: p.purchase_reference, customer: { name: p.customer_name, email: p.customer_email }, deposit: p.deposit_amount },
        vehicle: v ? `${v.brand} ${v.model} ${v.year}` : '',
        vehicleId: p.vehicle_id,
        vehicleStatus: v ? v.status : '',
        stage: p.status,
        stageLabel: p.status.charAt(0).toUpperCase() + p.status.slice(1),
        createdAt: p.created_at,
        balance: balance > 0 ? balance : 0,
      };
    }),
    stages,
  };
});

route('PUT', '/api/admin/reservations/:id', async (req, res, m) => {
  const u = requireAuth(req, ['admin', 'manager']);
  const id = +m.id;
  const b = await readJson(req, 16 * 1024);
  const p = q.get('SELECT * FROM vehicle_purchases WHERE id = ?', id);
  if (!p) throw err(404, 'Reservation not found.');
  const status = String(b.status || p.status);
  if (!PURCHASE_STATUSES.includes(status)) throw err(400, 'Invalid status.');
  q.run(`UPDATE vehicle_purchases SET status = ?, updated_at = ? WHERE id = ?`, status, new Date().toISOString(), id);
  if (b.note) logActivity(u.email, 'reservation_note', `reservation #${id}: ${b.note}`);
  return { ok: true };
});

route('GET', '/api/admin/bank-accounts', (req) => {
  staff(req);
  const accounts = q.all('SELECT * FROM bank_accounts ORDER BY position ASC, id ASC');
  const types = ['current', 'savings', 'checking', 'business', 'domiciliary', 'foreign currency'];
  const currencies = ['USD', 'GBP', 'EUR', 'NGN'];
  return { accounts, types, currencies };
});
route('POST', '/api/admin/bank-accounts', async (req, res) => {
  const u = requireAuth(req, ['admin']);
  const b = await readJson(req, 16 * 1024);
  const acctType = ['current', 'savings', 'checking', 'business', 'domiciliary', 'foreign currency'].includes(b.accountType) ? b.accountType : 'business';
  const r = q.run(`INSERT INTO bank_accounts (bankName, accountName, accountNumber, routing_number, accountType, currency, country, branch, swift, iban, label, instructions, active, position, created_at)
    VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
    String(b.bankName || '').trim(), String(b.accountName || '').trim(), String(b.accountNumber || '').trim(),
    String(b.routingNumber || '').trim(),
    acctType, String(b.currency || 'USD').slice(0, 4), String(b.country || '').trim(), String(b.branch || '').trim(),
    String(b.swift || '').trim(), String(b.iban || '').trim(), String(b.label || '').trim(), String(b.instructions || '').trim(),
    b.active !== false ? 1 : 0, q.get('SELECT COALESCE(MAX(position),0)+1 AS p FROM bank_accounts').p || 0, new Date().toISOString());
  return { ok: true, id: r.lastInsertRowid };
});
route('PUT', '/api/admin/bank-accounts/:id', async (req, res, m) => {
  const u = requireAuth(req, ['admin']);
  const b = await readJson(req, 16 * 1024);
  q.run(`UPDATE bank_accounts SET bankName = ?, accountName = ?, accountNumber = ?, routing_number = ?, accountType = ?, currency = ?, country = ?,
    branch = ?, swift = ?, iban = ?, label = ?, instructions = ?, active = ? WHERE id = ?`,
    b.bankName, b.accountName, b.accountNumber, b.routingNumber || '', b.accountType, b.currency, b.country, b.branch, b.swift, b.iban, b.label, b.instructions,
    b.active !== false ? 1 : 0, m.id);
  return { ok: true };
});
route('DELETE', '/api/admin/bank-accounts/:id', (req, res, m) => {
  requireAuth(req, ['admin']);
  q.run('DELETE FROM bank_accounts WHERE id = ?', m.id);
  return { ok: true };
});

/* ---- admin: completed orders (from the new purchase system) ---- */
route('GET', '/api/admin/orders', (req) => {
  staff(req);
  const s = req.url ? new URL(req.url, 'http://x').searchParams : new URLSearchParams();
  const status = s.get('status') || '';
  let where = '';
  const params = [];
  if (status) { where += ' WHERE status = ?'; params.push(status); }
  const rows = q.all(`SELECT * FROM vehicle_purchases ${where} ORDER BY created_at DESC LIMIT 500`, ...params);
  return rows.map((p) => {
    const v = q.get('SELECT brand,model,year FROM vehicles WHERE id = ?', p.vehicle_id);
    const meta = orderMetaGet(p.purchase_reference);
    const stage = derivePurchaseStage(p, meta);
    return {
      id: p.id,
      vehicleTitle: v ? `${v.brand} ${v.model} ${v.year}` : '—',
      currency: p.currency,
      amount: p.vehicle_price,
      stage,
      stageLabel: orderStageByKeyLocal(stage).label,
      stageIndex: orderStageIndexLocal(stage),
      stageUpdatedAt: p.updated_at,
      stages: ORDER_STAGES_LOCAL.map((s) => ({ key: s.key, label: s.label })),
      deliveryMethod: meta.deliveryMethod || 'delivery_quoted',
      type: 'direct_purchase',
      vehicleSlug: v ? null : null,
      payment: null,
    };
  });
});

/* admin: advance an order through the ten stages (local mirror of the
 * production endpoint, with the same honesty guards) */
route('PUT', '/api/admin/orders/:id/stage', async (req, res, m) => {
  const u = requireAuth(req, ['admin', 'manager']);
  const b = await readJson(req, 16 * 1024);
  const p = q.get('SELECT * FROM vehicle_purchases WHERE id = ?', +m.id || 0);
  if (!p) throw err(404, 'Order not found.');
  const key = String(b.stage || '');
  if (!ORDER_STAGES_LOCAL.some((s) => s.key === key)) throw err(400, 'Unknown order stage.');
  const meta = orderMetaGet(p.purchase_reference);
  const currentStage = derivePurchaseStage(p, meta);
  if (orderStageIndexLocal(key) < orderStageIndexLocal(currentStage)) throw err(409, `This order is already at “${orderStageByKeyLocal(currentStage).label}” — stages cannot move backwards.`);
  const hasVerified = q.get("SELECT id FROM purchase_payments WHERE purchase_id = ? AND status = 'verified' LIMIT 1", p.id);
  if (orderStageIndexLocal(key) >= orderStageIndexLocal('payment_confirmed') && !hasVerified) {
    throw err(409, 'No payment has been verified yet, so the order cannot move to “Payment confirmed” or beyond. Verify the payment in Payments first.');
  }
  const history = Array.isArray(meta.stageHistory) ? meta.stageHistory : [];
  if (key !== currentStage) history.push({ key, at: new Date().toISOString(), by: u.email });
  orderMetaSave(p.purchase_reference, { stage: key, stageHistory: history.slice(-30), stageUpdatedAt: new Date().toISOString() });
  const deliveryMap = { preparation: 'preparing', documentation: 'documentation', shipping: 'shipping', in_transit: 'in_transit', delivered: 'delivered' };
  if (deliveryMap[key]) q.run('UPDATE vehicle_purchases SET delivery_status = ?, updated_at = ? WHERE id = ?', deliveryMap[key], new Date().toISOString(), p.id);
  if (key === 'delivered') q.run("UPDATE vehicle_purchases SET status = 'completed', completed_at = ?, updated_at = ? WHERE id = ?", new Date().toISOString(), new Date().toISOString(), p.id);
  logActivity(u.email, 'order_stage_changed', `order #${p.id} (${p.purchase_reference}) -> ${key}`);
  const stageInfo = orderStageByKeyLocal(key);
  notifyPurchase(p, `Your order update - ${stageInfo.label}`,
    `Dear ${p.customer_name || 'customer'},\n\n${stageInfo.customer}\n${b.note ? String(b.note).slice(0, 1000) + '\n' : ''}\nReference: ${p.purchase_reference}\n\nKind regards,\nDM Motor Group`,
    `Your order ${p.purchase_reference}: ${stageInfo.label}.`);
  return { ok: true, stage: key, stageLabel: stageInfo.label };
});

/* ---- admin: receipt PDF — matches the admin payments page route ---- */
route('GET', '/api/admin/payments/:id/receipt', (req, res, m) => {
  staff(req);
  const pm = q.get('SELECT * FROM purchase_payments WHERE id = ?', m.id);
  if (!pm) throw err(404, 'Payment not found.');
  const p = q.get('SELECT * FROM vehicle_purchases WHERE id = ?', pm.purchase_id);
  if (!p) throw err(404, 'Purchase not found.');
  const v = q.get('SELECT brand,model,year,slug,vin FROM vehicles WHERE id = ?', p.vehicle_id);
  const payments = q.all('SELECT amount, payment_type, status, created_at FROM purchase_payments WHERE purchase_id = ? ORDER BY created_at ASC', p.id);
  const totalPaid = payments.filter((x) => x.status === 'verified').reduce((a, x) => a + Number(x.amount), 0);
  const receiptNumber = genRef('REC');

  const pdfLines = [
    `Receipt — DM Motor Group`,
    `--------------------------------`,
    `Receipt #: ${receiptNumber}`,
    `Payment #: ${pm.payment_reference}`,
    `Date: ${new Date().toISOString().slice(0, 10)}`,
    `--------------------------------`,
    `Vehicle: ${v.brand} ${v.model} ${v.year}`,
    `VIN: ${v.vin}`,
    `Purchase Reference: ${p.purchase_reference}`,
    `Customer: ${p.customer_name} (${p.customer_email})`,
    `--------------------------------`,
    `Vehicle Price:     ${fmtMoney(p.vehicle_price, p.currency)}`,
    `Total Paid:        ${fmtMoney(totalPaid, p.currency)}`,
    `Payment:           ${fmtMoney(Number(pm.amount), p.currency)} (${pm.payment_type})`,
    `Status:            ${pm.status.replace('_', ' ').toUpperCase()}`,
    `--------------------------------`,
    `DM Motor Group — Verified by: ${p.admin_confirmed_by || '—'}`,
  ];
  const pdfText = pdfLines.join('\n');
  const pdf = '%PDF-1.4\n1 0 obj << /Type /Catalog /Pages 2 0 R >> endobj\n2 0 obj << /Type /Pages /Kids [3 0 R] /Count 1 >> endobj\n3 0 obj << /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >> endobj\n4 0 obj << /Length ' + pdfText.length + ' >> stream\n' + pdfText + '\nendstream endobj\n5 0 obj << /Type /Font /Subtype /Type1 /BaseFont /Courier >> endobj\n';
  res.writeHead(200, { 'Content-Type': 'application/pdf', 'Content-Disposition': `attachment; filename="receipt-${pm.payment_reference}.pdf"` });
  res.end(pdf);
  return { ok: true, url: `/api/admin/payments/${m.id}/receipt` };
});

/* ---- admin: download the customer's uploaded receipt file (staff only) ---- */
route('GET', '/api/admin/payments/:id/receipt-file', (req, res, m) => {
  staff(req);
  const pm = q.get('SELECT * FROM purchase_payments WHERE id = ?', +m.id || 0);
  if (!pm || !pm.receipt_url) throw err(404, 'No receipt has been uploaded for this payment.');
  const file = path.basename(String(pm.receipt_url));
  const full = path.join(UPLOADS, 'receipts', file);
  if (!fs.existsSync(full)) throw err(404, 'The uploaded receipt file could not be found.');
  const ext = path.extname(file).toLowerCase();
  const mime = ext === '.pdf' ? 'application/pdf' : ext === '.png' ? 'image/png' : 'image/jpeg';
  const data = fs.readFileSync(full);
  res.writeHead(200, { 'Content-Type': mime, 'Content-Disposition': `inline; filename="${file}"`, 'Cache-Control': 'private, no-store' });
  res.end(data);
});

/* ---------------- favourites & notifications (customer) ---------------- */

/* ---------------- favourites & notifications (customer) ---------------- */
route('GET', '/api/favourites', (req) => {
  const u = requireAuth(req);
  const favs = q.all(`SELECT v.* FROM favourites f JOIN vehicles v ON v.id = f.vehicle_id WHERE f.user_id = ? ORDER BY f.created_at DESC`, u.id);
  return favs.map((v) => vehicleOut(v));
});
route('POST', '/api/favourites', (req) => {
  csrfGuard(req);
  const u = requireAuth(req);
  return (async () => {
    const b = await readJson(req);
    const v = q.get(`SELECT id FROM vehicles WHERE id = ?`, b.vehicleId);
    if (!v) throw err(404, 'Vehicle not found.');
    q.run('INSERT OR IGNORE INTO favourites (user_id, vehicle_id, created_at) VALUES (?,?,?)', u.id, b.vehicleId, now());
    return { ok: true, favourited: true };
  })();
});
route('DELETE', '/api/favourites/:vehicleId', (req, res, m) => {
  csrfGuard(req);
  const u = requireAuth(req);
  q.run('DELETE FROM favourites WHERE user_id = ? AND vehicle_id = ?', u.id, m.vehicleId);
  return { ok: true, favourited: false };
});
route('GET', '/api/notifications', (req) => {
  const u = requireAuth(req);
  const rows = q.all('SELECT * FROM notifications WHERE user_id = ? ORDER BY id DESC LIMIT 50', u.id);
  const unread = q.get('SELECT COUNT(*) AS n FROM notifications WHERE user_id = ? AND is_read = 0', u.id).n;
  return { items: rows, unread };
});
route('POST', '/api/notifications/read', (req) => {
  csrfGuard(req);
  const u = requireAuth(req);
  return (async () => {
    const b = await readJson(req);
    if (b.all) q.run('UPDATE notifications SET is_read = 1 WHERE user_id = ?', u.id);
    else if (Array.isArray(b.ids)) b.ids.forEach((id) => q.run('UPDATE notifications SET is_read = 1 WHERE user_id = ? AND id = ?', u.id, id));
    return { ok: true };
  })();
});
route('GET', '/api/my/enquiries', (req) => {
  const u = requireAuth(req);
  const rows = q.all(`SELECT e.*, v.slug, v.brand, v.model, v.year FROM enquiries e LEFT JOIN vehicles v ON v.id = e.vehicle_id WHERE e.user_id = ? ORDER BY e.id DESC`, u.id);
  return rows.map((e) => ({ ...e, vehicleTitle: e.brand ? `${e.brand} ${e.model} ${e.year}` : 'General enquiry' }));
});

/* ---------------- testimonials (approved, real only) ---------------- */
route('GET', '/api/testimonials', () => q.all(`SELECT id, name, location, rating, text, created_at FROM testimonials WHERE status='approved' ORDER BY id DESC`));

/* ==================================================================== ADMIN */
const staff = (req, roles) => requireAuth(req, roles || ['admin', 'manager', 'viewer']);
const writeStaff = (req) => requireAuth(req, ['admin', 'manager']);

route('GET', '/api/admin/stats', (req) => {
  staff(req);
  return {
    published: q.get(`SELECT COUNT(*) AS n FROM vehicles WHERE status='published'`).n,
    drafts: q.get(`SELECT COUNT(*) AS n FROM vehicles WHERE status='draft'`).n,
    reserved: q.get(`SELECT COUNT(*) AS n FROM vehicles WHERE status='reserved'`).n,
    sold: q.get(`SELECT COUNT(*) AS n FROM vehicles WHERE status='sold'`).n,
    enquiriesNew: q.get(`SELECT COUNT(*) AS n FROM enquiries WHERE status='new'`).n,
    enquiriesTotal: q.get(`SELECT COUNT(*) AS n FROM enquiries`).n,
    customers: q.get(`SELECT COUNT(*) AS n FROM users WHERE role='customer'`).n,
    photos: q.get(`SELECT COUNT(*) AS n FROM media WHERE type='image'`).n,
    videos: q.get(`SELECT COUNT(*) AS n FROM media WHERE type='video'`).n,
    testimonialsPending: q.get(`SELECT COUNT(*) AS n FROM testimonials WHERE status='pending'`).n,
  };
});
route('GET', '/api/admin/vehicles', (req, res, _g, url) => {
  staff(req);
  const s = (url && url.searchParams) || new URLSearchParams();
  const where = []; const params = [];
  if (s.get('status')) { where.push('status = ?'); params.push(s.get('status')); }
  if (s.get('q')) { const like = `%${s.get('q')}%`; where.push('(brand LIKE ? OR model LIKE ? OR vin LIKE ?)'); params.push(like, like, like); }
  const rows = q.all(`SELECT * FROM vehicles ${where.length ? 'WHERE ' + where.join(' AND ') : ''} ORDER BY updated_at DESC LIMIT 500`, ...params);
  return rows.map((v) => vehicleOut(v));
});
route('POST', '/api/admin/vehicles', (req, res) => {
  csrfGuard(req);
  const u = writeStaff(req);
  return (async () => {
    const b = await readJson(req);
    if (!b.brand || !b.model) throw err(400, 'Brand and model are required.');
    const base = { status: 'draft', body_type: '', transmission: '', fuel: '', location: '', condition: 'Used', description: '', ownership_info: '', inspection_report: '', ...b };
    const slug = uniqueSlug(base);
    const r = q.run(`INSERT INTO vehicles (slug, status, brand, model, year, price, currency, mileage, engine, transmission, fuel, body_type,
      exterior_color, interior_color, vin, condition, registration, location, description, features, safety_features, ownership_info,
      inspection_status, inspection_report, category, is_featured, created_at, updated_at)
      VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
      slug, ['draft', 'published', 'reserved', 'sold', 'coming_soon', 'under_verification'].includes(base.status) ? base.status : 'draft',
      String(base.brand).trim(), String(base.model).trim(), +base.year || 2000, +base.price || 0,
      String(base.currency || 'USD').slice(0, 4), +base.mileage || 0, String(base.engine || ''), String(base.transmission || ''),
      String(base.fuel || ''), String(base.body_type || ''), String(base.exterior_color || ''), String(base.interior_color || ''),
      String(base.vin || '').toUpperCase().trim(), String(base.condition || 'Used'), String(base.registration || ''),
      String(base.location || ''), String(base.description || ''), JSON.stringify(Array.isArray(base.features) ? base.features : []),
      JSON.stringify(Array.isArray(base.safety_features) ? base.safety_features : []), String(base.ownership_info || ''),
      ['none', 'dealership_inspected', 'third_party_inspected'].includes(base.inspection_status) ? base.inspection_status : 'none',
      String(base.inspection_report || ''), String(base.category || 'sedan'), base.isFeatured ? 1 : 0, now(), now());
    logActivity(u.email, 'vehicle_created', `${base.brand} ${base.model} ${base.year} (#${r.lastInsertRowid})`);
    return { ok: true, id: r.lastInsertRowid, slug };
  })();
});
route('GET', '/api/admin/vehicles/:id', (req, res, m) => {
  staff(req);
  const v = q.get('SELECT * FROM vehicles WHERE id = ?', m.id);
  if (!v) throw err(404, 'Not found');
  return vehicleOut(v, { includeMedia: true });
});
route('PUT', '/api/admin/vehicles/:id', (req, res, m) => {
  csrfGuard(req);
  const u = writeStaff(req);
  return (async () => {
    const b = await readJson(req);
    const v = q.get('SELECT * FROM vehicles WHERE id = ?', m.id);
    if (!v) throw err(404, 'Not found');
    const F = (name, cur, cast = (x) => String(x != null ? x : cur)) => ({ [name]: cast(b[name]) });
    const sets = {
      brand: b.brand != null ? String(b.brand).trim() : v.brand,
      model: b.model != null ? String(b.model).trim() : v.model,
      year: b.year != null ? +b.year : v.year,
      price: b.price != null ? +b.price : v.price,
      currency: b.currency != null ? String(b.currency).slice(0, 4) : v.currency,
      mileage: b.mileage != null ? +b.mileage : v.mileage,
      engine: b.engine != null ? String(b.engine) : v.engine,
      transmission: b.transmission != null ? String(b.transmission) : v.transmission,
      fuel: b.fuel != null ? String(b.fuel) : v.fuel,
      body_type: b.bodyType != null ? String(b.bodyType) : v.body_type,
      exterior_color: b.exteriorColor != null ? String(b.exteriorColor) : v.exterior_color,
      interior_color: b.interiorColor != null ? String(b.interiorColor) : v.interior_color,
      vin: b.vin != null ? String(b.vin).toUpperCase().trim() : v.vin,
      condition: b.condition != null ? String(b.condition) : v.condition,
      registration: b.registration != null ? String(b.registration) : v.registration,
      location: b.location != null ? String(b.location) : v.location,
      description: b.description != null ? String(b.description) : v.description,
      features: Array.isArray(b.features) ? JSON.stringify(b.features) : b.features != null ? JSON.stringify(String(b.features).split('\n').map((x) => x.trim()).filter(Boolean)) : v.features,
      safety_features: Array.isArray(b.safetyFeatures) ? JSON.stringify(b.safetyFeatures) : b.safetyFeatures != null ? JSON.stringify(String(b.safetyFeatures).split('\n').map((x) => x.trim()).filter(Boolean)) : v.safety_features,
      ownership_info: b.ownershipInfo != null ? String(b.ownershipInfo) : v.ownership_info,
      inspection_status: b.inspectionStatus != null ? String(b.inspectionStatus) : v.inspection_status,
      inspection_report: b.inspectionReport != null ? String(b.inspectionReport) : v.inspection_report,
      category: b.category != null ? String(b.category) : v.category,
      is_featured: b.isFeatured != null ? (b.isFeatured ? 1 : 0) : v.is_featured,
      updated_at: now(),
    };
    q.run(`UPDATE vehicles SET ${Object.keys(sets).map((k) => k + ' = ?').join(', ')} WHERE id = ?`, ...Object.values(sets), v.id);
    logActivity(u.email, 'vehicle_updated', `${sets.brand} ${sets.model} (#${v.id})`);
    return { ok: true };
  })();
});
route('DELETE', '/api/admin/vehicles/:id', (req, res, m) => {
  csrfGuard(req);
  const u = writeStaff(req);
  const v = q.get('SELECT brand, model FROM vehicles WHERE id = ?', m.id);
  if (!v) throw err(404, 'Not found');
  const media = q.all('SELECT url, thumb_url FROM media WHERE vehicle_id = ?', m.id);
  q.run('DELETE FROM vehicles WHERE id = ?', m.id);
  for (const f of media) [f.url, f.thumb_url].filter(Boolean).forEach((p) => {
    const fp = path.join(UPLOADS, p.replace('/media/', ''));
    if (p.startsWith('/media/uploads/') === false) { try { fs.unlinkSync(fp); } catch {} }
  });
  logActivity(u.email, 'vehicle_deleted', `${v.brand} ${v.model} (#${m.id})`);
  return { ok: true };
});
route('POST', '/api/admin/vehicles/:id/status', (req, res, m) => {
  csrfGuard(req);
  const u = writeStaff(req);
  return (async () => {
    const b = await readJson(req);
    if (!['draft', 'published', 'reserved', 'sold', 'coming_soon'].includes(b.status)) throw err(400, 'Invalid status.');
    q.run('UPDATE vehicles SET status = ?, updated_at = ? WHERE id = ?', b.status, now(), m.id);
    logActivity(u.email, 'vehicle_status', `#${m.id} → ${b.status}`);
    return { ok: true, status: b.status };
  })();
});

/* ---------- vehicle verification workflow ----------
 * A listing is "under verification" while it is a draft. Staff review it here,
 * fix its price/details, and either approve it (which publishes it as
 * Available in the same action) or reject it with a written reason. Nothing is
 * left silently stuck: every listing shows exactly which fields block it. */
const vehicleVideoCount = (id) => q.get("SELECT COUNT(*) AS n FROM media WHERE vehicle_id = ? AND type = 'video'", id).n;
route('GET', '/api/admin/vehicle-verification', (req) => {
  staff(req);
  const rows = q.all("SELECT * FROM vehicles WHERE status IN ('draft','under_verification') ORDER BY created_at ASC, id ASC");
  return {
    items: rows.map((v) => {
      const photos = q.get("SELECT COUNT(*) AS n FROM media WHERE vehicle_id = ? AND type = 'image'", v.id).n;
      const videos = vehicleVideoCount(v.id);
      const lastReject = q.get("SELECT detail, created_at FROM activities WHERE action = 'vehicle_verification_rejected' AND detail LIKE ? ORDER BY id DESC LIMIT 1", `#${v.id} %`);
      return {
        id: v.id, slug: v.slug, brand: v.brand, model: v.model, year: v.year, price: v.price, currency: v.currency,
        status: v.status, createdAt: v.created_at, photos, videos,
        rejectionReason: lastReject ? String(lastReject.detail).replace(`#${v.id} `, '') : '',
        rejectedAt: lastReject ? lastReject.created_at : '',
        checks: {
          price: Number(v.price) > 0, video: videos > 0, photo: photos > 0,
          vin: !!String(v.vin || '').trim(), description: !!String(v.description || '').trim(), year: Number(v.year) > 1900,
        },
      };
    }),
  };
});
route('POST', '/api/admin/vehicle-verification/:id', async (req, res, m) => {
  csrfGuard(req);
  const u = writeStaff(req);
  const b = await readJson(req);
  const v = q.get('SELECT * FROM vehicles WHERE id = ?', +m.id || 0);
  if (!v) throw err(404, 'Vehicle not found.');
  if (b.action === 'approve') {
    let price = Number(v.price);
    const patch = {};
    if (b.price != null && String(b.price) !== '') {
      price = Number(b.price);
      if (!(price >= 0)) throw err(400, 'The selling price must be a positive number.');
      patch.price = price;
    }
    /* a year confirmed during verification is written to the listing too */
    if (b.year != null && String(b.year) !== '' && +b.year > 1900 && +b.year < 2100) patch.year = +b.year;
    if (Object.keys(patch).length) {
      patch.updated_at = now();
      q.run(`UPDATE vehicles SET ${Object.keys(patch).map((k) => k + ' = ?').join(', ')} WHERE id = ?`, ...Object.values(patch), v.id);
    }
    if (!(price > 0)) throw err(400, 'Set the selling price before approving this vehicle.');
    if (!vehicleVideoCount(v.id) && !q.get("SELECT COUNT(*) AS n FROM media WHERE vehicle_id = ? AND type = 'image'", v.id).n) throw err(409, 'Upload at least one vehicle video or photograph before approving.');
    q.run("UPDATE vehicles SET status = 'published', updated_at = ? WHERE id = ?", now(), v.id);
    logActivity(u.email, 'vehicle_verification_approved', `#${v.id} ${v.brand} ${v.model} → available at ${price}`);
    return { ok: true, status: 'published' };
  }
  if (b.action === 'reject') {
    const reason = String(b.reason || '').trim();
    if (reason.length < 3) throw err(400, 'Give a short reason for rejecting this listing.');
    q.run("UPDATE vehicles SET status = 'draft', updated_at = ? WHERE id = ?", now(), v.id);
    logActivity(u.email, 'vehicle_verification_rejected', `#${v.id} ${reason.slice(0, 300)}`);
    return { ok: true, status: 'draft' };
  }
  throw err(400, 'Unknown verification action.');
});

/* AI market-price research for one listing. It only ever SUGGESTS a price
 * with sources - an administrator still approves it. No price is invented
 * when the model cannot find comparables. */
async function geminiPriceResearch(v) {
  const key = await localGeminiKey();
  if (!key) throw err(503, 'The AI service is not configured on this server.');
  const query = `${v.year} ${v.brand} ${v.model} ${v.mileage ? v.mileage + ' miles' : ''} ${v.condition || ''} ${v.body_type || ''} market price comparables sold listings`.replace(/\s+/g, ' ').trim();
  const basePrompt = `You are pricing a used vehicle for a United States dealership. Vehicle record: ${v.year} ${v.brand} ${v.model}; mileage ${v.mileage || 'unknown'}; condition ${v.condition || 'Used'}; engine ${v.engine || 'unknown'}; transmission ${v.transmission || 'unknown'}; fuel ${v.fuel || 'unknown'}; body ${v.body_type || 'unknown'}; location ${v.location || 'United States'}. Research current market value. Query: ${query}. Return ONLY JSON: {"status":"verified","range":[low,high],"recommended":number,"currency":"USD","confidence":"high|medium|low","sources":[{"title","url"}],"method":"short note"}. Prefer completed sale prices over asking prices. If you cannot find reliable source-backed comparables, return {"status":"PRICE NOT VERIFIED","sources":[],"method":"why"}. Never invent prices or sources.`;
  const call = async (withSearch, prompt) => {
    const r = await fetch('https://generativelanguage.googleapis.com/v1beta/models/gemini-flash-lite-latest:generateContent', {
      method: 'POST', headers: { 'x-goog-api-key': key, 'content-type': 'application/json' },
      body: JSON.stringify({ contents: [{ parts: [{ text: prompt }] }], ...(withSearch ? { tools: [{ google_search: {} }] } : {}) }),
    });
    const j = await r.json().catch(() => ({}));
    return { r, j };
  };
  let { r, j } = await call(true, basePrompt);
  let searched = true;
  if (!r.ok && (r.status === 429 || r.status === 503)) {
    /* live search is not always included in the key's quota - fall back to a
       labelled estimate instead of failing the admin's research entirely */
    ({ r, j } = await call(false, basePrompt + ' Web search is unavailable for this request: return a conservative estimate with "sources": [] and explain in method that it is an AI estimate without live sources.'));
    searched = false;
  }
  if (!r.ok) throw err(502, `AI research failed: ${String((j.error && j.error.message) || 'HTTP ' + r.status).slice(0, 160)}`);
  const txt = ((j.candidates && j.candidates[0] && j.candidates[0].content && j.candidates[0].content.parts) || []).map((p) => (p && p.text) || '').join('');
  let parsed = {};
  try { parsed = JSON.parse(String(txt).replace(/^```json\s*|```$/g, '').trim()); } catch { parsed = {}; }
  const chunks = (j.candidates && j.candidates[0] && j.candidates[0].groundingMetadata && j.candidates[0].groundingMetadata.groundingChunks) || [];
  const sources = !searched ? []
    : Array.isArray(parsed.sources) && parsed.sources.length
      ? parsed.sources.slice(0, 20).map((s) => ({ title: String((s && s.title) || 'Source').slice(0, 200), url: String((s && s.url) || '').slice(0, 500) })).filter((s) => s.url)
      : chunks.map((c) => ({ title: String((c.web && c.web.title) || 'Source').slice(0, 200), url: String((c.web && c.web.uri) || '').slice(0, 500) })).filter((s) => s.url);
  if (!(Number(parsed.recommended) > 0)) {
    return { status: 'PRICE NOT VERIFIED', range: [], recommended: 0, currency: 'USD', confidence: '', location: '', sources: [], researchedAt: new Date().toISOString(), method: String(parsed.method || 'Search did not return reliable, source-backed comparables.').slice(0, 400) };
  }
  return {
    status: sources.length ? 'verified' : 'estimate',
    range: [Number(parsed.range && parsed.range[0]) || 0, Number(parsed.range && parsed.range[1]) || 0],
    recommended: Number(parsed.recommended), currency: String(parsed.currency || 'USD').slice(0, 8),
    confidence: ['high', 'medium', 'low'].includes(String(parsed.confidence)) ? String(parsed.confidence) : 'low',
    location: String(parsed.location || '').slice(0, 120), sources: sources.slice(0, 20),
    researchedAt: new Date().toISOString(),
    method: String(parsed.method || (sources.length ? 'web comparison research' : 'AI estimate without live sources')).slice(0, 400),
  };
}
route('POST', '/api/admin/vehicle-verification/:id/research-price', async (req, res, m) => {
  csrfGuard(req);
  const u = writeStaff(req);
  const v = q.get('SELECT * FROM vehicles WHERE id = ?', +m.id || 0);
  if (!v) throw err(404, 'Vehicle not found.');
  if (Number(v.year) <= 1900 || /not verified/i.test(`${v.brand} ${v.model}`)) throw err(400, 'Complete the vehicle identity (brand, model and year) before researching a price.');
  const pr = await geminiPriceResearch(v);
  logActivity(u.email, 'vehicle_price_researched', `#${v.id} ${v.brand} ${v.model}: ${pr.status}${pr.status === 'verified' ? ' ' + pr.currency + ' ' + pr.recommended : ''}`);
  return { ok: true, priceResearch: pr };
});

/* ---------- media upload (full-length videos preserved, never cropped) ---------- */
route('PUT', '/api/admin/upload', (req, res, m, rawUrl) => {
  const u = writeStaff(req);
  return (async () => {
    const s = rawUrl.searchParams;
    const vehicleId = +s.get('vehicleId');
    const type = s.get('type') === 'video' ? 'video' : 'image';
    const mediaCategory = s.get('category') || 'exterior';
    const caption = String(s.get('caption') || '');
    const origName = String(s.get('filename') || 'file.bin');
    const v = q.get('SELECT id FROM vehicles WHERE id = ?', vehicleId);
    if (!v) throw err(404, 'Save the vehicle first, then upload media.');
    const ext = (origName.toLowerCase().match(/\.[a-z0-9]+$/) || [path.extname(origName) || '.bin'])[0];
    const allow = type === 'image' ? IMG_EXT : VID_EXT;
    if (!allow.includes(ext)) throw err(400, `Allowed ${type} formats: ${allow.join(', ')}`);
    const dir = path.join(UPLOADS, 'v' + vehicleId);
    fs.mkdirSync(dir, { recursive: true });
    const name = `${Date.now()}-${crypto.randomBytes(4).toString('hex')}${ext}`;
    const dest = path.join(dir, name);
    const size = await readRawToFile(req, dest, type === 'image' ? 30 * 1024 * 1024 : 2 * 1024 * 1024 * 1024);
    const publicUrl = `/media/v${vehicleId}/${name}`;
    const isCover = type === 'image' && !q.get(`SELECT id FROM media WHERE vehicle_id = ? AND type='image'`, vehicleId);
    const r = q.run(`INSERT INTO media (vehicle_id, type, url, thumb_url, caption, category, position, created_at)
      VALUES (?,?,?,?,?,?,?,?)`, vehicleId, type, publicUrl, '', caption, type === 'video' ? 'video' : mediaCategory,
      q.get(`SELECT COALESCE(MAX(position),0) + 1 AS p FROM media WHERE vehicle_id = ?`, vehicleId).p, now());
    if (isCover) q.run('UPDATE vehicles SET cover_media_id = ? WHERE id = ?', r.lastInsertRowid, vehicleId);
    logActivity(u.email, type === 'video' ? 'video_uploaded' : 'image_uploaded', `#${vehicleId} ${origName} (${Math.round(size / 1024 / 102.4) / 10}MB)`);
    return { ok: true, id: r.lastInsertRowid, url: publicUrl, cover: !!isCover };
  })();
});
route('PUT', '/api/admin/media/:id/thumb', (req, res, m) => {  const u = writeStaff(req);
  return (async () => {
    const row = q.get('SELECT * FROM media WHERE id = ?', m.id);
    if (!row) throw err(404, 'Not found');
    const ext = '.webp';
    const dir = path.dirname(path.join(UPLOADS, row.url.replace('/media/', '')));
    const name = path.basename(row.url).replace(/\.[a-z0-9]+$/, '') + '-thumb' + ext;
    const dest = path.join(dir, name);
    await readRawToFile(req, dest, 5 * 1024 * 1024);
    q.run('UPDATE media SET thumb_url = ? WHERE id = ?', row.url.replace(/[^/]+$/, name), m.id);
    return { ok: true };
  })();
});
route('PUT', '/api/admin/media/:id', (req, res, m) => {
  csrfGuard(req);
  writeStaff(req);
  return (async () => {
    const b = await readJson(req);
    const row = q.get('SELECT * FROM media WHERE id = ?', m.id);
    if (!row) throw err(404, 'Not found');
    q.run('UPDATE media SET caption = ?, category = ? WHERE id = ?',
      b.caption != null ? String(b.caption) : row.caption, b.category != null ? String(b.category) : row.category, m.id);
    return { ok: true };
  })();
});
route('POST', '/api/admin/media/:id/cover', (req, res, m) => {
  csrfGuard(req);
  const u = writeStaff(req);
  const row = q.get('SELECT * FROM media WHERE id = ?', m.id);
  if (!row || row.type !== 'image') throw err(400, 'The cover photograph must be an image.');
  q.run('UPDATE vehicles SET cover_media_id = ? WHERE id = ?', row.vehicle_id, row.vehicle_id);
  logActivity(u.email, 'cover_set', `vehicle #${row.vehicle_id} cover → media #${m.id}`);
  return { ok: true };
});
route('DELETE', '/api/admin/media/:id', (req, res, m) => {
  csrfGuard(req);
  writeStaff(req);
  const row = q.get('SELECT * FROM media WHERE id = ?', m.id);
  if (!row) throw err(404, 'Not found');
  [row.url, row.thumb_url].filter(Boolean).forEach((p) => {
    const fp = path.join(UPLOADS, p.replace('/media/', ''));
    try { fs.unlinkSync(fp); } catch {}
  });
  q.run('DELETE FROM media WHERE id = ?', m.id);
  const next = q.get(`SELECT id FROM media WHERE vehicle_id = ? AND type='image' ORDER BY position ASC, id ASC LIMIT 1`, row.vehicle_id);
  q.run('UPDATE vehicles SET cover_media_id = ? WHERE id = ? AND (cover_media_id = ? OR cover_media_id IS NULL)', next ? next.id : null, row.vehicle_id, m.id);
  return { ok: true };
});
route('POST', '/api/admin/vehicles/:id/reorder', (req, res, m) => {
  csrfGuard(req);
  writeStaff(req);
  return (async () => {
    const b = await readJson(req);
    if (!Array.isArray(b.ids)) throw err(400, 'Provide media ids.');
    b.ids.forEach((id, i) => q.run('UPDATE media SET position = ? WHERE id = ? AND vehicle_id = ?', i, id, m.id));
    return { ok: true };
  })();
});

/* ---------- enquiries ---------- */
route('GET', '/api/admin/enquiries', (req, res, _g, url) => {
  staff(req);
  const s = url.searchParams;
  let where = '1=1'; const params = [];
  if (s.get('status')) { where += ' AND e.status = ?'; params.push(s.get('status')); }
  const rows = q.all(`SELECT e.*, v.slug, v.brand, v.model, v.year, u.name AS account_name FROM enquiries e
    LEFT JOIN vehicles v ON v.id = e.vehicle_id LEFT JOIN users u ON u.id = e.user_id
    WHERE ${where} ORDER BY CASE e.status WHEN 'new' THEN 0 ELSE 1 END, e.id DESC LIMIT 300`, ...params);
  return rows;
});
route('PUT', '/api/admin/enquiries/:id', (req, res, m) => {
  csrfGuard(req);
  const u = staff(req, ['admin', 'manager']);
  return (async () => {
    const b = await readJson(req);
    const e = q.get('SELECT * FROM enquiries WHERE id = ?', m.id);
    if (!e) throw err(404, 'Not found');
    if (b.status) q.run('UPDATE enquiries SET status = ? WHERE id = ?', ['new', 'in_progress', 'responded', 'closed'].includes(b.status) ? b.status : e.status, m.id);
    if (typeof b.adminNotes === 'string') q.run('UPDATE enquiries SET admin_notes = ? WHERE id = ?', b.adminNotes, m.id);
    if (b.respond && e.user_id) sendNotification(e.user_id, 'Update from DM Motor Group', String(b.respond).slice(0, 300), e.vehicle_id ? '/vehicles/' + (q.get('SELECT slug FROM vehicles WHERE id = ?', e.vehicle_id) || {}).slug : '/');
    if (b.status) logActivity(u.email, 'enquiry_updated', `#${m.id} → ${b.status}`);
    return { ok: true };
  })();
});

/* ---------- customers ---------- */
route('GET', '/api/admin/customers', (req) => {
  staff(req);
  return q.all(`SELECT u.id, u.email, u.name, u.phone, u.role, u.created_at,
    (SELECT COUNT(*) FROM favourites f WHERE f.user_id = u.id) AS favourites
    FROM users u ORDER BY CASE u.role WHEN 'admin' THEN 0 WHEN 'manager' THEN 1 WHEN 'viewer' THEN 2 ELSE 3 END, u.id DESC LIMIT 500`);
});
route('POST', '/api/admin/users', (req, res) => {
  csrfGuard(req);
  const u = requireAuth(req, ['admin']);
  return (async () => {
    const b = await readJson(req);
    const email = String(b.email || '').trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw err(400, 'Valid email required.');
    if (String(b.password || '').length < 8) throw err(400, 'Password at least 8 characters.');
    const role = ['admin', 'manager', 'viewer', 'customer'].includes(b.role) ? b.role : 'viewer';
    if (q.get('SELECT id FROM users WHERE email = ?', email)) throw err(409, 'Email already registered.');
    const r = q.run('INSERT INTO users (email, password_hash, name, phone, role, created_at) VALUES (?,?,?,?,?,?)',
      email, hashPassword(b.password), String(b.name || email).trim(), String(b.phone || ''), role, now());
    logActivity(u.email, 'staff_created', `${role}: ${email}`);
    return { ok: true, id: r.lastInsertRowid };
  })();
});
route('PUT', '/api/admin/users/:id', (req, res, m) => {
  csrfGuard(req);
  const u = requireAuth(req, ['admin']);
  return (async () => {
    const b = await readJson(req);
    const t = q.get('SELECT * FROM users WHERE id = ?', m.id);
    if (!t) throw err(404, 'Not found');
    if (t.id === u.id && b.role && b.role !== 'admin') throw err(400, 'You cannot remove your own admin role.');
    if (b.role) q.run('UPDATE users SET role = ? WHERE id = ?', ['admin', 'manager', 'viewer', 'customer'].includes(b.role) ? b.role : t.role, m.id);
    if (b.password) {
      if (String(b.password).length < 8) throw err(400, 'Password at least 8 characters.');
      q.run('UPDATE users SET password_hash = ? WHERE id = ?', hashPassword(b.password), m.id);
    }
    logActivity(u.email, 'user_updated', `#${m.id}`);
    return { ok: true };
  })();
});
route('DELETE', '/api/admin/users/:id', (req, res, m) => {
  csrfGuard(req);
  const u = requireAuth(req, ['admin']);
  const t = q.get('SELECT * FROM users WHERE id = ?', m.id);
  if (!t) throw err(404, 'Not found');
  if (t.id === u.id) throw err(400, 'You cannot delete your own account.');
  q.run('DELETE FROM users WHERE id = ?', m.id);
  logActivity(u.email, 'user_deleted', `#${m.id} (${t.email})`);
  return { ok: true };
});

/* ---------- testimonials ---------- */
route('GET', '/api/admin/testimonials', (req) => { staff(req); return q.all('SELECT * FROM testimonials ORDER BY CASE status WHEN \'pending\' THEN 0 ELSE 1 END, id DESC'); });
route('POST', '/api/admin/testimonials', (req, res) => {
  csrfGuard(req); writeStaff(req);
  return (async () => {
    const b = await readJson(req);
    if (!b.name || !b.text) throw err(400, 'Name and testimonial text are required.');
    const r = q.run('INSERT INTO testimonials (name, location, rating, text, status, created_at) VALUES (?,?,?,?,?,?)',
      String(b.name).trim(), String(b.location || ''), Math.min(Math.max(+b.rating || 5, 1), 5), String(b.text).trim(), b.status === 'approved' ? 'approved' : 'pending', now());
    return { ok: true, id: r.lastInsertRowid };
  })();
});
route('PUT', '/api/admin/testimonials/:id', (req, res, m) => {
  csrfGuard(req); writeStaff(req);
  return (async () => {
    const b = await readJson(req);
    if (b.status) q.run('UPDATE testimonials SET status = ? WHERE id = ?', ['pending', 'approved'].includes(b.status) ? b.status : 'pending', m.id);
    return { ok: true };
  })();
});
route('DELETE', '/api/admin/testimonials/:id', (req, res, m) => { csrfGuard(req); writeStaff(req); q.run('DELETE FROM testimonials WHERE id = ?', m.id); return { ok: true }; });

/* ---------- banners ---------- */
route('GET', '/api/promotions', (req) => {
  const rows = q.all('SELECT * FROM banners WHERE active = 1 ORDER BY position ASC, id ASC LIMIT 20');
  const covers = [
    ...q.all("SELECT m.url AS u FROM media m JOIN vehicles v ON v.id = m.vehicle_id WHERE v.status = 'published' AND m.type = 'image' ORDER BY m.id DESC LIMIT 12"),
    ...q.all("SELECT m.thumb_url AS u FROM media m JOIN vehicles v ON v.id = m.vehicle_id WHERE v.status = 'published' AND m.thumb_url != '' ORDER BY m.id DESC LIMIT 12"),
  ].map((r) => r.u || '').filter(Boolean).slice(0, 5);
  return {
    ok: true, covers,
    slides: rows.slice(0, 5).map((b) => ({
      id: b.id, title: b.title || '', subtitle: b.subtitle || '', image: b.image || '',
      videoUrl: b.video_url || '', link: b.link || '', pages: b.pages || 'all', position: b.position || 0,
    })),
  };
});
route('GET', '/api/admin/banners', (req) => { staff(req); return q.all('SELECT * FROM banners ORDER BY position ASC, id ASC'); });
route('POST', '/api/admin/banners', (req, res) => {
  csrfGuard(req); writeStaff(req);
  return (async () => {
    const b = await readJson(req);
    const r = q.run('INSERT INTO banners (title, subtitle, image, link, position, active, pages, video_url) VALUES (?,?,?,?,?,?,?,?)',
      String(b.title || 'New banner'), String(b.subtitle || ''), String(b.image || ''), String(b.link || ''),
      +b.position || 0, b.active === false ? 0 : 1,
      String(b.pages || 'all').slice(0, 200), String(b.videoUrl || '').slice(0, 600));
    return { ok: true, id: r.lastInsertRowid };
  })();
});
route('PUT', '/api/admin/banners/:id', (req, res, m) => {
  csrfGuard(req); writeStaff(req);
  return (async () => {
    const c = q.get('SELECT * FROM banners WHERE id = ?', m.id);
    if (!c) throw err(404, 'Not found');
    const b = await readJson(req);
    q.run('UPDATE banners SET title = ?, subtitle = ?, image = ?, link = ?, position = ?, active = ?, pages = ?, video_url = ? WHERE id = ?',
      b.title != null ? String(b.title) : c.title, b.subtitle != null ? String(b.subtitle) : c.subtitle,
      b.image != null ? String(b.image) : c.image, b.link != null ? String(b.link) : c.link,
      b.position != null ? +b.position : c.position, b.active != null ? (b.active ? 1 : 0) : c.active,
      b.pages != null ? String(b.pages).slice(0, 200) : (c.pages || 'all'), b.videoUrl != null ? String(b.videoUrl).slice(0, 600) : (c.video_url || ''), m.id);
    return { ok: true };
  })();
});
route('DELETE', '/api/admin/banners/:id', (req, res, m) => { csrfGuard(req); writeStaff(req); q.run('DELETE FROM banners WHERE id = ?', m.id); return { ok: true }; });
route('PUT', '/api/admin/banners/:id/image', (req, res, m) => {
  csrfGuard(req); writeStaff(req);
  return (async () => {
    const c = q.get('SELECT * FROM banners WHERE id = ?', m.id);
    if (!c) throw err(404, 'Not found');
    const ext = ('.' + (req.headers['content-type'] || 'image/jpeg').split('/')[1]).replace('jpeg', 'jpg');
    const name = `banner-${m.id}-${Date.now()}${ext === '.webp' ? '.webp' : '.jpg'}`;
    fs.mkdirSync(path.join(UPLOADS, 'banners'), { recursive: true });
    await readRawToFile(req, path.join(UPLOADS, 'banners', name), 20 * 1024 * 1024);
    q.run('UPDATE banners SET image = ? WHERE id = ?', `/media/banners/${name}`, m.id);
    return { ok: true, image: `/media/banners/${name}` };
  })();
});

route('PUT', '/api/admin/banners/:id/video', (req, res, m) => {
  csrfGuard(req); writeStaff(req);
  return (async () => {
    const c = q.get('SELECT * FROM banners WHERE id = ?', m.id);
    if (!c) throw err(404, 'Not found');
    const ct = String(req.headers['content-type'] || '').split(';')[0].trim().toLowerCase();
    const extMap = { 'video/mp4': '.mp4', 'video/webm': '.webm', 'video/quicktime': '.mov' };
    if (!extMap[ct]) throw err(400, 'Promotional video must be MP4, WebM or MOV.');
    const name = `banner-video-${m.id}-${Date.now()}${extMap[ct]}`;
    fs.mkdirSync(path.join(UPLOADS, 'banners'), { recursive: true });
    await readRawToFile(req, path.join(UPLOADS, 'banners', name), 50 * 1024 * 1024);
    q.run('UPDATE banners SET video_url = ? WHERE id = ?', `/media/banners/${name}`, m.id);
    return { ok: true, videoUrl: `/media/banners/${name}` };
  })();
});

/* ---------- public checkout API (production parity for local testing) ---------- */
route('GET', '/api/payment-methods/bank-accounts', (req) => {
  const rows = q.all('SELECT * FROM bank_accounts WHERE active = 1 ORDER BY position ASC, id ASC');
  const accounts = rows.map((a) => ({
    id: String(a.id), label: a.label || '', bankName: a.bankName, accountName: a.accountName,
    accountNumber: a.accountNumber, routingNumber: a.routing_number || '', accountType: a.accountType, currency: a.currency,
    country: a.country || '', branch: a.branch || '', swift: a.swift || '', iban: a.iban || '',
    instructions: a.instructions || '',
  }));
  return { accounts, currencies: [...new Set(accounts.map((a) => a.currency))], activeCurrencies: [...new Set(accounts.map((a) => a.currency))] };
});
function checkoutVehicleLocal(v, slug) {
  if (!v) throw err(404, 'That vehicle could not be found. Please open the vehicle again from the showroom.');
  if (slug && String(slug).toLowerCase() !== String(v.slug).toLowerCase()) throw err(409, 'The vehicle in this checkout does not match the link you opened. Please open the vehicle again from the showroom.');
  if (v.status === 'reserved') throw err(409, `${v.brand} ${v.model} ${v.year} is reserved for another buyer and cannot be purchased online.`);
  if (v.status === 'sold') throw err(409, `${v.brand} ${v.model} ${v.year} has been sold.`);
  if (v.status === 'coming_soon') throw err(409, `${v.brand} ${v.model} ${v.year} is coming soon and is not available for purchase yet.`);
  if (v.status === 'draft' || v.status === 'under_verification') throw err(409, `${v.brand} ${v.model} ${v.year} is under verification and cannot be purchased yet.`);
  if (v.status !== 'published') throw err(409, `${v.brand} ${v.model} ${v.year} is not available for purchase right now.`);
  if (!(Number(v.price) > 0)) throw err(400, 'This vehicle has no confirmed selling price yet. Please contact the dealership rather than making a payment.');
  return v;
}
function resolveCheckoutVehicle(b) {
  const byId = b.vehicleId != null && /^\d+$/.test(String(b.vehicleId)) ? q.get('SELECT * FROM vehicles WHERE id = ?', +b.vehicleId) : null;
  const bySlug = !byId && b.slug ? q.get('SELECT * FROM vehicles WHERE slug = ?', String(b.slug)) : null;
  return checkoutVehicleLocal(byId || bySlug, b.slug);
}
route('POST', '/api/payments/online', async (req) => {
  /* guest checkout is allowed, exactly like production */
  const u = authUser(req);
  const b = await readJson(req);
  const v = resolveCheckoutVehicle(b);
  const amount = Number(v.price);
  if (b.currency && String(b.currency).toUpperCase() !== String(v.currency || 'USD').toUpperCase()) throw err(400, `Please pay in ${v.currency || 'USD'} for this vehicle.`);
  if (b.amount != null && Math.abs(Number(b.amount) - amount) > 0.01) throw err(400, 'The payment amount must match the vehicle selling price.');
  const cfg = onlinePaymentConfig();
  if (!cfg) throw err(503, 'Online card payments are not available at the moment. Please contact our team or pay by bank transfer.');
  const email = String(b.email || '').toLowerCase();
  const prior = q.get(`SELECT * FROM vehicle_purchases WHERE vehicle_id = ? AND customer_email = ? AND status NOT IN ('cancelled','refunded') ORDER BY id DESC LIMIT 1`, v.id, email);
  const reference = prior ? prior.purchase_reference : genRef('DMG');
  const priorPay = prior ? q.get("SELECT * FROM purchase_payments WHERE purchase_id = ? AND payment_method = 'flutterwave' ORDER BY id DESC LIMIT 1", prior.id) : null;
  if (priorPay && priorPay.status === 'verified') {
    return { ok: true, alreadyPaid: true, status: 'confirmed', reference, id: prior.id, amount, currency: v.currency || 'USD', fees: 0, vehicleSlug: v.slug, vehicle: { id: v.id, slug: v.slug, brand: v.brand, model: v.model, year: v.year, price: amount, currency: v.currency || 'USD' } };
  }
  let purchaseId = prior && prior.id;
  if (!prior) {
    const ins = q.run(`INSERT INTO vehicle_purchases (purchase_reference, vehicle_id, customer_id, customer_name, customer_email, vehicle_price, currency, deposit_amount, total_paid, status, payment_method, created_at, updated_at)
      VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)`, reference, v.id, u ? u.id : null, String(b.name || (u && u.name) || ''), email, amount, v.currency || 'USD', 0, 0, 'payment_awaiting', 'flutterwave', new Date().toISOString(), new Date().toISOString());
    purchaseId = ins.lastInsertRowid;
    q.run(`INSERT INTO purchase_payments (purchase_id, payment_reference, amount, currency, payment_type, status, payment_method, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?,?)`,
      purchaseId, genRef('PAY'), amount, v.currency || 'USD', 'full_payment', 'pending', 'flutterwave', new Date().toISOString(), new Date().toISOString());
  }
  const origin = new URL(req.url, 'http://x').origin;
  const session = await createFlutterwaveCheckout(cfg, {
    txRef: reference, amountMinor: flutterwaveAmountMinor(amount, v.currency || 'USD'), currency: v.currency || 'USD',
    customerEmail: email, customerName: String(b.name || (u && u.name) || ''), customerPhone: String(b.phone || ''),
    redirectUrl: `${origin}/checkout/${encodeURIComponent(v.slug)}?dm_paid=${encodeURIComponent(reference)}`,
    productName: `${v.brand} ${v.model} ${v.year}`,
  });
  logActivity(u ? u.email : email, 'payment_created_flutterwave', `${reference} - ${v.brand} ${v.model}`);
  return { ok: true, reference, id: purchaseId, amount, currency: v.currency || 'USD', fees: 0, redirectUrl: session.link, vehicleSlug: v.slug, vehicle: { id: v.id, slug: v.slug, brand: v.brand, model: v.model, year: v.year, price: amount, currency: v.currency || 'USD' } };
});
route('POST', '/api/payments/flutterwave/verify', async (req) => {
  /* the buyer returns from the hosted checkout, often as a guest */
  authUser(req);
  const b = await readJson(req);
  const ref = String(b.reference || '').trim();
  const p = q.get('SELECT * FROM vehicle_purchases WHERE purchase_reference = ?', ref);
  if (!p) throw err(404, 'We could not find a payment with that reference.');
  const cfg = onlinePaymentConfig();
  if (!cfg) throw err(503, 'Online card payments are not available.');
  const tx = await verifyFlutterwaveTransaction(cfg, ref);
  if (String(tx.status) !== 'successful') return { ok: true, status: 'pending', reference: ref };
  const pay = q.get("SELECT * FROM purchase_payments WHERE purchase_id = ? AND payment_method = 'flutterwave' ORDER BY id DESC LIMIT 1", p.id);
  if (!pay || pay.status !== 'verified') {
    if (pay) q.run("UPDATE purchase_payments SET status = 'verified', transaction_reference = ?, verified_at = ? WHERE id = ?", String(tx.flw_ref || ref), new Date().toISOString(), pay.id);
    else q.run(`INSERT INTO purchase_payments (purchase_id, payment_reference, amount, currency, payment_type, status, payment_method, transaction_reference, verified_at, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?)`,
      p.id, genRef('PAY'), Math.abs(Number(tx.amount) || 0) / 100, p.currency, 'full_payment', 'verified', 'flutterwave', String(tx.flw_ref || ref), new Date().toISOString(), new Date().toISOString(), new Date().toISOString());
    q.run('UPDATE vehicle_purchases SET total_paid = ?, status = ?, updated_at = ? WHERE id = ?', Number(p.vehicle_price || 0), 'paid', new Date().toISOString(), p.id);
  }
  logActivity('customer', 'online_payment_confirmed', `${ref} verified`);
  return { ok: true, status: 'confirmed', reference: ref, amount: Number(p.vehicle_price || 0), currency: p.currency };
});
route('POST', '/api/payments', async (req) => {
  /* guest checkout is allowed, exactly like production: the account is optional */
  const u = authUser(req);
  const b = await readJson(req);
  const v = resolveCheckoutVehicle(b);
  const account = q.get('SELECT * FROM bank_accounts WHERE id = ? AND active = 1', +b.accountId || 0);
  if (!account) throw err(400, 'That payment account is not available. Please pick one of the active accounts.');
  const amount = Number(v.price);
  if (String(account.currency || '').toUpperCase() !== String(v.currency || 'USD').toUpperCase()) throw err(400, `That account is a ${account.currency} account.`);
  const email = String(b.email || '').toLowerCase();
  let prior = q.get(`SELECT * FROM vehicle_purchases WHERE vehicle_id = ? AND customer_email = ? AND status NOT IN ('cancelled','refunded') ORDER BY id DESC LIMIT 1`, v.id, email);
  if (prior && prior.payment_method === 'flutterwave') prior = null; /* a card order is a different purchase */
  const reference = prior ? prior.purchase_reference : genRef('DMG');
  let purchaseId = prior && prior.id;
  if (!prior) {
    const ins = q.run(`INSERT INTO vehicle_purchases (purchase_reference, vehicle_id, customer_id, customer_name, customer_email, vehicle_price, currency, deposit_amount, total_paid, status, payment_method, created_at, updated_at)
      VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)`, reference, v.id, u ? u.id : null, String(b.name || ''), email, amount, v.currency || 'USD', 0, 0, 'payment_awaiting', 'bank_transfer', new Date().toISOString(), new Date().toISOString());
    purchaseId = ins.lastInsertRowid;
  }
  /* every order reference must resolve to a payment row: a returning buyer
   * reuses the purchase, so make sure its payment record exists too */
  let pay = q.get('SELECT * FROM purchase_payments WHERE purchase_id = ? ORDER BY id DESC LIMIT 1', purchaseId);
  if (!pay) {
    const ins2 = q.run(`INSERT INTO purchase_payments (purchase_id, payment_reference, amount, currency, payment_type, status, payment_method, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?,?)`,
      purchaseId, genRef('PAY'), amount, v.currency || 'USD', 'full_payment', 'pending', 'bank_transfer', new Date().toISOString(), new Date().toISOString());
    pay = q.get('SELECT * FROM purchase_payments WHERE id = ?', ins2.lastInsertRowid);
  }
  /* snapshot of the receiving account, so the payment page always shows the
   * account this order was placed against (never a hand-typed value) */
  const bankSnapshot = JSON.stringify({
    bankName: account.bankName, accountHolder: account.accountName, accountNumber: account.accountNumber,
    routingNumber: account.routing_number || '', accountType: account.accountType, currency: account.currency,
    swift: account.swift || '', iban: account.iban || '', bankAddress: account.branch || '',
    instructions: account.instructions || '',
  });
  q.run('UPDATE purchase_payments SET bank_snapshot = ? WHERE id = ?', bankSnapshot, pay.id);
  /* delivery choices from checkout are stored on the order record */
  const deliveryMethod = DELIVERY_METHODS_LOCAL.includes(String(b.deliveryMethod || '')) ? String(b.deliveryMethod) : 'delivery_quoted';
  orderMetaSave(reference, {
    deliveryMethod,
    phone: String(b.phone || '').trim().slice(0, 60),
    address: String(b.address || '').trim().slice(0, 300), city: String(b.city || '').trim().slice(0, 120),
    state: String(b.state || '').trim().slice(0, 120), zip: String(b.zip || '').trim().slice(0, 30),
    country: String(b.country || '').trim().slice(0, 120), notes: String(b.deliveryNotes || '').trim().slice(0, 500),
  });
  logActivity(u ? u.email : email, 'payment_created', `${reference} - ${v.brand} ${v.model}`);
  if (!prior) {
    const purchaseRow = q.get('SELECT * FROM vehicle_purchases WHERE id = ?', purchaseId);
    if (purchaseRow) {
      if (purchaseRow.customer_id) { try { sendNotification(purchaseRow.customer_id, 'Order received', `Order ${reference} for the ${v.brand} ${v.model} ${v.year} is recorded. Transfer ${v.currency || 'USD'} ${Number(amount).toLocaleString()} quoting your reference, then upload your receipt.`, '/account'); } catch {} }
      sendMailLocal(email, `Your bank transfer details for the ${v.brand} ${v.model} - ${reference}`,
        `Dear ${String(b.name || 'customer')},\n\nThank you. Here are the bank transfer details for the ${v.brand} ${v.model} ${v.year}.\n\nAmount to transfer: ${v.currency || 'USD'} ${Number(amount).toLocaleString()}\nBank: ${account.bankName}${account.branch ? ' - ' + account.branch : ''}\nAccount name: ${account.accountName}\nAccount number: ${account.accountNumber}\n${account.iban ? 'IBAN: ' + account.iban + '\n' : ''}${account.swift ? 'SWIFT / BIC: ' + account.swift + '\n' : ''}Your transaction reference: ${reference}\n\nPlease quote the reference with your transfer and upload the receipt on the bank transfer page.\n\nWe never confirm a payment automatically: our accounts team checks the money in our bank account and then confirms your order.\n\nKind regards,\nDM Motor Group`).catch(() => {});
    }
  }
  return { ok: true, reference, id: pay.id, amount, currency: v.currency || 'USD', fees: 0,
    account: { id: String(account.id), bankName: account.bankName, accountName: account.accountName, accountNumber: account.accountNumber, currency: account.currency, branch: account.branch || '', swift: account.swift || '', iban: account.iban || '', instructions: account.instructions || '' },
    instructions: account.instructions || '', message: 'Transfer the exact amount and quote your reference. Our accounts team verifies every payment by hand.',
    vehicle: { id: v.id, slug: v.slug, brand: v.brand, model: v.model, year: v.year, price: amount, currency: v.currency || 'USD' } };
});

/* ---------- customer: lookup a payment by reference (public-ish, used on the bank-transfer page and account) ---------- */
route('GET', '/api/payments/lookup', async (req) => {
  const ref = String((req.url ? new URL(req.url, 'http://x').searchParams : new URLSearchParams()).get('reference') || '').trim();
  if (!ref) throw err(400, 'A payment reference is required.');
  /* the customer may hold either the order (purchase) reference or the
   * payment reference printed on their transfer receipt */
  let pm = q.get('SELECT * FROM purchase_payments WHERE payment_reference = ?', ref);
  if (!pm) {
    const purchase = q.get('SELECT id FROM vehicle_purchases WHERE purchase_reference = ?', ref);
    if (purchase) pm = q.get('SELECT * FROM purchase_payments WHERE purchase_id = ? ORDER BY id DESC LIMIT 1', purchase.id);
  }
  if (!pm) throw err(404, 'We could not find a payment with that reference.');
  const p = q.get('SELECT * FROM vehicle_purchases WHERE id = ?', pm.purchase_id);
  if (!p) throw err(404, 'The purchase for this payment could not be found.');
  const v = q.get('SELECT id,brand,model,year,slug FROM vehicles WHERE id = ?', p.vehicle_id);
  return {
    id: pm.id,
    reference: pm.payment_reference,
    status: pm.status,
    statusLabel: PAYMENT_STATUS_LABEL(pm.status),
    amount: Number(pm.amount),
    currency: pm.currency,
    vehicle: v ? { id: v.id, slug: v.slug, brand: v.brand, model: v.model, year: v.year } : null,
    bank: (() => { try { const b = JSON.parse(pm.bank_snapshot || '{}'); return b && b.bankName ? b : null; } catch { return null; } })(),
    submittedAt: pm.created_at,
    reviewNote: pm.rejection_reason || '',
    /* receipt files are private: never hand the customer (or anyone) a direct file link */
    receiptUrl: '',
  };
});

/* ---------- customer: upload a payment receipt (evidence) ----------
 * Mirrors the production contract: the file is the raw request body and the
 * metadata travels in the query string, so the same front-end code works
 * against both backends. */
route('POST', '/api/payments/:id/receipt', async (req, _res, m, url) => {
  const id = +m.id;
  const s = url.searchParams;
  const reference = String(s.get('reference') || '').trim();
  const fileName = String(s.get('fileName') || 'receipt.jpg').slice(0, 120);
  const customerReference = String(s.get('customerReference') || '').trim().slice(0, 120);
  const amountTransferred = Number(s.get('amountTransferred') || 0) || 0;
  const paymentDate = String(s.get('paymentDate') || '').trim().slice(0, 30);
  const paymentNotes = String(s.get('paymentNotes') || '').trim().slice(0, 1000);
  const pm = q.get('SELECT * FROM purchase_payments WHERE id = ?', id);
  if (!pm) throw err(404, 'Payment not found.');
  const purchase = q.get('SELECT * FROM vehicle_purchases WHERE id = ?', pm.purchase_id) || {};
  const refOk = reference && (reference === pm.payment_reference || reference === purchase.purchase_reference);
  if (!refOk) throw err(403, 'The transaction reference does not match.');
  if (['verified', 'rejected', 'refunded'].includes(pm.status)) {
    throw err(409, 'This payment can no longer accept a receipt. Please contact the dealership.');
  }
  /* duplicate protection: a receipt already submitted and under review cannot
   * be submitted again - prevents accidental double uploads */
  if (['awaiting_verification', 'under_verification'].includes(pm.status)) {
    throw err(409, 'Your payment confirmation has already been submitted and is awaiting verification. Please wait for our accounts team to review it.');
  }
  if (!customerReference) throw err(400, 'Please enter the payment reference.');
  if (!(amountTransferred > 0)) throw err(400, 'Please enter the amount you transferred.');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(paymentDate)) throw err(400, 'Please enter the date of your payment.');
  const ext = (fileName.toLowerCase().match(/\.([a-z0-9]+)$/i) || [])[1] || 'jpg';
  if (!['jpg', 'jpeg', 'png', 'webp', 'pdf'].includes(ext)) throw err(400, 'Upload a JPG, JPEG, PNG or PDF receipt.');
  const dir = path.join(UPLOADS, 'receipts');
  fs.mkdirSync(dir, { recursive: true });
  const file = `receipt-${id}-${Date.now().toString(36)}-${crypto.randomBytes(4).toString('hex')}.${ext}`;
  await readRawToFile(req, path.join(dir, file), 8 * 1024 * 1024);
  const receiptUrl = '/media/receipts/' + file;
  q.run(`UPDATE purchase_payments SET receipt_url = ?, status = 'awaiting_verification', customer_reference = ?, amount_transferred = ?, payment_date = ?, payment_notes = ?, updated_at = ? WHERE id = ?`,
    receiptUrl, customerReference, amountTransferred, paymentDate, paymentNotes, new Date().toISOString(), id);
  logActivity('customer', 'payment_receipt_uploaded', `payment #${id} ${pm.payment_reference} (bank ref ${customerReference})`);
  if (purchase && purchase.id) notifyPurchase(purchase, `We received your payment receipt - ${purchase.purchase_reference}`,
    `Dear ${purchase.customer_name || 'customer'},\n\nThank you - we have received your transfer receipt for reference ${purchase.purchase_reference}.\nOur accounts team will verify the payment in our bank account and confirm your order, usually within one working day.\nYou can track every step in My Account.\n\nKind regards,\nDM Motor Group`,
    `We received your transfer receipt for reference ${purchase.purchase_reference}.`);
  return { ok: true, reference: pm.payment_reference, status: 'awaiting_verification', statusLabel: PAYMENT_STATUS_LABEL('awaiting_verification'), receiptUrl };
});

/* =====================================================================
   VEHICLE SOURCING REQUESTS + DEPOSITS
   A customer who missed a sold-out vehicle asks us to source another one.
   Requests live in the settings table as JSON records (the same durable
   pattern the AI vehicle drafts use), so the feature needs no schema change
   and works identically on the local server and in production.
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
const sourcingAll = () => q.all('SELECT value FROM settings WHERE key LIKE ?', SOURCING_PREFIX + '%')
  .map((r) => { try { return JSON.parse(r.value); } catch { return null; } }).filter(Boolean);
const sourcingGet = (ref) => {
  const row = q.get('SELECT value FROM settings WHERE key = ?', SOURCING_PREFIX + String(ref || '').toLowerCase());
  try { return row ? JSON.parse(row.value) : null; } catch { return null; }
};
const sourcingSave = (r) => {
  r.updatedAt = now();
  q.run('INSERT INTO settings (key,value) VALUES (?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value', SOURCING_PREFIX + String(r.reference).toLowerCase(), JSON.stringify(r));
};
const sourcingHistory = (r, by, from, to, note = '') => {
  r.history = Array.isArray(r.history) ? r.history : [];
  r.history.push({ at: now(), by, from: from || '', to: to || '', note: String(note || '').slice(0, 500) });
  r.history = r.history.slice(-60);
};
const sourcingPublic = (r) => ({
  reference: r.reference, status: r.status, statusLabel: sourcingStatusLabel(r.status),
  requestedVehicle: r.requestedVehicle || null,
  customer: { name: r.customer.name, email: (r.customer.email || '').replace(/^(.).*(@.*)$/, '$1***$2') },
  preferences: r.preferences, foundVehicle: r.foundVehicle || null,
  deposit: r.deposit ? {
    amount: r.deposit.amount || 0, currency: r.deposit.currency || 'USD', terms: r.deposit.terms || '',
    termsAcceptedAt: r.deposit.termsAcceptedAt || '', hasReceipt: !!r.deposit.receiptUrl,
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

/* customer: create a sourcing request */
route('POST', '/api/sourcing-requests', async (req) => {
  const ip = ipOf(req);
  if (!rateLimit('sourcing:' + (ip || 'x'), 6, 3600e3)) throw err(429, 'Too many requests. Please try again later.');
  const b = await readJson(req, 32 * 1024);
  const name = String(b.name || '').trim().slice(0, 120);
  const email = String(b.email || '').trim().toLowerCase().slice(0, 160);
  if (name.length < 2) throw err(400, 'Please enter your full name.');
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) throw err(400, 'Please enter a valid email address.');
  const source = b.vehicleId ? q.get('SELECT * FROM vehicles WHERE id = ?', +b.vehicleId) : null;
  const u = authUser(req);
  const reference = genRef('SRC');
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
    deposit: { amount: 0, currency: 'USD', terms: SOURCING_TERMS, termsAcceptedAt: '', receiptUrl: '', receiptName: '', customerReference: '', amountTransferred: 0, paymentDate: '', paymentNotes: '', submittedAt: '', verifiedAt: '', verifiedBy: '', reviewNote: '' },
    foundVehicle: null, quotation: null,
    purchaseDeposit: { state: 'not_due', required: 0, currency: 'USD', termsAcceptedAt: '', receiptUrl: '', receiptName: '', customerReference: '', amountTransferred: 0, paymentDate: '', paymentNotes: '', submittedAt: '', verifiedAt: '', verifiedBy: '', reviewNote: '' },
    customerNote: '', adminNote: '',
    history: [{ at: now(), by: 'system', from: '', to: 'awaiting_sourcing_deposit', note: 'Request received. Our sourcing team will confirm the deposit amount.' }],
    createdAt: now(), updatedAt: now(), approvedAt: '', completedAt: '',
  };
  sourcingSave(r);
  logActivity(email, 'sourcing_request_created', `${reference} - ${r.preferences.make} ${r.preferences.model}`);
  if (u) sendNotification(u.id, 'Sourcing request received', `Your request ${reference} has been received. Our team will confirm the sourcing deposit amount shortly.`, '/sourcing-deposit/' + reference);
  return { ok: true, reference, status: r.status, statusLabel: sourcingStatusLabel(r.status) };
});

/* customer: read a request by its reference */
route('GET', '/api/sourcing-requests/lookup', (req, res, _g, url) => {
  const ref = String(url.searchParams.get('reference') || '').trim();
  if (!ref) throw err(400, 'A request reference is required.');
  const r = sourcingGet(ref);
  if (!r) throw err(404, 'We could not find a sourcing request with that reference.');
  return sourcingPublic(r);
});

/* customer: my requests (account) */
route('GET', '/api/sourcing-requests/mine', (req) => {
  const u = requireAuth(req);
  return { items: sourcingAll().filter((r) => r.userId === u.id || r.customer.email === u.email).sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt))).map(sourcingPublic) };
});

/* customer: accept terms */
route('POST', '/api/sourcing-requests/:reference/accept-terms', (req, res, m) => {
  const r = sourcingGet(m.reference);
  if (!r) throw err(404, 'Sourcing request not found.');
  r.deposit = r.deposit || {};
  if (!r.deposit.termsAcceptedAt) r.deposit.termsAcceptedAt = now();
  sourcingSave(r);
  return { ok: true, acceptedAt: r.deposit.termsAcceptedAt };
});

/* customer: upload the deposit transfer receipt - never marks the deposit paid */
route('POST', '/api/sourcing-requests/:reference/receipt', async (req, _res, m, url) => {
  const r = sourcingGet(m.reference);
  if (!r) throw err(404, 'Sourcing request not found.');
  const s = url.searchParams;
  const kind = String(s.get('kind') || 'sourcing') === 'purchase' ? 'purchase' : 'sourcing';
  if (kind === 'purchase') {
    r.purchaseDeposit = r.purchaseDeposit || {};
    if (!(Number(r.purchaseDeposit.required) > 0)) throw err(409, 'The 50% purchase deposit has not been requested yet.');
    if (!['due', 'receipt_submitted'].includes(r.purchaseDeposit.state)) throw err(409, 'This purchase deposit no longer accepts a receipt.');
  } else {
    if (!(Number(r.deposit && r.deposit.amount) > 0)) throw err(409, 'The sourcing deposit amount has not been set yet. Please contact the dealership.');
    if (!['awaiting_sourcing_deposit', 'payment_submitted', 'deposit_under_verification'].includes(r.status)) throw err(409, 'This request no longer accepts a deposit receipt.');
  }
  const fileName = String(s.get('fileName') || 'receipt.jpg').slice(0, 120);
  const customerReference = String(s.get('customerReference') || '').trim().slice(0, 120);
  const amountTransferred = Number(s.get('amountTransferred') || 0) || 0;
  const paymentDate = String(s.get('paymentDate') || '').trim().slice(0, 30);
  const paymentNotes = String(s.get('paymentNotes') || '').trim().slice(0, 1000);
  if (!customerReference) throw err(400, 'Please enter the payment reference.');
  if (!(amountTransferred > 0)) throw err(400, 'Please enter the amount you transferred.');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(paymentDate)) throw err(400, 'Please enter the date of your payment.');
  const ext = (fileName.toLowerCase().match(/\.([a-z0-9]+)$/) || [])[1] || 'jpg';
  if (!['jpg', 'jpeg', 'png', 'webp', 'pdf'].includes(ext)) throw err(400, 'Upload a JPG, JPEG, PNG or PDF receipt.');
  const dir = path.join(UPLOADS, 'receipts');
  fs.mkdirSync(dir, { recursive: true });
  const file = `sourcing-${kind}-${String(r.reference).toLowerCase()}-${Date.now().toString(36)}-${crypto.randomBytes(4).toString('hex')}.${ext}`;
  await readRawToFile(req, path.join(dir, file), 8 * 1024 * 1024);
  const from = r.status;
  const receipt = { receiptUrl: '/media/receipts/' + file, receiptName: fileName, customerReference, amountTransferred, paymentDate, paymentNotes, submittedAt: now() };
  if (kind === 'purchase') {
    r.purchaseDeposit = { ...r.purchaseDeposit, ...receipt, state: 'receipt_submitted' };
    sourcingHistory(r, r.customer.email, from, from, `50% purchase deposit receipt submitted (${customerReference}).`);
    sourcingSave(r);
    logActivity(r.customer.email, 'sourcing_purchase_deposit_receipt', `${r.reference} ${customerReference}`);
    if (r.userId) sendNotification(r.userId, 'Purchase deposit receipt received', 'Our accounts team will verify the 50% deposit and confirm it by hand.', '/sourcing-deposit/' + r.reference);
    return { ok: true, reference: r.reference, status: from, statusLabel: sourcingStatusLabel(from), purchaseDepositState: r.purchaseDeposit.state };
  }
  r.deposit = { ...r.deposit, ...receipt };
  r.status = 'payment_submitted';
  sourcingHistory(r, r.customer.email, from, r.status, `Deposit receipt submitted (${customerReference}).`);
  sourcingSave(r);
  logActivity(r.customer.email, 'sourcing_deposit_receipt', `${r.reference} ${customerReference}`);
  if (r.userId) sendNotification(r.userId, 'Sourcing deposit receipt received', 'Our accounts team will verify your deposit and confirm it by hand.', '/sourcing-deposit/' + r.reference);
  return { ok: true, reference: r.reference, status: r.status, statusLabel: sourcingStatusLabel(r.status) };
});

/* customer: accept the verified quotation and written purchase terms.
 * The 50% purchase deposit is requested only after this acceptance. */
route('POST', '/api/sourcing-requests/:reference/accept-quotation', async (req, res, m) => {
  const r = sourcingGet(m.reference);
  if (!r) throw err(404, 'Sourcing request not found.');
  const quote = r.quotation || {};
  if (!(Number(quote.amount) > 0)) throw err(409, 'No verified quotation has been issued yet.');
  const b = await readJson(req, 8 * 1024);
  if (!b.acceptTerms) throw err(400, 'Please accept the quotation and purchase terms to continue.');
  quote.acceptedAt = now();
  r.quotation = quote;
  r.purchaseDeposit = { ...(r.purchaseDeposit || {}), state: 'due', required: Math.round(Number(quote.amount) * 0.5), currency: quote.currency || 'USD', termsAcceptedAt: now() };
  sourcingHistory(r, r.customer.email, r.status, r.status, 'Customer accepted the quotation and purchase terms.');
  sourcingSave(r);
  if (r.userId) sendNotification(r.userId, 'Quotation accepted', 'The 50% purchase deposit is now due. Payment instructions are on your sourcing page.', '/sourcing-deposit/' + r.reference);
  return { ok: true, required: r.purchaseDeposit.required, currency: r.purchaseDeposit.currency };
});

/* customer: approve or decline the sourced vehicle */
route('POST', '/api/sourcing-requests/:reference/customer-action', async (req, res, m) => {
  const r = sourcingGet(m.reference);
  if (!r) throw err(404, 'Sourcing request not found.');
  if (r.status !== 'awaiting_customer_approval') throw err(409, 'This request is not awaiting your approval.');
  const b = await readJson(req, 8 * 1024);
  const note = String(b.note || '').trim().slice(0, 1000);
  const from = r.status;
  if (b.action === 'approve') { r.status = 'sourcing_completed'; r.approvedAt = now(); r.completedAt = now(); }
  else if (b.action === 'decline') { r.status = 'sourcing_in_progress'; r.customerNote = note; }
  else throw err(400, 'Unknown action.');
  sourcingHistory(r, r.customer.email, from, r.status, note || (b.action === 'approve' ? 'Customer approved the sourced vehicle.' : 'Customer declined the sourced vehicle.'));
  sourcingSave(r);
  if (r.userId) sendNotification(r.userId, b.action === 'approve' ? 'Sourced vehicle approved' : 'Sourced vehicle declined', b.action === 'approve' ? 'Our team will contact you about the purchase balance and delivery.' : 'Our team will continue searching for another matching vehicle.', '/sourcing-deposit/' + r.reference);
  return { ok: true, status: r.status, statusLabel: sourcingStatusLabel(r.status) };
});

/* ---------------- admin: sourcing requests ---------------- */
route('GET', '/api/admin/sourcing-requests', (req) => {
  staff(req);
  return { items: sourcingAll().sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt))), statuses: SOURCING_STATUSES.map(([key, label]) => ({ key, label })) };
});
route('PUT', '/api/admin/sourcing-requests/:reference', async (req, res, m) => {
  csrfGuard(req);
  const u = writeStaff(req);
  const r = sourcingGet(m.reference);
  if (!r) throw err(404, 'Sourcing request not found.');
  const b = await readJson(req, 64 * 1024);
  const from = r.status;
  if (b.depositAmount != null) {
    const amount = Number(b.depositAmount);
    if (!(amount >= 0)) throw err(400, 'The deposit amount must be a positive number.');
    r.deposit = { ...(r.deposit || {}), amount, currency: String(b.depositCurrency || (r.deposit || {}).currency || 'USD').slice(0, 4) };
    if (b.depositTerms != null) r.deposit.terms = String(b.depositTerms).slice(0, 2000);
  } else if (b.depositTerms != null) {
    r.deposit = { ...(r.deposit || {}), terms: String(b.depositTerms).slice(0, 2000) };
  }
  if (b.status != null) {
    if (!SOURCING_STATUSES.some(([k]) => k === b.status)) throw err(400, 'Unknown sourcing status.');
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
    r.quotation = { amount: Number(b.quotation.amount) || 0, currency: String(b.quotation.currency || 'USD').slice(0, 4), note: String(b.quotation.note || '').slice(0, 2000), terms: String(b.quotation.terms || '').slice(0, 4000), url: String(b.quotation.url || '').slice(0, 500), sentAt: now(), acceptedAt: '' };
    const quoted = Number(r.quotation.amount);
    r.purchaseDeposit = { ...(r.purchaseDeposit || {}), state: quoted > 0 ? 'awaiting_acceptance' : 'not_due', required: quoted > 0 ? Math.round(quoted * 0.5) : 0, currency: r.quotation.currency, termsAcceptedAt: '' };
  }
  if (r.status !== from) {
    sourcingHistory(r, u.email, from, r.status, String(b.note || 'Status updated by the dealership.').slice(0, 500));
    if (r.userId) sendNotification(r.userId, 'Sourcing request update', `Your request ${r.reference} is now: ${sourcingStatusLabel(r.status)}.`, '/sourcing-deposit/' + r.reference);
  }
  sourcingSave(r);
  logActivity(u.email, 'sourcing_request_updated', `${r.reference} ${from} -> ${r.status}`);
  return { ok: true, item: r };
});
route('POST', '/api/admin/sourcing-requests/:reference/verify-deposit', async (req, res, m) => {
  csrfGuard(req);
  const u = writeStaff(req);
  const r = sourcingGet(m.reference);
  if (!r) throw err(404, 'Sourcing request not found.');
  const b = await readJson(req, 16 * 1024);
  const from = r.status;
  if (!b.approved) {
    r.deposit = { ...(r.deposit || {}), reviewNote: String(b.note || '').slice(0, 1000) };
    r.status = 'awaiting_sourcing_deposit';
    sourcingHistory(r, u.email, from, r.status, 'Deposit not confirmed: ' + String(b.note || 'no reason given'));
  } else {
    const received = Number(b.amountReceived);
    if (!(received > 0)) throw err(400, 'Enter the amount you actually received in the bank account.');
    r.deposit = { ...(r.deposit || {}), verifiedAt: now(), verifiedBy: u.email, reviewNote: String(b.note || `Bank verified: received ${received}`).slice(0, 1000) };
    r.status = 'deposit_confirmed';
    sourcingHistory(r, u.email, from, r.status, `Deposit confirmed after bank verification (received ${received}).`);
  }
  sourcingSave(r);
  if (r.userId) sendNotification(r.userId, b.approved ? 'Sourcing deposit confirmed' : 'Sourcing deposit needs attention', b.approved ? 'Your deposit has been verified. Vehicle sourcing is starting.' : 'We could not confirm your deposit yet. Please check the payment details.', '/sourcing-deposit/' + r.reference);
  logActivity(u.email, 'sourcing_deposit_verified', `${r.reference} ${b.approved ? 'confirmed' : 'not confirmed'}`);
  return { ok: true, status: r.status, statusLabel: sourcingStatusLabel(r.status) };
});
/* admin: verify the 50% purchase deposit after checking the bank account */
route('POST', '/api/admin/sourcing-requests/:reference/verify-purchase-deposit', async (req, res, m) => {
  csrfGuard(req);
  const u = writeStaff(req);
  const r = sourcingGet(m.reference);
  if (!r) throw err(404, 'Sourcing request not found.');
  const b = await readJson(req, 16 * 1024);
  r.purchaseDeposit = r.purchaseDeposit || {};
  const from = r.status;
  if (!b.approved) {
    r.purchaseDeposit.state = 'due';
    r.purchaseDeposit.reviewNote = String(b.note || '').slice(0, 1000);
    sourcingHistory(r, u.email, from, from, 'Purchase deposit not confirmed: ' + String(b.note || 'no reason given'));
  } else {
    const received = Number(b.amountReceived);
    if (!(received > 0)) throw err(400, 'Enter the amount you actually received in the bank account.');
    r.purchaseDeposit.state = 'verified';
    r.purchaseDeposit.verifiedAt = now();
    r.purchaseDeposit.verifiedBy = u.email;
    r.purchaseDeposit.reviewNote = String(b.note || `Bank verified: received ${received}`).slice(0, 1000);
    r.status = 'sourcing_completed';
    r.completedAt = r.completedAt || now();
    sourcingHistory(r, u.email, from, r.status, `50% purchase deposit confirmed after bank verification (received ${received}).`);
  }
  sourcingSave(r);
  if (r.userId) sendNotification(r.userId, b.approved ? '50% purchase deposit confirmed' : 'Purchase deposit needs attention', b.approved ? 'Your deposit has been verified. Our team will contact you about the remaining balance and delivery.' : 'We could not confirm your purchase deposit yet. Please check the payment details.', '/sourcing-deposit/' + r.reference);
  logActivity(u.email, 'sourcing_purchase_deposit_verified', `${r.reference} ${b.approved ? 'confirmed' : 'not confirmed'}`);
  return { ok: true, state: r.purchaseDeposit.state, status: r.status, statusLabel: sourcingStatusLabel(r.status) };
});
route('POST', '/api/admin/sourcing-requests/:reference/photos', async (req, res, m, url) => {
  csrfGuard(req);
  writeStaff(req);
  const r = sourcingGet(m.reference);
  if (!r) throw err(404, 'Sourcing request not found.');
  const fileName = String(url.searchParams.get('fileName') || 'photo.jpg').slice(0, 120);
  const ext = ('.' + (fileName.toLowerCase().match(/\.([a-z0-9]+)$/) || [])[1] || '.jpg').replace('jpeg', 'jpg');
  if (!['.jpg', '.jpeg', '.png', '.webp'].includes(ext)) throw err(400, 'Upload a JPG, PNG or WebP photograph.');
  const dir = path.join(UPLOADS, 'sourcing');
  fs.mkdirSync(dir, { recursive: true });
  const file = `sourcing-${String(r.reference).toLowerCase()}-${Date.now().toString(36)}-${crypto.randomBytes(4).toString('hex')}${ext}`;
  await readRawToFile(req, path.join(dir, file), 8 * 1024 * 1024);
  const urlOut = '/media/sourcing/' + file;
  r.foundVehicle = r.foundVehicle || { photos: [] };
  r.foundVehicle.photos = [...(r.foundVehicle.photos || []), urlOut].slice(-24);
  sourcingSave(r);
  return { ok: true, url: urlOut, photos: r.foundVehicle.photos };
});
/* admin: download a sourcing deposit receipt (staff only) */
route('GET', '/api/admin/sourcing-requests/:reference/receipt-file', (req, res, m, url) => {
  staff(req);
  const r = sourcingGet(m.reference);
  if (!r) throw err(404, 'Sourcing request not found.');
  const kind = String(url.searchParams.get('kind') || 'sourcing') === 'purchase' ? 'purchase' : 'sourcing';
  const rec = kind === 'purchase' ? (r.purchaseDeposit || {}) : (r.deposit || {});
  if (!rec.receiptUrl) throw err(404, 'No receipt has been uploaded for this request.');
  const file = path.basename(String(rec.receiptUrl));
  const full = path.join(UPLOADS, 'receipts', file);
  if (!fs.existsSync(full)) throw err(404, 'The uploaded receipt file could not be found.');
  const ext = path.extname(file).toLowerCase();
  const mime = ext === '.pdf' ? 'application/pdf' : ext === '.png' ? 'image/png' : 'image/jpeg';
  res.writeHead(200, { 'Content-Type': mime, 'Content-Disposition': `inline; filename="${file}"`, 'Cache-Control': 'private, no-store' });
  res.end(fs.readFileSync(full));
});
/* admin: upload/remove the page banner picture for one vehicle */
route('POST', '/api/admin/vehicles/:id/banner', async (req, res, m, url) => {
  csrfGuard(req);
  writeStaff(req);
  const v = q.get('SELECT * FROM vehicles WHERE id = ?', +m.id || 0);
  if (!v) throw err(404, 'Vehicle not found.');
  const fileName = String(url.searchParams.get('fileName') || 'banner.jpg').slice(0, 120);
  const ext = ('.' + (fileName.toLowerCase().match(/\.([a-z0-9]+)$/) || [])[1] || '.jpg').replace('jpeg', 'jpg');
  if (!['.jpg', '.png', '.webp'].includes(ext)) throw err(400, 'Upload a JPG, PNG or WebP picture for the banner.');
  const dir = path.join(UPLOADS, 'banners');
  fs.mkdirSync(dir, { recursive: true });
  const file = `banner-${String(v.slug).toLowerCase()}-${Date.now().toString(36)}${ext}`;
  await readRawToFile(req, path.join(dir, file), 8 * 1024 * 1024);
  const urlOut = '/media/banners/' + file;
  q.run('INSERT INTO settings (key,value) VALUES (?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value', 'vehicle_banner:' + String(v.slug).toLowerCase(), JSON.stringify({ url: urlOut, updatedAt: now() }));
  logActivity('admin', 'vehicle_banner_set', `${v.brand} ${v.model} (${v.slug})`);
  return { ok: true, url: urlOut };
});
route('DELETE', '/api/admin/vehicles/:id/banner', (req, res, m) => {
  csrfGuard(req);
  writeStaff(req);
  const v = q.get('SELECT * FROM vehicles WHERE id = ?', +m.id || 0);
  if (!v) throw err(404, 'Vehicle not found.');
  q.run('DELETE FROM settings WHERE key = ?', 'vehicle_banner:' + String(v.slug).toLowerCase());
  return { ok: true };
});

/* =====================================================================
   INTERNATIONAL VEHICLE SOURCING CATALOGUE
   Manufacturers → models → generations → variants with production years,
   engines and administrator-approved price estimates. Stored as JSON in
   settings (no schema change needed, works locally and in production).
   ===================================================================== */
const CATALOG_PREFIX = 'sourcing_catalog:';
const CATALOG_CATEGORIES = ['Economy', 'Standard', 'Executive', 'Premium Luxury', 'Exotic / Supercar', 'Ultra-luxury', 'Collector / Classic', 'Commercial'];
const CATALOG_FUELS = ['Petrol', 'Diesel', 'Hybrid', 'Plug-in Hybrid', 'Electric', 'Other'];
const catalogAll = () => q.all('SELECT value FROM settings WHERE key LIKE ?', CATALOG_PREFIX + '%')
  .map((r) => { try { return JSON.parse(r.value); } catch { return null; } }).filter(Boolean)
  .sort((a, b) => `${a.make} ${a.model} ${a.yearFrom}`.localeCompare(`${b.make} ${b.model} ${b.yearFrom}`));
const catalogGet = (id) => {
  const row = q.get('SELECT value FROM settings WHERE key = ?', CATALOG_PREFIX + String(id || '').toLowerCase());
  try { return row ? JSON.parse(row.value) : null; } catch { return null; }
};
const catalogSave = (e) => {
  e.updatedAt = now();
  q.run('INSERT INTO settings (key,value) VALUES (?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value', CATALOG_PREFIX + String(e.id).toLowerCase(), JSON.stringify(e));
};
function catalogShape(b, existing) {
  const cur = existing || {};
  const str = (k, n) => (b[k] != null ? String(b[k]).trim().slice(0, n) : cur[k] || '');
  const yearOf = (x) => { const n = Number(x); return n > 1900 && n < 2100 ? Math.floor(n) : 0; };
  const make = str('make', 60), model = str('model', 80);
  if (!make || !model) throw err(400, 'Manufacturer and model are required.');
  const yearFrom = b.yearFrom != null ? yearOf(b.yearFrom) : (cur.yearFrom || 0);
  const yearTo = b.yearTo != null ? yearOf(b.yearTo) : (cur.yearTo || 0);
  let priceLow = b.priceLow != null ? Number(b.priceLow) : Number(cur.priceLow || 0);
  let priceHigh = b.priceHigh != null ? Number(b.priceHigh) : Number(cur.priceHigh || 0);
  if (!(priceLow >= 0) || !(priceHigh >= 0)) throw err(400, 'Prices must be positive numbers.');
  if (priceHigh && priceHigh < priceLow) [priceLow, priceHigh] = [priceHigh, priceLow];
  /* a price is only "approved" when an administrator explicitly says so and
     a real estimate exists - never inferred from a model name */
  const priceApproved = b.priceApproved != null ? !!b.priceApproved : !!cur.priceApproved;
  if (priceApproved && !(priceLow > 0)) throw err(400, 'Enter an approved price estimate before marking the price approved.');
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
    createdAt: cur.createdAt || now(), updatedAt: now(),
  };
}
route('GET', '/api/sourcing-catalog', () => ({
  items: catalogAll().filter((e) => e.active !== false),
  categories: CATALOG_CATEGORIES,
  budgetBands: [[5000, 10000], [10000, 20000], [20000, 50000], [50000, 100000], [100000, 250000], [250000, 500000], [500000, 1000000], [1000000, 0]],
}));
route('GET', '/api/admin/sourcing-catalog', (req) => {
  staff(req);
  return { items: catalogAll(), categories: CATALOG_CATEGORIES, fuels: CATALOG_FUELS };
});
route('POST', '/api/admin/sourcing-catalog', async (req) => {
  csrfGuard(req);
  const u = writeStaff(req);
  const b = await readJson(req, 64 * 1024);
  const e = catalogShape(b, { id: genRef('CAT'), createdAt: now() });
  catalogSave(e);
  logActivity(u.email, 'catalog_entry_created', `${e.make} ${e.model} ${e.variant || ''}`.trim());
  return { ok: true, item: e };
});
route('PUT', '/api/admin/sourcing-catalog/:id', async (req, res, m) => {
  csrfGuard(req);
  const u = writeStaff(req);
  const cur = catalogGet(m.id);
  if (!cur) throw err(404, 'Catalogue entry not found.');
  const b = await readJson(req, 64 * 1024);
  const e = catalogShape(b, cur);
  catalogSave(e);
  logActivity(u.email, 'catalog_entry_updated', `${e.make} ${e.model} ${e.variant || ''}`.trim());
  return { ok: true, item: e };
});
route('DELETE', '/api/admin/sourcing-catalog/:id', (req, res, m) => {
  csrfGuard(req);
  const u = writeStaff(req);
  const cur = catalogGet(m.id);
  if (!cur) throw err(404, 'Catalogue entry not found.');
  q.run('DELETE FROM settings WHERE key = ?', CATALOG_PREFIX + String(m.id).toLowerCase());
  logActivity(u.email, 'catalog_entry_deleted', `${cur.make} ${cur.model}`);
  return { ok: true };
});
route('POST', '/api/admin/sourcing-catalog/import-inventory', (req) => {
  csrfGuard(req);
  const u = writeStaff(req);
  const existing = new Set(catalogAll().map((e) => `${String(e.make).toLowerCase()}|${String(e.model).toLowerCase()}`));
  const vehicles = q.all('SELECT * FROM vehicles ORDER BY id');
  let added = 0, skipped = 0;
  for (const v of vehicles) {
    const key = `${String(v.brand).toLowerCase()}|${String(v.model).toLowerCase()}`;
    if (existing.has(key)) { skipped++; continue; }
    existing.add(key);
    const cat = /suv|truck|pickup|van/i.test(v.body_type || '') ? (Number(v.price) > 100000 ? 'Premium Luxury' : 'Standard')
      : Number(v.price) >= 500000 ? 'Ultra-luxury' : Number(v.price) >= 100000 ? 'Exotic / Supercar' : Number(v.price) >= 80000 ? 'Premium Luxury' : Number(v.price) >= 30000 ? 'Executive' : Number(v.price) > 0 ? 'Economy' : 'Standard';
    const e = catalogShape({
      make: v.brand, model: v.model, generation: '', variant: v.body_type || '',
      yearFrom: v.year, yearTo: v.year, category: cat,
      engineType: v.engine || '', engineCapacity: '', fuelType: /electric/i.test(v.fuel || '') ? 'Electric' : /hybrid/i.test(v.fuel || '') ? 'Hybrid' : /diesel/i.test(v.fuel || '') ? 'Diesel' : 'Petrol',
      transmission: /not verified/i.test(v.transmission || '') ? '' : (v.transmission || ''), drivetrain: '', bodyStyle: v.bodyType || v.body_type || '',
      priceLow: Number(v.price) > 0 ? Number(v.price) : 0, priceHigh: Number(v.price) > 0 ? Number(v.price) : 0,
      priceApproved: Number(v.price) > 0, priceNote: Number(v.price) > 0 ? 'Taken from the live showroom listing price.' : 'No price recorded - the administrator must approve an estimate.',
    }, { id: genRef('CAT'), createdAt: now(), source: 'inventory' });
    catalogSave(e);
    added++;
  }
  logActivity(u.email, 'catalog_imported_inventory', `${added} added, ${skipped} duplicates skipped`);
  return { ok: true, added, skipped };
});

/* ---------- Vehicle parts frame classification (local mirror) ---------- */
route('POST', '/api/vehicle-parts/classify', async (req) => {
  if (!rateLimit('parts:' + ipOf(req), 60, 60000)) throw err(429, 'Too many part scans. Please wait a minute.');
  const b = await readJson(req, 8 * 1024 * 1024);
  const frames = (Array.isArray(b.frames) ? b.frames : []).slice(0, 10);
  if (!frames.length) throw err(400, 'No video frames supplied.');
  const parts = ['tyres','wheels','engine','transmission','brakes','seats','dashboard','steering','headlights','taillights','front bumper','rear bumper','body','suspension','exhaust','battery','interior','air conditioning','sunroof','cameras sensors'];
  const partsPayload = frames.map((f) => ({ name: String((f && f.name) || 'frame'), mimeType: 'image/jpeg', dataBase64: String((f && f.dataBase64) || '').replace(/^data:[^;]+;base64,/, '') }));
  const prompt = 'You are inspecting frames sampled from ONE vehicle walkaround video. I will send ' + partsPayload.length + ' JPEG images in exact order 0,1,2,... For each image list ONLY components actually visible from: ' + parts.join(', ') + '. Ignore blurry, dark, cropped, obstructed or poorly framed views. Return ONLY JSON: {"frames":[{"index":0,"components":["tyres"],"quality":"clear"}],"best":{"tyres":{"index":0,"quality":"clear"}}}. In best, choose ONE frame per component where it is sharply focused, well lit, unobstructed and clearly the subject; omit components without such a frame. Never guess or name manufacturers.';
  const key = await localGeminiKey();
  if (!key) throw err(503, 'Gemini API key is not configured.');
  let result = null, last = '';
  for (const model of ['gemini-3.1-flash-lite-preview', 'gemini-3-flash-preview', 'gemini-3.5-flash']) {
    try {
      const r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`, {
        method: 'POST', headers: { 'x-goog-api-key': key, 'content-type': 'application/json' },
        body: JSON.stringify({ contents: [{ parts: [{ text: prompt }, ...partsPayload.map((p) => ({ inlineData: { mimeType: p.mimeType, data: p.dataBase64 } }))] }], generationConfig: { responseMimeType: 'application/json', temperature: 0 } }),
      });
      const j = await r.json().catch(() => ({}));
      if (r.ok && j.candidates && j.candidates.length) { const txt = j.candidates[0].content.parts.map((p) => p.text || '').join(''); result = JSON.parse(txt.replace(/^```json\s*|```$/g, '')); break; }
      last = j && j.error && j.error.message ? String(j.error.message).slice(0, 160) : `HTTP ${r.status}`;
    } catch (e) { last = String(e.message || e).slice(0, 120); }
  }
  if (!result) throw err(503, `AI part scan unavailable: ${last}`);
  const best = {};
  const rawBest = (result && result.best && typeof result.best === 'object') ? result.best : {};
  for (const [c, info] of Object.entries(rawBest)) {
    if (!parts.includes(c) || !info) continue;
    const idx = Number(info.index);
    if (Number.isInteger(idx) && idx >= 0 && idx < frames.length && String(info.quality || '').toLowerCase() === 'clear') best[c] = { index: idx, quality: 'clear' };
  }
  return { frames: (Array.isArray(result.frames) ? result.frames : []).filter((x) => x && Number.isInteger(Number(x.index))).map((x) => ({ index: Number(x.index), components: Array.isArray(x.components) ? x.components.map(String).filter((c) => parts.includes(c)) : [], quality: String(x.quality || 'clear') })), best };
});

/* ---------- Add Motor (local mirror for end-to-end testing) ---------- */
const ADD_MOTOR_PREFIX = 'add_motor_draft:';
async function localGeminiKey() {
  if (process.env.GEMINI_API_KEY) return process.env.GEMINI_API_KEY;
  const env = {};
  for (const f of ['.env.local', '.dev.vars']) {
    const p = path.join(__dirname, '..', f);
    if (!fs.existsSync(p)) continue;
    for (const line of fs.readFileSync(p, 'utf8').split(/\r?\n/)) {
      const i = line.indexOf('=');
      if (i > 0) env[line.slice(0, i).trim()] = line.slice(i + 1).trim().replace(/^["']|["']$/g, '');
    }
  }
  if (env.SUPABASE_URL && env.SUPABASE_SERVICE_KEY) {
    const r = await fetch(`${env.SUPABASE_URL}/rest/v1/ai_secrets?select=value&key=eq.gemini_api_key`, { headers: { apikey: env.SUPABASE_SERVICE_KEY, Authorization: `Bearer ${env.SUPABASE_SERVICE_KEY}` } }).catch(() => null);
    const rows = r && r.ok ? await r.json().catch(() => []) : [];
    if (rows && rows[0] && rows[0].value) return rows[0].value;
  }
  return env.GEMINI_API_KEY || '';
}
const decodeB64 = (v, limit) => {
  const clean = String(v || '').replace(/^data:[^;]+;base64,/, '');
  if (!clean || clean.length > Math.ceil(limit * 4 / 3) + 4) return null;
  try { return Buffer.from(clean, 'base64'); } catch { return null; }
};
const NV_LOCAL = (v) => (v == null || v === '' || /^not verified$/i.test(String(v)) ? 'Not Verified' : String(v));
route('POST', '/api/admin/vehicles/ai-fill', async (req) => {
  requireAuth(req, ['admin', 'manager']);
  const b = await readJson(req, 24 * 1024 * 1024);
  const images = (Array.isArray(b.images) ? b.images : []).slice(0, 5);
  const video = b.video && String(b.video.dataBase64 || '') ? b.video : null;
  if (!images.length && !video) throw err(400, 'Upload at least one picture or a video for AI fill.');
  const key = await localGeminiKey();
  if (!key) throw err(503, 'AI fill is not configured yet (missing Gemini API key).');
  const CATS = ['luxury', 'suv', 'sedan', 'sports', 'electric', 'truck', 'family', 'motorcycle', 'heavy-truck', 'trailer', 'van', 'bus', 'commercial', 'classic', 'other'];
  const prompt = [
    'You are filling a dealership vehicle-listing form from photos' + (video ? ' and a video' : '') + ' of ONE vehicle. Return ONLY valid JSON:',
    '{"category":"","brand":"","model":"","year":null,"trim":"","bodyType":"","engine":"","engineCc":"","bikeType":"","truckType":"","trailerType":"","vehicleClass":"","loadCapacity":"","payloadType":"","axleConfiguration":"","passengerCapacity":"","cargoVolume":"","batteryRange":"","motorPower":"","seats":"","drivetrain":"","transmission":"","fuel":"","exteriorColor":"","interiorColor":"","condition":"","mileage":null,"vin":"","priceEstimate":null,"priceBasis":"","confidence":"high|medium|low","verify":["field names to confirm"],"notes":"short basis note"}',
    `category MUST be exactly one of: ${CATS.join(', ')}.`,
    'Rules: NEVER invent VIN, mileage, registration, accident or service history. mileage and vin ONLY when actually readable in the media; otherwise mileage=null and vin="". Factory specifications of a confidently identified model MAY be filled but list those field names in verify. priceEstimate rough USD market estimate or null with priceBasis. If exact model uncertain between similar variants set confidence medium/low and list model and year in verify.',
  ].join('\n');
  const parts = [{ text: prompt }];
  for (const im of images) {
    const mt = String((im && im.mimeType) || '').split(';')[0].trim().toLowerCase();
    if (!['image/jpeg', 'image/png', 'image/webp'].includes(mt)) throw err(400, 'Pictures must be JPEG, PNG or WebP.');
    parts.push({ inlineData: { mimeType: mt, data: String(im.dataBase64 || '').replace(/^data:[^;]+;base64,/, '') } });
  }
  if (video) parts.push({ inlineData: { mimeType: String(video.mimeType || 'video/mp4').split(';')[0], data: String(video.dataBase64).replace(/^data:[^;]+;base64,/, '') } });
  let ai = null, last = '';
  for (const model of ['gemini-3.1-flash-lite-preview', 'gemini-3-flash-preview', 'gemini-3.5-flash']) {
    try {
      const r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`, {
        method: 'POST', headers: { 'x-goog-api-key': key, 'content-type': 'application/json' },
        body: JSON.stringify({ contents: [{ parts }], generationConfig: { responseMimeType: 'application/json', temperature: 0.2 } }),
      });
      const j = await r.json().catch(() => ({}));
      if (r.ok && j.candidates && j.candidates.length) {
        const txt = ((j.candidates[0].content && j.candidates[0].content.parts) || []).map((p) => p && p.text ? p.text : '').join('');
        ai = JSON.parse(txt.replace(/^```json\s*|```$/g, '').trim());
        break;
      }
      last = (j.error && j.error.message) || ('HTTP ' + r.status);
    } catch (e) { last = String(e.message || e).slice(0, 150); }
  }
  if (!ai) throw err(503, `AI fill failed: ${last}`);
  const S = (k, max = 120) => String(ai[k] ?? '').replace(/\s+/g, ' ').trim().slice(0, max);
  return {
    ok: true,
    fields: {
      category: CATS.includes(S('category')) ? S('category') : '', brand: S('brand'), model: S('model'), trim: S('trim'),
      year: Number(ai.year) > 1900 && Number(ai.year) < 2100 ? Math.round(Number(ai.year)) : '',
      bodyType: S('bodyType'), engine: S('engine'), transmission: S('transmission'), fuel: S('fuel'),
      drivetrain: S('drivetrain'), exteriorColor: S('exteriorColor'), interiorColor: S('interiorColor'),
      condition: S('condition'), vin: S('vin', 32).toUpperCase(),
      mileage: Number(ai.mileage) > 0 ? Math.round(Number(ai.mileage)) : '',
      priceEstimate: Number(ai.priceEstimate) > 0 ? Math.round(Number(ai.priceEstimate)) : '',
      spec: { engineCc: S('engineCc'), bikeType: S('bikeType'), truckType: S('truckType'), trailerType: S('trailerType'), vehicleClass: S('vehicleClass'), loadCapacity: S('loadCapacity'), payloadType: S('payloadType'), axleConfiguration: S('axleConfiguration'), passengerCapacity: S('passengerCapacity'), cargoVolume: S('cargoVolume'), batteryRange: S('batteryRange'), motorPower: S('motorPower'), seats: S('seats', 40), drivetrain: S('drivetrain') },
    },
    confidence: ['high', 'medium', 'low'].includes(S('confidence', 12)) ? S('confidence', 12) : 'low',
    verify: (Array.isArray(ai.verify) ? ai.verify : []).map((x) => String(x).slice(0, 60)).slice(0, 12),
    notes: S('notes', 400), priceBasis: S('priceBasis', 300),
  };
});
/* ----- i18n geo + translate (local mirror of the production routes) ----- */
const GEO_COUNTRY_LANG_LOCAL = {
  CN: 'zh', HK: 'zh', TW: 'zh', SG: 'zh', DE: 'de', AT: 'de', CH: 'de', FR: 'fr', BE: 'fr',
  ES: 'es', MX: 'es', IT: 'it', JP: 'ja', KR: 'ko', RU: 'ru', UA: 'ru', BY: 'ru', KZ: 'ru',
  SA: 'ar', AE: 'ar', QA: 'ar', KW: 'ar', OM: 'ar', BH: 'ar', JO: 'ar', LB: 'ar', IQ: 'ar',
  US: 'en', GB: 'en', CA: 'en', AU: 'en', NZ: 'en', IE: 'en',
};
const GEO_AFRICA_LOCAL = new Set('DZ AO BJ BW BF BI CV CM CF TD KM CG CD CI DJ EG GQ ER SZ ET GA GM GH GN GW KE LS LR LY MG MW ML MR MU MZ NA NE NG RW ST SN SC SL SO ZA SS SD TZ TG TN UG ZM ZW'.split(' '));
route('GET', '/api/geo/lang', (req) => {
  const country = String(req.headers['cf-ipcountry'] || '').toUpperCase();
  if (country && GEO_AFRICA_LOCAL.has(country)) return { ok: true, country, lang: 'en', auto: false };
  const byCountry = country ? GEO_COUNTRY_LANG_LOCAL[country] : '';
  if (byCountry) return { ok: true, country, lang: byCountry, auto: true };
  const accept = String(req.headers['accept-language'] || '').toLowerCase();
  const byBrowser = accept.startsWith('zh') ? 'zh' : accept.startsWith('de') ? 'de' : accept.startsWith('fr') ? 'fr'
    : accept.startsWith('es') ? 'es' : accept.startsWith('it') ? 'it' : accept.startsWith('ja') ? 'ja'
    : accept.startsWith('ko') ? 'ko' : accept.startsWith('ru') ? 'ru' : accept.startsWith('ar') ? 'ar' : 'en';
  return { ok: true, country, lang: byBrowser, auto: !!country };
});
route('POST', '/api/translate', async (req) => {
  const b = await readJson(req, 256 * 1024);
  const lang = String(b.lang || '').toLowerCase();
  const LANG_NAMES = { zh: 'Simplified Chinese', de: 'German', fr: 'French', es: 'Spanish', it: 'Italian', ja: 'Japanese', ko: 'Korean', ru: 'Russian', ar: 'Arabic' };
  if (!LANG_NAMES[lang]) throw err(400, 'Unsupported language.');
  const cryptoL = require('crypto');
  const texts = (Array.isArray(b.texts) ? b.texts : []).map((t) => String(t || '').slice(0, 4000)).filter(Boolean).slice(0, 6);
  if (!texts.length) return { ok: true, translations: [] };
  const keys = texts.map((t) => 'i18n:' + lang + ':' + cryptoL.createHash('sha256').update(t).digest('hex').slice(0, 20));
  const out = new Array(texts.length).fill(null);
  const missingIdx = [];
  texts.forEach((t, i) => {
    const row = q.get('SELECT value FROM settings WHERE key = ?', keys[i]);
    if (row && row.value) out[i] = String(row.value); else missingIdx.push(i);
  });
  if (missingIdx.length) {
    const apiKey = await localGeminiKey();
    if (!apiKey) throw err(503, 'Translation is temporarily unavailable.');
    const prompt = `Translate each numbered text into ${LANG_NAMES[lang]} for a car-marketplace website. Preserve vehicle brand/model names, numbers, prices, VINs and URLs exactly. Return ONLY JSON: {"translations":["...","..."]} with exactly ${missingIdx.length} items in the same order.\n${missingIdx.map((mi, n) => `${n + 1}. ${texts[mi]}`).join('\n')}`;
    let done = null, lastErr = '';
    for (const model of ['gemini-2.0-flash', 'gemini-3-flash-preview']) {
      try {
        const r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`, {
          method: 'POST', headers: { 'Content-Type': 'application/json', 'x-goog-api-key': apiKey },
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
    if (!done) throw err(503, `Translation failed: ${lastErr}`);
    missingIdx.forEach((mi, n) => {
      const tr = done[n] != null ? String(done[n]).slice(0, 4000) : '';
      out[mi] = tr || texts[mi];
      if (tr) q.run('INSERT INTO settings (key,value) VALUES (?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value', keys[mi], tr);
    });
  }
  return { ok: true, lang, translations: out.map((t, i) => t || texts[i]) };
});
route('GET', '/api/admin/add-motor/drafts', (req) => {
  requireAuth(req, ['admin', 'manager']);
  return q.all('SELECT key,value FROM settings WHERE key LIKE ?', ADD_MOTOR_PREFIX + '%').map((r) => { try { return JSON.parse(r.value); } catch { return null; } }).filter(Boolean).sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)));
});
route('POST', '/api/admin/add-motor/scan', async (req) => {
  const u = requireAuth(req, ['admin', 'manager']);
  const b = await readJson(req, 100 * 1024 * 1024);
  const video = b.video;
  if (!video || !video.dataBase64) throw err(400, 'A video is required. Add Motor uploads videos, not photographs.');
  const mt = String(video.mimeType || '').split(';')[0].trim().toLowerCase();
  if (!['video/mp4', 'video/webm', 'video/x-m4v', 'video/quicktime'].includes(mt)) throw err(400, 'Upload an MP4, WebM, M4V or MOV car video.');
  const bytes = decodeB64(video.dataBase64, 90 * 1024 * 1024);
  if (!bytes || !bytes.length) throw err(413, 'Video is empty or larger than 90 MB.');
  const frames = (Array.isArray(b.frames) ? b.frames : []).slice(0, 12);
  const frameParts = [];
  for (const fr of frames) {
    const fm = String((fr && fr.mimeType) || '').split(';')[0].trim().toLowerCase();
    if (fm !== 'image/jpeg') throw err(400, 'Video frames must be JPEG images.');
    const clean = String((fr && fr.dataBase64) || '').replace(/^data:[^;]+;base64,/, '');
    if (!clean || clean.length > Math.ceil(8 * 1024 * 1024 * 4 / 3) + 4) throw err(413, 'A sampled frame is too large.');
    frameParts.push({ inlineData: { mimeType: fm, data: clean } });
  }
  const docs = (Array.isArray(b.documents) ? b.documents : []).slice(0, 8);
  const docParts = [];
  const docUrls = [];
  for (const d of docs) {
    const dm = String((d && d.mimeType) || '').split(';')[0].trim().toLowerCase();
    if (!['image/jpeg', 'image/png', 'image/webp', 'application/pdf'].includes(dm)) throw err(400, 'Documents must be JPEG, PNG, WebP or PDF.');
    const dbuf = decodeB64(d && d.dataBase64, 8 * 1024 * 1024);
    if (!dbuf || !dbuf.length) throw err(413, 'Each document must be 8 MB or smaller.');
    docParts.push({ inlineData: { mimeType: dm, data: String(d.dataBase64).replace(/^data:[^;]+;base64,/, '') } });
    const ext = dm === 'application/pdf' ? 'pdf' : dm.split('/')[1];
    const name = `doc-${Date.now()}-${Math.random().toString(36).slice(2, 8)}.${ext}`;
    fs.mkdirSync(path.join(UPLOADS, 'docs'), { recursive: true });
    fs.writeFileSync(path.join(UPLOADS, 'docs', name), dbuf);
    docUrls.push('/media/docs/' + name);
  }
  const key = await localGeminiKey();
  if (!key) throw err(503, 'Gemini API key is not configured. Add it in AI API Settings.');
  const prompt = [
    'You are a professional automotive data extractor. Analyse ALL supplied frames sampled across the ENTIRE video and any documents supplied.',
    'Return ONLY valid JSON: {"brand","model","generation","year","yearRange","registrationYear","trim","specialEdition","bodyType","engineCapacity","engineConfiguration","horsepower","torque","transmission","drivetrain","fuelType","mileage","exteriorColor","interiorColor","seatingCapacity","doors","dimensions","fuelEconomy","safetyFeatures":[],"interiorFeatures":[],"exteriorFeatures":[],"technologyFeatures":[],"entertainmentFeatures":[],"performanceFeatures":[],"drivingModes":[],"specialFeatures":[],"condition","location","vin","engineNumber","serviceHistory","accidentHistory","visualCoverage":{},"features":[],"visibleDamage":[],"interiorNotes":[],"exteriorNotes":[],"documentFindings":[],"description","evidence","evidenceMap":{},"confidence","missingInformation":[],"researchNeeded":[],"unverified":[]}',
    'Use "Not Verified" only for individual-vehicle facts not proven by the video/documents. Distinguish standard model specifications from facts about THIS car. Never give a price. Include evidenceMap and visualCoverage only for areas actually seen. Write a professional dealership description from evidence only.',
  ].join(' ');
  let ai;
  try {
    let j = null, last = '';
    for (const model of ['gemini-3.1-flash-lite-preview', 'gemini-3-flash-preview', 'gemini-3.5-flash']) {
      try {
        const r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`, {
          method: 'POST', headers: { 'x-goog-api-key': key, 'content-type': 'application/json' },
          body: JSON.stringify({ contents: [{ parts: [{ text: prompt }, { inlineData: { mimeType: mt, data: String(video.dataBase64).replace(/^data:[^;]+;base64,/, '') } }, ...frameParts] }], generationConfig: { responseMimeType: 'application/json', temperature: 0 } }),
        });
        const candidate = await r.json().catch(() => ({}));
        if (r.ok && candidate.candidates && candidate.candidates.length) { j = candidate; break; }
        last = candidate && candidate.error && candidate.error.message ? String(candidate.error.message).slice(0, 160) : `HTTP ${r.status}`;
      } catch (e) { last = `Network error: ${String(e.message || e).slice(0, 100)}`; }
    }
    if (!j) throw new Error(last || 'no AI response');
    ai = JSON.parse(String(((j.candidates[0] && j.candidates[0].content && j.candidates[0].content.parts) || []).map((p) => p && p.text ? p.text : '').join('')).replace(/^```json\s*|```$/g, ''));
  } catch (e) { throw err(503, `AI scan failed: ${String(e.message || e).slice(0, 300)}`); }
  if (docParts.length) {
    try {
      const docPrompt = 'Read these vehicle documents. Return ONLY JSON: {"documentFindings":[],"registrationYear":null,"vin":"","engineNumber":"","mileage":null,"year":null}. Use exactly "Not Verified" for anything not legible. Never invent values or prices.';
      const dr = await fetch('https://generativelanguage.googleapis.com/v1beta/models/gemini-3.1-flash-lite-preview:generateContent', {
        method: 'POST', headers: { 'x-goog-api-key': key, 'content-type': 'application/json' },
        body: JSON.stringify({ contents: [{ parts: [{ text: docPrompt }, ...docParts] }], generationConfig: { responseMimeType: 'application/json', temperature: 0 } }),
      });
      const dj = await dr.json().catch(() => ({}));
      if (dr.ok) {
        const parsed = JSON.parse(String(((dj.candidates && dj.candidates[0] && dj.candidates[0].content && dj.candidates[0].content.parts) || []).map((p) => p && p.text ? p.text : '').join('')).replace(/^```json\s*|```$/g, ''));
        const val = (k) => (parsed && parsed[k] != null && !/^not verified$/i.test(String(parsed[k])) ? parsed[k] : '');
        for (const k of ['brand', 'model', 'year', 'registrationYear', 'engineCapacity', 'engineType', 'transmission', 'fuelType', 'mileage', 'exteriorColor', 'interiorColor', 'vin', 'engineNumber']) {
          if (ai[k] == null || /^not verified$/i.test(String(ai[k]))) ai[k] = val(k) || ai[k];
        }
        ai.documentFindings = Array.isArray(parsed && parsed.documentFindings) ? parsed.documentFindings : [];
        if (Array.isArray(ai.unverified)) ai.unverified = ai.unverified.filter((k) => !['vin', 'engineNumber', 'registrationYear', 'mileage'].includes(k) || !val(k));
      }
    } catch {}
  }
  const list = (k) => (Array.isArray(ai[k]) ? ai[k].map(String).slice(0, 40) : []);
  const num = (k) => (/^\d{4}$/.test(String(ai[k] || '')) ? +ai[k] : null);
  const l = {
    brand: NV_LOCAL(ai.brand), model: NV_LOCAL(ai.model), generation: NV_LOCAL(ai.generation), year: num('year'),
    yearRange: NV_LOCAL(ai.yearRange), registrationYear: num('registrationYear'), trim: NV_LOCAL(ai.trim),
    specialEdition: NV_LOCAL(ai.specialEdition), bodyType: NV_LOCAL(ai.bodyType),
    engineCapacity: NV_LOCAL(ai.engineCapacity), engineType: NV_LOCAL(ai.engineType), engineConfiguration: NV_LOCAL(ai.engineConfiguration),
    horsepower: NV_LOCAL(ai.horsepower), torque: NV_LOCAL(ai.torque), transmission: NV_LOCAL(ai.transmission), drivetrain: NV_LOCAL(ai.drivetrain),
    fuelType: NV_LOCAL(ai.fuelType), mileage: /^\d+$/.test(String(ai.mileage || '')) ? +ai.mileage : null,
    exteriorColor: NV_LOCAL(ai.exteriorColor), interiorColor: NV_LOCAL(ai.interiorColor),
    seatingCapacity: NV_LOCAL(ai.seatingCapacity), doors: NV_LOCAL(ai.doors), dimensions: NV_LOCAL(ai.dimensions), fuelEconomy: NV_LOCAL(ai.fuelEconomy),
    vin: NV_LOCAL(ai.vin), engineNumber: NV_LOCAL(ai.engineNumber), condition: NV_LOCAL(ai.condition || 'Used'), location: NV_LOCAL(ai.location),
    serviceHistory: NV_LOCAL(ai.serviceHistory), accidentHistory: NV_LOCAL(ai.accidentHistory),
    safetyFeatures: list('safetyFeatures'), interiorFeatures: list('interiorFeatures'), exteriorFeatures: list('exteriorFeatures'),
    technologyFeatures: list('technologyFeatures'), entertainmentFeatures: list('entertainmentFeatures'),
    performanceFeatures: list('performanceFeatures'), drivingModes: list('drivingModes'), specialFeatures: list('specialFeatures'),
    features: list('features'), visibleDamage: list('visibleDamage'), interiorNotes: list('interiorNotes'), exteriorNotes: list('exteriorNotes'),
    documentFindings: list('documentFindings'),
    visualCoverage: (ai.visualCoverage && typeof ai.visualCoverage === 'object' ? ai.visualCoverage : {}),
    evidenceMap: (ai.evidenceMap && typeof ai.evidenceMap === 'object' ? ai.evidenceMap : {}),
    missingInformation: list('missingInformation'), researchNeeded: list('researchNeeded'),
    description: String(ai.description || '').slice(0, 4000),
    evidence: String(ai.evidence || '').slice(0, 2000), confidence: NV_LOCAL(ai.confidence), unverified: list('unverified'),
  };
  const specFile = { generatedAt: new Date().toISOString(), identification: l, researchedSpecifications: {}, researchSources: [], researchStatus: 'NOT RESEARCHED', documentaryEvidence: docUrls, confidence: l.confidence, approvalStatus: 'needs_review' };
  const id = crypto.randomUUID().replace(/-/g, '').slice(0, 24);
  const name = `video-${id}.mp4`;
  fs.mkdirSync(path.join(UPLOADS, 'addmotor'), { recursive: true });
  fs.writeFileSync(path.join(UPLOADS, 'addmotor', name), bytes);
  const videoUrl = '/media/addmotor/' + name;
  const slug = `${l.brand}-${l.model}-${l.year || 'unknown'}-${id.slice(0, 6)}`.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 80);
  const ins = q.run(`INSERT INTO vehicles (slug,status,brand,model,year,price,currency,mileage,engine,transmission,fuel,body_type,exterior_color,interior_color,vin,condition,description,features,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
    slug, 'draft', l.brand, l.model, l.year || 0, 0, 'USD', l.mileage || 0, l.engineCapacity === 'Not Verified' ? '' : l.engineCapacity,
    l.transmission === 'Not Verified' ? '' : l.transmission, l.fuelType === 'Not Verified' ? '' : l.fuelType,
    l.bodyType === 'Not Verified' ? '' : l.bodyType, l.exteriorColor === 'Not Verified' ? '' : l.exteriorColor,
    l.interiorColor === 'Not Verified' ? '' : l.interiorColor, l.vin === 'Not Verified' ? '' : l.vin,
    l.condition === 'Not Verified' ? 'Used' : l.condition, String(ai.description || ai.evidence || '').slice(0, 4000), JSON.stringify(l.features), new Date().toISOString(), new Date().toISOString());
  const vehicleId = ins.lastInsertRowid;
  q.run(`INSERT INTO media (vehicle_id,type,url,thumb_url,category,position,is_video_cover,created_at) VALUES (?,?,?,?,?,?,?,?)`, vehicleId, 'video', videoUrl, '', 'walkaround', 0, 1, new Date().toISOString());
  const description = [String(ai.description || ''), l.evidence ? `Scan evidence: ${l.evidence}` : '', l.visibleDamage.length ? `Visible damage: ${l.visibleDamage.join('; ')}` : '', l.unverified.length ? `Not Verified: ${l.unverified.join(', ')}` : ''].filter(Boolean).join('\n\n').slice(0, 5000);
  const draft = { id, vehicleId, sourceFile: String(video.name || 'uploaded video'), videoUrl, documentUrls: docUrls, listing: l, specFile, description, status: 'needs_review', priceResearch: { status: 'PRICE NOT VERIFIED', range: [], recommended: 0, currency: 'USD', location: '', sources: [], researchedAt: null, method: 'Not yet researched' }, createdAt: new Date().toISOString(), createdBy: u.email };
  q.run('INSERT INTO settings (key,value) VALUES (?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value', ADD_MOTOR_PREFIX + id, JSON.stringify(draft).slice(0, 40000));
  logActivity(u.email, 'add_motor_scanned', `${id} → vehicle #${vehicleId}`);
  return { ok: true, draft, vehicleId };
});
route('PUT', '/api/admin/add-motor/draft/:id', async (req, res, m) => {
  const u = requireAuth(req, ['admin', 'manager']);
  const id = String(m.id || '').toLowerCase();
  const row = q.get('SELECT value FROM settings WHERE key = ?', ADD_MOTOR_PREFIX + id);
  if (!row) throw err(404, 'Draft not found.');
  const draft = JSON.parse(row.value || '{}');
  const b = await readJson(req);
  if (b.listing && typeof b.listing === 'object') draft.listing = { ...draft.listing, ...b.listing };
  if (typeof b.description === 'string') draft.description = b.description.slice(0, 5000);
  if (b.priceResearch && typeof b.priceResearch === 'object') {
    draft.priceResearch = {
      status: b.priceResearch.status === 'verified' ? 'verified' : 'PRICE NOT VERIFIED',
      range: Array.isArray(b.priceResearch.range) ? b.priceResearch.range.slice(0, 2) : [],
      recommended: Number(b.priceResearch.recommended) || 0, currency: String(b.priceResearch.currency || 'USD').slice(0, 8),
      location: String(b.priceResearch.location || '').slice(0, 120),
      sources: Array.isArray(b.priceResearch.sources) ? b.priceResearch.sources.slice(0, 20) : [],
      researchedAt: String(b.priceResearch.researchedAt || new Date().toISOString()),
      method: String(b.priceResearch.method || 'manual comparison research').slice(0, 500),
    };
  }
  if (['needs_review', 'reviewed', 'approved', 'published', 'rejected'].includes(b.status)) draft.status = b.status;
  q.run('INSERT INTO settings (key,value) VALUES (?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value', ADD_MOTOR_PREFIX + id, JSON.stringify(draft).slice(0, 40000));
  logActivity(u.email, 'add_motor_draft_updated', `${id}: ${draft.status}`);
  return { ok: true, draft };
});
route('POST', '/api/admin/add-motor/research/:id', async (req, res, m) => {
  requireAuth(req, ['admin', 'manager']);
  const row = q.get('SELECT value FROM settings WHERE key = ?', ADD_MOTOR_PREFIX + String(m.id || ''));
  if (!row) throw err(404, 'Draft not found.');
  const draft = JSON.parse(row.value || '{}');
  draft.priceResearch = { status: 'PRICE NOT VERIFIED', range: [], recommended: 0, currency: 'USD', location: '', sources: [], researchedAt: new Date().toISOString(), method: 'Automatic web research is unavailable on the local test server. Add source-backed research manually in the review screen.' };
  q.run('INSERT INTO settings (key,value) VALUES (?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value', ADD_MOTOR_PREFIX + String(m.id), JSON.stringify(draft).slice(0, 40000));
  return { ok: true, priceResearch: draft.priceResearch };
});
route('POST', '/api/admin/add-motor/publish/:id', async (req, res, m) => {
  const u = requireAuth(req, ['admin', 'manager']);
  const row = q.get('SELECT value FROM settings WHERE key = ?', ADD_MOTOR_PREFIX + String(m.id || ''));
  if (!row) throw err(404, 'Draft not found.');
  const draft = JSON.parse(row.value || '{}');
  if (draft.status !== 'approved') throw err(409, 'Approve this listing before publishing it.');
  const l = draft.listing || {}, pr = draft.priceResearch || {};
  if (l.brand === 'Not Verified' || l.model === 'Not Verified') throw err(409, 'Vehicle identity is not verified.');
  const price = pr.status === 'verified' ? Number(pr.recommended) : 0;
  if (!(price > 0)) throw err(409, 'PRICE NOT VERIFIED — add a source-backed price before publishing.');
  q.run(`UPDATE vehicles SET brand=?,model=?,year=?,price=?,currency=?,mileage=?,engine=?,transmission=?,fuel=?,body_type=?,exterior_color=?,interior_color=?,vin=?,condition=?,description=?,features=?,status=?,updated_at=? WHERE id=?`,
    l.brand, l.model, l.year || 0, price, pr.currency || 'USD', l.mileage || 0,
    l.engineCapacity === 'Not Verified' ? '' : l.engineCapacity, l.transmission === 'Not Verified' ? '' : l.transmission,
    l.fuelType === 'Not Verified' ? '' : l.fuelType, l.bodyType === 'Not Verified' ? '' : l.bodyType,
    l.exteriorColor === 'Not Verified' ? '' : l.exteriorColor, l.interiorColor === 'Not Verified' ? '' : l.interiorColor,
    l.vin === 'Not Verified' ? '' : l.vin, l.condition === 'Not Verified' ? 'Used' : l.condition,
    String(draft.description || '').slice(0, 5000), JSON.stringify(l.features || []), 'published', new Date().toISOString(), draft.vehicleId);
  draft.status = 'published'; draft.publishedAt = new Date().toISOString();
  q.run('INSERT INTO settings (key,value) VALUES (?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value', ADD_MOTOR_PREFIX + String(m.id), JSON.stringify(draft).slice(0, 40000));
  logActivity(u.email, 'add_motor_published', `${String(m.id)} → vehicle #${draft.vehicleId}`);
  return { ok: true, vehicleId: draft.vehicleId, status: 'published' };
});

/* ---------- AI vehicle video scanner (local mirror) ---------- */
const SCAN_PREFIX = 'vehicle_video_report:';
const scanReports = () => q.all('SELECT key,value FROM settings WHERE key LIKE ?', SCAN_PREFIX + '%').map((r) => { try { return JSON.parse(r.value); } catch { return null; } }).filter(Boolean);
const setScanReport = (r) => q.run('INSERT INTO settings (key,value) VALUES (?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value', SCAN_PREFIX + r.hash, JSON.stringify(r).slice(0, 20000));
route('GET', '/api/admin/video-scan/overview', (req) => {
  requireAuth(req, ['admin']);
  const reports = scanReports();
  const identity = (r) => `${(r.identified && r.identified.make) || ''}|${(r.identified && r.identified.model) || ''}|${(r.identified && r.identified.year) || ''}|${(r.identified && r.identified.trim) || ''}`.toLowerCase();
  const counted = new Set();
  for (const r of reports) { const k = identity(r); r.duplicateOf = counted.has(k) ? (r.duplicateOf || 'duplicate identity') : null; counted.add(k); }
  return {
    reports,
    stats: {
      videosProcessed: reports.length,
      vehiclesIdentified: counted.size,
      duplicates: reports.filter((r) => !!r.duplicateOf || r.duplicate === true).length,
      needsReview: reports.filter((r) => r.status === 'needs_review' || !r.priceResearch || r.priceResearch.status !== 'verified').length,
      priceVerified: reports.filter((r) => r.priceResearch && r.priceResearch.status === 'verified').length,
      sources: reports.reduce((n, r) => n + ((r.priceResearch && r.priceResearch.sources && r.priceResearch.sources.length) || 0), 0),
      approved: reports.filter((r) => r.status === 'approved' || r.status === 'published').length,
    },
  };
});
route('POST', '/api/admin/video-scan/scan', (req) => {
  requireAuth(req, ['admin']);
  const { spawn } = require('node:child_process');
  const folder = process.env.VEHICLE_VIDEO_FOLDER || 'C:\\Users\\HP\\Downloads';
  const child = spawn(process.execPath, ['scripts/vehicle-video-scanner.mjs', '--folder', folder, '--limit', '200', '--upload-video'], {
    cwd: path.join(__dirname, '..'), detached: true, stdio: 'ignore',
  });
  child.unref();
  return { ok: true, started: true, folder, note: 'Scanner is running on this computer. Refresh the page to see new reports.' };
});
route('POST', '/api/admin/video-scan/import', async (req) => {
  const u = requireAuth(req, ['admin']);
  const b = await readJson(req);
  const list = Array.isArray(b.reports) ? b.reports : (b.report ? [b.report] : []);
  let saved = 0;
  for (const r of list) { if (r && r.hash && /^[a-f0-9]{16,64}$/.test(String(r.hash))) { setScanReport(r); saved++; } }
  logActivity(u.email, 'video_scan_imported', `${saved} report(s)`);
  return { ok: true, saved };
});
route('PUT', '/api/admin/video-scan/report/:hash', async (req, res, m) => {
  const u = requireAuth(req, ['admin']);
  const hash = String(m.hash || '').toLowerCase();
  if (!/^[a-f0-9]{16,64}$/.test(hash)) throw err(400, 'Invalid report id.');
  const row = q.get('SELECT value FROM settings WHERE key = ?', SCAN_PREFIX + hash);
  if (!row) throw err(404, 'Scan report not found.');
  const current = JSON.parse(row.value || '{}');
  const b = await readJson(req);
  const updated = { ...current };
  if (['needs_review', 'reviewed', 'approved', 'published', 'rejected'].includes(b.status)) updated.status = b.status;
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
  setScanReport(updated);
  logActivity(u.email, 'video_scan_report_updated', `${hash}: ${updated.status}`);
  return { ok: true, report: updated };
});
route('POST', '/api/admin/video-scan/publish/:hash', async (req, res, m) => {
  const u = requireAuth(req, ['admin']);
  const hash = String(m.hash || '').toLowerCase();
  const row = q.get('SELECT value FROM settings WHERE key = ?', SCAN_PREFIX + hash);
  if (!row) throw err(404, 'Scan report not found.');
  const r = JSON.parse(row.value || '{}');
  if (r.status !== 'approved') throw err(409, 'Approve this vehicle before publishing it.');
  if (!r.priceResearch || r.priceResearch.status !== 'verified' || !(Number(r.priceResearch.recommended) > 0)) throw err(409, 'PRICE NOT VERIFIED — add researched price and sources before publishing.');
  const id = r.identified || {};
  const slug = String(r.slug || `${id.make || 'vehicle'}-${id.model || 'unknown'}-${id.year || ''}-${hash.slice(0, 6)}`).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 80);
  if (q.get('SELECT id FROM vehicles WHERE slug = ?', slug)) throw err(409, 'A vehicle with this slug already exists.');
  const ins = q.run(`INSERT INTO vehicles (slug,status,brand,model,year,body_type,price,currency,vin,description,ownership_info,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)`,
    slug, 'draft', String(id.make || 'Not verified').slice(0, 120), String(id.model || 'Not verified').slice(0, 120),
    /^\d{4}$/.test(String(id.year)) ? +id.year : null, String(id.body || '').slice(0, 80),
    Number(r.priceResearch.recommended), String(r.priceResearch.currency || 'USD').slice(0, 8), String(id.vin || '').slice(0, 80),
    `Prepared from video scan ${r.sourceFile || ''}. ${r.evidence || ''}`.slice(0, 2000), `Source: ${r.sourceFile || ''}. Review before publishing.`.slice(0, 1000), new Date().toISOString(), new Date().toISOString());
  if (r.videoUrl) q.run(`INSERT INTO media (vehicle_id,type,url,thumb_url,category,position,is_video_cover,created_at) VALUES (?,?,?,?,?,?,?,?)`,
    ins.lastInsertRowid, 'video', String(r.videoUrl).slice(0, 1000), '', 'walkaround', 0, 1, new Date().toISOString());
  r.status = 'published'; r.publishedVehicleId = ins.lastInsertRowid; r.publishedAt = new Date().toISOString();
  setScanReport(r);
  logActivity(u.email, 'video_scan_published', `${hash} -> vehicle #${ins.lastInsertRowid}`);
  return { ok: true, id: ins.lastInsertRowid, status: 'draft' };
});

/* ---------- settings & activity ----------
   Secrets stay in the database but are never returned by the general settings
   API and can only be changed through the dedicated payment-settings route. */
const SENSITIVE_SETTING_KEY = /(secret|api_key|apikey|token|password|private_key|encryption_key|credential)/i;
const FLW_MODES = ['test', 'live'];
const FLW_CLEARABLE = ['flutterwave_secret_key', 'flutterwave_encryption_key', 'flutterwave_webhook_secret'];
const mask = (v) => { const s = String(v || ''); return !s ? '' : (s.length <= 8 ? '••••' : `${s.slice(0, 4)}…${s.slice(-4)}`); };
const validateCredential = (v, label) => {
  const s = String(v || '').trim();
  if (!s) throw err(400, `${label} cannot be empty.`);
  if (/\s/.test(s)) throw err(400, `${label} cannot contain spaces.`);
  if (s.length < 12 || s.length > 300) throw err(400, `${label} must be between 12 and 300 characters.`);
  return s;
};
function paymentSettingsConfig(req) {
  const mode = getSetting('flutterwave_mode');
  const host = req && req.headers && req.headers.host;
  const proto = (req && req.headers && req.headers['x-forwarded-proto']) || 'http';
  const origin = process.env.PUBLIC_URL || (host ? `${proto}://${host}` : '');
  return {
    provider: getSetting('payment_provider') || 'none',
    mode: FLW_MODES.includes(mode) ? mode : 'live',
    cardPayments: getSetting('payment_provider') === 'flutterwave' && getSetting('card_payments_enabled') !== 'no',
    publicKey: getSetting('flutterwave_public_key'),
    secretConfigured: !!getSetting('flutterwave_secret_key'),
    secretMasked: mask(getSetting('flutterwave_secret_key')),
    encryptionConfigured: !!getSetting('flutterwave_encryption_key'),
    encryptionMasked: mask(getSetting('flutterwave_encryption_key')),
    webhookSecretConfigured: !!getSetting('flutterwave_webhook_secret'),
    webhookSecretMasked: mask(getSetting('flutterwave_webhook_secret')),
    webhookUrl: `${process.env.PUBLIC_URL || origin || ''}/api/webhooks/flutterwave`,
    verification: 'server',
  };
}
route('GET', '/api/admin/settings', (req) => {
  staff(req);
  return Object.fromEntries(q.all('SELECT key, value FROM settings').filter((r) => !SENSITIVE_SETTING_KEY.test(r.key)).map((r) => [r.key, r.value]));
});
route('PUT', '/api/admin/settings', (req, res) => {
  csrfGuard(req);
  const u = requireAuth(req, ['admin']);
  const b = readJson(req);
  return (async () => {
    const body = await b;
    const clean = {};
    for (const [k, v] of Object.entries(body)) {
      if (SENSITIVE_SETTING_KEY.test(k)) throw err(400, `${k} is a secret — change it on the Payment Settings or Integrations page.`);
      if (typeof v === 'string') clean[k] = v;
    }
    if (!Object.keys(clean).length) throw err(400, 'Nothing to update.');
    for (const [k, v] of Object.entries(clean)) {
      q.run('INSERT INTO settings (key, value) VALUES (?,?) ON CONFLICT(key) DO UPDATE SET value = excluded.value', k, v);
    }
    logActivity(u.email, 'settings_updated', Object.keys(clean).join(', '));
    return { ok: true };
  })();
});
route('GET', '/api/admin/payment-settings', (req) => { requireAuth(req, ['admin']); return paymentSettingsConfig(req); });
route('PUT', '/api/admin/payment-settings', async (req) => {
  csrfGuard(req);
  const u = requireAuth(req, ['admin']);
  const b = await readJson(req);
  const patch = {};
  const clear = Array.isArray(b.clear) ? b.clear.filter((k) => FLW_CLEARABLE.includes(k)) : [];
  if (b.provider !== undefined) {
    if (!['none', 'flutterwave'].includes(b.provider)) throw err(400, 'Unknown payment provider.');
    patch.payment_provider = b.provider;
  }
  if (b.mode !== undefined) {
    if (!FLW_MODES.includes(b.mode)) throw err(400, 'Choose test or live mode.');
    patch.flutterwave_mode = b.mode;
  }
  if (b.cardPayments !== undefined) patch.card_payments_enabled = b.cardPayments ? 'yes' : 'no';
  if (typeof b.publicKey === 'string' && b.publicKey.trim()) patch.flutterwave_public_key = validateCredential(b.publicKey, 'Flutterwave public key');
  if (typeof b.secretKey === 'string' && b.secretKey.trim()) patch.flutterwave_secret_key = validateCredential(b.secretKey, 'Flutterwave secret key');
  if (typeof b.encryptionKey === 'string' && b.encryptionKey.trim()) patch.flutterwave_encryption_key = validateCredential(b.encryptionKey, 'Flutterwave encryption key');
  if (typeof b.webhookSecret === 'string' && b.webhookSecret.trim()) patch.flutterwave_webhook_secret = validateCredential(b.webhookSecret, 'Webhook verification secret');
  const provider = patch.payment_provider || getSetting('payment_provider') || 'none';
  const secret = clear.includes('flutterwave_secret_key') ? '' : (patch.flutterwave_secret_key || getSetting('flutterwave_secret_key'));
  if (provider === 'flutterwave' && !secret) throw err(400, 'Save the Flutterwave secret key before enabling online card payments.');
  const mode = patch.flutterwave_mode || getSetting('flutterwave_mode') || 'live';
  if (provider === 'flutterwave' && mode === 'test' && secret.toUpperCase().startsWith('FLWSECK-')) throw err(400, 'This is a live secret key. Switch to live mode or use a FLWSECK_TEST key.');
  if (provider === 'flutterwave' && mode === 'live' && secret.toUpperCase().startsWith('FLWSECK_TEST-')) throw err(400, 'This is a test key. Switch to test mode or use a live FLWSECK key.');
  for (const k of clear) delete patch[k];
  if (!Object.keys(patch).length && !clear.length) throw err(400, 'Nothing to update.');
  for (const [k, v] of Object.entries(patch)) q.run('INSERT INTO settings (key, value) VALUES (?,?) ON CONFLICT(key) DO UPDATE SET value = excluded.value', k, v);
  for (const k of clear) q.run('DELETE FROM settings WHERE key = ?', k);
  const changed = [...Object.keys(patch), ...clear.map((k) => `cleared:${k}`)];
  logActivity(u.email, 'payment_settings_updated', changed.join(', '));
  return { ok: true, updated: changed.length };
});
route('POST', '/api/admin/payment-settings/test', async (req) => {
  const u = requireAuth(req, ['admin']);
  const secret = getSetting('flutterwave_secret_key');
  const testedAt = new Date().toISOString();
  const finish = (out) => { logActivity(u.email, 'payment_connection_tested', `flutterwave: ${out.status}`); return out; };
  if (!secret) return finish({ ok: true, status: 'error', detail: 'No Flutterwave secret key is saved yet.', testedAt });
  try {
    const r = await fetch(`${flutterwaveApiBase()}/v3/banks/NG`, { headers: { Authorization: `Bearer ${secret}` } });
    return finish({ ok: true, status: r.ok ? 'connected' : 'error', detail: r.ok ? 'Flutterwave API accepted the secret key.' : `Flutterwave rejected the key (HTTP ${r.status}).`, testedAt });
  } catch { return finish({ ok: true, status: 'error', detail: 'Could not reach the Flutterwave API.', testedAt }); }
});
/* Local mirror of the production webhook: signature checked, transaction
   re-verified with Flutterwave before any payment is marked successful. */
route('POST', '/api/webhooks/flutterwave', async (req) => {
  const secret = getSetting('flutterwave_secret_key');
  if (!secret) throw err(503, 'Flutterwave is not configured.');
  const sig = String(req.headers['verified-by-flutterwave'] || req.headers['x-flutterwave-signature'] || '');
  const hash = crypto.createHash('sha256').update(secret).digest('hex');
  if (!sig || ![getSetting('flutterwave_webhook_secret'), hash].filter(Boolean).includes(sig)) throw err(401, 'Invalid webhook signature.');
  const body = await readJson(req);
  if (String(body.event || '') !== 'charge.completed' || String((body.data || {}).status) !== 'successful') return { ok: true, ignored: true };
  const ref = String((body.data || {}).tx_ref || '');
  if (!ref) return { ok: true, ignored: true };
  const purchase = q.get('SELECT * FROM vehicle_purchases WHERE purchase_reference = ?', ref);
  if (!purchase) return { ok: true, ignored: true };
  const tx = await verifyFlutterwaveTransaction({ secret }, ref);
  if (String(tx.status) !== 'successful') return { ok: true, status: 'pending' };
  const amount = Math.abs(Number(tx.amount) || 0) / 100;
  if (amount + 0.01 < Number(purchase.vehicle_price || 0)) throw err(400, 'Webhook amount does not match the purchase.');
  const paid = q.get("SELECT * FROM purchase_payments WHERE purchase_id = ? AND payment_method = 'flutterwave' AND status = 'verified'", purchase.id);
  if (!paid) {
    q.run(`INSERT INTO purchase_payments (purchase_id, payment_reference, amount, currency, payment_type, status, payment_method, transaction_reference, verified_at, verified_by, created_at, updated_at)
      VALUES (?,?,?,?,?,?,?,?,?,?,?,?)`, purchase.id, genRef('PAY'), amount, purchase.currency || 'USD', 'balance', 'verified', 'flutterwave', String(tx.flw_ref || ref), new Date().toISOString(), 'flutterwave_webhook', new Date().toISOString(), new Date().toISOString());
    q.run('UPDATE vehicle_purchases SET total_paid = ?, status = ?, updated_at = ? WHERE id = ?', Number(purchase.total_paid || 0) + amount, 'paid', new Date().toISOString(), purchase.id);
  }
  logActivity('flutterwave_webhook', 'online_payment_confirmed', `${ref} via webhook`);
  return { ok: true, status: 'confirmed' };
});
/* Local mirror of the server-side credential store used by the production
   worker. Values live only in the local database and are returned masked. */
const CRED_KEYS = ['gemini_api_key', 'openai_api_key', 'resend_api_key', 'brevo_api_key', 'resend_webhook_secret'];
const CRED_PREFIX = 'credential:';
route('GET', '/api/admin/ai/credentials', (req) => {
  requireAuth(req, ['admin']);
  return Object.fromEntries(CRED_KEYS.map((k) => {
    const v = getSetting(CRED_PREFIX + k);
    return [k, { configured: !!v, masked: mask(v), source: v ? 'database' : '' }];
  }));
});
route('PUT', '/api/admin/ai/credentials', async (req) => {
  const u = requireAuth(req, ['admin']);
  const b = await readJson(req);
  let updated = 0; const cleared = [];
  for (const k of Object.keys(b)) {
    if (!CRED_KEYS.includes(k)) continue;
    const v = String(b[k] || '').trim();
    if (v) {
      q.run('INSERT INTO settings (key,value) VALUES (?,?) ON CONFLICT(key) DO UPDATE SET value = excluded.value', CRED_PREFIX + k, v);
      updated++;
    }
  }
  for (const k of (Array.isArray(b.clear) ? b.clear : [])) {
    if (!CRED_KEYS.includes(k)) continue;
    q.run('DELETE FROM settings WHERE key = ?', CRED_PREFIX + k); cleared.push(k);
  }
  logActivity(u.email, 'ai_credentials_updated', `${updated} updated${cleared.length ? `, ${cleared.length} cleared` : ''}`);
  return { ok: true, updated, cleared };
});
/* Integration overview/test are production-only features; report real local
   configuration so the admin screen works in development too. */
route('GET', '/api/admin/integrations/overview', (req) => {
  requireAuth(req, ['admin']);
  const envOn = (...keys) => keys.every((k) => !!process.env[k]);
  const items = [
    { id: 'flutterwave', name: 'Flutterwave', kind: 'payment', purpose: 'Online card payments and server-side verification', configured: !!getSetting('flutterwave_secret_key'), masked: mask(getSetting('flutterwave_secret_key')), source: 'settings', testable: true, manage: '#/payment_settings' },
    { id: 'supabase', name: 'Supabase', kind: 'database', purpose: 'Database (configured at deploy time in production)', configured: envOn('SUPABASE_URL', 'SUPABASE_SERVICE_KEY'), source: 'environment', testable: false },
    { id: 'storage', name: 'Local storage', kind: 'storage', purpose: 'Vehicle media stored on the local server', configured: true, source: 'server', testable: false },
  ];
  for (const i of items) i.status = i.configured ? 'connected' : 'disconnected';
  return { integrations: items, lastTest: null, local: true };
});
route('POST', '/api/admin/integrations/test', async (req) => {
  requireAuth(req, ['admin']);
  const b = await readJson(req);
  if (String(b.provider) === 'flutterwave') {
    const r = await fetch(`${flutterwaveApiBase()}/v3/banks/NG`, { headers: { Authorization: `Bearer ${getSetting('flutterwave_secret_key')}` } }).catch(() => null);
    return { ok: true, provider: 'flutterwave', status: r && r.ok ? 'connected' : 'error', detail: r && r.ok ? 'Flutterwave API accepted the configured key.' : 'Flutterwave test failed.', tested_at: new Date().toISOString() };
  }
  return { ok: true, status: 'error', last_error: 'No test implementation for this provider.' };
});
route('GET', '/api/admin/activity', (req, res, _g, url) => {
  staff(req);
  return q.all('SELECT * FROM activities ORDER BY id DESC LIMIT ?', Math.min(+url.searchParams.get('limit') || 200, 500));
});

/* ---------- promotional click tracking ----------
 * The homepage vehicle promotion reports when a customer opens it, which
 * vehicle was shown and which control was used. Counts live in settings;
 * nothing personal is collected. Admin reads /api/admin/promo-clicks. */
const PROMO_KEY = 'promo_clicks';
function promoClicksRead() { try { return JSON.parse(q.get('SELECT value FROM settings WHERE key = ?', PROMO_KEY)?.value || '{}'); } catch { return {}; } }
function promoClicksWrite(x) { q.run('INSERT INTO settings (key,value) VALUES (?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value', PROMO_KEY, JSON.stringify(x)); }
route('POST', '/api/promo-click', async (req) => {
  const ip = ipOf(req) || 'x';
  if (!rateLimit(`promoclick:${ip}`, 120, 3600e3)) return { ok: false };
  const b = await readJson(req, 4096).catch(() => ({}));
  const slug = String(b.slug || '').trim().slice(0, 120);
  const title = String(b.title || '').trim().slice(0, 120);
  const target = String(b.target || 'open').trim().slice(0, 30);
  const session = String(b.sessionId || '').trim().slice(0, 60) || 'anon';
  const data = promoClicksRead();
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
  v.lastAt = now();
  data.vehicles[key] = v;
  promoClicksWrite(data);
  logActivity('customer', 'promo_click', `${key} (${target})`);
  return { ok: true };
});
route('GET', '/api/admin/promo-clicks', (req) => {
  staff(req);
  const data = promoClicksRead();
  const perVehicle = Object.entries(data.vehicles || {}).map(([slug, v]) => ({
    slug, title: v.title || slug, count: v.count || 0, uniqueSessions: (v.sessions || []).length, targets: v.targets || {}, lastAt: v.lastAt || '',
  })).sort((a, b) => b.count - a.count);
  return { total: data.total || 0, uniqueSessions: (data.sessions || []).length, perVehicle };
});

/* ---------- public company information (parity with production) ---------- */
route('GET', '/api/company', () => {
  const m = Object.fromEntries(q.all("SELECT key,value FROM settings WHERE key LIKE 'biz_%'").map((r) => [r.key, String(r.value || '')]));
  const out = {};
  for (const k of ['biz_legal_name', 'biz_legal_entity', 'biz_type', 'biz_registration_no', 'biz_dealer_license', 'biz_license_type', 'biz_license_status', 'biz_license_expires', 'biz_license_authority', 'biz_address_street', 'biz_address_unit', 'biz_building_number', 'biz_plot_number', 'biz_po_box', 'biz_city', 'biz_state', 'biz_zip', 'biz_country', 'biz_email', 'biz_phone', 'biz_website', 'biz_show_registration', 'biz_show_address_details', 'biz_show_website', 'biz_verified', 'biz_verified_at']) out[k] = m[k] || '';
  if (out.biz_show_registration !== '1') out.biz_registration_no = '';
  if (out.biz_show_address_details !== '1') { out.biz_address_unit = ''; out.biz_building_number = ''; out.biz_plot_number = ''; out.biz_po_box = ''; }
  if (out.biz_show_website !== '1') out.biz_website = '';
  out.biz_verified = out.biz_verified === '1' && !!out.biz_verified_at;
  return out;
});


/* =====================================================================
   AI VEHICLE DISCOVERY — natural-language search, licensed stock video
   discovery + quality scoring, spec/price research, draft generation.
   Honesty rules enforced server-side:
   - stock footage is NEVER presented as a specific for-sale vehicle
     (reference captions are mandatory unless the admin confirms in
     writing that the footage shows that exact vehicle);
   - research output is labelled estimate/unverified;
   - API keys stay server-side and are only ever returned masked.
   ===================================================================== */
const DISCOVERY_PREFIX = 'ai_discovery_video:';
const DISCOVERY_KEYS_KEY = 'ai_discovery_keys';
const DISCOVERY_MEMORY_KEY = 'ai_discovery_memory';
const DISCOVERY_HOSTS = /(^|\.)(pexels\.com|pixabay\.com)$/;
function discoveryKeys() {
  try { return JSON.parse(q.get('SELECT value FROM settings WHERE key = ?', DISCOVERY_KEYS_KEY)?.value || '{}'); } catch { return {}; }
}
function discoverySaveKeys(obj) {
  q.run('INSERT INTO settings (key,value) VALUES (?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value', DISCOVERY_KEYS_KEY, JSON.stringify(obj));
}
function discoveryMemory() {
  try { return JSON.parse(q.get('SELECT value FROM settings WHERE key = ?', DISCOVERY_MEMORY_KEY)?.value || '{}'); } catch { return {}; }
}
function discoverySaveMemory(m) {
  q.run('INSERT INTO settings (key,value) VALUES (?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value', DISCOVERY_MEMORY_KEY, JSON.stringify(m));
}
function discoveryAll() {
  return q.all('SELECT value FROM settings WHERE key LIKE ?', DISCOVERY_PREFIX + '%')
    .map((r) => { try { return JSON.parse(r.value); } catch { return null; } }).filter(Boolean)
    .sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)));
}
function discoveryGet(id) {
  const row = q.get('SELECT value FROM settings WHERE key = ?', DISCOVERY_PREFIX + String(id || '').toLowerCase());
  try { return row ? JSON.parse(row.value) : null; } catch { return null; }
}
function discoverySave(r) {
  r.updatedAt = now();
  q.run('INSERT INTO settings (key,value) VALUES (?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value', DISCOVERY_PREFIX + String(r.id).toLowerCase(), JSON.stringify(r));
}
const DISCOVERY_MAKES = ['Toyota','Honda','Nissan','Ford','Chevrolet','Mercedes-Benz','BMW','Volkswagen','Hyundai','Kia','Tesla','Jeep','Land Rover','Porsche','Ferrari','Lamborghini','Bugatti','Cadillac','Lexus','Audi','Harley-Davidson','Ducati','Yamaha','Kawasaki','BMW Motorrad'];
const DISCOVERY_CATEGORIES = ['Cars and Sedans','SUVs and Crossovers','Pickup Trucks','Commercial Trucks','Motorcycles','Electric Vehicles','Luxury Vehicles','Vans','Trailers','Boats and Marine Vehicles','RVs and Motorhomes','Automotive Engines and Parts'];
function discoveryHeuristicParse(text) {
  const t = String(text || '');
  const lt = t.toLowerCase();
  const make = DISCOVERY_MAKES.find((m) => lt.includes(m.toLowerCase())) || '';
  const categoryByKeyword = [
    [/motorcycle|harley|ducati|yamaha|kawasaki|bike\b/, 'Motorcycles'],
    [/commercial truck|semi|box truck|fleet truck/, 'Commercial Trucks'],
    [/trailer/, 'Trailers'],
    [/boat|marine|yacht/, 'Boats and Marine Vehicles'],
    [/rv|motorhome|camper/, 'RVs and Motorhomes'],
    [/engine|parts|transmission/, 'Automotive Engines and Parts'],
    [/electric|ev\b|tesla/, 'Electric Vehicles'],
    [/luxury|premium|exotic|supercar/, 'Luxury Vehicles'],
    [/pickup|truck(?!sitter)/, 'Pickup Trucks'],
    [/suv|crossover/, 'SUVs and Crossovers'],
    [/van|minivan/, 'Vans'],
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
  return {
    make, model, category,
    yearFrom: years.length ? Math.min(...years) : 0, yearTo: years.length > 1 ? Math.max(...years) : (years.length ? years[0] : 0),
    budgetMax: under ? budgetMax : 0, budgetMin: under ? 0 : budgetMax,
    query: query || t.slice(0, 120), vehicleType: /motorcycle/i.test(lt) ? 'motorcycle' : /truck|pickup/i.test(lt) ? 'truck' : 'car',
    aiParsed: false,
  };
}
async function discoveryGemini(prompt) {
  const key = await localGeminiKey();
  if (!key) throw err(503, 'AI service is not configured on this server.');
  const r = await fetch('https://generativelanguage.googleapis.com/v1beta/models/gemini-flash-lite-latest:generateContent', {
    method: 'POST', headers: { 'x-goog-api-key': key, 'content-type': 'application/json' },
    body: JSON.stringify({ contents: [{ parts: [{ text: prompt }] }], generationConfig: { responseMimeType: 'application/json', temperature: 0.1 } }),
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw err(502, `AI request failed: ${String((j.error && j.error.message) || 'HTTP ' + r.status).slice(0, 160)}`);
  const txt = ((j.candidates && j.candidates[0] && j.candidates[0].content && j.candidates[0].content.parts) || []).map((p) => p.text || '').join('');
  try { return JSON.parse(txt.replace(/^```json\s*|```$/g, '').trim()); } catch { throw err(502, 'AI returned an unreadable answer. Please rephrase the command.'); }
}
function discoveryScore(x) {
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
async function discoveryVisionCheck(item, key) {
  if (!item.previewUrl) return null;
  let hostOk = false;
  try { const h = new URL(item.previewUrl).hostname; hostOk = /(^|\.)(pexels\.com|pixabay\.com|vimeocdn\.com)$/.test(h); } catch {}
  if (!hostOk) return null;
  const imgRes = await fetch(item.previewUrl, { signal: AbortSignal.timeout(20000) }).catch(() => null);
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
async function searchPexelsDiscovery(query, key, perPage) {
  const r = await fetch(`https://api.pexels.com/videos/search?query=${encodeURIComponent(query)}&per_page=${perPage}&orientation=landscape`, { headers: { Authorization: key } });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw err(502, `Pexels search failed (HTTP ${r.status}). Check the API key.`);
  return (j.videos || []).map((v) => {
    const files = (v.video_files || []).filter((f) => f.file_type === 'video/mp4' || /\.mp4($|\?)/i.test(f.link || ''));
    const best = [...files].sort((a, b) => (b.height || 0) - (a.height || 0))[0] || (v.video_files || [])[0] || {};
    return { source: 'Pexels', sourceId: String(v.id), title: `${query} — Pexels video`, pageUrl: v.url || '', author: (v.user && (v.user.name || v.user.url)) || '', license: 'Pexels License (free to use)', duration: v.duration || 0, width: best.width || v.width || 0, height: best.height || v.height || 0, fileUrl: best.link || '', fileType: best.file_type || 'video/mp4', previewUrl: v.image || '', fps: best.fps || null };
  }).filter((x) => x.fileUrl);
}
async function searchPixabayDiscovery(query, key, perPage) {
  const r = await fetch(`https://pixabay.com/api/videos/?key=${encodeURIComponent(key)}&q=${encodeURIComponent(query)}&per_page=${Math.min(perPage, 200)}&video_type=all&safesearch=true`);
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw err(502, `Pixabay search failed (HTTP ${r.status}). Check the API key.`);
  return (j.hits || []).map((v) => {
    const vs = v.videos || {};
    const best = vs.large && vs.large.url ? vs.large : vs.medium && vs.medium.url ? vs.medium : vs.small || vs.tiny || {};
    return { source: 'Pixabay', sourceId: String(v.id), title: `${query} — Pixabay video`, pageUrl: v.pageURL || '', author: v.user || '', license: 'Pixabay Content License (free to use)', duration: v.duration || 0, width: best.width || 0, height: best.height || 0, fileUrl: best.url || '', fileType: 'video/mp4', previewUrl: v.picture_id ? `https://i.vimeocdn.com/video/${v.picture_id}_640x360.jpg` : '', fps: null };
  }).filter((x) => x.fileUrl);
}
route('GET', '/api/admin/ai-discovery/keys', (req) => {
  staff(req);
  const k = discoveryKeys();
  const mask = (x) => x ? String(x).slice(0, 4) + '…' + String(x).slice(-2) : '';
  return { pexelsConfigured: !!k.pexels, pixabayConfigured: !!k.pixabay, pexelsMasked: mask(k.pexels || ''), pixabayMasked: mask(k.pixabay || '') };
});
route('PUT', '/api/admin/ai-discovery/keys', async (req) => {
  csrfGuard(req);
  writeStaff(req);
  const b = await readJson(req, 16 * 1024);
  const cur = discoveryKeys();
  if (typeof b.pexels === 'string' && b.pexels.trim()) cur.pexels = b.pexels.trim();
  if (typeof b.pixabay === 'string' && b.pixabay.trim()) cur.pixabay = b.pixabay.trim();
  if (b.clearPexels) delete cur.pexels;
  if (b.clearPixabay) delete cur.pixabay;
  discoverySaveKeys(cur);
  return { ok: true };
});
route('POST', '/api/admin/ai-discovery/parse', async (req) => {
  csrfGuard(req);
  const u = writeStaff(req);
  const b = await readJson(req, 32 * 1024);
  const command = String(b.command || '').trim().slice(0, 500);
  if (command.length < 3) throw err(400, 'Type a command, for example: Find Toyota Camry 2015 videos.');
  const memory = discoveryMemory();
  let parsed = null;
  try {
    parsed = await discoveryGemini(`Parse this vehicle-sourcing command into JSON only: {"make":"","model":"","category":"one of ${DISCOVERY_CATEGORIES.join(', ')}","yearFrom":0,"yearTo":0,"budgetMax":0,"budgetMin":0,"query":"short video search query","vehicleType":"car|motorcycle|truck|ev|other"}. Command: "${command}"`);
    if (parsed && typeof parsed === 'object') parsed.aiParsed = true;
  } catch { parsed = null; }
  if (!parsed || typeof parsed !== 'object') parsed = discoveryHeuristicParse(command);
  const out = {
    make: String(parsed.make || '').slice(0, 60), model: String(parsed.model || '').slice(0, 80),
    category: DISCOVERY_CATEGORIES.includes(parsed.category) ? parsed.category : 'Cars and Sedans',
    yearFrom: Number(parsed.yearFrom) || 0, yearTo: Number(parsed.yearTo) || 0,
    budgetMax: Number(parsed.budgetMax) || 0, budgetMin: Number(parsed.budgetMin) || 0,
    query: String(parsed.query || command).slice(0, 160),
    vehicleType: String(parsed.vehicleType || 'car').slice(0, 30), aiParsed: !!parsed.aiParsed,
  };
  memory.searches = Array.isArray(memory.searches) ? memory.searches : [];
  memory.searches.unshift({ command: command.slice(0, 300), parsed: out, at: now(), by: u.email });
  memory.searches = memory.searches.slice(0, 50);
  if (out.make) memory.lastMake = out.make;
  if (out.model) memory.lastModel = out.model;
  discoverySaveMemory(memory);
  logActivity(u.email, 'ai_discovery_command', command.slice(0, 160));
  return { ok: true, parsed: out };
});
route('POST', '/api/admin/ai-discovery/search', async (req) => {
  csrfGuard(req);
  const u = writeStaff(req);
  const b = await readJson(req, 32 * 1024);
  const query = String(b.query || '').trim().slice(0, 160);
  if (query.length < 2) throw err(400, 'Enter a search query.');
  const keys = discoveryKeys();
  const sources = Array.isArray(b.sources) && b.sources.length ? b.sources : ['Pexels', 'Pixabay'];
  const perPage = Math.min(Math.max(Number(b.perPage) || 12, 1), 30);
  const minHeight = Number(b.minHeight) || 0;
  const errors = []; const found = [];
  if (sources.includes('Pexels')) {
    if (!keys.pexels) errors.push('Pexels API key not configured — add it in the keys panel.');
    else { try { found.push(...await searchPexelsDiscovery(query, keys.pexels, perPage)); } catch (e) { errors.push(e.message); } }
  }
  if (sources.includes('Pixabay')) {
    if (!keys.pixabay) errors.push('Pixabay API key not configured — add it in the keys panel.');
    else { try { found.push(...await searchPixabayDiscovery(query, keys.pixabay, perPage)); } catch (e) { errors.push(e.message); } }
  }
  const collectedKeys = new Set(discoveryAll().map((r) => `${r.source}:${r.sourceId}`));
  let items = found
    .filter((x) => !minHeight || (x.height || 0) >= minHeight)
    .map((x) => ({ ...x, alreadyCollected: collectedKeys.has(`${x.source}:${x.sourceId}`) }))
    .filter((x) => b.includeCollected || !x.alreadyCollected);
  items = items.map((x) => { const s = discoveryScore(x); return { ...x, qualityScore: s.score, qualityWhy: s.explanation }; }).sort((a, b2) => b2.qualityScore - a.qualityScore);
  if (b.visualCheck) {
    const gk = await localGeminiKey().catch(() => '');
    if (gk) {
      for (const item of items.slice(0, 6)) {
        const vision = await discoveryVisionCheck(item, gk).catch(() => null);
        if (vision) { item.aiVision = vision; const s = discoveryScore(item); item.qualityScore = s.score; item.qualityWhy = s.explanation; }
      }
    } else errors.push('AI visual check unavailable: Gemini key not configured.');
  }
  const memory = discoveryMemory();
  memory.searches = Array.isArray(memory.searches) ? memory.searches : [];
  memory.searches.unshift({ command: `Search: ${query}`, parsed: { query }, at: now(), by: u.email, results: items.length });
  memory.searches = memory.searches.slice(0, 50);
  discoverySaveMemory(memory);
  logActivity(u.email, 'ai_discovery_search', `"${query}" -> ${items.length} result(s)`);
  return { ok: true, items, errors };
});
async function discoveryDownloadToStorage(fileUrl) {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), 180000);
  try {
    const r = await fetch(fileUrl, { signal: ctrl.signal, redirect: 'follow' });
    if (!r.ok) throw err(502, `Source returned HTTP ${r.status}.`);
    const len = Number(r.headers.get('content-length') || 0);
    if (len > 300 * 1024 * 1024) throw err(413, 'The video file is larger than 300 MB.');
    const buf = Buffer.from(await r.arrayBuffer());
    if (buf.length > 300 * 1024 * 1024) throw err(413, 'The video file is larger than 300 MB.');
    return buf;
  } finally { clearTimeout(t); }
}
route('POST', '/api/admin/ai-discovery/download', async (req) => {
  csrfGuard(req);
  const u = writeStaff(req);
  const b = await readJson(req, 32 * 1024);
  const fileUrl = String(b.fileUrl || '').trim();
  if (!fileUrl || !DISCOVERY_HOSTS.test((() => { try { return new URL(fileUrl).hostname; } catch { return ''; } })())) throw err(400, 'Only videos hosted on Pexels or Pixabay download servers can be collected. For other sources, use Import by URL after checking the licence.');
  const make = String(b.make || 'Unknown').trim().slice(0, 60) || 'Unknown';
  const model = String(b.model || 'Unknown').trim().slice(0, 80) || 'Unknown';
  const year = Number(b.year) > 1900 && Number(b.year) < 2100 ? Math.floor(Number(b.year)) : 0;
  const buf = await discoveryDownloadToStorage(fileUrl);
  const safe = (x) => String(x || '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'vehicle';
  const dir = path.join(UPLOADS, 'collector', safe(make), safe(model), String(year || 'unknown'));
  fs.mkdirSync(dir, { recursive: true });
  const fname = `${safe(b.source || 'video')}-${safe(b.sourceId || 'clip')}-${Date.now().toString(36)}.mp4`;
  fs.writeFileSync(path.join(dir, fname), buf);
  const rec = {
    id: genRef('VID'), status: 'downloaded',
    source: String(b.source || '').slice(0, 40), sourceId: String(b.sourceId || '').slice(0, 60),
    sourceUrl: String(b.pageUrl || fileUrl).slice(0, 500), license: String(b.license || '').slice(0, 160),
    author: String(b.author || '').slice(0, 120), title: String(b.title || fname).slice(0, 200),
    make, model, year, duration: Number(b.duration) || 0, width: Number(b.width) || 0, height: Number(b.height) || 0,
    fileType: String(b.fileType || 'video/mp4').slice(0, 40), fileSize: buf.length,
    fileUrl: '/media/collector/' + [safe(make), safe(model), String(year || 'unknown'), fname].join('/'),
    previewUrl: String(b.previewUrl || '').slice(0, 500), qualityScore: Number(b.qualityScore) || 0, qualityWhy: String(b.qualityWhy || '').slice(0, 300),
    vehicleId: null, mediaId: null, createdAt: now(), updatedAt: now(),
  };
  discoverySave(rec);
  logActivity(u.email, 'ai_discovery_downloaded', `${rec.source} ${rec.sourceId} -> ${make} ${model} ${year || ''}`.trim());
  return { ok: true, item: rec };
});
route('POST', '/api/admin/ai-discovery/import-url', async (req) => {
  csrfGuard(req);
  const u = writeStaff(req);
  const b = await readJson(req, 32 * 1024);
  const pageUrl = String(b.url || '').trim();
  let host = '';
  try { host = new URL(pageUrl).hostname; } catch {}
  if (!/(^|\.)(pexels\.com|pixabay\.com)$/.test(host) && !/(^|\.)mixkit\.co$/.test(host)) throw err(400, 'Import by URL only supports Pexels, Pixabay and Mixkit pages. Paste the source video page link.');
  let source = '', license = '';
  if (/pexels\.com$/.test(host)) { source = 'Pexels'; license = 'Pexels License (free to use)'; }
  else if (/pixabay\.com$/.test(host)) { source = 'Pixabay'; license = 'Pixabay Content License (free to use)'; }
  else { source = 'Mixkit'; license = 'Mixkit Free License — verify attribution on the source page'; }
  let fileUrl = null;
  try {
    const r = await fetch(pageUrl, { headers: { 'User-Agent': 'Mozilla/5.0 DM-Motor-Group-Video-Collector' }, signal: AbortSignal.timeout(45000) });
    if (!r.ok) throw new Error('Source page returned HTTP ' + r.status);
    const html = await r.text();
    const m = html.match(/https?:\/\/[^"'\s]+?\.mp4[^"'\s]*/i);
    if (m) fileUrl = m[0].replace(/\\u0026/g, '&');
  } catch (e) { throw err(502, `Could not read that source page: ${String(e.message || e).slice(0, 140)}`); }
  let hostOk = false;
  try { const h = new URL(fileUrl || '').hostname; hostOk = DISCOVERY_HOSTS.test(h) || /(^|\.)mixkit\.co$/.test(h); } catch {}
  if (!fileUrl || !hostOk) throw err(400, 'No downloadable video file was found on that page. Open the source page, check its licence, and paste a direct video link if the licence permits download.');
  const make = String(b.make || 'Unknown').trim().slice(0, 60) || 'Unknown';
  const model = String(b.model || 'Unknown').trim().slice(0, 80) || 'Unknown';
  const year = Number(b.year) > 1900 && Number(b.year) < 2100 ? Math.floor(Number(b.year)) : 0;
  const buf = await discoveryDownloadToStorage(fileUrl);
  const safe = (x) => String(x || '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'vehicle';
  const dir = path.join(UPLOADS, 'collector', safe(make), safe(model), String(year || 'unknown'));
  fs.mkdirSync(dir, { recursive: true });
  const fname = `${safe(source)}-import-${Date.now().toString(36)}.mp4`;
  fs.writeFileSync(path.join(dir, fname), buf);
  const rec = {
    id: genRef('VID'), status: 'downloaded', source, sourceId: 'url-import',
    sourceUrl: pageUrl.slice(0, 500), license, author: '', title: `${make} ${model} ${year || ''}`.trim() || 'Imported video',
    make, model, year, duration: 0, width: 0, height: 0, fileType: 'video/mp4', fileSize: buf.length,
    fileUrl: '/media/collector/' + [safe(make), safe(model), String(year || 'unknown'), fname].join('/'),
    previewUrl: '', qualityScore: 0, qualityWhy: 'Imported by URL — check quality on preview', vehicleId: null, mediaId: null, createdAt: now(), updatedAt: now(),
  };
  discoverySave(rec);
  logActivity(u.email, 'ai_discovery_imported', `${source} URL -> ${make} ${model}`);
  return { ok: true, item: rec };
});
route('GET', '/api/admin/ai-discovery', (req) => {
  staff(req);
  return { items: discoveryAll(), memory: discoveryMemory(), categories: DISCOVERY_CATEGORIES };
});
route('POST', '/api/admin/ai-discovery/:id/approve', async (req, res, m) => {
  csrfGuard(req);
  const u = writeStaff(req);
  const r = discoveryGet(m.id);
  if (!r) throw err(404, 'Collected video not found.');
  r.status = r.status === 'added' ? 'added' : 'approved';
  discoverySave(r);
  logActivity(u.email, 'ai_discovery_approved', `${r.id} ${r.make} ${r.model}`);
  return { ok: true, item: r };
});
route('POST', '/api/admin/ai-discovery/research', async (req) => {
  csrfGuard(req);
  const u = writeStaff(req);
  const b = await readJson(req, 16 * 1024);
  const make = String(b.make || '').trim().slice(0, 60), model = String(b.model || '').trim().slice(0, 80);
  const year = Number(b.year) || 0;
  if (!make || !model) throw err(400, 'Enter a make and model to research.');
  const research = await discoveryGemini(`You are an automotive researcher for a United States dealership. Research the ${year || 'model-year range'} ${make} ${model}. Return ONLY JSON: {"category":"${DISCOVERY_CATEGORIES.join('|')}","bodyType":"","engineType":"plain English e.g. 2.5L Turbocharged Inline-4","engineCapacity":"","transmission":"","fuelType":"Petrol|Diesel|Hybrid|Plug-in Hybrid|Electric","drivetrain":"","exteriorColor":"","interiorColor":"","features":["..."],"priceLow":0,"priceHigh":0,"currency":"USD","description":"2-3 professional sentences, honest and factual","confidence":"high|medium|low","basis":"short note on where these figures come from"}. Rules: standard factory specification for that model year; if unsure use "" - never invent VIN, mileage, history or exact options. Price fields are an ESTIMATE range, not a confirmed asking price.`);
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
  logActivity(u.email, 'ai_discovery_researched', `${make} ${model} ${year || ''}`.trim());
  return { ok: true, fields, note: 'AI research estimate — verify every field before publishing. Price is an estimate range, not a confirmed asking price.' };
});
route('POST', '/api/admin/ai-discovery/create-draft', async (req) => {
  csrfGuard(req);
  const u = writeStaff(req);
  const b = await readJson(req, 64 * 1024);
  const make = String(b.make || '').trim(), model = String(b.model || '').trim();
  if (!make || !model) throw err(400, 'Make and model are required to create the draft.');
  // validate the collected video BEFORE inserting anything, so a refused
  // attach can never leave an orphan draft behind
  let collected = null;
  if (b.collectedId) {
    collected = discoveryGet(b.collectedId);
    if (!collected) throw err(404, 'Collected video not found.');
    if (collected.status !== 'approved') throw err(409, 'Approve the collected video before attaching it.');
  }
  const slug = uniqueSlug({ brand: make, model, year: Number(b.year) || 0 });
  const price = Number(b.price) || 0;
  const ins = q.run(`INSERT INTO vehicles (slug, status, brand, model, year, price, currency, mileage, engine, transmission, fuel, body_type,
      exterior_color, interior_color, vin, condition, registration, location, description, features, safety_features, ownership_info,
      inspection_status, inspection_report, category, is_featured, created_at, updated_at)
      VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
    slug, 'draft', make, model, Number(b.year) || 0, price, String(b.currency || 'USD').slice(0, 4), Number(b.mileage) || 0,
    String(b.engine || ''), String(b.transmission || ''), String(b.fuel || ''), String(b.bodyType || ''), String(b.exteriorColor || ''),
    String(b.interiorColor || ''), '', 'Used', '', String(b.location || ''), String(b.description || ''),
    JSON.stringify(Array.isArray(b.features) ? b.features.slice(0, 40) : []), '[]', '', 'none', '', String(b.category || 'sedan'), 0, now(), now());
  const vehicleId = ins.lastInsertRowid;
  let mediaId = null;
  if (collected) {
    const r = collected;
    const footageIsThisVehicle = !!b.footageIsThisVehicle;
    const caption = footageIsThisVehicle
      ? String(b.mediaCaption || 'Walkaround video of this vehicle').slice(0, 300)
      : `Reference stock footage (${r.source} — ${r.license}${r.sourceUrl ? '; source: ' + r.sourceUrl : ''}). This is not footage of the listed vehicle.`;
    const pos = (q.get("SELECT COALESCE(MAX(position), -1) AS p FROM media WHERE vehicle_id = ? AND type = 'video'", vehicleId) || {}).p + 1;
    const mi = q.run("INSERT INTO media (vehicle_id, type, url, thumb_url, caption, category, position, created_at) VALUES (?,?,?,?,?,?,?,?)",
      vehicleId, 'video', r.fileUrl, r.previewUrl || '', caption, 'video', pos, now());
    mediaId = mi.lastInsertRowid;
    r.status = 'added'; r.vehicleId = vehicleId; r.mediaId = mediaId;
    discoverySave(r);
  }
  logActivity(u.email, 'ai_discovery_draft_created', `#${vehicleId} ${make} ${model} (draft)${mediaId ? ' + video #' + mediaId : ''}`);
  return { ok: true, vehicleId, slug, mediaId };
});
route('POST', '/api/admin/ai-discovery/:id/add', async (req, res, m) => {
  csrfGuard(req);
  const u = writeStaff(req);
  const r = discoveryGet(m.id);
  if (!r) throw err(404, 'Collected video not found.');
  if (r.status !== 'approved') throw err(409, 'Approve this video before adding it to a vehicle.');
  const b = await readJson(req, 16 * 1024);
  const v = q.get('SELECT * FROM vehicles WHERE id = ?', +b.vehicleId || 0);
  if (!v) throw err(400, 'Choose a real vehicle listing to attach this reference video to.');
  const caption = `Reference stock footage (${r.source} — ${r.license}${r.sourceUrl ? '; source: ' + r.sourceUrl : ''}). This is not footage of the listed vehicle.`;
  const pos = (q.get("SELECT COALESCE(MAX(position), -1) AS p FROM media WHERE vehicle_id = ? AND type = 'video'", v.id) || {}).p + 1;
  const ins = q.run("INSERT INTO media (vehicle_id, type, url, thumb_url, caption, category, position, created_at) VALUES (?,?,?,?,?,?,?,?)",
    v.id, 'video', r.fileUrl, r.previewUrl || '', caption.slice(0, 500), 'video', pos, now());
  r.status = 'added'; r.vehicleId = v.id; r.mediaId = ins.lastInsertRowid;
  discoverySave(r);
  logActivity(u.email, 'ai_discovery_added', `${r.id} attached to #${v.id} as labelled reference footage`);
  return { ok: true, item: r };
});


/* =====================================================================
   FINANCE APPLICATIONS (local mirror of production)
   Customers apply online, upload documents and track the application.
   No approval is automatic: staff record a lender's actual terms for
   the customer to review and accept. Acceptance creates a normal
   purchase order for the down payment under the same bank-transfer
   verification rules as every other payment.
   ===================================================================== */
const FIN_PREFIX_LOCAL = 'financing_application:';
const FIN_STATUSES_LOCAL = ['submitted', 'under_review', 'documents_requested', 'terms_offered', 'accepted', 'order_created', 'declined'];
const FIN_STATUS_LABEL_LOCAL = {
  submitted: 'Application received', under_review: 'Under review', documents_requested: 'Documents requested',
  terms_offered: 'Lender terms offered', accepted: 'Terms accepted', order_created: 'Order created — down payment awaited', declined: 'Application declined',
};
const finStatusLabelLocal = (s) => FIN_STATUS_LABEL_LOCAL[s] || (s || '').replace(/_/g, ' ');
function financingAllLocal() {
  return q.all('SELECT value FROM settings WHERE key LIKE ?', FIN_PREFIX_LOCAL + '%')
    .map((r) => { try { return JSON.parse(r.value); } catch { return null; } }).filter(Boolean)
    .sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)));
}
function financingGetLocal(ref) {
  const row = q.get('SELECT value FROM settings WHERE key = ?', FIN_PREFIX_LOCAL + String(ref || '').toLowerCase());
  try { return row ? JSON.parse(row.value) : null; } catch { return null; }
}
function financingSaveLocal(app) {
  app.updatedAt = now();
  q.run('INSERT INTO settings (key,value) VALUES (?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value', FIN_PREFIX_LOCAL + String(app.ref).toLowerCase(), JSON.stringify(app));
}
function financingTouchLocal(app, by, note) {
  app.history = Array.isArray(app.history) ? app.history : [];
  app.history.push({ at: new Date().toISOString(), by: by || 'system', status: app.status, note: String(note || '').slice(0, 300) });
  app.history = app.history.slice(-40);
}
function financingIsOwnerLocal(app, u, email) {
  if (u && app.userId && String(app.userId) === String(u.id)) return true;
  if (u && u.email && String(u.email).toLowerCase() === String(app.customer.email || '').toLowerCase()) return true;
  return !!email && String(email).trim().toLowerCase() === String(app.customer.email || '').toLowerCase();
}
function financingNotifyLocal(app, subject, text, notifBody) {
  if (app.userId) { try { sendNotification(app.userId, subject, notifBody || String(text).slice(0, 200), '/account'); } catch {} }
  if (app.customer && app.customer.email) sendMailLocal(app.customer.email, subject, text).catch(() => {});
}
function financingDeliveryLocal(b) {
  const method = String((b && b.deliveryMethod) || '').trim();
  return {
    deliveryMethod: DELIVERY_METHODS_LOCAL.includes(method) ? method : 'delivery_quoted',
    address: String(b.address || '').trim().slice(0, 300), city: String(b.city || '').trim().slice(0, 120),
    state: String(b.state || '').trim().slice(0, 120), zip: String(b.zip || '').trim().slice(0, 30),
    country: String(b.country || '').trim().slice(0, 120), notes: String(b.deliveryNotes || '').trim().slice(0, 500),
  };
}
route('POST', '/api/financing/apply', async (req) => {
  const u = authUser(req);
  const b = await readJson(req, 16 * 1024);
  const v = resolveCheckoutVehicle(b);
  const name = String(b.name || '').trim().slice(0, 120);
  const email = String(b.email || '').trim().slice(0, 160).toLowerCase();
  if (!name || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) throw err(400, 'Please give your full name and a valid email address for your finance application.');
  const price = Number(v.price || 0);
  const downPayment = Math.round(Number(b.downPayment || 0) * 100) / 100;
  if (!(downPayment > 0) || downPayment >= price) throw err(400, 'Enter a down payment greater than $0 and less than the vehicle price. The down payment reserves the vehicle and is credited against the purchase price.');
  let termMonths = Math.floor(Number(b.termMonths || 60));
  if (!(termMonths >= 6 && termMonths <= 96)) termMonths = 60;
  const stamp = new Date().toISOString().slice(0, 10).replace(/-/g, '');
  const ref = `fin-${stamp}-${crypto.randomBytes(4).toString('hex')}`;
  const app = {
    ref, status: 'submitted', createdAt: new Date().toISOString(), updatedAt: new Date().toISOString(),
    userId: u ? u.id : null,
    customer: { name, email, phone: String(b.phone || '').trim().slice(0, 60), ...financingDeliveryLocal(b) },
    vehicle: { id: v.id, slug: v.slug, brand: v.brand, model: v.model, year: v.year, price, currency: v.currency || 'USD' },
    downPayment, amountFinanced: Math.round((price - downPayment) * 100) / 100, termMonths,
    employmentStatus: String(b.employmentStatus || '').trim().slice(0, 60),
    monthlyIncome: Number(b.monthlyIncome) > 0 ? Number(b.monthlyIncome) : 0,
    lenderTerms: null, reviewNote: '', documents: [], orderReference: '', orderId: null, history: [],
  };
  financingTouchLocal(app, email, 'Finance application submitted online');
  financingSaveLocal(app);
  logActivity(email, 'financing_application_submitted', `${ref} - ${v.brand} ${v.model}`);
  sendMailLocal(getSetting('email_sales') || 'sales@dmmotorgroup.com', `Finance application received - ${ref}`,
    `A finance application was submitted for the ${v.brand} ${v.model} ${v.year}.\n\nReference: ${ref}\nCustomer: ${name} <${email}>\nVehicle price: ${v.currency || 'USD'} ${price.toLocaleString()}\nDown payment: ${v.currency || 'USD'} ${downPayment.toLocaleString()}\nAmount to finance: ${v.currency || 'USD'} ${app.amountFinanced.toLocaleString()} over ${termMonths} months (requested)\n\nReview it in Admin → Financing applications. No approval exists until a lender provides one.`).catch(() => {});
  return {
    ok: true, reference: ref, status: app.status, statusLabel: finStatusLabelLocal(app.status),
    vehicle: app.vehicle, downPayment, amountFinanced: app.amountFinanced, termMonths,
    message: 'Your finance application has been received. This is not a loan approval — a lender reviews every application, and you will see the status and any lender terms in your account.',
  };
});
route('GET', '/api/financing/mine', (req) => {
  const u = requireAuth(req);
  const mine = financingAllLocal().filter((a) => String(a.userId || '') === String(u.id) || String(a.customer.email || '').toLowerCase() === String(u.email || '').toLowerCase());
  return { ok: true, applications: mine.map((a) => ({ ...a, statusLabel: finStatusLabelLocal(a.status) })) };
});
route('GET', '/api/financing/:ref', (req, res, m) => {
  const u = authUser(req);
  const app = financingGetLocal(m.ref);
  if (!app) throw err(404, 'Finance application not found.');
  const staffRole = u && ['admin', 'manager', 'viewer'].includes(u.role);
  if (!staffRole && !financingIsOwnerLocal(app, u, '')) throw err(403, 'This application belongs to another customer.');
  return { ok: true, application: { ...app, statusLabel: finStatusLabelLocal(app.status) } };
});
route('POST', '/api/financing/:ref/documents', async (req, res, m, url) => {
  const app = financingGetLocal(m.ref);
  if (!app) throw err(404, 'Finance application not found.');
  if (['order_created', 'declined'].includes(app.status)) throw err(409, 'This application is closed and can no longer accept documents.');
  const u = authUser(req);
  const email = String(url.searchParams.get('email') || '').trim();
  if (!financingIsOwnerLocal(app, u, email)) throw err(403, 'Verify your email address to upload documents for this application.');
  const fileName = String(url.searchParams.get('fileName') || 'document.jpg').slice(0, 120);
  const ext = (fileName.toLowerCase().match(/\.([a-z0-9]+)$/i) || [])[1] || 'jpg';
  if (!['jpg', 'jpeg', 'png', 'webp', 'pdf'].includes(ext)) throw err(400, 'Upload a JPG, JPEG, PNG, WebP or PDF document.');
  const dir = path.join(UPLOADS, 'financing');
  fs.mkdirSync(dir, { recursive: true });
  const file = `${String(app.ref).replace(/[^A-Z0-9-]/gi, '')}-${Date.now().toString(36)}-${crypto.randomBytes(4).toString('hex')}.${ext}`;
  await readRawToFile(req, path.join(dir, file), 8 * 1024 * 1024);
  const size = fs.statSync(path.join(dir, file)).size;
  app.documents = Array.isArray(app.documents) ? app.documents : [];
  app.documents.push({ name: fileName, path: file, ext, size, uploadedAt: new Date().toISOString() });
  financingTouchLocal(app, app.customer.email, `Document uploaded: ${fileName}`);
  financingSaveLocal(app);
  logActivity(app.customer.email, 'financing_document_uploaded', `${app.ref} - ${fileName}`);
  sendMailLocal(getSetting('email_sales') || 'sales@dmmotorgroup.com', `Finance document uploaded - ${app.ref}`, `The customer uploaded a supporting document for finance application ${app.ref} (${fileName}). Review it in Admin → Financing applications.`).catch(() => {});
  return { ok: true, reference: app.ref, documents: app.documents };
});
route('POST', '/api/financing/:ref/accept', async (req, res, m) => {
  const b = await readJson(req, 16 * 1024);
  const app = financingGetLocal(m.ref);
  if (!app) throw err(404, 'Finance application not found.');
  const u = authUser(req);
  if (!financingIsOwnerLocal(app, u, String(b.email || ''))) throw err(403, 'Only the applicant can accept these terms.');
  if (app.status !== 'terms_offered' || !app.lenderTerms) throw err(409, 'There are no lender terms awaiting your acceptance yet. Your application status is: ' + finStatusLabelLocal(app.status) + '.');
  const currency = String(app.vehicle.currency || 'USD').toUpperCase();
  const account = q.get('SELECT * FROM bank_accounts WHERE active = 1 AND UPPER(currency) = ? ORDER BY id ASC LIMIT 1', currency);
  if (!account) throw err(503, 'No active receiving bank account is configured for ' + currency + ' yet. Please contact the dealership to complete your purchase.');
  const reference = genRef('DMG');
  const ins = q.run(`INSERT INTO vehicle_purchases (purchase_reference, vehicle_id, customer_id, customer_name, customer_email, vehicle_price, currency, deposit_amount, total_paid, status, payment_method, created_at, updated_at)
    VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)`, reference, app.vehicle.id, app.userId || (u ? u.id : null), app.customer.name || '', app.customer.email || '', app.vehicle.price, currency, app.downPayment, 0, 'payment_awaiting', 'financing', new Date().toISOString(), new Date().toISOString());
  const purchaseId = ins.lastInsertRowid;
  q.run(`INSERT INTO purchase_payments (purchase_id, payment_reference, amount, currency, payment_type, status, payment_method, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?,?)`,
    purchaseId, genRef('PAY'), app.downPayment, currency, 'deposit', 'pending', 'financing', new Date().toISOString(), new Date().toISOString());
  const payRow = q.get('SELECT * FROM purchase_payments WHERE purchase_id = ? ORDER BY id DESC LIMIT 1', purchaseId);
  const bankSnapshot = JSON.stringify({
    bankName: account.bankName, accountHolder: account.accountName, accountNumber: account.accountNumber,
    routingNumber: account.routing_number || '', accountType: account.accountType, currency: account.currency,
    swift: account.swift || '', iban: account.iban || '', bankAddress: account.branch || '', instructions: account.instructions || '',
  });
  q.run('UPDATE purchase_payments SET bank_snapshot = ? WHERE id = ?', bankSnapshot, payRow.id);
  orderMetaSave(reference, { financingRef: app.ref, downPayment: app.downPayment, amountFinanced: app.amountFinanced, deliveryMethod: app.customer.deliveryMethod || 'delivery_quoted', phone: app.customer.phone || '', address: app.customer.address || '', city: app.customer.city || '', state: app.customer.state || '', zip: app.customer.zip || '', country: app.customer.country || '', notes: app.customer.notes || '' });
  app.status = 'order_created'; app.orderReference = reference; app.orderId = purchaseId;
  financingTouchLocal(app, app.customer.email, 'Customer accepted lender terms; down-payment order created');
  financingSaveLocal(app);
  logActivity(app.customer.email, 'financing_terms_accepted', `${app.ref} -> order ${reference}`);
  const purchaseRow = q.get('SELECT * FROM vehicle_purchases WHERE id = ?', purchaseId);
  notifyPurchase(purchaseRow, `Vehicle reserved - down payment details ${reference}`,
    `Dear ${app.customer.name || 'customer'},\n\nThank you for accepting the lender terms. Your order ${reference} is created for the ${app.vehicle.brand} ${app.vehicle.model} ${app.vehicle.year}.\n\nThe balance of ${currency} ${Number(app.amountFinanced).toLocaleString()} is financed under the accepted lender terms. To reserve the vehicle, please transfer the down payment:\n\nAmount to transfer: ${currency} ${Number(app.downPayment).toLocaleString()}\nBank: ${account.bankName}${account.branch ? ' - ' + account.branch : ''}\nAccount name: ${account.accountName}\nAccount number: ${account.accountNumber}\n${account.iban ? 'IBAN: ' + account.iban + '\n' : ''}${account.swift ? 'SWIFT / BIC: ' + account.swift + '\n' : ''}Reference to quote: ${reference}\n\nOur accounts team verifies every transfer in the bank account by hand before confirming. Upload your receipt on the bank transfer page using reference ${reference}.\n\nKind regards,\nDM Motor Group`,
    `Finance terms accepted. Order ${reference} created — transfer your down payment quoting the reference.`);
  return {
    ok: true, reference, financingRef: app.ref, amount: app.downPayment, currency,
    account: { id: String(account.id), bankName: account.bankName, accountName: account.accountName, accountNumber: account.accountNumber, currency: account.currency, branch: account.branch || '', swift: account.swift || '', iban: account.iban || '', instructions: account.instructions || '' },
    message: 'Terms accepted. Transfer the down payment quoting your reference, then upload your receipt.',
  };
});
route('POST', '/api/financing/:ref/decline', async (req, res, m) => {
  const b = await readJson(req, 16 * 1024).catch(() => ({}));
  const app = financingGetLocal(m.ref);
  if (!app) throw err(404, 'Finance application not found.');
  const u = authUser(req);
  if (!financingIsOwnerLocal(app, u, String(b.email || ''))) throw err(403, 'Only the applicant can decline these terms.');
  if (!['terms_offered', 'submitted', 'under_review', 'documents_requested'].includes(app.status)) throw err(409, 'This application can no longer be declined online.');
  app.status = 'declined';
  financingTouchLocal(app, app.customer.email, 'Customer declined the offered terms');
  financingSaveLocal(app);
  logActivity(app.customer.email, 'financing_declined_by_customer', app.ref);
  return { ok: true, reference: app.ref, status: app.status, statusLabel: finStatusLabelLocal(app.status) };
});
route('GET', '/api/admin/financing', (req) => {
  staff(req);
  return { ok: true, applications: financingAllLocal().map((a) => ({ ...a, statusLabel: finStatusLabelLocal(a.status) })) };
});
route('PUT', '/api/admin/financing/:ref/review', async (req, res, m) => {
  csrfGuard(req);
  const u = writeStaff(req);
  const b = await readJson(req, 16 * 1024);
  const app = financingGetLocal(m.ref);
  if (!app) throw err(404, 'Finance application not found.');
  const status = String(b.status || '');
  if (!['under_review', 'documents_requested', 'declined'].includes(status)) throw err(400, 'Invalid review status. Use under_review, documents_requested or declined.');
  if (['order_created', 'accepted'].includes(app.status)) throw err(409, 'This application has already been accepted by the customer.');
  app.status = status;
  if (b.note !== undefined) app.reviewNote = String(b.note || '').slice(0, 1000);
  financingTouchLocal(app, u.email, String(b.note || ''));
  financingSaveLocal(app);
  logActivity(u.email, 'financing_review', `${app.ref} -> ${status}`);
  financingNotifyLocal(app, `Finance application update - ${app.ref}`,
    `Dear ${app.customer.name || 'customer'},\n\nYour finance application ${app.ref} for the ${app.vehicle.brand} ${app.vehicle.model} is now: ${finStatusLabelLocal(status)}.${app.reviewNote ? '\n\n' + app.reviewNote : ''}\n\nYou can follow your application in My Account. Kind regards,\nDM Motor Group`,
    `Your finance application ${app.ref} is now: ${finStatusLabelLocal(status)}.`);
  return { ok: true, application: { ...app, statusLabel: finStatusLabelLocal(app.status) } };
});
route('PUT', '/api/admin/financing/:ref/terms', async (req, res, m) => {
  csrfGuard(req);
  const u = writeStaff(req);
  const b = await readJson(req, 16 * 1024);
  const app = financingGetLocal(m.ref);
  if (!app) throw err(404, 'Finance application not found.');
  if (['order_created', 'accepted', 'declined', 'terms_offered'].includes(app.status)) throw err(409, 'Terms can only be offered once, while the application is being reviewed.');
  const lenderName = String(b.lenderName || '').trim().slice(0, 120);
  if (!lenderName) throw err(400, 'Enter the lender name exactly as it appears on the lender decision.');
  const aprPercent = Number(b.aprPercent);
  const termMonths = Math.floor(Number(b.termMonths || app.termMonths || 60));
  const monthlyPayment = Number(b.monthlyPayment);
  if (!(aprPercent >= 0 && aprPercent <= 100)) throw err(400, 'Enter the lender APR percent from the decision letter.');
  if (!(monthlyPayment > 0)) throw err(400, 'Enter the lender monthly payment from the decision letter.');
  if (!(termMonths >= 6 && termMonths <= 96)) throw err(400, 'Enter a term between 6 and 96 months.');
  app.lenderTerms = {
    lenderName, aprPercent, termMonths, monthlyPayment,
    note: String(b.note || '').trim().slice(0, 1000),
    offeredAt: new Date().toISOString(), offeredBy: u.email,
  };
  app.status = 'terms_offered';
  financingTouchLocal(app, u.email, `Lender terms offered by ${lenderName}`);
  financingSaveLocal(app);
  logActivity(u.email, 'financing_terms_offered', `${app.ref} - ${lenderName}`);
  financingNotifyLocal(app, `Lender terms offered - ${app.ref}`,
    `Dear ${app.customer.name || 'customer'},\n\nGood news: ${lenderName} has provided terms for your finance application ${app.ref} (${app.vehicle.brand} ${app.vehicle.model}).\n\nAmount financed: ${app.vehicle.currency} ${Number(app.amountFinanced).toLocaleString()}\nAPR: ${aprPercent}%\nTerm: ${termMonths} months\nMonthly payment: ${app.vehicle.currency} ${Number(monthlyPayment).toLocaleString()}${app.lenderTerms.note ? '\n\n' + app.lenderTerms.note : ''}\n\nPlease review these terms in My Account. Nothing is charged and no order is created until you accept them.\n\nKind regards,\nDM Motor Group`,
    `Lender terms for ${app.ref} are ready to review in My Account.`);
  return { ok: true, application: { ...app, statusLabel: finStatusLabelLocal(app.status) } };
});
route('GET', '/api/admin/financing/:ref/documents/:idx', (req, res, m) => {
  staff(req);
  const app = financingGetLocal(m.ref);
  if (!app) throw err(404, 'Finance application not found.');
  const doc = (app.documents || [])[+m.idx || 0];
  if (!doc || !doc.path) throw err(404, 'Document not found.');
  const filePath = path.join(UPLOADS, 'financing', path.basename(doc.path));
  if (!fs.existsSync(filePath)) throw err(404, 'The document file could not be opened.');
  res.writeHead(200, { 'content-type': doc.ext === 'pdf' ? 'application/pdf' : 'application/octet-stream', 'content-disposition': `inline; filename="${String(doc.name || 'document').replace(/"/g, '')}"`, 'x-content-type-options': 'nosniff' });
  fs.createReadStream(filePath).pipe(res);
});


/* =====================================================================
   TIKTOK AUTOMATION (local mirror of production)
   Settings + publications are JSON in the settings table; secrets are
   settings keys prefixed tiktok_ (local dev store). Same honest modes:
   inbox drafts work unaudited; direct posts are SELF_ONLY until audited.
   ===================================================================== */
const TT_SETTINGS_KEY_LOCAL = 'tiktok_settings';
const TT_PUB_PREFIX_LOCAL = 'tiktok_publication:';
const TT_MARKETS_LOCAL = ['United States', 'New York', 'Los Angeles', 'Miami', 'Houston', 'Dallas', 'Atlanta', 'Chicago', 'Washington DC', 'San Francisco', 'Las Vegas', 'United Kingdom', 'London', 'Germany', 'France', 'Switzerland', 'Netherlands', 'Belgium', 'Italy', 'Spain', 'Sweden', 'Norway', 'Singapore', 'Japan', 'South Korea', 'Saudi Arabia', 'Hong Kong', 'Australia', 'Canada'];
function ttApiBaseLocal() { return (process.env.TIKTOK_API_BASE || 'https://open.tiktokapis.com').replace(/\/+$/, ''); }
function ttSettingsLocal() {
  const def = { enabled: false, paused: false, mode: 'inbox', privacy: 'SELF_ONLY', audited: false, publish_hour: 10, publish_minute: 0, timezone: 'America/Chicago', videos_per_day: 1, frequency_days: 30, last_run_at: null, last_error: null };
  try { return { ...def, ...JSON.parse(getSetting(TT_SETTINGS_KEY_LOCAL) || '{}') }; } catch { return def; }
}
function ttSaveSettingsLocal(patch) {
  const cur = ttSettingsLocal();
  const out = { ...cur };
  if (patch.enabled !== undefined) out.enabled = !!patch.enabled;
  if (patch.paused !== undefined) out.paused = !!patch.paused;
  if (['inbox', 'direct'].includes(patch.mode)) out.mode = patch.mode;
  if (['SELF_ONLY', 'PUBLIC_TO_EVERYONE', 'MUTUAL_FOLLOW_FRIENDS'].includes(patch.privacy)) out.privacy = patch.privacy;
  if (patch.audited !== undefined) out.audited = !!patch.audited;
  if (patch.publish_hour !== undefined) out.publish_hour = Math.min(23, Math.max(0, Math.round(Number(patch.publish_hour) || 0)));
  if (patch.publish_minute !== undefined) out.publish_minute = Math.min(59, Math.max(0, Math.round(Number(patch.publish_minute) || 0)));
  if (patch.timezone !== undefined) out.timezone = String(patch.timezone || 'America/Chicago').slice(0, 64);
  if (patch.videos_per_day !== undefined) out.videos_per_day = Math.min(4, Math.max(1, Math.round(Number(patch.videos_per_day) || 1)));
  if (patch.frequency_days !== undefined) out.frequency_days = Math.max(1, Math.round(Number(patch.frequency_days) || 30));
  if (!out.audited) out.privacy = 'SELF_ONLY';
  q.run('INSERT INTO settings (key,value) VALUES (?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value', TT_SETTINGS_KEY_LOCAL, JSON.stringify(out));
  return out;
}
function ttPubsLocal() {
  return q.all('SELECT value FROM settings WHERE key LIKE ?', TT_PUB_PREFIX_LOCAL + '%')
    .map((r) => { try { return JSON.parse(r.value); } catch { return null; } }).filter(Boolean)
    .sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)));
}
function ttSavePubLocal(pub) {
  pub.updatedAt = now();
  q.run('INSERT INTO settings (key,value) VALUES (?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value', TT_PUB_PREFIX_LOCAL + String(pub.ref).toLowerCase(), JSON.stringify(pub).slice(0, 60000));
}
function ttCaptionLocal(v) {
  const name = [v.brand, v.model, v.year].filter(Boolean).join(' ');
  const price = Number(v.price) > 0 ? `${v.currency || 'USD'} ${Number(v.price).toLocaleString('en-US')}` : 'Price on request';
  const specs = [v.body_type || v.bodyType, v.fuel, v.engine].filter(Boolean).join(' · ');
  const hashtags = ['#DMMotorGroup', '#' + String(v.brand || '').replace(/[^A-Za-z0-9]/g, ''), '#' + String(v.model || '').replace(/[^A-Za-z0-9]/g, ''), '#CarsForSale', '#LuxuryCars', '#CarTok', '#USA', '#DMV'].filter(Boolean).join(' ');
  return [
    `${name} — full walkthrough by DM Motor Group 🇺🇸`,
    `${price}${specs ? ` · ${specs}` : ''}`,
    `🌐 https://dmmotorgroup.com — full details, specs, price & availability on our website (link in bio)`,
    `We welcome buyers from New York, Los Angeles, Miami, Houston, Dallas, Atlanta, Chicago, London, Germany, Singapore, Japan, Australia & Canada — international shipping arranged.`,
    hashtags,
  ].join('\n').slice(0, 2200);
}
function ttFixCaptionLocal(c) {
  const s = String(c || '');
  return s.includes('https://dmmotorgroup.com') ? s.slice(0, 2200) : `🌐 https://dmmotorgroup.com — link in bio\n${s}`.slice(0, 2200);
}
function ttRedirectLocal(req) {
  try {
    const u = new URL(req.url, 'http://x');
    if (/(^|\.)dmmotorgroup\.com$/i.test(u.hostname)) return `${u.origin}/api/tiktok/callback`;
    if (u.hostname === 'localhost' || u.hostname === '127.0.0.1') return `${u.origin}/api/tiktok/callback`;
  } catch {}
  return `${process.env.SITE_ORIGIN || 'https://dmmotorgroup.com'}/api/tiktok/callback`;
}
async function ttTokenLocal(body) {
  const r = await fetch(`${ttApiBaseLocal()}/v2/oauth/token/`, { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams(body).toString(), signal: AbortSignal.timeout(20000) }).catch(() => null);
  const j = r ? await r.json().catch(() => ({})) : {};
  if (!r || !r.ok || j.error) {
    const e = err(400, `TikTok token exchange failed: ${String(j.error_description || j.error || (r && r.status)).slice(0, 200)}`);
    e.tiktokError = String(j.error || ''); e.tiktokDescription = String(j.error_description || '');
    throw e;
  }
  return j;
}
async function ttAccessTokenLocal() {
  const refresh = getSetting('tiktok_refresh_token');
  if (!refresh) throw err(503, 'TikTok is not connected yet. Use Admin → TikTok Automation → Connect.');
  const exp = Number(getSetting('tiktok_expires_at') || 0);
  const cur = getSetting('tiktok_access_token');
  if (cur && exp > Date.now() + 5 * 60e3) return cur;
  const j = await ttTokenLocal({ client_key: getSetting('tiktok_client_key'), client_secret: getSetting('tiktok_client_secret'), grant_type: 'refresh_token', refresh_token: refresh });
  q.run('INSERT INTO settings (key,value) VALUES (?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value', 'tiktok_access_token', j.access_token);
  if (j.refresh_token) q.run('INSERT INTO settings (key,value) VALUES (?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value', 'tiktok_refresh_token', j.refresh_token);
  q.run('INSERT INTO settings (key,value) VALUES (?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value', 'tiktok_expires_at', String(Date.now() + Number(j.expires_in || 86400) * 1000));
  return j.access_token;
}
function ttEligibleLocal(freqDays = 30, limit = 100) {
  const vehicles = q.all("SELECT * FROM vehicles WHERE status = 'published' ORDER BY updated_at ASC LIMIT ?", limit);
  const cutoff = Date.now() - Math.max(1, freqDays) * 86400e3;
  const recent = new Set(ttPubsLocal().filter((p) => p.status === 'uploaded' && Date.parse(p.createdAt || 0) > cutoff).map((p) => p.vehicleId));
  return vehicles.map((v) => ({ ...v, videos: q.all("SELECT id,url,caption FROM media WHERE vehicle_id = ? AND type = 'video' ORDER BY position ASC, id ASC", v.id) }))
    .filter((v) => v.videos.length && !recent.has(v.id));
}
async function ttUploadLocal(env, vehicle, video, caption, mode, privacy) {
  const accessToken = await ttAccessTokenLocal();
  const sizeRes = await fetch(video.url, { headers: { Range: 'bytes=0-0' } }).catch(() => null);
  const m = sizeRes ? String(sizeRes.headers.get('content-range') || '').match(/\/(\d+)$/) : null;
  const sizeBytes = m ? +m[1] : 0;
  if (!sizeBytes) throw err(502, 'The video file size could not be determined, so the upload was not started.');
  const CHUNK = 10 * 1024 * 1024;
  const totalChunks = Math.max(1, Math.ceil(sizeBytes / CHUNK));
  const endpoint = mode === 'inbox' ? '/v2/post/publish/inbox/video/init/' : '/v2/post/publish/video/init/';
  const body = mode === 'inbox'
    ? { source_info: { source: 'FILE_UPLOAD', video_size: sizeBytes, chunk_size: CHUNK, total_chunk_count: totalChunks } }
    : { post_info: { title: caption, privacy_level: privacy, disable_comment: false, disable_duet: false, disable_stitch: false, video_cover_timestamp_ms: 1000 }, source_info: { source: 'FILE_UPLOAD', video_size: sizeBytes, chunk_size: CHUNK, total_chunk_count: totalChunks } };
  const r = await fetch(`${ttApiBaseLocal()}${endpoint}`, { method: 'POST', headers: { authorization: `Bearer ${accessToken}`, 'content-type': 'application/json' }, body: JSON.stringify(body) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok || !(j.data && j.data.upload_url)) throw err(502, `TikTok did not open an upload session (HTTP ${r.status}): ${String((j.error && (j.error.message || j.error.code)) || '').slice(0, 200)}`);
  for (let i = 0; i < totalChunks; i++) {
    const start = i * CHUNK, end = Math.min(start + CHUNK - 1, sizeBytes - 1);
    const chunkRes = await fetch(video.url, { headers: { Range: `bytes=${start}-${end}` } });
    if (chunkRes.status !== 206 && chunkRes.status !== 200) throw err(502, `The video file could not be fetched from storage (HTTP ${chunkRes.status}).`);
    const buf = await chunkRes.arrayBuffer();
    const put = await fetch(j.data.upload_url, { method: 'PUT', headers: { 'content-type': 'video/mp4', 'content-length': String(end - start + 1), 'content-range': `bytes ${start}-${end}/${sizeBytes}` }, body: buf });
    if (![200, 201, 204, 206].includes(put.status)) throw err(502, `TikTok chunk upload failed (HTTP ${put.status}).`);
  }
  return { publishId: j.data.publish_id || '' };
}
async function ttPublishOneLocal(vehicle, { mode, captionOverride } = {}) {
  const s = ttSettingsLocal();
  const useMode = mode === 'direct' || mode === 'inbox' ? mode : (s.mode || 'inbox');
  const video = (vehicle.videos || [])[0];
  if (!video) throw err(400, 'This vehicle has no video to publish.');
  const caption = ttFixCaptionLocal(String(captionOverride || '').trim() || ttCaptionLocal(vehicle));
  const privacy = useMode === 'direct' ? (s.audited ? (s.privacy || 'SELF_ONLY') : 'SELF_ONLY') : 'SELF_ONLY';
  const pub = { ref: 'tt' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6), vehicleId: vehicle.id, slug: vehicle.slug, mode: useMode, privacy, title: caption.slice(0, 2200), caption, status: 'publishing', publishId: '', error: null, linkVerified: caption.includes('https://dmmotorgroup.com'), createdAt: new Date().toISOString() };
  ttSavePubLocal(pub);
  try {
    const { publishId } = await ttUploadLocal(null, vehicle, video, caption, useMode, privacy);
    pub.publishId = publishId; pub.status = 'uploaded';
    ttSavePubLocal(pub);
    logActivity('system', 'tiktok_published', `#${vehicle.id} ${vehicle.brand} ${vehicle.model} mode=${useMode} publish_id=${publishId}`);
    return { ok: true, published: true, mode: useMode, publishId, ref: pub.ref, caption, linkVerified: true };
  } catch (e) {
    pub.status = 'failed'; pub.error = String((e && e.message) || e).slice(0, 500);
    ttSavePubLocal(pub);
    return { ok: false, published: false, mode: useMode, ref: pub.ref, error: pub.error };
  }
}
function ttTickDueLocal(s) {
  const tz = s.timezone || 'America/Chicago';
  const now = new Date();
  const fmt = new Intl.DateTimeFormat('en-GB', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
  const parts = Object.fromEntries(fmt.formatToParts(now).filter((p) => p.type !== 'literal').map((p) => [p.type, p.value]));
  const dateStr = `${parts.year}-${parts.month}-${parts.day}`;
  const mins = (+parts.hour) * 60 + (+parts.minute);
  return { dateStr, mins, due: mins >= (s.publish_hour || 10) * 60 + (s.publish_minute || 0) };
}
route('GET', '/api/admin/tiktok/status', (req) => {
  staff(req);
  const ck = getSetting('tiktok_client_key'), cs = getSetting('tiktok_client_secret');
  const elig = ttEligibleLocal(ttSettingsLocal().frequency_days || 30, 8);
  return {
    ok: true,
    connection: { connected: !!getSetting('tiktok_refresh_token'), displayName: getSetting('tiktok_display_name') || '', openId: getSetting('tiktok_open_id') || '', clientConfigured: !!ck, clientSecretConfigured: !!cs, clientKeyMasked: ck ? ck.slice(0, 6) + '…' + ck.slice(-6) : '', tokenExpiresAt: Number(getSetting('tiktok_expires_at') || 0) ? new Date(Number(getSetting('tiktok_expires_at'))).toISOString() : null, tokenValid: !!getSetting('tiktok_access_token') && Number(getSetting('tiktok_expires_at') || 0) > Date.now(), clientKeyLength: (ck || '').length },
    settings: ttSettingsLocal(),
    queue: elig.map((v) => ({ id: v.id, slug: v.slug, brand: v.brand, model: v.model, year: v.year, price: v.price, currency: v.currency, featured: !!v.is_featured })),
    markets: TT_MARKETS_LOCAL,
  };
});
route('GET', '/api/admin/tiktok/connect', (req) => {
  staff(req);
  const ck = getSetting('tiktok_client_key') || process.env.TIKTOK_CLIENT_KEY || '';
  const cs = getSetting('tiktok_client_secret') || process.env.TIKTOK_CLIENT_SECRET || '';
  if (!ck || !cs) throw err(503, 'TikTok is not configured yet. Add the TikTok Client Key and Client Secret in Admin → TikTok Automation (server-side only).');
  const state = crypto.randomUUID();
  q.run('INSERT INTO settings (key,value) VALUES (?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value', 'tiktok_oauth_state', state);
  const params = new URLSearchParams({ client_key: ck, scope: 'user.info.basic,video.upload,video.publish,video.list', response_type: 'code', redirect_uri: ttRedirectLocal(req), state });
  return { ok: true, url: `https://www.tiktok.com/v2/auth/authorize/?${params.toString()}` };
});
route('GET', '/api/tiktok/callback', async (req, res, _g, url) => {
  const redirect = (hash) => { res.writeHead(302, { location: '/admin#/tiktok?' + hash }); res.end(); };
  const errParam = url.searchParams.get('error');
  const code = url.searchParams.get('code') || '';
  const state = url.searchParams.get('state') || '';
  try {
    if (errParam) return redirect('error=' + encodeURIComponent(String(errParam)));
    if (!code || !state) return redirect('error=missing-code');
    if (getSetting('tiktok_oauth_state') !== state) return redirect('error=invalid-state');
    q.run("UPDATE settings SET value = '' WHERE key = 'tiktok_oauth_state'");
    const ck = getSetting('tiktok_client_key') || process.env.TIKTOK_CLIENT_KEY || '';
    const cs = getSetting('tiktok_client_secret') || process.env.TIKTOK_CLIENT_SECRET || '';
    const tokens = await ttTokenLocal({ client_key: ck, client_secret: cs, code, grant_type: 'authorization_code', redirect_uri: ttRedirectLocal(req) });
    const setS = (k, v) => q.run('INSERT INTO settings (key,value) VALUES (?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value', k, String(v));
    setS('tiktok_access_token', tokens.access_token);
    if (tokens.refresh_token) setS('tiktok_refresh_token', tokens.refresh_token);
    setS('tiktok_expires_at', String(Date.now() + Number(tokens.expires_in || 86400) * 1000));
    let displayName = '';
    try {
      const ui = await (await fetch(`${ttApiBaseLocal()}/v2/user/info/?fields=display_name,avatar_url`, { headers: { authorization: `Bearer ${tokens.access_token}` } })).json().catch(() => ({}));
      const usr = (ui.data && ui.data.user) || {};
      if (usr.open_id) setS('tiktok_open_id', usr.open_id);
      if (usr.display_name) { setS('tiktok_display_name', usr.display_name); displayName = usr.display_name; }
    } catch {}
    logActivity('system', 'tiktok_connected', `channel connected: ${displayName || 'unknown'}`);
    return redirect('connected=1&channel=' + encodeURIComponent(displayName));
  } catch (e) {
    return redirect('error=' + encodeURIComponent(String((e && e.message) || e)).slice(0, 240));
  }
});
route('POST', '/api/admin/tiktok/disconnect', (req) => {
  const u = staff(req);
  for (const k of ['tiktok_refresh_token', 'tiktok_access_token', 'tiktok_expires_at', 'tiktok_open_id', 'tiktok_display_name']) q.run('DELETE FROM settings WHERE key = ?', k);
  logActivity(u.email, 'tiktok_disconnected', 'account disconnected');
  return { ok: true };
});
route('PUT', '/api/admin/tiktok/credentials', async (req) => {
  const u = requireAuth(req, ['admin']);
  const b = await readJson(req, 16 * 1024);
  const clientKey = String(b.clientKey || '').replace(/\s+/g, '');
  const clientSecret = String(b.clientSecret || '').replace(/\s+/g, '');
  if (!clientKey && !clientSecret) throw err(400, 'Paste a Client Key and/or Client Secret first — both fields are empty.');
  const looksGoogle = (v) => /apps\.googleusercontent\.com$/i.test(v) || v.startsWith('GOCSPX-') || /^\d{10,}-[a-z0-9]+\.apps\.googleusercontent\.com$/i.test(v);
  if (clientKey && looksGoogle(clientKey)) throw err(400, 'That looks like a GOOGLE Client ID, not a TikTok Client Key. The TikTok Client Key is the short code (starts with "aw") on your TikTok app settings page.');
  if (clientSecret.startsWith('GOCSPX-')) throw err(400, 'That looks like a GOOGLE Client Secret (GOCSPX-…), not a TikTok Client Secret. Copy the secret from your TikTok app settings instead.');
  if (clientKey && !/^[A-Za-z0-9_-]{8,64}$/.test(clientKey)) throw err(400, 'Client Key format looks wrong — copy it exactly from TikTok Developer (no spaces, nothing missing at the ends).');
  if (clientSecret && clientSecret.length < 16) throw err(400, 'Client Secret looks too short — copy the full value from your TikTok app settings.');
  const setS = (k, v) => q.run('INSERT INTO settings (key,value) VALUES (?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value', k, String(v));
  if (clientKey) setS('tiktok_client_key', clientKey.slice(0, 120));
  if (clientSecret) setS('tiktok_client_secret', clientSecret.slice(0, 300));
  logActivity(u.email, 'tiktok_credentials_updated', 'TikTok client credentials updated');
  const savedKey = getSetting('tiktok_client_key') || '';
  if (clientKey && savedKey.length !== clientKey.length) throw err(500, 'The Client Key did not persist correctly — please save again.');
  return { ok: true, clientConfigured: !!savedKey, clientSecretConfigured: !!getSetting('tiktok_client_secret'), clientKeyMasked: savedKey ? savedKey.slice(0, 6) + '…' + savedKey.slice(-6) : '', clientKeyLength: savedKey.length };
});
route('PUT', '/api/admin/tiktok/settings', async (req) => {
  const u = staff(req);
  const b = await readJson(req, 64 * 1024);
  const out = ttSaveSettingsLocal(b);
  logActivity(u.email, 'tiktok_settings', `mode=${out.mode} privacy=${out.privacy} enabled=${out.enabled}`);
  return { ok: true, settings: out };
});
route('GET', '/api/admin/tiktok/history', async (req) => {
  staff(req);
  let pubs = ttPubsLocal().slice(0, 50);
  /* refresh Processing → Published/Failed from TikTok before showing */
  for (const p of pubs.filter((x) => x.mode === 'direct' && x.publishId && (x.status === 'uploaded' || x.status === 'processing')).slice(0, 10)) {
    try {
      const accessToken = await ttAccessTokenLocal();
      const r = await fetch(`${ttApiBaseLocal()}/v2/post/publish/status/fetch/`, { method: 'POST', headers: { authorization: `Bearer ${accessToken}`, 'content-type': 'application/json' }, body: JSON.stringify({ publish_id: p.publishId }) });
      const j = await r.json().catch(() => ({}));
      const st = String((j.data && j.data.status) || '').toUpperCase();
      if (st === 'PUBLISH_COMPLETE') { p.status = 'published'; if (j.data.public_video_url) p.publicUrl = j.data.public_video_url; p.error = null; ttSavePubLocal(p); }
      else if (st.startsWith('FAILED')) { p.status = 'failed'; p.error = String(j.data.fail_reason || st).slice(0, 300); ttSavePubLocal(p); }
      else if (st) { p.status = 'processing'; ttSavePubLocal(p); }
    } catch {}
  }
  pubs = ttPubsLocal().slice(0, 50);
  return pubs.map((p) => {
    const v = p.vehicleId ? q.get('SELECT id,brand,model,year,slug FROM vehicles WHERE id = ?', p.vehicleId) : null;
    return { ref: p.ref, vehicleId: p.vehicleId, vehicle: v, slug: p.slug, mode: p.mode, privacy: p.privacy, status: p.status, publishId: p.publishId || '', caption: p.caption || '', linkVerified: !!p.linkVerified, error: p.error || null, createdAt: p.createdAt, updatedAt: p.updatedAt };
  });
});
route('POST', '/api/admin/tiktok/publish-now', async (req) => {
  const u = staff(req);
  const b = await readJson(req, 64 * 1024);
  const dryRun = !!b.dryRun;
  const s = ttSettingsLocal();
  let vehicleId = +b.vehicleId || 0;
  if (!vehicleId) {
    const elig = ttEligibleLocal(s.frequency_days || 30, 1);
    if (!elig.length) return { ok: true, skipped: true, reason: 'No eligible vehicles right now.' };
    vehicleId = elig[0].id;
  }
  const v = q.get('SELECT * FROM vehicles WHERE id = ?', vehicleId);
  if (!v) throw err(404, 'Vehicle not found.');
  v.videos = q.all("SELECT id,url,caption FROM media WHERE vehicle_id = ? AND type = 'video' ORDER BY position ASC, id ASC", v.id);
  if (!v.videos.length) throw err(400, 'This vehicle has no video to publish.');
  if (dryRun) {
    const caption = ttFixCaptionLocal(ttCaptionLocal(v));
    return { ok: true, dryRun: true, vehicleId, caption, linkVerified: caption.includes('https://dmmotorgroup.com'), mode: String(b.mode || s.mode || 'inbox') };
  }
  const elig = ttEligibleLocal(s.frequency_days || 30, 200);
  const target = elig.find((x) => x.id === vehicleId);
  if (!target) throw err(409, 'This vehicle is not eligible right now (already sent recently, or not published/available).');
  const out = await ttPublishOneLocal(target, { mode: String(b.mode || '') || undefined, captionOverride: String(b.caption || '').slice(0, 2200) });
  logActivity(u.email, 'tiktok_publish_now', `#${vehicleId} → ${out.published ? out.publishId : (out.error || 'not published')}`);
  return out;
});
route('POST', '/api/admin/tiktok/test-credentials', async (req) => {
  requireAuth(req, ['admin']);
  const ck = getSetting('tiktok_client_key') || process.env.TIKTOK_CLIENT_KEY || '';
  const cs = getSetting('tiktok_client_secret') || process.env.TIKTOK_CLIENT_SECRET || '';
  if (!ck || !cs) return { ok: true, valid: false, reason: 'Client Key and Client Secret are not both saved yet.' };
  try {
    await ttTokenLocal({ client_key: ck, client_secret: cs, code: 'diagnostic-check', grant_type: 'authorization_code', redirect_uri: 'https://dmmotorgroup.com/api/tiktok/callback' });
    return { ok: true, valid: true, reason: 'TikTok accepted the key pair (a dummy code should never succeed — if you see this, re-check the app settings).' };
  } catch (e) {
    const code = String((e && e.tiktokError) || '').toLowerCase();
    const msg = String((e && (e.tiktokDescription || e.message)) || '');
    if (/client/.test(code) || (/client/i.test(msg) && !/code/i.test(code))) return { ok: true, valid: false, reason: 'TikTok rejected this Client Key/Secret pair' + (msg ? ` (${msg.slice(0, 180)})` : '') + '. Re-copy BOTH values from the SAME app in TikTok Developer (App settings), keep them in the same environment (both Sandbox or both Production), and confirm Login Kit is enabled on that app.' };
    return { ok: true, valid: true, reason: 'TikTok recognizes this key pair — it only rejected the dummy test code, exactly as expected.' + (msg ? ` (TikTok said: ${msg.slice(0, 180)})` : '') + ' If login still fails with "client_key", the app environment or Login Kit enablement on that app is the problem, not the saved values.' };
  }
});
route('GET', '/api/admin/tiktok/analytics', async (req) => {
  staff(req);
  try {
    const accessToken = await ttAccessTokenLocal();
    const r = await fetch(`${ttApiBaseLocal()}/v2/video/list/?fields=view_count,like_count,comment_count,share_count`, { method: 'POST', headers: { authorization: `Bearer ${accessToken}`, 'content-type': 'application/json' }, body: JSON.stringify({ max_count: 20 }) });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) return { ok: true, enabled: false, reason: 'TikTok analytics could not be loaded right now.', markets: TT_MARKETS_LOCAL };
    const videos = ((j.data && j.data.videos) || []).map((v) => ({ id: v.id || '', title: String(v.title || '').slice(0, 120), views: Number(v.view_count || 0), likes: Number(v.like_count || 0), comments: Number(v.comment_count || 0), shares: Number(v.share_count || 0) }));
    return { ok: true, enabled: true, videos, totals: videos.reduce((a, v) => ({ views: a.views + v.views, likes: a.likes + v.likes, comments: a.comments + v.comments, shares: a.shares + v.shares }), { views: 0, likes: 0, comments: 0, shares: 0 }), countriesNote: 'Per-country audience data requires TikTok Research API approval; totals above cover all published videos TikTok reports.', markets: TT_MARKETS_LOCAL };
  } catch (e) {
    return { ok: true, enabled: false, reason: String((e && e.message) || e).slice(0, 200), markets: TT_MARKETS_LOCAL };
  }
});
route('POST', '/api/internal/tiktok/tick', async (req, res, _g, url) => {
  const supplied = String(req.headers['x-internal-key'] || '');
  const expected = getSetting('internal_key') || process.env.INTERNAL_KEY || process.env.AI_INTERNAL_KEY || '';
  if (!expected || supplied.length !== expected.length) throw err(403, 'Forbidden.');
  let diff = 0;
  for (let i = 0; i < expected.length; i++) diff |= supplied.charCodeAt(i) ^ expected.charCodeAt(i);
  if (diff !== 0) throw err(403, 'Forbidden.');
  const force = url.searchParams.get('force') === '1';
  const s = ttSettingsLocal();
  if (!s.enabled && !force) return { ok: true, skipped: 'disabled' };
  if (s.paused && !force) return { ok: true, skipped: 'paused' };
  if (!force) {
    const { dateStr, due } = ttTickDueLocal(s);
    if (!due) return { ok: true, skipped: 'not-due-yet' };
    const todayCount = ttPubsLocal().filter((p) => String(p.createdAt || '').startsWith(dateStr) && p.status === 'uploaded').length;
    if (todayCount >= (s.videos_per_day || 1)) return { ok: true, skipped: 'daily-quota-met' };
  }
  const elig = ttEligibleLocal(s.frequency_days || 30, 1);
  if (!elig.length) return { ok: true, skipped: 'no-eligible-vehicles' };
  return ttPublishOneLocal(elig[0], {});
});

/* ==================================================================== dispatcher */
route('GET', '/api/health', () => ({ ok: true, service: 'DM Motor Group API', time: now() }));

async function handle(req, res, url) {
  const pathname = url.pathname.replace(/\/+$/, '') || url.pathname;
  for (const r of routes) {
    if (r.method !== req.method) continue;
    const m = pathname.match(r.re);
    if (!m) continue;
    try {
      csrfGuard(req);
      const out = await r.fn(req, res, m.groups || {}, url);
      if (!jsonSent(res)) json(res, 200, out === undefined ? { ok: true } : out);
    } catch (e) {
      if (!jsonSent(res)) json(res, e.status || 500, { error: e.message || 'Server error' });
      if (!e.status) console.error(e);
    }
    return;
  }
  json(res, 404, { error: 'Endpoint not found' });
}
const jsonSent = (res) => res.writableEnded;

module.exports = { handle };
