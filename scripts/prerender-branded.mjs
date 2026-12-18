/* Pre-render branded copies for vehicles that do not have one yet.
   Runs on this PC (needs the branding agent on :8787), stores each result as a
   media row with the `branded2-from-<srcId>|format|WxH` caption, so YouTube
   publishing reuses it later with the PC off. Resumable: re-run any time. */
import fs from 'node:fs';

const env = {};
for (const l of fs.readFileSync('C:/DMmotorgroup.com/.env.local', 'utf8').split(/\r?\n/)) {
  const m = l.match(/^([A-Z0-9_]+)=(.*)$/); if (m) env[m[1]] = m[2].trim();
}
const SB = env.SUPABASE_URL;
const H = { apikey: env.SUPABASE_SERVICE_KEY, Authorization: `Bearer ${env.SUPABASE_SERVICE_KEY}`, 'Content-Type': 'application/json' };
const AGENT = process.env.AGENT_URL || 'http://127.0.0.1:8787';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const secretRows = await fetch(`${SB}/rest/v1/ai_secrets?select=value&key=eq.branding_agent_secret`, { headers: H }).then((r) => r.json());
const SECRET = secretRows[0]?.value;
if (!SECRET) throw new Error('branding_agent_secret missing');
const setRows = await fetch(`${SB}/rest/v1/settings?select=key,value&key=eq.youtube_branding`, { headers: H }).then((r) => r.json());
let bs = { enabled: true, slogan: 'Luxury Cars. Exceptional Choices.', cta: 'Discover Your Next Vehicle at DM Motor Group.', introSeconds: 3, outroSeconds: 3.5, watermark: true };
try { if (setRows[0]) bs = { ...bs, ...JSON.parse(setRows[0].value || '{}') }; } catch {}
const AG = async (path, body) => {
  const r = await fetch(AGENT + path, { method: body ? 'POST' : 'GET', headers: { 'x-branding-secret': SECRET, 'content-type': 'application/json' }, body: body ? JSON.stringify(body) : undefined });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(`${path} HTTP ${r.status} ${JSON.stringify(j).slice(0, 200)}`);
  return j;
};
const health = await AG('/health').catch(() => null);
if (!health) throw new Error('branding agent not reachable on ' + AGENT);
console.log('agent health:', JSON.stringify(health));

const media = []; const vehicles = [];
for (let off = 0; ; off += 1000) {
  const rows = await fetch(`${SB}/rest/v1/media?select=id,vehicle_id,type,url,caption,thumb_url,position&type=eq.video&order=id.asc&limit=1000&offset=${off}`, { headers: H }).then((r) => r.json());
  media.push(...rows); if (rows.length < 1000) break;
}
for (let off = 0; ; off += 1000) {
  const rows = await fetch(`${SB}/rest/v1/vehicles?select=id,slug,brand,model,year,price,currency,location&limit=1000&offset=${off}`, { headers: H }).then((r) => r.json());
  vehicles.push(...rows); if (rows.length < 1000) break;
}
const vehById = new Map(vehicles.map((v) => [v.id, v]));
const byVeh = new Map();
for (const m of media) { if (!byVeh.has(m.vehicle_id)) byVeh.set(m.vehicle_id, { src: [], branded: [] }); const g = byVeh.get(m.vehicle_id); (/^branded\d*-from-/.test(String(m.caption || '')) ? g.branded : g.src).push(m); }

let done = 0, failed = 0, skipped = 0;
for (const [vehId, g] of byVeh) {
  if (g.branded.length || !g.src.length) { skipped++; continue; }
  const v = vehById.get(vehId); if (!v) { skipped++; continue; }
  const src = g.src[0];
  const posRows = await fetch(`${SB}/rest/v1/media?select=position&vehicle_id=eq.${vehId}&order=position.desc&limit=1`, { headers: H }).then((r) => r.json());
  try {
    const started = await AG('/brand', {
      sourceUrl: src.url, vehicleId: vehId, slug: v.slug,
      vehicleLabel: [v.brand, v.model, v.year].filter(Boolean).join(' '),
      vehicle: { brand: v.brand || '', model: v.model || '', year: v.year || '', price: Number(v.price) || 0, currency: v.currency || 'USD', location: v.location || '' },
      brand: { slogan: bs.slogan, cta: bs.cta, introSeconds: bs.introSeconds, outroSeconds: bs.outroSeconds, watermark: bs.watermark !== false },
    });
    let last = null;
    for (let i = 0; i < 120; i++) {
      await sleep(15000);
      last = await AG(`/jobs/${encodeURIComponent(started.jobId)}`);
      if (last.status === 'done' || last.status === 'failed') break;
    }
    if (!last || last.status !== 'done') throw new Error('render did not finish: ' + JSON.stringify(last).slice(0, 200));
    const res = last.result || {};
    if (!res.url) throw new Error('no result url');
    const ins = await fetch(`${SB}/rest/v1/media`, {
      method: 'POST', headers: { ...H, Prefer: 'return=representation' },
      body: JSON.stringify({ vehicle_id: vehId, type: 'video', url: res.url, thumb_url: src.thumb_url || '', caption: `branded2-from-${src.id}|${res.format || 'standard'}|${res.width || 0}x${res.height || 0}`.slice(0, 300), category: 'video', position: posRows[0] ? Number(posRows[0].position || 0) + 1 : 900 }),
    });
    if (!ins.ok) throw new Error('media insert ' + ins.status + ' ' + (await ins.text()).slice(0, 150));
    done++;
    console.log(`[${done + failed}] vehicle ${vehId} (${v.brand} ${v.model}) rendered ${res.format} ${res.width}x${res.height}`);
  } catch (e) {
    failed++;
    console.log(`vehicle ${vehId} FAILED: ${String(e.message).slice(0, 250)}`);
  }
}
console.log(`DONE. rendered: ${done}, failed: ${failed}, skipped (already branded / no video): ${skipped}`);
