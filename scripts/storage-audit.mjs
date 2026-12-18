/* Read-only Supabase Storage audit. Uses local .env.local only; never prints keys.
   Lists buckets, totals per bucket/prefix, and largest files. Deletes nothing. */
import fs from 'node:fs';

const env = {};
for (const l of fs.readFileSync('.env.local', 'utf8').split(/\r?\n/)) {
  const m = l.match(/^([A-Z0-9_]+)=(.*)$/); if (m) env[m[1]] = m[2].trim();
}
if (!env.SUPABASE_URL || !env.SUPABASE_SERVICE_KEY) { console.error('Missing SUPABASE_URL or SUPABASE_SERVICE_KEY in .env.local'); process.exit(1); }
const BASE = env.SUPABASE_URL.replace(/\/$/, '');
const H = { apikey: env.SUPABASE_SERVICE_KEY, Authorization: 'Bearer ' + env.SUPABASE_SERVICE_KEY, 'Content-Type': 'application/json' };
const fmt = (n) => n >= 1e9 ? (n/1e9).toFixed(2)+' GB' : n >= 1e6 ? (n/1e6).toFixed(1)+' MB' : n >= 1e3 ? (n/1e3).toFixed(1)+' KB' : n+' B';

const br = await fetch(BASE + '/storage/v1/bucket', { headers: H });
if (!br.ok) {
  console.error('Bucket list failed:', br.status, (await br.text()).slice(0,300));
  const rr = await fetch(BASE + '/rest/v1/media?select=id&limit=1', { headers: H }).catch(e => null);
  console.log('REST probe /rest/v1/media:', rr ? rr.status : 'network error');
  process.exit(1);
}
const buckets = await br.json();
console.log('Buckets:', buckets.map(b => `${b.name} (public=${b.public})`).join(', ') || 'none');

const allFiles = [];
for (const bucket of buckets) {
  const files = []; const prefixes = new Map();
  const queue = ['']; let seen = 0;
  while (queue.length && seen < 50000) {
    const prefix = queue.shift();
    for (let offset = 0; ; offset += 100) {
      const r = await fetch(`${BASE}/storage/v1/object/list/${encodeURIComponent(bucket.name)}`, {
        method: 'POST', headers: H,
        body: JSON.stringify({ prefix, limit: 100, offset, sortBy: { column: 'name', order: 'asc' } }),
      });
      if (!r.ok) { console.error(`List failed ${bucket.name}/${prefix}:`, r.status, (await r.text()).slice(0,200)); break; }
      const rows = await r.json();
      if (!rows.length) break;
      for (const o of rows) {
        seen++;
        const full = prefix ? prefix + '/' + o.name : o.name;
        if (o.id === null) { queue.push(full); continue; } // folder placeholder
        const size = Number(o.metadata?.size ?? 0);
        files.push({ bucket: bucket.name, name: full, size, created_at: o.created_at });
        const top = full.split('/')[0];
        const p = prefixes.get(top) || { files: 0, bytes: 0 }; p.files++; p.bytes += size; prefixes.set(top, p);
      }
      if (rows.length < 100) break;
    }
  }
  const total = files.reduce((s,f)=>s+f.size,0);
  console.log(`\n== ${bucket.name}: ${files.length} files, ${fmt(total)}`);
  for (const [k,v] of [...prefixes.entries()].sort((a,b)=>b[1].bytes-a[1].bytes))
    console.log(`   ${k}/  ${v.files} files  ${fmt(v.bytes)}`);
  allFiles.push(...files);
}
allFiles.sort((a,b)=>b.size-a.size);
console.log(`\nTOTAL: ${allFiles.length} files, ${fmt(allFiles.reduce((s,f)=>s+f.size,0))}`);
console.log('\nLargest 30 files:');
for (const f of allFiles.slice(0,30)) console.log(`  ${fmt(f.size).padStart(9)}  ${f.bucket}/${f.name}  ${f.created_at||''}`);
