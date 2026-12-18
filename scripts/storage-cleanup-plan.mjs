/* READ-ONLY cleanup plan. Cross-checks Supabase Storage objects against DB
   references (media, vehicle_frames, banners) and YouTube publications.
   Prints totals only; deletes/updates nothing, prints no keys. */
import fs from 'node:fs';

const env = {};
for (const l of fs.readFileSync('.env.local', 'utf8').split(/\r?\n/)) {
  const m = l.match(/^([A-Z0-9_]+)=(.*)$/); if (m) env[m[1]] = m[2].trim();
}
const BASE = env.SUPABASE_URL.replace(/\/$/, '');
const H = { apikey: env.SUPABASE_SERVICE_KEY, Authorization: 'Bearer ' + env.SUPABASE_SERVICE_KEY, 'Content-Type': 'application/json' };
const fmt = (n) => n >= 1e9 ? (n/1e9).toFixed(2)+' GB' : n >= 1e6 ? (n/1e6).toFixed(1)+' MB' : n >= 1e3 ? (n/1e3).toFixed(1)+' KB' : n+' B';

async function restAll(path) {
  const out = []; let offset = 0;
  for (;;) {
    const sep = path.includes('?') ? '&' : '?';
    const r = await fetch(`${BASE}/rest/v1/${path}${sep}limit=1000&offset=${offset}`, { headers: H });
    if (!r.ok) { console.error('REST failed', path, r.status); break; }
    const rows = await r.json(); out.push(...rows);
    if (rows.length < 1000) break; offset += 1000;
  }
  return out;
}

// --- storage objects in vehicle-media ---
const files = new Map(); // path -> size
const queue = [''];
while (queue.length) {
  const prefix = queue.shift();
  for (let offset = 0; ; offset += 100) {
    const r = await fetch(`${BASE}/storage/v1/object/list/vehicle-media`, {
      method: 'POST', headers: H,
      body: JSON.stringify({ prefix, limit: 100, offset, sortBy: { column: 'name', order: 'asc' } }),
    });
    if (!r.ok) { console.error('list failed', prefix, r.status); break; }
    const rows = await r.json(); if (!rows.length) break;
    for (const o of rows) {
      const full = prefix ? prefix + '/' + o.name : o.name;
      if (o.id === null) { queue.push(full); continue; }
      files.set(full, Number(o.metadata?.size ?? 0));
    }
    if (rows.length < 100) break;
  }
}
console.log('vehicle-media files:', files.size, fmt([...files.values()].reduce((a,b)=>a+b,0)));

// --- DB references ---
const media = await restAll('media?select=id,vehicle_id,type,url,thumb_url,caption,position,is_video_cover');
const frames = await restAll('vehicle_frames?select=vehicle_id,url').catch(() => []);
const banners = await restAll('banners?select=image,video_url').catch(() => []);
const pubs = await restAll("youtube_publications?status=eq.published&select=vehicle_id,video_media_id,youtube_url");
console.log(`media rows: ${media.length} | frames rows: ${frames.length} | banners: ${banners.length} | published YT: ${pubs.length}`);
const ytByVehicle = new Map(pubs.filter(p => p.youtube_url).map(p => [p.vehicle_id, p]));

function pathOf(url) {
  const m = String(url || '').match(/\/storage\/v1\/object\/(?:public\/)?[^/]+\/(.+)$/);
  if (!m) return null;
  let p = m[1].split('?')[0];
  try { p = decodeURIComponent(p); } catch {}
  return p;
}
const ref = new Map(); // path -> {mediaId, vehicleId, kind}
for (const m of media) {
  for (const [kind, u] of [['media', m.url], ['thumb', m.thumb_url]]) {
    const p = pathOf(u); if (p && !ref.has(p)) ref.set(p, { mediaId: m.id, vehicleId: m.vehicle_id, kind, type: m.type });
  }
}
for (const f of frames) { const p = pathOf(f.url); if (p && !ref.has(p)) ref.set(p, { vehicleId: f.vehicle_id, kind: 'frame' }); }
for (const b of banners) {
  for (const u of [b.image, b.video_url]) { const p = pathOf(u); if (p && !ref.has(p)) ref.set(p, { kind: 'banner' }); }
}

const groups = {
  ytVideo: [],       // video file of a YouTube-published vehicle (delete after URL switch)
  keepReferenced: [],// referenced, not YT-video
  unreferenced: [],  // safe delete (no DB row points at it)
  missingInStorage: 0,
};
for (const m of media) {
  for (const u of [m.url, m.thumb_url]) {
    const p = pathOf(u); if (p && !files.has(p)) groups.missingInStorage++;
  }
}
for (const [path, size] of files) {
  const r = ref.get(path);
  if (!r) groups.unreferenced.push([path, size]);
  else if (r.type === 'video' && r.kind === 'media' && ytByVehicle.has(r.vehicleId)) groups.ytVideo.push([path, size, r]);
  else groups.keepReferenced.push([path, size, r]);
}
const sum = (a) => a.reduce((s,x)=>s+x[1],0);
console.log(`\nYT-published vehicle video files: ${groups.ytVideo.length} files, ${fmt(sum(groups.ytVideo))}`);
console.log(`Referenced files to KEEP (copy to R2): ${groups.keepReferenced.length} files, ${fmt(sum(groups.keepReferenced))}`);
console.log(`UNREFERENCED files (safe delete, no copy): ${groups.unreferenced.length} files, ${fmt(sum(groups.unreferenced))}`);
console.log(`Media URLs pointing at missing files: ${groups.missingInStorage}`);
console.log(`After deleting YT + unreferenced: vehicle-media would be ${fmt(sum(groups.keepReferenced))} (Supabase free limit 1 GB)`);

const byPrefix = (arr) => {
  const m = new Map();
  for (const [p,s] of arr) { const k = p.split('/')[0]; const v = m.get(k)||{n:0,b:0}; v.n++; v.b+=s; m.set(k,v); }
  return [...m.entries()].sort((a,b)=>b[1].b-a[1].b).map(([k,v])=>`  ${k}/ ${v.n} files ${fmt(v.b)}`).join('\n');
};
console.log('\nUNREFERENCED by prefix:\n' + byPrefix(groups.unreferenced));
console.log('\nYT-video by prefix:\n' + byPrefix(groups.ytVideo));
console.log('\nLargest UNREFERENCED:');
for (const [p,s] of groups.unreferenced.sort((a,b)=>b[1]-a[1]).slice(0,20)) console.log(`  ${fmt(s).padStart(9)} ${p}`);
console.log('\nYT-published vehicles:');
for (const p of pubs) console.log(`  vehicle ${p.vehicle_id} media ${p.video_media_id} ${p.youtube_url}`);
console.log('\nKEEP by prefix (top):\n' + byPrefix(groups.keepReferenced).split('\n').slice(0,12).join('\n'));
