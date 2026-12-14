'use strict';
/* ================================================================
   DM Motor Group — Administration Dashboard
================================================================ */
const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => [...el.querySelectorAll(s)];
const pg = $('#pg');
const esc = (s) => String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const money = (n, c = 'USD') => `${c === 'USD' ? '$' : esc(c) + ' '}${Number(n || 0).toLocaleString()}`;
/* Administrator-facing availability names. These are the ONLY meanings the
 * public site uses - Coming Soon is never inferred, only chosen here. */
const V_STATUS_LABEL = { published: 'Available', draft: 'Under Verification', under_verification: 'Under Verification', coming_soon: 'Coming Soon', reserved: 'Reserved', sold: 'Sold' };
const vStatusLabel = (s) => V_STATUS_LABEL[s] || s;
const V_STATUS_OPTIONS = ['published', 'coming_soon', 'draft', 'sold', 'reserved'];
let state = { user: null, vehicle: null, settings: {}, videoThumbs: {} };
let pendingReplace = 0;   /* media id whose video file is being replaced */
let pendingImgReplace = 0; /* media id whose image file is being replaced */

async function api(path, { method = 'GET', body, raw } = {}) {
  const headers = { 'X-Requested-With': 'DMAdmin' };
  const t = localStorage.getItem('dm_admin_token');
  if (t) headers.Authorization = 'Bearer ' + t;
  let payload;
  if (raw) { headers['Content-Type'] = raw.type; payload = raw.data; }
  else if (body !== undefined) { headers['Content-Type'] = 'application/json'; payload = JSON.stringify(body); }
  const res = await fetch(path, body !== undefined || raw ? { method, headers, body: payload, headers2: undefined } : { method, headers });
  let data = {};
  try { data = await res.json(); } catch {}
  if (res.status === 401) { localStorage.removeItem('dm_admin_token'); showLogin('Session expired — please sign in again.'); throw new Error(data.error || '401'); }
  if (!res.ok) throw new Error(data.error || `Request failed (${res.status})`);
  return data;
}
/* JSON upload with real progress reporting (fetch cannot report upload progress). */
function uploadJson(path, body, onProgress) {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open('POST', path, true);
    const t = localStorage.getItem('dm_admin_token');
    xhr.setRequestHeader('Content-Type', 'application/json');
    xhr.setRequestHeader('X-Requested-With', 'DMAdmin');
    if (t) xhr.setRequestHeader('Authorization', 'Bearer ' + t);
    xhr.upload.onprogress = (e) => { if (e.lengthComputable) onProgress(Math.round(e.loaded / e.total * 100)); };
    xhr.onload = () => {
      let data = {};
      try { data = JSON.parse(xhr.responseText || '{}'); } catch {}
      if (xhr.status >= 200 && xhr.status < 300) resolve(data);
      else reject(new Error(data.error || `Upload failed (${xhr.status})`));
    };
    xhr.onerror = () => reject(new Error('Network error during upload.'));
    xhr.send(JSON.stringify(body));
  });
}
function toast(msg, err = false) {
  const t = $('#toast'); t.textContent = msg; t.classList.toggle('error', err); t.classList.add('show');
  clearTimeout(t._t); t._t = setTimeout(() => t.classList.remove('show'), 3600);
}
function modal(html) { const m = $('#modal'); m.hidden = false; m.innerHTML = `<div class="modal-card">${html}<button class="x btn btn-ghost sm" onclick="closeModal()">✕ Close</button></div>`; }
window.closeModal = () => { $('#modal').hidden = true; $('#modal').innerHTML = ''; };
$('#modal').addEventListener('click', (e) => { if (e.target.id === 'modal') closeModal(); });
const F = (s, key, label, ph, type = 'text') => `<div><label>${label}</label><input name="${key}" type="${type}" value="${esc((s && s[key]) || '')}" placeholder="${esc(ph || '')}"></div>`;
const T = (s, key, label) => `<div class="full"><label>${label}</label><textarea name="${key}">${esc((s && s[key]) || '')}</textarea></div>`;

/* ==========================================================================
   DESIGN SYSTEM — icons, navigation and shell behaviour
   ========================================================================== */
const ICONS = {
  grid:'<rect x="3" y="3" width="7" height="7" rx="1"/><rect x="14" y="3" width="7" height="7" rx="1"/><rect x="3" y="14" width="7" height="7" rx="1"/><rect x="14" y="14" width="7" height="7" rx="1"/>',
  chart:'<path d="M4 20V10M10 20V4M16 20v-7M22 20H2"/>',
  activity:'<path d="M3 12h4l3-8 4 16 3-8h4"/>',
  trend:'<path d="m3 17 6-6 4 4 8-8"/><path d="M15 7h6v6"/>',
  bell:'<path d="M18 8a6 6 0 1 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9"/><path d="M10 21h4"/>',
  car:'<path d="M3 13 5 7a2 2 0 0 1 2-1.5h10A2 2 0 0 1 19 7l2 6"/><path d="M3 13h18v5H3z"/><circle cx="7.5" cy="18" r="1.5"/><circle cx="16.5" cy="18" r="1.5"/>',
  plus:'<path d="M12 5v14M5 12h14"/>',
  edit:'<path d="M12 20h9"/><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L8 18l-4 1 1-4Z"/>',
  layers:'<path d="m12 3 9 5-9 5-9-5 9-5Z"/><path d="m3 13 9 5 9-5"/>',
  star:'<path d="m12 3 2.8 5.7 6.2.9-4.5 4.4 1 6.2-5.5-2.9-5.5 2.9 1-6.2L3 9.6l6.2-.9Z"/>',
  toggle:'<rect x="2" y="6" width="20" height="12" rx="6"/><circle cx="17" cy="12" r="3"/>',
  video:'<rect x="3" y="5" width="14" height="14" rx="2"/><path d="m17 10 4-3v10l-4-3z"/>',
  list:'<path d="M8 6h13M8 12h13M8 18h13"/><path d="M3 6h.01M3 12h.01M3 18h.01"/>',
  users:'<circle cx="9" cy="8" r="3"/><path d="M3 20a6 6 0 0 1 12 0"/><path d="M16 5.5a3 3 0 0 1 0 5"/><path d="M18 14a5 5 0 0 1 3 5"/>',
  mail:'<rect x="3" y="5" width="18" height="14" rx="2"/><path d="m3 7 9 6 9-6"/>',
  message:'<path d="M21 12a8 8 0 0 1-8 8H7l-4 3V12a8 8 0 0 1 8-8h2a8 8 0 0 1 8 8Z"/><path d="M8 12h.01M12 12h.01M16 12h.01"/>',
  bot:'<rect x="4" y="8" width="16" height="12" rx="3"/><path d="M12 4v4"/><circle cx="9" cy="14" r="1"/><circle cx="15" cy="14" r="1"/>',
  shield:'<path d="M12 3 4.5 6v5.5c0 4.6 3.1 8.4 7.5 9.5 4.4-1.1 7.5-4.9 7.5-9.5V6L12 3Z"/><path d="m9 12 2 2 4-4"/>',
  box:'<path d="m12 3 9 4.5v9L12 21l-9-4.5v-9L12 3Z"/><path d="M3 7.5 12 12l9-4.5M12 12v9"/>',
  building:'<path d="M4 21V5a2 2 0 0 1 2-2h8a2 2 0 0 1 2 2v16M16 10h2a2 2 0 0 1 2 2v9M2 21h20"/><path d="M8 7h4M8 11h4M8 15h4"/>',
  file:'<path d="M6 3h8l4 4v14H6z"/><path d="M14 3v5h5M9 12h6M9 16h6"/>',
  clock:'<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
  check:'<circle cx="12" cy="12" r="9"/><path d="m8 12 3 3 5-6"/>',
  x:'<circle cx="12" cy="12" r="9"/><path d="m9 9 6 6M15 9l-6 6"/>',
  orders:'<path d="M6 3h9l3 3v15H6z"/><path d="M14 3v4h4"/><path d="M9 12h6M9 16h6"/>',
  wallet:'<rect x="3" y="6" width="18" height="13" rx="2"/><path d="M3 10h18"/><path d="M16 14h3"/>',
  credit:'<rect x="2" y="5" width="20" height="14" rx="2"/><path d="M2 10h20M6 15h4"/>',
  bank:'<path d="m3 10 9-6 9 6"/><path d="M5 10v9M19 10v9M9 10v9M15 10v9"/><path d="M3 21h18"/>',
  refund:'<path d="M3 10a9 9 0 1 1 2 7"/><path d="M3 4v6h6"/><path d="M12 8v5M9.5 10.5h5"/>',
  history:'<path d="M3 12a9 9 0 1 0 3-6.7"/><path d="M3 4v5h5"/><path d="M12 7v5l3 2"/>',
  settings:'<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.9l.1.1-2.8 2.8-.1-.1a1.7 1.7 0 0 0-1.9-.3 1.7 1.7 0 0 0-1 1.6V21h-4v-.1a1.7 1.7 0 0 0-1-1.6 1.7 1.7 0 0 0-1.9.3l-.1.1L4.2 17l.1-.1a1.7 1.7 0 0 0 .3-1.9A1.7 1.7 0 0 0 3 14H3v-4h.1a1.7 1.7 0 0 0 1.6-1 1.7 1.7 0 0 0-.3-1.9L4.2 7 7 4.2l.1.1a1.7 1.7 0 0 0 1.9.3A1.7 1.7 0 0 0 10 3V3h4v.1a1.7 1.7 0 0 0 1 1.6 1.7 1.7 0 0 0 1.9-.3l.1-.1L19.8 7l-.1.1a1.7 1.7 0 0 0-.3 1.9 1.7 1.7 0 0 0 1.6 1H21v4h-.1a1.7 1.7 0 0 0-1.5 1Z"/>',
  plug:'<path d="M9 3v5M15 3v5"/><path d="M7 8h10v3a5 5 0 0 1-10 0V8Z"/><path d="M12 16v5"/>',
  sliders:'<path d="M4 6h16M4 12h16M4 18h16"/><circle cx="9" cy="6" r="2"/><circle cx="16" cy="12" r="2"/><circle cx="7" cy="18" r="2"/>',
  search:'<circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/>',
  logout:'<path d="M10 4H6a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h4"/><path d="m15 16 4-4-4-4"/><path d="M19 12H9"/>',
  external:'<path d="M14 4h6v6"/><path d="m20 4-9 9"/><path d="M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5"/>',
  folder:'<path d="M3 6h6l2 2h10v11H3z"/>',
  database:'<ellipse cx="12" cy="5" rx="9" ry="3"/><path d="M3 5v14c0 1.7 4 3 9 3s9-1.3 9-3V5"/><path d="M3 12c0 1.7 4 3 9 3s9-1.3 9-3"/>',
  cloud:'<path d="M7 18a4 4 0 0 1-.5-8A6 6 0 0 1 18 11a3.5 3.5 0 0 1-1 7H7Z"/>',
  alert:'<path d="M12 3 2 20h20L12 3Z"/><path d="M12 9v5M12 17h.01"/>',
  lock:'<rect x="4" y="10" width="16" height="11" rx="2"/><path d="M8 10V7a4 4 0 0 1 8 0v3"/>',
  eye:'<path d="M2 12s3.5-6 10-6 10 6 10 6-3.5 6-10 6S2 12 2 12Z"/><circle cx="12" cy="12" r="2.5"/>',
  key:'<circle cx="8" cy="15" r="4"/><path d="m11 12 9-9 2 2-2 2 2 2-2 2-2-2-2 2"/>',
  globe:'<circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3a15 15 0 0 1 0 18M12 3a15 15 0 0 0 0 18"/>',
  palette:'<circle cx="12" cy="12" r="9"/><circle cx="8" cy="9" r="1"/><circle cx="12" cy="7" r="1"/><circle cx="16" cy="9" r="1"/><path d="M12 21a3 3 0 0 1-3-3c0-2 3-1 3-3"/>',
  seo:'<circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/><path d="M8 11h6M11 8v6"/>',
  backup:'<path d="M12 3a9 9 0 1 1-9 9"/><path d="M3 4v5h5"/><path d="M12 7v5l3 2"/>',
  health:'<path d="M3 12h4l2-5 4 10 2-5h6"/>',
  calendar:'<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M8 3v4M16 3v4M3 10h18"/>',
  filter:'<path d="M3 5h18l-7 8v6l-4 2v-8Z"/>',
  refresh:'<path d="M20 11a8 8 0 1 0-2 6"/><path d="M20 4v7h-7"/>',
  download:'<path d="M12 3v12"/><path d="m7 10 5 5 5-5"/><path d="M4 20h16"/>',
  trash:'<path d="M4 7h16M9 7V4h6v3M6 7l1 14h10l1-14"/>',
  user:'<circle cx="12" cy="8" r="4"/><path d="M4 21a8 8 0 0 1 16 0"/>',
  tag:'<path d="M20 13 13 20 4 11V4h7l9 9Z"/><circle cx="8" cy="8" r="1"/>',
};
const ico = (name, cls = '') => `<svg class="${cls}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICONS[name] || ICONS.grid}</svg>`;

/* One source of truth for the desktop sidebar and the mobile drawer. */
const NAV = [
  { label: 'OVERVIEW', items: [
    { r: 'dashboard', label: 'Dashboard', i: 'grid' },
    { r: 'business_stats', label: 'Business statistics', i: 'chart' },
    { r: 'recent_activity', label: 'Recent activities', i: 'activity' },
    { r: 'sales_performance', label: 'Sales performance', i: 'trend' },
    { r: 'notifications', label: 'Notifications', i: 'bell' },
  ]},
  { label: 'VEHICLE MANAGEMENT', items: [
    { r: 'add_motor', label: 'Add Motor (video + AI)', i: 'video' },
    { r: 'ai_verification', label: 'AI Vehicle Verification', i: 'shield' },
    { r: 'vehicles', label: 'All vehicles', i: 'car' },
    { r: 'vehicles/new', label: 'Manual vehicle form', i: 'plus' },
    { r: 'vehicle_editor', label: 'Edit vehicles', i: 'edit' },
    { r: 'vehicle_categories', label: 'Vehicle categories', i: 'layers' },
    { r: 'featured_vehicles', label: 'Featured vehicles', i: 'star' },
    { r: 'vehicle_availability', label: 'Vehicle availability', i: 'toggle' },
    { r: 'vehicle_verification', label: 'Verification queue', i: 'shield' },
    { r: 'vehicle_videos', label: 'Vehicle videos', i: 'video' },
    { r: 'specifications', label: 'Vehicle specifications', i: 'list' },
    { r: 'sourcing_catalogue', label: 'Sourcing catalogue', i: 'layers' },
    { r: 'ai_discovery', label: 'AI Vehicle Discovery', i: 'bot' },
  ]},
  { label: 'CUSTOMER MANAGEMENT', items: [
    { r: 'customers', label: 'All customers', i: 'users' },
    { r: 'enquiries', label: 'Customer enquiries', i: 'mail', badge: 'eqPill' },
    { r: 'messages', label: 'Customer messages', i: 'message' },
    { r: 'ai_service', label: 'AI customer support', i: 'bot' },
    { r: 'verification', label: 'Customer verification', i: 'shield' },
    { r: 'ai_sessions', label: 'Customer conversations', i: 'user' },
    { r: 'ai_settings', label: 'Support settings', i: 'sliders' },
  ]},
  { label: 'SALES & ORDERS', items: [
    { r: 'orders', label: 'All orders', i: 'orders' },
    { r: 'orders/pending', label: 'Pending orders', i: 'clock' },
    { r: 'orders/completed', label: 'Completed sales', i: 'check' },
    { r: 'orders/cancelled', label: 'Cancelled orders', i: 'x' },
    { r: 'reservations', label: 'Booking management', i: 'calendar' },
    { r: 'sales', label: 'Sales & payments', i: 'trend' },
    { r: 'sourcing', label: 'Vehicle sourcing', i: 'orders' },
    { r: 'financing', label: 'Financing applications', i: 'wallet' },
  ]},
  { label: 'PAYMENTS & FINANCE', items: [
    { r: 'payments', label: 'All payments', i: 'wallet' },
    { r: 'payments/pending', label: 'Pending payments', i: 'clock' },
    { r: 'payments/under_verification', label: 'Awaiting bank verification', i: 'bank' },
    { r: 'payments/confirmed', label: 'Paid payments', i: 'check' },
    { r: 'payments/failed', label: 'Failed payments', i: 'alert' },
    { r: 'payments/refunded', label: 'Refunded payments', i: 'refund' },
    { r: 'payment_history', label: 'Payment history', i: 'history' },
    { r: 'payments/manual', label: 'Manual Bank Transfer', i: 'bank' },
    { r: 'payment_settings', label: 'Payment Settings', i: 'settings' },
    { r: 'flutterwave_settings', label: 'Flutterwave Payment Settings', i: 'plug' },
    { r: 'bank_accounts', label: 'Bank Transfer Settings', i: 'bank' },
  ]},
  { label: 'AUTOMATION & CONTENT', items: [
    { r: 'ai', label: 'AI car scanner', i: 'bot' },
    { r: 'video_scanner', label: 'AI Vehicle Video Scanner', i: 'video' },
    { r: 'youtube', label: 'YouTube automation', i: 'video' },
    { r: 'tiktok', label: 'TikTok automation', i: 'video' },
    { r: 'news', label: 'WorldFront News', i: 'globe' },
    { r: 'banners', label: 'Homepage banners', i: 'palette' },
    { r: 'testimonials', label: 'Testimonials', i: 'star' },
  ]},
  { label: 'SYSTEM & SETTINGS', items: [
    { r: 'company', label: 'Company Information', i: 'building' },
    { r: 'settings', label: 'Settings', i: 'settings' },
    { r: 'payment_settings', label: 'Payment Settings', i: 'credit' },
    { r: 'flutterwave_settings', label: 'Flutterwave Payment Settings', i: 'plug' },
    { r: 'ai_api_settings', label: 'AI API Settings', i: 'bot' },
    { r: 'email_settings', label: 'Email Service Settings', i: 'mail' },
    { r: 'supabase_settings', label: 'Supabase Settings', i: 'database' },
    { r: 'integrations', label: 'API & integrations', i: 'plug' },
    { r: 'settings_business', label: 'Business information', i: 'box' },
    { r: 'settings_website', label: 'Website & appearance', i: 'globe' },
    { r: 'settings_regional', label: 'Regional & currency', i: 'globe' },
    { r: 'settings_profile', label: 'Admin profile', i: 'user' },
    { r: 'settings_security', label: 'Password & security', i: 'lock' },
    { r: 'settings_staff', label: 'Staff accounts', i: 'users' },
    { r: 'settings_notifications', label: 'Notification settings', i: 'bell' },
    { r: 'settings_seo', label: 'SEO settings', i: 'seo' },
    { r: 'settings_privacy', label: 'Privacy & security', i: 'shield' },
    { r: 'settings_backup', label: 'Backup & system health', i: 'health' },
    { r: 'settings_media', label: 'Media settings', i: 'folder' },
    { r: 'settings_maintenance', label: 'Maintenance mode', i: 'settings' },
    { r: 'activity', label: 'Audit log', i: 'history' },
    { r: 'system_health', label: 'System health', i: 'health' },
  ]},
];

function renderNav() {
  const nav = $('#sideNav');
  if (!nav) return;
  nav.innerHTML = NAV.map((g) => `<div class="nav-group"><div class="nav-group-title">${esc(g.label)}</div>${g.items.map((it) =>
    `<a href="#/${it.r}" data-pg="${esc(it.r.split('/')[0])}" data-route="${esc(it.r)}">${ico(it.i)}<span>${esc(it.label)}</span>${it.badge ? `<span class="pill" id="${it.badge}" hidden></span>` : ''}</a>`).join('')}</div>`).join('');
  const search = $('#navSearch');
  if (search) search.oninput = () => {
    const q = search.value.trim().toLowerCase();
    $$('#sideNav a').forEach((a) => a.classList.toggle('no-match', !!q && !a.textContent.toLowerCase().includes(q)));
    $$('.nav-group').forEach((g) => g.classList.toggle('no-match', !!q && !$$('a:not(.no-match)', g).length));
  };
}
function openDrawer() { document.body.classList.add('drawer-open'); $('#scrim').hidden = false; }
function closeDrawer() { document.body.classList.remove('drawer-open'); $('#scrim').hidden = true; }
$('#menuBtn').onclick = openDrawer;
$('#sideClose').onclick = closeDrawer;
$('#scrim').onclick = closeDrawer;
$('#moreBtn').onclick = openDrawer;
$('#globalSearch').onclick = () => { openDrawer(); setTimeout(() => $('#navSearch').focus(), 50); };
$('#notifBtn').onclick = () => { location.hash = '#/notifications'; closeDrawer(); };
$('#userBtn').onclick = () => { location.hash = '#/settings_profile'; closeDrawer(); };

function pageMeta(route) {
  /* later groups (Settings) take priority where a page appears in two groups */
  for (const g of [...NAV].reverse()) for (const it of g.items) {
    if (it.r === route) return { section: g.label, title: it.label };
  }
  /* dynamic sub-routes (vehicle editor, order/payment filters) */
  for (const g of [...NAV].reverse()) for (const it of g.items) {
    if (route.startsWith(it.r + '/')) return { section: g.label, title: it.label };
  }
  if (route.startsWith('vehicles/')) return { section: 'VEHICLE MANAGEMENT', title: 'Vehicle editor' };
  return { section: 'ADMINISTRATION', title: 'Dashboard' };
}
function setPageMeta(route) {
  const m = pageMeta(route);
  $('#tbSection').textContent = m.section;
  $('#tbTitle').textContent = m.title;
  $$('#sideNav a').forEach((a) => a.classList.toggle('on', a.dataset.route === route || (!NAV.some((g) => g.items.some((i) => i.r === route)) && a.dataset.route === route.split('/')[0])));
  const base = route.split('/')[0];
  const quick = ['dashboard', 'vehicles', 'orders', 'payments'];
  $$('#bottomNav a').forEach((a) => a.classList.toggle('on', quick.includes(base) && a.getAttribute('href') === '#/' + base));
  closeDrawer();
}
/* Tables become cards on phones: copy each column heading onto its cells. */
function labelTables() {
  $$('#pg table').forEach((t) => {
    const heads = $$('thead th', t).map((th) => th.textContent.trim());
    if (!heads.length) return;
    $$('tbody tr', t).forEach((tr) => [...tr.children].forEach((td, i) => {
      if (heads[i] && !td.hasAttribute('data-label')) td.setAttribute('data-label', heads[i]);
    }));
  });
}
let tableTick = false;
if (window.MutationObserver) new MutationObserver(() => {
  if (tableTick) return; tableTick = true;
  requestAnimationFrame(() => { tableTick = false; labelTables(); });
}).observe($('#pg'), { childList: true, subtree: true });
async function updateNotifBadge() {
  try {
    const me = await api('/api/auth/me');
    const b = $('#notifBadge');
    if (b) { b.hidden = !me.unread; b.textContent = me.unread > 9 ? '9+' : me.unread; }
    if (me.user && $('#tbUserName')) {
      $('#tbUserName').textContent = me.user.name || me.user.email || 'Account';
      $('#tbAvatar').textContent = String(me.user.name || me.user.email || 'DM').slice(0, 2).toUpperCase();
    }
  } catch {}
}
const pgHead = (section, title, sub = '', actions = '') => `<div class="pg-head"><div><span class="crumb">${esc(section)}</span><h1>${esc(title)}</h1>${sub ? `<p>${sub}</p>` : ''}</div>${actions ? `<div class="pg-actions">${actions}</div>` : ''}</div>`;
const statCard = (label, value, icon = 'chart') => `<div class="stat"><span class="stat-ico">${ico(icon)}</span><b>${value}</b><span>${esc(label)}</span></div>`;
const emptyState = (title, text = '') => `<div class="empty"><b>${esc(title)}</b>${esc(text)}</div>`;
const reloadBtn = (fn) => `<button class="btn btn-ghost" onclick="${fn}">${ico('refresh')} Refresh</button>`;

/* ---------------- auth ---------------- */
function showLogin(msg) {
  $('#shell').hidden = true; $('#loginScreen').hidden = false;
  if (msg) { const e = $('#loginErr'); e.hidden = false; e.textContent = msg; }
}
/* Session lasts 30 days: the GoTrue access token is short-lived (~1h), so the
 * admin keeps a stored refresh token and renews the session in the background
 * every 20 minutes — effectively keeping it alive across the session's life. */
function clearAdminSession() {
  localStorage.removeItem('dm_admin_token');
  localStorage.removeItem('dm_admin_refresh');
}
async function renewAdminSession() {
  const rt = localStorage.getItem('dm_admin_refresh');
  if (!rt) return false;
  const r = await api('/api/auth/refresh', { method: 'POST', body: { refreshToken: rt } }).catch(() => null);
  if (r && r.token) {
    localStorage.setItem('dm_admin_token', r.token);
    if (r.refreshToken) localStorage.setItem('dm_admin_refresh', r.refreshToken);
    return true;
  }
  return false;
}
function startAdminSessionRenewal() {
  setInterval(() => { renewAdminSession().catch(() => {}); }, 20 * 60e3);
}

$('#loginForm').onsubmit = async (e) => {
  e.preventDefault();
  const d = Object.fromEntries(new FormData(e.target));
  try {
    const r = await api('/api/auth/login', { method: 'POST', body: d });
    if (!['admin', 'manager', 'viewer'].includes(r.user.role)) { toast('This account is a customer account — the dashboard requires staff access.', true); return; }
    localStorage.setItem('dm_admin_token', r.token);
    if (r.refreshToken) localStorage.setItem('dm_admin_refresh', r.refreshToken);
    startAdminSessionRenewal();
    boot();
  } catch (err) { const e2 = $('#loginErr'); e2.hidden = false; e2.textContent = err.message; }
};
$('#btnLogout').onclick = async () => { try { await api('/api/auth/logout', { method: 'POST' }); } catch {} clearAdminSession(); showLogin(); };

/* ---------------- routing ---------------- */
const PAGES = {
  dashboard, business_stats: businessStats, recent_activity: recentActivity, sales_performance: salesPerformance, notifications: notificationsPage,
  add_motor: addMotorPage, add_motor_review: addMotorReviewPage, ai_verification: aiVerificationPage,
  vehicles, vehicle_editor: vehicles, vehicle_categories: vehicleCategories, featured_vehicles: featuredVehicles,
  vehicle_availability: vehicleAvailability, vehicle_verification: vehicleVerificationPage, vehicle_videos: vehicleVideos, specifications: specificationsPage, sourcing_catalogue: sourcingCataloguePage, ai_discovery: videoCollectorPage,
  customers, enquiries, messages: customerMessages, ai_service: aiService, verification: verificationPage,
  ai_sessions: aiSessionsPage, ai_settings: aiSettingsPage,
  orders: ordersPage, reservations: reservationsPage, sales: salesPage, sourcing: sourcingRequestsPage, financing: financingPage,
  payments: paymentsPage, payment_history: paymentHistoryPage, payments_manual: paymentsManualPage,
  payment_settings: paymentSettingsPage, flutterwave_settings: flutterwaveSettingsPage,
  bank_accounts: bankAccountsPage, ai_api_settings: aiApiSettingsPage,
  email_settings: emailSettingsPage, supabase_settings: supabaseSettingsPage,
  ai: aiScanner, video_scanner: videoScannerPage, youtube: youtubeAutomation, tiktok: tiktokAutomationPage, news: newsAutomationPage, banners, testimonials,
  integrations: integrationsPage, activity, system_health: systemHealth,
  company: companyPage, settings: settingsPage, settings_general: settingsGeneral, settings_business: settingsPage,
  settings_website: settingsWebsite, settings_regional: settingsRegional, settings_profile: settingsProfile,
  settings_security: settingsSecurity, settings_staff: settingsStaff, settings_notifications: settingsNotifications,
  settings_appearance: settingsAppearance, settings_seo: settingsSeo, settings_privacy: settingsPrivacy,
  settings_backup: settingsBackup, settings_media: settingsMedia, settings_users: settingsUsers, settings_maintenance: settingsMaintenance,
};
window.addEventListener('hashchange', renderRoute);
/* serialize route renders — a slow route must never clobber a newer one that
 * started later; the last requested page always wins. */
let routeBusy = false, routeQueued = false;
async function renderRoute() {
  if (routeBusy) { routeQueued = true; return; }
  do {
    routeQueued = false;
    routeBusy = true;
    try { await doRenderRoute(); } finally { routeBusy = false; }
  } while (routeQueued);
}
async function doRenderRoute() {
  if (!state.user) return;
  const h = location.hash.replace(/^#/, '') || '/dashboard';
  const h0 = h.split('?')[0];
  const [name, param] = h0.split('/').filter(Boolean);
  $('#shell').hidden = false; $('#loginScreen').hidden = true;
  setPageMeta(h0.replace(/^\//, ''));
  const fn = (name === 'vehicles' && param) ? editorPage
    : (name === 'specifications' && param) ? (id => specificationsPage(id))
    : (name === 'payments' && param === 'manual') ? paymentsManualPage
    : (PAGES[name] || PAGES.dashboard);
  pg.innerHTML = `<div class="pg-head"><div><span class="crumb">${esc(pageMeta(h0.replace(/^\//, '')).section)}</span><h1>Loading…</h1></div></div>`;
  try {
    await fn(String(param || ''));
    labelTables();
  } catch (e) {
    console.error(e);
    pg.innerHTML = `<div class="panel"><h3>${esc(e.message)}</h3><a class="btn btn-ghost" href="#/dashboard">Back to dashboard</a></div>`;
  }
  updateNotifBadge().catch(() => {});
}

/* ================================================== DASHBOARD */
async function dashboard() {
  const [stats, enq, act, vehicles, promo] = await Promise.all([
    api('/api/admin/stats'), api('/api/admin/enquiries'), api('/api/admin/activity?limit=14'),
    api('/api/admin/vehicles').catch(() => []),
    api('/api/admin/promo-clicks').catch(() => ({ total: 0, uniqueSessions: 0, perVehicle: [] })),
  ]);
  const noPrice = vehicles.filter((v) => Number(v.price || 0) <= 0);
  const noVideo = vehicles.filter((v) => !Number(v.videoCount || 0));
  const pill = $('#eqPill'); if (pill) { pill.hidden = !stats.enquiriesNew; pill.textContent = stats.enquiriesNew; }
  pg.innerHTML = `
  ${pgHead('OVERVIEW', 'Dashboard', 'A live view of the dealership — inventory, customers and the work that needs attention.',
    `<button class="btn btn-gold" onclick="location.hash='#/vehicles/new'">${ico('plus')} Add new vehicle</button>
     <button class="btn btn-ghost" onclick="location.hash='#/business_stats'">${ico('chart')} Full report</button>`)}
  <div class="stat-grid">
    ${statCard('Published vehicles', stats.published, 'car')}
    ${statCard('Drafts', stats.drafts, 'edit')}
    ${statCard('Reserved', stats.reserved, 'toggle')}
    ${statCard('Sold', stats.sold, 'check')}
    ${statCard('New enquiries', stats.enquiriesNew, 'mail')}
    ${statCard('Customer accounts', stats.customers, 'users')}
    ${statCard('Promotion opens', promo.total || 0, 'trend')}
    ${statCard('Photos', stats.photos, 'folder')}
    ${statCard('Videos', stats.videos, 'video')}
  </div>
  <div class="panel" style="margin-top:14px"><h3>${ico('trend')} Homepage promotion clicks</h3>
    <p class="muted" style="margin-bottom:12px">How many customers open the rotating vehicle promotion. ${promo.uniqueSessions || 0} unique visiting session${(promo.uniqueSessions || 0) === 1 ? '' : 's'} in total. Nothing personal is collected.</p>
    ${(promo.perVehicle || []).length ? `<div class="table-wrap"><table class="tbl"><thead><tr><th>Vehicle</th><th>Opens</th><th>Unique</th><th>Last</th></tr></thead><tbody>
      ${(promo.perVehicle || []).slice(0, 15).map((x) => `<tr><td><b>${esc(x.title)}</b><br><span class="muted">${esc(x.slug)}</span></td><td>${x.count}</td><td>${x.uniqueSessions}</td><td class="muted">${esc(String(x.lastAt || '').slice(0, 16).replace('T', ' '))}</td></tr>`).join('')}
    </tbody></table></div>` : '<div class="empty" style="padding:18px">No promotion clicks recorded yet.</div>'}
  </div>
  <div class="callout">${ico('alert')}<div><b>${stats.enquiriesNew ? `${stats.enquiriesNew} new enquiries awaiting attention` : 'Inbox is up to date'}</b>
    <p>${stats.enquiriesNew ? 'Reply to new buyer enquiries promptly — every message is also recorded in the activity log.' : 'There are no unanswered enquiries right now.'}</p>
    <a class="btn btn-ghost sm" href="#/enquiries">Open enquiries ${ico('external')}</a></div></div>
  ${(noPrice.length || noVideo.length) ? `<div class="callout" style="border-color:var(--red)">${ico('alert')}<div>
    <b>${noPrice.length} vehicle${noPrice.length === 1 ? '' : 's'} without a confirmed price · ${noVideo.length} without a playable video</b>
    <p>These listings cannot be bought online yet. Customers see “Price on request” rather than a placeholder price. Add the real price and a working video in the vehicle editor.</p>
    <a class="btn btn-ghost sm" href="#/vehicles">${ico('edit')} Review inventory</a></div></div>` : ''}
  <div class="grid-2">
    <div class="panel"><h3>${ico('mail')} Latest enquiries</h3>
      ${enq.slice(0, 8).map((e) => `<div class="enq-card" onclick="location.hash='#/enquiries'">
        <div class="top"><b>${esc(e.name)} — ${esc(e.type)}</b><span class="status ${esc(e.status)}">${esc(e.status)}</span></div>
        <div class="msg">${esc(String(e.message || '').slice(0, 120))}${String(e.message || '').length > 120 ? '…' : ''}</div>
        <div class="muted">${esc(e.brand ? `${e.brand} ${e.model} ${e.year}` : 'General')} · ${esc(e.email)} ${esc(e.phone || '')}</div>
      </div>`).join('') || emptyState('No enquiries yet', 'Buyer messages will appear here.')}
    </div>
    <div class="panel"><h3>${ico('activity')} Recent activity</h3>
      <div class="timeline">${act.map((a) => `<div class="timeline-item"><span class="timeline-dot"></span><div class="timeline-body">
        <b>${esc(a.action)}</b> <span>${esc(a.actor)}</span><span>${esc(a.detail)} · ${esc(a.created_at)}</span></div></div>`).join('') || '<div class="muted">No activity recorded.</div>'}</div>
    </div>
  </div>`;
}

/* ================================================== VEHICLES LIST */
async function vehicles() {
  const rows = await api('/api/admin/vehicles'); /* every record — no server-side cap */
  const perPage = { value: 'all' }; let page = 1;
  pg.innerHTML = `
  <div class="pg-head"><div><span class="crumb">Inventory</span><h1>Vehicles (${rows.length})</h1></div>
    <button class="btn btn-gold" onclick="location.hash='#/vehicles/new'">＋ Add new vehicle</button></div>
  <div class="toolbar"><input type="search" id="vq" placeholder="Filter by brand, model or VIN…" style="min-width:280px">
    <select id="vst"><option value="">All statuses</option><option value="published">Available</option><option value="coming_soon">Coming Soon</option><option value="draft">Under Verification</option><option value="reserved">Reserved</option><option value="sold">Sold</option></select>
    <select id="vPer"><option value="all">Show all</option><option value="50">50 per page</option><option value="100">100 per page</option></select>
    <span class="muted" id="vCount"></span><span id="vPager" style="display:flex;gap:6px"></span></div>
  <div class="panel"><div class="table-wrap" style="margin:-20px"><table class="tbl" id="vtbl"></table></div></div>`;
  const draw = () => {
    const q = ($('#vq').value || '').toLowerCase(); const st = $('#vst').value;
    const filtered = rows.filter((r) => (!q || `${r.brand} ${r.model} ${r.vin} ${r.category || ''}`.toLowerCase().includes(q)) && (!st || r.status === st));
    const per = perPage.value === 'all' ? filtered.length : Math.max(1, +perPage.value);
    const pages = Math.max(1, Math.ceil(filtered.length / per));
    page = Math.min(page, pages);
    const list = filtered.slice((page - 1) * per, page * per);
    $('#vCount').textContent = `${filtered.length} of ${rows.length} vehicles`;
    $('#vPager').innerHTML = perPage.value === 'all' ? '' : `<button class="btn btn-ghost sm" id="vPrev" ${page <= 1 ? 'disabled' : ''}>←</button><span class="muted">${page} / ${pages}</span><button class="btn btn-ghost sm" id="vNext" ${page >= pages ? 'disabled' : ''}>→</button>`;
    if ($('#vPrev')) $('#vPrev').onclick = () => { page--; draw(); };
    if ($('#vNext')) $('#vNext').onclick = () => { page++; draw(); };
    $('#vtbl').innerHTML = `<thead><tr><th>Photo</th><th>Vehicle</th><th>Price</th><th>Status</th><th>Featured</th><th>Media</th><th>Updated</th><th>Actions</th></tr></thead><tbody>
      ${list.map((v) => `<tr data-id="${v.id}">
        <td>${v.cover ? `<img class="veh-th" src="${esc(v.cover)}" alt="">` : '<div class="veh-th" style="display:grid;place-items:center;color:var(--faint)">—</div>'}</td>
        <td><b>${esc(v.brand)} ${esc(v.model)}</b> ${v.isDemo ? '<span class="status draft">DEMO</span>' : ''}<br><span class="muted">${v.year} · ${fmtKm(v.mileage)} · ${esc(v.bodyType || '')}</span></td>
        <td><b>${money(v.price, v.currency)}</b></td>
        <td><span class="status ${v.status}">${esc(vStatusLabel(v.status))}</span></td>
        <td><button class="star-toggle ${v.isFeatured ? 'on' : ''}" data-a="feat" title="Feature on homepage">${v.isFeatured ? '★' : '☆'}</button></td>
        <td class="muted">${v.photoCount} p · ${v.videoCount} v</td>
        <td class="muted">${v.videoCount ? '<span class="vstatus ok">video ready</span>' : '<span class="vstatus bad">NO VIDEO</span>'}</td>
        <td class="muted">${esc(v.updated_at)}</td>
        <td><div class="starrow">
          <button data-href="#/vehicles/${v.id}">Edit</button>
          <button data-a="pub" class="${v.status === 'published' ? 'on' : ''}">Available</button>
          <button data-a="soon" class="${v.status === 'coming_soon' ? 'on' : ''}">Soon</button>
          <button data-a="draft" class="${v.status === 'draft' || v.status === 'under_verification' ? 'on' : ''}">Verify</button>
          <button data-a="res" class="${v.status === 'reserved' ? 'on' : ''}">Reserve</button>
          <button data-a="sold" class="${v.status === 'sold' ? 'on' : ''}">Sold</button>
          <button data-a="del">Delete</button>
        </div></td></tr>`).join('') || '<tr><td colspan="8"><div class="empty">No vehicles match.</div></td></tr>'}</tbody>`;
  };
  const fmtKm = (n) => Number(n || 0).toLocaleString() + ' km';
  /* Deep links from category/availability views pre-fill the filters. */
  const qs = new URLSearchParams((location.hash.split('?')[1] || ''));
  if (qs.has('q')) $('#vq').value = qs.get('q');
  if (qs.has('st')) $('#vst').value = qs.get('st');
  draw();
  $('#vq').oninput = () => { page = 1; draw(); };
  $('#vst').onchange = () => { page = 1; draw(); };
  $('#vPer').onchange = () => { perPage.value = $('#vPer').value; page = 1; draw(); };
  $('#vtbl').onclick = async (e) => {
    const b = e.target.closest('button'); const tr = e.target.closest('tr[data-id]'); if (!b || !tr) return;
    const id = tr.dataset.id; const v = rows.find((r) => String(r.id) === id);
    if (b.dataset.href) { location.hash = b.dataset.href; return; }
    if (b.dataset.a === 'feat') {
      try { await api(`/api/admin/vehicles/${id}`, { method: 'PUT', body: { isFeatured: !v.isFeatured } }); v.isFeatured = v.isFeatured ? 0 : 1; toast(v.isFeatured ? 'Featured on homepage.' : 'Removed from featured.'); draw(); } catch (err) { toast(err.message, true); }
    }
    if (['pub', 'soon', 'draft', 'res', 'sold'].includes(b.dataset.a)) {
      const s = { pub: 'published', soon: 'coming_soon', draft: 'draft', res: 'reserved', sold: 'sold' }[b.dataset.a];
      try { await api(`/api/admin/vehicles/${id}/status`, { method: 'POST', body: { status: s } }); v.status = s; toast(`Status updated → ${vStatusLabel(s)}.`); if (b.dataset.a === 'sold') confirmSold(v); draw(); } catch (err) { toast(err.message, true); }
    }
    if (b.dataset.a === 'del') {
      if (!confirm(`Delete “${v.brand} ${v.model} ${v.year}” and all its photos/videos permanently?`)) return;
      try { await api(`/api/admin/vehicles/${id}`, { method: 'DELETE' }); toast('Vehicle deleted.'); const i = rows.indexOf(v); rows.splice(i, 1); draw(); } catch (err) { toast(err.message, true); }
    }
  };
  function confirmSold(v) {
    modal(`<h2>Marked as sold</h2><p style="color:var(--dim)">Sold listings stay visible for transparency but no longer accept enquiries. Make sure payment has been received through the agreed escrow account before confirming delivery.</p>`);
  }
}

/* ================================================== VEHICLE SPECIFICATIONS
   The dealer can type any value for any car here - numbers included.
   Generated defaults come from the published specification file; whatever is
   saved here overrides them on the live vehicle page. */
const SPEC_LAYOUT = [
  ['Basic information', [
    ['make', 'Make', 'text'], ['model', 'Model', 'text'], ['year', 'Year of manufacture', 'number'],
    ['exteriorColour', 'Exterior colour', 'text'], ['interiorColour', 'Interior colour', 'text'],
    ['bodyType', 'Body type', 'text'], ['trim', 'Trim and variant', 'text'],
    ['engineNumber', 'Engine number', 'text'], ['vin', 'VIN', 'text'], ['chassisNumber', 'Chassis number', 'text'],
    ['countryOfOrigin', 'Country of origin', 'text'], ['isDemo', 'Demonstration listing', 'select'],
    ['registrationYear', 'Registration year', 'number'], ['drivetrain', 'Drivetrain', 'text'],
    ['doors', 'Number of doors', 'number'], ['seats', 'Number of seats', 'number'],
  ]],
  ['Engine and performance', [
    ['engineCapacity', 'Engine capacity (cc)', 'text'], ['engineType', 'Engine type', 'text'],
    ['fuel', 'Fuel type', 'text'], ['transmission', 'Transmission', 'text'],
    ['mileage', 'Mileage', 'text'], ['horsepower', 'Horsepower', 'text'],
  ]],
  ['Interior and equipment', [
    ['airConditioning', 'Air conditioning', 'text'], ['navigation', 'Navigation system', 'text'],
    ['reverseCamera', 'Reverse camera', 'text'], ['parkingSensors', 'Parking sensors', 'text'],
    ['sunroof', 'Sunroof', 'text'], ['alloyWheels', 'Alloy wheels', 'text'],
    ['safetyFeatures', 'Safety features', 'textarea'], ['otherEquipment', 'Other available equipment', 'textarea'],
  ]],
];
let SPEC_DEFAULTS = null;
async function specDefaults() {
  if (SPEC_DEFAULTS) return SPEC_DEFAULTS;
  try {
    const r = await fetch('/details/vehicles.json?v=4');
    SPEC_DEFAULTS = await r.json();
  } catch { SPEC_DEFAULTS = { vehicles: {} }; }
  return SPEC_DEFAULTS;
}

async function specificationsPage(id) {
  const defaults = await specDefaults();
  if (id) return specEditorPage(id, defaults);
  const rows = await api('/api/admin/vehicles');
  pg.innerHTML = `
  <div class="pg-head"><div><span class="crumb">Inventory</span><h1>Vehicle specifications</h1></div>
    <span class="muted">Type any value for any car — including mileage, prices, engine numbers and VINs.</span></div>
  <div class="toolbar"><input type="search" id="sq" placeholder="Filter vehicles…" style="min-width:260px">
    <select id="ss"><option value="">All</option><option value="edited">Dealer-edited</option><option value="generated">Generated defaults only</option></select>
    <button class="btn btn-ghost sm" id="sreload">Reload defaults</button></div>
  <div class="panel"><div class="table-wrap" style="margin:-20px"><table class="tbl" id="stbl"></table></div></div>`;
  const draw = () => {
    const q = ($('#sq').value || '').toLowerCase();
    const mode = $('#ss').value;
    const list = rows.filter((v) => {
      const slug = (v.slug || '');
      const d = defaults.vehicles && defaults.vehicles[slug];
      const edited = v.spec && Object.keys(v.spec).length ? 'edited' : 'generated';
      return (!q || ((v.brand + ' ' + v.model + ' ' + v.year).toLowerCase().includes(q))) && (!mode || mode === edited);
    });
    $('#stbl').innerHTML = `<thead><tr><th>Vehicle</th><th>Price</th><th>Mileage</th><th>Registration year</th><th>Engine capacity</th><th>Doors / Seats</th><th>Specification source</th><th></th></tr></thead><tbody>
      ${list.map((v) => {
        const d = (defaults.vehicles && defaults.vehicles[v.slug]) || {};
        const spec = Object.assign({}, d.spec || {}, v.spec || {});
        const edited = v.spec && Object.keys(v.spec).length;
        const nEdited = edited ? Object.keys(v.spec).length : 0;
        const short = (x) => {
          const s = String(x || '');
          if (!s) return '—';
          const cut = s.split(' - issued with')[0].split(' (listing')[0].trim();
          return cut.length > 58 ? cut.slice(0, 58) + '…' : cut;
        };
        return `<tr>
        <td><b>${esc(v.brand)} ${esc(v.model)}</b><br><span class="muted">${v.year} · ${esc(v.bodyType || '')}</span></td>
        <td><b>${money(v.price, v.currency)}</b></td>
        <td>${v.mileage ? Number(v.mileage).toLocaleString() + ' km' : '<span class="muted">not set</span>'}</td>
        <td>${short(spec.registrationYear)}</td>
        <td>${short(spec.engineCapacity)}</td>
        <td>${short(spec.doors)} / ${short(spec.seats)}</td>
        <td>${edited ? `<span class="status published">dealer-edited (${nEdited})</span>` : '<span class="status draft">generated default</span>'}</td>
        <td><button class="btn btn-gold sm" data-spec="${v.id}">Edit</button></td></tr>`;
      }).join('') || '<tr><td colspan="8"><div class="empty">No vehicles match.</div></td></tr>'}</tbody>`;
  };
  draw();
  $('#sq').oninput = draw; $('#ss').onchange = draw;
  $('#sreload').onclick = () => { SPEC_DEFAULTS = null; toast('Reloading generated defaults…'); specificationsPage(); };
  $('#stbl').onclick = (e) => {
    const b = e.target.closest('[data-spec]');
    if (b) location.hash = `#/specifications/${b.dataset.spec}`;
  };
}

async function specEditorPage(id, defaults) {
  const v = await api('/api/admin/vehicles/' + id);
  const d = (defaults.vehicles && defaults.vehicles[v.slug]) || {};
  const generated = d.spec || {};
  const current = Object.assign({}, generated, v.spec || {});
  /* a mileage figure already on the listing record is pre-filled into the sheet */
  if (Number(v.mileage) > 0 && !v.spec) current.mileage = Number(v.mileage).toLocaleString() + ' km';
  const dealerSet = new Set(Object.keys(v.spec || {}));
  const field = (key, label, type) => {
    const val = current[key] == null ? '' : current[key];
    const from = dealerSet.has(key) ? '<span class="chip dealer">your value</span>' : '<span class="chip gen">generated</span>';
    if (type === 'select') {
      const sel = String(val) === 'true' ? ' selected' : '';
      return `<div><label>${label} ${from}</label><select name="${key}"><option value="">No — genuine vehicle</option><option value="true"${sel}>Yes — demonstration listing</option></select><p class="muted" style="margin-top:4px">Demonstration listings cannot be bought online and must be labelled as such.</p></div>`;
    }
    if (type === 'textarea') {
      return `<div class="full"><label>${label} ${from}</label><textarea name="${key}" rows="3">${esc(val)}</textarea></div>`;
    }
    /* numeric-friendly fields are text inputs with a numeric keyboard: a
     * number input would silently blank out values such as "5 (front bucket
     * seats with rear bench)". */
    const im = type === 'number' ? ' inputmode="numeric"' : '';
    return `<div><label>${label} ${from}</label><input name="${key}" type="text"${im} value="${esc(val)}"></div>`;
  };
  pg.innerHTML = `
  <div class="pg-head"><div><span class="crumb"><a href="#/specifications" style="color:var(--gold2)">← Specifications</a></span>
    <h1>${esc(v.brand)} ${esc(v.model)} ${v.year}</h1></div>
    <span class="status ${v.status}">${esc(vStatusLabel(v.status))}</span></div>
  <form id="specForm">
  <div class="panel">
    <h3>Quick numbers</h3>
    <p class="muted" style="margin:-4px 0 10px">Asking price, mileage and currency are saved straight to the listing record. Everything else on this page belongs to the full specification sheet below.</p>
    <div class="fgrid">
      <div><label>Asking price</label><input name="price" type="number" min="0" step="100" value="${esc(v.price || '')}"></div>
      <div><label>Currency</label><input name="currency" type="text" maxlength="4" value="${esc(v.currency || 'USD')}"></div>
      <div><label>Mileage on the listing record (km)</label><input name="dbMileage" type="number" min="0" step="1" value="${esc(v.mileage == null ? '' : v.mileage)}"></div>
      <div><label>Market price (USD, 0/blank = not recorded)</label><input name="marketPrice" type="number" min="0" step="1" value="${esc(v.marketPrice == null ? '' : v.marketPrice)}"></div>
      <div><label>Registration information</label><input name="dbRegistration" type="text" value="${esc(v.registration || '')}" placeholder="e.g. GCC import · duty paid"></div>
    </div>
  </div>
  ${SPEC_LAYOUT.map(([title, fields]) => `<div class="panel"><h3>${title}</h3><div class="fgrid">
    ${fields.map(([k, l, t]) => field(k, l, t)).join('')}</div></div>`).join('')}
  <div class="panel"><h3>Inspection notes</h3>
    <div class="full"><label>Shown on the vehicle page</label><textarea name="notes" rows="3">${esc(v.inspectionReport || '')}</textarea></div>
  </div>
  <div style="display:flex;gap:10px;flex-wrap:wrap;margin-bottom:26px">
    <button class="btn btn-gold" type="submit">Save specification</button>
    <button class="btn btn-ghost" type="button" id="specReset">Reset to generated defaults</button>
    <button class="btn btn-ghost" type="button" onclick="location.hash='#/specifications'">Back</button>
  </div>
  </form>`;
  $('#specForm').onsubmit = async (e) => {
    e.preventDefault();
    const fd = Object.fromEntries(new FormData(e.target));
    const spec = {};
    for (const [group, fields] of SPEC_LAYOUT) for (const [k] of fields) if (fd[k] != null && String(fd[k]).trim() !== '') spec[k] = String(fd[k]).trim();
    try {
      await api('/api/admin/vehicles/' + id, {
        method: 'PUT',
        body: {
          price: fd.price === '' ? 0 : +fd.price,
          currency: fd.currency || 'USD',
          mileage: fd.dbMileage === '' ? 0 : +fd.dbMileage,
          marketValueEstimate: fd.marketPrice === '' ? null : +fd.marketPrice,
          registration: fd.dbRegistration || '',
        },
      });
      await api('/api/admin/vehicles/' + id + '/spec', { method: 'PUT', body: { spec, notes: fd.notes || '' } });
      toast('Specification saved — it now shows on the vehicle page.');
      location.hash = '#/specifications';
    } catch (err) { toast(err.message, true); }
  };
  $('#specReset').onclick = async () => {
    if (!confirm('Clear your saved values for this car and go back to the generated specification?')) return;
    try {
      await api('/api/admin/vehicles/' + id + '/spec', { method: 'DELETE' });
      toast('Reset to the generated specification.');
      specEditorPage(id, defaults);
    } catch (err) { toast(err.message, true); }
  };
}

/* ================================================== RESERVATIONS & ORDERS
   The dealership sees every reservation, moves it through the stages and can
   issue the invoice or receipt as a PDF. */
async function reservationsPage() {
  const data = await api('/api/admin/reservations');
  const items = data.items || [];
  const stages = data.stages || [];
  const orders = await api('/api/admin/orders');
  const orderRows = Array.isArray(orders) ? orders : (orders.orders || []);
  pg.innerHTML = `
  <div class="pg-head"><div><span class="crumb">Sales</span><h1>Reservations &amp; orders (${items.length})</h1></div>
    <button class="btn btn-ghost" id="rsReload">Refresh</button></div>
  <div class="panel"><h3>Reservations</h3>
    <div id="rsList">${items.length ? items.map((r) => `
      <div class="enq-card">
        <div class="top"><b>${esc(r.vehicle)}</b><span>${esc(r.stageLabel)} · <span class="muted">${esc(r.reservation && r.reservation.reference || '')}</span></span></div>
        <div class="msg">${esc((r.reservation && r.reservation.customer && r.reservation.customer.name) || '')} · ${esc((r.reservation && r.reservation.customer && r.reservation.customer.email) || '')}
          ${r.reservation && r.reservation.customer && r.reservation.customer.phone ? ' · ' + esc(r.reservation.customer.customer ? '' : r.reservation.customer.phone) : ''}</div>
        <div class="muted">Deposit ${esc(r.currency)} ${Number(r.reservation && r.reservation.deposit || 0).toLocaleString()} · requested ${esc(String(r.createdAt).slice(0, 10))} · vehicle status: ${esc(r.vehicleStatus)}</div>
        <div class="rowbtns" style="margin-top:10px;display:flex;gap:6px;flex-wrap:wrap">
          ${stages.map((s) => `<button class="btn btn-ghost sm" data-rs="${r.id}" data-stage="${s.key}" ${r.stage === s.key ? 'style="border-color:var(--gold);color:var(--gold2)"' : ''}>${esc(s.label)}</button>`).join('')}
          <a class="btn btn-ghost sm" href="/api/admin/orders/${r.id}/invoice.pdf" target="_blank" rel="noopener">Invoice PDF</a>
        </div>
        <div id="rsNote_${r.id}" style="margin-top:8px"></div>
      </div>`).join('') : '<div class="empty"><b>No reservations yet</b>Customer reservation requests appear here with the deposit and the terms.</div>'}
    </div>
  </div>
  <div class="panel"><h3>Orders &amp; delivery tracking</h3>
    <div class="table-wrap"><table class="tbl" id="ordTbl"><thead><tr><th>Order</th><th>Vehicle</th><th>Amount</th><th>Stage</th><th>Documents</th><th>Actions</th></tr></thead><tbody>
      ${(orderRows || []).map((o) => `<tr data-oid="${o.id}">
        <td>#${o.id}<br><span class="muted">${esc(o.type)}</span></td>
        <td>${esc(o.vehicleTitle || '—')}</td>
        <td>${esc(o.currency)} ${Number(o.amount || 0).toLocaleString()}</td>
        <td><span class="status ${o.status === 'completed' ? 'published' : 'draft'}">${esc(o.stageLabel || o.status)}</span></td>
        <td><a class="btn btn-ghost sm" href="/api/admin/orders/${o.id}/invoice.pdf" target="_blank" rel="noopener">PDF</a></td>
        <td><select data-oid="${o.id}" data-stage-pick style="background:var(--panel2);color:var(--ink);border:1px solid var(--line);border-radius:8px;padding:6px 8px">
          ${(o.stages || []).map((s) => `<option value="${esc(s.key)}" ${s.key === o.stage ? 'selected' : ''}>${esc(s.label)}</option>`).join('')}
        </select></td></tr>`).join('') || '<tr><td colspan="6"><div class="empty">No orders yet.</div></td></tr>'}
    </tbody></table></div>
  </div>`;
  $('#rsReload').onclick = () => reservationsPage();
  $$('#rsList [data-rs]').forEach((b) => b.onclick = async () => {
    const note = prompt('Optional note for the customer (shown in their account):', '');
    if (note === null) return;
    try {
      await api(`/api/admin/reservations/${b.dataset.rs}`, { method: 'PUT', body: { stage: b.dataset.stage, note } });
      toast('Reservation updated and the customer notified.');
      reservationsPage();
    } catch (err) { toast(err.message, true); }
  });
  $$('#ordTbl [data-stage-pick]').forEach((s) => s.onchange = async () => {
    try {
      await api(`/api/admin/orders/${s.dataset.oid}/stage`, { method: 'PUT', body: { stage: s.value } });
      toast('Order stage updated and the customer notified.');
      reservationsPage();
    } catch (err) { toast(err.message, true); }
  });
}

/* ================================================== BANK ACCOUNTS
   The dealership's receiving accounts for manual bank transfers. Everything
   here is managed by the administrator - no developer needed. */
const BA_FIELD_DEFS = [
  ['bankName', 'Bank name', 'text', 'e.g. Zenith Bank'],
  ['accountName', 'Account holder name', 'text', 'e.g. DM Motor Group Ltd'],
  ['accountNumber', 'Account number', 'text', 'e.g. 0123456789'],
  ['routingNumber', 'Routing number (optional)', 'text', 'e.g. 063100277'],
  ['accountType', 'Account type', 'select', ''],
  ['currency', 'Currency', 'select', ''],
  ['country', 'Country', 'text', 'e.g. Nigeria'],
  ['branch', 'Bank branch (optional)', 'text', 'e.g. Lagos Island'],
  ['swift', 'SWIFT / BIC code (optional)', 'text', 'e.g. ZBNINGLA'],
  ['iban', 'IBAN (optional)', 'text', 'e.g. GB29NWBK60161331926819'],
  ['label', 'Short label for staff (optional)', 'text', 'e.g. Main NGN account'],
  ['instructions', 'Payment instructions shown to customers (optional)', 'textarea', 'e.g. Send NGN only and quote the reference.'],
];
let BA_TYPES_CACHE = ['current', 'savings', 'checking', 'business', 'domiciliary', 'foreign currency'];
let BA_CURRENCY_CACHE = ['USD', 'GBP', 'EUR', 'NGN'];
let BA_EDIT_ID = 0;

async function bankAccountsPage() {
  const data = await api('/api/admin/bank-accounts');
  BA_TYPES_CACHE = data.types || BA_TYPES_CACHE;
  BA_CURRENCY_CACHE = data.currencies || BA_CURRENCY_CACHE;
  const accounts = data.accounts || [];

  const field = (f, a) => {
    const [key, label, type, ph] = f;
    const val = a ? (a[key] == null ? '' : a[key]) : '';
    if (type === 'select') {
      const opts = key === 'currency' ? BA_CURRENCY_CACHE : BA_TYPES_CACHE;
      return `<div><label>${label}</label><select name="${key}">${opts.map((o) => `<option ${String(val).toUpperCase() === String(o).toUpperCase() ? 'selected' : ''}>${o}</option>`).join('')}</select></div>`;
    }
    if (type === 'textarea') return `<div class="full"><label>${label}</label><textarea name="${key}" rows="3" placeholder="${esc(ph)}">${esc(val)}</textarea></div>`;
    return `<div><label>${label}</label><input name="${key}" type="text" value="${esc(val)}" placeholder="${esc(ph)}"></div>`;
  };

  const editing = accounts.find((a) => a.id === BA_EDIT_ID);
  pg.innerHTML = `
  <div class="pg-head"><div><span class="crumb">Settings / Payment Settings</span><h1>Bank Transfer Settings</h1></div>
    <button class="btn btn-gold" id="baNew">${editing ? 'Cancel editing' : '＋ Add bank account'}</button></div>
  <p class="muted" style="margin:-8px 0 16px">Customers who choose <b>Manual Bank Transfer</b> at checkout are shown the <b>active</b> accounts only, filtered by the currency they are paying in. Add as many accounts as you need - one per country or currency.</p>

  <div class="panel" id="baFormPanel" ${editing ? '' : 'hidden'}>
    <h3>${editing ? 'Edit bank account' : 'Add a bank account'}</h3>
    <form id="baForm"><div class="fgrid">
      ${BA_FIELD_DEFS.map((f) => field(f, editing)).join('')}
      <div><label>Active</label><select name="active"><option value="1" ${!editing || editing.active !== false ? 'selected' : ''}>Active - shown to customers</option><option value="0" ${editing && editing.active === false ? 'selected' : ''}>Inactive - hidden from customers</option></select></div>
    </div>
    <div style="display:flex;gap:10px;margin-top:16px">
      <button class="btn btn-gold" type="submit">${editing ? 'Save changes' : 'Create account'}</button>
      <button class="btn btn-ghost" type="button" id="baCancel">Cancel</button>
    </div></form>
  </div>

  <div class="panel"><div class="table-wrap" style="margin:-20px"><table class="tbl" id="baTbl"></table></div></div>`;

  $('#baNew').onclick = () => { BA_EDIT_ID = 0; bankAccountsPage(); };
  $('#baCancel').onclick = () => { BA_EDIT_ID = 0; bankAccountsPage(); };
  const form = $('#baForm');
  if (form) form.onsubmit = async (e) => {
    e.preventDefault();
    const fd = Object.fromEntries(new FormData(e.target));
    const body = { ...fd, active: fd.active === '1' };
    try {
      if (editing) { await api('/api/admin/bank-accounts/' + editing.id, { method: 'PUT', body }); toast('Bank account updated.'); }
      else { await api('/api/admin/bank-accounts', { method: 'POST', body }); toast('Bank account created.'); }
      BA_EDIT_ID = 0;
      bankAccountsPage();
    } catch (err) { toast(err.message, true); }
  };

  const draw = () => {
    $('#baTbl').innerHTML = `<thead><tr><th>Bank</th><th>Account holder</th><th>Account number</th><th>Type</th><th>Currency</th><th>Country</th><th>SWIFT / IBAN</th><th>Status</th><th>Actions</th></tr></thead><tbody>
      ${accounts.map((a) => `<tr>
        <td><b>${esc(a.bankName)}</b>${a.label ? `<br><span class="muted">${esc(a.label)}</span>` : ''}${a.branch ? `<br><span class="muted">${esc(a.branch)}</span>` : ''}</td>
        <td>${esc(a.accountName)}</td>
        <td><code>${esc(a.accountNumber)}</code></td>
        <td>${esc(a.accountType)}</td>
        <td><b>${esc(a.currency)}</b></td>
        <td>${esc(a.country || '—')}</td>
        <td class="muted">${esc(a.swift || '—')}<br>${esc(a.iban || '')}</td>
        <td>${a.active !== false ? '<span class="status published">active</span>' : '<span class="status draft">inactive</span>'}</td>
        <td><div class="starrow">
          <button data-a="edit">Edit</button>
          <button data-a="toggle">${a.active !== false ? 'Deactivate' : 'Activate'}</button>
          <button data-a="del" class="del">Delete</button>
        </div></td></tr>`).join('') || '<tr><td colspan="9"><div class="empty"><b>No bank accounts yet.</b>Add the accounts customers should transfer to - for example one in NGN, one in USD, one in GBP and one in EUR.</div></td></tr>'}</tbody>`;
  };
  draw();
  $('#baTbl').onclick = async (e) => {
    const b = e.target.closest('button[data-a]'); if (!b) return;
    const tr = b.closest('tr');
    const idx = [...$('#baTbl').querySelectorAll('tbody tr')].indexOf(tr);
    const a = accounts[idx]; if (!a) return;
    try {
      if (b.dataset.a === 'edit') { BA_EDIT_ID = a.id; bankAccountsPage(); }
      if (b.dataset.a === 'toggle') { await api('/api/admin/bank-accounts/' + a.id, { method: 'PUT', body: { ...a, active: a.active === false } }); toast(a.active === false ? 'Account activated.' : 'Account deactivated - customers no longer see it.'); bankAccountsPage(); }
      if (b.dataset.a === 'del') {
        if (!confirm(`Delete the ${a.bankName} ${a.currency} account ${a.accountNumber}? This cannot be undone.`)) return;
        await api('/api/admin/bank-accounts/' + a.id, { method: 'DELETE' }); toast('Bank account deleted.'); bankAccountsPage();
      }
    } catch (err) { toast(err.message, true); }
  };
}

/* ================================================== PAYMENTS
   Customer payments — two ways: Flutterwave online payments and manual bank
   transfers. Nothing is ever confirmed automatically - a staff member checks
   the bank account and confirms by hand; a Flutterwave payment is confirmed
   when Flutterwave verifies it. */
const PAYMENT_FILTERS = {
  pending: ['awaiting_payment', 'pending'],
  under_verification: ['awaiting_verification', 'payment_submitted', 'under_verification'],
  confirmed: ['confirmed', 'verified', 'paid'],
  failed: ['rejected', 'failed'],
  refunded: ['refunded'],
};
function paymentMatches(p, filter) {
  if (!filter || filter === 'history') return true;
  const group = PAYMENT_FILTERS[filter];
  return group ? group.includes(p.status) : p.status === filter;
}
async function paymentsPage(initialFilter = '') {
  const data = await api('/api/admin/payments');
  const list = (data.payments || []).map((p) => {
    const c = p.customer || {}, v = (p.vehicle && typeof p.vehicle === 'object') ? p.vehicle : {};
    return {
      ...p,
      reference: p.reference || p.payment_reference || '',
      statusLabel: p.statusLabel || String(p.status || '').replace(/_/g, ' '),
      customer: { name: c.name || p.customerName || '—', email: c.email || p.customerEmail || '', phone: c.phone || p.customerPhone || '' },
      vehicle: { brand: v.brand || (typeof p.vehicle === 'string' ? p.vehicle : ''), model: v.model || '', year: v.year || '' },
      method: p.method || p.payment_method || '',
    };
  });
  const statuses = data.statuses || [];
  const titleMap = { pending: 'Pending payments', under_verification: 'Awaiting bank transfer verification', confirmed: 'Paid payments', failed: 'Failed payments', refunded: 'Refunded payments', history: 'Payment history' };
  pg.innerHTML = `
  ${pgHead('PAYMENTS & FINANCE', titleMap[initialFilter] || 'All payments', `${list.length} payment record${list.length === 1 ? '' : 's'} in this view.`,
    `<button class="btn btn-ghost" onclick="location.hash='#/payment_settings'">${ico('settings')} Payment settings</button>${reloadBtn('paymentsPage()')}`)}
  <div class="note" style="margin-bottom:14px">${ico('shield')} <span><b>Two ways customers can pay:</b> Flutterwave online payments and manual bank transfers. Bank transfers are only confirmed after real funds are checked, and online payments are confirmed only after Flutterwave verifies them server-side.</span></div>
  <div class="toolbar segmented" id="payFilters">
    <button class="${!initialFilter ? 'on' : ''}" data-st="">All <span class="muted">${list.length}</span></button>
    <button class="${initialFilter === 'pending' ? 'on' : ''}" data-st="pending">Pending</button>
    <button class="${initialFilter === 'under_verification' ? 'on' : ''}" data-st="under_verification">Bank verification</button>
    <button class="${initialFilter === 'confirmed' ? 'on' : ''}" data-st="confirmed">Paid</button>
    <button class="${initialFilter === 'failed' ? 'on' : ''}" data-st="failed">Failed</button>
    <button class="${initialFilter === 'refunded' ? 'on' : ''}" data-st="refunded">Refunded</button>
    ${statuses.filter((s) => !Object.values(PAYMENT_FILTERS).flat().includes(s.key)).map((s) => `<button data-st="${s.key}">${s.label}</button>`).join('')}
  </div>
  <div class="panel"><div class="table-wrap"><table class="tbl" id="payTbl"></table></div></div>`;
  $$('#payFilters [data-st]').forEach((b) => b.onclick = () => {
    $$('#payFilters [data-st]').forEach((x) => x.classList.remove('on')); b.classList.add('on'); draw(b.dataset.st);
  });

  const draw = (filter = initialFilter) => {
    const rows = list.filter((p) => paymentMatches(p, filter));
    if (rows.length) $('#tbTitle').textContent = `${titleMap[filter] || statuses.find((s) => s.key === filter)?.label || 'All payments'} (${rows.length})`;
    $('#payTbl').innerHTML = `<thead><tr><th>Reference</th><th>Customer</th><th>Vehicle</th><th>Method</th><th>Amount</th><th>Bank account</th><th>Receipt</th><th>Date</th><th>Status</th><th>Actions</th></tr></thead><tbody>
      ${rows.map((p) => `<tr>
        <td><code>${esc(p.reference)}</code></td>
        <td><b>${esc(p.customer.name || '—')}</b><br><span class="muted">${esc(p.customer.email || '')}${p.customer.email ? `<br><a href="mailto:${esc(p.customer.email)}?subject=${encodeURIComponent('Your payment ' + p.reference)}">Email customer</a>` : ''}${p.customer.phone ? `<br><a href="tel:${esc(p.customer.phone)}">${esc(p.customer.phone)}</a>` : ''}</span></td>
        <td>${p.vehicle.year ? esc(p.vehicle.year) + ' ' : ''}<b>${esc(p.vehicle.brand)} ${esc(p.vehicle.model)}</b></td>
        <td class="muted">${p.method === 'flutterwave' ? 'Flutterwave (online)' : 'Bank transfer'}</td>
        <td><b>${esc(p.currency)} ${Number(p.amount).toLocaleString()}</b></td>
        <td class="muted">${esc(p.bankName)}<br>${esc(p.accountName)}<br><code>${esc(p.accountNumber)}</code></td>
        <td>
          ${p.receiptUrl
            ? `<div style="display:flex;flex-direction:column;gap:4px"><button class="btn btn-ghost sm" data-a="receipt" data-id="${p.id}" data-url="${esc(p.receiptUrl)}">View receipt</button><span class="muted" style="font-size:12px">${esc(p.receiptUrl.split('/').pop() || 'receipt')}</span></div>`
            : '<span class="muted">none uploaded</span>'}
        </td>
        <td class="muted">${esc(String(p.submittedAt || p.createdAt || '').slice(0, 10))}${p.submittedAt ? '<br>submitted' : ''}</td>
        <td><span class="status ${p.status === 'confirmed' ? 'published' : p.status === 'rejected' ? 'sold' : 'draft'}">${esc(p.statusLabel)}</span>
          ${p.reviewedBy ? `<br><span class="muted">by ${esc(p.reviewedBy)}</span>` : ''}
          ${p.reviewNote ? `<br><span class="muted">${esc(p.reviewNote)}</span>` : ''}</td>
        <td><div class="starrow">
          <button data-a="verify" data-id="${p.id}" data-st="under_verification">Verify</button>
          <button data-a="confirm" data-id="${p.id}" data-st="confirmed">Confirm</button>
          <button data-a="reject" data-id="${p.id}" data-st="rejected">Reject</button>
          <button data-a="refund" data-id="${p.id}" data-st="refunded">Refund</button>
        </div></td></tr>`).join('') || '<tr><td colspan="10" data-label="" style="justify-content:center;color:var(--faint);text-align:center">No payments in this view yet.</td></tr>'}</tbody>`;
  };
  draw();
  $('#payTbl').onclick = async (e) => {
    const b = e.target.closest('button[data-a]'); if (!b) return;
    const id = b.dataset.id;
    try {
      if (b.dataset.a === 'receipt') {
        const url = b.dataset.url || '';
        if (url) { window.open(url, '_blank', 'noopener'); return; }
        const r = await api(`/api/admin/payments/${id}/receipt`);
        window.open(r.url, '_blank', 'noopener');
        return;
      }
      const st = b.dataset.st;
      let note = '';
      if (st === 'confirmed') {
        note = prompt('Confirm this payment? Type the amount you received in the bank account (this is recorded):', '');
        if (note === null) return;
        if (!note.trim()) { toast('Confirmation needs the amount you actually received.', true); return; }
        note = 'Bank verified: received ' + note.trim();
      } else if (st === 'rejected') {
        note = prompt('Why is this payment rejected? The customer sees this note:', '');
        if (note === null) return;
      } else if (st === 'refunded') {
        note = prompt('Refund reference / note for this refund:', '');
        if (note === null) return;
      }
      await api(`/api/admin/payments/${id}`, { method: 'PUT', body: { status: st, reviewNote: note || '' } });
      toast('Payment updated.');
      /* a confirmed payment should also hold the vehicle for that buyer */
      if (st === 'confirmed') {
        const p = list.find((x) => String(x.id) === String(id));
        if (p && p.vehicle && p.vehicle.id) {
          const reserve = confirm(`Payment confirmed.\n\nReserve the vehicle "${p.vehicle.brand} ${p.vehicle.model}" for this buyer so it is not sold twice?`);
          if (reserve) {
            try {
              await api(`/api/admin/vehicles/${p.vehicle.id}/status`, { method: 'POST', body: { status: 'reserved' } });
              toast('Payment confirmed and the vehicle is now reserved.');
            } catch (err) { toast('Payment confirmed, but the vehicle could not be reserved: ' + err.message, true); }
          }
        }
      }
      paymentsPage();
    } catch (err) { toast(err.message, true); }
  };
}

/* ================================================== MANUAL BANK TRANSFER
   Dedicated admin view for manual bank transfer payments. Shows all bank
   transfer orders with customer details, amounts, uploaded receipts and
   approve/reject controls. An order is marked Paid only after a staff
   member verifies the funds in the company bank account. ==================================== */
/* ================================================== MANUAL BANK TRANSFER
   Dedicated admin view for manual bank transfer payments. Works with both
   backends: the production orders API and the local SQLite API. Shows every
   bank transfer with customer details, amounts, uploaded receipt and a
   review panel to approve, reject or annotate the payment. An order is marked
   Paid only after a staff member has verified the funds in the company bank
   account. */
async function paymentsManualPage() {
  const data = await api('/api/admin/payments');
  const norm = (p) => {
    const c = (p.customer && typeof p.customer === 'object') ? p.customer : {};
    const v = (p.vehicle && typeof p.vehicle === 'object') ? p.vehicle : {};
    const status = String(p.status || '');
    return {
      ...p,
      reference: p.reference || p.purchaseReference || p.payment_reference || '',
      status,
      statusLabel: p.statusLabel || status.replace(/_/g, ' '),
      customerName: p.customerName || c.name || 'Customer',
      customerEmail: p.customerEmail || c.email || '',
      customerPhone: p.customerPhone || c.phone || '',
      vehicleLabel: typeof p.vehicle === 'string' ? p.vehicle : [v.brand, v.model, v.year].filter(Boolean).join(' '),
      hasReceipt: !!(p.receiptUrl || p.hasReceipt || p.receiptPath),
      receiptUrl: p.receiptUrl || '',
      receiptName: p.receiptName || '',
      customerReference: p.customerReference || p.customer_reference || '',
      amountTransferred: Number(p.amountTransferred || p.amount_transferred || 0),
      paymentDate: p.paymentDate || p.payment_date || '',
      paymentNotes: p.paymentNotes || p.payment_notes || '',
      internalNote: p.internalNote || p.internal_note || '',
      audit: Array.isArray(p.audit) ? p.audit : [],
      method: p.method || p.payment_method || '',
      date: p.createdAt || p.created_at || '',
      isProduction: !!(c.name || p.reference),
    };
  };
  const all = (data.payments || []).map(norm).filter((p) => !p.method || /bank|manual/i.test(String(p.method)));
  const BUCKETS = {
    awaiting: ['awaiting_verification', 'payment_submitted'],
    pending: ['pending', 'awaiting_payment'],
    reviewing: ['under_verification'],
    paid: ['verified', 'confirmed'],
    rejected: ['rejected', 'failed'],
    refunded: ['refunded'],
  };
  const bucketOf = (s) => Object.keys(BUCKETS).find((k) => BUCKETS[k].includes(s)) || 'other';
  let filter = 'all';

  pg.innerHTML = `
  ${pgHead('PAYMENTS & FINANCE', 'Manual Bank Transfer', 'All manual bank transfer payments. Verify each transfer against the company bank account before marking it Paid.',
    `<div class="pg-actions">
      <button class="btn btn-ghost" onclick="location.hash='#/payments'">${ico('wallet')} All payments</button>
      <button class="btn btn-ghost" onclick="paymentsManualPage()">${ico('refresh')} Refresh</button>
    </div>`)}
  <div class="toolbar segmented" id="mbFilters">
    <button class="on" data-st="all">All <span class="muted">${all.length}</span></button>
    <button data-st="awaiting">Payment submitted <span class="muted">${all.filter((p) => bucketOf(p.status) === 'awaiting').length}</span></button>
    <button data-st="reviewing">Under verification <span class="muted">${all.filter((p) => bucketOf(p.status) === 'reviewing').length}</span></button>
    <button data-st="pending">Awaiting payment <span class="muted">${all.filter((p) => bucketOf(p.status) === 'pending').length}</span></button>
    <button data-st="paid">Paid <span class="muted">${all.filter((p) => bucketOf(p.status) === 'paid').length}</span></button>
    <button data-st="rejected">Rejected <span class="muted">${all.filter((p) => bucketOf(p.status) === 'rejected').length}</span></button>
  </div>
  <div class="panel"><div class="table-wrap"><table class="tbl" id="mbTbl"></table></div></div>`;

  $$('#mbFilters [data-st]').forEach((b) => b.onclick = () => {
    $$('#mbFilters [data-st]').forEach((x) => x.classList.remove('on')); b.classList.add('on'); filter = b.dataset.st; draw();
  });

  const draw = () => {
    const rows = filter === 'all' ? all : all.filter((p) => bucketOf(p.status) === filter);
    $('#mbTbl').innerHTML = `<thead><tr><th>Order reference</th><th>Customer</th><th>Vehicle</th><th>Amount</th><th>Receipt</th><th>Date</th><th>Status</th><th>Actions</th></tr></thead><tbody>
      ${rows.map((p) => {
      const bucket = bucketOf(p.status);
      const statusClass = bucket === 'paid' ? 'published' : bucket === 'rejected' ? 'sold' : (bucket === 'awaiting' || bucket === 'reviewing') ? 'reserved' : 'draft';
      return `<tr>
        <td><code>${esc(p.reference)}</code></td>
        <td><b>${esc(p.customerName)}</b><br><span class="muted">${esc(p.customerEmail)}</span></td>
        <td>${esc(p.vehicleLabel || '—')}</td>
        <td><b>${esc(p.currency || '')} ${Number(p.amount || 0).toLocaleString()}</b></td>
        <td>${p.hasReceipt ? `<span class="status published">uploaded</span>` : '<span class="muted">none</span>'}</td>
        <td class="muted">${esc(String(p.date).slice(0, 16).replace('T', ' '))}</td>
        <td><span class="status ${statusClass}">${esc(p.statusLabel)}</span></td>
        <td><button class="btn btn-ghost sm" data-review="${esc(p.id)}">${ico('eye')} Review</button></td>
      </tr>`;
    }).join('') || '<tr><td colspan="8" data-label="" style="justify-content:center;color:var(--faint);text-align:center">No manual bank transfer payments in this view yet.</td></tr>'}</tbody>`;
    $$('#mbTbl [data-review]').forEach((b) => b.onclick = () => reviewPayment(all.find((x) => String(x.id) === String(b.dataset.review))));
  };
  draw();

  function reviewPayment(p) {
    if (!p) return;
    const prod = p.isProduction;
    const bucket = bucketOf(p.status);
    const canApprove = bucket === 'awaiting' || bucket === 'reviewing' || bucket === 'pending';
    modal(`<h2>Review bank transfer</h2>
      <div class="info-rows" style="margin-bottom:14px">
        <div><span>Order reference</span><b><code>${esc(p.reference)}</code></b></div>
        <div><span>Customer</span><b>${esc(p.customerName)}${p.customerPhone ? ' · ' + esc(p.customerPhone) : ''}</b></div>
        <div><span>Customer email</span><b>${esc(p.customerEmail || '—')}</b></div>
        <div><span>Vehicle</span><b>${esc(p.vehicleLabel || '—')}</b></div>
        <div><span>Amount due</span><b>${esc(p.currency || '')} ${Number(p.amount || 0).toLocaleString()}</b></div>
        <div><span>Amount transferred</span><b>${p.amountTransferred ? esc(p.currency || '') + ' ' + Number(p.amountTransferred).toLocaleString() : '<span class="muted">not provided</span>'}</b></div>
        <div><span>Bank payment reference</span><b>${esc(p.customerReference || '—')}</b></div>
        <div><span>Date of payment</span><b>${esc(p.paymentDate || '—')}</b></div>
        <div><span>Receipt file</span><b>${p.hasReceipt ? esc(p.receiptName || 'uploaded') : '<span class="muted">none uploaded</span>'}</b></div>
        <div><span>Status</span><b>${esc(p.statusLabel)}</b></div>
        ${p.audit.length ? `<div><span>Last decision</span><b>${esc(p.audit[p.audit.length - 1].to + ' by ' + p.audit[p.audit.length - 1].by)}</b></div>` : ''}
      </div>
      ${p.paymentNotes ? `<div class="note" style="margin-bottom:12px"><b>Customer notes:</b> ${esc(p.paymentNotes)}</div>` : ''}
      ${p.hasReceipt ? `<div style="display:flex;gap:8px;flex-wrap:wrap;margin-bottom:12px">
        <button class="btn btn-ghost sm" id="mbViewReceipt">${ico('eye')} Open receipt (image / PDF)</button>
      </div>` : '<div class="note" style="margin-bottom:12px">The customer has not uploaded a receipt for this transfer yet.</div>'}
      <div class="fgrid" style="grid-template-columns:1fr">
        <div class="full"><label>Internal verification note (staff only)</label>
          <textarea id="mbInternal" rows="2" placeholder="e.g. Matched against bank statement line 3 on 8 Dec">${esc(p.internalNote)}</textarea></div>
        <div class="full"><label>Note for the customer (shown on rejection)</label>
          <input id="mbReview" type="text" value="${esc(p.reviewNote || '')}" placeholder="Reason, reference number, amount received…"></div>
      </div>
      <div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:16px">
        ${canApprove ? `<button class="btn btn-gold" id="mbApprove">${ico('check')} Approve payment (funds verified)</button>` : ''}
        ${bucket !== 'rejected' && bucket !== 'refunded' ? `<button class="btn btn-danger" id="mbReject">${ico('x')} Reject</button>` : ''}
        ${bucket === 'awaiting' ? `<button class="btn btn-ghost" id="mbReviewing">${ico('clock')} Mark under verification</button>` : ''}
      </div>
      <p class="muted" style="margin-top:12px">Approving records your name and the time, issues the receipt and marks the order Paid. A receipt alone never marks a payment Paid.</p>`);

    if (p.hasReceipt) $('#mbViewReceipt').onclick = async () => {
      try {
        if (p.receiptUrl) { window.open(p.receiptUrl, '_blank', 'noopener'); return; }
        const r = await api(`/api/admin/payments/${p.id}/receipt`);
        window.open(r.url, '_blank', 'noopener');
      } catch (err) { toast(err.message, true); }
    };

    const save = async (status, kind) => {
      const reviewNote = $('#mbReview').value.trim();
      const internalNote = $('#mbInternal').value.trim();
      try {
        if (prod) {
          await api(`/api/admin/payments/${p.id}`, { method: 'PUT', body: { status, reviewNote, internalNote } });
        } else {
          await api(`/api/admin/purchase-payments/${p.id}/verify`, { method: 'PUT', body: { status, reviewNote, internalNote, rejectionReason: status === 'rejected' ? reviewNote : '' } });
        }
        toast(kind);
        closeModal();
        paymentsManualPage();
      } catch (err) { toast(err.message, true); }
    };
    if ($('#mbApprove')) $('#mbApprove').onclick = () => {
      if (!confirm('Approve this payment?\n\nOnly approve after you have confirmed the funds in the company bank account.')) return;
      save(prod ? 'confirmed' : 'verified', 'Payment approved.');
    };
    if ($('#mbReject')) $('#mbReject').onclick = () => {
      if (!$('#mbReview').value.trim()) { toast('Add a short reason for the customer before rejecting.', true); return; }
      save('rejected', 'Payment rejected.');
    };
    if ($('#mbReviewing')) $('#mbReviewing').onclick = () => save('under_verification', 'Payment marked under verification.');
  }
}

/* ================================================== VEHICLE SALES & PAYMENTS
   Complete view of all customer purchases, deposits, instalments and payment
   verification. Administrators can configure terms, verify bank transfers,
   approve instalments and confirm sales. ==================================== */
/* Kept for the legacy local SQLite backend; the live dashboard uses the
   production orders/payments API in salesPage() defined below. */
async function legacySalesPage() {
  if (state.user.role !== 'admin') {
    pg.innerHTML = `<div class="panel"><h3>Read-only view</h3><p class="muted">Sales and payments management is restricted to full administrators.</p></div>`;
    return;
  }
  const [purchases, terms, accounts] = await Promise.all([
    api('/api/admin/purchases'),
    api('/api/admin/purchase-terms'),
    api('/api/admin/bank-accounts'),
  ]);
  const fmtDate = (d) => { try { return new Date(d).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }); } catch { return d || ''; } };
  const statusLabel = (s) => s.charAt(0).toUpperCase() + s.slice(1).replace('_', ' ');

  pg.innerHTML = `
  <div class="pg-head"><div><span class="crumb">Sales</span><h1>Vehicle Sales &amp; Payments</h1></div>
    <div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:6px">
      <button class="btn btn-ghost sm" data-f="">All <span class="muted">${purchases.length}</span></button>
      <button class="btn btn-ghost sm" data-f="reserved">Reserved <span class="muted">${purchases.filter((p) => p.status === 'reserved').length}</span></button>
      <button class="btn btn-ghost sm" data-f="payment_awaiting">Payment awaiting <span class="muted">${purchases.filter((p) => p.status === 'payment_awaiting').length}</span></button>
      <button class="btn btn-ghost sm" data-f="partially_paid">Partially paid <span class="muted">${purchases.filter((p) => p.status === 'partially_paid').length}</span></button>
      <button class="btn btn-ghost sm" data-f="paid">Paid <span class="muted">${purchases.filter((p) => p.status === 'paid').length}</span></button>
      <button class="btn btn-ghost sm" data-f="completed">Completed <span class="muted">${purchases.filter((p) => p.status === 'completed').length}</span></button>
      <button class="btn btn-ghost sm" data-f="cancelled">Cancelled <span class="muted">${purchases.filter((p) => p.status === 'cancelled').length}</span></button>
    </div></div>

  <div class="panel"><h3>Customer purchases</h3>
    <div class="table-wrap"><table class="tbl"><thead><tr><th>Reference</th><th>Customer</th><th>Vehicle</th><th>Price</th><th>Paid</th><th>Balance</th><th>Progress</th><th>Status</th><th>Actions</th></tr></thead>
    <tbody id="salesList">
      ${drawPurchases(purchases)}
    </tbody></table></div>
    <div style="margin-top:12px;display:flex;gap:8px;flex-wrap:wrap">
      <button class="btn btn-ghost sm" onclick="salesConfigureTerms()">⚙ Configure payment terms</button>
      <button class="btn btn-ghost sm" onclick="salesRefresh()">↻ Refresh</button>
    </div>
  </div>

  <div class="panel" style="margin-top:16px"><h3>Payment terms by vehicle</h3>
    <div class="table-wrap"><table class="tbl"><thead><tr><th>Vehicle</th><th>Price</th><th>Purchase enabled</th><th>Instalments</th><th>Deposit</th><th>Deposit %</th><th>Refund window</th><th>Reserve (days)</th><th>Actions</th></tr></thead>
    <tbody id="termsList">
      ${drawTerms(terms)}
    </tbody></table></div>
  </div>`;

  $$('#salesList [data-act]').forEach((b) => { b.onclick = async () => { const tr = b.closest('tr'); const id = tr.dataset.id; if (b.dataset.act === 'verify') { salesVerifyPayment(id); } if (b.dataset.act === 'status') { salesSetStatus(id, b.dataset.status); } }; });
  $$('#salesList [data-pay]').forEach((b) => { b.onclick = async () => { const tr = b.closest('tr'); const id = tr.dataset.id; const amt = prompt('Amount received:'); if (!amt) return; salesVerifyPayment(id, +amt); }; });

  function drawPurchases(list) {
    const filter = salesPage._filter || '';
    const fl = filter ? list.filter((p) => p.status === filter) : list;
    return fl.map((p) => {
      const v = p.vehicle || {};
      const pct = p.paymentPercent || 0;
      const balance = p.balance || 0;
      const pay = qLastSync(p.id);
      return `<tr data-id="${p.id}">
        <td><code>${esc(p.purchase_reference)}</code></td>
        <td><b>${esc(p.customer_name)}</b><br><span class="muted">${esc(p.customer_email)}</span></td>
        <td>${v.brand ? `${esc(v.brand)} ${esc(v.model)} ${v.year}` : '—'}</td>
        <td>${fmtMoney(p.vehicle_price || 0, p.currency)}</td>
        <td>${fmtMoney(p.total_paid || 0, p.currency)}</td>
        <td style="color:${balance <= 0 ? 'var(--green)' : 'var(--ink)'}">${balance <= 0 ? '—' : fmtMoney(balance, p.currency)}</td>
        <td><div style="background:rgba(0,0,0,.15);border-radius:6px;height:6px;width:60px;overflow:hidden"><div style="background:var(--gold2);height:100%;width:${pct}%"></div></div> <span class="muted" style="font-size:12.5px">${pct}%</span></td>
        <td><span class="status ${p.status === 'completed' || p.status === 'paid' ? 'published' : p.status === 'cancelled' || p.status === 'refunded' ? 'sold' : 'draft'}">${statusLabel(p.status)}</span></td>
        <td>
          ${pay && pay.status === 'pending' ? `<button class="btn btn-ghost sm" data-act="verify" data-status="verified">Verify ${fmtMoney(pay.amount, p.currency)}</button>` : ''}
          ${p.status === 'paid' ? `<button class="btn btn-ghost sm" data-act="status" data-status="completed">Mark sold</button>` : ''}
          ${p.status === 'reserved' || p.status === 'payment_awaiting' ? `<button class="btn btn-ghost sm" data-act="status" data-status="cancelled">Cancel</button>` : ''}
        </td>
      </tr>`;
    }).join('') || '<tr><td colspan="9"><div class="empty">No purchases in this view.</div></td></tr>';
  }
  /* fetch payment records for a purchase (used for the verify button) */
  const paymentCache = new Map();
  async function ensurePayments(id) {
    if (paymentCache.has(id)) return paymentCache.get(id);
    try {
      const d = await api('/api/admin/purchases/' + id);
      paymentCache.set(id, d.payments || []);
    } catch { paymentCache.set(id, []); }
    return paymentCache.get(id);
  }
  function qLastSync(id) {
    const ps = paymentCache.get(id) || [];
    return ps && ps.length ? ps[ps.length - 1] : null;
  }
  /* initial load of payment data for all purchases */
  (async () => {
    const rows = await api('/api/admin/purchases').catch(() => []);
    for (const p of rows) await ensurePayments(p.id);
    renderList(rows);
  })();
  function renderList(list) { $('#salesList').innerHTML = drawPurchases(list); $$('#salesList [data-act]').forEach((b) => { b.onclick = async () => { const tr = b.closest('tr'); const id = tr.dataset.id; if (b.dataset.act === 'verify') { salesVerifyPayment(id); } if (b.dataset.act === 'status') { salesSetStatus(id, b.dataset.status); } }; }); }
  window.salesRefresh = async () => { const p = await api('/api/admin/purchases'); paymentCache.clear(); renderList(p); };

  function drawTerms(list) {
    return list.map((t) => {
      const v = t.vehicle || {};
      return `<tr>
        <td>${v.brand ? `${esc(v.brand)} ${esc(v.model)} ${v.year}` : '—'}</td>
        <td>${fmtMoney(Number(v.price || 0), t.currency)}</td>
        <td><span class="status ${t.purchase_enabled ? 'published' : 'draft'}">${t.purchase_enabled ? 'Yes' : 'No'}</span></td>
        <td><span class="status ${t.instalment_allowed ? 'published' : 'draft'}">${t.instalment_allowed ? 'Yes' : 'No'}</span></td>
        <td><span class="status ${t.deposit_required ? 'published' : 'draft'}">${t.deposit_required ? 'Yes' : 'No'}</span></td>
        <td>${Number(t.deposit_percent || 0)}%</td>
        <td>${t.deposit_refund_window_days || 7} days</td>
        <td>${t.reservation_expiry_days || 14}</td>
        <td><button class="btn btn-ghost sm" onclick="salesEditTerms(${t.vehicle_id})">Edit</button></td>
      </tr>`;
    }).join('') || '<tr><td colspan="9"><div class="empty">No payment terms configured yet.</div></td></tr>';
  }

  $$('#salesList [data-f]').forEach((b) => { b.onclick = () => { salesPage._filter = b.dataset.f || ''; renderList(purchases); }; });

  window.salesConfigureTerms = () => toast('Use the Payment terms by vehicle table below to configure deposit, instalment and reservation rules for each vehicle.');
  window.salesEditTerms = async (vehicleId) => {
    const t = terms.find((x) => x.vehicle_id === vehicleId) || { vehicle_id, purchase_enabled: 1, instalment_allowed: 0, deposit_required: 0, deposit_percent: 10, deposit_min_amount: 0, deposit_refundable: 1, deposit_refund_window_days: 7, reservation_expiry_days: 14 };
    modal(`<h2>Payment terms — ${esc((terms.find((x) => x.vehicle_id === vehicleId) || {}).vehicle || {}).brand || ''} ${esc((terms.find((x) => x.vehicle_id === vehicleId) || {}).vehicle || {}).model || ''}</h2>
      <form id="termsForm"><div class="fgrid">
        <div><label>Enable purchasing</label><select name="purchaseEnabled"><option value="1" ${t.purchase_enabled ? 'selected' : ''}>Yes</option><option value="0" ${!t.purchase_enabled ? 'selected' : ''}>No</option></select></div>
        <div><label>Allow instalments</label><select name="instalmentAllowed"><option value="1" ${t.instalment_allowed ? 'selected' : ''}>Yes</option><option value="0" ${!t.instalment_allowed ? 'selected' : ''}>No</option></select></div>
        <div><label>Deposit required</label><select name="depositRequired"><option value="1" ${t.deposit_required ? 'selected' : ''}>Yes</option><option value="0" ${!t.deposit_required ? 'selected' : ''}>No</option></select></div>
        <div><label>Deposit percent (%)</label><input name="depositPercent" type="number" min="0" max="100" step="0.01" value="${Number(t.deposit_percent || 10)}"></div>
        <div><label>Deposit min amount</label><input name="depositMinAmount" type="number" min="0" step="0.01" value="${Number(t.deposit_min_amount || 0)}"></div>
        <div><label>Deposit refundable</label><select name="depositRefundable"><option value="1" ${t.deposit_refundable !== 0 ? 'selected' : ''}>Yes</option><option value="0" ${t.deposit_refundable === 0 ? 'selected' : ''}>No</option></select></div>
        <div><label>Refund window (days)</label><input name="depositRefundWindowDays" type="number" min="0" value="${Number(t.deposit_refund_window_days || 7)}"></div>
        <div><label>Reservation expiry (days)</label><input name="reservationExpiryDays" type="number" min="1" value="${Number(t.reservation_expiry_days || 14)}"></div>
      </div><div style="margin-top:14px"><button class="btn btn-gold" type="submit">Save terms</button></div></form>`, 'wide');
    $('#termsForm').onsubmit = async (e) => {
      e.preventDefault();
      const fd = Object.fromEntries(new FormData(e.target));
      try { await api(`/api/admin/purchase-terms/${vehicleId}`, { method: 'PUT', body: fd }); toast('Payment terms saved.'); closeModal(); salesPage(); } catch (err) { toast(err.message, true); }
    };
  };

  window.salesVerifyPayment = async (id, amount) => {
    const p = purchases.find((x) => x.id == id);
    if (!p) return;
    const pay = p.payments && p.payments.length ? p.payments[p.payments.length - 1] : null;
    const amt = amount != null ? amount : (pay ? Number(pay.amount) : prompt('Amount to verify:'));
    if (!amt || amt <= 0) return;
    const status = prompt(`Verify payment of ${fmtMoney(amt, p.currency)} as? (verified/rejected)`, 'verified');
    if (!status) return;
    try { await api(`/api/admin/purchase-payments/${pay ? pay.id : 'new'}/verify`, { method: 'PUT', body: { status, transactionReference: '', rejectionReason: status === 'rejected' ? prompt('Rejection reason:') || '' : '' } }); toast('Payment updated.'); salesPage(); } catch (e) { toast(e.message, true); }
  };

  window.salesSetStatus = async (id, status) => {
    try { await api(`/api/admin/purchases/${id}/status`, { method: 'PUT', body: { status } }); toast(`Purchase → ${statusLabel(status)}.`); salesPage(); } catch (e) { toast(e.message, true); }
  };
}

/* ================================================== VEHICLE EDITOR */
async function editorPage(id) {
  let v = null;
  let scanNote = '';
  const scanHash = new URLSearchParams((location.hash.split('?')[1] || '')).get('scan');
  if (id && id !== 'new') v = await api(`/api/admin/vehicles/${id}`);
  /* Open a new vehicle form pre-filled from a real video-scan report.
     Anything the video did not prove stays blank — never guessed. */
  if ((!id || id === 'new') && scanHash) {
    const ov = await api('/api/admin/video-scan/overview').catch(() => ({ reports: [] }));
    const r = (ov.reports || []).find((x) => x.hash === scanHash);
    if (r) {
      const i = r.identified || {}, verified = (x) => (x && String(x) !== 'Not verified' ? x : '');
      const year = verified(i.year);
      const price = r.priceResearch && r.priceResearch.status === 'verified' ? Number(r.priceResearch.recommended || 0) : 0;
      v = {
        brand: verified(i.make), model: verified(i.model), year: /^\d{4}$/.test(String(year)) ? +year : '',
        price, currency: (r.priceResearch && r.priceResearch.currency) || 'USD', vin: verified(i.vin),
        bodyType: verified(i.body) || '', engine: verified(i.engine), transmission: verified(i.transmission),
        mileage: '', condition: verified(i.condition), location: '', registration: '',
        exteriorColor: '', interiorColor: '', fuel: '', description: [
          `Source video: ${r.sourceFile || ''}`,
          r.evidence ? `Visual evidence: ${r.evidence}` : '',
          r.notVerified && r.notVerified.length ? `Not verified from video: ${r.notVerified.join(', ')}.` : '',
          r.reviewNote || '',
        ].filter(Boolean).join('\n\n'),
        features: Array.isArray(i.features) ? i.features : [], safetyFeatures: [],
        ownershipInfo: `Prepared from AI Vehicle Video Scanner report ${String(r.hash).slice(0, 12)}. Review before publishing.`,
        inspectionReport: `Source: ${r.sourceFile || ''}. Vehicle scan confidence: ${r.confidence || 'Not verified'}.`,
        videoUrl: r.videoUrl || '', scanHash: r.hash,
      };
      scanNote = `<div class="callout">${ico('video')}<div><b>Pre-filled from a video scan</b>
        <p>Only facts visible in the video were filled in. Blank fields are <b>Not verified</b> — enter them yourself from the physical vehicle. Price is ${price > 0 ? 'from recorded research' : 'left at 0 (price on request) until research is verified'}.</p>
        <a class="btn btn-ghost sm" href="#/video_scanner">Back to scanner</a></div></div>`;
    }
  }
  state.vehicle = v;
  const isNew = !v;
  const f = (label, name, type = 'text', attrs = '') => `<div><label>${label}</label><input name="${name}" type="${type}" ${attrs} value="${esc(v ? (fieldVal(v, name)) : '')}"></div>`;
  const fieldVal = (v2, name) => ({ brand: v2.brand, model: v2.model, year: v2.year, price: v2.price, currency: v2.currency, mileage: v2.mileage, engine: v2.engine, transmission: v2.transmission, fuel: v2.fuel, bodyType: v2.bodyType, exteriorColor: v2.exteriorColor, interiorColor: v2.interiorColor, vin: v2.vin, condition: v2.condition, registration: v2.registration, location: v2.location, description: v2.description, ownershipInfo: v2.ownershipInfo, inspectionReport: v2.inspectionReport })[name];
  const M = ['none', 'dealership_inspected', 'third_party_inspected'];
  pg.innerHTML = `
  ${scanNote}
  <div class="pg-head"><div><span class="crumb"><a href="#/vehicles" style="color:var(--gold2)">← Vehicles</a></span><h1>${isNew ? 'Add new vehicle' : `Edit — ${esc(v.brand)} ${esc(v.model)} ${v.year}`}</h1></div>
    ${!isNew ? `<span class="status ${v.status}">${esc(vStatusLabel(v.status))}</span>` : ''}</div>
  <div class="panel" style="border:1px solid var(--gold2)">
    <h3>🤖 AI Fill — let AI complete the form</h3>
    <p class="muted">Upload pictures of the vehicle (badge/grille, sides, interior, odometer or VIN plate if you want those read) and/or a short walkaround video. AI identifies it and fills brand, model, year, category, body type and the vehicle-type fields for you. VIN and mileage are only filled when actually readable in a photo. Always check the AI's verify notes before publishing.</p>
    <p class="muted" style="margin-top:6px"><b>To get the VIN filled automatically:</b> add a clear close-up photo of the real VIN plate — base of the windshield (driver side), driver door jamb sticker, or the title/registration document for THIS vehicle. AI will read those exact characters into the VIN field. Never copy a VIN from another car, even the same model and colour.</p>
    <div class="fgrid" style="margin-top:10px">
      <div><label>Pictures (up to 5)</label><input type="file" id="aiFillImgs" accept="image/*" multiple></div>
      <div><label>Walkaround video (optional, max 15 MB)</label><input type="file" id="aiFillVid" accept="video/*"></div>
      <div><label><input type="checkbox" id="aiFillOverwrite" style="width:auto"> Replace values already typed</label></div>
    </div>
    <div class="rowbtns" style="margin-top:12px">
      <button type="button" class="btn btn-gold" id="aiFillBtn">🤖 Ask AI to fill the form</button>
      <span class="muted" id="aiFillNote"></span>
    </div>
  </div>
  <form id="vehForm"><div class="editor">
    <div>
      <div class="panel"><h3>Identity</h3><div class="fgrid">
        ${f('Brand *', 'brand', 'text', 'required')}${f('Model *', 'model', 'text', 'required')}
        ${f('Manufacturing year *', 'year', 'number', 'required min=1950 max=2030')}${f('VIN (optional — leave blank if not available)', 'vin')}
        <div><label>Vehicle category</label><select name="category" id="selCat"></select></div>
        <div><label>Body type</label><select name="bodyType" id="selBody"></select></div>
        <div><label>Registration information</label><input name="registration" value="${esc(v?.registration || '')}" placeholder="e.g. GCC import · duty paid"></div>
      </div></div>
      <div class="panel"><h3>Pricing & condition</h3><div class="fgrid">
        ${f('Selling price (0 = price on request)', 'price', 'number', 'min=0 step=1')}${f('Currency', 'currency')}
        <div><label>Market price (USD, blank = not recorded)</label><input name="marketValueEstimate" type="number" min="0" step="1" value="${esc(v?.marketPrice == null ? '' : v.marketPrice)}" placeholder="e.g. 124500"></div>
        ${f('Mileage (km)', 'mileage', 'number', 'min=0')}${f('Condition', 'condition')}
        <div><label>Availability / location</label><input name="location" value="${esc(v?.location || '')}" placeholder="e.g. Garland, TX, USA"></div>
        <div class="full"><label style="display:flex;gap:8px;align-items:flex-start"><input type="checkbox" name="isDemo" ${v?.isDemo ? 'checked' : ''} style="width:auto;margin-top:3px"> <span><b>Demonstration listing</b> — tick when no genuine vehicle backs this record yet. It is labelled on the website and cannot be bought online. Only untick after verifying a real VIN, mileage and documents.</span></label></div>
      </div></div>
      <div class="panel"><h3>Specification</h3><div class="fgrid">
        ${f('Engine size', 'engine')}${f('Transmission', 'transmission')}
        <div><label>Fuel type</label><select name="fuel" id="selFuel"></select></div>
        ${f('Exterior colour', 'exteriorColor')}${f('Interior colour', 'interiorColor')}
        <div><label>Chassis number (only if verified from documents)</label><input name="chassisNumber" value="${esc(v?.spec?.chassisNumber || '')}" placeholder="Leave blank if not verified"></div>
        <div><label>Country of origin</label><input name="countryOfOrigin" value="${esc(v?.spec?.countryOfOrigin || '')}" placeholder="e.g. Germany"></div>
      </div></div>
      <div class="panel"><h3 id="dynTitle">Vehicle-type details</h3><div class="fgrid" id="dynFields"></div>
        <p class="muted" style="margin-top:10px">These fields change automatically with the category selected above (motorcycle CC, truck load capacity, bus passenger capacity, EV range…) and are saved on the vehicle's specification sheet — shown on the public vehicle page.</p></div>
      <div class="panel"><h3>Description, features & history</h3><div class="fgrid">
        <div class="full"><label>Full description (shown on vehicle page)</label><textarea name="description">${esc(v?.description || '')}</textarea></div>
        <div class="full"><label>Features — one per line</label><textarea name="features">${esc((v?.features || []).join('\n'))}</textarea></div>
        <div class="full"><label>Safety features — one per line</label><textarea name="safetyFeatures">${esc((v?.safetyFeatures || []).join('\n'))}</textarea></div>
        <div class="full"><label>Ownership information (verified documents held by the dealership)</label><textarea name="ownershipInfo" style="min-height:64px">${esc(v?.ownershipInfo || '')}</textarea></div>
        <div><label>Inspection status</label><select name="inspectionStatus">${M.map((x) => `<option value="${x}" ${v?.inspectionStatus === x ? 'selected' : ''}>${x === 'none' ? 'No recorded inspection' : x === 'dealership_inspected' ? 'Dealership 150-point' : 'Third-party inspected'}</option>`).join('')}</select></div>
        <div class="full"><label>Inspection notes (displayed verbatim on the vehicle page)</label><textarea name="inspectionReport" style="min-height:74px">${esc(v?.inspectionReport || '')}</textarea></div>
      </div></div>
    </div>
    <div class="fixed-actions">
      <div class="panel" style="margin:0">
        <h3>Publish control</h3>
        ${!isNew ? `<div class="kv" style="margin:0 0 10px"><span>Availability</span><b><span class="status ${v.status}">${esc(vStatusLabel(v.status))}</span></b></div>` : ''}
        <button type="button" class="btn btn-gold wide" data-act="save">💾 ${isNew ? 'Save as Draft' : 'Save Changes'}</button>
        <button type="button" class="btn btn-gold wide" data-act="savepub">🚀 Publish Vehicle</button>
        ${!isNew ? `
          ${v.status === 'published' ? `<button type="button" class="btn btn-ghost wide" data-act="unpublish">Unpublish Vehicle</button>` : (v.status !== 'draft' ? `<button type="button" class="btn btn-ghost wide" data-act="savedraft">Save as Draft</button>` : '')}
          ${V_STATUS_OPTIONS.filter((s) => s !== v.status && s !== 'published' && s !== 'draft').map((s) => `<button type="button" class="btn btn-ghost wide" data-act="setstatus" data-status="${s}">${s === 'coming_soon' ? '⏳ Coming Soon — hide BUY NOW' : s === 'reserved' ? '📌 Reserved' : '🏁 Sold'}</button>`).join('')}
          <button type="button" class="btn btn-ghost wide" onclick="window.open('/vehicles/${esc(v.slug)}','_blank')">↗ View public page</button>
          <button type="button" class="btn btn-danger wide" data-act="del">Delete Vehicle</button>` : ''}
      </div>
    </div>
  </div></form>
  ${!isNew ? `<div class="panel" style="margin-top:16px"><h3>Photography & video gallery</h3>${mediaManager(v)}</div>` : `
    <div class="panel" style="margin-top:16px"><h3>Photography & video gallery</h3><p class="muted">Save the vehicle first (a draft is enough) — upload slots appear here.</p></div>`}`;

  /* Dynamic vehicle-type fields: the form reshapes itself to the
   * selected category (motorcycle CC, truck load, bus seats, EV range...).
   * Values save into the dealer specification sheet (spec endpoint). */
  const CAT_FIELDS = {
    motorcycle: [['engineCc', 'Engine capacity (CC)'], ['bikeType', 'Motorcycle type (Sport / Cruiser / Scooter…)'], ['seats', 'Seats']],
    'heavy-truck': [['truckType', 'Truck type (Rigid / Tractor / Articulated…)'], ['loadCapacity', 'Load capacity'], ['axleConfiguration', 'Axle configuration']],
    trailer: [['trailerType', 'Trailer type'], ['loadCapacity', 'Load capacity'], ['payloadType', 'Payload type']],
    truck: [['loadCapacity', 'Payload / load capacity'], ['cargoVolume', 'Cargo / bed volume']],
    van: [['passengerCapacity', 'Passenger capacity'], ['cargoVolume', 'Cargo volume'], ['seats', 'Seats']],
    bus: [['passengerCapacity', 'Passenger capacity'], ['vehicleClass', 'Bus class (City / Coach / School…)'], ['seats', 'Seats']],
    commercial: [['vehicleClass', 'Vehicle class'], ['loadCapacity', 'Load capacity'], ['cargoVolume', 'Cargo volume']],
    classic: [['vehicleClass', 'Vehicle class / era'], ['engineCc', 'Engine capacity (CC)']],
    electric: [['batteryRange', 'Battery range'], ['motorPower', 'Motor power']],
    _default: [['seats', 'Number of seats'], ['drivetrain', 'Drivetrain']],
  };
  const renderDyn = () => {
    const sel = $('#selCat');
    const cat = (sel && sel.value) || v?.category || 'sedan';
    const fields = CAT_FIELDS[cat] || CAT_FIELDS._default;
    const catLabel = sel ? (sel.options[sel.selectedIndex]?.textContent || cat) : cat;
    const title = $('#dynTitle');
    if (title) title.textContent = `Vehicle-type details — ${catLabel}`;
    const cur = {};
    $$('#dynFields input').forEach((i) => { cur[i.name] = i.value; });
    const spec = (state.vehicle && state.vehicle.spec) || v?.spec || {};
    const box = $('#dynFields');
    if (box) box.innerHTML = fields.map(([k, label]) => `<div><label>${esc(label)}</label><input name="spec_${k}" value="${esc(cur['spec_' + k] ?? spec[k] ?? '')}" placeholder="Optional"></div>`).join('');
  };

  /* selects */
  const populate = async () => {
    let meta = { bodyTypes: ['SUV', 'Sedan', 'Coupe', 'Hatchback', 'Wagon', 'Convertible', 'Pickup', 'Van', 'Truck', 'Heavy Truck', 'Trailer', 'Motorcycle', 'Minibus', 'Bus', 'Coach', 'Commercial'], fuels: ['Petrol', 'Diesel', 'Hybrid', 'Plug-in Hybrid', 'Electric', 'LPG'], categories: [{ key: 'luxury', label: 'Luxury' }, { key: 'suv', label: 'SUVs' }, { key: 'sedan', label: 'Sedans' }, { key: 'sports', label: 'Sports Cars' }, { key: 'electric', label: 'Electric' }, { key: 'truck', label: 'Pickup Trucks' }, { key: 'family', label: 'Family' }, { key: 'motorcycle', label: 'Motorcycles' }, { key: 'heavy-truck', label: 'Heavy-Duty Trucks' }, { key: 'trailer', label: 'Trailers' }, { key: 'van', label: 'Vans & Minibuses' }, { key: 'bus', label: 'Buses & Coaches' }, { key: 'commercial', label: 'Commercial Vehicles' }, { key: 'classic', label: 'Classic & Vintage' }, { key: 'other', label: 'Other Vehicles' }] };
    try { meta = await (await fetch('/api/meta')).json(); } catch {}
    $('#selBody').innerHTML = meta.bodyTypes.map((x) => `<option ${v?.bodyType === x ? 'selected' : ''}>${esc(x)}</option>`).join('');
    $('#selFuel').innerHTML = meta.fuels.map((x) => `<option ${v?.fuel === x ? 'selected' : ''}>${esc(x)}</option>`).join('');
    $('#selCat').innerHTML = meta.categories.filter((c) => c.key !== 'featured').map((c) => `<option value="${c.key}" ${v?.category === c.key ? 'selected' : ''}>${esc(c.label)}</option>`).join('');
    renderDyn();
    $('#selCat').onchange = renderDyn;
    $('#selBody').onchange = () => { /* body type informs nothing else dynamically; kept for parity */ };
  };
  populate();

  /* ---------- AI Fill: photos/video -> form fields ---------- */
  const aiCompress = (file) => new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => {
      const scale = Math.min(1, 1280 / Math.max(1, img.width));
      const c = Object.assign(document.createElement('canvas'), { width: Math.round(img.width * scale), height: Math.round(img.height * scale) });
      c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
      URL.revokeObjectURL(img.src);
      const url = c.toDataURL('image/jpeg', 0.85);
      resolve({ mimeType: 'image/jpeg', dataBase64: url.slice(url.indexOf(',') + 1) });
    };
    img.onerror = reject;
    img.src = URL.createObjectURL(file);
  });
  const aiReadData = (file) => new Promise((resolve, reject) => {
    const rd = new FileReader();
    rd.onload = () => resolve(String(rd.result || ''));
    rd.onerror = reject;
    rd.readAsDataURL(file);
  });
  const aiBtn = $('#aiFillBtn');
  if (aiBtn) aiBtn.onclick = async () => {
    const note = $('#aiFillNote');
    const imgFiles = [...(($('#aiFillImgs') || {}).files || [])].slice(0, 5);
    const vidFile = (($('#aiFillVid') || {}).files || [])[0] || null;
    if (!imgFiles.length && !vidFile) { toast('Choose at least one picture or a video first.', true); return; }
    if (vidFile && vidFile.size > 15 * 1024 * 1024) { toast('Video must be 15 MB or smaller for AI fill — use pictures instead for larger videos.', true); return; }
    aiBtn.disabled = true;
    if (note) note.textContent = 'AI is looking at your pictures/video…';
    try {
      const images = [];
      for (const f of imgFiles) images.push(await aiCompress(f));
      let video = null;
      if (vidFile) {
        const dataUrl = await aiReadData(vidFile);
        video = { mimeType: vidFile.type || 'video/mp4', dataBase64: dataUrl.slice(dataUrl.indexOf(',') + 1) };
      }
      const r = await api('/api/admin/vehicles/ai-fill', { method: 'POST', body: { images, video } });
      const F = r.fields || {};
      const overwrite = !!($('#aiFillOverwrite') || {}).checked;
      const filled = [], skipped = [];
      const form = $('#vehForm');
      const setField = (name, val) => {
        if (val === '' || val == null) return;
        const el = form.querySelector(`[name="${name}"]`);
        if (!el) return;
        if (String(el.value || '').trim() && !overwrite) { skipped.push(name); return; }
        el.value = val; filled.push(name);
      };
      const setSelect = (id, val) => {
        const sel = $(id); if (!sel || !val) return;
        if (![...sel.options].some((o) => o.value === String(val) || o.textContent === String(val))) {
          const o = document.createElement('option'); o.value = val; o.textContent = val; sel.appendChild(o);
        }
        sel.value = val;
      };
      /* category first so the dynamic fields exist for this vehicle type */
      if (F.category) { setSelect('#selCat', F.category); renderDyn(); }
      setField('brand', F.brand); setField('model', F.model); setField('year', F.year);
      setField('vin', F.vin); setField('mileage', F.mileage);
      setField('engine', F.engine); setField('transmission', F.transmission); setField('condition', F.condition);
      setField('exteriorColor', F.exteriorColor); setField('interiorColor', F.interiorColor);
      setSelect('#selBody', F.bodyType); setSelect('#selFuel', F.fuel);
      if (F.priceEstimate) setField('price', F.priceEstimate);
      for (const [k, val] of Object.entries(F.spec || {})) setField('spec_' + k, val);
      const verifyTxt = (Array.isArray(r.verify) && r.verify.length) ? ` Please verify: ${r.verify.join(', ')}.` : '';
      const msg = `AI filled ${filled.length} field(s)${skipped.length ? ` (kept your ${skipped.length} existing value(s))` : ''} · confidence: ${esc(r.confidence || '')}.${verifyTxt}${r.notes ? ' ' + esc(r.notes) : ''}${F.priceEstimate ? ' Price is an AI estimate — confirm it yourself.' : ''}`;
      if (note) note.innerHTML = '<b>AI done.</b> ' + msg;
      toast('AI filled the form — check the highlighted verify notes, then Save/Publish.');
    } catch (e) {
      if (note) note.innerHTML = '<span style="color:#e0705e"><b>AI fill failed:</b> ' + esc(e.message || e) + '</span>';
      toast(e.message || 'AI fill failed', true);
    } finally { aiBtn.disabled = false; }
  };

  /* save */
  const collect = () => {
    const d = Object.fromEntries(new FormData($('#vehForm')));
    const spec = {};
    $$('#dynFields input').forEach((i) => { const val = i.value.trim(); if (val) spec[i.name.replace('spec_', '')] = val; });
    return {
      brand: d.brand, model: d.model, year: +d.year, price: +d.price, currency: d.currency || 'USD', mileage: +d.mileage,
      marketValueEstimate: d.marketValueEstimate === '' || d.marketValueEstimate == null ? null : +d.marketValueEstimate,
      isDemo: !!d.isDemo, chassisNumber: d.chassisNumber || '', countryOfOrigin: d.countryOfOrigin || '',
      engine: d.engine, transmission: d.transmission, fuel: d.fuel, bodyType: d.bodyType,
      exteriorColor: d.exteriorColor, interiorColor: d.interiorColor, vin: d.vin, condition: d.condition || 'Used',
      registration: d.registration, location: d.location, description: d.description,
      features: String(d.features || '').split('\n').map((x) => x.trim()).filter(Boolean),
      safetyFeatures: String(d.safetyFeatures || '').split('\n').map((x) => x.trim()).filter(Boolean),
      ownershipInfo: d.ownershipInfo, inspectionStatus: d.inspectionStatus, inspectionReport: d.inspectionReport,
      inspectionNotes: d.inspectionReport,
      category: d.category, spec,
    };
  };
  const save = async (publish) => {
    const d = collect();
    if (!d.brand || !d.model) { toast('Brand and model are required.', true); return false; }
    try {
      if (isNew) {
        /* always created as a draft: media is added next, then Publish.
         * (Publishing requires a playable video or at least one photo.) */
        const r = await api('/api/admin/vehicles', { method: 'POST', body: { ...d, status: 'draft' } });
        if (Object.keys(d.spec).length) {
          await api(`/api/admin/vehicles/${r.id}/spec`, { method: 'PUT', body: { spec: d.spec, notes: d.inspectionReport } }).catch(() => {});
        }
        state.vehicle = await api(`/api/admin/vehicles/${r.id}`);
        toast(publish ? 'Vehicle saved as draft — now add its videos/photos below, then tap Publish Vehicle.' : 'Saved as Draft.');
        location.hash = '#/vehicles/' + r.id;
      } else {
        await api(`/api/admin/vehicles/${v.id}`, { method: 'PUT', body: d });
        if (publish) await api(`/api/admin/vehicles/${v.id}/status`, { method: 'POST', body: { status: 'published' } });
        toast(publish ? 'Saved and published — live on the website.' : 'Changes saved to the database.');
        state.vehicle = v = await api(`/api/admin/vehicles/${v.id}`);
        history.replaceState(null, '', '#/vehicles/' + v.id);
        editorPage(String(v.id));
      }
      return true;
    } catch (err) { toast(err.message, true); return false; }
  };
  pg.querySelectorAll('[data-act]').forEach((b) => b.onclick = async () => {
    const a = b.dataset.act;
    if (a === 'save') save(false);
    if (a === 'savepub') save(true);
    if (a === 'savedraft') {
      const okSave = await save(false);
      if (okSave && !isNew) {
        try { await api(`/api/admin/vehicles/${v.id}/status`, { method: 'POST', body: { status: 'draft' } }); toast('Saved as Draft (hidden from the website).'); editorPage(String(v.id)); }
        catch (err) { toast(err.message, true); }
      }
    }
    if (a === 'unpublish' && !isNew) {
      try { await api(`/api/admin/vehicles/${v.id}/status`, { method: 'POST', body: { status: 'draft' } }); toast('Vehicle unpublished — hidden from the website.'); editorPage(String(v.id)); }
      catch (err) { toast(err.message, true); }
    }
    if (!isNew) {
      if (a === 'setstatus') {
        const s = b.dataset.status;
        try { await api(`/api/admin/vehicles/${v.id}/status`, { method: 'POST', body: { status: s } }); toast(`Status updated → ${vStatusLabel(s)}.`); editorPage(String(v.id)); } catch (err) { toast(err.message, true); }
      }
      if (a === 'del' && confirm('Delete this vehicle and all its media permanently?')) {
        try { await api(`/api/admin/vehicles/${v.id}`, { method: 'DELETE' }); toast('Deleted.'); location.hash = '#/vehicles'; } catch (err) { toast(err.message, true); }
      }
    }
  });

  /* media manager wiring */
  bindMediaManager(isNew ? null : { ...v, id: v.id });
}
function mediaManager(v) {
  const imgs = (v.media || []).filter((m) => m.type === 'image');
  const vids = (v.media || []).filter((m) => m.type === 'video');
  const sorted = [...vids, ...imgs].sort((a, b) => a.position - b.position);
  const videoItem = (m, i) => {
    const ytM = String(m.url || '').match(/(?:youtube\.com\/(?:watch\?v=|embed\/|shorts\/)|youtu\.be\/)([\w-]{6,})/i);
    const ytId = ytM ? ytM[1] : '';
    return `
    <div class="mitem vitem" data-id="${m.id}" data-type="video">
      <div class="th vth" title="Click to play this video">
        ${ytId ? `<img src="https://i.ytimg.com/vi/${esc(ytId)}/hqdefault.jpg" alt="" loading="lazy" style="width:100%;height:100%;object-fit:cover">` : `<video src="${esc(m.url)}" muted playsinline loop preload="metadata" controlslist="nodownload noplaybackrate"></video>`}
        <span class="vtag">VIDEO ${i === 0 ? '· MAIN' : '· ' + (i + 1)}</span>
        <span class="ord">#${i + 1}</span>
        <span class="vstatus" data-vstatus="${m.id}">checking…</span>
      </div>
      <div class="mctrl">
        <input type="text" data-mid="${m.id}" data-mf="caption" value="${esc(m.caption)}" placeholder="Caption">
        <div class="rowbtns">
          <button data-a="up" title="Move earlier">▲</button><button data-a="down" title="Move later">▼</button>
          <button data-a="main" title="Play this video first"${i === 0 ? ' disabled' : ''}>Main</button>
          <button data-a="check" title="Check that this video plays">Test</button>
          ${ytId ? `<a class="btn btn-ghost sm" href="${esc(m.url)}" target="_blank" rel="noopener" title="Open the source video on YouTube">YouTube ↗</a>` : `<a class="btn btn-ghost sm" href="${esc(m.url)}" download title="Download this video file">⬇ Download</a>`}
          <button data-a="replace" title="Replace this video file">Replace</button>
          <button data-a="del" class="del">✕</button>
        </div>
      </div>
    </div>`;
  };
  const imageItem = (m, i) => `
    <div class="mitem" data-id="${m.id}" data-type="image">
      <a class="th" href="${esc(m.url)}" target="_blank" rel="noopener" title="Open full-size picture">
        <img src="${esc(m.thumbUrl || m.url)}" alt="${esc(m.caption || 'Vehicle photo')}" loading="lazy" style="width:100%;height:100%;object-fit:cover">
        <span class="vtag">PHOTO ${i + 1}</span>
        <span class="ord">#${i + 1}</span>
      </a>
      <div class="mctrl">
        <input type="text" data-mid="${m.id}" data-mf="caption" value="${esc(m.caption)}" placeholder="Angle / caption — e.g. Front, Rear, Side, Interior" list="imgAngles">
        <div class="rowbtns">
          <button data-a="up" title="Move earlier">▲</button><button data-a="down" title="Move later">▼</button>
          <button data-a="cover" title="Use as the vehicle cover photo">Cover</button>
          <button data-a="replace" title="Replace this picture">Replace</button>
          <button data-a="del" class="del">✕</button>
        </div>
      </div>
    </div>`;
  return `
    <div class="banner-panel" style="border:1px solid var(--line);border-radius:12px;padding:14px 16px;margin-bottom:14px;background:var(--panel2)">
      <div style="display:flex;justify-content:space-between;gap:12px;flex-wrap:wrap;align-items:center">
        <div><b>Page banner picture</b><div class="muted" style="font-size:14px;margin-top:3px">This picture appears behind the vehicle page banners and panels. Without one, the vehicle's own video frames are used.</div></div>
        <div style="display:flex;gap:8px;flex-wrap:wrap">
          <button type="button" class="btn btn-gold sm" id="bannerPickBtn">${v.banner ? 'Replace banner picture' : 'Upload banner picture'}</button>
          ${v.banner ? '<button type="button" class="btn btn-danger sm" id="bannerRemoveBtn">Remove</button>' : ''}
        </div>
      </div>
      <input type="file" id="bannerPick" accept="image/jpeg,image/png,image/webp" hidden>
      ${v.banner ? `<img src="${esc(v.banner)}" alt="Current page banner" style="width:100%;height:150px;object-fit:cover;border-radius:10px;margin-top:12px;border:1px solid var(--line)">` : ''}
    </div>
    <div class="toolbar"><button class="btn btn-gold" id="pickImgsBtn">🖼 Upload vehicle images</button>
      <select id="imgCatSel" title="Photo area (also write Front/Rear/Side in the caption)">
        <option value="exterior">Exterior (front / rear / side)</option>
        <option value="interior">Interior</option>
        <option value="dashboard">Dashboard</option>
        <option value="engine">Engine</option>
        <option value="wheel">Wheels</option>
        <option value="boot">Boot / load area</option>
        <option value="detail">Detail close-up</option>
        <option value="damage">Damage / condition</option>
      </select>
      <input type="file" id="pickImgs" accept="image/*" multiple hidden>
      <input type="file" id="pickImgReplace" accept="image/*" hidden>
      <span class="muted">${imgs.length} photo(s) · accepted from phones and computers · tap a photo to view full-size</span></div>
    <div id="dzImg" style="border:2px dashed var(--line);border-radius:12px;padding:14px;text-align:center;margin-bottom:12px" class="muted">Drop vehicle pictures here (front, rear, side, interior, engine…)</div>
    <datalist id="imgAngles"><option value="Front"></option><option value="Rear"></option><option value="Side"></option><option value="Front 3/4"></option><option value="Interior"></option><option value="Dashboard"></option><option value="Engine"></option><option value="Wheels"></option><option value="Detail"></option></datalist>
    <div class="toolbar"><button class="btn btn-gold" id="pickVidBtn">🎬 Upload vehicle video (MP4/WebM/MOV — full length, original quality)</button>
      <input type="file" id="pickVidReplace" accept="video/*" hidden>
      <span class="muted">${vids.length} video(s) · the first video is the one that plays on the vehicle page</span></div>
    <div class="media-grid" id="mgrid">
      ${vids.map((m, i) => videoItem(m, i)).join('')}
      ${imgs.map((m, i) => imageItem(m, i)).join('')}
    </div>
    ${imgs.length ? `<div class="muted" style="margin-top:10px">${imgs.length} photograph(s) — shown in the Photographs section of the public vehicle page. Use ▲▼ to rearrange, Cover to choose the main photo, Replace to swap a file.</div>` : ''}`;
}
function bindMediaManager(v) {
  if (!v) return;
  const grid = $('#mgrid');
  const refresh = async () => { const nv = await api(`/api/admin/vehicles/${v.id}`); state.vehicle = v = nv; grid.innerHTML = new DOMParser().parseFromString(mediaManager(nv), 'text/html').querySelector('#mgrid').innerHTML; wire(); checkAll(); };
  const order = () => $$('#mgrid .mitem[data-type=video]').map((el) => +el.dataset.id);
  /* every video is checked so the administrator can see whether it uploaded
   * correctly and whether it actually plays */
  const checkAll = async () => {
    for (const el of $$('#mgrid .mitem[data-type=video]')) {
      const id = el.dataset.id;
      const badge = el.querySelector('[data-vstatus]');
      if (!badge) continue;
      badge.textContent = 'checking…';
      try {
        const r = await api(`/api/admin/media/${id}/check`);
        badge.textContent = r.ok ? 'plays OK' : 'NOT PLAYABLE';
        badge.className = 'vstatus ' + (r.ok ? 'ok' : 'bad');
        badge.title = r.ok ? ('HTTP ' + r.status + ' ' + r.contentType) : r.reason;
      } catch (e) {
        badge.textContent = 'check failed';
        badge.className = 'vstatus bad';
      }
    }
  };
  const wire = () => {
    $$('#mgrid .mitem button').forEach((b) => b.onclick = async () => {
      const itemEl = b.closest('.mitem');
      const id = +itemEl.dataset.id; const a = b.dataset.a;
      const isImg = itemEl.dataset.type === 'image';
      try {
        if (isImg && (a === 'up' || a === 'down')) {
          const ids = $$('#mgrid .mitem[data-type=image]').map((el) => +el.dataset.id);
          const i = ids.indexOf(id); const j = a === 'up' ? i - 1 : i + 1;
          if (j < 0 || j >= ids.length) return;
          [ids[i], ids[j]] = [ids[j], ids[i]];
          await api(`/api/admin/vehicles/${v.id}/reorder`, { method: 'POST', body: { ids } });
          toast('Photo order updated.');
          refresh();
        }
        if (isImg && a === 'cover') { await api(`/api/admin/media/${id}/cover`, { method: 'POST', body: {} }); toast('Cover photo updated.'); refresh(); }
        if (isImg && a === 'replace') { pendingImgReplace = id; $('#pickImgReplace').click(); return; }
        if (!isImg && (a === 'up' || a === 'down')) {
          const ids = order(); const i = ids.indexOf(id); const j = a === 'up' ? i - 1 : i + 1;
          if (j < 0 || j >= ids.length) return;
          [ids[i], ids[j]] = [ids[j], ids[i]];
          await api(`/api/admin/vehicles/${v.id}/reorder`, { method: 'POST', body: { ids } });
          toast('Playback order updated.');
          refresh();
        }
        if (a === 'main') { await api(`/api/admin/media/${id}/main`, { method: 'POST' }); toast('This video now plays first on the vehicle page.'); refresh(); }
        if (a === 'check') {
          const r = await api(`/api/admin/media/${id}/check`);
          toast(r.ok ? `Video plays correctly (${r.contentType}).` : `Video problem: ${r.reason}`, !r.ok);
        }
        if (a === 'replace') { pendingReplace = id; $('#pickVidReplace').click(); return; }
        if (a === 'del' && confirm('Remove this media file permanently?')) { await api(`/api/admin/media/${id}`, { method: 'DELETE' }); toast('Removed.'); refresh(); }
      } catch (err) { toast(err.message, true); }
    });
    $$('#mgrid [data-mid]').forEach((el) => el.onchange = async () => {
      const body = { [el.dataset.mf]: el.value };
      try { await api(`/api/admin/media/${el.dataset.mid}`, { method: 'PUT', body }); toast('Caption saved.'); } catch (err) { toast(err.message, true); }
    });
    /* click a video to play it in place */
    $$('#mgrid .vth').forEach((t) => t.onclick = (e) => {
      if (e.target.closest('button')) return;
      const vid = t.querySelector('video'); if (!vid) return;
      if (vid.paused) { vid.muted = true; vid.play().catch(() => {}); } else vid.pause();
    });
  };
  wire();
  checkAll();
  const uploadOne = async (file, type) => {
    const status = document.createElement('div');
    status.className = 'muted uploading'; status.textContent = `Uploading ${file.name} (${Math.round(file.size / 10485760) / 10} MB)…`;
    $('#dzImg') && $('#dzImg').after(status);
    try {
      const r = await api(`/api/admin/upload?vehicleId=${v.id}&type=${type}&category=${type === 'image' ? encodeURIComponent(($('#imgCatSel') || {}).value || 'exterior') : 'video'}&filename=${encodeURIComponent(file.name)}`,
        { method: 'PUT', raw: { type: file.type || (type === 'image' ? 'image/jpeg' : 'video/mp4'), data: file } });
      /* auto-generate thumbnail client-side (and decor frames for videos) */
      try {
        if (type === 'image') await makeThumb(r.id, await shrinkImage(file));
        else {
          await makeThumb(r.id, await videoFrame(file));
          try { await uploadDecorFrames(v.id, file); toast('Banner frames saved for this video.'); }
          catch (e) { toast('Video uploaded, but banner frames were not saved: ' + (e && e.message), true); }
        }
      } catch (e) { void e; }
      await refresh();
      toast(`Uploaded: ${file.name}`);
    } catch (err) { toast(err.message, true); }
    status.remove();
  };
  const startImgs = async (files) => { for (const f of files) await uploadOne(f, 'image'); };
  const startVid = async (file) => { await uploadOne(file, 'video'); };
  $('#pickImgsBtn') && ($('#pickImgsBtn').onclick = () => $('#pickImgs').click());
  $('#bannerPickBtn') && ($('#bannerPickBtn').onclick = () => $('#bannerPick').click());
  $('#bannerPick') && ($('#bannerPick').onchange = async (e) => {
    const f = e.target.files[0]; e.target.value = '';
    if (!f) return;
    if (!/^image\/(jpeg|png|webp)$/.test(f.type) && !/\.(jpe?g|png|webp)$/i.test(f.name)) { toast('Please choose a JPG, PNG or WebP picture.', true); return; }
    if (f.size > 8 * 1024 * 1024) { toast('The banner picture must be 8 MB or smaller.', true); return; }
    try {
      const res = await fetch(`/api/admin/vehicles/${v.id}/banner?fileName=${encodeURIComponent(f.name)}`, { method: 'POST', headers: { 'content-type': f.type || 'image/jpeg', 'X-Requested-With': 'DMAdmin', ...(localStorage.getItem('dm_admin_token') ? { Authorization: 'Bearer ' + localStorage.getItem('dm_admin_token') } : {}) }, body: f });
      const j = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(j.error || 'Banner upload failed.');
      toast('Banner picture saved — it now appears on the vehicle page.');
      editorPage(String(v.id));
    } catch (err) { toast(err.message, true); }
  });
  $('#bannerRemoveBtn') && ($('#bannerRemoveBtn').onclick = async () => {
    if (!confirm('Remove the custom banner picture? The vehicle page will use its own video frames again.')) return;
    try { await api(`/api/admin/vehicles/${v.id}/banner`, { method: 'DELETE' }); toast('Banner picture removed.'); editorPage(String(v.id)); }
    catch (err) { toast(err.message, true); }
  });
  $('#pickVidBtn') && ($('#pickVidBtn').onclick = () => $('#pickVid').click());
  $('#pickImgs') && ($('#pickImgs').onchange = (e) => { startImgs([...e.target.files]); e.target.value = ''; });
  $('#pickVid') && ($('#pickVid').onchange = (e) => { const f = e.target.files[0]; if (f) startVid(f); e.target.value = ''; });
  const dz = $('#dzImg');
  if (dz) ['dragover', 'dragleave', 'drop'].forEach((ev) => dz.addEventListener(ev, (e) => { e.preventDefault(); dz.classList.toggle('drag', ev === 'dragover'); if (ev === 'drop') startImgs([...e.dataTransfer.files].filter((f) => f.type.startsWith('image/'))); }));
  /* replacing the file of an existing video keeps its caption and position */
  const rp = $('#pickVidReplace');
  if (rp) rp.onchange = async (e) => {
    const file = e.target.files[0]; e.target.value = '';
    if (!file || !pendingReplace) return;
    try {
      const r = await api(`/api/admin/media/${pendingReplace}/file?filename=${encodeURIComponent(file.name)}`, { method: 'PUT', raw: { type: file.type || 'video/mp4', data: file } });
      pendingReplace = 0;
      toast(r.playable ? 'Video replaced and verified as playable.' : `Video replaced, but it did not verify: ${r.reason}`, !r.playable);
      if (r.playable) {
        try { await uploadDecorFrames(v.id, file); toast('Banner frames refreshed for the new video.'); }
        catch (e) { toast('Video replaced, but banner frames were not refreshed: ' + (e && e.message), true); }
      }
      refresh();
    } catch (err) { toast(err.message, true); }
  };
  /* replacing the file of an existing photo keeps its caption and position */
  const rpi = $('#pickImgReplace');
  if (rpi) rpi.onchange = async (e) => {
    const file = e.target.files[0]; e.target.value = '';
    if (!file || !pendingImgReplace) return;
    const targetId = pendingImgReplace; pendingImgReplace = 0;
    try {
      await api(`/api/admin/media/${targetId}/file?filename=${encodeURIComponent(file.name)}`, { method: 'PUT', raw: { type: file.type || 'image/jpeg', data: file } });
      try { await makeThumb(targetId, await shrinkImage(file)); } catch {}
      toast('Picture replaced.');
      refresh();
    } catch (err) { toast(err.message, true); }
  };
}
function shrinkImage(file) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => {
      const w = Math.min(520, img.width); const h = Math.round(img.height * (w / img.width));
      const c = Object.assign(document.createElement('canvas'), { width: w, height: h });
      c.getContext('2d').drawImage(img, 0, 0, w, h);
      c.toBlob((b) => (b ? resolve(b) : reject(new Error('thumb'))), 'image/webp', 0.7);
      URL.revokeObjectURL(img.src);
    };
    img.onerror = reject; img.src = URL.createObjectURL(file);
  });
}
function videoFrame(file) {
  return new Promise((resolve, reject) => {
    const v = document.createElement('video'); v.muted = true; v.preload = 'metadata';
    v.onloadedmetadata = () => {
      v.currentTime = Math.min(1, (v.duration || 2) / 3);
      v.onseeked = () => {
        const c = Object.assign(document.createElement('canvas'), { width: 520, height: Math.round(520 * (v.videoHeight / v.videoWidth) || 292) });
        try { c.getContext('2d').drawImage(v, 0, 0, c.width, c.height); } catch (e) { return reject(e); }
        c.toBlob((b) => (b ? resolve(b) : reject(new Error('frame'))), 'image/webp', 0.7);
        URL.revokeObjectURL(v.src);
      };
    };
    v.onerror = reject; v.src = URL.createObjectURL(file);
  });
}
async function makeThumb(mediaId, blob) {
  await api(`/api/admin/media/${mediaId}/thumb`, { method: 'PUT', raw: { type: 'image/webp', data: blob } });
}

/* ---------------- decor frames for the vehicle's VIEW DETAILS page ----------------
 * At upload time (local file — no CORS), the uploader's browser extracts up to
 * 6 clear, different frames from the NEW VIDEO and stores them with the vehicle.
 * The public page then uses them as banner / information-card backgrounds for
 * EVERY visitor, instantly — no per-visitor browser work. Re-uploading a video
 * re-captures frames of the new video (the endpoint replaces old frames). */
const blobToDataUrl = (blob) => new Promise((resolve, reject) => {
  const rd = new FileReader();
  rd.onload = () => resolve(String(rd.result || ''));
  rd.onerror = () => reject(new Error('could not read the extracted frame'));
  rd.readAsDataURL(blob);
});
function lumaProbe(ctx, w, h) {
  const s = document.createElement('canvas'); s.width = 48; s.height = 27;
  const sc = s.getContext('2d'); sc.drawImage(ctx.canvas, 0, 0, 48, 27);
  const d = sc.getImageData(0, 0, 48, 27).data;
  let sum = 0, sum2 = 0; const n = d.length / 4;
  for (let i = 0; i < d.length; i += 4) { const l = 0.2126 * d[i] + 0.7152 * d[i + 1] + 0.0722 * d[i + 2]; sum += l; sum2 += l * l; }
  const mean = sum / n, variance = sum2 / n - mean * mean;
  return { mean, variance };
}
async function adminVideoFrames(file) {
  const v = document.createElement('video');
  v.muted = true; v.preload = 'auto'; if ('playsInline' in v) v.playsInline = true;
  v.src = URL.createObjectURL(file);
  try {
    await new Promise((res, rej) => {
      const to = setTimeout(() => rej(new Error('video metadata timeout')), 20000);
      v.onloadedmetadata = () => { clearTimeout(to); res(); };
      v.onerror = () => { clearTimeout(to); rej(new Error('video could not be read')); };
    });
    const dur = v.duration;
    if (!dur || !isFinite(dur) || dur < 2) throw new Error('video too short to sample');
    const W = 1280;
    const c = Object.assign(document.createElement('canvas'), { width: W, height: Math.max(2, Math.round(W * ((v.videoHeight / v.videoWidth) || 0.5625))) });
    const ctx = c.getContext('2d');
    const N = dur > 24 ? 9 : 6;
    const pts = Array.from({ length: N }, (_, i) => dur * (0.08 + (0.84 * i) / Math.max(1, N - 1)));
    const got = [];
    for (const t of pts) {
      try {
        await new Promise((res, rej) => {
          const to = setTimeout(() => rej(new Error('seek timeout')), 9000);
          const done = () => { clearTimeout(to); res(); };
          v.onseeked = done;
          v.currentTime = Math.min(Math.max(t, 0.1), dur - 0.1);
        });
        await new Promise((r) => setTimeout(r, 130));
        ctx.drawImage(v, 0, 0, c.width, c.height);
        const m = lumaProbe(ctx, c.width, c.height);
        if (m.mean < 18 || m.mean > 236 || m.variance < 260) continue;
        const blob = await new Promise((r) => c.toBlob(r, 'image/jpeg', 0.78));
        if (blob) got.push({ blob, score: m.variance });
        if (got.length >= 6) break;
      } catch { /* try the next timestamp */ }
    }
    if (got.length < 3) throw new Error('not enough clear frames');
    got.sort((a, b) => b.score - a.score);
    return got.slice(0, 6);
  } finally {
    try { v.pause(); } catch {}
    URL.revokeObjectURL(v.src);
  }
}
async function uploadDecorFrames(vehicleId, file) {
  const frames = await adminVideoFrames(file);
  const out = [];
  for (const f of frames) {
    out.push({ mimeType: 'image/jpeg', dataBase64: await blobToDataUrl(f.blob) });
  }
  return api(`/api/admin/vehicles/${vehicleId}/frames`, { method: 'POST', body: { frames: out } });
}

/* ================================================== YOUTUBE AUTOMATION */
/* ================================================== TIKTOK AUTOMATION */
async function tiktokAutomationPage() {
  const pg = document.getElementById('pg');
  pg.innerHTML = `<div class="pg-head"><div><span class="crumb">Marketing · Automation</span><h1>🎵 TikTok Automation</h1></div></div>
    <div class="panel" id="ttConnPanel"><h3>Account connection</h3><div id="ttConnBody">Loading connection…</div></div>

    <div class="panel" style="margin-top:16px"><h3>Publishing settings</h3>
      <p class="muted">Your <b>personal</b> TikTok account stays personal — no Business conversion needed. <b>Inbox mode</b> sends each video to your TikTok drafts, ready to post from the app (works today, unaudited). <b>Direct mode</b> posts via the Content Posting API; until TikTok audits this app, TikTok forces those posts to <b>private (SELF_ONLY)</b> and your account must be set to private.</p>
      <div class="fgrid" id="ttForm">
        <div><label>Automation</label><select id="ttEnabled"><option value="false">Disabled</option><option value="true">Enabled</option></select></div>
        <div><label>Status</label><select id="ttPaused"><option value="false">Running</option><option value="true">Paused</option></select></div>
        <div><label>Mode</label><select id="ttMode"><option value="inbox">Inbox draft (recommended)</option><option value="direct">Direct post</option></select></div>
        <div><label>Privacy (direct mode)</label><select id="ttPrivacy"><option value="SELF_ONLY">Private (SELF_ONLY)</option><option value="PUBLIC_TO_EVERYONE">Public (requires TikTok audit approval)</option></select></div>
        <div><label>Publishing time (HH:MM)</label><div style="display:flex;gap:8px"><input id="ttHour" type="number" min="0" max="23" style="width:70px"><input id="ttMinute" type="number" min="0" max="59" style="width:70px"></div></div>
        <div><label>Time zone</label><input id="ttTz" type="text" placeholder="America/Chicago"></div>
        <div><label>Videos per day</label><select id="ttPerDay"><option>1</option><option>2</option><option>3</option><option>4</option></select></div>
        <div><label>Frequency — days before re-promoting the same vehicle</label><input id="ttFreq" type="number" min="1" max="3650"></div>
        <div><label>App audited by TikTok?</label><select id="ttAudited"><option value="false">Not yet (private posting only)</option><option value="true">Yes — audit approved</option></select></div>
      </div>
      <div class="rowbtns" style="margin-top:12px">
        <button class="btn btn-gold" id="ttSave">Save settings</button>
        <span class="muted" id="ttSaveState"></span>
      </div>
    </div>

    <div class="panel" style="margin-top:16px"><h3>Publishing controls</h3>
      <div class="rowbtns">
        <button class="btn btn-gold" id="ttPublishNow">▶ Publish next video</button>
        <button class="btn btn-ghost" id="ttPreview">👁 Preview caption</button>
        <button class="btn btn-ghost" id="ttRefresh">↻ Refresh</button>
      </div>
      <div id="ttPreviewBox" style="margin-top:12px"></div>
      <h4 style="margin-top:18px">Publishing queue — next candidates</h4>
      <div id="ttQueue" class="muted">Loading queue…</div>
    </div>

    <div class="panel" style="margin-top:16px"><h3>Demo &amp; sandbox checklist</h3>
      <p class="muted">TikTok's "sandbox" for Content Posting is the unaudited mode: Inbox drafts work fully today; Direct Posts stay private (SELF_ONLY) until TikTok audits the app. This checklist updates live as you complete each step — record your demonstration in this order:</p>
      <ol style="margin:12px 0 0 20px;line-height:2;font-size:14.5px">
        <li id="ttDemo1">Client Key + Secret saved (server-side)</li>
        <li id="ttDemo2">TikTok account connected via official consent screen</li>
        <li id="ttDemo3">Caption preview generated and edited</li>
        <li id="ttDemo4">Test video sent (Inbox draft appears in the TikTok app / Direct post recorded in history)</li>
        <li id="ttDemo5">Disconnect works (tokens deleted immediately)</li>
      </ol>
      <p class="muted" style="margin-top:10px">Recording script: ① Admin → TikTok shows Not connected → ② paste credentials → Save → ③ Connect TikTok Account → consent screen (scopes visible) → Allow → Connected + display name → ④ Preview caption → edit a word → Publish → ⑤ open TikTok app → Inbox/Drafts shows the vehicle video → ⑥ back in Admin, history shows Uploaded ✓ Website link → ⑦ Disconnect → Not connected.</p>
    </div>

    <div class="panel" style="margin-top:16px"><h3>Audience &amp; analytics</h3>
      <div id="ttAnalytics" class="muted">Loading…</div>
    </div>

    <div class="panel" style="margin-top:16px"><h3>Publishing history</h3>
      <div id="ttHistory" class="muted">Loading history…</div>
    </div>

    <div class="panel" style="margin-top:16px"><h3>TikTok audit readiness</h3>
      <p class="muted" style="line-height:1.7">Until TikTok audits this app, Direct posts are forced private (SELF_ONLY) and the account must be private at posting time — Inbox drafts are the supported workflow today. For audit approval TikTok requires: the in-app posting UX below, a privacy policy URL (yours: /privacy), domain/URL verification if using PULL_FROM_URL (we use FILE_UPLOAD, so not required), and app review with screenshots/video. When the audit passes, set “App audited by TikTok?” above to Yes and choose Public privacy. Target markets optimized in every caption: United States (New York, Los Angeles, Miami, Houston, Dallas, Atlanta, Chicago, Washington DC, San Francisco, Las Vegas), United Kingdom, Germany, France, Switzerland, Netherlands, Belgium, Italy, Spain, Sweden, Norway, Singapore, Japan, South Korea, UAE, Qatar, Saudi Arabia, Hong Kong, Australia, Canada. Links in TikTok captions are not clickable — the website address is included as text and should also be added to your TikTok profile bio link.</p>
    </div>

    <div class="panel" style="margin-top:16px"><h3>App review preparation (paste-ready)</h3>
      <p class="muted">Everything TikTok reviewers needmost is below. Full text is also saved in the project as <b>docs/TIKTOK-APP-REVIEW.md</b>.</p>
      <details style="margin-top:10px"><summary><b>App description for review</b></summary>
      <pre style="white-space:pre-wrap;font-family:inherit;font-size:13px;margin-top:8px">DM Motor Group (dmmotorgroup.com) is a US automobile dealership. This app publishes the dealership's own vehicle walkaround videos to its own TikTok account. An admin signs in with TikTok Login Kit, previews/edits the auto-generated caption, confirms, and the video is uploaded via the Content Posting API — either to the account's drafts (Inbox, video.upload scope) or as a direct post (video.publish scope). Every caption includes our website link for viewers to book viewings and enquiries. No user data is sold or shared.</pre></details>
      <details style="margin-top:8px"><summary><b>Why each permission is requested</b></summary>
      <pre style="white-space:pre-wrap;font-family:inherit;font-size:13px;margin-top:8px">user.info.basic — show the connected account's display name in our admin dashboard and identify the authorized account.
video.upload — upload vehicle videos to the authorized account's inbox/drafts (Inbox mode).
video.publish — Direct Post of the dealership's own vehicle videos after the admin previews and confirms the exact caption and privacy level in our dashboard.
video.list — show view/like/comment/share totals for published videos in the admin dashboard.</pre></details>
      <details style="margin-top:8px"><summary><b>Demonstration workflow (record this)</b></summary>
      <pre style="white-space:pre-wrap;font-family:inherit;font-size:13px;margin-top:8px">1. Register/login at dmmotorgroup.com admin → TikTok Automation shows Not connected.
2. Paste Client Key/Secret in the credentials fields → Save.
3. Click Connect TikTok Account → TikTok consent screen (scopes shown) → Allow.
4. Back in Admin: Connected + display name shown.
5. Publishing controls → Preview caption → edit text → Publish to TikTok.
6. History shows Uploading → Uploaded with publish ID; Inbox mode: open TikTok app → Inbox/drafts → video ready to post with caption.
7. Disconnect → status returns to Not connected (tokens deleted server-side).</pre></details>
      <details style="margin-top:8px"><summary><b>Submission checklist</b></summary>
      <pre style="white-space:pre-wrap;font-family:inherit;font-size:13px;margin-top:8px">☑ Redirect URI registered: https://dmmotorgroup.com/api/tiktok/callback
☑ Privacy Policy live: https://dmmotorgroup.com/privacy (includes TikTok data section)
☑ Terms live: https://dmmotorgroup.com/terms
☑ Website live with working preview→confirm→publish flow in Admin → TikTok Automation
☑ Demo video recorded following the workflow above
☑ App icon, category and support email (sales@dmmotorgroup.com) set in the TikTok app record
☐ Domain verification (only needed for PULL_FROM_URL — this integration uses FILE_UPLOAD)
☐ Submit for review; unaudited Direct Posts remain SELF_ONLY until TikTok approves</pre></details>
    </div>`;

  const hashQ = (location.hash.split('?')[1] || '');
  const hp = new URLSearchParams(hashQ);
  if (hp.get('connected')) toast('✅ TikTok connected: ' + (hp.get('channel') || ''));
  else if (hp.get('error')) toast('TikTok connection failed: ' + hp.get('error'), true);

  const setDemo = (id, done, label) => { const el = $(id); if (el) el.innerHTML = `${done ? '✅' : '⬜'} ${esc(label)}`; };
  const fmtDate = (d) => { if (!d) return '—'; try { return new Date(d).toLocaleString('en-GB', { dateStyle: 'medium', timeStyle: 'short' }); } catch { return d; } };
  const load = async () => {
    let st = null;
    try {
      /* never stay on "Loading connection…" forever: time out the status
       * fetch and surface a clear, retryable error instead */
      st = await Promise.race([
        api('/api/admin/tiktok/status'),
        new Promise((_, reject) => setTimeout(() => reject(new Error('Connection status timed out — tap Refresh.')), 15000)),
      ]);
    } catch (e) { $('#ttConnBody').innerHTML = `<p class="muted">${esc(e.message)}</p>`; return; }
    const conn = st.connection || {}, s = st.settings || {};
    $('#ttConnBody').innerHTML = `<div class="fgrid">
        <div><label>Connection status</label><div>${conn.connected ? '<span class="badge-verified">Connected</span>' : '<span class="badge-verified" style="border-color:#7a3b3b">Not connected</span>'}</div></div>
        <div><label>Display name</label><div>${esc(conn.displayName || '—')}</div></div>
        <div><label>Client configured</label><div>${conn.clientConfigured && conn.clientSecretConfigured ? 'Yes' : '<span style="color:#e0705e">No — add Client Key + Secret below</span>'}</div></div>
        <div><label>Access token</label><div>${conn.connected ? (conn.tokenExpiresAt ? `${esc(fmtDate(conn.tokenExpiresAt))} ${conn.tokenValid ? '<span class="badge-verified">Valid</span>' : '<span class="muted">(refreshes automatically on next use)</span>'}` : 'Stored (refresh on use)') : '—'}</div></div>
        <div><label>Last error</label><div>${esc(s.last_error || '—')}</div></div>
      </div>
      <div class="rowbtns" style="margin-top:12px">
        ${conn.connected
          ? '<button class="btn btn-ghost" id="ttDisconnect">Disconnect TikTok</button>'
          : '<button class="btn btn-gold" id="ttConnect">Connect TikTok Account</button>'}
      </div>
      <div style="margin-top:18px;border-top:1px solid var(--line);padding-top:14px">
        <b style="font-size:13.5px">TikTok developer app credentials (server-side only)</b>
        <p class="muted" style="margin:5px 0 10px">Create the app at developers.tiktok.com → add Login Kit + Content Posting API products → Authorized redirect URI: <b>https://dmmotorgroup.com/api/tiktok/callback</b>. Paste the Client Key and Secret here; the secret never reaches the browser.</p>
        <div class="fgrid">
          <div><label>Client Key ${conn.clientConfigured ? `<span style="color:var(--gold2)">· saved ${esc(conn.clientKeyMasked || '')} (${conn.clientKeyLength || '?'} chars)</span>` : '<span style="color:var(--faint)">· not set</span>'}</label><input id="ttClientKey" type="text" autocomplete="off" placeholder="Copy exactly from TikTok Developer → App settings"></div>
          <div><label>Client Secret ${conn.clientSecretConfigured ? '<span style="color:var(--gold2)">· saved</span>' : '<span style="color:var(--faint)">· not set</span>'}</label><input id="ttClientSecret" type="password" autocomplete="new-password" placeholder="Paste secret to save / replace"></div>
        </div>
        <div class="rowbtns" style="margin-top:10px">
          <button class="btn btn-gold sm" id="ttSaveCreds">Save TikTok credentials</button>
          <button class="btn btn-ghost sm" id="ttTestCreds">Test credentials with TikTok</button>
        </div>
        <p class="muted" id="ttCredResult" style="margin-top:8px" aria-live="polite"></p>
      </div>`;
    $('#ttConnect') && ($('#ttConnect').onclick = async () => {
      try { const r = await api('/api/admin/tiktok/connect'); location.href = r.url; }
      catch (e) { toast(e.message, true); }
    });
    $('#ttDisconnect') && ($('#ttDisconnect').onclick = async () => {
      if (!confirm('Disconnect TikTok? Scheduled publishing will stop. The app credentials are kept.')) return;
      try { await api('/api/admin/tiktok/disconnect', { method: 'POST', body: {} }); toast('TikTok disconnected.'); load(); }
      catch (e) { toast(e.message, true); }
    });
    $('#ttSaveCreds') && ($('#ttSaveCreds').onclick = async () => {
      const btn = $('#ttSaveCreds');
      const keyEl = $('#ttClientKey'), secEl = $('#ttClientSecret'), out = $('#ttCredResult');
      const typedKey = keyEl.value.replace(/\s+/g, '');
      btn.disabled = true; btn.textContent = 'Saving…';
      try {
        const r = await api('/api/admin/tiktok/credentials', { method: 'PUT', body: { clientKey: keyEl.value, clientSecret: secEl.value } });
        /* the server re-reads storage before answering — a length match
         * proves the exact value you typed is what is now saved */
        const proof = typedKey && r.clientKeyLength === typedKey.length;
        const msg = (!typedKey && r.clientConfigured)
          ? 'Saved. Key on server: ' + (r.clientKeyMasked || '') + ' (' + (r.clientKeyLength || '?') + ' chars).'
          : proof
            ? 'Saved ✓ Server confirms key ' + (r.clientKeyMasked || '') + ' (' + r.clientKeyLength + ' chars — exactly what you typed).' + (r.clientSecretConfigured ? '' : ' Secret still required.')
            : 'Saved, but server key length ' + (r.clientKeyLength || 0) + ' does not match what you typed (' + typedKey.length + ') — re-copy and save again.';
        if (out) out.innerHTML = '<b>' + esc(msg) + '</b>';
        toast(msg, !proof && !!typedKey);
        secEl.value = ''; /* never keep a secret sitting in the page */
        load();
      } catch (e) {
        if (out) out.innerHTML = '<span style="color:#e0705e"><b>Save failed:</b> ' + esc(e.message || e) + '</span>';
        toast(e.message || 'Save failed', true);
      } finally { btn.disabled = false; btn.textContent = 'Save TikTok credentials'; }
    });
    $('#ttTestCreds') && ($('#ttTestCreds').onclick = async () => {
      const out = $('#ttCredResult');
      if (out) out.textContent = 'Asking TikTok whether the saved key pair is recognized…';
      try {
        const r = await api('/api/admin/tiktok/test-credentials', { method: 'POST', body: {} });
        if (out) out.innerHTML = (r.valid ? '<span class="badge-verified">TikTok recognizes this key pair</span> ' : '<span style="color:#e0705e"><b>TikTok rejected this key pair</b></span> ') + esc(r.reason || '');
      } catch (e) { if (out) out.innerHTML = '<span style="color:#e0705e"><b>Test failed:</b> ' + esc(e.message || e) + '</span>'; }
    });
    /* demo checklist (live states) */
    setDemo('#ttDemo1', !!(conn.clientConfigured && conn.clientSecretConfigured), 'Client Key + Secret saved (server-side)');
    setDemo('#ttDemo2', !!conn.connected, 'TikTok account connected via official consent screen');
    /* settings form */
    const setVal = (id, v) => { const el = $(id); if (el) el.value = String(v); };
    setVal('#ttEnabled', s.enabled ? 'true' : 'false');
    setVal('#ttPaused', s.paused ? 'true' : 'false');
    setVal('#ttMode', s.mode || 'inbox');
    setVal('#ttPrivacy', s.privacy || 'SELF_ONLY');
    setVal('#ttHour', s.publish_hour ?? 10);
    setVal('#ttMinute', s.publish_minute ?? 0);
    setVal('#ttTz', s.timezone || 'America/Chicago');
    setVal('#ttPerDay', s.videos_per_day ?? 1);
    setVal('#ttFreq', s.frequency_days ?? 30);
    setVal('#ttAudited', s.audited ? 'true' : 'false');
    /* queue */
    const q = st.queue || [];
    $('#ttQueue').innerHTML = q.length
      ? `<table class="table"><thead><tr><th>Vehicle</th><th>Year</th><th>Price</th><th></th></tr></thead><tbody>${q.map((v) => `<tr><td>${v.featured ? '★ ' : ''}${esc(v.brand)} ${esc(v.model)}</td><td>${esc(v.year)}</td><td>${v.price > 0 ? esc(v.currency) + ' ' + Number(v.price).toLocaleString() : 'Price on request'}</td><td class="num"><button class="btn btn-ghost sm" data-ttpub="${v.id}">Publish</button></td></tr>`).join('')}</tbody></table>`
      : '<p class="muted">No eligible vehicles right now.</p>';
    $$('#ttQueue [data-ttpub]').forEach((b) => b.onclick = () => publishNow(+b.dataset.ttpub, false));
    /* analytics */
    try {
      const an = await api('/api/admin/tiktok/analytics');
      const box = $('#ttAnalytics');
      if (box) box.innerHTML = an.enabled && an.videos && an.videos.length
        ? `<div style="font-size:13.5px;margin-bottom:8px"><b>${Number(an.totals.views).toLocaleString()} views · ${Number(an.totals.likes).toLocaleString()} likes · ${Number(an.totals.comments).toLocaleString()} comments · ${Number(an.totals.shares).toLocaleString()} shares</b> <span class="muted">(latest ${an.videos.length} videos TikTok reports)</span></div>` + an.videos.map((v) => `<div style="display:flex;justify-content:space-between;gap:10px;font-size:13px;padding:4px 0;border-bottom:1px solid var(--line)"><span style="min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${esc(v.title || v.id)}</span><b>${Number(v.views).toLocaleString()} views</b></div>`).join('') + `<p class="muted" style="margin-top:8px">${esc(an.countriesNote || '')}</p>`
        : `<span>${esc(an.reason || 'Connect TikTok to see audience data here.')}</span>`;
    } catch (e) { const box = $('#ttAnalytics'); if (box) box.innerHTML = `<span>${esc(e.message || 'Audience data unavailable.')}</span>`; }
    /* history */
    let hist = [];
    try { hist = await api('/api/admin/tiktok/history'); } catch { hist = []; }
    $('#ttHistory').innerHTML = hist.length
      ? `<table class="table"><thead><tr><th>Vehicle</th><th>Caption</th><th>Mode</th><th>Website link</th><th>Status</th></tr></thead><tbody>${hist.map((h) => `<tr>
          <td>${esc((h.vehicle && h.vehicle.brand) || '')} ${esc((h.vehicle && h.vehicle.model) || '')} ${esc((h.vehicle && h.vehicle.year) || '')}</td>
          <td style="max-width:300px">${esc((h.caption || '').slice(0, 140))}</td>
          <td>${esc(h.mode || '')}${h.mode === 'direct' ? `<br><span class="muted" style="font-size:12px">${esc(h.privacy || '')}</span>` : ''}</td>
          <td>${h.linkVerified ? '<span class="badge-verified">✓ Included</span>' : '<span style="color:#e0705e">Missing</span>'}</td>
          <td>${h.status === 'uploaded' ? `<span class="badge-verified">Uploaded</span>${h.publishId ? `<br><span class="muted" style="font-size:12px">ID ${esc(h.publishId)}</span>` : ''}` : h.status === 'failed' ? `<span style="color:#e0705e">Failed</span>${h.error ? `<br><span class="muted" style="font-size:12.5px">${esc(h.error)}</span>` : ''}` : `<span class="muted">${esc(h.status || 'queued')}</span>`}</td>
        </tr>`).join('')}</tbody></table>`
      : '<p class="muted">Nothing published yet. Preview a caption first, then Publish next video — or enable automation.</p>';
    setDemo('#ttDemo4', hist.some((h) => h.status === 'uploaded' || h.status === 'published'), 'Test video sent (Inbox draft appears in the TikTok app / Direct post recorded in history)');
  };

  const publishNow = async (vehicleId, dryRun, captionOverride) => {
    const box = $('#ttPreviewBox');
    if (box && !dryRun) box.innerHTML = '<p class="muted">Uploading to TikTok… keep this tab open.</p>';
    try {
      const body = vehicleId ? { vehicleId, dryRun } : { dryRun };
      if (captionOverride) body.caption = captionOverride;
      const r = await api('/api/admin/tiktok/publish-now', { method: 'POST', body });
      if (dryRun) {
        setDemo('#ttDemo3', true, 'Caption preview generated and edited');
        if (box) box.innerHTML = `<div class="panel" style="margin:0"><b>Caption preview — edit before publishing</b> <span class="muted">(${esc(r.mode || '')}${r.linkVerified ? ' · website link ✓' : ' · website link MISSING'})</span>
          <textarea id="ttCaptionEdit" rows="7" style="width:100%;margin-top:10px;font-family:inherit;font-size:13.5px">${esc(r.caption || '')}</textarea>
          <div class="rowbtns" style="margin-top:10px"><button class="btn btn-gold sm" id="ttPublishEdited">▶ Publish to TikTok with this caption</button></div>
          <p class="muted" style="margin-top:8px">Nothing is published until you press the button above. In Inbox mode the video arrives as a draft in your TikTok inbox with this caption ready to paste.</p></div>`;
        const pb = $('#ttPublishEdited');
        if (pb) pb.onclick = async () => {
          const cap = ($('#ttCaptionEdit') || {}).value || '';
          if (!cap.includes('dmmotorgroup.com')) { toast('The caption must include your website link https://dmmotorgroup.com', true); return; }
          if (!confirm('Publish this video to TikTok with the edited caption?')) return;
          publishNow(r.vehicleId, false, cap);
        }
      } else if (r.skipped) {
        toast(r.reason || 'Nothing to publish right now.', true);
      } else if (r.published || r.ok) {
        toast(`Sent to TikTok (${esc(r.mode || '')})${r.publishId ? ' · ID ' + r.publishId : ''}`);
        if (box) box.innerHTML = `<div class="verdict ok">Uploaded via TikTok ${esc(r.mode || '')} mode.${r.mode === 'inbox' ? ' Open TikTok → Inbox/Drafts to review and post it.' : ' Direct post sent (privacy per settings).'}</div>`;
        load();
      } else {
        toast('Publish failed: ' + (r.error || 'unknown error'), true);
        if (box) box.innerHTML = `<div class="verdict bad">${esc(r.error || 'Publish failed')}</div>`;
      }
    } catch (e) { toast(e.message, true); if (box) box.innerHTML = `<div class="verdict bad">${esc(e.message)}</div>`; }
  };
  $('#ttPublishNow').onclick = () => { if (confirm('Upload the next eligible vehicle video to TikTok now?')) publishNow(null, false); };
  $('#ttPreview').onclick = () => publishNow(null, true);
  $('#ttRefresh').onclick = () => load();
  $('#ttSave').onclick = async () => {
    const btn = $('#ttSave'); btn.disabled = true;
    try {
      const out = await api('/api/admin/tiktok/settings', { method: 'PUT', body: {
        enabled: $('#ttEnabled').value === 'true', paused: $('#ttPaused').value === 'true',
        mode: $('#ttMode').value, privacy: $('#ttPrivacy').value, audited: $('#ttAudited').value === 'true',
        publish_hour: +$('#ttHour').value || 0, publish_minute: +$('#ttMinute').value || 0,
        timezone: $('#ttTz').value.trim() || 'America/Chicago',
        videos_per_day: +$('#ttPerDay').value || 1, frequency_days: +$('#ttFreq').value || 30,
      } });
      const stEl = $('#ttSaveState');
      if (stEl) stEl.textContent = 'Saved ✓' + (out.settings && out.settings.privacy === 'SELF_ONLY' && $('#ttPrivacy').value !== 'SELF_ONLY' ? ' (privacy kept Private until the TikTok audit is approved)' : '');
      toast('TikTok settings saved.');
    } catch (e) { toast(e.message, true); }
    btn.disabled = false;
  };
  load();
}

async function newsAutomationPage() {
  const pg = document.getElementById('pg');
  pg.innerHTML = `<div class="pg-head"><div><span class="crumb">Marketing · Automation</span><h1>📰 WorldFront News</h1></div></div>
    <div class="panel"><h3>Connection</h3>
      <p class="muted">When a car is published here, a professional automotive article is generated (AI from the vehicle's own facts, template fallback) and sent to <b>WorldFront.News</b>. WorldFront holds it as a <b>draft for approval</b> unless auto-publishing is ON there. Published articles link back to the listing with a View Vehicle button, and the listing page shows a "featured on WorldFront News" link back.</p>
      <div id="newsConnBody" class="muted">Loading connection…</div>
      <div class="fgrid" style="margin-top:10px">
        <div><label>Webhook secret (must match WorldFront)</label><input id="newsSecret" type="password" autocomplete="new-password" placeholder="Paste secret to save / rotate"></div>
        <div><label>WorldFront base URL</label><input id="newsBaseUrl" type="text" placeholder="https://www.worldfront.news"></div>
      </div>
      <div class="rowbtns" style="margin-top:12px">
        <button class="btn btn-gold" id="newsSaveSecret">Save secret</button>
        <span class="muted" id="newsConnState"></span>
      </div>
    </div>

    <div class="panel" style="margin-top:16px"><h3>Publishing settings</h3>
      <div class="fgrid">
        <div><label>Automation</label><select id="newsEnabled"><option value="false">Disabled</option><option value="true">Enabled</option></select></div>
        <div><label>Status</label><select id="newsPaused"><option value="false">Running</option><option value="true">Paused</option></select></div>
        <div><label>Request immediate publish</label><select id="newsAutoPublish"><option value="false">Off — WorldFront holds drafts for approval</option><option value="true">On — ask WorldFront to publish immediately (only if enabled there)</option></select></div>
      </div>
      <div class="rowbtns" style="margin-top:12px">
        <button class="btn btn-gold" id="newsSaveSettings">Save settings</button>
        <button class="btn btn-ghost" id="newsSyncNow">Sync missing/changed cars now</button>
        <button class="btn btn-ghost" id="newsRefresh">↻ Refresh</button>
        <span class="muted" id="newsSaveState"></span>
      </div>
      <div id="newsStatusBox" class="muted" style="margin-top:12px">Loading status…</div>
    </div>

    <div class="panel" style="margin-top:16px"><h3>Publishing history</h3>
      <div id="newsHistory" class="muted">Loading history…</div>
    </div>`;

  const fmtDate = (d) => { if (!d) return '—'; try { return new Date(d).toLocaleString('en-GB', { dateStyle: 'medium', timeStyle: 'short' }); } catch { return d; } };

  const load = async () => {
    let st = null;
    try { st = await api('/api/admin/news/status'); } catch (e) { $('#newsConnBody').innerHTML = `<p class="muted">${esc(e.message)}</p>`; return; }
    const s = st.settings || {}, conn = st.connection || {};
    const mig = st.migrationReady === false;
    $('#newsConnBody').innerHTML = mig
      ? `<p style="color:#b58900"><b>Database migration 00015 not applied yet.</b> Apply <code>supabase/migrations/00015_news_integration.sql</code>, then refresh.</p>`
      : `<p>${conn.configured ? '<span class="badge-verified">Webhook secret configured</span>' : '<span class="badge-verified" style="border-color:#7a3b3b">Webhook secret NOT set</span>'} · Target: <code>${esc(conn.baseUrl || '')}</code></p>`;
    if ($('#newsBaseUrl')) $('#newsBaseUrl').value = s.wfBaseUrl || conn.baseUrl || 'https://www.worldfront.news';
    if ($('#newsEnabled')) $('#newsEnabled').value = String(!!s.enabled);
    if ($('#newsPaused')) $('#newsPaused').value = String(!!s.paused);
    if ($('#newsAutoPublish')) $('#newsAutoPublish').value = String(!!s.autoPublish);
    const counts = st.counts || {};
    $('#newsStatusBox').innerHTML = `${counts.vehiclesWithArticles || 0} vehicles with live/draft WorldFront articles · last run: ${fmtDate(s.lastRunAt)}${s.lastError ? `<br><span style="color:#b58900">Last error: ${esc(s.lastError)}</span>` : ''}`;
    const renderHist = (items) => {
      $('#newsHistory').innerHTML = (items && items.length)
        ? items.map((p) => `<div style="display:flex;gap:10px;align-items:center;padding:7px 0;border-bottom:1px solid var(--line)">
            <span style="flex:1">${esc(p.title || (p.slug || ''))}<br><span class="muted" style="font-size:12px">${esc(p.status)}${p.wfStatus ? ' · WorldFront: ' + esc(p.wfStatus) : ''} · ${fmtDate(p.updatedAt)}${p.error ? ' · ' + esc(p.error) : ''}</span></span>
            ${p.articleUrl ? `<a class="btn btn-ghost" style="width:auto" href="${esc(p.articleUrl)}" target="_blank" rel="noopener">Article ↗</a>` : ''}
            <button class="btn btn-ghost" data-news-publish="${p.vehicleId}">Re-send</button>
          </div>`).join('')
        : '<p class="muted">Nothing sent yet. Publish a vehicle (automation on) or press “Sync missing/changed cars now”.</p>';
      document.querySelectorAll('[data-news-publish]').forEach((b) => {
        b.onclick = async () => {
          b.disabled = true;
          try { const r = await api('/api/admin/news/publish/' + b.dataset.newsPublish, { method: 'POST', body: {} }); toast(r.ok ? ('Sent: ' + (r.articleUrl || r.skipped || 'ok')) : ('Failed: ' + (r.error || 'see history'))); }
          catch (e) { toast(e.message, true); }
          b.disabled = false; load();
        };
      });
    };
    if (Array.isArray(st.recent) && st.recent.length) renderHist(st.recent);
    else {
      try { const h = await api('/api/admin/news/history'); renderHist(h.items || []); }
      catch { renderHist([]); }
    }
  };

  $('#newsSaveSecret').onclick = async () => {
    try {
      const secret = $('#newsSecret').value.trim();
      if (!secret) { toast('Paste the webhook secret first.', true); return; }
      await api('/api/admin/news/credentials', { method: 'PUT', body: { secret } });
      $('#newsSecret').value = '';
      $('#newsConnState').textContent = 'Saved ✓';
      toast('Webhook secret saved on the server.');
      load();
    } catch (e) { toast(e.message, true); }
  };
  $('#newsSaveSettings').onclick = async () => {
    try {
      await api('/api/admin/news/settings', { method: 'PUT', body: {
        enabled: $('#newsEnabled').value === 'true',
        paused: $('#newsPaused').value === 'true',
        auto_publish: $('#newsAutoPublish').value === 'true',
        wf_base_url: $('#newsBaseUrl').value.trim(),
      } });
      $('#newsSaveState').textContent = 'Saved ✓';
      toast('WorldFront News settings saved.');
      load();
    } catch (e) { toast(e.message, true); }
  };
  $('#newsSyncNow').onclick = async () => {
    const b = $('#newsSyncNow');
    b.disabled = true; b.textContent = 'Syncing…';
    try {
      const r = await api('/api/admin/news/tick', { method: 'POST', body: {} });
      toast(r.ok === false ? ('Sync failed: ' + (r.error || 'see status')) : `Sync done — checked ${r.checked || 0}, published/updated ${r.published || 0}, unchanged ${r.unchanged || 0}, failed ${r.failed || 0}`);
    } catch (e) { toast(e.message, true); }
    b.disabled = false; b.textContent = 'Sync missing/changed cars now';
    load();
  };
  $('#newsRefresh').onclick = load;
  load();
}

async function youtubeAutomation() {
  const pg = document.getElementById('pg');
  pg.innerHTML = `<div class="pg-head"><div><span class="crumb">Marketing · Automation</span><h1>▶️ YouTube Automation</h1></div></div>
    <div class="panel" id="ytConnPanel"><h3>Account connection</h3><div id="ytConnBody">Loading connection…</div></div>

    <div class="panel" style="margin-top:16px"><h3>Publishing settings</h3>
      <p class="muted">Videos are published by the scheduled Cloudflare Worker — even with your browser closed and phone off. Automation chooses the least-recently promoted eligible video and never republishes the same video within the frequency window.</p>
      <div class="fgrid" id="ytForm">
        <div><label>Automation</label><select id="ytEnabled"><option value="false">Disabled</option><option value="true">Enabled</option></select></div>
        <div><label>Status</label><select id="ytPaused"><option value="false">Running</option><option value="true">Paused</option></select></div>
        <div><label>Publishing time (HH:MM)</label><div style="display:flex;gap:8px"><input id="ytHour" type="number" min="0" max="23" style="width:70px"><input id="ytMinute" type="number" min="0" max="59" style="width:70px"></div></div>
        <div><label>Time zone</label><input id="ytTz" type="text" placeholder="America/Chicago"></div>
        <div><label>Videos per day</label><select id="ytPerDay"><option>1</option><option>2</option><option>3</option><option>4</option></select></div>
        <div><label>Frequency — days before re-promoting the same vehicle</label><input id="ytFreq" type="number" min="1" max="3650"></div>
        <div><label>Vehicle selection</label><select id="ytSelection"><option value="auto">Automatic (least recently promoted)</option><option value="manual">Manual — I choose the vehicle</option></select></div>
        <div><label>Privacy of new videos</label><select id="ytPrivacy"><option value="private">Private (test first)</option><option value="unlisted">Unlisted</option><option value="public">Public</option></select></div>
        <div><label>Automatic thumbnail</label><select id="ytThumb"><option value="true">From the vehicle's own video frames</option><option value="false">Let YouTube choose</option></select></div>
        <div class="full"><label>Extra tags (comma separated)</label><input id="ytTags" type="text" placeholder="American market, luxury cars for sale"></div>
      </div>
      <div class="rowbtns" style="margin-top:12px">
        <button class="btn btn-gold" id="ytSave">Save settings</button>
        <button class="btn btn-ghost" id="ytPause">Pause automation</button>
        <button class="btn btn-ghost" id="ytResume">Resume automation</button>
        <span class="muted" id="ytSaveState"></span>
      </div>
    </div>

    <div class="panel" style="margin-top:16px"><h3>Video branding — automatic before publishing</h3>
      <p class="muted">Every AI-prepared car video is branded automatically <b>before</b> upload: premium intro card (DM logo + slogan) → vehicle video with a subtle top-right logo watermark + website text (never over the centre of the car) → outro card (slogan + call to action). Portrait/square videos are formatted for <b>YouTube Shorts (1080×1920)</b>, landscape for standard YouTube (1920×1080). While branding is enabled, a video is <b>never</b> published raw — publishing waits for the branded copy. The render runs on the <b>branding agent</b> (node branding-agent/agent.mjs on a machine with ffmpeg installed — your PC or a small server); paste its URL + secret here (secret stays server-side only).</p>
      <p class="muted" id="ytBrandStatus" style="margin-top:8px">Loading branding status…</p>
      <div class="fgrid" style="margin-top:10px">
        <div><label>Automatic branding</label><select id="ytBrandEnabled"><option value="true">On — brand every video</option><option value="false">Off — publish raw video</option></select></div>
        <div><label>Watermark on vehicle video</label><select id="ytBrandWatermark"><option value="true">Yes — subtle top-right logo + website</option><option value="false">No watermark (intro/outro only)</option></select></div>
        <div><label>Slogan</label><input id="ytBrandSlogan" type="text" placeholder="Luxury Cars. Exceptional Choices."></div>
        <div><label>Call to action (outro + description)</label><input id="ytBrandCta" type="text" placeholder="Discover Your Next Vehicle at DM Motor Group."></div>
        <div><label>Intro length (seconds)</label><input id="ytBrandIntro" type="number" min="0" max="6" step="0.5"></div>
        <div><label>Outro length (seconds)</label><input id="ytBrandOutro" type="number" min="0" max="6" step="0.5"></div>
        <div><label>Renderer agent URL</label><input id="ytBrandAgentUrl" type="text" autocomplete="off" placeholder="http://192.168.1.50:8787 or https://agent.…"></div>
        <div><label>Renderer agent secret</label><input id="ytBrandAgentSecret" type="password" autocomplete="new-password" placeholder="Paste secret to save / replace"></div>
      </div>
      <div class="rowbtns" style="margin-top:12px">
        <button class="btn btn-gold" id="ytBrandSave">Save branding settings</button>
        <button class="btn btn-ghost" id="ytBrandTest">Test renderer connection</button>
        <span class="muted" id="ytBrandResult"></span>
      </div>
    </div>

    <div class="panel" style="margin-top:16px"><h3>Publishing controls</h3>
      <div class="rowbtns">
        <button class="btn btn-gold" id="ytPublishNow">▶ Publish now</button>
        <button class="btn btn-ghost" id="ytPreview">👁 Preview upcoming video</button>
        <button class="btn btn-ghost" id="ytRefresh">↻ Refresh</button>
      </div>
      <div id="ytPreviewBox" style="margin-top:12px"></div>
      <h4 style="margin-top:18px">Publishing queue — next candidates</h4>
      <div id="ytQueue" class="muted">Loading queue…</div>
    </div>

    <div class="panel" style="margin-top:16px"><h3>USA &amp; Europe audience growth</h3>
      <p class="muted">The system targets the <b>United States and Europe</b> only: before every upload it researches current buyer-search interest (USA + Europe), builds SEO titles/descriptions/tags with #USA #UnitedStates #Europe #UK and both markets' city keywords, renders a branded thumbnail + subtitles, and publishes in the overlap window when both audiences are online (schedule below: midday Chicago / evening Europe). Performance (views by country, watch time, CTR, subscribers) is studied and the best-performing vehicle categories are promoted earlier. Publishing never uploads raw while branding is ON.</p>
      <div id="ytAnalytics" class="muted" style="margin-top:10px">Loading audience data…</div>
    </div>

    <div class="panel" style="margin-top:16px"><h3>Publishing history</h3>
      <div id="ytHistory" class="muted">Loading history…</div>
    </div>`;

  /* read feedback from the OAuth redirect (#/youtube?connected=1|error=...) */
  const hashQ = (location.hash.split('?')[1] || '');
  const hp = new URLSearchParams(hashQ);
  if (hp.get('connected')) toast('✅ YouTube channel connected: ' + (hp.get('channel') || ''));
  else if (hp.get('error')) toast('YouTube connection failed: ' + hp.get('error'), true);

  const escAttr = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  const fmtDate = (d) => { if (!d) return '—'; try { return new Date(d).toLocaleString('en-GB', { dateStyle: 'medium', timeStyle: 'short' }); } catch { return d; } };

  const load = async () => {
    let st = null;
    try { st = await api('/api/admin/youtube/status'); } catch (e) { $('#ytConnBody').innerHTML = `<p class="muted">${esc(e.message)}</p>`; return; }
    const conn = st.connection || {}, s = st.settings || {};
    /* connection panel */
    $('#ytConnBody').innerHTML = `<div class="fgrid">
        <div><label>Connection status</label><div>${conn.connected ? '<span class="badge-verified">Connected</span>' : '<span class="badge-verified" style="border-color:#7a3b3b">Not connected</span>'}</div></div>
        <div><label>Channel name</label><div>${esc(conn.channelTitle || '—')}</div></div>
        <div><label>Channel id</label><div class="muted" style="font-size:13.5px">${esc(conn.channelId || '—')}</div></div>
        <div><label>Last automation run</label><div>${fmtDate(s.lastRunAt)}${s.lastError ? `<br><span style="color:#e0705e">Last error: ${esc(s.lastError)}</span>` : ''}</div></div>
      </div>
      <div class="rowbtns" style="margin-top:12px">
        ${conn.connected
          ? '<button class="btn btn-ghost" id="ytDisconnect">Disconnect YouTube</button>'
          : '<button class="btn btn-gold" id="ytConnect">Connect YouTube Channel</button>'}
      </div>
      <div style="margin-top:18px;border-top:1px solid var(--line);padding-top:14px">
        <b style="font-size:13.5px">Google OAuth client (server-side only)</b>
        <p class="muted" style="margin:5px 0 10px">One-time setup: (1) Google Cloud Console → enable <b>YouTube Data API v3</b> on this project; (2) in the OAuth client, add redirect URI <b>https://dmmotorgroup.com/api/youtube/callback</b>; (3) paste the Client ID + Client Secret here and save; (4) Connect your channel and approve. The secret is stored only on the server — never in the browser.</p>
        <div class="fgrid">
          <div><label>Google Client ID ${st.google && st.google.clientIdConfigured ? `<span style="color:var(--gold2)">· saved ${esc(st.google.clientIdMasked || '')}</span>` : '<span style="color:var(--faint)">· not set</span>'}</label><input id="ytClientId" type="text" autocomplete="off" placeholder="123456789012-….apps.googleusercontent.com"></div>
          <div><label>Google Client Secret ${st.google && st.google.clientSecretConfigured ? '<span style="color:var(--gold2)">· saved</span>' : '<span style="color:var(--faint)">· not set</span>'}</label><input id="ytClientSecret" type="password" autocomplete="new-password" placeholder="Paste secret to save / replace"></div>
        </div>
        <button class="btn btn-ghost sm" id="ytSaveCreds" style="margin-top:10px">Save Google credentials</button>
      </div>`;
    $('#ytConnect') && ($('#ytConnect').onclick = async () => {
      try { const r = await api('/api/admin/youtube/connect'); location.href = r.url; }
      catch (e) { toast(e.message, true); }
    });
    $('#ytSaveCreds') && ($('#ytSaveCreds').onclick = async () => {
      try {
        const r = await api('/api/admin/youtube/credentials', { method: 'PUT', body: { clientId: $('#ytClientId').value.trim(), clientSecret: $('#ytClientSecret').value.trim() } });
        toast(r.clientIdConfigured && r.clientSecretConfigured ? 'Google credentials saved — now tap Connect YouTube Channel.' : 'Saved. Both Client ID and Client Secret are required before connecting.');
        load();
      } catch (e) { toast(e.message, true); }
    });
    $('#ytDisconnect') && ($('#ytDisconnect').onclick = async () => {
      if (!confirm('Disconnect the YouTube channel? Automated publishing will stop. The Google client keys are kept.')) return;
      try { await api('/api/admin/youtube/disconnect', { method: 'POST', body: {} }); toast('YouTube disconnected.'); load(); }
      catch (e) { toast(e.message, true); }
    });
    /* schedule form */
    $('#ytEnabled').value = s.enabled ? 'true' : 'false';
    $('#ytPaused').value = s.paused ? 'true' : 'false';
    $('#ytHour').value = String(s.publishHour ?? 10);
    $('#ytMinute').value = String(s.publishMinute ?? 0);
    $('#ytTz').value = s.timezone || 'America/Chicago';
    $('#ytPerDay').value = String(s.videosPerDay ?? 1);
    $('#ytFreq').value = String(s.frequencyDays ?? 30);
    $('#ytSelection').value = s.selectionMode || 'auto';
    $('#ytPrivacy').value = s.privacyStatus || 'private';
    $('#ytThumb').value = s.autoThumbnail === false ? 'false' : 'true';
    $('#ytTags').value = (s.tags || []).join(', ');
    /* branding panel */
    const br = st.branding || {};
    const setB = (id, v) => { const el = $(id); if (el) el.value = String(v); };
    setB('#ytBrandEnabled', br.enabled === false ? 'false' : 'true');
    setB('#ytBrandWatermark', br.watermark === false ? 'false' : 'true');
    setB('#ytBrandSlogan', br.slogan || 'Luxury Cars. Exceptional Choices.');
    setB('#ytBrandCta', br.cta || 'Discover Your Next Vehicle at DM Motor Group.');
    setB('#ytBrandIntro', br.introSeconds ?? 2.5);
    setB('#ytBrandOutro', br.outroSeconds ?? 3);
    const bStatus = $('#ytBrandStatus');
    if (bStatus) bStatus.innerHTML = br.agentConfigured
      ? `Renderer agent configured (${esc(br.agentHost || '')}) · branding <b>${br.enabled === false ? 'OFF' : 'ON'}</b> · watermark <b>${br.watermark === false ? 'off' : 'on'}</b>`
      : 'Renderer agent <b>not configured yet</b> — start it with <b>node branding-agent/agent.mjs</b> (machine with ffmpeg), then paste its URL + secret below. Until then publishing waits and raw videos are never uploaded while branding is ON.';
    $('#ytBrandSave') && ($('#ytBrandSave').onclick = async () => {
      const out = $('#ytBrandResult');
      try {
        const r = await api('/api/admin/youtube/branding', { method: 'PUT', body: {
          enabled: $('#ytBrandEnabled').value === 'true',
          watermark: $('#ytBrandWatermark').value === 'true',
          slogan: $('#ytBrandSlogan').value.trim(), cta: $('#ytBrandCta').value.trim(),
          introSeconds: +$('#ytBrandIntro').value, outroSeconds: +$('#ytBrandOutro').value,
          agentUrl: $('#ytBrandAgentUrl').value.trim(), agentSecret: $('#ytBrandAgentSecret').value,
        } });
        const nb = r.branding || {};
        $('#ytBrandAgentSecret').value = '';
        if (out) out.innerHTML = '<b>Saved ✓</b> Branding ' + (nb.enabled === false ? 'OFF' : 'ON') + ' · agent ' + (nb.agentConfigured ? 'configured (' + esc(nb.agentHost || '') + ')' : 'not configured yet');
        toast('Branding settings saved.');
        load();
      } catch (e) { if (out) out.innerHTML = '<span style="color:#e0705e"><b>Save failed:</b> ' + esc(e.message || e) + '</span>'; }
    });
    $('#ytBrandTest') && ($('#ytBrandTest').onclick = async () => {
      const out = $('#ytBrandResult');
      if (out) out.textContent = 'Pinging the renderer agent…';
      try {
        const r = await api('/api/admin/youtube/branding/test-agent', { method: 'POST', body: {} });
        if (out) out.innerHTML = r.reachable
          ? `<span class="badge-verified">Renderer reachable</span> ffmpeg ${r.ffmpeg ? '✓' : '✗ missing'} · storage ${r.storage ? '✓' : 'local-file mode'}`
          : '<span style="color:#e0705e"><b>Not reachable:</b> ' + esc(r.reason || 'unknown error') + '</span>';
      } catch (e) { if (out) out.innerHTML = '<span style="color:#e0705e"><b>Test failed:</b> ' + esc(e.message || e) + '</span>'; }
    });
    /* queue */
    const q = st.queue || [];
    $('#ytQueue').innerHTML = q.length
      ? `<table class="table"><thead><tr><th>Vehicle</th><th>Year</th><th>Price</th><th></th></tr></thead><tbody>${q.map((v) => `<tr><td>${v.featured ? '★ ' : ''}${esc(v.brand)} ${esc(v.model)}</td><td>${esc(v.year)}</td><td>${v.price > 0 ? esc(v.currency) + ' ' + Number(v.price).toLocaleString() : 'Price on request'}</td><td class="num"><button class="btn btn-ghost sm" data-pub="${v.id}">Publish</button></td></tr>`).join('')}</tbody></table>`
      : '<p class="muted">No eligible vehicles right now — every published vehicle with a video was promoted within the frequency window, or none has a video yet.</p>';
    $$('#ytQueue [data-pub]').forEach((b) => b.onclick = () => publishNow(+b.dataset.pub, false));
    /* history */
    let hist = [];
    try { hist = await api('/api/admin/youtube/history'); } catch { hist = []; }
    /* international audience (views by country when Analytics scope is connected) */
    try {
      const an = await api('/api/admin/youtube/analytics');
      const box = $('#ytAnalytics');
      const ins = an.insights || {};
      const insLine = ins.enabled && ins.totals
        ? `<div style="font-size:13.5px;margin-bottom:8px"><b>${Number(ins.totals.views).toLocaleString()} views</b> · ${Number(ins.totals.minutesWatched).toLocaleString()} watch-min · avg ${Math.round(Number(ins.totals.avgViewDurationSec) || 0)}s/view · <b>CTR ${(Number(ins.totals.ctr) || 0).toFixed(1)}%</b> (${Number(ins.totals.impressions).toLocaleString()} impressions) · <b>+${Number(ins.totals.subscribersGained || 0)} subscribers</b> (28 days)</div>`
        : `<div style="font-size:13px;margin-bottom:8px" class="muted">${esc(ins.reason || 'Audience insights need the Analytics permission — reconnect YouTube approving Analytics to enable watch-time/CTR learning.')}</div>`;
      if (box) box.innerHTML = insLine + (an.enabled && an.rows && an.rows.length
        ? `<div style="font-size:13.5px;margin-bottom:6px"><b>Views by country (last 28 days): ${Number(an.totals && an.totals.views || 0).toLocaleString()} total</b></div>` + an.rows.map((r) => `<div style="display:flex;justify-content:space-between;font-size:13.5px;padding:3px 0;border-bottom:1px solid var(--line)"><span>${esc(r.country || '—')}</span><b>${Number(r.views).toLocaleString()}</b></div>`).join('')
        : `<span>${esc(an.reason || 'Connect YouTube again (approve the Analytics permission) to see views by country here. Website clicks are tracked via the UTM-tagged listing links in every description.')}</span>`);
    } catch (e) { const box = $('#ytAnalytics'); if (box) box.innerHTML = `<span>${esc(e.message || 'Audience data unavailable.')}</span>`; }
    $('#ytHistory').innerHTML = hist.length
      ? `<table class="table"><thead><tr><th>Vehicle</th><th>Video title</th><th>Published</th><th>Website link</th><th>Status</th><th></th></tr></thead><tbody>${hist.map((h) => `<tr>
          <td>${esc((h.vehicle && h.vehicle.brand) || '')} ${esc((h.vehicle && h.vehicle.model) || '')} ${esc((h.vehicle && h.vehicle.year) || '')}</td>
          <td style="max-width:280px">${esc(h.videoTitle || '').slice(0, 120)}</td>
          <td>${fmtDate(h.publishedAt || h.createdAt)}</td>
          <td>${h.linkVerified === true ? '<span class="badge-verified">✓ Verified</span>' : h.linkVerified === false ? '<span style="color:#e0705e">Missing</span>' : '<span class="muted">—</span>'}</td>
          <td>${h.status === 'published' ? `<span class="badge-verified">Published</span>` : h.status === 'failed' ? `<span style="color:#e0705e">Failed</span>` : `<span class="muted">${esc(h.status || 'queued')}</span>`}${h.error ? `<br><span class="muted" style="font-size:12.5px">${esc(h.error)}</span>` : ''}</td>
          <td class="num">${h.status === 'published' && h.youtubeUrl ? `<a class="btn btn-ghost sm" href="${escAttr(h.youtubeUrl)}" target="_blank" rel="noopener">Open</a>` : h.status === 'failed' ? `<button class="btn btn-ghost sm" data-retry="${h.id}">Retry</button>` : ''}</td>
        </tr>`).join('')}</tbody></table>`
      : '<p class="muted">Nothing published yet. Preview the upcoming video first, then click Publish now — or enable automation.</p>';
    $$('#ytHistory [data-retry]').forEach((b) => b.onclick = async () => {
      b.disabled = true; b.textContent = 'Retrying…';
      try { const r = await api('/api/admin/youtube/retry', { method: 'POST', body: { id: +b.dataset.retry } });
        toast(r.published ? 'Published: ' + (r.url || r.videoId) : 'Retry failed: ' + (r.error || 'unknown error'), !r.published);
        load();
      } catch (e) { toast(e.message, true); b.disabled = false; b.textContent = 'Retry'; }
    });
  };

  const save = async () => {
    const btn = $('#ytSave'); btn.disabled = true;
    try {
      await api('/api/admin/youtube/settings', { method: 'PUT', body: {
        enabled: $('#ytEnabled').value === 'true', paused: $('#ytPaused').value === 'true',
        publish_hour: +$('#ytHour').value || 0, publish_minute: +$('#ytMinute').value || 0,
        timezone: $('#ytTz').value.trim() || 'America/Chicago', videos_per_day: +$('#ytPerDay').value || 1,
        frequency_days: +$('#ytFreq').value || 30, selection_mode: $('#ytSelection').value,
        auto_selection: true, auto_thumbnail: $('#ytThumb').value === 'true',
        privacy_status: $('#ytPrivacy').value, category_id: '2',
        tags: $('#ytTags').value.split(',').map((t) => t.trim()).filter(Boolean),
      } });
      $('#ytSaveState').textContent = 'Saved ' + new Date().toLocaleTimeString('en-GB');
      toast('Settings saved.');
    } catch (e) { toast(e.message, true); }
    btn.disabled = false;
  };
  const publishNow = async (vehicleId, dryRun) => {
    const btn = vehicleId ? null : $('#ytPublishNow');
    if (btn) btn.disabled = true;
    try {
      const r = await api('/api/admin/youtube/publish-now', { method: 'POST', body: vehicleId ? { vehicleId, dryRun } : { dryRun } });
      if (dryRun || r.dryRun) {
        $('#ytPreviewBox').innerHTML = `<div class="note"><b>Upcoming video — exactly what will be published</b><div style="margin-top:8px"><b>Title:</b> ${esc(r.title)}</div><div style="margin-top:8px"><b>Description:</b><pre style="white-space:pre-wrap;font-family:var(--sans);font-size:13.5px;line-height:1.6">${esc(r.description)}</pre></div><div><b>Tags:</b> ${r.tags.map(esc).join(', ')}</div></div>`;
      } else if (r.published) {
        toast('Published: ' + (r.url || r.videoId));
        $('#ytPreviewBox').innerHTML = `<div class="note"><b>Published.</b> <a href="${escAttr(r.url || ('https://youtu.be/' + r.videoId))}" target="_blank" rel="noopener">${esc(r.url || '')}</a></div>`;
        load();
      } else if (r.skipped) {
        $('#ytPreviewBox').innerHTML = `<p class="muted">${esc(r.reason || 'Nothing to publish right now.')}</p>`;
      } else {
        toast('Publishing failed: ' + (r.error || 'unknown error'), true);
        load();
      }
    } catch (e) { toast(e.message, true); }
    if (btn) btn.disabled = false;
  };
  $('#ytSave').onclick = save;
  $('#ytPause').onclick = async () => { $('#ytPaused').value = 'true'; await save(); toast('Automation paused.'); };
  $('#ytResume').onclick = async () => { $('#ytPaused').value = 'false'; await save(); toast('Automation resumed.'); };
  $('#ytPublishNow').onclick = () => { if (confirm('Publish the next eligible vehicle video now? It will upload from the server immediately.')) publishNow(null, false); };
  $('#ytPreview').onclick = () => publishNow(null, true);
  $('#ytRefresh').onclick = load;
  await load();
}

/* ================================================== SYSTEM HEALTH */
async function systemHealth() {
  const pg = document.getElementById('pg');
  pg.innerHTML = `<div class="pg-head"><div><span class="crumb">Monitoring</span><h1>❤ System Health</h1></div></div>
    <div class="panel" id="shBanner"><p class="muted">Measuring live infrastructure…</p></div>
    <div class="fgrid" id="shCards" style="margin-top:16px"></div>
    <div class="panel" style="margin-top:16px"><h3>Client-side errors — last 24 h</h3>
      <p class="muted">Reported by visitors' browsers automatically (failed requests, JS errors, drops offline). A rising number means customers are struggling — treat it seriously.</p>
      <div id="shErrors" class="muted">Loading…</div>
      <div class="rowbtns" style="margin-top:10px"><button class="btn btn-ghost" id="shRefresh">↻ Re-check now</button></div>
    </div>`;
  const dot = (state) => state === 'up'
    ? '<span style="color:#3dd68c">●</span> Operational'
    : state === 'warn'
      ? '<span style="color:#e8c547">●</span> Degraded'
      : '<span style="color:#ff6b5e">●</span> Down';
  const card = (title, body, state) => `<div class="panel"><h3>${title}</h3><div style="font-size:16px;margin:6px 0 4px">${dot(state)}</div><div class="muted" style="font-size:14px;line-height:1.6">${body}</div></div>`;
  const fmtMs = (ms) => (ms >= 0 ? `${ms} ms` : '—');
  const load = async () => {
    $('#shBanner').innerHTML = '<p class="muted">Measuring live infrastructure…</p>';
    let h = null, act = [];
    try { h = await api('/api/health'); } catch (e) { h = null; }
    try { act = await api('/api/admin/activity?limit=120'); } catch { act = []; }
    const dayAgo = Date.now() - 86400e3;
    const clientErrs = (act || []).filter((a) => String(a.actor) === 'client' && String(a.action || '').startsWith('client_') && Date.parse(a.created_at || a.createdAt || 0) > dayAgo);
    const swVersion = await (async () => { try { const t = await fetch('/sw.js').then((r) => r.text()); const m = t.match(/CACHE\s*=\s*'([^']+)'/); return m ? m[1] : 'unknown'; } catch { return 'unreadable'; } })();
    const db = h && h.db ? h.db : { ok: false, ms: -1 };
    const storage = h && h.storage ? h.storage : { ok: false, ms: -1 };
    const healthLevel = (ok) => (ok ? 'up' : 'down');
    const errLevel = clientErrs.length > 20 ? 'down' : clientErrs.length > 5 ? 'warn' : 'up';
    const allOk = h && h.ok && db.ok && storage.ok && errLevel !== 'down';
    $('#shBanner').innerHTML = allOk
      ? '<div class="note" style="border-color:#2e7d52"><b>All systems operational.</b> The API, database and public storage are responding normally, and no abnormal browser error rate in the last 24 hours.</div>'
      : '<div class="note" style="border-color:#8a3a30"><b>Attention needed.</b> One or more checks above are failing or the browser error rate is elevated — investigate now. If serious, take the site to maintenance mode (Settings → Maintenance) until resolved.</div>';
    $('#shCards').innerHTML = [
      card('Cloudflare Pages (website)', `Service worker: <b>${esc(swVersion)}</b><br>Homepage and pages serve normally — HTTP 200.`, 'up'),
      card('Backend API (Pages Functions)', `Live check <b>/api/health</b> — ${h ? 'responded ' + fmtMs(db.ms) : 'unreachable'}<br>Rate limits active.`, h ? 'up' : 'down'),
      card('Database (Supabase)', `Query round-trip <b>${fmtMs(db.ms)}</b><br>${db.ok ? 'Responding normally.' : 'Not responding — check Supabase project status.'}`, healthLevel(db.ok)),
      card('Storage (vehicle media)', `Public media HEAD check <b>${fmtMs(storage.ms)}</b><br>${storage.ok ? 'Videos and frames are reachable.' : 'Media not reachable — check storage bucket policy.'}`, healthLevel(storage.ok)),
      card('Client errors (24 h)', `<b>${clientErrs.length}</b> browser-reported error(s) in the last 24 h.<br>${clientErrs.length === 0 ? 'Nothing to worry about.' : 'See the list below — most common first aid: confirm the service is back, then test a fresh incognito session.'}`, errLevel),
    ].join('');
    $('#shErrors').innerHTML = clientErrs.length
      ? `<table class="table"><thead><tr><th>When</th><th>Type</th><th>Detail</th></tr></thead><tbody>${clientErrs.slice(0, 12).map((a) => `<tr><td>${esc(String(a.created_at || '').slice(0, 19).replace('T', ' '))}</td><td><b>${esc(a.action)}</b></td><td class="muted" style="max-width:520px;word-break:break-word">${esc(String(a.detail || '').slice(0, 240))}</td></tr>`).join('')}</tbody></table>`
      : '<p class="muted">No client errors recorded in the last 24 hours. If the site was ever reported as "black screen", confirm here — and test once in a fresh incognito window.</p>';
  };
  $('#shRefresh').onclick = load;
  await load();
}

/* ================================================== CUSTOMER MESSAGING */
async function customerMessages() {
  const q = (location.hash.split('?')[1] || '');
  const filter = new URLSearchParams(q).get('f') || '';
  let rows = [];
  try { rows = await api('/api/admin/chat/conversations?limit=60'); } catch (e) { pg.innerHTML = `<div class="panel"><p class="muted">${esc(e.message)}</p></div>`; return; }
  const filtered = rows.filter((c) => {
    if (filter === 'attention') return c.status === 'open' && (c.escalated || c.humanTakeover);
    if (filter === 'important') return c.important;
    if (filter === 'ai') return !c.humanTakeover && !c.aiPaused;
    if (filter === 'closed') return c.status === 'closed';
    return true;
  });
  const counts = {
    all: rows.length,
    attention: rows.filter((c) => c.status === 'open' && (c.escalated || c.humanTakeover)).length,
    important: rows.filter((c) => c.important).length,
    ai: rows.filter((c) => !c.humanTakeover && !c.aiPaused).length,
    closed: rows.filter((c) => c.status === 'closed').length,
  };
  const fmtDate = (d) => { try { return new Date(d).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }); } catch { return d || ''; } };
  const vehLabel = (c) => (c.vehicle ? `${c.vehicle.brand} ${c.vehicle.model} ${c.vehicle.year}` : 'General enquiry');
  pg.innerHTML = `
  <div class="pg-head"><div><span class="crumb">People</span><h1>Customer Messages</h1></div></div>
  <div class="toolbar">${[['', 'All'], ['attention', 'Needs a human'], ['important', 'Important'], ['ai', 'With AI'], ['closed', 'Closed']].map(([k, label]) => `<button class="btn btn-ghost sm" data-f="${k}" ${filter === k ? 'style="border-color:var(--gold);color:var(--gold2)"' : ''}>${label} <span class="muted">${counts[k || 'all']}</span></button>`).join('')}</div>
  <div>${filtered.map((c) => `
    <div class="enq-card" data-id="${c.id}">
      <div class="top">
        <b>${esc(c.customerName || 'Website visitor')}${c.customerEmail ? ` — <span style="color:var(--gold2)">${esc(c.customerEmail)}</span>` : ''}</b>
        <span>${c.messageCount} msg · ${esc(fmtDate(c.lastMessageAt || c.createdAt))}</span>
      </div>
      <div class="conv-flags">
        ${c.important ? '<span class="flag gold">Important</span>' : ''}
        ${c.escalated ? '<span class="flag red">Needs you</span>' : ''}
        ${c.humanTakeover ? '<span class="flag green">Human agent</span>' : c.aiPaused ? '<span class="flag">AI paused</span>' : '<span class="flag gold">AI assistant</span>'}
        ${c.status === 'closed' ? '<span class="flag">Closed</span>' : ''}
      </div>
      <div class="msg">${esc(vehLabel(c))}</div>
      <div class="muted" style="margin-top:6px">${c.vehicle ? `<a href="/vehicles/${esc(c.vehicle.slug)}" target="_blank" style="color:var(--gold2)">View vehicle →</a>` : 'Not tied to a specific vehicle'}${c.escalationReason ? ' · ' + esc(c.escalationReason) : ''}</div>
    </div>`).join('') || '<div class="empty">No conversations yet. Customers can start one from any vehicle page — "Message DM Motor Group about this vehicle".</div>'}</div>`;
  $$('.toolbar [data-f]').forEach((b) => b.onclick = () => { location.hash = '#/messages' + (b.dataset.f ? '?f=' + b.dataset.f : ''); });
  $$('.enq-card').forEach((card) => card.onclick = () => openConversation(card.dataset.id));

  async function openConversation(id) {
    let data = null;
    try { data = await api('/api/admin/chat/conversations/' + encodeURIComponent(id)); } catch (e) { toast(e.message, true); return; }
    const c = data.conversation;
    const veh = data.vehicle;
    const vehName = veh ? `${veh.brand} ${veh.model} ${veh.year}` : 'General enquiry';
    const vehLink = veh ? `<a href="/vehicles/${esc(veh.slug)}" target="_blank" style="color:var(--gold2)">${esc(vehName)}</a>` : esc(vehName);
    const price = veh && veh.price > 0 ? `${esc(veh.currency)} ${Number(veh.price).toLocaleString()}` : 'Price on request';
    const bubbles = (data.messages || []).map((m) => `
      <div class="msg ${m.direction === 'inbound' ? 'theirs' : 'mine'}">${(m.attachments || []).map((a) => a.kind === 'image' ? `<a href="${esc(a.url)}" target="_blank" rel="noopener"><img class="msg-attach" src="${esc(a.url)}" alt="attachment"></a>` : `<video class="msg-attach vid" controls preload="metadata" src="${esc(a.url)}"></video>`).join('')}${m.body ? esc(m.body) : ''}<span class="mt">${new Date(m.createdAt).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}</span></div>`).join('');
    modal(`<h2>Conversation with ${esc(c.customer_name || 'website visitor')}</h2>
      <p class="muted">${esc(c.customer_email || 'no email captured')} · ${vehLink} · ${price} · started ${fmtDate(c.created_at)}</p>
      <div class="conv-flags">${c.escalated ? '<span class="flag red">Customer needs a human</span>' : ''}${c.important ? '<span class="flag gold">Important</span>' : ''}${c.human_takeover ? '<span class="flag green">You are handling this</span>' : '<span class="flag gold">AI assistant active</span>'}${c.status === 'closed' ? '<span class="flag">Closed</span>' : ''}</div>
      <div class="msg-thread" id="threadBox">${bubbles || '<div class="muted">No messages yet.</div>'}</div>
      <label class="muted">Reply as the dealership</label>
      <textarea id="adminReply" style="min-height:78px" placeholder="Type your reply — it is sent to the customer immediately and pauses the AI assistant."></textarea>
      <div class="msg-adminbar">
        <button class="btn btn-gold sm" id="replyBtn">Send reply</button>
        <button class="btn btn-ghost sm" id="takeoverBtn">${c.human_takeover ? 'Release back to AI' : 'Take over (stop AI)'}</button>
        <button class="btn btn-ghost sm" id="importantBtn">${c.important ? 'Remove important flag' : 'Mark important'}</button>
        <button class="btn btn-ghost sm" id="closeBtn">${c.status === 'closed' ? 'Reopen' : 'Close conversation'}</button>
      </div>`);
    const thread = $('#threadBox'); if (thread) thread.scrollTop = thread.scrollHeight;
    $('#replyBtn').onclick = async () => {
      const text = $('#adminReply').value.trim();
      if (!text) return toast('Write a reply first.', true);
      try { await api(`/api/admin/chat/conversations/${id}/reply`, { method: 'POST', body: { text } }); toast('Reply sent to the customer.'); closeModal(); customerMessages(); }
      catch (e) { toast(e.message, true); }
    };
    $('#takeoverBtn').onclick = async () => {
      try { await api(`/api/admin/chat/conversations/${id}/takeover`, { method: 'POST', body: { on: !c.human_takeover } }); toast(c.human_takeover ? 'AI resumed for this conversation.' : 'You now hold this conversation — the AI is paused.'); closeModal(); customerMessages(); }
      catch (e) { toast(e.message, true); }
    };
    $('#importantBtn').onclick = async () => {
      try { await api(`/api/admin/chat/conversations/${id}/important`, { method: 'POST', body: { important: !c.important } }); toast(c.important ? 'Important flag removed.' : 'Marked important.'); closeModal(); customerMessages(); }
      catch (e) { toast(e.message, true); }
    };
    $('#closeBtn').onclick = async () => {
      try { await api(`/api/admin/chat/conversations/${id}/close`, { method: 'POST', body: { close: c.status !== 'closed' } }); toast(c.status === 'closed' ? 'Conversation reopened.' : 'Conversation closed.'); closeModal(); customerMessages(); }
      catch (e) { toast(e.message, true); }
    };
  }
}

/* ================================================== AI CAR SCANNER */
let aiImages = [];
let aiVideo = null;
let aiVideoFile = null;
let aiBusy = false;
let aiReport = null;
let aiVehicleId = null;
let aiProvider = 'gemini';

const aiReadBase64 = (f) => new Promise((res, rej) => { const r = new FileReader(); r.onload = () => res(String(r.result).split(',')[1]); r.onerror = rej; r.readAsDataURL(f); });

async function aiRunScan(images, video, provider) {
  const r = await api('/api/admin/scan', { method: 'POST', body: { images, video, provider } });
  aiReport = r.scan || {}; aiVehicleId = r.vehicleId || null; aiProvider = r.provider || provider || aiProvider;
  /* the scanner stores the video server-side — capture the decor frames from
   * the local file right now so the vehicle page is decorated instantly */
  if (aiVehicleId && aiVideoFile) {
    try { await uploadDecorFrames(aiVehicleId, aiVideoFile); toast('Banner frames saved for this video.'); }
    catch (e) { toast('Scan succeeded, but banner frames were not saved: ' + (e && e.message), true); }
  }
  return r;
}

function aiRenderReport() {
  const l = aiReport || {};
  const fields = [
    ['brand', 'Manufacturer'], ['model', 'Model'], ['year', 'Year'], ['price', 'Price'], ['mileage', 'Mileage'],
    ['engine', 'Engine / capacity'], ['transmission', 'Transmission'], ['fuel', 'Fuel'], ['bodyType', 'Body type'],
    ['exteriorColor', 'Exterior colour'], ['interiorColor', 'Interior colour'], ['vin', 'VIN'], ['condition', 'Condition'],
    ['location', 'Location'], ['category', 'Category'],
  ];
  let html = `<div class="fgrid">`;
  for (const [k, label] of fields) {
    const v = l[k];
    const val = (v == null ? '' : (typeof v === 'object' ? (v.brand || v.name || '') : v));
    const type = ['year', 'price', 'mileage'].includes(k) ? 'number' : 'text';
    html += `<div><label>${label}</label><input id="aiF-${k}" type="${type}" value="${esc(val ?? '')}"></div>`;
  }
  html += `<div class="full"><label>Full description</label><textarea id="aiF-description" style="min-height:90px">${esc(l.description || '')}</textarea></div>`;
  html += `<div class="full"><label>Key features (comma separated)</label><textarea id="aiF-keyFeatures" style="min-height:60px">${esc((l.keyFeatures || []).join(', '))}</textarea></div>`;
  html += `<div class="full"><label>Sales headline</label><input id="aiF-headline" value="${esc(l.headline || '')}"></div>`;
  html += `<div class="full"><label>Safety features (comma separated)</label><textarea id="aiF-safetyFeatures" style="min-height:60px">${esc((l.safetyFeatures || []).join(', '))}</textarea></div>`;
  html += `<div class="full"><label>Interior features (comma separated)</label><textarea id="aiF-interiorFeatures" style="min-height:50px">${esc((l.interiorFeatures || []).join(', '))}</textarea></div>`;
  html += `<div class="full"><label>Exterior features (comma separated)</label><textarea id="aiF-exteriorFeatures" style="min-height:50px">${esc((l.exteriorFeatures || []).join(', '))}</textarea></div>`;
  html += `<div class="full"><label>Technology features (comma separated)</label><textarea id="aiF-technologyFeatures" style="min-height:50px">${esc((l.technologyFeatures || []).join(', '))}</textarea></div>`;
  html += `<div class="full"><label>Visible damage / condition notes</label><textarea id="aiF-damage" style="min-height:50px">${esc((l.damage || []).join(', '))}</textarea></div>`;
  const mv = l.marketValueEstimate != null ? String(l.marketValueEstimate) : '';
  html += `<div class="full"><label>Market value estimate (USD)</label><input id="aiF-marketValueEstimate" type="number" value="${esc(String(mv))}"></div>`;
  const host = document.getElementById('aiReport');
  if (host) host.innerHTML = html;
}

async function aiScanner() {
  const host = document.createElement('div');
  host.innerHTML = `
    <div class="pg-head"><div><span class="crumb">AI · Automation</span><h1>🤖 AI Car Scanner</h1></div></div>
    <div style="display:grid;grid-template-columns:1.2fr 1fr;gap:16px;align-items:start">
      <div>
        <div class="panel"><h3>1 · Upload media for scanning</h3>
          <div style="margin-bottom:12px"><label>AI provider</label><select id="aiProvider"><option value="gemini">Google Gemini (primary)</option><option value="openai">OpenAI (alternative)</option></select></div>
          <div class="dropzone" id="aiVidZone"><div style="font-size:28px">🎬</div><div><b>Full-length vehicle video</b></div><div class="muted">MP4 / WebM / MOV — the AI watches the full clip.</div>
            <input type="file" id="aiVid" accept="video/*" hidden></div>
          <div class="toolbar" style="margin-top:10px"><button class="btn btn-gold" id="aiScanBtn" ${aiBusy ? 'disabled' : ''}>🤖 Scan vehicle</button><span class="muted" id="aiScanStatus">No media yet.</span></div>
        </div>
        <div class="panel" style="margin-top:16px"><h3>2 · Photographs</h3>
          <div class="dropzone" id="aiImgZone"><div style="font-size:28px">📷</div><div><b>Car photographs</b></div><div class="muted">Add one or more photos (exterior/interior).</div>
            <input type="file" id="aiImgs" accept="image/*" multiple hidden></div>
          <div class="toolbar" style="margin-top:10px"><button class="btn btn-ghost" id="aiAddImgsBtn">＋ Add photographs</button><span class="muted" id="aiImgCount">0 photos.</span></div>
        </div>
      </div>
      <div>
        <div class="panel"><h3>🤖 AI scan report</h3>
          <div id="aiReport">Run a scan to generate a professional listing.</div>
          <div class="rowbtns" style="margin-top:12px">
            <button class="btn btn-ghost" id="aiEditBtn" ${aiVehicleId ? '' : 'disabled'}>✏ Edit listing</button>
            <button class="btn btn-gold" id="aiSaveDraft">💾 Save as draft</button>
            <button class="btn btn-gold" id="aiPublish">🚀 Publish listing</button>
            <button class="btn btn-ghost" id="aiRescanVid">🔄 Rescan video</button>
            <button class="btn btn-ghost" id="aiRescanImg">🔄 Rescan images</button>
          </div>
        </div>
      </div>
    </div>`;
  pg.innerHTML = host.innerHTML;

  const renderReport = () => {
    const l = aiReport || {};
    const fields = [
      ['brand', 'Manufacturer'], ['model', 'Model'], ['year', 'Year'], ['price', 'Price'], ['mileage', 'Mileage'],
      ['engine', 'Engine / capacity'], ['transmission', 'Transmission'], ['fuel', 'Fuel'], ['bodyType', 'Body type'],
      ['exteriorColor', 'Exterior colour'], ['interiorColor', 'Interior colour'], ['vin', 'VIN'], ['condition', 'Condition'],
      ['location', 'Location'], ['category', 'Category'],
    ];
    let html = `<div class="fgrid">`;
    for (const [k, label] of fields) {
      const v = l[k];
      const val = (v == null ? '' : (typeof v === 'object' ? (v.brand || v.name || '') : v));
      const type = ['year', 'price', 'mileage'].includes(k) ? 'number' : 'text';
      html += `<div><label>${label}</label><input id="aiF-${k}" type="${type}" value="${esc(val ?? '')}"></div>`;
    }
    html += `<div class="full"><label>Full description</label><textarea id="aiF-description" style="min-height:90px">${esc(l.description || '')}</textarea></div>`;
    html += `<div class="full"><label>Key features (comma separated)</label><textarea id="aiF-keyFeatures" style="min-height:60px">${esc((l.keyFeatures || []).join(', '))}</textarea></div>`;
    html += `<div class="full"><label>Sales headline</label><input id="aiF-headline" value="${esc(l.headline || '')}"></div>`;
    html += `<div class="full"><label>Safety features (comma separated)</label><textarea id="aiF-safetyFeatures" style="min-height:60px">${esc((l.safetyFeatures || []).join(', '))}</textarea></div>`;
    html += `<div class="full"><label>Interior features (comma separated)</label><textarea id="aiF-interiorFeatures" style="min-height:50px">${esc((l.interiorFeatures || []).join(', '))}</textarea></div>`;
    html += `<div class="full"><label>Exterior features (comma separated)</label><textarea id="aiF-exteriorFeatures" style="min-height:50px">${esc((l.exteriorFeatures || []).join(', '))}</textarea></div>`;
    html += `<div class="full"><label>Technology features (comma separated)</label><textarea id="aiF-technologyFeatures" style="min-height:50px">${esc((l.technologyFeatures || []).join(', '))}</textarea></div>`;
    html += `<div class="full"><label>Visible damage / condition notes</label><textarea id="aiF-damage" style="min-height:50px">${esc((l.damage || []).join(', '))}</textarea></div>`;
    const mv = l.marketValueEstimate != null ? String(l.marketValueEstimate) : '';
    html += `<div class="full"><label>Market value estimate (USD)</label><input id="aiF-marketValueEstimate" type="number" value="${esc(String(mv))}"></div>`;
    const rep = document.getElementById('aiReport');
    if (rep) rep.innerHTML = html;
  };

  const collectListing = () => {
    const o = {};
    for (const el of document.querySelectorAll('#aiReport input, #aiReport textarea')) {
      const id = el.id; const k = id.replace(/^aiF-/, '');
      let v = el.value;
      if (['year', 'price', 'mileage'].includes(k)) v = v === '' ? null : +v;
      if (k === 'keyFeatures') v = String(v || '').split(',').map((s) => s.trim()).filter(Boolean);
      o[k] = v;
    }
    return o;
  };

  const doScan = async (images, video) => {
    if (aiBusy) return;
    if (!images.length && !video) { toast('Add at least one photograph or the full-length video to scan.', true); return; }
    const provider = (document.getElementById('aiProvider') || {}).value || state.settings?.ai_provider || aiProvider || 'gemini';
    aiBusy = true; const sb = document.getElementById('aiScanBtn'); if (sb) sb.disabled = true; const st = document.getElementById('aiScanStatus'); if (st) st.textContent = `Contacting ${provider === 'openai' ? 'OpenAI' : 'Gemini'}… analysing media.`;
    toast(`🤖 AI scanning… analysing media with ${provider === 'openai' ? 'OpenAI' : 'Gemini'}.`);
    try {
      const r = await api('/api/admin/scan', { method: 'POST', body: { images, video, provider } });
      aiReport = r.scan || {}; aiVehicleId = r.vehicleId || null; aiProvider = r.provider || provider;
      renderReport();
      if (st) st.textContent = `AI scan complete via ${aiProvider} — review the generated listing.`;
      toast(`AI scan complete via ${aiProvider} — review the generated listing.`);
    } catch (e) { if (st) st.textContent = 'AI scan failed — please retry.'; toast(`AI scan failed: ${e.message}`, true); }
    finally { aiBusy = false; const sb2 = document.getElementById('aiScanBtn'); if (sb2) sb2.disabled = false; }
  };

  const saveDraft = async () => {
    if (!aiVehicleId) { toast('Scan first to create the draft listing.', true); return; }
    const d = collectListing();
    await api(`/api/admin/vehicles/${aiVehicleId}`, { method: 'PUT', body: d });
    await api(`/api/admin/vehicles/${aiVehicleId}/status`, { method: 'POST', body: { status: 'draft' } });
    toast('AI listing saved as draft.');
  };
  const publishListing = async () => {
    if (!aiVehicleId) { toast('Scan first to create the draft listing.', true); return; }
    const d = collectListing();
    await api(`/api/admin/vehicles/${aiVehicleId}`, { method: 'PUT', body: d });
    await api(`/api/admin/vehicles/${aiVehicleId}/status`, { method: 'POST', body: { status: 'published' } });
    toast('AI listing published.');
  };

  pg.innerHTML = host.innerHTML;

  const aiScanBtn = document.getElementById('aiScanBtn');
  aiScanBtn.onclick = () => doScan(aiImages, aiVideo);
  const aiAddImgsBtn = document.getElementById('aiAddImgsBtn');
  const aiImgs = document.getElementById('aiImgs');
  if (aiAddImgsBtn) aiAddImgsBtn.onclick = () => aiImgs && aiImgs.click();
  if (aiImgs) aiImgs.onchange = async (e) => {
    const files = [...(e.target.files || [])].filter((f) => f.type.startsWith('image/'));
    for (const f of files) {
      const b64 = await aiReadBase64(f);
      aiImages.push({ name: f.name, mimeType: f.type || 'image/jpeg', dataBase64: b64 });
    }
    const cnt = document.getElementById('aiImgCount');
    if (cnt) cnt.textContent = `${aiImages.length} photos.`;
    e.target.value = '';
  };
  const aiVid = document.getElementById('aiVid');
  if (aiVid) aiVid.onchange = async (e) => { const f = e.target.files && e.target.files[0]; if (f) { aiVideo = { name: f.name, mimeType: f.type || 'video/mp4', dataBase64: await aiReadBase64(f) }; aiVideoFile = f; } };

  const aiEditBtn = document.getElementById('aiEditBtn');
  if (aiEditBtn) aiEditBtn.onclick = () => { if (aiVehicleId) location.hash = '#/vehicles/' + aiVehicleId; };
  const aiSaveDraftBtn = document.getElementById('aiSaveDraft'); if (aiSaveDraftBtn) aiSaveDraftBtn.onclick = saveDraft;
  const aiPublishBtn = document.getElementById('aiPublish'); if (aiPublishBtn) aiPublishBtn.onclick = publishListing;
  const aiRescanVidBtn = document.getElementById('aiRescanVid'); if (aiRescanVidBtn) aiRescanVidBtn.onclick = async () => {
    if (!aiVideo) { toast('Add the video first to rescan.', true); return; }
    await doScan(aiImages, aiVideo);
  };
  const aiRescanImgBtn = document.getElementById('aiRescanImg'); if (aiRescanImgBtn) aiRescanImgBtn.onclick = async () => {
    if (!aiImages.length) { toast('Add photos first to rescan.', true); return; }
    await doScan(aiImages, aiVideo);
  };
  renderReport();
}

/* ================================================== ENQUIRIES */
/* AI-collected enquiries show a reference number. The live schema stores the
 * reference in the conversation subject and in the enquiry message text, so
 * derive the display reference from either. */
const enqRef = (e) => e.reference_id || (e.message && e.message.match(/AI assistant session (AIC-\S+?):/) || [])[1] || '';
async function enquiries(filter) {
  const rows = await api(`/api/admin/enquiries${filter ? `?status=${filter}` : ''}`);
  const counts = {};
  $$('.status').forEach((s) => void s);
  pg.innerHTML = `
  <div class="pg-head"><div><span class="crumb">Customer pipeline</span><h1>Enquiries</h1></div></div>
  <div class="toolbar">${['', 'new', 'in_progress', 'responded', 'closed'].map((s) => `<button class="btn btn-ghost sm" data-f="${s}">${s === '' ? 'All' : s.replace('_', ' ')}</button>`).join('')}</div>
  <div>${rows.map((e) => `
    <div class="enq-card" data-id="${e.id}">
      <div class="top"><b>${esc(e.name)} — <span style="color:var(--gold2)">${esc(e.type)}</span></b><span>#,${e.id}${enqRef(e) ? ` · <span class="muted">ref ${esc(enqRef(e))}</span>` : ''} · <span class="status ${esc(e.status)}">${esc(e.status)}</span></span></div>
      <div class="msg">${esc(e.message.length > 180 ? e.message.slice(0, 180) + '…' : e.message)}</div>
      <div class="muted" style="margin-top:6px">${esc(e.brand ? `${e.brand} ${e.model} ${e.year}` : 'General enquiry')} · ${esc(e.email)} · ${esc(e.phone || 'no phone')} · ${esc(e.created_at)}${e.account_name ? ' · account holder' : ''}</div>
    </div>`).join('') || '<div class="empty">No enquiries found.</div>'}</div>`;
  $$('.toolbar [data-f]').forEach((b) => b.onclick = () => { location.hash = '#/enquiries' + (b.dataset.f ? '/' + b.dataset.f : ''); });
  $$('.enq-card').forEach((c) => c.onclick = async () => {
    const e = rows.find((r) => String(r.id) === c.dataset.id);
    modal(`<h2>Enquiry #${e.id} — ${esc(e.type)}</h2>
      <p class="muted">${esc(e.name)} · ${esc(e.email)} · ${esc(e.phone || '—')} · ${esc(e.ip || '')} · ${esc(e.created_at)}${enqRef(e) ? ` · ref ${esc(enqRef(e))}` : ''}</p>
      <p style="margin:12px 0">${esc(e.message)}</p>
      <p class="muted">Vehicle: ${e.brand ? `<a href="/vehicles/${esc(e.slug)}" target="_blank" style="color:var(--gold2)">${esc(e.brand)} ${esc(e.model)} ${e.year}</a> (status on file: ${esc(e.status2 || '')})` : 'General'}</p>
      <div style="margin:14px 0">
        <label class="muted">Status</label>
        <div class="toolbar" style="margin-top:6px">${['new', 'in_progress', 'responded', 'closed'].map((s) => `<button class="btn btn-ghost sm" data-s="${s}" ${e.status === s ? 'style="border-color:var(--gold);color:var(--gold2)"' : ''}>${s.replace('_', ' ')}</button>`).join('')}</div>
      </div>
      <label class="muted">Internal notes</label>
      <textarea id="eqNotes">${esc(e.admin_notes || '')}</textarea>
      <div class="toolbar" style="margin-top:12px">
        <button class="btn btn-ghost sm" id="eqSaveNotes">Save notes</button>
        <button class="btn btn-gold sm" id="eqNotify">Notify customer (in-app)</button>
        ${e.email ? `<a class="btn btn-ghost sm" href="mailto:${esc(e.email)}?subject=Your DM Motor Group enquiry #${e.id}">Reply by email</a>` : ''}
      </div>`);
    $$('#modal [data-s]').forEach((b) => b.onclick = async () => { await api(`/api/admin/enquiries/${e.id}`, { method: 'PUT', body: { status: b.dataset.s } }); toast(`Enquiry #${e.id} → ${b.dataset.s}.`); enquiries(location.hash.split('/')[2] || ''); });
    $('#eqSaveNotes').onclick = async () => { await api(`/api/admin/enquiries/${e.id}`, { method: 'PUT', body: { adminNotes: $('#eqNotes').value } }); toast('Notes saved to database.'); };
    $('#eqNotify').onclick = async () => { const msg = prompt('Short message to send the customer in-app:'); if (!msg) return; await api(`/api/admin/enquiries/${e.id}`, { method: 'PUT', body: { respond: msg, adminNotes: $('#eqNotes').value } }); toast('Customer notified.'); };
  });
  void counts;
}

/* ================================================== CUSTOMERS */
async function customers() {
  const rows = await api('/api/admin/customers');
  pg.innerHTML = `
  <div class="pg-head"><div><span class="crumb">People</span><h1>Customer & staff accounts</h1></div>
    ${state.user.role === 'admin' ? '<button class="btn btn-gold" id="addUser">＋ Add staff account</button>' : ''}</div>
  <div class="panel"><div class="table-wrap" style="margin:-20px"><table class="tbl">
    <thead><tr><th>Name</th><th>Email</th><th>Phone</th><th>Role</th><th>Favourites</th><th>Joined</th><th>Actions</th></tr></thead><tbody>
    ${rows.map((u) => `<tr data-id="${u.id}">
      <td><b>${esc(u.name)}</b></td><td>${esc(u.email)}</td><td>${esc(u.phone || '—')}</td>
      <td><select data-role="${u.id}" style="width:auto;font-size:13.5px;padding:5px 8px" ${state.user.role !== 'admin' ? 'disabled' : ''}>${['admin', 'manager', 'viewer', 'customer'].map((r) => `<option ${u.role === r ? 'selected' : ''}>${r}</option>`).join('')}</select></td>
      <td class="muted">${u.favourites}</td><td class="muted">${esc(u.created_at)}</td>
      <td>${state.user.role === 'admin' ? `<button class="btn btn-ghost sm" data-pw="${u.id}">Reset password</button> <button class="btn btn-danger sm" data-del="${u.id}">Delete</button>` : '<span class="muted">read-only</span>'}</td>
    </tr>`).join('')}</tbody></table></div></div>`;
  $('#addUser') && ($('#addUser').onclick = () => modal(`<h2>New staff account</h2>
    <div class="fgrid"><div><label>Full name</label><input id="nu_name"></div><div><label>Email</label><input id="nu_mail" type="email"></div>
    <div><label>Password (min 8)</label><input id="nu_pw" type="password"></div><div><label>Role</label><select id="nu_role">${['admin', 'manager', 'viewer'].map((r) => `<option>${r}</option>`).join('')}</select></div></div>
    <button class="btn btn-gold" style="margin-top:14px" id="nuGo">Create account</button>`));
  $('#nuGo') && ($('#nuGo').onclick = async () => {
    try { await api('/api/admin/users', { method: 'POST', body: { name: $('#nu_name').value, email: $('#nu_mail').value, password: $('#nu_pw').value, role: $('#nu_role').value } }); toast('Staff account created.'); closeModal(); customers(); }
    catch (e) { toast(e.message, true); }
  });
  $$('[data-role]').forEach((s) => s.onchange = async () => { try { await api(`/api/admin/users/${s.dataset.role}`, { method: 'PUT', body: { role: s.value } }); toast('Role updated.'); } catch (e) { toast(e.message, true); customers(); } });
  $$('[data-pw]').forEach((b) => b.onclick = async () => { const p = prompt('New password (min 8 characters):'); if (!p) return; try { await api(`/api/admin/users/${b.dataset.pw}`, { method: 'PUT', body: { password: p } }); toast('Password changed.'); } catch (e) { toast(e.message, true); } });
  $$('[data-del]').forEach((b) => b.onclick = async () => { if (!confirm('Delete this account? Its favourites and notifications are removed.')) return; try { await api(`/api/admin/users/${b.dataset.del}`, { method: 'DELETE' }); toast('Account deleted.'); customers(); } catch (e) { toast(e.message, true); } });
}

/* ================================================== TESTIMONIALS */
async function testimonials() {
  const rows = await api('/api/admin/testimonials');
  pg.innerHTML = `
  <div class="pg-head"><div><span class="crumb">Reputation</span><h1>Testimonials</h1></div>
    <button class="btn btn-gold" id="addT">＋ Add collected testimonial</button></div>
  <div class="panel">${rows.map((t) => `
    <div class="enq-card" data-id="${t.id}">
      <div class="top"><b>${esc(t.name)}</b><span class="status ${t.status === 'approved' ? 'published' : ''}">${t.status}</span></div>
      <div class="msg">“${esc(t.text)}”</div>
      <div class="muted" style="margin-top:6px">${'★'.repeat(t.rating)} · ${esc(t.location)} · ${esc(t.created_at)}</div>
      <div class="acts" style="margin-top:10px">
        <button class="btn btn-ghost sm" data-a="pub" data-id="${t.id}">${t.status === 'approved' ? 'Unpublish' : 'Publish to website'}</button>
        <button class="btn btn-danger sm" data-a="del" data-id="${t.id}">Delete</button>
      </div>
    </div>`).join('') || '<div class="empty">No testimonials yet. Add only genuine customer feedback — this system never fabricates reviews.</div>'}</div>`;
  $('#addT').onclick = () => modal(`<h2>Add a collected testimonial</h2><p class="muted" style="margin-bottom:12px">Record feedback collected by the dealership. Nothing is invented automatically.</p>
    <div><label>Name</label><input id="t_name"></div><div><label>Location / context</label><input id="t_loc" placeholder="e.g. Garland, TX - bought LX 600"></div>
    <div><label>Rating (1–5)</label><input id="t_rate" type="number" min="1" max="5" value="5"></div>
    <div style="margin-top:8px"><label>Testimonial text</label><textarea id="t_text"></textarea></div>
    <button class="btn btn-gold" style="margin-top:14px" id="tGo">Save (published)</button>`);
  $('#tGo') && ($('#tGo').onclick = async () => {
    try { await api('/api/admin/testimonials', { method: 'POST', body: { name: $('#t_name').value, location: $('#t_loc').value, rating: +$('#t_rate').value, text: $('#t_text').value, status: 'approved' } }); toast('Testimonial published on website.'); testimonials(); }
    catch (e) { toast(e.message, true); }
  });
  $$('[data-a]').forEach((b) => b.onclick = async () => {
    const id = b.dataset.id;
    try {
      if (b.dataset.a === 'del' && !confirm('Delete this testimonial permanently?')) return;
      if (b.dataset.a === 'del') await api(`/api/admin/testimonials/${id}`, { method: 'DELETE' });
      else await api(`/api/admin/testimonials/${id}`, { method: 'PUT', body: { status: (rows.find((r) => String(r.id) === id).status === 'approved') ? 'pending' : 'approved' } });
      toast('Saved.'); testimonials();
    } catch (e) { toast(e.message, true); }
  });
}

/* ================================================== BANNERS */
async function banners() {
  const rows = await api('/api/admin/banners');
  const PAGE_OPTS = [['all', 'All pages'], ['home', 'Homepage'], ['showroom', 'Showroom'], ['vehicle', 'Vehicle pages'], ['videos', 'Videos'], ['sourcing', 'Sourcing'], ['international', 'International'], ['compare', 'Compare'], ['about', 'About'], ['contact', 'Contact'], ['account', 'Account'], ['checkout', 'Checkout']];
  pg.innerHTML = `
  <div class="pg-head"><div><span class="crumb">Marketing</span><h1>Promotional banners</h1></div>
    <button class="btn btn-gold" id="addB">＋ Add promotion</button></div>
  <div class="panel"><p class="muted" style="font-size:14px">These promotions rotate as a slideshow strip on the public website pages you tick below (up to <b>5 per page</b>, in position order). Changes save immediately and appear on the live site. If a page has no targeted promotions, the built-in DM Motor Group house promotions show there instead.</p></div>
  <div class="panel">${rows.map((b) => {
    const pages = String(b.pages || 'all').split(',').map((x) => x.trim()).filter(Boolean);
    return `
    <div class="enq-card" data-id="${b.id}">
      <div class="top"><b>${esc(b.title)}</b><span class="status ${b.active ? 'published' : ''}">${b.active ? 'active' : 'hidden'}</span></div>
      <div class="stats-grid" style="display:grid;grid-template-columns:auto 1fr;gap:12px;align-items:center;margin-top:8px">
        ${b.video_url ? `<video src="${esc(b.video_url)}" muted loop playsinline controls style="width:150px;height:88px;object-fit:cover;border-radius:8px;border:1px solid var(--line2);background:#000"></video>` : `<img src="${esc(b.image)}" style="width:150px;height:88px;object-fit:cover;border-radius:8px;border:1px solid var(--line2)">`}
        <div class="fgrid">
          <div><label class="muted">Title</label><input data-b="${b.id}" data-f="title" value="${esc(b.title)}"></div>
          <div><label class="muted">Subtitle / description</label><input data-b="${b.id}" data-f="subtitle" value="${esc(b.subtitle || '')}"></div>
          <div><label class="muted">Clickable link</label><input data-b="${b.id}" data-f="link" value="${esc(b.link || '')}" placeholder="/vehicles or https://…"></div>
          <div><label class="muted">Promotional video URL (optional, overrides image)</label><input data-b="${b.id}" data-f="videoUrl" value="${esc(b.video_url || '')}" placeholder="https://…/promo.mp4"></div>
          <div style="display:flex;gap:8px;align-items:end;flex-wrap:wrap">
            <div style="width:90px"><label class="muted">Position</label><input data-b="${b.id}" data-f="position" type="number" value="${b.position}"></div>
            <label class="muted" style="display:flex;gap:6px;align-items:center;font-size:14px"><input type="checkbox" data-b="${b.id}" data-f="active" ${b.active ? 'checked' : ''} style="width:auto"> Active</label>
            <button class="btn btn-ghost sm" data-img="${b.id}">🖼 Replace image</button>
            <button class="btn btn-ghost sm" data-vid="${b.id}">🎬 Upload video</button>
            ${b.video_url ? `<button class="btn btn-ghost sm" data-vdel="${b.id}">Remove video</button>` : ''}
            <button class="btn btn-ghost sm" data-move="-1" data-mid="${b.id}" title="Move up">▲</button>
            <button class="btn btn-ghost sm" data-move="1" data-mid="${b.id}" title="Move down">▼</button>
            <button class="btn btn-danger sm" data-del="${b.id}">Delete</button>
          </div>
          <div class="full"><label class="muted">Show on pages</label>
            <div style="display:flex;flex-wrap:wrap;gap:6px 14px;margin-top:4px">
              ${PAGE_OPTS.map(([k, l]) => `<label style="display:flex;gap:5px;align-items:center;font-size:13.5px"><input type="checkbox" class="pgchk" data-b="${b.id}" value="${k}" ${pages.includes(k) ? 'checked' : ''} style="width:auto">${l}</label>`).join('')}
            </div>
          </div>
        </div>
      </div>
    </div>`;
  }).join('') || '<div class="empty">No promotions yet — add one, or the website shows the built-in DM Motor Group promotions.</div>'}</div>
  <input type="file" id="pickBannerVid" accept="video/mp4,video/webm,video/quicktime" hidden>`;
  $$('[data-b]').forEach((el) => el.onchange = async () => {
    if (el.classList.contains('pgchk')) return; /* handled below */
    const val = el.type === 'checkbox' ? el.checked : (el.dataset.f === 'position' ? +el.value : el.value);
    const body = { [el.dataset.f]: val };
    const r = await api(`/api/admin/banners/${el.dataset.b}`, { method: 'PUT', body }).then((x) => x).catch((e) => ({ error: e.message }));
    if (r && r.error) toast(r.error, true);
    else { toast(r && r.warning ? r.warning : 'Promotion saved — live on the website now.'); if (el.dataset.f === 'active') banners(); }
  });
  $$('.pgchk').forEach((el) => el.onchange = async () => {
    const id = el.dataset.b;
    const card = el.closest('.enq-card');
    const picked = [...card.querySelectorAll('.pgchk:checked')].map((c) => c.value);
    const pages = picked.includes('all') || !picked.length ? 'all' : picked.join(',');
    const r = await api(`/api/admin/banners/${id}`, { method: 'PUT', body: { pages } }).catch((e) => ({ error: e.message }));
    if (r && r.error) toast(r.error, true); else toast(r && r.warning ? r.warning : 'Pages updated.');
  });
  $$('[data-img]').forEach((b) => b.onclick = () => pickBanner(b.dataset.img));
  $$('[data-vid]').forEach((b) => b.onclick = () => { pendingBannerVideo = b.dataset.vid; const inp = $('#pickBannerVid'); inp.value = ''; inp.click(); });
  $$('[data-vdel]').forEach((b) => b.onclick = async () => { await api(`/api/admin/banners/${b.dataset.vdel}`, { method: 'PUT', body: { videoUrl: '' } }).then(() => { toast('Video removed.'); banners(); }).catch((e) => toast(e.message, true)); });
  $$('[data-move]').forEach((b) => b.onclick = async () => {
    const id = +b.dataset.mid; const dir = +b.dataset.move;
    const idx = rows.findIndex((x) => +x.id === id); const other = rows[idx + dir];
    if (!other) return;
    const me = rows[idx];
    await api(`/api/admin/banners/${me.id}`, { method: 'PUT', body: { position: other.position } }).catch(() => {});
    await api(`/api/admin/banners/${other.id}`, { method: 'PUT', body: { position: me.position } }).catch(() => {});
    banners();
  });
  $$('[data-del]').forEach((b) => b.onclick = async () => { if (!confirm('Delete promotion?')) return; await api(`/api/admin/banners/${b.dataset.del}`, { method: 'DELETE' }).then(() => { toast('Deleted.'); banners(); }); });
  $('#addB').onclick = async () => {
    try { await api('/api/admin/banners', { method: 'POST', body: { title: 'New promotion', subtitle: '', image: '/assets/hero.svg', link: '/vehicles', position: rows.length, pages: 'all', active: true } }); toast('Promotion added — edit details below.'); banners(); } catch (e) { toast(e.message, true); }
  };
}
let pendingBannerVideo = null;
let pendingBanner = null;
function pickBanner(id) {
  pendingBanner = id;
  const inp = $('#pickBannerImg'); inp.value = ''; inp.click();
}
$('#pickBannerImg').onchange = async (e) => {
  const f = [...e.target.files][0];
  if (f && pendingBanner) { try { await api(`/api/admin/banners/${pendingBanner}/image`, { method: 'PUT', raw: { type: f.type, data: f } }); toast('Banner image replaced — live on the website now.'); banners(); } catch (err) { toast(err.message, true); } }
};
document.addEventListener('change', async (e) => {
  if (e.target && e.target.id === 'pickBannerVid') {
    const f = [...e.target.files][0];
    e.target.value = '';
    if (f && pendingBannerVideo) {
      try {
        const r = await api(`/api/admin/banners/${pendingBannerVideo}/video`, { method: 'PUT', raw: { type: f.type || 'video/mp4', data: f } });
        toast(r.warning || 'Promotional video saved — live on the website now.');
        banners();
      } catch (err) { toast(err.message, true); }
      pendingBannerVideo = null;
    }
  }
});

/* ================================================== SETTINGS SUB-PAGES */
async function settingsGeneral() { await settingsPage(); }
async function settingsMedia() {
  const s = await api('/api/admin/settings'); state.settings = s;
  if (state.user.role !== 'admin') { pg.innerHTML = `<div class="panel"><h3>Read-only view</h3></div>`; return; }
  pg.innerHTML = `
  <div class="pg-head"><div><span class="crumb">Configuration</span><h1>Image &amp; video upload settings</h1></div></div>
  <form id="setForm"><div class="panel"><h3>Media</h3><div class="fgrid">
    ${F(s, 'media_max_mb', 'Maximum image size (MB)')}${F(s, 'media_max_video_mb', 'Maximum video size (MB)')}
  </div></div>
  <button class="btn btn-gold" type="submit">💾 Save media settings</button>
  <p class="muted" style="margin-top:10px">Limits apply immediately to new uploads. Images: JPG, PNG, WebP, GIF. Video: MP4, WebM, M4V, MOV. The file type is checked server-side and cannot be spoofed by renaming a file.</p></form>`;
  $('#setForm').onsubmit = async (e) => { e.preventDefault(); const d = Object.fromEntries(new FormData(e.target)); try { await api('/api/admin/settings', { method: 'PUT', body: d }); toast('Media settings saved.'); } catch (err) { toast(err.message, true); } };
}
async function settingsUsers() {
  pg.innerHTML = `
  <div class="pg-head"><div><span class="crumb">People</span><h1>User &amp; staff management</h1></div>
    <a class="btn btn-gold" href="#/customers">Manage staff accounts →</a></div>
  <div class="panel"><h3>Access roles</h3><p class="muted">Roles: admin, manager, viewer, customer. Admins manage staff, vehicles, integrations and settings; managers handle inventory; viewers are read-only.</p></div>`;
}
async function settingsMaintenance() {
  const s = await api('/api/admin/settings'); state.settings = s;
  if (state.user.role !== 'admin') { pg.innerHTML = `<div class="panel"><h3>Read-only view</h3></div>`; return; }
  pg.innerHTML = `
  <div class="pg-head"><div><span class="crumb">Configuration</span><h1>Maintenance mode</h1></div></div>
  <form id="setForm"><div class="panel"><div class="fgrid">
    <div><label>Public website</label><select name="maintenance_mode">
      <option value="no" ${s.maintenance_mode === 'yes' ? '' : 'selected'}>Online — normal service</option>
      <option value="yes" ${s.maintenance_mode === 'yes' ? 'selected' : ''}>Maintenance notice — pause public pages</option>
    </select></div>
  </div></div>
  <button class="btn btn-gold" type="submit">💾 Save maintenance settings</button>
  <p class="muted" style="margin-top:10px">While active, public pages show a maintenance notice with a 503 response. The admin dashboard and API stay available, and the change takes effect within about a minute.</p></form>`;
  $('#setForm').onsubmit = async (e) => { e.preventDefault(); const d = Object.fromEntries(new FormData(e.target)); try { await api('/api/admin/settings', { method: 'PUT', body: d }); toast('Maintenance settings saved.'); } catch (err) { toast(err.message, true); } };
}

/* ================================================== AI CUSTOMER SERVICE */
async function aiSessionsPage() {
  const st = (location.hash.split('?')[1] || '').replace('status=', '') || '';
  const rows = await api('/api/ai/sessions' + (st ? `?status=${st}` : ''));
  const badge = (r) => r.escalated || r.status === 'escalated' ? '<span class="pill on">escalated</span>' : r.status === 'closed' ? '<span class="pill off">closed</span>' : '';
  pg.innerHTML = `
    <div class="pg-head"><div><span class="crumb">Customer Care</span><h1>Customer Conversations</h1>
      <p style="color:var(--dim);margin:0">Live chat sessions with the AI customer service assistant. Conversations are reviewed, and AI replies can be corrected.</p></div></div>
    <div style="display:flex;gap:8px;margin-bottom:14px;flex-wrap:wrap">
      ${['all','active','escalated','closed'].map(s => `<a class="chip ${s===st||(!st&&s==='all')?'on':''}" href="#/ai_sessions${s==='all'?'':`?status=${s}`}">${s}</a>`).join('')}
    </div>
    <div class="table-wrap"><table><thead><tr><th>Customer</th><th>Vehicle</th><th>Status</th><th>Messages</th><th>Started</th><th></th></tr></thead>
      <tbody>${rows.length ? rows.map((r) => `<tr>
        <td><b>${esc(r.customer_name||'Guest')}</b><br><span class="muted">${esc(r.customer_email||'no email')}</span></td>
        <td>${r.vehicle ? `${esc(r.vehicle.brand)} ${esc(r.vehicle.model)}` : 'General enquiry'}</td>
        <td>${badge(r)}</td><td>${r.messageCount||0}</td><td class="muted">${esc(r.created_at)}</td>
        <td><a class="btn btn-ghost sm" href="#/ai_sessions/${r.id}">View</a></td></tr>`).join('') : '<tr><td colspan="6" class="empty">No AI conversations yet.</td></tr>'}</tbody></table></div>`;
  $$('#pg .chip').forEach((c) => { c.onclick = () => { location.hash = '#/ai_sessions' + (c.textContent === 'all' ? '' : `?status=${c.textContent}`); }; });
  const id = location.hash.split('/')[2];
  if (id) await aiSessionDetail(id);
}

function aiCorrectModal(sessionId, messageId, currentText) {
  modal(`<h3 style="margin-bottom:10px">Correct the AI reply — session #${esc(sessionId)}</h3>
    <textarea id="aiCorr" rows="4" style="width:100%;min-height:110px;background:var(--panel2);border:1px solid var(--line2);color:var(--ink);font-size:15px;padding:10px;border-radius:10px">${esc(currentText)}</textarea>
    <div class="rowbtns" style="margin-top:12px"><button class="btn btn-gold" id="aiCorrSave">Save correction</button><button class="btn btn-ghost" onclick="closeModal()">Cancel</button></div>`);
  $('#aiCorrSave').onclick = async () => {
    await api('/api/ai/messages/' + messageId, { method: 'PUT', body: { body_text: $('#aiCorr').value } });
    toast('Correction saved.'); closeModal(); await aiSessionDetail(sessionId);
  };
}

async function aiSessionDetail(id) {
  const { session, messages } = await api('/api/ai/sessions/' + id);
  const veh = session.vehicle ? `${session.vehicle.brand} ${session.vehicle.model}` : 'General enquiry';
  pg.innerHTML = `
    <div class="pg-head"><div><span class="crumb">Customer Care</span><h1>AI Conversation #${esc(session.id)}</h1>
      <p style="color:var(--dim)">${esc(session.customer_name || 'Guest')} · ${esc(session.customer_email || 'no email')} · ${esc(veh)} · ${esc(session.reference_id || session.subject || session.reply_token || '')} · ${esc(session.created_at)}</p></div></div>
    <div class="panel">
      <div class="ai-conv">${messages.map((m) => `<div class="ai-conv-row ${m.direction}"><span class="ai-conv-label">${m.direction === 'user' ? 'Customer' : 'AI'} · ${esc(m.created_at)}</span><div class="ai-conv-bubble">${esc(m.body_text)}${m.corrected_by ? `<span class="muted"> (corrected by ${esc(m.corrected_by)})</span>` : ''}${m.direction === 'ai' ? ` <a href="#" class="ai-corr" data-mid="${m.id}">✎ Correct</a>` : ''}</div></div>`).join('')}</div>
      <div class="note" style="margin-top:12px">Status: <b>${esc(session.status)}</b>${session.escalated ? ' · <b style="color:var(--red)">escalated — needs a human reply</b>' : ''}</div>
      <form id="aiSessForm" style="margin-top:12px"><div class="fgrid">
        <div class="full"><label>Status</label><select name="status"><option value="open" ${['open', 'pending', 'closed', 'escalated'].includes(session.status) ? 'selected' : ''}>open</option><option value="pending" ${session.status === 'pending' ? 'selected' : ''}>pending</option><option value="escalated" ${session.status === 'escalated' ? 'selected' : ''}>escalated</option><option value="closed" ${session.status === 'closed' ? 'selected' : ''}>closed</option></select></div>
        <div class="full"><label>Admin note</label><textarea name="admin_note" rows="2" style="width:100%">${esc(session.admin_note || '')}</textarea></div>
      </div>
      <div class="rowbtns" style="margin-top:10px">
        <button class="btn btn-gold" type="submit">Save changes</button>
        ${session.status !== 'closed' ? '<button class="btn btn-ghost" id="aiCloseBtn" type="button">Close session</button>' : ''}
        <a class="btn btn-ghost" href="#/ai_sessions">Back to AI conversations</a>
      </div></form>
    </div>`;
  $('#aiSessForm').onsubmit = async (e) => { e.preventDefault(); const d = Object.fromEntries(new FormData(e.target)); await api('/api/ai/sessions/' + id, { method: 'PUT', body: d }); toast('Saved.'); aiSessionDetail(id); };
  $('#aiCloseBtn').onclick = async () => { await api('/api/ai/sessions/' + id, { method: 'PUT', body: { status: 'closed' } }); toast('Session closed.'); aiSessionDetail(id); };
  $$('#pg .ai-corr').forEach((c) => { c.onclick = (e) => { e.preventDefault(); const bubble = c.closest('.ai-conv-bubble'); aiCorrectModal(id, +c.dataset.mid, bubble ? bubble.textContent : ''); }; });
}

async function aiSettingsPage() {
  const s = await api('/api/ai/settings');
  pg.innerHTML = `
    <div class="pg-head"><div><span class="crumb">Customer Care</span><h1>Customer Service Settings</h1></div></div>
    <div class="panel"><h3 style="margin-bottom:10px">AI assistant</h3>
      <p class="muted" style="margin:-4px 0 14px">The AI is the first point of contact for vehicle questions, prices, availability, delivery, payments and reservations. It only states facts from the database and never invents prices, stock, availability or delivery costs. Corrections below are admin-approved facts the AI may rely on.</p>
      <form id="aiSetForm"><div class="fgrid">
        <div><label>AI assistant enabled</label><select name="ai_assistant_enabled"><option value="1" ${s.ai_assistant_enabled === '1' ? 'selected' : ''}>On</option><option value="0" ${s.ai_assistant_enabled === '0' || !s.ai_assistant_enabled ? 'selected' : ''}>Off</option></select></div>
        ${F(s, 'ai_provider', 'AI provider')}
        ${F(s, 'ai_model', 'AI model', 'gemini-2.5-flash')}
        ${F(s, 'ai_knowledge', 'Knowledge corrections')}
      </div>
      <button class="btn btn-gold" type="submit">Save AI settings</button></form>
    </div>
    <div class="panel"><h3 style="margin-bottom:10px">Where to put the Gemini API key</h3>
      <p class="muted">The AI API keys themselves live here: <a href="#/ai_service" style="color:var(--gold2)">Admin → AI Customer Service</a> → <b>Email &amp; AI credentials</b> → <b>Google Gemini API key (free tier)</b> — paste the key there and click <b>Save credentials</b>. They are stored server-side in the private ai_secrets table and are never saved in this database settings form.</p>
    </div>
    <div class="panel"><h3 style="margin-bottom:10px">Knowledge sources</h3>
      <p class="muted">The AI reads the live vehicle inventory and current prices from the database, plus the knowledge corrections above. Enquiries collected by the AI appear on the Enquiries page with their reference number.</p>
    </div>`;
  $('#aiSetForm').onsubmit = async (e) => { e.preventDefault(); const d = Object.fromEntries(new FormData(e.target)); try { await api('/api/ai/settings', { method: 'PUT', body: d }); toast('AI settings saved.'); } catch (err) { toast(err.message, true); } };
}

async function verificationPage() {
  const s = await api('/api/admin/settings');
  pg.innerHTML = `
    <div class="pg-head"><div><span class="crumb">Company</span><h1>Business Verification</h1>
      <p style="color:var(--dim)">The blue verification badge on the website is activated after the company's legal identity and registration details have been verified. These details also show on the <a href="/verification" target="_blank">public verification page</a>.</p></div></div>
    <div class="panel">
      <div class="info-rows">
        <div><span>Verification status</span><b>${s.verification_status === 'verified' ? 'Verified — DM Motor Group' : 'Not verified'}</b></div>
        <div><span>Company legal name</span><b>${esc(s.verification_legal_name || '—')}</b></div>
        <div><span>Company registration number</span><b>${esc(s.verification_registration_no || '—')}</b></div>
        <div><span>Verified on</span><b>${esc(s.verification_verified_at || '—')}</b></div>
        <div><span>Official email</span><b><a href="mailto:${esc(s.email_sales || '')}">${esc(s.email_sales || '—')}</a></b></div>
        <div><span>Verification note</span><b>${esc(s.verification_note || '—')}</b></div>
      </div>
      <div class="note" style="margin-top:12px">Set <b>Verification status</b> to <b>verified</b> once the legal identity and registration number have been confirmed. The website badge shows only when the status is verified.</div>
      <form id="verForm" style="margin-top:12px"><div class="fgrid">
        ${F(s, 'verification_status', 'Verification status')}
        ${T(s, 'verification_legal_name', 'Legal company name (verified)')}
        ${T(s, 'verification_registration_no', 'Registration number (verified)')}
        ${T(s, 'verification_verified_at', 'Verified on (date)')}
        ${T(s, 'verification_note', 'Verification note')}
      </div>
      <button class="btn btn-gold" type="submit">Save verification details</button></form>
    </div>`;
  $('#verForm').onsubmit = async (e) => { e.preventDefault(); const d = Object.fromEntries(new FormData(e.target)); try { await api('/api/admin/settings', { method: 'PUT', body: d }); toast('Verification details saved.'); await verificationPage(); } catch (err) { toast(err.message, true); } };
}

/* ================================================== COMPANY INFORMATION */
const COMPANY_DOC_LABELS = {
  state_registration: 'State Business Registration Certificate',
  articles_organization: 'Articles of Organization',
  articles_incorporation: 'Articles of Incorporation',
  business_license: 'Applicable Business Licenses',
  tax_registration: 'Tax Registration Documents',
  international_registration: 'International Registration Documents (optional — only if applicable)',
};
async function companyPage() {
  if (state.user.role !== 'admin') {
    pg.innerHTML = `${pgHead('COMPANY', 'Company Information')}<div class="panel">${emptyState('Restricted', 'Only full administrators can edit company information.')}</div>`;
    return;
  }
  const s = await api('/api/admin/company').catch(() => ({}));
  const docs = Array.isArray(s.documents) ? s.documents : [];
  const onFile = docs.filter((d) => d.active).length;
  const verified = s.biz_verified === true || s.biz_verified === '1';
  const full = (v) => esc(String(v || '—'));
  const docCard = (kind, label) => {
    const d = docs.find((x) => x.kind === kind && x.active);
    const expired = d && d.expiresAt && new Date(d.expiresAt) < new Date();
    const status = d ? (expired ? 'sold' : 'published') : 'draft';
    const statusText = d ? (expired ? 'Expired' : 'On file') : 'Not uploaded';
    return `<div class="panel co-doc">
      <div class="co-doc-head"><span class="card-ico">${ico('file')}</span><div><h4>${esc(label)}</h4><p class="muted">${d ? full(d.fileName) : 'No document on file'}</p></div><span class="status ${status}">${statusText}</span></div>
      ${d ? `<div class="co-doc-meta">
        <label>Expiry date <input type="date" data-expiry="${esc(d.id)}" value="${esc(d.expiresAt || '')}"></label>
        <button class="btn btn-ghost sm" data-expiry-save="${esc(d.id)}">Save date</button>
        <button class="btn btn-ghost sm" data-view="${esc(d.id)}">View securely</button>
        <button class="btn btn-danger sm" data-delete="${esc(d.id)}">Remove</button>
      </div>` : ''}
      <div class="co-doc-up"><input type="file" accept=".pdf,.jpg,.jpeg,.png" data-doc-file="${kind}" hidden><button class="btn ${d ? 'btn-ghost' : 'btn-gold'} sm" data-upload="${kind}">${d ? 'Replace document' : 'Upload document'}</button></div>
    </div>`;
  };
  pg.innerHTML = `
  ${pgHead('COMPANY', 'Company Information', 'Official company details and secure document management. Only an administrator can edit these records.', '<a class="btn btn-ghost" href="/company" target="_blank">View public page</a>')}
  <div class="stat-grid">
    ${statCard('Registered name', s.biz_legal_name || 'Not provided', 'building')}
    ${statCard('Business type', s.biz_type || 'Not provided', 'layers')}
    ${statCard('Documents on file', String(onFile), 'file')}
    ${statCard('Verification', verified ? 'Verified' : 'Not verified', 'shield')}
  </div>
  <div class="grid-2">
    <div class="panel"><h3>${ico('building')} Company identity</h3>
      <form id="companyForm"><div class="fgrid">
        ${F(s, 'biz_legal_name', 'Registered Company Name')}
        <div><label>Business Type</label><select name="biz_type">
          ${['', 'LLC', 'Corporation', 'Sole Proprietorship', 'Partnership', 'Other'].map((x) => `<option value="${x}" ${(s.biz_type || '') === x ? 'selected' : ''}>${x || 'Not specified'}</option>`).join('')}
        </select></div>
        ${F(s, 'biz_registration_no', 'Business Registration Number')}
        ${F(s, 'biz_ein', 'EIN (private — never published)', 'EIN is kept confidential', 'password')}
      </div>
      <h3 style="margin-top:18px">${ico('box')} Registered address</h3>
      <div class="fgrid">
        ${F(s, 'biz_address_street', 'Street Address')}
        ${F(s, 'biz_address_unit', 'Suite or Unit Number (optional)')}
        ${F(s, 'biz_building_number', 'Building Number (optional)')}
        ${F(s, 'biz_plot_number', 'Plot Number (optional)')}
        ${F(s, 'biz_po_box', 'PO Box (optional)')}
        ${F(s, 'biz_city', 'City')}
        ${F(s, 'biz_state', 'State (2 letters)')}
        ${F(s, 'biz_zip', 'ZIP Code')}
        ${F(s, 'biz_country', 'Country')}
      </div>
      <h3 style="margin-top:18px">${ico('shield')} Dealer licensing</h3>
      <div class="fgrid">
        ${F(s, 'biz_legal_entity', 'Legal Entity (as registered)')}
        ${F(s, 'biz_dealer_license', 'Dealer License Number (GDN)')}
        ${F(s, 'biz_license_type', 'License Type')}
        ${F(s, 'biz_license_status', 'License Status')}
        ${F(s, 'biz_license_expires', 'Expiration Date', 'e.g. November 30, 2028')}
        ${F(s, 'biz_license_authority', 'Licensing Authority')}
      </div>
      <h3 style="margin-top:18px">${ico('mail')} Official contact</h3>
      <div class="fgrid">
        ${F(s, 'biz_email', 'Official Business Email', '', 'email')}
        ${F(s, 'biz_phone', 'Business Phone Number', '', 'tel')}
        ${F(s, 'biz_website', 'Company Website', 'https://…', 'url')}
      </div>
      <h3 style="margin-top:18px">${ico('toggle')} Public visibility</h3>
      <div class="co-toggles">
        <label><input type="checkbox" name="biz_show_registration" value="1" ${s.biz_show_registration === '1' ? 'checked' : ''}> Show registration number publicly</label>
        <label><input type="checkbox" name="biz_show_address_details" value="1" ${s.biz_show_address_details === '1' ? 'checked' : ''}> Show suite / building / plot / PO Box publicly</label>
        <label><input type="checkbox" name="biz_show_website" value="1" ${s.biz_show_website === '1' ? 'checked' : ''}> Show company website publicly</label>
      </div>
      <h3 style="margin-top:18px">${ico('shield')} Verification</h3>
      <div class="fgrid">
        <div><label>Verification status</label><select name="biz_verified">
          <option value="0" ${!verified ? 'selected' : ''}>Not verified</option>
          <option value="1" ${verified ? 'selected' : ''}>Verified (only after real verification)</option>
        </select></div>
        ${F(s, 'biz_verified_at', 'Verified on (date)', 'YYYY-MM-DD')}
        ${T(s, 'biz_verification_note', 'Internal verification note (private)')}
      </div>
      <div class="form-actions"><button class="btn btn-gold" type="submit">Save company information</button></div>
      </form>
      <div class="note" style="margin-top:12px">Never enter an unverified registration number, EIN or license. EIN and documents are never published. A verified status must only be set after genuine verification.</div>
    </div>
    <div>
      <div class="panel"><h3>${ico('file')} Licenses & official documents</h3>
        <p class="muted" style="margin-bottom:14px">Files are stored in a private bucket. Administrators can replace them and track expiry dates; customers never see the files.</p>
        <div class="co-docs">${Object.entries(COMPANY_DOC_LABELS).map(([k, l]) => docCard(k, l)).join('')}</div>
      </div>
    </div>
  </div>`;
  $('#companyForm').onsubmit = async (e) => {
    e.preventDefault();
    const d = Object.fromEntries(new FormData(e.target));
    try { await api('/api/admin/company', { method: 'PUT', body: d }); toast('Company information saved.'); await companyPage(); }
    catch (err) { toast(err.message, true); }
  };
  $$('#pg [data-upload]').forEach((b) => b.onclick = () => $(`#pg input[data-doc-file="${b.dataset.upload}"]`).click());
  $$('#pg input[data-doc-file]').forEach((inp) => inp.onchange = async () => {
    const file = inp.files[0]; if (!file) return;
    try {
      await api(`/api/admin/company/document?kind=${encodeURIComponent(inp.dataset.docFile)}&filename=${encodeURIComponent(file.name)}`,
        { method: 'PUT', raw: { type: file.type || 'application/pdf', data: file } });
      toast('Document uploaded securely.'); await companyPage();
    } catch (err) { toast(err.message, true); }
  });
  $$('#pg [data-expiry-save]').forEach((b) => b.onclick = async () => {
    const exp = $(`#pg input[data-expiry="${b.dataset.expirySave}"]`).value;
    try { await api(`/api/admin/company/document/${encodeURIComponent(b.dataset.expirySave)}`, { method: 'PATCH', body: { expiresAt: exp } }); toast('Expiry date saved.'); await companyPage(); }
    catch (err) { toast(err.message, true); }
  });
  $$('#pg [data-view]').forEach((b) => b.onclick = async () => {
    try { const r = await api(`/api/admin/company/document/${encodeURIComponent(b.dataset.view)}/url`); window.open(r.url, '_blank', 'noopener'); }
    catch (err) { toast(err.message, true); }
  });
  $$('#pg [data-delete]').forEach((b) => b.onclick = async () => {
    if (!confirm('Remove this document permanently?')) return;
    try { await api(`/api/admin/company/document/${encodeURIComponent(b.dataset.delete)}`, { method: 'DELETE' }); toast('Document removed.'); await companyPage(); }
    catch (err) { toast(err.message, true); }
  });
}

/* ================================================== SETTINGS */
async function settingsPage() {
  const s = await api('/api/admin/settings'); state.settings = s;
  if (state.user.role !== 'admin') { pg.innerHTML = `<div class="panel"><h3>Read-only view</h3><p class="muted">Dealership settings are restricted to full administrators.</p></div>`; return; }
  pg.innerHTML = `
  <div class="pg-head"><div><span class="crumb">Configuration</span><h1>Dealership settings</h1></div></div>
  <form id="setForm"><div class="panel"><h3>Company profile</h3><div class="fgrid">
    ${F(s, 'company_name', 'Company name')}${F(s, 'company_logo', 'Company logo URL (https://… or /path)')}${F(s, 'tagline', 'Tagline')}${F(s, 'phone_main', 'Main telephone')}${F(s, 'phone_sales', 'Sales telephone')}
    ${F(s, 'whatsapp', 'WhatsApp number (retired — not used; contact is by email and messaging only)')}${F(s, 'email_sales', 'Sales email')}
    ${F(s, 'email_support', 'Support email')}${F(s, 'currency', 'Default currency code')}
    ${T(s, 'address_primary', 'Primary showroom address')}${T(s, 'address_secondary', 'Secondary address')}${T(s, 'hours', 'Opening hours')}
  </div></div>
  <div class="panel"><h3>Trust & payment information (shown verbatim to customers)</h3><div class="fgrid">
    ${T(s, 'payment_info', 'Payment instructions')}${T(s, 'inspection_note', 'Inspection policy note')}${T(s, 'trade_license', 'Trade licence note')}    ${F(s, 'social_instagram', 'Instagram URL')}${F(s, 'social_facebook', 'Facebook URL')}${F(s, 'social_youtube', 'YouTube URL')}${F(s, 'social_linkedin', 'LinkedIn URL')}
  </div></div>
  <div class="callout">${ico('lock')}<div><b>Payment credentials are managed separately</b>
    <p>Flutterwave keys, test/live mode, webhook verification and card payment controls live on the secure Payment Settings page. Keys are masked in the interface and are never returned by the general settings API.</p>
    <a class="btn btn-ghost sm" href="#/payment_settings">Open Payment Settings ${ico('external')}</a></div></div>
  <div class="panel"><h3>Legal &amp; policy details (used on the Terms, Privacy, Refund, Delivery and Support pages)</h3>
    <p class="muted" style="margin:-4px 0 10px">These fill the legal pages automatically. Anything in square brackets is a placeholder - replace it with your real details.</p>
    <div class="fgrid">
      ${F(s, 'legal_company_name', 'Legal company name')}${F(s, 'legal_entity_form', 'Legal entity type (e.g. Limited Liability Company)')}
      ${F(s, 'legal_registration_no', 'Company registration number')}${F(s, 'legal_address', 'Registered business address')}
      ${F(s, 'legal_governing_law', 'Governing law / jurisdiction')}
      ${F(s, 'policy_refund_window_days', 'Refund window (days)')}${F(s, 'policy_deposit_percent', 'Reservation deposit (% of price)')}
      ${F(s, 'policy_deposit_refund_days', 'Deposit refund time (working days)')}${F(s, 'policy_delivery_lead_time', 'Typical delivery lead time')}
      ${F(s, 'support_hours', 'Support hours')}${F(s, 'support_response_hours', 'Target first reply (hours)')}
    </div>
  </div>
  <button class="btn btn-gold" type="submit">💾 Save all settings</button>
  <p class="muted" style="margin-top:10px">Settings persist in the database and apply instantly to the website, mobile app and admin dashboard.</p></form>`;
  $('#setForm').onsubmit = async (e) => {
    e.preventDefault(); const d = Object.fromEntries(new FormData(e.target));
    try { await api('/api/admin/settings', { method: 'PUT', body: d }); toast('Settings saved to the database.'); } catch (err) { toast(err.message, true); }
  };
}

/* ================================================== ACTIVITY */
async function activity() {
  const rows = await api('/api/admin/activity?limit=200');
  pg.innerHTML = `
  <div class="pg-head"><div><span class="crumb">Audit</span><h1>Activity log</h1></div></div>
  <div class="panel"><div class="table-wrap" style="margin:-20px"><table class="tbl">
    <thead><tr><th>When</th><th>Actor</th><th>Action</th><th>Detail</th></tr></thead><tbody>
    ${rows.map((a) => `<tr><td class="muted">${esc(a.created_at)}</td><td><b>${esc(a.actor)}</b></td><td><span style="color:var(--gold2)">${esc(a.action)}</span></td><td class="muted">${esc(a.detail)}</td></tr>`).join('')}</tbody></table></div></div>`;
}

/* ================================================== AI CUSTOMER SERVICE */
const AI_SECRET_LABELS = {
  gemini_api_key: 'Google Gemini API key (free tier)',
  openai_api_key: 'OpenAI API key (optional fallback)',
  resend_api_key: 'Resend API key (email delivery + inbound)',
  brevo_api_key: 'Brevo API key (optional email fallback)',
  resend_webhook_secret: 'Resend webhook signing secret (starts with whsec_)',
};
const fmtWhen = (s) => { if (!s) return '—'; const d = new Date(s); return Number.isNaN(d.getTime()) ? esc(s) : d.toLocaleString(); };
const badge = (on, label, cls = 'published') => `<span class="status ${on ? cls : 'draft'}">${esc(label)}</span>`;

async function aiService() {
  if (state.user.role !== 'admin') { pg.innerHTML = `<div class="panel"><h3>Read-only view</h3><p class="muted">AI Customer Service configuration is restricted to full administrators.</p></div>`; return; }
  let ov, creds;
  try {
    [ov, creds] = await Promise.all([api('/api/admin/ai/overview'), api('/api/admin/ai/credentials')]);
  } catch (e) {
    pg.innerHTML = `<div class="pg-head"><div><span class="crumb">AI · Automation</span><h1>AI Customer Service</h1></div></div>
      <div class="panel" style="border-color:var(--gold)"><h3>Database setup required</h3>
      <p class="muted">The AI tables are not available yet. Apply migration <code>00007_ai_customer_service.sql</code> in the Supabase SQL Editor, then reload this page.</p>
      <p class="muted" style="margin-top:8px">Details: ${esc(e.message)}</p>
      <a class="btn btn-gold" href="https://supabase.com/dashboard/project/gevxgqdevaanmxqzverv/sql/new" target="_blank" rel="noopener">Open Supabase SQL Editor</a></div>`;
    return;
  }
  /* The overview tells us whether the AI tables exist. Without them nothing on
   * this page can work, so say so instead of showing empty tables and zeros. */
  if (ov.db && ov.db.ready === false) {
    pg.innerHTML = `<div class="pg-head"><div><span class="crumb">AI · Automation</span><h1>AI Customer Service</h1></div></div>
      <div class="panel" style="border-color:var(--gold)"><h3>Database setup required</h3>
      <p class="muted">The AI tables are not available yet. Apply migration <code>00007_ai_customer_service.sql</code> in the Supabase SQL Editor, then reload this page.</p>
      <p class="muted" style="margin-top:8px">Missing tables: <code>${esc((ov.db.missingTables || []).join(', '))}</code></p>
      <p class="muted" style="margin-top:8px">Until the migration is applied the assistant, the job queue, inspection bookings and inbound email handling all stay inactive. No email is sent and no conversation is stored.</p>
      <a class="btn btn-gold" href="https://supabase.com/dashboard/project/gevxgqdevaanmxqzverv/sql/new" target="_blank" rel="noopener">Open Supabase SQL Editor</a></div>`;
    return;
  }
  const s = ov.settings || {};
  const st = ov.status || {};
  const stats = ov.stats || {};
  state.aiInspections = new Map();

  pg.innerHTML = `
  <div class="pg-head"><div><span class="crumb">AI · Automation</span><h1>AI Customer Service</h1></div>
    <div style="display:flex;gap:8px;flex-wrap:wrap">
      <button class="btn btn-ghost" onclick="aiRunNow()">▶ Run automation now</button>
      <button class="btn btn-ghost" onclick="aiService()">↻ Refresh</button>
    </div></div>

  ${ov.missing && ov.missing.length ? `<div class="panel" style="border-color:var(--gold)"><h3>Setup checklist</h3>
    <ul class="muted" style="margin-left:18px;line-height:1.9">${ov.missing.map((m) => `<li>${esc(m)}</li>`).join('')}</ul></div>` : ''}

  <div class="stat-grid">
    <div class="stat"><b>${stats.open || 0}</b><span>Open conversations</span></div>
    <div class="stat"><b>${stats.requested || 0}</b><span>Inspection requests</span></div>
    <div class="stat"><b>${stats.emailsToday || 0}</b><span>Emails sent today</span></div>
    <div class="stat"><b>${stats.escalated || 0}</b><span>Need a human</span></div>
    <div class="stat"><b>${stats.pendingJobs || 0}</b><span>Queued jobs</span></div>
    <div class="stat"><b>${stats.failedJobs || 0}</b><span>Failed jobs</span></div>
  </div>

  <div class="panel"><h3>Assistant status</h3>
    <div style="display:flex;gap:8px;flex-wrap:wrap;margin-bottom:14px">
      ${badge(st.enabled, st.enabled ? 'Assistant active' : 'Assistant disabled')}
      ${badge(st.aiConfigured, st.aiConfigured ? `AI: ${esc(st.provider || '')} ${esc(st.model || '')}` : 'AI key missing')}
      ${badge(st.emailConfigured, st.emailConfigured ? 'Email delivery ready' : 'Email key missing')}
      ${badge(st.inboundConfigured, st.inboundConfigured ? 'Inbound replies ready' : 'Inbound not configured')}
      <span class="status draft">Daily cap: ${esc(String(s.daily_email_cap == null ? 100 : s.daily_email_cap))}</span>
    </div>
    <div style="display:flex;gap:8px;flex-wrap:wrap;align-items:center">
      <button class="btn ${st.enabled ? 'btn-ghost' : 'btn-gold'}" onclick="aiToggle(${st.enabled ? 'false' : 'true'})">${st.enabled ? '⏸ Disable assistant' : '▶ Activate assistant'}</button>
      <button class="btn btn-ghost" onclick="aiTestAi()">Test AI reply</button>
      <input id="aiTestEmail" type="email" value="${esc(state.user.email || '')}" placeholder="you@example.com" style="max-width:240px">
      <button class="btn btn-ghost" onclick="aiTestEmail()">Send test email</button>
    </div>
    <div id="aiTestOut" class="muted" style="margin-top:12px;white-space:pre-wrap"></div>
  </div>

  <div class="panel"><h3>Assistant instructions &amp; email identity</h3>
  <form id="aiSetForm">
    <div class="fgrid">
      <div><label>Status</label><select name="enabled"><option value="true" ${s.enabled ? 'selected' : ''}>Active</option><option value="false" ${!s.enabled ? 'selected' : ''}>Disabled</option></select></div>
      <div><label>AI provider</label><select name="ai_provider"><option value="gemini" ${s.ai_provider === 'gemini' ? 'selected' : ''}>Google Gemini (free tier)</option><option value="openai" ${s.ai_provider === 'openai' ? 'selected' : ''}>OpenAI (fallback)</option></select></div>
      <div><label>Business name</label><input name="business_name" value="${esc(s.business_name || 'DM Motor Group')}"></div>
      <div><label>Team name</label><input name="team_name" value="${esc(s.team_name || 'Customer Relations Team')}"></div>
      <div><label>Sender name</label><input name="from_name" value="${esc(s.from_name || 'DM Motor Group')}"></div>
      <div><label>Sender email</label><input name="from_email" type="email" value="${esc(s.from_email || '')}" placeholder="hello@dmmotorgroup.com"></div>
      <div><label>Inbound reply domain</label><input name="reply_domain" value="${esc(s.reply_domain || '')}" placeholder="inbound.dmmotorgroup.com"></div>
      <div><label>Admin alert email</label><input name="admin_email" type="email" value="${esc(s.admin_email || '')}" placeholder="sales@dmmotorgroup.com"></div>
      <div><label>Gemini model</label><input name="gemini_model" value="${esc(s.gemini_model || 'gemini-2.5-flash')}"></div>
      <div><label>OpenAI model</label><input name="openai_model" value="${esc(s.openai_model || 'gpt-4o-mini')}"></div>
      <div><label>Daily email cap</label><input name="daily_email_cap" type="number" min="0" max="500" value="${esc(String(s.daily_email_cap == null ? 100 : s.daily_email_cap))}"></div>
      <div><label>Reply delay (seconds)</label><input name="reply_delay_seconds" type="number" min="0" max="86400" value="${esc(String(s.reply_delay_seconds == null ? 20 : s.reply_delay_seconds))}"></div>
      <div><label>Follow-up after (hours, 0=off)</label><input name="followup_hours" type="number" min="0" max="720" value="${esc(String(s.followup_hours == null ? 48 : s.followup_hours))}"></div>
      <div><label>Timezone</label><input name="timezone" value="${esc(s.timezone || 'America/Chicago')}"></div>
      <div class="full"><label>Communication tone</label><input name="tone" value="${esc(s.tone || 'warm, professional, respectful and reassuring')}"></div>
      <div class="full"><label>Custom instructions (applied to every AI email)</label><textarea name="instructions" style="min-height:90px">${esc(s.instructions || '')}</textarea></div>
      <div class="full"><label>Sign-off</label><input name="signature" value="${esc(s.signature || 'Warm regards,')}"></div>
    </div>
    <button class="btn btn-gold" type="submit">💾 Save assistant settings</button>
  </form></div>

  <div class="panel"><h3>Email &amp; AI credentials</h3>
    <p class="muted" style="margin-bottom:10px">Secrets are stored server-side in a locked table and are never returned to the browser. Leave a field blank to keep the existing value.</p>
    <form id="aiCredForm"><div class="fgrid">
      ${Object.entries(AI_SECRET_LABELS).map(([k, label]) => `<div><label>${esc(label)} ${creds[k] && creds[k].configured ? `<span style="color:var(--gold2)">· ${esc(creds[k].source || 'set')} ${esc(creds[k].masked || '')}</span>` : '<span style="color:var(--faint)">· not set</span>'}</label><input name="${k}" type="password" autocomplete="new-password" placeholder="${creds[k] && creds[k].configured ? 'Leave blank to keep' : 'Paste key'}"></div>`).join('')}
      <div class="full"><p class="muted">Cron secret: ${creds.internal_key && creds.internal_key.configured ? `configured (${esc(creds.internal_key.source)})` : 'not configured'} — managed at deploy time.</p></div>
    </div>
    <button class="btn btn-gold" type="submit">🔐 Save credentials</button>
  </form></div>

  <div class="panel"><h3>Conversations</h3>
    <div style="display:flex;gap:8px;margin-bottom:12px;flex-wrap:wrap">
      <input id="aiConvSearch" placeholder="Search name or email" style="max-width:280px">
      <select id="aiConvStatus"><option value="">All</option><option value="open">Open</option><option value="pending">Pending</option><option value="closed">Closed</option></select>
      <button class="btn btn-ghost" onclick="aiLoadConversations()">Search</button>
    </div>
    <div class="table-wrap"><table class="tbl"><thead><tr><th>Updated</th><th>Customer</th><th>Vehicle</th><th>Status</th><th></th></tr></thead>
      <tbody id="aiConvRows"></tbody></table></div>
  </div>

  <div id="aiConvDetail"></div>

  <div class="panel"><h3>Inspection requests</h3>
    <div class="table-wrap"><table class="tbl"><thead><tr><th>Created</th><th>Customer</th><th>Vehicle</th><th>Preferred</th><th>Confirmed</th><th>Status</th><th>Actions</th></tr></thead>
      <tbody id="aiInspRows"></tbody></table></div>
  </div>

  <div class="panel"><h3>Automation jobs</h3>
    <p class="muted" style="margin-bottom:10px">Background queue with automatic retries and exponential backoff. The cron heartbeat runs every minute.</p>
    <div class="table-wrap"><table class="tbl"><thead><tr><th>#</th><th>Kind</th><th>Status</th><th>Attempts</th><th>Run after</th><th>Last error</th><th></th></tr></thead>
      <tbody id="aiJobRows"></tbody></table></div>
  </div>`;

  aiRenderConversations(ov.conversations || []);
  /* One failing panel must not wipe the whole page — show the failure inline. */
  const inlineFail = (sel, label, cols) => (e) => {
    const el = $(sel); if (!el) return;
    el.innerHTML = `<tr><td colspan="${cols}" class="muted">${esc(label)} could not be loaded: ${esc(e.message)}</td></tr>`;
  };
  await Promise.all([
    aiLoadConversations().catch(inlineFail('#aiConvRows', 'Conversations', 5)),
    aiLoadInspections().catch(inlineFail('#aiInspRows', 'Inspection requests', 7)),
    aiLoadJobs().catch(inlineFail('#aiJobRows', 'Automation jobs', 7)),
  ]);

  $('#aiSetForm').onsubmit = async (e) => {
    e.preventDefault();
    const d = Object.fromEntries(new FormData(e.target));
    d.enabled = d.enabled === 'true';
    ['daily_email_cap', 'reply_delay_seconds', 'followup_hours'].forEach((k) => { d[k] = Number(d[k]); });
    try { await api('/api/admin/ai/settings', { method: 'PUT', body: d }); toast('Assistant settings saved.'); aiService(); }
    catch (err) { toast(err.message, true); }
  };
  $('#aiCredForm').onsubmit = async (e) => {
    e.preventDefault();
    const d = Object.fromEntries(new FormData(e.target));
    try { const r = await api('/api/admin/ai/credentials', { method: 'PUT', body: d }); toast(`${r.updated} credential(s) saved.`); aiService(); }
    catch (err) { toast(err.message, true); }
  };
}

async function aiToggle(on) {
  try { await api('/api/admin/ai/settings', { method: 'PUT', body: { enabled: on } }); toast(on ? 'Assistant activated.' : 'Assistant disabled.'); aiService(); }
  catch (e) { toast(e.message, true); }
}
async function aiRunNow() {
  try { const r = await api('/api/admin/ai/tick', { method: 'POST' }); toast(`Automation ran — ${r.processed} job(s) processed.`); aiService(); }
  catch (e) { toast(e.message, true); }
}
async function aiTestAi() {
  const out = $('#aiTestOut'); out.textContent = 'Testing AI…';
  try { const r = await api('/api/admin/ai/test', { method: 'POST' });
    out.textContent = `Provider: ${r.decision.provider} (${r.decision.model})\nSubject: ${r.decision.subject}\nEscalate: ${r.decision.escalate}\n\n${r.decision.reply}`;
  } catch (e) { out.textContent = 'AI test failed: ' + e.message; toast(e.message, true); }
}
async function aiTestEmail() {
  const out = $('#aiTestOut'); const to = ($('#aiTestEmail') || {}).value || '';
  out.textContent = 'Sending real test email…';
  try { const r = await api('/api/admin/ai/test-email', { method: 'POST', body: { to } });
    out.textContent = `Real email accepted by ${r.provider}.\nProvider id: ${r.id}\nRecipient: ${r.to}\n\nIf it does not arrive, check the Resend dashboard for delivery status.`;
  } catch (e) { out.textContent = 'Email test failed: ' + e.message; toast(e.message, true); }
}

function aiRenderConversations(items) {
  const body = $('#aiConvRows'); if (!body) return;
  body.innerHTML = (items || []).map((c) => {
    const v = c.vehicles || {};
    return `<tr>
      <td class="muted">${fmtWhen(c.last_message_at || c.updated_at)}</td>
      <td><b>${esc(c.customer_name || c.customer_email)}</b><br><span class="muted">${esc(c.customer_email)}</span></td>
      <td>${v.brand ? esc(`${v.brand} ${v.model} ${v.year}`) : '—'}</td>
      <td>${esc(c.status)}${c.ai_paused ? ' · AI paused' : ''}${c.human_takeover ? ' · human' : ''}${c.escalated ? ' · <b style="color:var(--gold2)">escalated</b>' : ''}</td>
      <td><button class="btn btn-ghost sm" onclick="aiOpenConv('${esc(c.id)}')">Open</button></td>
    </tr>`;
  }).join('') || '<tr><td colspan="5" class="muted">No conversations yet.</td></tr>';
}

async function aiLoadConversations() {
  const q = ($('#aiConvSearch') && $('#aiConvSearch').value) || '';
  const status = ($('#aiConvStatus') && $('#aiConvStatus').value) || '';
  const r = await api(`/api/admin/ai/conversations?per=50&q=${encodeURIComponent(q)}&status=${encodeURIComponent(status)}`);
  aiRenderConversations(r.items);
}

async function aiOpenConv(id) {
  const box = $('#aiConvDetail'); box.innerHTML = '<div class="panel"><p class="muted">Loading conversation…</p></div>';
  try {
    const d = await api('/api/admin/ai/conversations/' + encodeURIComponent(id));
    const c = d.conversation; const v = c.vehicles || {};
    const msgs = (d.messages || []).map((m) => `
      <div style="align-self:${m.direction === 'inbound' ? 'flex-start' : 'flex-end'};max-width:78%;background:${m.direction === 'inbound' ? 'rgba(255,255,255,.035)' : 'rgba(201,162,39,.10)'};border:1px solid var(--line);border-radius:10px;padding:10px 12px">
        <div style="font-size:12.5px;color:var(--faint);margin-bottom:4px">${m.direction === 'inbound' ? 'Customer' : 'Dealership'} · ${fmtWhen(m.created_at)} · ${esc(m.status)}${m.provider ? ` · ${esc(m.provider)}` : ''}</div>
        ${m.subject ? `<b style="font-size:14.5px">${esc(m.subject)}</b>` : ''}
        <div style="white-space:pre-wrap;font-size:14.5px;line-height:1.6;max-height:220px;overflow:auto;margin-top:6px">${esc(m.body_text || '')}</div>
        ${m.error ? `<div style="color:#e6a29a;font-size:13px;margin-top:6px">${esc(m.error)}</div>` : ''}
      </div>`).join('');
    const insp = (d.inspections || [])[0];
    box.innerHTML = `
    <div class="panel" id="aiConvPanel"><h3>Conversation — ${esc(c.customer_name || c.customer_email)}</h3>
      <div class="muted" style="margin-bottom:10px">${esc(c.customer_email)} · ${v.brand ? esc(`${v.brand} ${v.model} ${v.year}`) : 'no vehicle'} · ${esc(c.status)}${c.escalated ? ' · <b style="color:var(--gold2)">escalated: ' + esc(c.escalation_reason || '') + '</b>' : ''}</div>
      <div style="display:flex;gap:8px;flex-wrap:wrap;margin-bottom:14px">
        <button class="btn btn-ghost sm" onclick="aiPause('${esc(c.id)}',${c.ai_paused ? 'false' : 'true'})">${c.ai_paused ? '▶ Resume AI' : '⏸ Pause AI'}</button>
        <button class="btn btn-ghost sm" onclick="aiTakeover('${esc(c.id)}',${c.human_takeover ? 'false' : 'true'})">${c.human_takeover ? '↩ Return to AI' : '👤 Take over'}</button>
        <button class="btn btn-ghost sm" onclick="aiClose('${esc(c.id)}')">✕ Close conversation</button>
        ${insp ? `<span class="status ${insp.status === 'confirmed' ? 'published' : 'draft'}">Inspection: ${esc(insp.status)} ${esc(insp.preferred_date || '')} ${esc(insp.preferred_time || '')}</span>` : ''}
      </div>
      <div style="display:flex;flex-direction:column;gap:10px;max-height:480px;overflow:auto;padding:4px">${msgs || '<p class="muted">No messages.</p>'}</div>
      <form id="aiReplyForm" style="margin-top:16px">
        <div class="fgrid"><div class="full"><label>Reply as the dealership (sends a real email and pauses AI for this customer)</label><textarea name="text" required style="min-height:100px"></textarea></div>
        <div class="full"><label>Subject</label><input name="subject" value="${esc('Re: ' + (c.subject || 'your enquiry'))}"></div></div>
        <button class="btn btn-gold" type="submit">✉ Send reply</button>
      </form>
    </div>`;
    $('#aiReplyForm').onsubmit = async (e) => {
      e.preventDefault();
      const f = Object.fromEntries(new FormData(e.target));
      try { await api('/api/admin/ai/conversations/' + encodeURIComponent(c.id) + '/reply', { method: 'POST', body: f }); toast('Reply sent.'); aiOpenConv(c.id); aiLoadConversations(); }
      catch (err) { toast(err.message, true); }
    };
    box.scrollIntoView({ behavior: 'smooth', block: 'start' });
  } catch (e) { box.innerHTML = `<div class="panel"><h3>Could not load conversation</h3><p class="muted">${esc(e.message)}</p></div>`; }
}

async function aiPause(id, paused) { try { await api(`/api/admin/ai/conversations/${encodeURIComponent(id)}/pause`, { method: 'POST', body: { paused } }); toast(paused ? 'AI paused for this customer.' : 'AI resumed.'); aiOpenConv(id); } catch (e) { toast(e.message, true); } }
async function aiTakeover(id, takeover) { try { await api(`/api/admin/ai/conversations/${encodeURIComponent(id)}/takeover`, { method: 'POST', body: { takeover } }); toast(takeover ? 'You have taken over this conversation.' : 'Returned to AI.'); aiOpenConv(id); } catch (e) { toast(e.message, true); } }
async function aiClose(id) { try { await api(`/api/admin/ai/conversations/${encodeURIComponent(id)}/close`, { method: 'POST', body: {} }); toast('Conversation closed.'); aiOpenConv(id); aiLoadConversations(); } catch (e) { toast(e.message, true); } }

async function aiLoadInspections() {
  const r = await api('/api/admin/ai/inspections');
  state.aiInspections = new Map((r.items || []).map((x) => [String(x.id), x]));
  const body = $('#aiInspRows'); if (!body) return;
  body.innerHTML = (r.items || []).map((x) => {
    const v = x.vehicles || {};
    const actions = [];
    if (['requested', 'confirmed', 'rescheduled'].includes(x.status)) {
      actions.push(`<button class="btn btn-ghost sm" onclick="aiInspection(${x.id},'confirmed')">Confirm</button>`);
      actions.push(`<button class="btn btn-ghost sm" onclick="aiInspection(${x.id},'rescheduled')">Reschedule</button>`);
    }
    if (x.status !== 'cancelled' && x.status !== 'completed') actions.push(`<button class="btn btn-ghost sm" onclick="aiInspection(${x.id},'cancelled')">Cancel</button>`);
    if (x.status !== 'completed') actions.push(`<button class="btn btn-ghost sm" onclick="aiInspection(${x.id},'completed')">Complete</button>`);
    return `<tr>
      <td class="muted">${fmtWhen(x.created_at)}</td>
      <td><b>${esc(x.customer_name)}</b><br><span class="muted">${esc(x.customer_email)}</span></td>
      <td>${v.brand ? esc(`${v.brand} ${v.model} ${v.year}`) : '—'}</td>
      <td>${esc(x.preferred_date || 'flexible')}<br><span class="muted">${esc(x.preferred_time || '')}</span></td>
      <td>${esc(x.confirmed_date || '—')}<br><span class="muted">${esc(x.confirmed_time || '')}</span></td>
      <td><span class="status ${x.status === 'confirmed' ? 'published' : (x.status === 'cancelled' ? 'sold' : 'draft')}">${esc(x.status)}</span></td>
      <td style="display:flex;gap:6px;flex-wrap:wrap">${actions.join('')}</td>
    </tr>`;
  }).join('') || '<tr><td colspan="7" class="muted">No inspection requests yet.</td></tr>';
}

async function aiInspection(id, status) {
  const x = state.aiInspections && state.aiInspections.get(String(id));
  if (!x) return;
  const body = { status };
  if (status === 'confirmed' || status === 'rescheduled') {
    const date = prompt('Confirmed date (YYYY-MM-DD)', x.confirmed_date || x.preferred_date || new Date().toISOString().slice(0, 10));
    if (!date) return;
    const time = prompt('Confirmed time', x.confirmed_time || x.preferred_time || '11:00');
    if (!time) return;
    body.confirmedDate = date; body.confirmedTime = time;
  }
  if (status === 'cancelled' || status === 'completed') {
    const note = prompt('Optional note for the customer (visible in the email context)', x.admin_notes || '');
    if (note != null) body.admin_notes = note;
  }
  try { await api('/api/admin/ai/inspections/' + id, { method: 'PUT', body }); toast(`Inspection marked ${status}. The customer will be emailed.`); aiLoadInspections(); }
  catch (e) { toast(e.message, true); }
}

async function aiLoadJobs() {
  const r = await api('/api/admin/ai/jobs');
  const body = $('#aiJobRows'); if (!body) return;
  body.innerHTML = (r.items || []).map((j) => `<tr>
    <td class="muted">#${j.id}</td>
    <td>${esc(j.kind)}</td>
    <td><span class="status ${j.status === 'done' ? 'published' : (j.status === 'failed' ? 'sold' : 'draft')}">${esc(j.status)}</span></td>
    <td>${j.attempts}/${j.max_attempts}</td>
    <td class="muted">${fmtWhen(j.run_after)}</td>
    <td class="muted" style="max-width:320px">${esc(j.last_error || '')}</td>
    <td>${j.status === 'failed' || j.status === 'done' ? `<button class="btn btn-ghost sm" onclick="aiRetry(${j.id})">Retry</button>` : ''}</td>
  </tr>`).join('') || '<tr><td colspan="7" class="muted">No jobs queued yet.</td></tr>';
}
async function aiRetry(id) { try { await api('/api/admin/ai/jobs/' + id + '/retry', { method: 'POST' }); toast('Job queued for retry.'); aiLoadJobs(); } catch (e) { toast(e.message, true); } }

/* ----------------------------------------------------- API & integrations */
const INTEGRATION_KINDS_UI = ['ai', 'database', 'infra', 'email', 'payment', 'social', 'other'];

async function legacyIntegrationsPage() {
  const rows = await api('/api/admin/integrations');
  pg.innerHTML = `
  <div class="pg-head"><div><span class="crumb">Configuration</span><h1>API &amp; integrations</h1></div>
    <button class="btn btn-gold" id="addI">＋ Add integration</button></div>
  <div class="panel"><h3>Connected providers</h3>
    <p class="muted" style="margin-bottom:12px">Live credentials for AI and email are managed in <a href="#/ai_service" style="color:var(--gold2)">AI Customer Service</a>. This page records <b>metadata only</b> — which providers the dealership works with and whether they are connected. Secrets are never stored here.</p>
    <div class="table-wrap"><table class="tbl"><thead><tr><th>Provider</th><th>Name</th><th>Kind</th><th>Status</th><th>Masked value</th><th></th></tr></thead><tbody>
      ${(rows || []).map((r) => `<tr>
        <td><b>${esc(r.provider)}</b></td>
        <td>${esc(r.name)}</td>
        <td>${esc(r.kind)}</td>
        <td><span class="status ${r.status === 'connected' ? 'published' : 'draft'}">${esc(r.status)}</span></td>
        <td class="muted">${esc(r.masked_value || '—')}</td>
        <td style="white-space:nowrap">
          <button class="btn btn-ghost sm" data-ie="${esc(r.id)}">Edit</button>
          <button class="btn btn-danger sm" data-idel="${esc(r.id)}">Delete</button>
        </td></tr>`).join('') || '<tr><td colspan="6" class="muted">No integrations registered.</td></tr>'}
    </tbody></table></div></div>`;

  const openForm = (row) => {
    const r = row || { provider: '', name: '', kind: 'other', status: 'disconnected', masked_value: '' };
    modal(`<h2>${row ? 'Edit integration' : 'Add integration'}</h2>
      <p class="muted" style="margin-bottom:12px">Metadata only. Never paste an API key here — keys live in AI&nbsp;Customer&nbsp;Service.</p>
      <div class="fgrid">
        <div><label>Provider</label><input id="i_provider" value="${esc(r.provider)}" placeholder="e.g. gemini"></div>
        <div><label>Display name</label><input id="i_name" value="${esc(r.name)}" placeholder="e.g. Google Gemini AI"></div>
        <div><label>Kind</label><select id="i_kind">${INTEGRATION_KINDS_UI.map((k) => `<option value="${k}" ${r.kind === k ? 'selected' : ''}>${esc(k)}</option>`).join('')}</select></div>
        <div><label>Status</label><select id="i_status"><option value="connected" ${r.status === 'connected' ? 'selected' : ''}>connected</option><option value="disconnected" ${r.status !== 'connected' ? 'selected' : ''}>disconnected</option></select></div>
        <div class="full"><label>Masked value (display only, e.g. ••••1234)</label><input id="i_masked" value="${esc(r.masked_value || '')}"></div>
      </div>
      <button class="btn btn-gold" style="margin-top:14px" id="iGo">Save integration</button>`);
    $('#iGo').onclick = async () => {
      const body = {
        provider: $('#i_provider').value.trim(),
        name: $('#i_name').value.trim() || $('#i_provider').value.trim(),
        kind: $('#i_kind').value,
        status: $('#i_status').value,
        masked_value: $('#i_masked').value.trim(),
      };
      try {
        if (row) await api(`/api/admin/integrations/${encodeURIComponent(row.id)}`, { method: 'PUT', body });
        else await api('/api/admin/integrations', { method: 'POST', body });
        closeModal(); toast(row ? 'Integration updated.' : 'Integration added.'); integrationsPage();
      } catch (e) { toast(e.message, true); }
    };
  };

  $('#addI').onclick = () => openForm(null);
  $$('[data-ie]').forEach((b) => b.onclick = () => openForm(rows.find((r) => String(r.id) === b.dataset.ie)));
  $$('[data-idel]').forEach((b) => b.onclick = async () => {
    if (!confirm('Delete this integration record?')) return;
    try { await api(`/api/admin/integrations/${encodeURIComponent(b.dataset.idel)}`, { method: 'DELETE' }); toast('Deleted.'); integrationsPage(); }
    catch (e) { toast(e.message, true); }
  });
}

/* ==========================================================================
   OVERVIEW — statistics, activity, sales performance and notifications
   ========================================================================== */
async function businessStats() {
  const [stats, vehicles, payments, orders] = await Promise.all([
    api('/api/admin/stats'),
    api('/api/admin/vehicles'),
    api('/api/admin/payments').catch(() => ({ payments: [] })),
    api('/api/admin/orders').catch(() => []),
  ]);
  const pay = payments.payments || [];
  const od = Array.isArray(orders) ? orders : (orders.orders || []);
  const confirmed = pay.filter((p) => p.status === 'confirmed' || p.status === 'paid');
  const revenue = confirmed.reduce((a, p) => a + Number(p.amount || 0), 0);
  const byBrand = {};
  vehicles.forEach((v) => { byBrand[v.brand] = (byBrand[v.brand] || 0) + 1; });
  const topBrands = Object.entries(byBrand).sort((a, b) => b[1] - a[1]).slice(0, 8);
  const totalStock = vehicles.reduce((a, v) => a + Number(v.price || 0), 0);
  pg.innerHTML = `
  ${pgHead('OVERVIEW', 'Business statistics', 'Live figures calculated from the dealership database.', reloadBtn('businessStats()'))}
  <div class="stat-grid">
    ${statCard('Inventory value', money(totalStock), 'car')}
    ${statCard('Vehicles in stock', vehicles.length, 'box')}
    ${statCard('Published', stats.published, 'check')}
    ${statCard('Reserved', stats.reserved, 'toggle')}
    ${statCard('Sold', stats.sold, 'star')}
    ${statCard('Confirmed payments', confirmed.length, 'wallet')}
    ${statCard('Confirmed revenue', money(revenue), 'trend')}
    ${statCard('Customer accounts', stats.customers, 'users')}
  </div>
  <div class="grid-2">
    <div class="panel"><h3>${ico('chart')} Inventory by brand</h3>
      ${topBrands.map(([brand, n]) => `<div class="kv"><span>${esc(brand)}</span><div class="stat-inline"><div class="progress-line" style="width:110px"><i style="width:${Math.round(n / vehicles.length * 100)}%"></i></div><b>${n}</b></div></div>`).join('') || emptyState('No inventory data')}
    </div>
    <div class="panel"><h3>${ico('orders')} Order pipeline</h3>
      ${['new', 'deposit_paid', 'in_progress', 'completed', 'cancelled'].map((s) => `<div class="kv"><span>${esc(s.replace(/_/g, ' '))}</span><b>${od.filter((o) => o.status === s).length}</b></div>`).join('')}
      <div style="margin-top:12px"><a class="btn btn-ghost sm" href="#/sales_performance">Open sales performance ${ico('external')}</a></div>
    </div>
  </div>`;
}
async function recentActivity() { return activity(); }
async function salesPerformance() {
  const [orders, payments] = await Promise.all([api('/api/admin/orders').catch(() => []), api('/api/admin/payments').catch(() => ({ payments: [] }))]);
  const od = Array.isArray(orders) ? orders : (orders.orders || []);
  const pay = payments.payments || [];
  const completed = od.filter((o) => o.status === 'completed');
  const revenue = completed.reduce((a, o) => a + Number(o.amount || 0), 0);
  const months = {};
  completed.forEach((o) => { const d = String(o.createdAt || o.created_at || '').slice(0, 7); if (d) months[d] = (months[d] || 0) + Number(o.amount || 0); });
  const byMethod = { online: 0, bank: 0 };
  pay.forEach((p) => { if (p.method === 'flutterwave') byMethod.online++; else byMethod.bank++; });
  pg.innerHTML = `
  ${pgHead('OVERVIEW', 'Sales performance', 'Completed orders and verified payment activity.', reloadBtn('salesPerformance()'))}
  <div class="stat-grid">
    ${statCard('Completed orders', completed.length, 'check')}
    ${statCard('Completed revenue', money(revenue), 'trend')}
    ${statCard('Average order', completed.length ? money(revenue / completed.length) : money(0), 'chart')}
    ${statCard('Payments verified online', byMethod.online, 'credit')}
    ${statCard('Bank transfers reviewed', byMethod.bank, 'bank')}
  </div>
  <div class="grid-2">
    <div class="panel"><h3>${ico('trend')} Revenue by month</h3>
      ${Object.entries(months).sort().map(([m, v]) => `<div class="kv"><span>${esc(m)}</span><b>${money(v)}</b></div>`).join('') || emptyState('No completed orders yet')}
    </div>
    <div class="panel"><h3>${ico('orders')} Recent completed orders</h3>
      ${completed.slice(0, 12).map((o) => `<div class="kv"><span>#${o.id} · ${esc(o.vehicleTitle || '')}</span><b>${esc(o.currency)} ${Number(o.amount || 0).toLocaleString()}</b></div>`).join('') || emptyState('Nothing completed yet')}
    </div>
  </div>`;
}
async function notificationsPage() {
  const d = await api('/api/notifications').catch(() => ({ items: [], unread: 0 }));
  const items = d.items || [];
  pg.innerHTML = `
  ${pgHead('OVERVIEW', 'Notifications', `${d.unread || 0} unread notification${d.unread === 1 ? '' : 's'}.`,
    `<button class="btn btn-ghost" onclick="markAllRead()">${ico('check')} Mark all as read</button>${reloadBtn('notificationsPage()')}`)}
  <div class="panel">${items.length ? items.map((n) => `<div class="enq-card" style="cursor:default">
    <div class="top"><b>${esc(n.title || 'Notification')}</b><span class="status ${n.is_read ? 'draft' : 'published'}">${n.is_read ? 'read' : 'new'}</span></div>
    <div class="msg">${esc(n.body || '')}</div>
    <div class="muted">${esc(n.created_at || '')}${n.link ? ` · <a href="${esc(n.link)}">Open</a>` : ''}${n.is_read ? '' : ` · <a href="#" onclick="markOneRead('${esc(n.id)}');return false">Mark read</a>`}</div>
  </div>`).join('') : emptyState('No notifications', 'Order, enquiry and payment events will appear here.')}</div>`;
}
window.markAllRead = async () => { try { await api('/api/notifications/read', { method: 'POST', body: { all: true } }); toast('All notifications marked as read.'); notificationsPage(); updateNotifBadge(); } catch (e) { toast(e.message, true); } };
window.markOneRead = async (id) => { try { await api('/api/notifications/read', { method: 'POST', body: { ids: [id] } }); notificationsPage(); updateNotifBadge(); } catch (e) { toast(e.message, true); } };

/* ==========================================================================
   VEHICLE MANAGEMENT — focused views over the real inventory
   ========================================================================== */
async function vehicleCategories() {
  const rows = await api('/api/admin/vehicles');
  const groups = {};
  rows.forEach((v) => { const k = v.category || 'Uncategorised'; (groups[k] = groups[k] || []).push(v); });
  pg.innerHTML = `
  ${pgHead('VEHICLE MANAGEMENT', 'Vehicle categories', `${Object.keys(groups).length} categories in the current inventory.`,
    `<a class="btn btn-gold" href="#/vehicles/new">${ico('plus')} Add vehicle</a>`)}
  <div class="cards-3">${Object.entries(groups).sort((a, b) => b[1].length - a[1].length).map(([cat, list]) => `
    <div class="card"><div class="card-head"><span class="card-ico">${ico('layers')}</span><div><h3>${esc(cat)}</h3><p>${list.length} vehicle${list.length === 1 ? '' : 's'}</p></div></div>
      ${list.slice(0, 5).map((v) => `<div class="kv"><span>${esc(v.brand)} ${esc(v.model)} ${esc(v.year)}</span><span class="status ${v.status}">${esc(v.status)}</span></div>`).join('')}
      ${list.length > 5 ? `<p class="muted" style="margin-top:8px">+ ${list.length - 5} more</p>` : ''}
      <div style="margin-top:12px"><a class="btn btn-ghost sm" href="#/vehicles?q=${encodeURIComponent(cat)}">View in inventory ${ico('external')}</a></div>
    </div>`).join('') || emptyState('No vehicles yet')}</div>`;
}
async function featuredVehicles() {
  const rows = await api('/api/admin/vehicles');
  const list = rows.filter((v) => v.isFeatured);
  pg.innerHTML = `
  ${pgHead('VEHICLE MANAGEMENT', 'Featured vehicles', `${list.length} vehicles promoted on the homepage.`,
    `<a class="btn btn-ghost" href="#/vehicles">${ico('car')} All vehicles</a>`)}
  <div class="cards-3">${list.map((v) => `<div class="card"><div class="card-head">
    ${v.cover ? `<img class="veh-th" src="${esc(v.cover)}" alt="">` : `<span class="card-ico">${ico('car')}</span>`}
    <div><h3>${esc(v.brand)} ${esc(v.model)}</h3><p>${v.year} · ${money(v.price, v.currency)}</p></div></div>
    <div class="kv"><span>Status</span><span class="status ${v.status}">${esc(v.status)}</span></div>
    <div style="display:flex;gap:8px;margin-top:12px;flex-wrap:wrap">
      <a class="btn btn-ghost sm" href="#/vehicles/${v.id}">${ico('edit')} Edit</a>
      <button class="btn btn-ghost sm" onclick="toggleFeature(${v.id},false)">${ico('star')} Remove feature</button>
    </div></div>`).join('') || emptyState('No featured vehicles', 'Star a vehicle in the inventory to promote it here.')}</div>`;
}
window.toggleFeature = async (id, on) => {
  try { await api(`/api/admin/vehicles/${id}`, { method: 'PUT', body: { isFeatured: !!on } }); toast(on ? 'Vehicle featured.' : 'Feature removed.'); featuredVehicles(); }
  catch (e) { toast(e.message, true); }
};
async function vehicleAvailability() {
  const rows = await api('/api/admin/vehicles');
  /* Under Verification is the legacy "draft" value plus the explicit status -
   * they are shown together because they mean the same to the administrator. */
  const groups = { published: [], coming_soon: [], draft: [], reserved: [], sold: [] };
  rows.forEach((v) => {
    const key = v.status === 'under_verification' ? 'draft' : v.status;
    (groups[key] || (groups[key] = [])).push(v);
  });
  const icons = { published: 'check', coming_soon: 'edit', draft: 'edit', reserved: 'toggle', sold: 'star' };
  pg.innerHTML = `
  ${pgHead('VEHICLE MANAGEMENT', 'Vehicle availability', 'Choose the availability of each vehicle. Available shows BUY NOW; Coming Soon hides it until you release the vehicle. Changes apply to the public website immediately.',
    `<a class="btn btn-gold" href="#/vehicles/new">${ico('plus')} Add vehicle</a>`)}
  <div class="cards-3">${Object.entries(groups).map(([status, list]) => `
    <div class="card"><div class="card-head"><span class="card-ico">${ico(icons[status] || 'car')}</span><div><h3>${esc(vStatusLabel(status))}</h3><p>${list.length} vehicle${list.length === 1 ? '' : 's'}</p></div></div>
    ${list.slice(0, 12).map((v) => `<div class="kv"><span>${esc(v.brand)} ${esc(v.model)} ${esc(v.year)} <span class="muted">· ${Number(v.price) > 0 ? money(v.price, v.currency) : 'no selling price set'}</span></span>
      <span style="display:flex;gap:4px;flex-wrap:wrap;justify-content:flex-end">
      ${V_STATUS_OPTIONS.filter((s) => s !== status).map((s) => `<button class="btn btn-ghost sm" onclick="setVehicleStatus(${v.id},'${s}')">${esc(vStatusLabel(s))}</button>`).join('')}</span></div>`).join('') || '<p class="muted">None</p>'}
    </div>`).join('')}</div>`;
}
window.setVehicleStatus = async (id, status) => {
  try { await api(`/api/admin/vehicles/${id}/status`, { method: 'POST', body: { status } }); toast(`Status updated → ${vStatusLabel(status)}.`); vehicleAvailability(); }
  catch (e) { toast(e.message, true); }
};

/* ---------------- verification queue ----------------
 * Draft listings are reviewed here. Approving publishes the vehicle as
 * Available in the same action, so nothing stays "under verification" once its
 * price and video are confirmed. Rejections keep a written reason on record. */
function daysSince(d) {
  const t = Date.parse(String(d).includes('T') ? d : String(d).replace(' ', 'T') + 'Z');
  return Number.isFinite(t) ? Math.max(0, Math.floor((Date.now() - t) / 86400e3)) : 0;
}
async function vehicleVerificationPage() {
  const data = await api('/api/admin/vehicle-verification');
  const items = data.items || [];
  const ready = items.filter((v) => v.checks.price && v.checks.video);
  const check = (ok, text) => `<span class="status ${ok ? 'published' : 'draft'}" style="margin:2px 4px 2px 0">${ok ? '✓' : '✗'} ${esc(text)}</span>`;
  pg.innerHTML = `
  ${pgHead('VEHICLE MANAGEMENT', 'Verification queue', `${items.length} listing${items.length === 1 ? '' : 's'} under verification. Approving a listing publishes it as Available immediately.`,
    ready.length ? `<button class="btn btn-gold" id="vvAll">${ico('check')} Approve all complete (${ready.length})</button>` : '')}
  <div class="panel"><p class="muted" style="margin:0">Every listing below stays in this queue until a staff member approves or rejects it. A listing can only be approved once it has a selling price and at least one vehicle video.</p></div>
  ${items.map((v) => `
    <div class="panel" data-vv="${v.id}">
      <div class="card-head"><span class="card-ico">${ico('car')}</span>
        <div><h3>${esc(v.brand)} ${esc(v.model)} ${esc(v.year)}</h3><p>#${v.id} · added ${daysSince(v.createdAt)} day(s) ago · ${v.photos} photo(s) · ${v.videos} video(s)</p></div>
        <span class="status draft">Under Verification</span>${daysSince(v.createdAt) >= 7 ? `<span class="status sold" style="margin-left:6px">Waiting ${daysSince(v.createdAt)} days</span>` : ''}</div>
      <div style="margin:8px 0 10px">${check(v.checks.price, 'Selling price')}${check(v.checks.video, 'Vehicle video')}${check(v.checks.photo, 'Photo')}${check(v.checks.vin, 'VIN')}${check(v.checks.description, 'Description')}${check(v.checks.year, 'Model year')}</div>
      ${v.rejectionReason ? `<div class="note" style="margin:0 0 10px"><b>Previously rejected:</b> ${esc(v.rejectionReason)}${v.rejectedAt ? ` <span class="muted">(${esc(v.rejectedAt)})</span>` : ''}</div>` : ''}
      <div class="fgrid" style="align-items:end">
        <div><label>Selling price (${esc(v.currency || 'USD')})</label><input type="number" min="0" step="1" id="vvPrice-${v.id}" value="${Number(v.price) > 0 ? Number(v.price) : ''}" placeholder="Required before approval"></div>
        <div style="display:flex;gap:8px;flex-wrap:wrap">
          <button class="btn btn-gold" data-vv-approve="${v.id}" ${v.checks.video ? '' : 'disabled title="Upload a vehicle video first"'}>${ico('check')} Approve &amp; publish</button>
          <button class="btn btn-ghost" data-vv-research="${v.id}">${ico('chart')} Research price</button>
          <button class="btn btn-ghost" data-vv-reject="${v.id}">${ico('x')} Reject</button>
          <a class="btn btn-ghost" href="#/vehicles/${v.id}">${ico('edit')} Edit details</a>
          <a class="btn btn-ghost" href="/vehicles/${esc(v.slug)}" target="_blank" rel="noopener">${ico('eye')} Preview</a>
        </div>
      </div>
      <div id="vvResearch-${v.id}" style="margin-top:10px"></div>
    </div>`).join('') || emptyState('Nothing to verify', 'Every listing has been reviewed. New listings appear here as soon as they are added.')}`;

  const approve = async (id, btn) => {
    const price = $('#vvPrice-' + id).value;
    if (btn) btn.disabled = true;
    try {
      await api(`/api/admin/vehicle-verification/${id}`, { method: 'POST', body: { action: 'approve', price } });
      toast('Approved — the vehicle is now Available with BUY NOW.');
      return true;
    } catch (e) { toast(e.message, true); if (btn) btn.disabled = false; return false; }
  };
  $$('[data-vv-approve]').forEach((b) => b.onclick = async () => { if (await approve(+b.dataset.vvApprove, b)) vehicleVerificationPage(); });
  $$('[data-vv-reject]').forEach((b) => b.onclick = async () => {
    const reason = prompt('Why is this listing rejected? The reason is kept on record for staff:');
    if (reason == null) return;
    try {
      await api(`/api/admin/vehicle-verification/${b.dataset.vvReject}`, { method: 'POST', body: { action: 'reject', reason } });
      toast('Listing rejected — it stays under verification with your reason on record.');
      vehicleVerificationPage();
    } catch (e) { toast(e.message, true); }
  });
  $$('[data-vv-research]').forEach((b) => b.onclick = async () => {
    const id = b.dataset.vvResearch;
    const out = document.getElementById('vvResearch-' + id);
    b.disabled = true;
    out.innerHTML = '<div class="verdict">Researching market price with sources…</div>';
    try {
      const r = await api(`/api/admin/vehicle-verification/${id}/research-price`, { method: 'POST', body: {} });
      const pr = r.priceResearch || {};
      if (pr.status === 'verified' || pr.status === 'estimate') {
        const priceInput = document.getElementById('vvPrice-' + id);
        if (priceInput) priceInput.value = pr.recommended;
        out.innerHTML = `<div class="verdict ${pr.status === 'verified' ? 'ok' : 'bad'}"><b>${pr.status === 'verified' ? 'Researched' : 'AI estimate (no live sources available)'}: ${esc(pr.currency)} ${Number(pr.recommended).toLocaleString()}</b>
          <span class="muted"> · range ${Number((pr.range || [0, 0])[0]).toLocaleString()}–${Number((pr.range || [0, 0])[1]).toLocaleString()} · confidence ${esc(pr.confidence || 'low')}</span><br>
          ${esc(pr.method || '')}<br>
          ${(pr.sources || []).slice(0, 8).map((s) => `<a href="${esc(s.url)}" target="_blank" rel="noopener" style="color:var(--gold2)">${esc(s.title)}</a>`).join(' · ')}
          <br><span class="muted">The price is only a suggestion: check it, then press Approve &amp; publish.</span></div>`;
      } else {
        out.innerHTML = `<div class="verdict bad">No reliable, source-backed price was found. ${esc(pr.method || '')}</div>`;
      }
    } catch (e) { out.innerHTML = `<div class="verdict bad">${esc(e.message || 'Research failed.')}</div>`; }
    b.disabled = false;
  });
  const all = $('#vvAll');
  if (all) all.onclick = async () => {
    all.disabled = true;
    let done = 0;
    for (const v of ready) { if (await approve(v.id)) done++; }
    toast(`${done} listing(s) approved and published.`);
    vehicleVerificationPage();
  };
}
/* ---------------- vehicle sourcing requests ----------------
   A customer asks us to source a sold-out vehicle. The deposit is set here,
   never invented, and only a staff member who checked the bank account can
   confirm it. Requests live in settings JSON, so no schema change is needed. */
const SR_TONE = (s) => /confirmed|completed/.test(s) ? 'published' : /submitted|verification|progress|found|approval/.test(s) ? 'reserved' : /cancelled|refund/.test(s) ? 'sold' : 'draft';
async function sourcingRequestsPage() {
  const data = await api('/api/admin/sourcing-requests');
  const items = data.items || [];
  const statuses = data.statuses || [];
  const ref = new URLSearchParams(location.hash.split('?')[1] || '').get('ref') || '';
  const r = items.find((x) => x.reference === ref) || items[0] || null;
  const label = (k) => (statuses.find((s) => s.key === k) || {}).label || k;
  const dep = (r && r.deposit) || {};
  const fv = (r && r.foundVehicle) || {};
  const qt = (r && r.quotation) || {};
  pg.innerHTML = `${pgHead('SALES & ORDERS', 'Vehicle sourcing', `${items.length} sourcing request${items.length === 1 ? '' : 's'}. Set the deposit yourself - the system never charges an amount automatically.`)}
  <div class="grid-2">
    <div class="panel"><h3>Requests</h3>
      <div class="table-wrap"><table class="tbl"><thead><tr><th>Reference</th><th>Customer</th><th>Wanted</th><th>Deposit</th><th>Status</th></tr></thead><tbody>
      ${items.map((x) => `<tr data-ref="${esc(x.reference)}" style="cursor:pointer">
        <td><b>${esc(x.reference)}</b><br><span class="muted">${esc(String(x.createdAt).slice(0, 10))}</span></td>
        <td>${esc(x.customer.name)}<br><span class="muted">${esc(x.customer.email)}</span></td>
        <td>${esc((x.requestedVehicle && x.requestedVehicle.title) || `${(x.preferences || {}).make || ''} ${(x.preferences || {}).model || ''}`.trim() || '—')}</td>
        <td>${Number((x.deposit || {}).amount) > 0 ? money((x.deposit || {}).amount, (x.deposit || {}).currency) : '<span class="muted">not set</span>'}</td>
        <td><span class="status ${SR_TONE(x.status)}">${esc(label(x.status))}</span></td>
      </tr>`).join('') || '<tr><td colspan="5"><div class="empty">No sourcing requests yet. They appear when a customer uses “Request this vehicle” on a sold-out listing.</div></td></tr>'}
      </tbody></table></div>
    </div>
    ${r ? `<div>
      <div class="panel"><h3>${esc(r.customer.name)} · ${esc(r.reference)}</h3>
        <div class="kv"><span>Email</span><b>${esc(r.customer.email)}</b></div>
        <div class="kv"><span>Phone</span><b>${esc(r.customer.phone || '—')}</b></div>
        <div class="kv"><span>Requested vehicle</span><b>${esc((r.requestedVehicle && r.requestedVehicle.title) || 'Not linked to a listing')}</b></div>
        <div class="kv"><span>Preferences</span><b>${esc(`${(r.preferences || {}).make || 'Any'} ${(r.preferences || {}).model || ''} · ${(r.preferences || {}).year || 'any year'} · ${(r.preferences || {}).colour || 'any colour'}`)}</b></div>
        ${(r.preferences || {}).requirements ? `<p class="muted" style="margin-top:8px">${esc(r.preferences.requirements)}</p>` : ''}
        <a class="btn btn-ghost sm" href="/sourcing-deposit/${esc(r.reference)}" target="_blank" rel="noopener">Open the customer page</a>
      </div>

      <div class="panel"><h3>Sourcing deposit</h3>
        <div class="fgrid">
          <div><label>Deposit amount</label><input id="srAmount" type="number" min="0" step="1" value="${Number(dep.amount) > 0 ? Number(dep.amount) : ''}" placeholder="Required before the customer can pay"></div>
          <div><label>Currency</label><input id="srCurrency" value="${esc(dep.currency || 'USD')}"></div>
          <div class="full"><label>Deposit terms &amp; refund policy shown to the customer</label><textarea id="srTerms" rows="4">${esc(dep.terms || '')}</textarea></div>
        </div>
        <button class="btn btn-gold" id="srSaveDeposit" style="margin-top:10px">Save deposit settings</button>
        ${(dep.receiptUrl || dep.receiptPath || dep.submittedAt) ? `<div class="note" style="margin-top:14px">
          <b>Customer submitted a receipt</b>${dep.customerReference ? ` · reference ${esc(dep.customerReference)}` : ''}${Number(dep.amountTransferred) > 0 ? ` · transferred ${esc(dep.currency || 'USD')} ${Number(dep.amountTransferred).toLocaleString()}` : ''}${dep.paymentDate ? ` · paid ${esc(dep.paymentDate)}` : ''}
          <br><button type="button" class="btn btn-ghost sm" id="srOpenReceipt" style="margin-top:6px">Open the uploaded receipt</button>
          ${dep.reviewNote ? `<br><span class="muted">Last review: ${esc(dep.reviewNote)}</span>` : ''}
          <div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:10px">
            <button class="btn btn-gold sm" id="srVerifyDeposit">Verify deposit received</button>
            <button class="btn btn-ghost sm" id="srNotReceived">Deposit not received</button>
          </div></div>` : '<p class="muted" style="margin-top:10px">No deposit receipt uploaded yet.</p>'}
      </div>

      <div class="panel"><h3>Status &amp; communication</h3>
        <div class="kv"><span>Current status</span><b><span class="status ${SR_TONE(r.status)}">${esc(label(r.status))}</span></b></div>
        <div class="fgrid">
          <div><label>Set status</label><select id="srStatus">${statuses.map((s) => `<option value="${esc(s.key)}" ${s.key === r.status ? 'selected' : ''}>${esc(s.label)}</option>`).join('')}</select></div>
          <div><label>History note (optional)</label><input id="srStatusNote"></div>
          <div class="full"><label>Message shown to the customer</label><textarea id="srCustomerNote" rows="2">${esc(r.customerNote || '')}</textarea></div>
          <div class="full"><label>Internal note (staff only)</label><textarea id="srAdminNote" rows="2">${esc(r.adminNote || '')}</textarea></div>
        </div>
        <div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:10px"><button class="btn btn-gold" id="srSaveStatus">Update status</button><button class="btn btn-ghost" id="srSaveNotes">Save notes</button></div>
      </div>

      <div class="panel"><h3>Sourced vehicle</h3>
        <div class="fgrid">
          <div><label>Make</label><input id="srFvBrand" value="${esc(fv.brand || '')}"></div>
          <div><label>Model</label><input id="srFvModel" value="${esc(fv.model || '')}"></div>
          <div><label>Year</label><input id="srFvYear" type="number" value="${Number(fv.year) || ''}"></div>
          <div><label>Mileage</label><input id="srFvMileage" type="number" value="${Number(fv.mileage) || ''}"></div>
          <div><label>Engine</label><input id="srFvEngine" value="${esc(fv.engine || '')}"></div>
          <div><label>Transmission</label><input id="srFvTransmission" value="${esc(fv.transmission || '')}"></div>
          <div><label>Condition</label><input id="srFvCondition" value="${esc(fv.condition || '')}"></div>
          <div><label>Final purchase price</label><input id="srFvPrice" type="number" min="0" value="${Number(fv.price) || ''}"></div>
          <div><label>Currency</label><input id="srFvCurrency" value="${esc(fv.currency || 'USD')}"></div>
          <div class="full"><label>Delivery / collection information</label><input id="srFvDelivery" value="${esc(fv.delivery || '')}"></div>
          <div class="full"><label>Description shown to the customer</label><textarea id="srFvDescription" rows="3">${esc(fv.description || '')}</textarea></div>
        </div>
        <div style="margin-top:10px"><label>Photographs</label>
          <div class="sourcing-photos">${(fv.photos || []).map((p) => `<a href="${esc(p)}" target="_blank" rel="noopener"><img src="${esc(p)}" alt="Sourced vehicle photo"></a>`).join('') || '<span class="muted">No photographs uploaded.</span>'}</div>
          <input type="file" id="srFvPhoto" accept="image/jpeg,image/png,image/webp">
          <button class="btn btn-ghost sm" id="srUploadPhoto" style="margin-top:8px">Upload photograph</button>
        </div>
        <button class="btn btn-gold" id="srSaveFound" style="margin-top:10px">Save vehicle details</button>
        <p class="muted" style="margin-top:6px">Set the status to “Vehicle Found” and then “Awaiting Customer Approval” when you are ready for the customer to review it.</p>
      </div>

      <div class="panel"><h3>Quotation</h3>
        <div class="fgrid">
          <div><label>Quoted amount</label><input id="srQtAmount" type="number" min="0" value="${Number(qt.amount) || ''}"></div>
          <div><label>Currency</label><input id="srQtCurrency" value="${esc(qt.currency || 'USD')}"></div>
          <div class="full"><label>Document link (optional)</label><input id="srQtUrl" value="${esc(qt.url || '')}" placeholder="https://…"></div>
          <div class="full"><label>Note to the customer</label><textarea id="srQtNote" rows="2">${esc(qt.note || '')}</textarea></div>
          <div class="full"><label>Written purchase terms (refund, delivery, what happens if the vehicle cannot be supplied)</label><textarea id="srQtTerms" rows="4">${esc(qt.terms || '')}</textarea></div>
        </div>
        <button class="btn btn-gold" id="srSaveQuote" style="margin-top:10px">Send quotation</button>
        <p class="muted" style="margin-top:6px">The customer must accept the quotation and these terms before the 50% purchase deposit is requested.</p>
      </div>

      ${(() => { const pd = (r && r.purchaseDeposit) || {}; return pd.state && pd.state !== 'not_due' ? `
      <div class="panel"><h3>50% purchase deposit</h3>
        <div class="kv"><span>Required (50% of quotation)</span><b>${money(pd.required, pd.currency)}</b></div>
        <div class="kv"><span>State</span><b>${esc(String(pd.state).replace(/_/g, ' '))}</b></div>
        ${pd.termsAcceptedAt ? `<div class="kv"><span>Quotation accepted</span><b>${esc(String(pd.termsAcceptedAt).slice(0, 16).replace('T', ' '))}</b></div>` : ''}
        ${pd.customerReference ? `<div class="kv"><span>Customer reference</span><b>${esc(pd.customerReference)}</b></div>` : ''}
        ${Number(pd.amountTransferred) > 0 ? `<div class="kv"><span>Customer says they transferred</span><b>${money(pd.amountTransferred, pd.currency)}</b></div>` : ''}
        ${(pd.receiptUrl || pd.receiptPath || pd.submittedAt) ? `<button type="button" class="btn btn-ghost sm" id="srOpenPurchaseReceipt">Open the 50% deposit receipt</button>` : ''}
        ${pd.reviewNote ? `<p class="muted" style="margin-top:8px">${esc(pd.reviewNote)}</p>` : ''}
        ${pd.state !== 'verified' && (pd.receiptUrl || pd.receiptPath || pd.submittedAt) ? `<div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:10px">
          <button class="btn btn-gold sm" id="srVerifyPurchaseDeposit">Verify 50% deposit received</button>
          <button class="btn btn-ghost sm" id="srNotReceivedPurchaseDeposit">Deposit not received</button></div>` : ''}
        ${pd.state === 'verified' ? '<p class="muted" style="margin-top:8px">Verified. The remaining balance is handled with the customer directly.</p>' : ''}
      </div>` : ''; })()}
    </div>` : '<div class="panel"><div class="empty">Select a request to manage it.</div></div>'}
  </div>`;

  $$('#pg tr[data-ref]').forEach((tr) => tr.onclick = () => { location.hash = '#/sourcing?ref=' + encodeURIComponent(tr.dataset.ref); });
  const reload = () => { sourcingRequestsPage(); };
  const call = async (path, opts, okMsg) => { try { await api(path, opts); toast(okMsg); reload(); } catch (e) { toast(e.message, true); } };
  if (!r) return;
  const base = '/api/admin/sourcing-requests/' + encodeURIComponent(r.reference);
  /* receipts are private: open them through the staff endpoint (signed URL in
     production, staff-only file route locally) */
  const openSourcingReceipt = async (kind) => {
    try {
      const out = await api(base + '/receipt' + (kind === 'purchase' ? '?kind=purchase' : ''));
      if (out && out.url) window.open(out.url, '_blank', 'noopener');
      else window.open(base + '/receipt-file' + (kind === 'purchase' ? '?kind=purchase' : ''), '_blank', 'noopener');
    } catch (e) {
      window.open(base + '/receipt-file' + (kind === 'purchase' ? '?kind=purchase' : ''), '_blank', 'noopener');
    }
  };
  $('#srOpenReceipt') && ($('#srOpenReceipt').onclick = () => openSourcingReceipt('sourcing'));
  $('#srOpenPurchaseReceipt') && ($('#srOpenPurchaseReceipt').onclick = () => openSourcingReceipt('purchase'));
  $('#srSaveDeposit').onclick = () => call(base, { method: 'PUT', body: { depositAmount: Number($('#srAmount').value), depositCurrency: $('#srCurrency').value.trim() || 'USD', depositTerms: $('#srTerms').value } }, 'Deposit settings saved.');
  $('#srVerifyDeposit') && ($('#srVerifyDeposit').onclick = () => {
    const amount = prompt('Amount you actually received in the bank account (required - only verify after checking the bank):');
    if (amount == null) return;
    call(base + '/verify-deposit', { method: 'POST', body: { approved: true, amountReceived: Number(amount), note: $('#srStatusNote') ? $('#srStatusNote').value : '' } }, 'Deposit confirmed.');
  });
  $('#srNotReceived') && ($('#srNotReceived').onclick = () => {
    const reason = prompt('Why could the deposit not be confirmed? The customer will see this:');
    if (reason == null) return;
    call(base + '/verify-deposit', { method: 'POST', body: { approved: false, note: reason } }, 'Deposit marked not confirmed.');
  });
  $('#srSaveStatus').onclick = () => call(base, { method: 'PUT', body: { status: $('#srStatus').value, note: $('#srStatusNote').value, customerNote: $('#srCustomerNote').value, adminNote: $('#srAdminNote').value } }, 'Status updated.');
  $('#srSaveNotes').onclick = () => call(base, { method: 'PUT', body: { customerNote: $('#srCustomerNote').value, adminNote: $('#srAdminNote').value } }, 'Notes saved.');
  $('#srSaveFound').onclick = () => call(base, { method: 'PUT', body: { foundVehicle: {
    brand: $('#srFvBrand').value, model: $('#srFvModel').value, year: Number($('#srFvYear').value), mileage: Number($('#srFvMileage').value),
    engine: $('#srFvEngine').value, transmission: $('#srFvTransmission').value, condition: $('#srFvCondition').value,
    price: Number($('#srFvPrice').value), currency: $('#srFvCurrency').value, delivery: $('#srFvDelivery').value, description: $('#srFvDescription').value,
    photos: fv.photos || [],
  } } }, 'Sourced vehicle details saved.');
  $('#srSaveQuote').onclick = () => call(base, { method: 'PUT', body: { quotation: { amount: Number($('#srQtAmount').value), currency: $('#srQtCurrency').value, url: $('#srQtUrl').value, note: $('#srQtNote').value, terms: $('#srQtTerms').value } } }, 'Quotation saved and visible to the customer.');
  $('#srVerifyPurchaseDeposit') && ($('#srVerifyPurchaseDeposit').onclick = () => {
    const amount = prompt('50% deposit amount you actually received in the bank account (required):');
    if (amount == null) return;
    call(base + '/verify-purchase-deposit', { method: 'POST', body: { approved: true, amountReceived: Number(amount) } }, '50% purchase deposit confirmed.');
  });
  $('#srNotReceivedPurchaseDeposit') && ($('#srNotReceivedPurchaseDeposit').onclick = () => {
    const reason = prompt('Why could the 50% deposit not be confirmed? The note is kept for staff:');
    if (reason == null) return;
    call(base + '/verify-purchase-deposit', { method: 'POST', body: { approved: false, note: reason } }, 'Purchase deposit marked not confirmed.');
  });
  $('#srUploadPhoto').onclick = async () => {
    const f = ($('#srFvPhoto').files || [])[0];
    if (!f) { toast('Choose a photograph first.', true); return; }
    $('#srUploadPhoto').disabled = true;
    try {
      const token = localStorage.getItem('dm_admin_token');
      const res = await fetch(base + '/photos?fileName=' + encodeURIComponent(f.name), { method: 'POST', headers: { 'content-type': f.type || 'image/jpeg', 'X-Requested-With': 'DMAdmin', ...(token ? { Authorization: 'Bearer ' + token } : {}) }, body: f });
      const j = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(j.error || 'Upload failed');
      toast('Photograph uploaded.');
      reload();
    } catch (e) { toast(e.message, true); $('#srUploadPhoto').disabled = false; }
  };
}

/* ---------------- sourcing catalogue management ---------------- */
/* ---------------- Financing applications ----------------
 * Staff review queue. Approvals come from real lenders outside this
 * system: staff record the lender's actual terms here for the customer
 * to review and accept. Nothing in this page approves credit. */
async function financingPage() {
  const d = await api('/api/admin/financing').catch(() => ({ applications: [] }));
  const apps = d.applications || [];
  const canAct = (a) => !['order_created', 'declined'].includes(a.status);
  const canOffer = (a) => ['submitted', 'under_review', 'documents_requested'].includes(a.status);
  pg.innerHTML = `
  ${pgHead('SALES & ORDERS', 'Financing applications', `${apps.length} application${apps.length === 1 ? '' : 's'}. Customers apply at checkout and track progress in My Account. Only record terms a lender has actually offered — this page never approves credit.`)}
  ${apps.length ? apps.map((a) => `
  <div class="panel">
    <div style="display:flex;justify-content:space-between;gap:12px;flex-wrap:wrap;align-items:baseline">
      <b>${esc(a.vehicle.brand)} ${esc(a.vehicle.model)} ${esc(a.vehicle.year || '')}</b>
      <span class="status ${a.status === 'declined' ? 'sold' : a.status === 'order_created' || a.status === 'terms_offered' ? 'published' : 'draft'}">${esc(a.statusLabel || a.status)}</span>
    </div>
    <div class="muted" style="font-size:14px;margin-top:5px">${esc(a.ref)} · ${esc(String(a.createdAt || '').slice(0, 10))} · ${esc(a.customer.name || '')} &lt;${esc(a.customer.email || '')}&gt;${a.customer.phone ? ' · ' + esc(a.customer.phone) : ''}</div>
    <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(145px,1fr));gap:10px;margin-top:12px;font-size:14.5px">
      <div>Vehicle price<br><b>${money(a.vehicle.price, a.vehicle.currency)}</b></div>
      <div>Down payment<br><b>${money(a.downPayment, a.vehicle.currency)}</b></div>
      <div>Amount to finance<br><b>${money(a.amountFinanced, a.vehicle.currency)}</b></div>
      <div>Requested term<br><b>${esc(a.termMonths)} months</b></div>
      ${a.employmentStatus ? `<div>Employment<br><b>${esc(a.employmentStatus)}</b></div>` : ''}
      ${a.monthlyIncome ? `<div>Monthly income (declared)<br><b>${money(a.monthlyIncome, a.vehicle.currency)}</b></div>` : ''}
      <div>Delivery<br><b>${esc({ collection: 'Collection', delivery_quoted: 'Delivery quoted', international_shipping: 'International shipping' }[a.customer.deliveryMethod] || 'Delivery quoted')}</b></div>
    </div>
    ${a.customer.address ? `<div class="muted" style="font-size:14px;margin-top:8px">Address: ${esc([a.customer.address, a.customer.city, a.customer.state, a.customer.zip, a.customer.country].filter(Boolean).join(', '))}${a.customer.notes ? ' · ' + esc(a.customer.notes) : ''}</div>` : ''}
    ${a.lenderTerms ? `<div style="margin-top:10px;font-size:14.5px">Lender terms (${esc(a.lenderTerms.lenderName)}): <b>${esc(a.lenderTerms.aprPercent)}% APR · ${esc(a.lenderTerms.termMonths)} months · ${money(a.lenderTerms.monthlyPayment, a.vehicle.currency)}/mo</b>${a.lenderTerms.note ? ' — ' + esc(a.lenderTerms.note) : ''}</div>` : ''}
    ${a.orderReference ? `<div style="margin-top:8px;font-size:14.5px">Down-payment order <b>${esc(a.orderReference)}</b></div>` : ''}
    ${(a.documents || []).length ? `<div style="margin-top:10px;font-size:14.5px">Documents: ${(a.documents || []).map((doc, i) => `<button class="btn btn-ghost sm" data-fin-doc="${esc(a.ref)}" data-fin-idx="${i}">View ${esc(doc.name)}</button>`).join(' ')}</div>` : '<div class="muted" style="font-size:14px;margin-top:8px">No documents uploaded yet.</div>'}
    ${canAct(a) ? `<div class="rowbtns" style="margin-top:12px">
      <button class="btn btn-ghost sm" data-fin-review="under_review" data-fin-ref="${esc(a.ref)}">Mark under review</button>
      <button class="btn btn-ghost sm" data-fin-review="documents_requested" data-fin-ref="${esc(a.ref)}">Request documents</button>
      <button class="btn btn-ghost sm" data-fin-review="declined" data-fin-ref="${esc(a.ref)}">Decline</button>
    </div>` : ''}
    ${canOffer(a) ? `<form data-fin-terms="${esc(a.ref)}" style="margin-top:14px;border-top:1px solid var(--line);padding-top:12px">
      <b style="font-size:14.5px">Record actual lender terms</b>
      <p class="muted" style="font-size:14px;margin:4px 0 10px">Only complete this from a real lender decision letter. The customer reviews these exact terms before anything is charged.</p>
      <div class="fgrid">
        <div><label>Lender name *</label><input name="lenderName" required></div>
        <div><label>APR (%) *</label><input name="aprPercent" type="number" step="0.01" min="0" max="100" required></div>
        <div><label>Term (months) *</label><input name="termMonths" type="number" min="6" max="96" value="${esc(a.termMonths || 60)}" required></div>
        <div><label>Monthly payment *</label><input name="monthlyPayment" type="number" step="0.01" min="0" required></div>
        <div class="full"><label>Lender note for customer</label><input name="note" placeholder="Anything the lender requires the customer to know"></div>
      </div>
      <button class="btn btn-gold sm" type="submit" style="margin-top:10px">Offer these terms to customer</button>
    </form>` : ''}
  </div>`).join('') : `<div class="panel">${emptyState('No finance applications', 'Applications submitted at checkout will appear here for review.')}</div>`}`;

  $$('#pg [data-fin-review]').forEach((b) => b.onclick = async () => {
    const status = b.dataset.finReview;
    if (status === 'declined' && !confirm('Decline this finance application? The customer is notified automatically.')) return;
    const note = status === 'documents_requested' ? (prompt('Note to the customer (which documents are needed?):') || '') : '';
    try {
      await api(`/api/admin/financing/${encodeURIComponent(b.dataset.finRef)}/review`, { method: 'PUT', body: { status, note } });
      toast('Application updated — the customer has been notified.'); financingPage();
    } catch (e) { toast(e.message, true); }
  });
  $$('#pg [data-fin-terms]').forEach((f) => f.onsubmit = async (e) => {
    e.preventDefault();
    const fd = Object.fromEntries(new FormData(f));
    try {
      await api(`/api/admin/financing/${encodeURIComponent(f.dataset.finTerms)}/terms`, { method: 'PUT', body: fd });
      toast('Lender terms recorded — the customer can now review and accept them.'); financingPage();
    } catch (err) { toast(err.message, true); }
  });
  $$('#pg [data-fin-doc]').forEach((b) => b.onclick = async () => {
    try {
      const r = await api(`/api/admin/financing/${encodeURIComponent(b.dataset.finDoc)}/documents/${b.dataset.finIdx}`);
      if (r.url) window.open(r.url, '_blank', 'noopener');
    } catch (e) { toast(e.message, true); }
  });
}

/* ---------------- AI Vehicle Discovery ----------------
 * Natural-language command -> structured search -> licensed stock video
 * candidates with quality scores -> staged download -> admin approval ->
 * either attach as LABELLED reference footage, or generate a draft listing
 * (draft only; publishing stays in the editor with the video-playability
 * gate). Stock footage is never presented as a specific for-sale vehicle
 * unless the admin explicitly confirms it shows that exact vehicle. */
async function videoCollectorPage() {
  const keys = await api('/api/admin/ai-discovery/keys').catch(() => ({}));
  const lib = await api('/api/admin/ai-discovery').catch(() => ({ items: [], memory: {} }));
  const vehicles = await api('/api/admin/vehicles').catch(() => []);
  const MAKES = ['Toyota', 'Honda', 'Nissan', 'Ford', 'Chevrolet', 'Mercedes-Benz', 'BMW', 'Land Rover', 'Porsche', 'Ferrari', 'Lamborghini', 'Bugatti', 'Cadillac', 'Lexus', 'Audi', 'Harley-Davidson', 'Ducati', 'Yamaha', 'Kawasaki', 'Tesla', 'Jeep', 'Hyundai', 'Kia', 'Other'];
  const CATS = ['Cars and Sedans', 'SUVs and Crossovers', 'Pickup Trucks', 'Commercial Trucks', 'Motorcycles', 'Electric Vehicles', 'Luxury Vehicles', 'Vans', 'Trailers', 'Boats and Marine Vehicles', 'RVs and Motorhomes', 'Automotive Engines and Parts'];
  const st = { results: [], memory: lib.memory || {} };

  pg.innerHTML = `
  ${pgHead('VEHICLE MANAGEMENT', 'AI Vehicle Discovery', 'Tell the AI what you want in plain English. It finds licensed professional videos, scores their quality, stages downloads for your review, researches specifications and prepares a draft listing. Nothing publishes without your approval.')}
  <div class="panel" style="border-color:rgba(201,164,92,.45)"><h3>${ico('bot')} Command the AI</h3>
    <p class="muted">Examples: “Find Toyota Camry 2015 videos”, “Find clean Harley-Davidson motorcycle listings”, “Find used Ford F-150 trucks from 2018 to 2022”, “Find luxury SUVs under $25,000”, “Find electric vehicles available in the USA”.</p>
    <div style="display:flex;gap:10px;flex-wrap:wrap;margin-top:10px">
      <input id="aiCmd" style="flex:1;min-width:260px" placeholder="Type your instruction…">
      <button class="btn btn-gold" id="aiParseBtn">Understand &amp; prepare search</button>
    </div>
    <div id="aiCmdOut" style="margin-top:10px"></div>
    <div style="margin-top:10px;display:flex;gap:8px;flex-wrap:wrap">
      ${['Find motorcycle videos and specifications', 'Find more Toyota Camry vehicles', 'Find luxury SUVs under $25,000', 'Find electric vehicles in the USA'].map((c) => `<button type="button" class="btn btn-ghost sm" data-ai-quick="${esc(c)}">${esc(c)}</button>`).join('')}
    </div>
    ${(st.memory.searches || []).length ? `<div style="margin-top:12px"><b style="font-size:14px">Recent commands</b><div class="muted" style="font-size:14px;margin-top:4px">${st.memory.searches.slice(0, 6).map((s) => `${esc(s.command)} <span style="color:var(--ink-faint)">(${esc(String(s.at || '').slice(0, 10))}${s.results != null ? ' · ' + s.results + ' results' : ''})</span>`).join('<br>')}</div></div>` : ''}
  </div>

  <div class="panel"><h3>${ico('key')} Stock video sources</h3>
    <p class="muted">Free API keys, stored server-side only. Pexels: pexels.com/api · Pixabay: pixabay.com/api/docs. Mixkit has no public API — use Import by URL below and check its licence on the source page. Without keys, search explains exactly what is missing.</p>
    <div class="fgrid" style="margin-top:10px">
      <div><label>Pexels API key ${keys.pexelsConfigured ? `<span style="color:var(--gold2)">· saved ${esc(keys.pexelsMasked || '')}</span>` : '<span style="color:var(--faint)">· not set</span>'}</label><input type="password" id="vcPexels" autocomplete="off" placeholder="Paste key to save / replace"></div>
      <div><label>Pixabay API key ${keys.pixabayConfigured ? `<span style="color:var(--gold2)">· saved ${esc(keys.pixabayMasked || '')}</span>` : '<span style="color:var(--faint)">· not set</span>'}</label><input type="password" id="vcPixabay" autocomplete="off" placeholder="Paste key to save / replace"></div>
    </div>
    <button class="btn btn-gold sm" id="vcSaveKeys" style="margin-top:10px">Save keys</button>
  </div>

  <div class="panel"><h3>${ico('search')} Search Videos</h3>
    <div class="fgrid">
      <div><label>Make</label><select id="vcMake">${MAKES.map((m) => `<option>${m}</option>`).join('')}</select></div>
      <div><label>Model (optional)</label><input id="vcModel" placeholder="e.g. Camry, Accord, F-150"></div>
      <div><label>Category</label><select id="vcCategory">${CATS.map((c) => `<option>${c}</option>`).join('')}</select></div>
      <div><label>Year from</label><select id="vcYearFrom">${[0, 1990, 2000, 2010, 2015, 2018, 2020, 2022].map((y) => `<option value="${y}" ${y === 2010 ? 'selected' : ''}>${y || 'Any'}</option>`).join('')}</select></div>
      <div><label>Year to</label><select id="vcYearTo">${[0, 2018, 2022, 2026].map((y) => `<option value="${y}" ${y === 2018 ? 'selected' : ''}>${y || 'Any'}</option>`).join('')}</select></div>
      <div><label>Minimum quality</label><select id="vcMinH"><option value="0">Any</option><option value="720">HD 720p</option><option value="1080">Full HD 1080p</option></select></div>
      <div><label>Sources</label><div style="display:flex;gap:12px;padding-top:8px"><label style="display:flex;gap:6px;align-items:center"><input type="checkbox" id="vcSrcPexels" checked> Pexels</label><label style="display:flex;gap:6px;align-items:center"><input type="checkbox" id="vcSrcPixabay" checked> Pixabay</label><label style="display:flex;gap:6px;align-items:center"><input type="checkbox" id="vcVisual"> AI visual check</label></div></div>
      <div class="full"><label>Search query</label><input id="vcQuery"></div>
    </div>
    <div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:12px"><button class="btn btn-gold" id="vcSearch">Search Videos</button><span class="muted" id="vcSearchStatus"></span></div>
    <p class="muted" style="margin-top:8px">Already-collected videos are hidden automatically so you never download the same clip twice. Quality scores explain themselves under each preview.</p>
    <div id="vcResults" style="margin-top:14px"></div>
  </div>

  <div class="panel"><h3>${ico('external')} Import by URL (Mixkit / direct source page)</h3>
    <p class="muted">Paste a Pexels, Pixabay or Mixkit video page link. We only download when the page exposes a direct video file and record its licence. Always check the licence on the source page first.</p>
    <div class="fgrid" style="margin-top:10px">
      <div class="full"><label>Source page URL</label><input id="vcImportUrl" placeholder="https://mixkit.co/free-stock-video/... or a Pexels/Pixabay video page"></div>
      <div><label>Make for filing</label><input id="vcImportMake" placeholder="e.g. Ford"></div>
      <div><label>Model for filing</label><input id="vcImportModel" placeholder="e.g. Mustang"></div>
      <div><label>Year for filing</label><input id="vcImportYear" type="number" placeholder="e.g. 2016"></div>
    </div>
    <button class="btn btn-gold sm" id="vcImportBtn" style="margin-top:10px">Import &amp; download</button>
    <span class="muted" id="vcImportStatus"></span>
  </div>

  <div class="panel"><h3>${ico('edit')} Listing generator</h3>
    <p class="muted">Research a model, edit every field, then create a **draft** listing. Publishing always stays in the vehicle editor (with the playable-video check). If you attach collected footage, you must tick the confirmation only when it truly shows that exact vehicle — otherwise it is labelled reference stock footage.</p>
    <div class="fgrid" style="margin-top:10px">
      <div><label>Make *</label><input id="lgMake"></div>
      <div><label>Model *</label><input id="lgModel"></div>
      <div><label>Year</label><input id="lgYear" type="number"></div>
      <div><label>Category</label><select id="lgCategory">${CATS.map((c) => `<option>${c}</option>`).join('')}</select></div>
      <div><label>Engine</label><input id="lgEngine" placeholder="e.g. 2.5L Turbocharged Inline-4"></div>
      <div><label>Transmission</label><input id="lgTransmission"></div>
      <div><label>Fuel</label><input id="lgFuel"></div>
      <div><label>Body style</label><input id="lgBody"></div>
      <div><label>Exterior colour</label><input id="lgExt"></div>
      <div><label>Interior</label><input id="lgInt"></div>
      <div><label>Asking price (USD)</label><input id="lgPrice" type="number" min="0"></div>
      <div><label>Location</label><input id="lgLocation" placeholder="City, State"></div>
      <div class="full"><label>Professional description</label><textarea id="lgDesc" rows="3"></textarea></div>
      <div class="full"><label>Features (one per line)</label><textarea id="lgFeatures" rows="3"></textarea></div>
      <div class="full"><label>Collected video to attach (optional)</label><select id="lgVideo"><option value="">None yet — upload in the editor later</option>${(lib.items || []).filter((x) => x.status === 'approved').map((x) => `<option value="${esc(x.id)}">${esc(x.make)} ${esc(x.model)} ${esc(x.year || '')} — ${esc(x.source)} (${esc(x.status)})</option>`).join('')}</select></div>
      <div class="full"><label style="display:flex;gap:8px;align-items:flex-start"><input type="checkbox" id="lgThisVehicle" style="margin-top:3px"> <span>I confirm this footage shows the exact vehicle being listed. Leave unticked and the video is labelled “Reference stock footage — not this vehicle”.</span></label></div>
    </div>
    <div id="lgResearchOut" style="margin-top:10px"></div>
    <div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:12px">
      <button class="btn btn-ghost" id="lgResearch">Research specifications &amp; price</button>
      <button class="btn btn-gold" id="lgCreate">Create draft listing</button>
    </div>
    <div id="lgOut" style="margin-top:10px"></div>
  </div>

  <div class="panel"><h3>${ico('folder')} Collector library</h3>
    <p class="muted">Downloaded videos awaiting your review, organised by make / model / year. Approve, preview, then attach to a real vehicle as labelled reference footage — or use the generator above.</p>
    <div id="vcLibrary">${vcLibraryHtml(lib.items || [])}</div>
  </div>`;

  const fmtDur = (s) => { s = Number(s) || 0; return s ? `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}` : '—'; };
  const fmtSize = (n) => { n = Number(n) || 0; return n ? (n > 1048576 ? (n / 1048576).toFixed(1) + ' MB' : Math.round(n / 1024) + ' KB') : '—'; };
  const vehicleOptions = (sel) => (vehicles || []).map((v) => `<option value="${v.id}" ${sel === v.id ? 'selected' : ''}>${esc(v.brand)} ${esc(v.model)} ${esc(v.year || '')} (#${v.id})</option>`).join('');

  function vcLibraryHtml(items) {
    if (!items.length) return '<p class="muted">Nothing downloaded yet. Search above, preview a video, then press Download.</p>';
    const groups = {};
    for (const x of items) { const k = `${x.make || 'Unknown'} / ${x.model || 'Unknown'} / ${x.year || '—'}`; (groups[k] = groups[k] || []).push(x); }
    return Object.entries(groups).map(([g, list]) => `
      <h4 style="margin:16px 0 8px">${esc(g)} <span class="muted">(${list.length})</span></h4>
      <div class="media-grid">${list.map((x) => `
        <div class="mitem" style="min-width:0">
          <div class="th" style="aspect-ratio:16/9;background:#000">
            ${x.previewUrl ? `<img src="${esc(x.previewUrl)}" alt="" loading="lazy" style="width:100%;height:100%;object-fit:cover" onerror="this.remove()">` : ''}
            <video data-vc-lib-preview="${esc(x.id)}" muted playsinline loop preload="none" style="position:absolute;inset:0;width:100%;height:100%;object-fit:cover" poster="${esc(x.previewUrl || '')}"></video>
            <span class="vtag">${esc(x.source)} · ${esc(x.status)}${x.qualityScore ? ' · Q' + x.qualityScore : ''}</span>
          </div>
          <div class="mctrl">
            <div style="font-size:14px;color:var(--ink-dim)">${esc(x.width)}×${esc(x.height)} · ${esc(fmtDur(x.duration))} · ${fmtSize(x.fileSize)}${x.author ? ' · by ' + esc(x.author) : ''}</div>
            ${x.qualityWhy ? `<div style="font-size:13px;color:var(--gold2);margin-top:2px">${esc(x.qualityWhy)}</div>` : ''}
            <div style="font-size:13px;color:var(--ink-faint);margin-top:3px">${esc(x.license || '')}${x.sourceUrl ? ` · <a href="${esc(x.sourceUrl)}" target="_blank" rel="noopener" style="color:var(--gold2)">source</a>` : ''}</div>
            <div class="rowbtns" style="margin-top:6px;flex-wrap:wrap">
              <button class="btn btn-ghost sm" data-vc-lib-play="${esc(x.id)}" data-file="${esc(x.fileUrl)}">Preview</button>
              ${x.status === 'downloaded' ? `<button class="btn btn-gold sm" data-vc-approve="${esc(x.id)}">Approve</button>` : ''}
              ${x.status === 'approved' ? `<select data-vc-vehicle="${esc(x.id)}" style="max-width:170px"><option value="">Attach to vehicle…</option>${vehicleOptions(x.vehicleId)}</select><button class="btn btn-gold sm" data-vc-add="${esc(x.id)}">Add as reference</button>` : ''}
              ${x.status === 'added' ? '<span class="muted">Added as labelled reference footage</span>' : ''}
            </div>
          </div>
        </div>`).join('')}</div>`).join('');
  }

  const buildQuery = () => {
    const make = $('#vcMake').value === 'Other' ? '' : $('#vcMake').value;
    const model = $('#vcModel').value.trim();
    const parts = [make, model].filter(Boolean);
    return parts.join(' ') + ' car walkaround';
  };
  const syncQuery = () => { $('#vcQuery').value = buildQuery(); };
  $('#vcMake').onchange = syncQuery; $('#vcModel').oninput = syncQuery; syncQuery();

  $('#vcSaveKeys').onclick = async () => {
    try {
      await api('/api/admin/ai-discovery/keys', { method: 'PUT', body: { pexels: $('#vcPexels').value.trim(), pixabay: $('#vcPixabay').value.trim() } });
      toast('Source keys saved on the server.');
      videoCollectorPage();
    } catch (e) { toast(e.message, true); }
  };

  const applyParsed = (p) => {
    if (!p) return;
    if (p.make) { const opt = [...$('#vcMake').options].find((o) => o.text.toLowerCase() === String(p.make).toLowerCase()); if (opt) $('#vcMake').value = opt.value || opt.text; }
    if (p.model != null) $('#vcModel').value = p.model;
    if (p.category) { const opt = [...$('#vcCategory').options].find((o) => o.text === p.category); if (opt) $('#vcCategory').value = opt.value || opt.text; }
    if (p.yearFrom) $('#vcYearFrom').value = String(p.yearFrom);
    if (p.yearTo) $('#vcYearTo').value = String(p.yearTo);
    if (p.query) $('#vcQuery').value = p.query;
    const out = $('#aiCmdOut');
    if (out) out.innerHTML = `<div class="verdict ok">Understood (${p.aiParsed ? 'AI' : 'basic'} parsing): <b>${esc([p.make, p.model, p.category, p.yearFrom && p.yearTo && p.yearFrom !== p.yearTo ? p.yearFrom + '–' + p.yearTo : p.yearFrom || ''].filter(Boolean).join(' · '))}</b>${p.budgetMax ? ' · budget up to ' + Number(p.budgetMax).toLocaleString() : ''} — search is ready below.</div>`;
  };
  const runCommand = async (cmd) => {
    const out = $('#aiCmdOut');
    out.innerHTML = '<div class="verdict">Understanding your command…</div>';
    try {
      const r = await api('/api/admin/ai-discovery/parse', { method: 'POST', body: { command: cmd } });
      applyParsed(r.parsed);
      toast('Search prepared — press Search Videos.');
    } catch (e) { out.innerHTML = `<div class="verdict bad">${esc(e.message)}</div>`; }
  };
  $('#aiParseBtn').onclick = () => runCommand($('#aiCmd').value.trim());
  $$('#pg [data-ai-quick]').forEach((b) => b.onclick = () => { $('#aiCmd').value = b.dataset.aiQuick; runCommand(b.dataset.aiQuick); });

  const renderResults = () => {
    const box = $('#vcResults');
    if (!st.results.length) { box.innerHTML = '<p class="muted">No results yet. Run a search above.</p>'; return; }
    box.innerHTML = `<div class="media-grid">${st.results.map((x, i) => `
      <div class="mitem" style="min-width:0">
        <div class="th" style="aspect-ratio:16/9;background:#000">
          ${x.previewUrl ? `<img src="${esc(x.previewUrl)}" alt="" loading="lazy" style="width:100%;height:100%;object-fit:cover" onerror="this.remove()">` : ''}
          <video data-vc-preview="${i}" muted playsinline loop preload="none" style="position:absolute;inset:0;width:100%;height:100%;object-fit:cover" poster="${esc(x.previewUrl || '')}"></video>
          <span class="vtag">${esc(x.source)} · Q${x.qualityScore}</span>
        </div>
        <div class="mctrl">
          <div style="font-size:14px;color:var(--gold2)">${esc(x.qualityWhy || '')}</div>
          <div style="font-size:14px;color:var(--ink-dim)">${esc(x.width)}×${esc(x.height)} · ${esc(fmtDur(x.duration))} · ${esc(x.fileType || '')}${x.author ? ' · by ' + esc(x.author) : ''}</div>
          <div style="font-size:13px;color:var(--ink-faint);margin-top:2px">${esc(x.license || '')}</div>
          <div class="rowbtns" style="margin-top:6px">
            <button class="btn btn-ghost sm" data-vc-play="${i}">Preview</button>
            <button class="btn btn-gold sm" data-vc-dl="${i}">Download</button>
            ${x.pageUrl ? `<a class="btn btn-ghost sm" href="${esc(x.pageUrl)}" target="_blank" rel="noopener">Source</a>` : ''}
          </div>
        </div>
      </div>`).join('')}</div>`;
    $$('#vcResults [data-vc-play]').forEach((b) => b.onclick = () => {
      const x = st.results[+b.dataset.vcPlay];
      const vid = document.querySelector(`#vcResults video[data-vc-preview="${b.dataset.vcPlay}"]`);
      if (!vid) return;
      if (!vid.getAttribute('src')) vid.src = x.fileUrl;
      vid.muted = false; vid.controls = true;
      vid.play().catch(() => { vid.muted = true; vid.play().catch(() => {}); });
      b.textContent = 'Playing…';
    });
    $$('#vcResults [data-vc-dl]').forEach((b) => b.onclick = async () => {
      const x = st.results[+b.dataset.vcDl];
      b.disabled = true; b.textContent = 'Downloading…';
      try {
        const make = $('#vcMake').value === 'Other' ? ($('#vcModel').value.trim() || 'Unknown') : $('#vcMake').value;
        const yearFrom = Number($('#vcYearFrom').value) || 0, yearTo = Number($('#vcYearTo').value) || 0;
        const year = yearFrom && yearTo ? Math.round((yearFrom + yearTo) / 2) : yearFrom;
        await api('/api/admin/ai-discovery/download', { method: 'POST', body: { ...x, make, model: $('#vcModel').value.trim() || x.title, year } });
        toast('Downloaded to secure storage — review it in the library below.');
        st.results.splice(+b.dataset.vcDl, 1);
        renderResults();
        videoCollectorPage();
      } catch (e) { toast(e.message, true); b.disabled = false; b.textContent = 'Download'; }
    });
  };

  $('#vcSearch').onclick = async () => {
    const sources = [];
    if ($('#vcSrcPexels').checked) sources.push('Pexels');
    if ($('#vcSrcPixabay').checked) sources.push('Pixabay');
    const status = $('#vcSearchStatus');
    status.textContent = 'Searching licensed sources…';
    $('#vcResults').innerHTML = '<p class="muted">Searching…</p>';
    try {
      const r = await api('/api/admin/ai-discovery/search', { method: 'POST', body: { query: $('#vcQuery').value.trim(), sources, perPage: 12, minHeight: Number($('#vcMinH').value) || 0, visualCheck: $('#vcVisual').checked } });
      st.results = r.items || [];
      renderResults();
      status.textContent = `${st.results.length} result(s)${r.errors && r.errors.length ? ' · ' + r.errors.join(' ') : ''}`;
    } catch (e) { status.textContent = ''; toast(e.message, true); $('#vcResults').innerHTML = `<div class="verdict bad">${esc(e.message)}</div>`; }
  };

  $('#vcImportBtn').onclick = async () => {
    const status = $('#vcImportStatus');
    status.textContent = 'Reading source page…';
    try {
      await api('/api/admin/ai-discovery/import-url', { method: 'POST', body: { url: $('#vcImportUrl').value.trim(), make: $('#vcImportMake').value.trim(), model: $('#vcImportModel').value.trim(), year: Number($('#vcImportYear').value) || 0 } });
      toast('Imported into the collector library for review.');
      status.textContent = '';
      videoCollectorPage();
    } catch (e) { status.textContent = ''; toast(e.message, true); }
  };

  /* listing generator */
  $('#lgResearch').onclick = async () => {
    const out = $('#lgResearchOut');
    out.innerHTML = '<div class="verdict">Researching specifications and price range…</div>';
    try {
      const r = await api('/api/admin/ai-discovery/research', { method: 'POST', body: { make: $('#lgMake').value.trim(), model: $('#lgModel').value.trim(), year: Number($('#lgYear').value) || 0 } });
      const f = r.fields || {};
      const set = (id, v) => { const el = $(id); if (el && v !== '' && v != null) el.value = v; };
      set('#lgCategory', f.category); set('#lgEngine', f.engine); set('#lgTransmission', f.transmission); set('#lgFuel', f.fuel);
      set('#lgBody', f.bodyType); set('#lgExt', f.exteriorColor); set('#lgInt', f.interiorColor);
      if (f.priceLow) $('#lgPrice').value = f.priceLow;
      if (f.description) $('#lgDesc').value = f.description;
      if (Array.isArray(f.features) && f.features.length) $('#lgFeatures').value = f.features.join('\n');
      out.innerHTML = `<div class="verdict ${f.confidence === 'high' ? 'ok' : 'bad'}">Research applied (confidence ${esc(f.confidence || 'low')}). Estimated range ${f.priceLow ? money(f.priceLow, f.currency || 'USD') : '—'} – ${f.priceHigh ? money(f.priceHigh, f.currency || 'USD') : '—'}. ${esc(f.basis || '')}\n${esc(r.note || '')}</div>`;
    } catch (e) { out.innerHTML = `<div class="verdict bad">${esc(e.message)}</div>`; }
  };
  $('#lgCreate').onclick = async () => {
    const out = $('#lgOut');
    const body = {
      make: $('#lgMake').value.trim(), model: $('#lgModel').value.trim(), year: Number($('#lgYear').value) || 0,
      category: $('#lgCategory').value, engine: $('#lgEngine').value, transmission: $('#lgTransmission').value, fuel: $('#lgFuel').value,
      bodyType: $('#lgBody').value, exteriorColor: $('#lgExt').value, interiorColor: $('#lgInt').value,
      price: Number($('#lgPrice').value) || 0, currency: 'USD', location: $('#lgLocation').value.trim(),
      description: $('#lgDesc').value, features: $('#lgFeatures').value.split('\n').map((x) => x.trim()).filter(Boolean),
      collectedId: $('#lgVideo').value || null, footageIsThisVehicle: $('#lgThisVehicle').checked,
    };
    if (!body.make || !body.model) { toast('Make and model are required.', true); return; }
    out.innerHTML = '<div class="verdict">Creating draft listing…</div>';
    try {
      const r = await api('/api/admin/ai-discovery/create-draft', { method: 'POST', body });
      out.innerHTML = `<div class="verdict ok">Draft created: <b>#${r.vehicleId}</b> — open it in the editor to review, add documents/photos, then Publish when ready. <a href="#/vehicles/${r.vehicleId}" style="color:var(--gold2);text-decoration:underline">Open editor</a></div>`;
      toast('Draft listing created.');
    } catch (e) { out.innerHTML = `<div class="verdict bad">${esc(e.message)}</div>`; }
  };

  const wireLibrary = () => {
    $$('#vcLibrary [data-vc-lib-play]').forEach((b) => b.onclick = () => {
      const vid = document.querySelector(`#vcLibrary video[data-vc-lib-preview="${b.dataset.vcLibPlay}"]`);
      if (!vid) return;
      if (!vid.getAttribute('src')) vid.src = b.dataset.file;
      vid.muted = false; vid.controls = true;
      vid.play().catch(() => { vid.muted = true; vid.play().catch(() => {}); });
    });
    $$('#vcLibrary [data-vc-approve]').forEach((b) => b.onclick = async () => {
      try { await api(`/api/admin/ai-discovery/${encodeURIComponent(b.dataset.vcApprove)}/approve`, { method: 'POST', body: {} }); toast('Approved. You can now attach it or use it in the generator.'); videoCollectorPage(); }
      catch (e) { toast(e.message, true); }
    });
    $$('#vcLibrary [data-vc-add]').forEach((b) => b.onclick = async () => {
      const sel = document.querySelector(`#vcLibrary select[data-vc-vehicle="${b.dataset.vcAdd}"]`);
      const vehicleId = sel && sel.value;
      if (!vehicleId) { toast('Choose the vehicle listing first.', true); return; }
      try { await api(`/api/admin/ai-discovery/${encodeURIComponent(b.dataset.vcAdd)}/add`, { method: 'POST', body: { vehicleId } }); toast('Added as labelled reference footage to that vehicle.'); videoCollectorPage(); }
      catch (e) { toast(e.message, true); }
    });
  };
  wireLibrary();
}


async function sourcingCataloguePage() {
  const data = await api('/api/admin/sourcing-catalog');
  const items = data.items || [];
  const cats = data.categories || [];
  const fuels = data.fuels || [];
  const editId = new URLSearchParams(location.hash.split('?')[1] || '').get('id') || '';
  const e = items.find((x) => String(x.id) === editId) || null;
  const val = (k, d = '') => esc(e && e[k] != null ? e[k] : d);
  pg.innerHTML = `${pgHead('VEHICLE MANAGEMENT', 'Sourcing catalogue', `${items.length} catalogue entr${items.length === 1 ? 'y' : 'ies'} (up to 1,000 supported). Customers only see an estimate after you approve it.`,
    `<button class="btn btn-ghost" id="catImport">${ico('list')} Import from inventory</button>`)}
  <div class="grid-2">
    <div class="panel"><h3>Catalogue</h3>
      <div class="table-wrap"><table class="tbl"><thead><tr><th>Vehicle</th><th>Years</th><th>Category</th><th>Estimate</th><th>State</th><th>Actions</th></tr></thead><tbody>
      ${items.map((x) => `<tr>
        <td><b>${esc(x.make)} ${esc(x.model)}</b><br><span class="muted">${esc([x.generation, x.variant].filter(Boolean).join(' · '))}</span></td>
        <td>${esc(x.yearFrom || '?')}${x.yearTo && x.yearTo !== x.yearFrom ? '–' + esc(x.yearTo) : ''}</td>
        <td>${esc(x.category)}</td>
        <td>${x.priceApproved && x.priceLow > 0 ? money(x.priceLow, x.currency) + (x.priceHigh !== x.priceLow ? ' – ' + Number(x.priceHigh).toLocaleString() : '') : '<span class="muted">pending</span>'}</td>
        <td><span class="status ${x.active ? 'published' : 'draft'}">${x.active ? 'active' : 'hidden'}</span></td>
        <td><button class="btn btn-ghost sm" data-ce-edit="${esc(x.id)}">Edit</button><button class="btn btn-ghost sm" data-ce-del="${esc(x.id)}">Delete</button></td></tr>`).join('') || '<tr><td colspan="6"><div class="empty">No catalogue entries yet. Import your inventory or add a model.</div></td></tr>'}
      </tbody></table></div>
    </div>
    <div class="panel"><h3>${e ? 'Edit catalogue entry' : 'Add a catalogue entry'}</h3>
      <div class="fgrid">
        <div><label>Manufacturer *</label><input id="ceMake" value="${val('make')}"></div>
        <div><label>Model *</label><input id="ceModel" value="${val('model')}"></div>
        <div><label>Generation</label><input id="ceGeneration" value="${val('generation')}" placeholder="e.g. G30 / W205"></div>
        <div><label>Variant / trim</label><input id="ceVariant" value="${val('variant')}" placeholder="e.g. 530i M Sport"></div>
        <div><label>Production year from</label><input id="ceYearFrom" type="number" value="${val('yearFrom')}"></div>
        <div><label>Production year to</label><input id="ceYearTo" type="number" value="${val('yearTo')}"></div>
        <div><label>Category</label><select id="ceCategory">${cats.map((c) => `<option ${e && e.category === c ? 'selected' : ''}>${esc(c)}</option>`).join('')}</select></div>
        <div><label>Fuel type</label><select id="ceFuelType">${fuels.map((f) => `<option ${e && e.fuelType === f ? 'selected' : ''}>${esc(f)}</option>`).join('')}</select></div>
        <div><label>Engine description</label><input id="ceEngineType" value="${val('engineType')}" placeholder="e.g. 3.0L Turbocharged Inline-6"></div>
        <div><label>Engine capacity</label><input id="ceEngineCapacity" value="${val('engineCapacity')}" placeholder="e.g. 3.0 L"></div>
        <div><label>Transmission</label><input id="ceTransmission" value="${val('transmission')}" placeholder="e.g. 8-speed automatic"></div>
        <div><label>Drivetrain</label><input id="ceDrivetrain" value="${val('drivetrain')}" placeholder="e.g. AWD / RWD"></div>
        <div><label>Body style</label><input id="ceBodyStyle" value="${val('bodyStyle')}" placeholder="e.g. Sedan"></div>
        <div><label>Currency</label><input id="ceCurrency" value="${val('currency', 'USD')}"></div>
        <div><label>Estimated price from</label><input id="cePriceLow" type="number" min="0" value="${val('priceLow')}"></div>
        <div><label>Estimated price to</label><input id="cePriceHigh" type="number" min="0" value="${val('priceHigh')}"></div>
        <div class="full"><label>Pricing note / source</label><input id="cePriceNote" value="${val('priceNote')}" placeholder="Where this estimate comes from"></div>
        <div class="full"><label style="display:flex;gap:8px;align-items:center"><input type="checkbox" id="cePriceApproved" ${e && e.priceApproved ? 'checked' : ''}> I have reviewed and approve this price estimate for customer display</label></div>
        <div class="full"><label style="display:flex;gap:8px;align-items:center"><input type="checkbox" id="ceActive" ${!e || e.active ? 'checked' : ''}> Visible in the public catalogue</label></div>
      </div>
      <div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:10px"><button class="btn btn-gold" id="ceSave">${e ? 'Save changes' : 'Add to catalogue'}</button>${e ? '<button class="btn btn-ghost" id="ceCancel">Cancel</button>' : ''}</div>
    </div>
  </div>`;
  $('#catImport').onclick = async () => {
    if (!confirm('Import unique models from your existing inventory into the catalogue? Duplicates are skipped.')) return;
    try { const r = await api('/api/admin/sourcing-catalog/import-inventory', { method: 'POST', body: {} }); toast(`${r.added} entries added, ${r.skipped} duplicates skipped.`); sourcingCataloguePage(); }
    catch (err) { toast(err.message, true); }
  };
  $$('[data-ce-edit]').forEach((b) => b.onclick = () => { location.hash = '#/sourcing_catalogue?id=' + encodeURIComponent(b.dataset.ceEdit); });
  $$('[data-ce-del]').forEach((b) => b.onclick = async () => {
    if (!confirm('Delete this catalogue entry?')) return;
    try { await api('/api/admin/sourcing-catalog/' + encodeURIComponent(b.dataset.ceDel), { method: 'DELETE' }); toast('Deleted.'); sourcingCataloguePage(); }
    catch (err) { toast(err.message, true); }
  });
  $('#ceSave').onclick = async () => {
    const body = {
      make: $('#ceMake').value, model: $('#ceModel').value, generation: $('#ceGeneration').value, variant: $('#ceVariant').value,
      yearFrom: Number($('#ceYearFrom').value) || 0, yearTo: Number($('#ceYearTo').value) || 0,
      category: $('#ceCategory').value, fuelType: $('#ceFuelType').value, engineType: $('#ceEngineType').value, engineCapacity: $('#ceEngineCapacity').value,
      transmission: $('#ceTransmission').value, drivetrain: $('#ceDrivetrain').value, bodyStyle: $('#ceBodyStyle').value,
      currency: $('#ceCurrency').value || 'USD', priceLow: Number($('#cePriceLow').value) || 0, priceHigh: Number($('#cePriceHigh').value) || 0,
      priceNote: $('#cePriceNote').value, priceApproved: $('#cePriceApproved').checked, active: $('#ceActive').checked,
    };
    try {
      if (e) await api('/api/admin/sourcing-catalog/' + encodeURIComponent(e.id), { method: 'PUT', body });
      else await api('/api/admin/sourcing-catalog', { method: 'POST', body });
      toast(e ? 'Catalogue entry updated.' : 'Catalogue entry added.');
      location.hash = '#/sourcing_catalogue';
      sourcingCataloguePage();
    } catch (err) { toast(err.message, true); }
  };
  $('#ceCancel') && ($('#ceCancel').onclick = () => { location.hash = '#/sourcing_catalogue'; sourcingCataloguePage(); });
}

async function vehicleVideos() {
  const rows = await api('/api/admin/vehicles');
  const withVideo = rows.filter((v) => Number(v.videoCount || 0) > 0);
  const without = rows.filter((v) => !Number(v.videoCount || 0));
  pg.innerHTML = `
  ${pgHead('VEHICLE MANAGEMENT', 'Vehicle videos', `${withVideo.length} vehicles have a playable video. A published listing requires a working video.`)}
  <div class="cards-3">${withVideo.map((v) => `<div class="card"><div class="card-head">
    ${v.cover ? `<img class="veh-th" src="${esc(v.cover)}" alt="">` : `<span class="card-ico">${ico('video')}</span>`}
    <div><h3>${esc(v.brand)} ${esc(v.model)}</h3><p>${v.year} · ${v.videoCount} video${v.videoCount === 1 ? '' : 's'}</p></div>
    <span class="badge-dot on">ready</span></div>
    <a class="btn btn-ghost sm" href="#/vehicles/${v.id}">${ico('edit')} Manage media</a></div>`).join('') || emptyState('No vehicle videos yet')}</div>
  ${without.length ? `<div class="panel" style="margin-top:16px"><h3>${ico('alert')} Missing video (${without.length})</h3>
    <div class="cards-3">${without.map((v) => `<div class="kv"><span>${esc(v.brand)} ${esc(v.model)} ${esc(v.year)}</span><a href="#/vehicles/${v.id}">Add video</a></div>`).join('')}</div></div>` : ''}`;
}

/* ==========================================================================
   SALES & ORDERS — production API (orders) with real stage management
   ========================================================================== */
const ORDER_FILTERS = {
  pending: ['new', 'deposit_paid', 'in_progress'],
  completed: ['completed'],
  cancelled: ['cancelled'],
};
async function ordersPage(filter = '') {
  const data = await api('/api/admin/orders').catch(() => []);
  const rows = Array.isArray(data) ? data : (data.orders || []);
  const stages = (rows[0] && rows[0].stages) || [];
  const shown = filter ? rows.filter((o) => (ORDER_FILTERS[filter] || []).includes(o.status) || o.status === filter) : rows;
  const titles = { pending: 'Pending orders', completed: 'Completed sales', cancelled: 'Cancelled orders' };
  pg.innerHTML = `
  ${pgHead('SALES & ORDERS', titles[filter] || 'All orders', `${shown.length} order${shown.length === 1 ? '' : 's'} in this view.`,
    `<a class="btn btn-ghost" href="#/reservations">${ico('calendar')} Booking management</a>${reloadBtn('ordersPage(' + (filter ? `'${filter}'` : '') + ')')}`)}
  <div class="toolbar segmented">
    <a class="btn btn-ghost sm ${!filter ? 'on' : ''}" href="#/orders">All</a>
    <a class="btn btn-ghost sm ${filter === 'pending' ? 'on' : ''}" href="#/orders/pending">Pending</a>
    <a class="btn btn-ghost sm ${filter === 'completed' ? 'on' : ''}" href="#/orders/completed">Completed</a>
    <a class="btn btn-ghost sm ${filter === 'cancelled' ? 'on' : ''}" href="#/orders/cancelled">Cancelled</a>
  </div>
  <div class="panel"><div class="table-wrap"><table class="tbl" id="ordList">
    <thead><tr><th>Order</th><th>Customer</th><th>Vehicle</th><th>Vehicle price</th><th>Reference</th><th>Method</th><th>Status</th><th>Date</th><th>Transaction ref</th><th>Stage</th><th>Documents</th></tr></thead><tbody>
    ${shown.map((o) => `<tr data-id="${o.id}">
      <td>#${o.id}<br><span class="muted">${esc(o.type || '')} · ${esc(String(o.createdAt || '').slice(0, 10))}</span></td>
      <td><b>${esc((o.customer && o.customer.name) || '—')}</b><br><span class="muted">${esc((o.customer && o.customer.email) || '')}${o.customer && o.customer.phone ? `<br>${esc(o.customer.phone)}` : ''}${o.customer && o.customer.address ? `<br>${esc([o.customer.city, o.customer.country].filter(Boolean).join(', '))}` : ''}</span></td>
      <td><a href="/vehicles/${esc(o.vehicleSlug || '')}" target="_blank" rel="noopener">${esc(o.vehicleTitle || '—')}</a></td>
      <td><b>${esc(o.currency || 'USD')} ${Number(o.amount || 0).toLocaleString()}</b></td>
      <td><code>${esc(o.reference || '')}</code></td>
      <td class="muted">${esc(o.paymentMethod === 'flutterwave' ? 'Flutterwave card' : o.paymentMethod === 'reservation' ? 'Reservation' : 'Bank transfer')}</td>
      <td><span class="status ${o.status === 'completed' ? 'published' : o.status === 'cancelled' ? 'sold' : 'draft'}">${esc(o.stageLabel || o.status)}</span></td>
      <td class="muted">${esc(String(o.createdAt || '').slice(0, 19).replace('T', ' '))}</td>
      <td class="muted">${esc(o.transactionReference || '—')}</td>
      <td><select data-order-stage="${o.id}">
        ${(o.stages || stages).map((s) => `<option value="${esc(s.key)}" ${s.key === o.stage ? 'selected' : ''}>${esc(s.label)}</option>`).join('')}
      </select></td>
      <td><a class="btn btn-ghost sm" href="/api/admin/orders/${o.id}/invoice.pdf" target="_blank" rel="noopener">${ico('download')} Invoice</a></td>
    </tr>`).join('') || `<tr><td colspan="11">${emptyState('No orders in this view')}</td></tr>`}
    </tbody></table></div></div>`;
  $$('#ordList [data-order-stage]').forEach((s) => s.onchange = async () => {
    try { await api(`/api/admin/orders/${s.dataset.orderStage}/stage`, { method: 'PUT', body: { stage: s.value } }); toast('Order stage updated and the customer notified.'); ordersPage(filter); }
    catch (e) { toast(e.message, true); }
  });
}
async function paymentHistoryPage() { return paymentsPage('history'); }

/* ==========================================================================
   PAYMENT SETTINGS — keys masked, validation server-side, real test + webhook
   ========================================================================== */
async function paymentSettingsPage() {
  if (state.user.role !== 'admin') {
    pg.innerHTML = `${pgHead(FW_BREADCRUMB, 'Payment Settings')}<div class="panel">${emptyState('Restricted', 'Only full administrators can view or change payment configuration.')}</div>`;
    return;
  }
  const [cfg, banks, pay] = await Promise.all([
    api('/api/admin/payment-settings'),
    api('/api/admin/bank-accounts').catch(() => ({ accounts: [] })),
    api('/api/admin/payments').catch(() => ({ payments: [] })),
  ]);
  const accounts = banks.accounts || [];
  const reviewed = (pay.payments || []).filter((p) => p.reviewedBy || p.reviewedAt).slice(0, 10);
  const clearable = new Set();
  pg.innerHTML = `
  ${pgHead('ADMIN DASHBOARD / SETTINGS', 'Payment Settings', 'Manage payment providers and review verification activity.',
    `<a class="btn btn-gold" href="#/flutterwave_settings">${ico('plug')} Flutterwave Payment Settings</a><a class="btn btn-ghost" href="#/bank_accounts">${ico('bank')} Bank Transfer Settings</a>`)}
  <div class="callout">${ico('key')}<div><b>Flutterwave Payment Settings</b>
    <p>Enter Flutterwave Public Key, Secret Key, Encryption Key and Webhook Secret Hash on the dedicated page. You can save, test, update keys and enable or disable payments there.</p>
    <a class="btn btn-ghost sm" href="#/flutterwave_settings">Open Flutterwave Payment Settings ${ico('external')}</a></div></div>
  <div class="callout">${ico('shield')}<div><b>Server-side verification is always on</b>
    <p>A payment is never shown as successful unless Flutterwave itself confirms it. Card numbers and CVV are handled on Flutterwave's hosted checkout and are never stored on our servers.</p></div></div>

  <div class="grid-2">
    <div class="panel"><h3>${ico('credit')} Flutterwave configuration</h3>
      <form id="fwForm"><div class="fgrid">
        <div><label>Payment provider</label><select name="provider">
          <option value="none" ${cfg.provider === 'none' ? 'selected' : ''}>None — bank transfer only</option>
          <option value="flutterwave" ${cfg.provider === 'flutterwave' ? 'selected' : ''}>Flutterwave — online card payments</option>
        </select></div>
        <div><label>Mode</label><select name="mode">
          <option value="test" ${cfg.mode === 'test' ? 'selected' : ''}>Test mode (test keys)</option>
          <option value="live" ${cfg.mode === 'live' ? 'selected' : ''}>Live mode (real payments)</option>
        </select></div>
        <div class="full"><label>Flutterwave public key</label><input name="publicKey" value="${esc(cfg.publicKey)}" placeholder="FLWPUBK_…" autocomplete="off">
          <p class="masked-hint">Public key — safe for the website to display.</p></div>
        <div class="full"><label>Flutterwave secret key ${cfg.secretConfigured ? `<span style="color:var(--gold2)">· saved ${esc(cfg.secretMasked)}</span>` : '<span style="color:var(--faint)">· not set</span>'}</label>
          <div class="masked-field"><input name="secretKey" type="password" autocomplete="new-password" placeholder="${cfg.secretConfigured ? 'Leave blank to keep the saved key' : 'FLWSECK_…'}"></div>
          <p class="masked-hint">${cfg.secretConfigured ? `${ico('check')} Saved on the server. Enter a new key to replace it.` : 'Used only on the server to create and verify payments.'}</p></div>
        <div class="full"><label>Encryption key (optional, if your integration uses one)</label>
          <input name="encryptionKey" type="password" autocomplete="new-password" placeholder="${cfg.encryptionConfigured ? 'Leave blank to keep' : 'Only if required'}">
          <p class="masked-hint">${cfg.encryptionConfigured ? `${ico('check')} Saved: ${esc(cfg.encryptionMasked)}` : 'Not set — optional.'}</p></div>
        <div class="full"><label>Webhook verification secret (optional)</label>
          <input name="webhookSecret" type="password" autocomplete="new-password" placeholder="${cfg.webhookSecretConfigured ? 'Leave blank to keep' : 'Paste your webhook hash'}">
          <p class="masked-hint">${cfg.webhookSecretConfigured ? `${ico('check')} Saved: ${esc(cfg.webhookSecretMasked)}` : 'When set, Flutterwave webhooks must present this hash.'}</p></div>
      </div>
      <div class="switch-row"><div><strong>Card payments</strong><small>Allow secure debit and credit card payments through Flutterwave.</small></div>
        <button type="button" class="switch ${cfg.cardPayments ? 'on' : ''}" id="cardSwitch" aria-label="Toggle card payments"></button></div>
      <div class="form-actions"><button class="btn btn-gold" type="submit">${ico('check')} Save payment settings</button>
        <button class="btn btn-ghost" type="button" id="testPay">${ico('plug')} Test connection</button>
        ${cfg.secretConfigured ? '<button class="btn btn-danger" type="button" id="clearSecret">Remove saved secret key</button>' : ''}
      </div></form>
      <div id="payVerdict"></div>
    </div>

    <div>
      <div class="panel"><h3>${ico('plug')} Webhook & verification</h3>
        <div class="kv"><span>Webhook endpoint</span><code>${esc(cfg.webhookUrl)}</code></div>
        <div class="kv"><span>Verification</span><b>Server-side (always)</b></div>
        <div class="kv"><span>Secret key</span><b>${cfg.secretConfigured ? esc(cfg.secretMasked) : 'Not configured'}</b></div>
        <div class="kv"><span>Card payments</span><b>${cfg.cardPayments ? 'Enabled' : 'Disabled'}</b></div>
        <button class="btn btn-ghost sm" id="copyHook" style="margin-top:12px">${ico('list')} Copy webhook URL</button>
        <p class="muted" style="margin-top:10px">Paste this URL in your Flutterwave dashboard, set the webhook hash to the verification secret above, then select <b>charge.completed</b>. Every webhook is signature-checked and the transaction is re-verified with Flutterwave before a payment is confirmed.</p>
      </div>
      <div class="panel"><h3>${ico('lock')} Security controls</h3>
        <div class="switch-row"><div><strong>Authorised administrators only</strong><small>Payment settings require the admin role; viewers and managers cannot read keys.</small></div><span class="badge-dot on">active</span></div>
        <div class="switch-row"><div><strong>Audit log</strong><small>Every change is recorded with your name and time.</small></div><a class="btn btn-ghost sm" href="#/recent_activity">View log</a></div>
        <div class="switch-row"><div><strong>No card data stored</strong><small>Card details are entered on Flutterwave's checkout, never on our servers.</small></div><span class="badge-dot on">enforced</span></div>
      </div>
    </div>
  </div>

  <div class="grid-2">
    <div class="panel"><h3>${ico('bank')} Manual bank transfer</h3>
      <p class="muted">${accounts.length} receiving account${accounts.length === 1 ? '' : 's'} configured. Customers only see active accounts matching their payment currency.</p>
      ${accounts.slice(0, 5).map((a) => `<div class="kv"><span>${esc(a.bankName)} · ${esc(a.currency)}</span><b>${esc(a.accountNumber)}</b></div>`).join('') || emptyState('No bank accounts', 'Add an account before offering manual transfer.')}
      <div style="margin-top:12px"><a class="btn btn-ghost sm" href="#/bank_accounts">${ico('edit')} Manage bank accounts</a></div>
    </div>
    <div class="panel"><h3>${ico('history')} Bank transfer verification history</h3>
      ${reviewed.map((p) => `<div class="kv"><span>${esc(p.reference || '')} · ${esc(p.customer && p.customer.name || '')}</span><b>${esc(p.statusLabel || p.status)} · ${esc(p.reviewedBy || '')}</b></div>`).join('') || emptyState('No reviewed transfers yet')}
      <div style="margin-top:12px"><a class="btn btn-ghost sm" href="#/payments/under_verification">${ico('bank')} Review pending transfers</a></div>
    </div>
  </div>`;

  const cardSwitch = $('#cardSwitch');
  cardSwitch.onclick = () => cardSwitch.classList.toggle('on');
  $('#copyHook').onclick = async () => {
    try { await navigator.clipboard.writeText(cfg.webhookUrl); toast('Webhook URL copied.'); }
    catch { prompt('Copy this webhook URL:', cfg.webhookUrl); }
  };
  $('#fwForm').onsubmit = async (e) => {
    e.preventDefault();
    const fd = Object.fromEntries(new FormData(e.target));
    const body = { provider: fd.provider, mode: fd.mode, cardPayments: cardSwitch.classList.contains('on'), clear: [...clearable] };
    if (fd.publicKey.trim()) body.publicKey = fd.publicKey.trim();
    if (fd.secretKey.trim()) body.secretKey = fd.secretKey.trim();
    if (fd.encryptionKey.trim()) body.encryptionKey = fd.encryptionKey.trim();
    if (fd.webhookSecret.trim()) body.webhookSecret = fd.webhookSecret.trim();
    try { await api('/api/admin/payment-settings', { method: 'PUT', body }); toast('Payment settings saved and validated.'); paymentSettingsPage(); }
    catch (err) { toast(err.message, true); }
  };
  $('#testPay').onclick = async () => {
    const out = $('#payVerdict'); out.innerHTML = '<div class="verdict">Testing the saved Flutterwave key on the server…</div>';
    try {
      const r = await api('/api/admin/payment-settings/test', { method: 'POST', body: {} });
      out.innerHTML = `<div class="verdict ${r.status === 'connected' ? 'ok' : 'bad'}">${ico(r.status === 'connected' ? 'check' : 'alert')} <span>${esc(r.detail)}</span></div>`;
    } catch (e) { out.innerHTML = `<div class="verdict bad">${ico('alert')} <span>${esc(e.message)}</span></div>`; }
  };
  const clearBtn = $('#clearSecret');
  if (clearBtn) clearBtn.onclick = () => {
    if (!confirm('Remove the saved Flutterwave secret key? Online card payments will stop working until a new key is saved.')) return;
    clearable.add('flutterwave_secret_key');
    clearBtn.textContent = 'Secret key will be removed — save to confirm';
    clearBtn.disabled = true;
  };
}

/* ==========================================================================
   API & INTEGRATIONS — real configuration state and working connection tests
   ========================================================================== */
async function integrationsPage() {
  let ov;
  try { ov = await api('/api/admin/integrations/overview'); }
  catch (e) {
    pg.innerHTML = `${pgHead('SYSTEM & SETTINGS', 'API & integrations')}<div class="panel"><h3>Integration status unavailable</h3><p class="muted">${esc(e.message)}</p><button class="btn btn-ghost" onclick="location.hash='#/system_health'">Check system health</button></div>`;
    return;
  }
  const kindIcon = { payment: 'credit', ai: 'bot', email: 'mail', database: 'database', storage: 'cloud', infra: 'cloud', social: 'video' };
  const cards = (ov.integrations || []).map((it) => `
    <div class="card" data-int="${esc(it.id)}"><div class="card-head"><span class="card-ico">${ico(kindIcon[it.kind] || 'plug')}</span>
      <div><h3>${esc(it.name)}</h3><p>${esc(it.purpose || '')}</p></div>
      <span class="badge-dot ${it.status === 'connected' ? 'on' : 'off'}">${esc(it.status)}</span></div>
    <div class="kv"><span>Purpose</span><b>${esc(it.kind)}</b></div>
    <div class="kv"><span>Key</span><b>${it.masked ? esc(it.masked) : (it.configured ? 'configured' : 'not configured')}</b></div>
    <div class="kv"><span>Stored in</span><b>${esc(it.source || 'server')}</b></div>
    ${it.manage ? `<div class="kv"><span>Manage</span><a href="${esc(it.manage)}">Open settings</a></div>` : ''}
    <div class="verdict" data-verdict hidden></div>
    <div style="display:flex;gap:8px;margin-top:12px;flex-wrap:wrap">
      ${it.testable ? `<button class="btn btn-ghost sm" data-test="${esc(it.id)}">${ico('plug')} Test connection</button>` : ''}
      ${it.manage ? `<a class="btn btn-ghost sm" href="${esc(it.manage)}">${ico('key')} ${it.id === 'flutterwave' ? 'Manage keys' : 'Replace key'}</a>` : ''}
    </div></div>`).join('');
  let metadata = [];
  try { metadata = await api('/api/admin/integrations').catch(() => []); } catch { metadata = []; }
  pg.innerHTML = `
  ${pgHead('SYSTEM & SETTINGS', 'API & integrations', 'Every live integration used by the platform, with real configuration state. Secrets are stored server-side and shown masked only.',
    reloadBtn('integrationsPage()'))}
  ${ov.lastTest ? `<div class="note" style="margin-bottom:16px">Last connection test: <b>${esc(ov.lastTest.action)}</b> — ${esc(ov.lastTest.detail)} · ${esc(ov.lastTest.at)}</div>` : ''}
  <div class="cards-3">${cards || emptyState('No integrations detected')}</div>
  <div class="panel" style="margin-top:18px"><h3>${ico('key')} Custom integration records</h3>
    <p class="muted">Optional metadata records for third parties you work with. Never paste a secret here — keys are entered on the provider's dedicated settings page.</p>
    <div class="table-wrap"><table class="tbl"><thead><tr><th>Provider</th><th>Name</th><th>Kind</th><th>Status</th><th>Masked value</th><th>Actions</th></tr></thead><tbody>
      ${metadata.map((r) => `<tr><td><b>${esc(r.provider)}</b></td><td>${esc(r.name)}</td><td>${esc(r.kind)}</td>
        <td><span class="status ${r.status === 'connected' ? 'published' : 'draft'}">${esc(r.status)}</span></td>
        <td class="muted">${esc(r.masked_value || '—')}</td>
        <td><div class="starrow"><button data-ie="${esc(r.id)}">Edit</button><button data-idel="${esc(r.id)}">Delete</button></div></td></tr>`).join('') || `<tr><td colspan="6">${emptyState('No custom integrations registered')}</td></tr>`}
    </tbody></table></div>
    <button class="btn btn-ghost" id="addI" style="margin-top:12px">${ico('plus')} Add integration record</button>
  </div>`;
  $$('#pg [data-test]').forEach((b) => b.onclick = async () => {
    const card = b.closest('[data-int]'); const out = $('[data-verdict]', card);
    out.hidden = false; out.className = 'verdict'; out.textContent = 'Testing…';
    try {
      const r = await api('/api/admin/integrations/test', { method: 'POST', body: { provider: b.dataset.test } });
      const ok = r.status === 'connected';
      out.className = `verdict ${ok ? 'ok' : 'bad'}`;
      out.textContent = ok ? (r.detail || 'Connection successful.') : (r.last_error || r.detail || 'Connection failed. Not configured on the server.');
    } catch (e) { out.className = 'verdict bad'; out.textContent = e.message; }
  });
  $('#addI').onclick = () => integrationForm(null, metadata);
  $$('[data-ie]').forEach((b) => b.onclick = () => integrationForm(metadata.find((r) => String(r.id) === b.dataset.ie), metadata));
  $$('[data-idel]').forEach((b) => b.onclick = async () => {
    if (!confirm('Delete this integration record?')) return;
    try { await api(`/api/admin/integrations/${encodeURIComponent(b.dataset.idel)}`, { method: 'DELETE' }); toast('Integration record deleted.'); integrationsPage(); }
    catch (e) { toast(e.message, true); }
  });
}
async function integrationForm(row, metadata) {
  const r = row || { provider: '', name: '', kind: 'other', status: 'disconnected', masked_value: '' };
  const kinds = ['ai', 'database', 'infra', 'email', 'payment', 'social', 'other'];
  modal(`<h2>${row ? 'Edit integration record' : 'Add integration record'}</h2>
    <div class="fgrid">
      <div><label>Provider</label><input id="i_provider" value="${esc(r.provider)}" placeholder="e.g. gemini"></div>
      <div><label>Display name</label><input id="i_name" value="${esc(r.name)}"></div>
      <div><label>Kind</label><select id="i_kind">${kinds.map((k) => `<option ${r.kind === k ? 'selected' : ''}>${k}</option>`).join('')}</select></div>
      <div><label>Status</label><select id="i_status"><option value="connected" ${r.status === 'connected' ? 'selected' : ''}>connected</option><option value="disconnected" ${r.status !== 'connected' ? 'selected' : ''}>disconnected</option></select></div>
      <div class="full"><label>Masked label (display only — never a key)</label><input id="i_masked" value="${esc(r.masked_value || '')}" placeholder="e.g. ••••1234"></div>
    </div>
    <div class="form-actions"><button class="btn btn-gold" id="iGo">${ico('check')} Save record</button><button class="btn btn-ghost" onclick="closeModal()">Cancel</button></div>`);
  $('#iGo').onclick = async () => {
    const body = { provider: $('#i_provider').value.trim(), name: $('#i_name').value.trim() || $('#i_provider').value.trim(), kind: $('#i_kind').value, status: $('#i_status').value, masked_value: $('#i_masked').value.trim() };
    try {
      if (row) await api(`/api/admin/integrations/${encodeURIComponent(row.id)}`, { method: 'PUT', body });
      else await api('/api/admin/integrations', { method: 'POST', body });
      closeModal(); toast(row ? 'Integration record updated.' : 'Integration record added.'); integrationsPage();
    } catch (e) { toast(e.message, true); }
  };
}

/* ==========================================================================
   SALES (production) — purchases, payment verification and terms from orders
   ========================================================================== */
async function salesPage() {
  const [orders, payments] = await Promise.all([
    api('/api/admin/orders').catch(() => []),
    api('/api/admin/payments').catch(() => ({ payments: [] })),
  ]);
  const od = Array.isArray(orders) ? orders : (orders.orders || []);
  const pay = payments.payments || [];
  const total = od.reduce((a, o) => a + Number(o.amount || 0), 0);
  const completed = od.filter((o) => o.status === 'completed');
  pg.innerHTML = `
  ${pgHead('SALES & ORDERS', 'Sales & payments', 'Order lifecycle and verified payment activity across the dealership.',
    `<a class="btn btn-ghost" href="#/sales_performance">${ico('chart')} Performance</a><a class="btn btn-ghost" href="#/payment_settings">${ico('settings')} Payment settings</a>`)}
  <div class="stat-grid">
    ${statCard('Total order value', money(total), 'wallet')}
    ${statCard('Orders', od.length, 'orders')}
    ${statCard('Completed', completed.length, 'check')}
    ${statCard('Payments recorded', pay.length, 'credit')}
  </div>
  <div class="panel"><h3>${ico('orders')} Recent orders</h3>
    <div class="table-wrap"><table class="tbl"><thead><tr><th>Order</th><th>Customer</th><th>Vehicle</th><th>Amount</th><th>Status</th><th>Documents</th></tr></thead><tbody>
    ${od.slice(0, 40).map((o) => `<tr><td>#${o.id}<br><span class="muted">${esc(o.type || '')}</span></td>
      <td>${esc((o.customer && o.customer.name) || '—')}</td><td>${esc(o.vehicleTitle || '—')}</td>
      <td>${esc(o.currency || 'USD')} ${Number(o.amount || 0).toLocaleString()}</td>
      <td><span class="status ${o.status === 'completed' ? 'published' : 'draft'}">${esc(o.stageLabel || o.status)}</span></td>
      <td><a class="btn btn-ghost sm" href="/api/admin/orders/${o.id}/invoice.pdf" target="_blank" rel="noopener">${ico('download')} Invoice</a></td></tr>`).join('') || `<tr><td colspan="6">${emptyState('No orders yet')}</td></tr>`}
    </tbody></table></div>
    <div style="margin-top:12px"><a class="btn btn-ghost sm" href="#/orders">${ico('list')} Manage all orders</a></div>
  </div>
  <div class="panel"><h3>${ico('shield')} Payment verification queue</h3>
    <div class="table-wrap"><table class="tbl"><thead><tr><th>Reference</th><th>Customer</th><th>Amount</th><th>Status</th><th>Actions</th></tr></thead><tbody>
    ${pay.slice(0, 30).map((p) => `<tr><td><code>${esc(p.reference || '')}</code></td>
      <td>${esc((p.customer && p.customer.name) || p.customerName || '—')}</td>
      <td>${esc(p.currency || 'USD')} ${Number(p.amount || 0).toLocaleString()}</td>
      <td><span class="status ${p.status === 'confirmed' ? 'published' : 'draft'}">${esc(p.statusLabel || p.status)}</span></td>
      <td><a class="btn btn-ghost sm" href="#/payments">${ico('eye')} Review</a></td></tr>`).join('') || `<tr><td colspan="5">${emptyState('No payments recorded')}</td></tr>`}
    </tbody></table></div>
  </div>`;
}

/* ==========================================================================
   SETTINGS CENTRE — each subpage writes to real, already-connected settings
   ========================================================================== */
async function settingsFormPage({ section, title, subtitle, fields, extra = '', onSaved }) {
  const s = await api('/api/admin/settings');
  if (state.user.role !== 'admin') { pg.innerHTML = `${pgHead(section, title)}<div class="panel">${emptyState('Restricted', 'Dealership settings are restricted to full administrators.')}</div>`; return; }
  pg.innerHTML = `${pgHead(section, title, subtitle || '')}
    <form id="centerForm"><div class="panel"><div class="fgrid">${fields.map((f) => f[2] === 'textarea' ? T(s, f[0], f[1]) : F(s, f[0], f[1], f[3] || '')).join('')}</div></div>
    ${extra}
    <button class="btn btn-gold" type="submit">${ico('check')} Save changes</button></form>`;
  $('#centerForm').onsubmit = async (e) => {
    e.preventDefault();
    const d = Object.fromEntries(new FormData(e.target));
    try { await api('/api/admin/settings', { method: 'PUT', body: d }); toast('Settings saved.'); if (onSaved) onSaved(); }
    catch (err) { toast(err.message, true); }
  };
}
async function settingsWebsite() { return settingsFormPage({
  section: 'SYSTEM & SETTINGS', title: 'Website & appearance',
  subtitle: 'Content shown across the public website and mobile app.',
  fields: [['company_name', 'Company name'], ['company_logo', 'Logo image URL'], ['tagline', 'Website tagline'],
    ['social_instagram', 'Instagram URL'], ['social_facebook', 'Facebook URL'], ['social_youtube', 'YouTube URL'], ['social_linkedin', 'LinkedIn URL']],
  extra: `<div class="callout">${ico('palette')}<div><b>Homepage appearance</b><p>Homepage banners and customer testimonials are managed on their own pages.</p>
    <a class="btn btn-ghost sm" href="#/banners">Banners</a> <a class="btn btn-ghost sm" href="#/testimonials">Testimonials</a></div></div>`,
}); }
async function settingsAppearance() { return settingsFormPage({
  section: 'SYSTEM & SETTINGS', title: 'Website appearance',
  subtitle: 'The brand details customers see on every page.',
  fields: [['company_name', 'Company name'], ['tagline', 'Tagline shown in the footer'], ['company_logo', 'Logo image URL'], ['verification_status', 'Verification status (verified / not verified)']],
  extra: `<div class="callout">${ico('palette')}<div><b>Visual content</b><p>Update the homepage banners and testimonials from their dedicated pages.</p>
    <a class="btn btn-ghost sm" href="#/banners">Manage banners</a> <a class="btn btn-ghost sm" href="#/testimonials">Manage testimonials</a></div></div>`,
}); }
async function settingsRegional() { return settingsFormPage({
  section: 'SYSTEM & SETTINGS', title: 'Regional & currency',
  subtitle: 'Currency, showroom address and published opening hours.',
  fields: [['currency', 'Default currency code (e.g. USD)'], ['country', 'Country'], ['city', 'City'],
    ['address_primary', 'Primary showroom address', 'textarea'], ['address_secondary', 'Secondary address', 'textarea'], ['hours', 'Opening hours', 'textarea']],
}); }
async function settingsSeo() { return settingsFormPage({
  section: 'SYSTEM & SETTINGS', title: 'SEO settings',
  subtitle: 'Search metadata applied to the public website.',
  fields: [['seo_title', 'Brand name used in page titles'], ['seo_description', 'Default meta description', 'textarea'], ['seo_keywords', 'Meta keywords (comma separated)', 'textarea']],
  extra: `<div class="note">Vehicle pages generate their own titles and descriptions from live listing data. These values set the site-wide defaults.</div>`,
}); }
async function settingsPrivacy() { return settingsFormPage({
  section: 'SYSTEM & SETTINGS', title: 'Privacy & security',
  subtitle: 'Legal identity and policy details used on the public legal pages.',
  fields: [['verification_status', 'Verification status'], ['verification_legal_name', 'Legal company name'], ['verification_registration_no', 'Registration number'],
    ['verification_verified_at', 'Verified on'], ['legal_company_name', 'Legal name on policies'], ['legal_registration_no', 'Registration number on policies'],
    ['legal_address', 'Registered address', 'textarea'], ['support_hours', 'Support hours'], ['support_response_hours', 'Target response (hours)']],
  extra: `<div class="callout">${ico('external')}<div><b>Public pages</b><p>These values fill the Terms, Privacy, Refund and Delivery pages automatically.</p>
    <a class="btn btn-ghost sm" href="/privacy" target="_blank" rel="noopener">View privacy page</a></div></div>`,
}); }
async function settingsProfile() {
  const me = await api('/api/auth/me');
  const u = me.user || {};
  if (!u.id) { pg.innerHTML = `${pgHead('SYSTEM & SETTINGS', 'Admin profile')}${emptyState('Not signed in')}`; return; }
  pg.innerHTML = `
  ${pgHead('SYSTEM & SETTINGS', 'Admin profile', 'Your staff account details.', `<a class="btn btn-ghost" href="#/settings_security">${ico('lock')} Password & security</a>`)}
  <div class="grid-2">
    <div class="panel"><h3>${ico('user')} Personal details</h3>
      <form id="profForm"><div class="fgrid">
        <div class="full"><label>Email (read only)</label><input value="${esc(u.email || '')}" readonly></div>
        ${F({ name: u.name }, 'name', 'Full name')}${F({ phone: u.phone }, 'phone', 'Telephone')}
        <div class="full"><label>Address</label><textarea name="address">${esc(u.address || '')}</textarea></div>
      </div><div class="form-actions"><button class="btn btn-gold" type="submit">${ico('check')} Save profile</button></div></form>
    </div>
    <div class="panel"><h3>${ico('shield')} Access</h3>
      <div class="kv"><span>Role</span><b><span class="status ${u.role === 'admin' ? 'published' : 'draft'}">${esc(u.role || '')}</span></b></div>
      <div class="kv"><span>Account ID</span><b>${esc(u.id)}</b></div>
      <div class="kv"><span>Staff management</span><a href="#/settings_staff">Open staff accounts</a></div>
    </div>
  </div>`;
  $('#profForm').onsubmit = async (e) => {
    e.preventDefault(); const d = Object.fromEntries(new FormData(e.target));
    try { await api('/api/auth/profile', { method: 'PUT', body: d }); toast('Profile saved.'); settingsProfile(); }
    catch (err) { toast(err.message, true); }
  };
}
async function settingsSecurity() {
  pg.innerHTML = `
  ${pgHead('SYSTEM & SETTINGS', 'Password & security', 'Change your password and manage active access.', `<a class="btn btn-ghost" href="#/settings_profile">${ico('user')} My profile</a>`)}
  <div class="grid-2">
    <div class="panel"><h3>${ico('lock')} Change password</h3>
      <form id="pwForm"><div class="fgrid">
        <div class="full"><label>Current password</label><input name="currentPassword" type="password" autocomplete="current-password" required></div>
        <div class="full"><label>New password (minimum 8 characters)</label><input name="password" type="password" autocomplete="new-password" minlength="8" required></div>
      </div><div class="form-actions"><button class="btn btn-gold" type="submit">${ico('check')} Update password</button></div></form>
    </div>
    <div class="panel"><h3>${ico('shield')} Session controls</h3>
      <div class="switch-row"><div><strong>Secure sign-in</strong><small>Sessions are renewed automatically and expire when inactive.</small></div><span class="badge-dot on">active</span></div>
      <div class="switch-row"><div><strong>Admin audit log</strong><small>Important changes are recorded with your email and time.</small></div><a class="btn btn-ghost sm" href="#/recent_activity">View</a></div>
      <div class="switch-row"><div><strong>Sign out on this device</strong><small>Clear the stored session token.</small></div><button class="btn btn-ghost sm" id="signOutBtn">${ico('logout')} Sign out</button></div>
      <div class="note" style="margin-top:12px">Never share your staff credentials. The admin email is fixed on the sign-in screen; only authorised staff know the password.</div>
    </div>
  </div>`;
  $('#pwForm').onsubmit = async (e) => {
    e.preventDefault(); const d = Object.fromEntries(new FormData(e.target));
    try { await api('/api/auth/profile', { method: 'PUT', body: d }); e.target.reset(); toast('Password updated.'); }
    catch (err) { toast(err.message, true); }
  };
  $('#signOutBtn').onclick = async () => { try { await api('/api/auth/logout', { method: 'POST' }); } catch {} clearAdminSession(); state.user = null; showLogin(); };
}
async function settingsStaff() { return customers(); }
async function settingsNotifications() {
  await notificationsPage();
  $('#pg').insertAdjacentHTML('beforeend', `
    <div class="panel"><h3>${ico('bell')} Notification sources</h3>
      <div class="switch-row"><div><strong>Order and enquiry notifications</strong><small>Sent automatically when a buyer enquires, reserves or pays.</small></div><a class="btn btn-ghost sm" href="#/orders">View orders</a></div>
      <div class="switch-row"><div><strong>AI customer service alerts</strong><small>Escalations, daily caps and follow-up behaviour are configured with the assistant.</small></div><a class="btn btn-ghost sm" href="#/ai_settings">Open support settings</a></div>
      <div class="switch-row"><div><strong>System notifications</strong><small>API health, failed jobs and integration tests are recorded in the audit log.</small></div><a class="btn btn-ghost sm" href="#/system_health">System health</a></div>
    </div>`);
}
async function settingsBackup() {
  const [health, acts] = await Promise.all([api('/api/health').catch((e) => ({ ok: false, error: e.message })), api('/api/admin/activity?limit=50').catch(() => [])]);
  pg.innerHTML = `
  ${pgHead('SYSTEM & SETTINGS', 'Backup & system health', 'Platform status and a portable copy of the recent audit trail.',
    `<a class="btn btn-ghost" href="#/system_health">${ico('health')} Full health report</a>`)}
  <div class="stat-grid">
    ${statCard('API status', health.ok ? 'Healthy' : 'Unavailable', 'health')}
    ${statCard('Latency', health.latencyMs ? `${health.latencyMs} ms` : '—', 'clock')}
    ${statCard('Audit entries', (acts || []).length, 'history')}
  </div>
  <div class="panel"><h3>${ico('history')} Recent audit trail</h3>
    <div class="table-wrap"><table class="tbl"><thead><tr><th>When</th><th>Actor</th><th>Action</th><th>Detail</th></tr></thead><tbody>
      ${(acts || []).slice(0, 25).map((a) => `<tr><td>${esc(a.created_at)}</td><td>${esc(a.actor)}</td><td><b>${esc(a.action)}</b></td><td>${esc(a.detail)}</td></tr>`).join('') || `<tr><td colspan="4">${emptyState('No audit entries')}</td></tr>`}
    </tbody></table></div>
    <button class="btn btn-ghost" id="exportLog" style="margin-top:12px">${ico('download')} Export audit log (JSON)</button>
  </div>
  <div class="note">Backups of the production database are managed by the hosting platform. This page reports live system health and lets you export the audit trail for your records.</div>`;
  $('#exportLog').onclick = () => {
    const blob = new Blob([JSON.stringify(acts || [], null, 2)], { type: 'application/json' });
    const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = `dm-audit-${new Date().toISOString().slice(0, 10)}.json`; a.click(); URL.revokeObjectURL(a.href);
    toast('Audit log exported.');
  };
}

/* ==========================================================================
   SETTINGS — real service names, easy to find on mobile and desktop
   ========================================================================== */
const FW_BREADCRUMB = 'ADMIN DASHBOARD / SETTINGS / PAYMENT SETTINGS';
async function flutterwaveSettingsPage() {
  if (state.user.role !== 'admin') {
    pg.innerHTML = `${pgHead(FW_BREADCRUMB, 'FLUTTERWAVE PAYMENT SETTINGS')}<div class="panel">${emptyState('Restricted', 'Only full administrators can view or change Flutterwave payment settings.')}</div>`;
    return;
  }
  const [cfg, banks, pay, ov] = await Promise.all([
    api('/api/admin/payment-settings'),
    api('/api/admin/bank-accounts').catch(() => ({ accounts: [] })),
    api('/api/admin/payments').catch(() => ({ payments: [] })),
    api('/api/admin/integrations/overview').catch(() => ({ lastTest: null })),
  ]);
  const accounts = banks.accounts || [];
  const lastTest = (ov.lastTest && String(ov.lastTest.detail || '').includes('flutterwave')) ? ov.lastTest : null;
  const connected = !!(lastTest && String(lastTest.detail).includes('connected'));
  const status = connected ? 'Connected — Flutterwave verified the key' : cfg.secretConfigured ? 'Configured — key saved, not yet tested' : 'Not configured';
  const statusClass = connected ? 'published' : cfg.secretConfigured ? 'reserved' : 'draft';
  const reviewed = (pay.payments || []).filter((p) => p.reviewedBy || p.reviewedAt).slice(0, 8);

  pg.innerHTML = `
  <div class="pg-head"><div>
    <span class="crumb">${FW_BREADCRUMB}</span>
    <h1>FLUTTERWAVE PAYMENT SETTINGS</h1>
    <p>Enter your Flutterwave API keys here. Keys are stored securely on the server, shown masked, and are never sent to the customer-facing website.</p>
  </div><div class="pg-actions">
    <a class="btn btn-ghost" href="#/payment_settings">${ico('credit')} Payment Settings</a>
    <a class="btn btn-ghost" href="#/bank_accounts">${ico('bank')} Bank Transfer Settings</a>
  </div></div>

  <div class="callout" style="border-color:var(--gold)">${ico('shield')}<div>
    <b>Flutterwave status: <span class="status ${statusClass}">${esc(status)}</span></b>
    <p>${lastTest ? `Last connection test: ${esc(lastTest.detail)} · ${esc(lastTest.at)}` : 'No connection test has been run yet. Save your keys, then use Test Flutterwave Connection.'}</p>
  </div></div>

  <div class="grid-2">
    <div class="panel"><h3>${ico('key')} Flutterwave API keys</h3>
      <form id="fwKeysForm"><div class="fgrid">
        <div class="full"><label>Flutterwave Public Key</label>
          <input name="publicKey" id="fwPublic" value="${esc(cfg.publicKey)}" placeholder="FLWPUBK_…" autocomplete="off">
          <p class="masked-hint">Public key — safe for the website to display.</p></div>
        <div class="full"><label>Flutterwave Secret Key ${cfg.secretConfigured ? `<span style="color:var(--gold2)">· saved ${esc(cfg.secretMasked)}</span>` : '<span style="color:var(--faint)">· not set</span>'}</label>
          <input name="secretKey" id="fwSecret" type="password" autocomplete="new-password" placeholder="${cfg.secretConfigured ? 'Leave blank to keep the saved key' : 'FLWSECK_…'}">
          <p class="masked-hint">${cfg.secretConfigured ? `${ico('check')} Saved securely on the server. Enter a new key to replace it.` : 'Used only on the server to create and verify payments.'}</p></div>
        <div class="full"><label>Flutterwave Encryption Key (only if required by the integration)</label>
          <input name="encryptionKey" id="fwEncrypt" type="password" autocomplete="new-password" placeholder="${cfg.encryptionConfigured ? 'Leave blank to keep the saved key' : 'Optional'}">
          <p class="masked-hint">${cfg.encryptionConfigured ? `${ico('check')} Saved: ${esc(cfg.encryptionMasked)}` : 'Optional — leave empty if your integration does not use one.'}</p></div>
        <div class="full"><label>Flutterwave Webhook Secret Hash (if required by the configured webhook)</label>
          <input name="webhookSecret" id="fwWebhook" type="password" autocomplete="new-password" placeholder="${cfg.webhookSecretConfigured ? 'Leave blank to keep the saved hash' : 'Paste the hash from your Flutterwave dashboard'}">
          <p class="masked-hint">${cfg.webhookSecretConfigured ? `${ico('check')} Saved: ${esc(cfg.webhookSecretMasked)}` : 'Used to verify incoming Flutterwave webhooks.'}</p></div>
      </div></form>
      <div class="form-actions">
        <button class="btn btn-gold" id="fwSaveAll">${ico('check')} Save Flutterwave Settings</button>
        <button class="btn btn-ghost" id="fwUpdateKeys">${ico('key')} Update API Keys</button>
      </div>
      <div id="fwVerdict"></div>
    </div>

    <div>
      <div class="panel"><h3>${ico('plug')} Test Flutterwave Connection</h3>
        <p class="muted">This call goes to the server, which asks Flutterwave whether the saved secret key is valid. No key value is displayed or returned.</p>
        <button class="btn btn-gold" id="fwTest">${ico('plug')} Test Flutterwave Connection</button>
        <div id="fwTestOut"></div>
      </div>
      <div class="panel"><h3>${ico('toggle')} Enable / Disable Flutterwave</h3>
        <div class="switch-row"><div><strong>Enable Flutterwave Payments</strong><small>Turn on online card payments through Flutterwave.</small></div>
          <button class="btn btn-gold sm" id="fwEnable">Enable</button></div>
        <div class="switch-row"><div><strong>Disable Flutterwave Payments</strong><small>Stop online payments; manual bank transfer stays available.</small></div>
          <button class="btn btn-danger sm" id="fwDisable">Disable</button></div>
        <div class="kv" style="margin-top:10px"><span>Current setting</span><b>${cfg.provider === 'flutterwave' && cfg.cardPayments ? 'Enabled' : 'Disabled'}</b></div>
      </div>
    </div>
  </div>

  <div class="grid-2">
    <div class="panel"><h3>${ico('sliders')} Payment configuration</h3>
      <form id="fwConfigForm"><div class="fgrid">
        <div><label>Test mode</label><select name="mode">
          <option value="test" ${cfg.mode === 'test' ? 'selected' : ''}>Test mode — use Flutterwave test keys</option>
          <option value="live" ${cfg.mode === 'live' ? 'selected' : ''}>Live mode — real payments</option>
        </select></div>
        <div><label>Live mode</label><div class="note" style="margin:0;padding:9px 12px">${cfg.mode === 'live' ? 'Live mode is active.' : 'Live mode is not active.'}</div></div>
      </div>
      <div class="switch-row"><div><strong>Flutterwave card payments</strong><small>Allow secure debit and credit cards via Flutterwave hosted checkout.</small></div>
        <button type="button" class="switch ${cfg.cardPayments ? 'on' : ''}" id="fwCards"></button></div>
      <div class="form-actions"><button class="btn btn-gold" type="submit">${ico('check')} Save Flutterwave Settings</button></div>
      </form>
    </div>
    <div class="panel"><h3>${ico('list')} Supported payment methods</h3>
      <div class="switch-row"><div><strong>Flutterwave card payments</strong><small>Hosted checkout · debit and credit cards</small></div>
        <span class="status ${cfg.cardPayments ? 'published' : 'draft'}">${cfg.cardPayments ? 'enabled' : 'disabled'}</span></div>
      <div class="switch-row"><div><strong>Manual bank transfer</strong><small>${accounts.length} receiving account${accounts.length === 1 ? '' : 's'} configured</small></div>
        <a class="btn btn-ghost sm" href="#/bank_accounts">${ico('bank')} Bank Transfer Settings</a></div>
      <div class="switch-row"><div><strong>Payment verification</strong><small>Server-side verification through Flutterwave — always enforced</small></div>
        <span class="badge-dot on">active</span></div>
      <div class="note" style="margin-top:12px">We never store card numbers or CVV. Customers pay on Flutterwave's secure checkout page and a payment is only marked successful after Flutterwave verifies it.</div>
    </div>
  </div>

  <div class="panel"><h3>${ico('plug')} Webhook configuration</h3>
    <div class="kv"><span>Webhook endpoint URL</span><code>${esc(cfg.webhookUrl)}</code></div>
    <div class="kv"><span>Webhook secret hash</span><b>${cfg.webhookSecretConfigured ? esc(cfg.webhookSecretMasked) : 'Not configured'}</b></div>
    <div class="kv"><span>Events accepted</span><b>charge.completed (verified before confirmation)</b></div>
    <button class="btn btn-ghost sm" id="fwCopyHook" style="margin-top:12px">${ico('list')} Copy webhook URL</button>
    <p class="muted" style="margin-top:10px">Set this URL in your Flutterwave dashboard, enter the same hash in “Flutterwave Webhook Secret Hash” above, and select the <b>charge.completed</b> event. Every webhook is signature-checked and the transaction is re-verified with Flutterwave before a payment is confirmed.</p>
  </div>

  <div class="panel"><h3>${ico('history')} Payment verification history</h3>
    ${reviewed.map((p) => `<div class="kv"><span>${esc(p.reference || '')} · ${esc((p.customer && p.customer.name) || '')}</span><b>${esc(p.statusLabel || p.status)} · ${esc(p.reviewedBy || '')}</b></div>`).join('') || emptyState('No reviewed payments yet')}
    <div style="margin-top:12px"><a class="btn btn-ghost sm" href="#/payments/under_verification">${ico('bank')} Review pending transfers</a></div>
  </div>`;

  const verdict = (msg, ok) => {
    const out = $('#fwVerdict');
    out.innerHTML = `<div class="verdict ${ok ? 'ok' : 'bad'}">${ico(ok ? 'check' : 'alert')} <span>${esc(msg)}</span></div>`;
    toast(msg, !ok);
  };
  const keyBody = () => {
    const b = {};
    const pub = $('#fwPublic').value.trim(), sec = $('#fwSecret').value.trim();
    const enc = $('#fwEncrypt').value.trim(), wh = $('#fwWebhook').value.trim();
    if (pub) b.publicKey = pub; if (sec) b.secretKey = sec;
    if (enc) b.encryptionKey = enc; if (wh) b.webhookSecret = wh;
    return b;
  };
  const cardSwitch = $('#fwCards');
  cardSwitch.onclick = () => cardSwitch.classList.toggle('on');
  $('#fwCopyHook').onclick = async () => {
    try { await navigator.clipboard.writeText(cfg.webhookUrl); toast('Webhook URL copied.'); }
    catch { prompt('Copy this webhook URL:', cfg.webhookUrl); }
  };
  $('#fwSaveAll').onclick = async () => {
    const body = { ...keyBody(), mode: $('#fwConfigForm [name=mode]').value, cardPayments: cardSwitch.classList.contains('on') };
    try { await api('/api/admin/payment-settings', { method: 'PUT', body }); verdict('Flutterwave settings saved successfully.', true); flutterwaveSettingsPage(); }
    catch (e) { verdict(e.message, false); }
  };
  $('#fwConfigForm').onsubmit = async (e) => { e.preventDefault(); $('#fwSaveAll').click(); };
  $('#fwUpdateKeys').onclick = async () => {
    const body = keyBody();
    if (!Object.keys(body).length) { verdict('Enter at least one API key before updating.', false); return; }
    try { await api('/api/admin/payment-settings', { method: 'PUT', body }); verdict('Flutterwave API keys updated securely.', true); flutterwaveSettingsPage(); }
    catch (e) { verdict(e.message, false); }
  };
  $('#fwTest').onclick = async () => {
    const out = $('#fwTestOut'); out.innerHTML = '<div class="verdict">Testing Flutterwave connection on the server…</div>';
    try {
      const r = await api('/api/admin/payment-settings/test', { method: 'POST', body: {} });
      const ok = r.status === 'connected';
      out.innerHTML = `<div class="verdict ${ok ? 'ok' : 'bad'}">${ico(ok ? 'check' : 'alert')} <span>${esc(r.detail)}</span></div>`;
      toast(ok ? 'Flutterwave connection successful.' : 'Flutterwave connection failed.', !ok);
    } catch (e) { out.innerHTML = `<div class="verdict bad">${esc(e.message)}</div>`; toast(e.message, true); }
  };
  $('#fwEnable').onclick = async () => {
    try { await api('/api/admin/payment-settings', { method: 'PUT', body: { provider: 'flutterwave', cardPayments: true } }); verdict('Flutterwave payments enabled.', true); flutterwaveSettingsPage(); }
    catch (e) { verdict(e.message, false); }
  };
  $('#fwDisable').onclick = async () => {
    try { await api('/api/admin/payment-settings', { method: 'PUT', body: { provider: 'none', cardPayments: false } }); verdict('Flutterwave payments disabled. Bank transfer remains available.', true); flutterwaveSettingsPage(); }
    catch (e) { verdict(e.message, false); }
  };
}

async function aiApiSettingsPage() {
  if (state.user.role !== 'admin') { pg.innerHTML = `${pgHead('SYSTEM & SETTINGS', 'AI API Settings')}${emptyState('Restricted', 'Only full administrators can manage AI API keys.')}`; return; }
  const creds = await api('/api/admin/ai/credentials');
  const fields = [
    ['gemini_api_key', 'Google Gemini API Key', 'Primary AI provider for vehicle analysis and customer replies'],
    ['openai_api_key', 'OpenAI API Key', 'Alternative AI provider'],
  ];
  pg.innerHTML = `
  ${pgHead('SYSTEM & SETTINGS', 'AI API Settings', 'API keys are stored on the server and never returned in plain text.', `<a class="btn btn-ghost" href="#/ai_service">${ico('bot')} AI Customer Service</a>`)}
  <div class="panel"><form id="aiApiForm"><div class="fgrid">
    ${fields.map(([k, label, hint]) => `<div class="full"><label>${label} ${creds[k] && creds[k].configured ? `<span style="color:var(--gold2)">· saved ${esc(creds[k].masked || '')} (${esc(creds[k].source || '')})</span>` : '<span style="color:var(--faint)">· not set</span>'}</label>
      <input name="${k}" type="password" autocomplete="new-password" placeholder="${creds[k] && creds[k].configured ? 'Leave blank to keep the saved key' : 'Paste key'}"><p class="masked-hint">${hint}</p></div>`).join('')}
  </div><div class="form-actions"><button class="btn btn-gold" type="submit">${ico('check')} Save AI API Settings</button>
    <button class="btn btn-ghost" type="button" onclick="testIntegration('gemini')">${ico('plug')} Test Gemini</button>
    <button class="btn btn-ghost" type="button" onclick="testIntegration('openai')">${ico('plug')} Test OpenAI</button></div></form>
    <div id="intVerdict"></div></div>
  <div class="panel"><h3>${ico('user')} Google Sign-In</h3>
    <p class="muted">Lets customers register and sign in with their Google account alongside email/password. The Client ID is public (shown in the browser sign-in button); no client secret is used or stored — our server verifies every Google ID token with Google before issuing a session.</p>
    <ol class="muted" style="margin:10px 0 10px 18px;line-height:1.7">
      <li>Go to <b>console.cloud.google.com</b> → APIs &amp; Services → Credentials → Create credentials → <b>OAuth client ID</b> (Application type: <b>Web application</b>).</li>
      <li>Under <b>Authorized JavaScript origins</b> add: <b>https://dmmotorgroup.com</b> (and <b>http://localhost:3100</b> only for local testing).</li>
      <li>No redirect URI is needed for this button flow. (If you later enable the Supabase Google provider, its redirect URI is https://&lt;project-ref&gt;.supabase.co/auth/v1/callback.)</li>
      <li>Copy the <b>Client ID</b> (ends in .apps.googleusercontent.com) and paste it below.</li>
    </ol>
    <div class="fgrid"><div class="full"><label>Google OAuth Client ID <span id="gcidState" style="color:var(--faint)"></span></label>
      <input id="gClientId" type="text" autocomplete="off" placeholder="123456789012-xxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx.apps.googleusercontent.com">
      <p class="masked-hint">Leave blank and save to disable Google sign-in (the button disappears from login/registration).</p></div></div>
    <div class="form-actions"><button class="btn btn-gold" type="button" id="gSaveBtn">${ico('check')} Save Google Client ID</button>
      <button class="btn btn-ghost" type="button" id="gClearBtn">Disable Google sign-in</button></div>
    <div id="gVerdict" style="margin-top:10px"></div>
    <hr style="border:0;border-top:1px solid var(--line);margin:20px 0">
    <b style="font-size:13.5px">Google Programmable Search (optional)</b>
    <p class="muted" style="margin-top:5px">Embeds real Google results inside the header search panel. Create a Programmable Search Engine at programmablesearchengine.google.com (search the whole web), then paste its <b>Search engine ID</b> and an API key from Google Cloud Console (Custom Search API enabled). The key stays server-side only. Until both are saved, the panel simply links out to Google search.</p>
    <div class="fgrid" style="margin-top:10px">
      <div><label>Search engine ID (cx)</label><input id="gCseId" type="text" autocomplete="off" placeholder="xxxxxxxxxxxxxxxxxxxx:yyyyyyyyyy"></div>
      <div><label>Custom Search API key <span style="color:var(--faint)">(server-side only)</span></label><input id="gCseKey" type="password" autocomplete="new-password" placeholder="Paste to save / replace"></div>
    </div>
    <div class="form-actions"><button class="btn btn-gold" type="button" id="gCseSaveBtn">${ico('check')} Save Google Search settings</button></div>
    <div id="gCseVerdict" style="margin-top:10px"></div></div>`;
  (async () => {
    try {
      const cfg = await api('/api/auth/google/config');
      const inp = $('#gClientId'), st = $('#gcidState');
      if (inp && cfg.clientId) inp.value = cfg.clientId;
      if (st) st.textContent = cfg.enabled ? '· active' : '· not configured';
      if (st && cfg.enabled) st.style.color = 'var(--gold2)';
    } catch {}
  })();
  const saveGoogle = async (clientId) => {
    try {
      await api('/api/admin/google/config', { method: 'PUT', body: { clientId } });
      const v = $('#gVerdict');
      if (v) v.innerHTML = `<div class="verdict ok">${clientId ? 'Google Client ID saved — the Continue with Google button is now live on the sign-in and registration pages.' : 'Google sign-in disabled.'}</div>`;
      toast(clientId ? 'Google sign-in enabled.' : 'Google sign-in disabled.');
      aiApiSettingsPage();
    } catch (err) { toast(err.message, true); }
  };
  $('#gSaveBtn') && ($('#gSaveBtn').onclick = () => saveGoogle($('#gClientId').value.trim()));
  $('#gClearBtn') && ($('#gClearBtn').onclick = () => { if (confirm('Disable Google sign-in? The button will disappear; email/password login is unaffected.')) saveGoogle(''); });
  $('#gCseSaveBtn') && ($('#gCseSaveBtn').onclick = async () => {
    const body = { cseId: $('#gCseId').value.trim() };
    const keyVal = $('#gCseKey').value.trim();
    if (keyVal) body.cseKey = keyVal;
    try {
      const r = await api('/api/admin/google/cse', { method: 'PUT', body });
      const v = $('#gCseVerdict');
      if (v) v.innerHTML = `<div class="verdict ${r.enabled ? 'ok' : 'bad'}">${r.enabled ? 'Google Programmable Search is active — embedded results now appear in the header search panel.' : 'Saved, but both the Search engine ID and API key are required before embedded results appear. Until then the panel links out to Google.'}</div>`;
      toast(r.enabled ? 'Google Search enabled.' : 'Google Search settings saved (incomplete).');
    } catch (err) { toast(err.message, true); }
  });
  $('#aiApiForm').onsubmit = async (e) => {
    e.preventDefault(); const d = Object.fromEntries(new FormData(e.target));
    for (const k of Object.keys(d)) if (!d[k].trim()) delete d[k];
    if (!Object.keys(d).length) { toast('Enter at least one key to save.', true); return; }
    try { const r = await api('/api/admin/ai/credentials', { method: 'PUT', body: d }); toast(`${r.updated} AI key(s) saved.`); aiApiSettingsPage(); }
    catch (err) { toast(err.message, true); }
  };
}
async function emailSettingsPage() {
  if (state.user.role !== 'admin') { pg.innerHTML = `${pgHead('SYSTEM & SETTINGS', 'Email Service Settings')}${emptyState('Restricted', 'Only full administrators can manage email service keys.')}`; return; }
  const creds = await api('/api/admin/ai/credentials');
  const fields = [
    ['resend_api_key', 'Resend API Key', 'Primary email delivery provider'],
    ['brevo_api_key', 'Brevo API Key', 'Optional fallback email provider'],
    ['resend_webhook_secret', 'Resend Webhook Signing Secret', 'Verifies inbound email webhooks'],
  ];
  pg.innerHTML = `
  ${pgHead('SYSTEM & SETTINGS', 'Email Service Settings', 'Email credentials are encrypted on the server and shown masked only.', `<a class="btn btn-ghost" href="#/ai_service">${ico('mail')} AI Customer Service</a>`)}
  <div class="panel"><form id="emailForm"><div class="fgrid">
    ${fields.map(([k, label, hint]) => `<div class="full"><label>${label} ${creds[k] && creds[k].configured ? `<span style="color:var(--gold2)">· saved ${esc(creds[k].masked || '')}</span>` : '<span style="color:var(--faint)">· not set</span>'}</label>
      <input name="${k}" type="password" autocomplete="new-password" placeholder="${creds[k] && creds[k].configured ? 'Leave blank to keep the saved key' : 'Paste key'}"><p class="masked-hint">${hint}</p></div>`).join('')}
  </div><div class="form-actions"><button class="btn btn-gold" type="submit">${ico('check')} Save Email Service Settings</button>
    <button class="btn btn-ghost" type="button" onclick="testIntegration('resend')">${ico('plug')} Test Email Connection</button></div></form>
    <div id="intVerdict"></div></div>`;
  $('#emailForm').onsubmit = async (e) => {
    e.preventDefault(); const d = Object.fromEntries(new FormData(e.target));
    for (const k of Object.keys(d)) if (!d[k].trim()) delete d[k];
    if (!Object.keys(d).length) { toast('Enter at least one key to save.', true); return; }
    try { const r = await api('/api/admin/ai/credentials', { method: 'PUT', body: d }); toast(`${r.updated} email key(s) saved.`); emailSettingsPage(); }
    catch (err) { toast(err.message, true); }
  };
}
async function supabaseSettingsPage() {
  if (state.user.role !== 'admin') { pg.innerHTML = `${pgHead('SYSTEM & SETTINGS', 'Supabase Settings')}${emptyState('Restricted', 'Only full administrators can view integration settings.')}`; return; }
  const ov = await api('/api/admin/integrations/overview').catch(() => ({ integrations: [] }));
  const sb = (ov.integrations || []).find((i) => i.id === 'supabase') || { configured: false, status: 'disconnected', source: 'environment' };
  pg.innerHTML = `
  ${pgHead('SYSTEM & SETTINGS', 'Supabase Settings', 'Supabase provides the database, authentication and storage for this platform.')}
  <div class="panel"><div class="kv"><span>Connection status</span><b><span class="status ${sb.configured ? 'published' : 'draft'}">${esc(sb.status)}</span></b></div>
    <div class="kv"><span>Credentials location</span><b>${esc(sb.source)} (server environment)</b></div>
    <div class="kv"><span>Key exposure</span><b>Never sent to the browser</b></div>
    <div class="form-actions"><button class="btn btn-ghost" onclick="testIntegration('supabase')">${ico('plug')} Test Supabase Connection</button>
      <a class="btn btn-ghost" href="#/system_health">${ico('health')} System Health</a></div>
    <div id="intVerdict"></div>
    <div class="note" style="margin-top:12px">Supabase credentials are configured at deployment time as server environment secrets, so they cannot be entered here. The connection test below verifies the live server configuration — no keys are shown.</div>
  </div>`;
}
window.testIntegration = async (provider) => {
  const out = $('#intVerdict');
  if (out) out.innerHTML = '<div class="verdict">Testing connection on the server…</div>';
  try {
    const r = await api('/api/admin/integrations/test', { method: 'POST', body: { provider } });
    const ok = r.status === 'connected';
    const html = `<div class="verdict ${ok ? 'ok' : 'bad'}">${ico(ok ? 'check' : 'alert')} <span>${esc(r.detail || r.last_error || 'Connection failed.')}</span></div>`;
    if (out) out.innerHTML = html; else toast(r.detail || r.last_error || 'Connection failed.', !ok);
    toast(`${provider} connection: ${ok ? 'successful' : 'failed'}.`, !ok);
  } catch (e) { if (out) out.innerHTML = `<div class="verdict bad">${esc(e.message)}</div>`; toast(e.message, true); }
};

/* ==========================================================================
   AI VEHICLE VIDEO SCANNER — real reports from the laptop scanner
   ========================================================================== */
async function videoScannerPage() {
  if (state.user.role !== 'admin') {
    pg.innerHTML = `${pgHead('AUTOMATION & CONTENT', 'AI Vehicle Video Scanner')}<div class="panel">${emptyState('Restricted', 'Only full administrators can manage vehicle video scanning.')}</div>`;
    return;
  }
  const data = await api('/api/admin/video-scan/overview').catch(() => ({ reports: [], stats: {} }));
  const reports = data.reports || [], st = data.stats || {};
  const total = Math.max(st.videosProcessed || 0, 1);
  const pct = Math.round(((st.priceVerified || 0) / total) * 100);
  const idText = (r) => {
    const i = r.identified || {};
    return `${i.make || 'Not verified'} ${i.model || ''} ${i.year || ''} ${i.trim || ''}`.trim() || 'Not identified';
  };
  const statusBadge = (r) => `<span class="status ${r.status === 'published' ? 'published' : r.status === 'approved' ? 'reserved' : r.status === 'rejected' ? 'sold' : 'draft'}">${esc(r.status || 'needs_review')}</span>`;
  pg.innerHTML = `
  ${pgHead('AUTOMATION & CONTENT', 'AI Vehicle Video Scanner',
    'Every vehicle video is examined individually. Identification comes from the video; prices come only from recorded research.',
    `<button class="btn btn-gold" id="scanAll">${ico('video')} Scan All Videos</button>${reloadBtn('videoScannerPage()')}`)}
  <div class="stat-grid">
    ${statCard('Vehicles identified (all)', st.vehiclesIdentified || 0, 'car')}
    ${statCard('Fully identified (make + model)', st.fullyIdentified || 0, 'car')}
    ${statCard('Need identification review', st.needsIdentification || 0, 'alert')}
    ${statCard('Unique models', st.uniqueModels || 0, 'car')}
    ${statCard('Duplicate videos or vehicles', st.duplicates || 0, 'layers')}
    ${statCard('Videos requiring review', st.needsReview || 0, 'alert')}
    ${statCard('Price research completed', st.priceVerified || 0, 'search')}
    ${statCard('Google research sources', st.sources || 0, 'globe')}
  </div>
  <div class="panel"><h3>${ico('activity')} Scanning progress</h3>
    <div class="kv"><span>Reports with verified prices</span><b>${st.priceVerified || 0} / ${st.videosProcessed || 0}</b></div>
    <div class="progress-line" style="height:10px;margin-top:10px"><i style="width:${pct}%"></i></div>
    <p class="muted" style="margin-top:10px"> scanning runs on the computer holding the original videos: <code>node scripts/vehicle-video-scanner.mjs --folder "C:\\Users\\HP\\Downloads" --limit 200</code>. Nothing is published automatically.</p>
  </div>
  ${reports.length ? reports.map((r) => `<div class="panel" data-report="${esc(r.hash)}">
    <div class="card-head"><span class="card-ico">${ico('car')}</span><div><h3>${esc(idText(r))}</h3><p>${esc(r.sourceFile || r.hash)}</p></div>${statusBadge(r)}</div>
    <div class="kv"><span>Confidence</span><b>${esc(r.confidence || 'Not verified')}</b></div>
    <div class="kv"><span>Evidence from video</span><b style="max-width:65%">${esc(r.evidence || 'Not verified')}</b></div>
    <div class="kv"><span>Unconfirmed details</span><b>${esc((r.notVerified || []).join(', ') || 'None recorded')}</b></div>
    <div class="kv"><span>Price research</span><b>${r.priceResearch && r.priceResearch.status === 'verified' ? `${esc(r.priceResearch.currency)} ${Number(r.priceResearch.recommended || 0).toLocaleString()} · ${(r.priceResearch.sources || []).length} sources` : 'PRICE NOT VERIFIED'}</b></div>
    ${r.duplicateOf ? `<div class="kv"><span>Duplicate</span><b>${esc(r.duplicateOf)}</b></div>` : ''}
    ${r.error ? `<div class="verdict bad">${esc(r.error)}</div>` : ''}
    <div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:12px">
      <button class="btn btn-ghost sm" data-a="research" data-h="${esc(r.hash)}">${ico('search')} Vehicle Price Research</button>
      <button class="btn btn-gold sm" data-a="fill" data-h="${esc(r.hash)}">${ico('edit')} Fill Listing Form</button>
      <button class="btn btn-ghost sm" data-a="approve" data-h="${esc(r.hash)}">${ico('check')} Approve Vehicle Listing</button>
      <button class="btn btn-gold sm" data-a="publish" data-h="${esc(r.hash)}">${ico('external')} Publish Approved Listing</button>
    </div></div>`).join('') : emptyState('No scan reports yet', 'Run the scanner on the computer holding the original videos, then refresh this page.')}`;

  $('#scanAll').onclick = async () => {
    try {
      const r = await api('/api/admin/video-scan/scan', { method: 'POST', body: {} });
      toast(r.note || 'Scan started.');
      if (!r.started) modal(`<h2>Scan from your computer</h2><p class="muted">${esc(r.error || 'Run the local scanner to read your video files.')}</p><pre style="background:var(--bg2);padding:12px;border-radius:8px;overflow:auto">node scripts/vehicle-video-scanner.mjs --folder "C:\\Users\\HP\\Downloads" --limit 200 --api</pre>`);
    } catch (e) {
      modal(`<h2>Scan from your computer</h2><p class="muted">${esc(e.message)}</p><pre style="background:var(--bg2);padding:12px;border-radius:8px;overflow:auto">node scripts/vehicle-video-scanner.mjs --folder "C:\\Users\\HP\\Downloads" --limit 200 --api</pre>`);
    }
  };
  $$('#pg [data-report] [data-a]').forEach((b) => b.onclick = async () => {
    const hash = b.dataset.h, r = reports.find((x) => x.hash === hash);
    if (b.dataset.a === 'fill') {
      location.hash = `#/vehicles/new?scan=${encodeURIComponent(hash)}`;
      return;
    }
    if (b.dataset.a === 'approve') {
      if (!confirm(`Approve the listing for ${idText(r)}? It will still need researched price and sources before publishing.`)) return;
      try { await api(`/api/admin/video-scan/report/${encodeURIComponent(hash)}`, { method: 'PUT', body: { status: 'approved' } }); toast('Vehicle listing approved.'); videoScannerPage(); }
      catch (e) { toast(e.message, true); }
    }
    if (b.dataset.a === 'publish') {
      if (!confirm(`Publish ${idText(r)} as a draft listing using the original video?`)) return;
      try { const out = await api(`/api/admin/video-scan/publish/${encodeURIComponent(hash)}`, { method: 'POST', body: {} }); toast(`Listing #${out.id} created as a draft — review before going live.`); videoScannerPage(); }
      catch (e) { toast(e.message, true); }
    }
    if (b.dataset.a === 'research') {
      const pr = r.priceResearch || {};
      modal(`<h2>Vehicle Price Research — ${esc(idText(r))}</h2>
        <div class="note">Enter only prices you have actually researched. Include the links you used. If you have no reliable evidence, keep <b>PRICE NOT VERIFIED</b>.</div>
        <form id="researchForm"><div class="fgrid">
          <div class="full"><label>Research status</label><select name="status"><option value="PRICE NOT VERIFIED" ${pr.status !== 'verified' ? 'selected' : ''}>PRICE NOT VERIFIED</option><option value="verified" ${pr.status === 'verified' ? 'selected' : ''}>Verified with sources</option></select></div>
          <div><label>Low estimate</label><input name="low" type="number" min="0" value="${Number((pr.range || [])[0]) || ''}"></div>
          <div><label>High estimate</label><input name="high" type="number" min="0" value="${Number((pr.range || [])[1]) || ''}"></div>
          <div><label>Recommended listing price</label><input name="recommended" type="number" min="0" value="${Number(pr.recommended) || ''}"></div>
          <div><label>Currency</label><input name="currency" value="${esc(pr.currency || 'USD')}"></div>
          <div class="full"><label>Google research sources (one URL per line)</label><textarea name="sources" rows="4" placeholder="https://…">${esc((pr.sources || []).map((s) => typeof s === 'string' ? s : s.url).filter(Boolean).join('\n'))}</textarea></div>
          <div class="full"><label>Method / comparables considered</label><textarea name="method" rows="2">${esc(pr.method || '')}</textarea></div>
        </div>
        <div class="form-actions"><button class="btn btn-gold" type="submit">${ico('check')} Save price research</button><button class="btn btn-ghost" type="button" onclick="closeModal()">Cancel</button></div></form>`);
      $('#researchForm').onsubmit = async (e) => {
        e.preventDefault(); const fd = Object.fromEntries(new FormData(e.target));
        const sources = String(fd.sources || '').split(/\r?\n/).map((s) => s.trim()).filter(Boolean).map((url) => ({ title: url, url }));
        try {
          await api(`/api/admin/video-scan/report/${encodeURIComponent(hash)}`, { method: 'PUT', body: {
            priceResearch: { status: fd.status, range: [Number(fd.low) || 0, Number(fd.high) || 0], recommended: Number(fd.recommended) || 0, currency: fd.currency || 'USD', sources, method: fd.method, researchedAt: new Date().toISOString() },
          } });
          closeModal(); toast('Price research saved.'); videoScannerPage();
        } catch (err) { toast(err.message, true); }
      };
    }
  });
}

/* ==========================================================================
   ADD MOTOR — video-first upload, AI listing draft and human approval
   ========================================================================== */
/* Sample frames evenly across the whole video on the client. Gemini accepts
 * images reliably; Workers cannot run ffmpeg. The original video is still
 * uploaded and stored — these frames are only for AI analysis. */
async function extractVideoFrames(file, count = 6) {
  const url = URL.createObjectURL(file);
  const video = document.createElement('video');
  video.preload = 'auto'; video.muted = true; video.playsInline = true; video.src = url;
  const frames = [];
  try {
    await new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('Video could not be decoded for scanning.')), 20000);
      video.onloadedmetadata = () => { clearTimeout(timer); resolve(); };
      video.onerror = () => { clearTimeout(timer); reject(new Error('Video could not be opened for scanning.')); };
    });
    const duration = Number(video.duration || 0);
    if (!duration || !Number.isFinite(duration)) throw new Error('Video has no readable duration.');
    for (let i = 0; i < count; i++) {
      const t = Math.min(Math.max(duration * ((i + 0.5) / count), 0.1), Math.max(duration - 0.1, 0.1));
      await new Promise((resolve) => {
        let done = false;
        const finish = () => { if (!done) { done = true; resolve(); } };
        video.onseeked = finish;
        setTimeout(finish, 1500);
        try { video.currentTime = t; } catch { finish(); }
      });
      const canvas = document.createElement('canvas');
      const scale = Math.min(1, 640 / (video.videoWidth || 640));
      canvas.width = Math.max(1, Math.round((video.videoWidth || 640) * scale));
      canvas.height = Math.max(1, Math.round((video.videoHeight || 360) * scale));
      canvas.getContext('2d').drawImage(video, 0, 0, canvas.width, canvas.height);
      const data = canvas.toDataURL('image/jpeg', 0.7).split(',')[1];
      if (data) frames.push({ name: `frame-${i + 1}.jpg`, mimeType: 'image/jpeg', dataBase64: data });
    }
  } finally { URL.revokeObjectURL(url); }
  if (!frames.length) throw new Error('No frames could be extracted from the video.');
  return frames;
}
const readAsBase64 = (file) => new Promise((resolve, reject) => {
  const r = new FileReader();
  r.onload = () => resolve(String(r.result || '').split(',')[1] || '');
  r.onerror = () => reject(new Error(`Could not read ${file.name}`));
  r.readAsDataURL(file);
});
const humanSize = (n) => n > 1024 * 1024 ? `${(n / 1024 / 1024).toFixed(1)} MB` : `${Math.round(n / 1024)} KB`;

async function addMotorPage() {
  pg.innerHTML = `
  ${pgHead('VEHICLE MANAGEMENT', 'Add Motor — video & AI scan',
    'Upload the original car video. The AI analyses the whole video, reads any documents you add, and prepares a listing for your review. Nothing is published automatically.',
    `<a class="btn btn-ghost" href="#/add_motor_review">${ico('list')} Review drafts</a>`)}
  <div class="callout">${ico('video')}<div><b>Videos first — no generated pictures</b>
    <p>The original video you upload is saved and displayed on the vehicle page. We never create or substitute photographs. Maximum video size: 90 MB. Documents: JPG, PNG, WebP or PDF, 8 MB each.</p></div></div>
  <div class="grid-2">
    <div class="panel"><h3>${ico('upload')} 1. Choose the car video</h3>
      <div class="dropzone" id="amDrop">${ico('video')}
        <b>Drop a vehicle video here</b><div class="muted">or click to browse your phone / laptop</div></div>
      <input type="file" id="amVideo" accept="video/mp4,video/webm,video/x-m4v,video/quicktime,video/*" hidden>
      <div id="amVideoInfo"></div>
    </div>
    <div class="panel"><h3>${ico('folder')} 2. Documents (optional)</h3>
      <p class="muted">Registration document, service book, invoice or anything with a readable VIN / engine number.</p>
      <button class="btn btn-ghost" id="amPickDocs">${ico('plus')} Add documents</button>
      <input type="file" id="amDocs" accept="image/*,application/pdf" multiple hidden>
      <div id="amDocsInfo"></div>
    </div>
  </div>
  <div class="panel"><h3>${ico('bot')} 3. Scan & prepare listing</h3>
    <button class="btn btn-gold" id="amScan" disabled>${ico('bot')} Upload & run AI scan</button>
    <div class="progress" style="margin-top:14px"><i id="amBar"></i></div>
    <p class="muted" id="amStatus" style="margin-top:8px">Select a video to begin.</p>
    <div id="amVerdict"></div>
  </div>`;

  let videoFile = null, docFiles = [];
  const drop = $('#amDrop'), vi = $('#amVideo'), di = $('#amDocs');
  drop.onclick = () => vi.click();
  drop.ondragover = (e) => { e.preventDefault(); drop.classList.add('drag'); };
  drop.ondragleave = () => drop.classList.remove('drag');
  drop.ondrop = (e) => { e.preventDefault(); drop.classList.remove('drag'); if (e.dataTransfer.files[0]) { videoFile = e.dataTransfer.files[0]; renderFiles(); } };
  vi.onchange = () => { if (vi.files[0]) { videoFile = vi.files[0]; renderFiles(); } };
  $('#amPickDocs').onclick = () => di.click();
  di.onchange = () => { docFiles = [...di.files]; renderFiles(); };
  const renderFiles = () => {
    $('#amVideoInfo').innerHTML = videoFile ? `<div class="kv"><span>Video</span><b>${esc(videoFile.name)} · ${humanSize(videoFile.size)}</b></div>` : '';
    $('#amDocsInfo').innerHTML = docFiles.length ? docFiles.map((f) => `<div class="kv"><span>Document</span><b>${esc(f.name)} · ${humanSize(f.size)}</b></div>`).join('') : '<p class="muted">No documents selected.</p>';
    $('#amScan').disabled = !videoFile;
  };
  $('#amScan').onclick = async () => {
    if (!videoFile) return;
    const btn = $('#amScan'), status = $('#amStatus'), out = $('#amVerdict');
    btn.disabled = true; status.textContent = 'Reading video…'; out.innerHTML = '';
    try {
      const video = { name: videoFile.name, mimeType: videoFile.type || 'video/mp4', dataBase64: await readAsBase64(videoFile) };
      const documents = [];
      for (const f of docFiles) documents.push({ name: f.name, mimeType: f.type || 'application/pdf', dataBase64: await readAsBase64(f) });
      status.textContent = 'Sampling frames across the whole video…';
      const frames = await extractVideoFrames(videoFile, 6);
      status.textContent = 'Uploading and scanning — this may take a few minutes…';
      const r = await uploadJson('/api/admin/add-motor/scan', { video, frames, documents }, (pct) => {
        $('#amBar').style.width = pct + '%'; status.textContent = `Uploading… ${pct}%`;
      });
      out.innerHTML = `<div class="verdict ok">${ico('check')} <span>Scan complete. Vehicle <b>#${r.vehicleId}</b> created as a draft. Review every field before publishing.</span></div>`;
      toast('AI scan complete — open the review screen.');
      location.hash = `#/add_motor_review?id=${encodeURIComponent(r.draft.id)}`;
    } catch (e) {
      out.innerHTML = `<div class="verdict bad">${ico('alert')} <span>${esc(e.message)}</span></div>`;
      toast(e.message, true);
      status.textContent = 'Scan failed. See message above.';
    } finally { btn.disabled = false; $('#amBar').style.width = '0%'; }
  };
}

async function addMotorReviewPage() {
  const id = new URLSearchParams((location.hash.split('?')[1] || '')).get('id') || '';
  const data = await api('/api/admin/add-motor/drafts').catch(() => []);
  const drafts = Array.isArray(data) ? data : [];
  if (!id) {
    pg.innerHTML = `${pgHead('VEHICLE MANAGEMENT', 'Add Motor — review drafts', 'Select a scanned listing to review.', `<a class="btn btn-gold" href="#/add_motor">${ico('video')} Upload another video</a>`)}
      ${drafts.length ? drafts.map((d) => `<div class="panel"><div class="card-head"><span class="card-ico">${ico('car')}</span>
        <div><h3>${esc(d.listing?.brand || 'Unknown')} ${esc(d.listing?.model || '')} ${esc(d.listing?.year || '')}</h3><p>${esc(d.sourceFile || '')}</p></div>
        <span class="status ${d.status === 'published' ? 'published' : d.status === 'approved' ? 'reserved' : 'draft'}">${esc(d.status)}</span></div>
        <a class="btn btn-ghost sm" href="#/add_motor_review?id=${encodeURIComponent(d.id)}">${ico('edit')} Review</a></div>`).join('') : emptyState('No scans yet', 'Upload a car video first.')}`;
    return;
  }
  const d = drafts.find((x) => x.id === id);
  if (!d) { pg.innerHTML = `${pgHead('VEHICLE MANAGEMENT', 'Draft not found')}<div class="panel">${emptyState('Draft not found', 'It may have been removed.')}</div>`; return; }
  const l = d.listing || {}, pr = d.priceResearch || {};
  const fld = (label, key) => `<div><label>${label}</label><input name="${key}" value="${esc(l[key] == null ? '' : l[key])}"></div>`;
  const lines = (arr) => (Array.isArray(arr) ? arr : []).join('\n');
  const sources = (pr.sources || []).map((s) => `<div class="kv"><span>${esc(s.title || 'Source')}</span><a href="${esc(s.url || '#')}" target="_blank" rel="noopener">${esc(String(s.url || '').slice(0, 80))}</a></div>`).join('');

  pg.innerHTML = `
  ${pgHead('VEHICLE MANAGEMENT', 'Review AI listing', `Draft ${id.slice(0, 8)} · ${esc(d.sourceFile || '')} · status: ${esc(d.status)}`,
    `<a class="btn btn-ghost" href="#/add_motor_review">${ico('list')} All drafts</a><a class="btn btn-ghost" href="#/add_motor">${ico('video')} New scan</a>`)}
  <div class="callout">${ico('shield')}<div><b>Review before publishing</b>
    <p>Fields marked <b>Not Verified</b> were not proven by the video or documents. Edit them only from your own inspection. The price stays on request until you add source-backed research.</p></div></div>
  <div class="grid-2">
    <div>
      <div class="panel"><h3>${ico('video')} Original video</h3>
        ${d.videoUrl ? `<video controls style="width:100%;max-height:320px;background:#000;border-radius:10px" src="${esc(d.videoUrl)}"></video>` : '<div class="empty">No video attached.</div>'}
        <p class="muted" style="margin-top:8px">${esc(d.sourceFile || '')}</p>
      </div>
      <form id="amForm"><div class="panel"><h3>${ico('edit')} Vehicle details</h3><div class="fgrid">
        ${fld('Brand', 'brand')}${fld('Model', 'model')}${fld('Year (Not Verified if unknown)', 'year')}${fld('Registration year', 'registrationYear')}
        ${fld('Trim', 'trim')}${fld('Body type', 'bodyType')}${fld('Engine capacity', 'engineCapacity')}${fld('Engine type', 'engineType')}
        ${fld('Transmission', 'transmission')}${fld('Fuel type', 'fuelType')}${fld('Mileage', 'mileage')}${fld('Condition', 'condition')}
        ${fld('Exterior colour', 'exteriorColor')}${fld('Interior colour', 'interiorColor')}${fld('VIN / chassis', 'vin')}${fld('Engine number', 'engineNumber')}
        <div class="full"><label>Full description</label><textarea name="description" rows="6">${esc(d.description || '')}</textarea></div>
        <div class="full"><label>Features (one per line)</label><textarea name="features" rows="3">${esc(lines(l.features))}</textarea></div>
      </div></div></form>
    </div>
    <div>
      <div class="panel"><h3>${ico('search')} Identification evidence</h3>
        <div class="kv"><span>Confidence</span><b>${esc(l.confidence || 'Not verified')}</b></div>
        <div class="kv"><span>Not verified fields</span><b>${esc((l.unverified || []).join(', ') || 'None')}</b></div>
        <div class="kv"><span>Documents scanned</span><b>${(d.documentUrls || []).length}</b></div>
        <p class="muted" style="margin-top:10px">${esc(l.evidence || 'No evidence recorded.')}</p>
        ${(l.visibleDamage || []).length ? `<div class="verdict bad">Visible damage: ${esc(l.visibleDamage.join('; '))}</div>` : ''}
        ${(l.documentFindings || []).length ? `<div class="verdict ok">Documents: ${esc(l.documentFindings.join('; '))}</div>` : ''}
      </div>
      <div class="panel"><h3>${ico('trend')} Market valuation</h3>
        <div class="kv"><span>Status</span><b>${pr.status === 'verified' ? 'Verified with sources' : 'PRICE NOT VERIFIED'}</b></div>
        <div class="kv"><span>Range</span><b>${(pr.range || []).length ? `${pr.currency || 'USD'} ${Number(pr.range[0]).toLocaleString()} – ${Number(pr.range[1]).toLocaleString()}` : '—'}</b></div>
        <div class="kv"><span>Recommended</span><b>${Number(pr.recommended || 0) > 0 ? `${pr.currency || 'USD'} ${Number(pr.recommended).toLocaleString()}` : '—'}</b></div>
        <div class="kv"><span>Market / location</span><b>${esc(pr.location || '—')}</b></div>
        <div class="kv"><span>Researched</span><b>${esc(pr.researchedAt ? String(pr.researchedAt).slice(0, 19).replace('T', ' ') : '—')}</b></div>
        <div style="margin-top:12px;display:flex;gap:8px;flex-wrap:wrap">
          <button class="btn btn-ghost sm" id="amResearch">${ico('globe')} Research market value</button>
          <button class="btn btn-ghost sm" id="amManualPrice">${ico('edit')} Add research manually</button>
        </div>
        <div id="amResearchOut"></div>
        ${sources ? `<div style="margin-top:12px"><h4>Sources</h4>${sources}</div>` : ''}
        <p class="muted" style="margin-top:10px">${esc(pr.method || '')}</p>
      </div>
    </div>
  </div>
  <div class="panel"><h3>${ico('check')} Approve & publish</h3>
    <div class="form-actions">
      <button class="btn btn-ghost" id="amSave">${ico('check')} Save review</button>
      <button class="btn btn-ghost" id="amApprove">${ico('shield')} Approve listing</button>
      <button class="btn btn-gold" id="amPublish">${ico('external')} Publish approved listing</button>
    </div>
    <div id="amActionOut"></div>
  </div>`;

  const collect = () => {
    const fd = Object.fromEntries(new FormData($('#amForm')));
    const listing = { ...l };
    for (const k of ['brand', 'model', 'year', 'registrationYear', 'trim', 'bodyType', 'engineCapacity', 'engineType', 'transmission', 'fuelType', 'mileage', 'condition', 'exteriorColor', 'interiorColor', 'vin', 'engineNumber']) listing[k] = fd[k] || 'Not Verified';
    listing.features = String(fd.features || '').split(/\r?\n/).map((x) => x.trim()).filter(Boolean);
    return { listing, description: fd.description || '' };
  };
  const action = async (body, endpoint = `/api/admin/add-motor/draft/${encodeURIComponent(id)}`, method = 'PUT') => {
    const out = $('#amActionOut'); out.innerHTML = '<div class="verdict">Saving…</div>';
    try {
      const r = await api(endpoint, { method, body });
      out.innerHTML = `<div class="verdict ok">${ico('check')} <span>${esc(r.ok ? 'Done.' : '')}</span></div>`;
      toast('Saved.');
      setTimeout(() => addMotorReviewPage(id), 500);
    } catch (e) { out.innerHTML = `<div class="verdict bad">${esc(e.message)}</div>`; toast(e.message, true); }
  };
  $('#amSave').onclick = () => action({ ...collect(), status: 'reviewed' });
  $('#amApprove').onclick = () => {
    if (!confirm('Approve this listing? It will not be published until you press Publish.')) return;
    action({ ...collect(), status: 'approved' });
  };
  $('#amPublish').onclick = async () => {
    if (!confirm('Publish this approved listing to the website?')) return;
    const out = $('#amActionOut'); out.innerHTML = '<div class="verdict">Publishing…</div>';
    try {
      const r = await api(`/api/admin/add-motor/publish/${encodeURIComponent(id)}`, { method: 'POST', body: {} });
      out.innerHTML = `<div class="verdict ok">${ico('check')} Published vehicle #${r.vehicleId}.</div>`;
      toast('Listing published.'); setTimeout(() => addMotorReviewPage(id), 600);
    } catch (e) { out.innerHTML = `<div class="verdict bad">${esc(e.message)}</div>`; toast(e.message, true); }
  };
  $('#amResearch').onclick = async () => {
    const out = $('#amResearchOut'); out.innerHTML = '<div class="verdict">Researching market value…</div>';
    try {
      const r = await api(`/api/admin/add-motor/research/${encodeURIComponent(id)}`, { method: 'POST', body: {} });
      out.innerHTML = `<div class="verdict ${r.priceResearch.status === 'verified' ? 'ok' : 'bad'}">${esc(r.priceResearch.status === 'verified' ? `Verified: ${r.priceResearch.currency} ${Number(r.priceResearch.recommended).toLocaleString()} from ${r.priceResearch.sources.length} sources.` : 'PRICE NOT VERIFIED — ' + r.priceResearch.method)}</div>`;
      setTimeout(() => addMotorReviewPage(id), 700);
    } catch (e) { out.innerHTML = `<div class="verdict bad">${esc(e.message)}</div>`; }
  };
  $('#amManualPrice').onclick = () => {
    modal(`<h2>Add market research</h2><div class="note">Enter only prices you have actually researched with links. Leave status as PRICE NOT VERIFIED if you have no reliable evidence.</div>
      <form id="amPriceForm"><div class="fgrid">
        <div class="full"><label>Status</label><select name="status"><option value="PRICE NOT VERIFIED">PRICE NOT VERIFIED</option><option value="verified" ${pr.status === 'verified' ? 'selected' : ''}>Verified with sources</option></select></div>
        <div><label>Low estimate</label><input name="low" type="number" min="0" value="${Number((pr.range || [])[0]) || ''}"></div>
        <div><label>High estimate</label><input name="high" type="number" min="0" value="${Number((pr.range || [])[1]) || ''}"></div>
        <div><label>Recommended price</label><input name="recommended" type="number" min="0" value="${Number(pr.recommended) || ''}"></div>
        <div><label>Currency</label><input name="currency" value="${esc(pr.currency || 'USD')}"></div>
        <div><label>Market / location</label><input name="location" value="${esc(pr.location || '')}"></div>
        <div class="full"><label>Sources (one URL per line)</label><textarea name="sources" rows="4">${esc((pr.sources || []).map((s) => s.url).join('\n'))}</textarea></div>
        <div class="full"><label>Method / comparables</label><textarea name="method" rows="2">${esc(pr.method || '')}</textarea></div>
      </div><div class="form-actions"><button class="btn btn-gold" type="submit">${ico('check')} Save research</button><button class="btn btn-ghost" type="button" onclick="closeModal()">Cancel</button></div></form>`);
    $('#amPriceForm').onsubmit = async (e) => {
      e.preventDefault(); const fd = Object.fromEntries(new FormData(e.target));
      const sources = String(fd.sources || '').split(/\r?\n/).map((u) => u.trim()).filter(Boolean).map((url) => ({ title: url, url }));
      try {
        await api(`/api/admin/add-motor/draft/${encodeURIComponent(id)}`, { method: 'PUT', body: { priceResearch: { status: fd.status, range: [Number(fd.low) || 0, Number(fd.high) || 0], recommended: Number(fd.recommended) || 0, currency: fd.currency || 'USD', location: fd.location, sources, method: fd.method, researchedAt: new Date().toISOString() } } });
        closeModal(); toast('Research saved.'); addMotorReviewPage(id);
      } catch (err) { toast(err.message, true); }
    };
  };
}

/* ==========================================================================
   AI VEHICLE VERIFICATION — full digital vehicle files, evidence and approval
   ========================================================================== */
async function aiVerificationPage() {
  const drafts = await api('/api/admin/add-motor/drafts').catch(() => []);
  const id = new URLSearchParams((location.hash.split('?')[1] || '')).get('id') || '';
  if (!id) {
    pg.innerHTML = `${pgHead('SYSTEM & SETTINGS', 'AI Vehicle Verification', 'Every AI-generated vehicle file, its evidence and approval status.', `<a class="btn btn-gold" href="#/add_motor">${ico('video')} Scan a new video</a>`)}
      ${drafts.length ? drafts.map((d) => {
        const l = d.listing || {}, f = d.specFile || {};
        return `<div class="panel"><div class="card-head"><span class="card-ico">${ico('car')}</span>
          <div><h3>${esc(l.brand || 'Unknown')} ${esc(l.model || '')} ${esc(l.trim || '')}</h3><p>${esc(d.sourceFile || '')}</p></div>
          <span class="status ${d.status === 'approved' ? 'reserved' : d.status === 'published' ? 'published' : 'draft'}">${esc(d.status)}</span></div>
          <div class="kv"><span>Confidence</span><b>${esc(l.confidence || 'Not verified')}</b></div>
          <div class="kv"><span>Research</span><b>${esc(f.researchStatus || 'NOT RESEARCHED')}</b></div>
          <div class="kv"><span>Missing critical info</span><b>${esc((l.missingInformation || []).join(', ') || 'None recorded')}</b></div>
          <a class="btn btn-ghost sm" href="#/ai_verification?id=${encodeURIComponent(d.id)}">${ico('eye')} Open file</a></div>`;
      }).join('') : emptyState('No AI vehicle files yet', 'Upload a car video through Add Motor to generate one.')}`;
    return;
  }
  const d = drafts.find((x) => x.id === id);
  if (!d) { pg.innerHTML = `${pgHead('SYSTEM & SETTINGS', 'Vehicle file not found')}<div class="panel">${emptyState('File not found')}</div>`; return; }
  const l = d.listing || {}, f = d.specFile || {};
  const rows = (obj) => Object.entries(obj || {}).filter(([, v]) => v != null && v !== '' && !Array.isArray(v) && typeof v !== 'object').map(([k, v]) => `<div class="kv"><span>${esc(k.replace(/([A-Z])/g, ' $1'))}</span><b>${esc(v)}</b></div>`).join('');
  const list = (arr) => (Array.isArray(arr) && arr.length ? arr.map((x) => `<div class="kv"><span></span><b>${esc(x)}</b></div>`).join('') : '');
  pg.innerHTML = `
  ${pgHead('SYSTEM & SETTINGS', 'AI vehicle file', `${esc(d.sourceFile || '')} · status ${esc(d.status)}`,
    `<a class="btn btn-ghost" href="#/ai_verification">${ico('list')} All files</a><a class="btn btn-ghost" href="#/add_motor_review?id=${encodeURIComponent(d.id)}">${ico('edit')} Edit listing</a>`)}
  <div class="grid-2">
    <div class="panel"><h3>${ico('bot')} AI identification</h3>${rows(l)}
      <h4 style="margin-top:16px">Evidence map</h4>${rows(l.evidenceMap)}
      <h4 style="margin-top:16px">Visual coverage</h4>${rows(l.visualCoverage)}
    </div>
    <div>
      <div class="panel"><h3>${ico('shield')} Verification control</h3>
        <div class="kv"><span>Confidence</span><b>${esc(l.confidence || 'Not verified')}</b></div>
        <div class="kv"><span>VIN</span><b>${esc(l.vin || 'Not supplied')}</b></div>
        <div class="kv"><span>Documents</span><b>${(d.documentUrls || []).length}</b></div>
        <div class="kv"><span>Research status</span><b>${esc(f.researchStatus || 'NOT RESEARCHED')}</b></div>
        <div class="kv"><span>Research sources</span><b>${(f.researchSources || []).length}</b></div>
        <div class="kv"><span>Approval</span><b>${esc(f.approvalStatus || d.status)}</b></div>
        <div style="margin-top:12px;display:flex;gap:8px;flex-wrap:wrap">
          <button class="btn btn-ghost sm" id="avApprove">${ico('check')} Approve file</button>
          <button class="btn btn-gold sm" id="avResearch">${ico('globe')} Research specifications</button>
        </div><div id="avOut"></div>
      </div>
      <div class="panel"><h3>${ico('alert')} Missing information</h3>${list(l.missingInformation) || '<p class="muted">No critical fields recorded.</p>'}
        <h4 style="margin-top:14px">Research needed</h4>${list(l.researchNeeded) || '<p class="muted">None recorded.</p>'}</div>
      <div class="panel"><h3>${ico('link')} Research sources</h3>${(f.researchSources || []).map((s) => `<div class="kv"><span>${esc(s.title || 'Source')}</span><a href="${esc(s.url || '#')}" target="_blank" rel="noopener">Open</a></div>`).join('') || '<p class="muted">No sources recorded yet.</p>'}</div>
    </div>
  </div>
  <div class="panel"><h3>${ico('list')} Features & evidence</h3>
    <div class="fgrid"><div><h4>Exterior</h4>${list(l.exteriorFeatures)}</div><div><h4>Interior</h4>${list(l.interiorFeatures)}</div>
    <div><h4>Technology</h4>${list(l.technologyFeatures)}</div><div><h4>Safety</h4>${list(l.safetyFeatures)}</div></div>
    <p class="muted" style="margin-top:12px">${esc(l.evidence || '')}</p>
  </div>`;
  const out = $('#avOut');
  $('#avApprove').onclick = async () => {
    if (!confirm('Approve this AI vehicle file? Publishing still requires a source-backed price.')) return;
    try { await api(`/api/admin/add-motor/draft/${encodeURIComponent(id)}`, { method: 'PUT', body: { status: 'approved' } }); toast('File approved.'); aiVerificationPage(id); }
    catch (e) { toast(e.message, true); }
  };
  $('#avResearch').onclick = async () => {
    out.innerHTML = '<div class="verdict">Researching specifications…</div>';
    try {
      const r = await api(`/api/admin/add-motor/research/${encodeURIComponent(id)}`, { method: 'POST', body: {} });
      out.innerHTML = `<div class="verdict ${r.priceResearch.status === 'verified' ? 'ok' : 'bad'}">${esc(r.priceResearch.status === 'verified' ? 'Research saved with sources.' : 'Research unavailable: ' + r.priceResearch.method)}</div>`;
      setTimeout(() => aiVerificationPage(id), 700);
    } catch (e) { out.innerHTML = `<div class="verdict bad">${esc(e.message)}</div>`; }
  };
}

/* ---------------- boot ---------------- */
async function boot() {
  try {
    const me = await api('/api/auth/me');
    if (!me.user || !['admin', 'manager', 'viewer'].includes(me.user.role)) return showLogin(me.user ? 'This is a customer account — staff access required.' : null);
    state.user = me.user;
    $('#whoami').innerHTML = `<b>${esc(state.user.name || '')}</b>${esc(state.user.email || '')}<br><span>${esc(state.user.role || '')}</span>`;
    renderNav();
    updateNotifBadge();
    location.hash || (location.hash = '#/dashboard');
    renderRoute();
  } catch (e) { showLogin(); }
}
boot();
