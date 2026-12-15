/* =============================================================================
 * DM Motor Group — automatic video branding engine (shared spec).
 *
 * Every YouTube publication is branded BEFORE upload:
 *   [premium intro card: logo + slogan] + [vehicle video with subtle
 *   top-right logo watermark + website text] + [outro card: logo +
 *   slogan + call to action].
 * Cloudflare Workers cannot transcode video, so the actual render runs on
 * branding-agent/agent.mjs (any machine with ffmpeg). This module holds the
 * brand settings (stored as JSON in the settings table — no schema change),
 * format detection (Shorts vs standard), an MP4 metadata probe used by the
 * worker, and the ffmpeg filtergraph builder the agent executes.
 * ========================================================================== */
import L from './api-lib.js';
const rest = L.rest;

export const BRAND = {
  name: 'DM Motor Group',
  slogan: 'Luxury Cars. Exceptional Choices.',
  cta: 'Discover Your Next Vehicle at DM Motor Group.',
  openingAd: 'VISIT DMMOTORGROUP.COM',
  promo: 'Looking for your dream car? Search Google for DMMotorGroup.com, visit our website, explore our available vehicles and find the right car for you!',
  /* outro-card rendering of the promo sentence (two centred lines) */
  promoLines: [
    'LOOKING TO BUY A VEHICLE?',
    'SEARCH DM MOTOR GROUP ON GOOGLE',
    'OR VISIT DMMOTORGROUP.COM',
  ],
  /* big call-to-action shown large on intro + outro cards */
  bigPromo: 'Search DM Motor Group on Google, visit dmmotorgroup.com, and buy your car today!',
  bigPromoLines: [
    'SEARCH DM MOTOR GROUP ON GOOGLE',
    'OR VISIT DMMOTORGROUP.COM',
  ],
  /* full promotional block (description/first comment; video cards use the
   * emoji-free lines below — video fonts cannot render colour emoji) */
  promoBlock: [
    '🚘 LOOKING TO BUY A VEHICLE?',
    '',
    'SEARCH DM MOTOR GROUP ON GOOGLE',
    'OR VISIT 👇',
    '',
    '🌐  dmmotorgroup.com',
    '',
    'CARS • SUVs • LUXURY VEHICLES • SPORTS CARS • PICKUP TRUCKS • VANS • COMMERCIAL VEHICLES',
    '',
    'DM MOTOR GROUP',
    'YOUR NEXT VEHICLE STARTS HERE!',
  ].join('\n'),
  /* card copy (intro/outro) — big, bold, readable on a phone screen */
  cardLines: {
    introHead: 'LOOKING TO BUY A VEHICLE?',
    introSearch: 'SEARCH DM MOTOR GROUP ON GOOGLE',
    introOrVisit: 'OR VISIT',
    outroDest1: 'CARS • SUVs • LUXURY VEHICLES',
    outroDest2: 'SPORTS CARS • PICKUP TRUCKS',
    outroDest3: 'VANS • COMMERCIAL VEHICLES',
    outroFinal: 'DM MOTOR GROUP – YOUR NEXT VEHICLE STARTS HERE!',
  },
  categoriesLines: [
    'CARS • SUVs • LUXURY VEHICLES',
    'SPORTS CARS • PICKUP TRUCKS',
    'VANS • COMMERCIAL VEHICLES',
  ],
  /* PERMANENT promotional panel drawn on the vehicle footage for the
   * WHOLE video (fade in once at the start, stay on screen, fade out only
   * at the very end into the outro card) — see buildFilterGraph.
   * Emoji-free for video fonts. Font sizes are fractions of the canvas
   * width and are auto-fitted per line so nothing overflows the frame. */
  /* sp = extra breathing space after the line (x its font size) so the
   * lines never crowd together — easy to read and to copy the search text.
   * Layout exactly as the dealership writes it: search block, visit block,
   * categories, then the repeated search block ending on the website. */
  permanentLines: [
    { text: 'LOOKING TO BUY A VEHICLE?', fsW: 0.056, color: 'white', head: true, bold: true, sp: 0.35 },
    { text: 'Search', fsW: 0.046, color: 'white', head: false, bold: true, sp: 0.15 },
    { text: 'dmmotorgroup.com', fsW: 0.072, color: '0xE3B341', head: false, bold: true, sp: 0.15 },
    { text: 'on Google', fsW: 0.046, color: 'white', head: false, bold: true, sp: 0.35 },
    { text: 'or visit:', fsW: 0.042, color: 'white@0.92', head: false, bold: true, sp: 0.3 },
    { text: 'https://dmmotorgroup.com', fsW: 0.058, color: '0xE3B341', head: false, bold: true, sp: 0.15 },
    { text: 'On Google', fsW: 0.046, color: 'white', head: false, bold: true, sp: 0.35 },
    { text: 'Car • SUVs • Luxury Vehicles', fsW: 0.044, color: 'white@0.96', head: false, bold: true, sp: 0.12 },
    { text: 'Sports Cars • Pickup Trucks', fsW: 0.044, color: 'white@0.96', head: false, bold: true, sp: 0.12 },
    { text: 'Power Bike • Bicycle', fsW: 0.044, color: 'white@0.96', head: false, bold: true, sp: 0.35 },
    { text: 'Search on Google', fsW: 0.046, color: 'white', head: false, bold: true, sp: 0.2 },
    { text: 'https://dmmotorgroup.com', fsW: 0.058, color: '0xE3B341', head: false, bold: true, sp: 0.15 },
    { text: 'On Google', fsW: 0.046, color: 'white', head: false, bold: true, sp: 0.25 },
    { text: 'Or', fsW: 0.04, color: 'white', head: false, bold: true, sp: 0.15 },
    { text: 'dmmotorgroup.com', fsW: 0.072, color: '0xE3B341', head: false, bold: true, sp: 0.3 },
    { text: 'DM MOTOR GROUP', fsW: 0.06, color: '0xC5A253', head: true, bold: true, sp: 0 },
  ],
  site: 'https://dmmotorgroup.com',
  siteText: 'dmmotorgroup.com',
  logoPath: '/assets/dm-motor-group-logo-1024.png',
  transparentLogoPath: '/assets/dm-motor-group-logo-transparent.png',
};

export const BRANDING_SETTINGS_KEY = 'youtube_branding';
export const BRANDING_DEFAULTS = {
  enabled: true,
  slogan: BRAND.slogan,
  cta: BRAND.cta,
  introSeconds: 3,
  outroSeconds: 3.5,
  watermark: true,
};

const clampNum = (v, lo, hi, def) => {
  const n = Number(v);
  return Number.isFinite(n) ? Math.min(hi, Math.max(lo, n)) : def;
};
const cleanText = (v, def, max = 120) => {
  const s = String(v == null ? '' : v).replace(/\s+/g, ' ').trim().slice(0, max);
  return s || def;
};

export async function getBrandingSettings(env) {
  const rows = await rest.get(env, 'settings', { key: `eq.${BRANDING_SETTINGS_KEY}`, select: 'value' }).catch(() => []);
  let saved = {};
  try { saved = rows && rows[0] ? JSON.parse(rows[0].value || '{}') : {}; } catch { saved = {}; }
  return {
    enabled: saved.enabled !== false,
    slogan: cleanText(saved.slogan, BRAND.slogan),
    cta: cleanText(saved.cta, BRAND.cta),
    introSeconds: clampNum(saved.introSeconds, 0, 6, BRANDING_DEFAULTS.introSeconds),
    outroSeconds: clampNum(saved.outroSeconds, 0, 6, BRANDING_DEFAULTS.outroSeconds),
    watermark: saved.watermark !== false,
  };
}

export async function saveBrandingSettings(env, patch = {}) {
  const cur = await getBrandingSettings(env);
  const out = { ...cur };
  if (patch.enabled !== undefined) out.enabled = !!patch.enabled;
  if (patch.slogan !== undefined) out.slogan = cleanText(patch.slogan, BRAND.slogan);
  if (patch.cta !== undefined) out.cta = cleanText(patch.cta, BRAND.cta);
  if (patch.watermark !== undefined) out.watermark = !!patch.watermark;
  if (patch.introSeconds !== undefined) out.introSeconds = clampNum(patch.introSeconds, 0, 6, cur.introSeconds);
  if (patch.outroSeconds !== undefined) out.outroSeconds = clampNum(patch.outroSeconds, 0, 6, cur.outroSeconds);
  out.updated_at = new Date().toISOString();
  await rest.rpc(env, 'set_settings', { p: { [BRANDING_SETTINGS_KEY]: JSON.stringify(out).slice(0, 20000) } });
  return out;
}

/* ---------------- format detection (Shorts vs standard) ----------------
 * Shorts canvas when the source is portrait/square (YouTube treats those
 * as Shorts-eligible up to 3 minutes); landscape is always standard.
 * A short landscape clip still gets the standard 16:9 treatment with the
 * branded intro/outro — never upscaled/cropped into a fake vertical. */
export function detectFormat({ width = 0, height = 0, durationSec = 0 } = {}) {
  const w = Math.round(Number(width) || 0);
  const h = Math.round(Number(height) || 0);
  const dur = Number(durationSec) || 0;
  const verticalish = w > 0 && h >= w;
  const isShorts = verticalish && (dur === 0 || dur <= 180);
  if (verticalish) {
    return { format: 'shorts', isShorts, canvasW: 1080, canvasH: 1920, sourceW: w, sourceH: h, durationSec: dur };
  }
  return { format: 'standard', isShorts: false, canvasW: 1920, canvasH: 1080, sourceW: w, sourceH: h, durationSec: dur };
}

/* ---------------- MP4 metadata probe (worker-side, no transcode) ----------------
 * Parses mvhd (duration/timescale) and tkhd (track width/height) boxes from
 * the head/tail of the file. Best-effort: returns nulls when unknown — the
 * renderer agent refines the format with ffprobe before rendering. */
function findBox(bytes, type) {
  const needle = [type.charCodeAt(0), type.charCodeAt(1), type.charCodeAt(2), type.charCodeAt(3)];
  const u32 = (o) => ((bytes[o] << 24) | (bytes[o + 1] << 16) | (bytes[o + 2] << 8) | bytes[o + 3]) >>> 0;
  const hits = [];
  outer: for (let i = 0; i + 8 <= bytes.length; i++) {
    if (bytes[i] !== needle[0] || bytes[i + 1] !== needle[1] || bytes[i + 2] !== needle[2] || bytes[i + 3] !== needle[3]) continue;
    const size = u32(i - 4);
    if (size < 8 || size > 1048576 || i - 4 + size > bytes.length + 8) continue;
    hits.push({ start: i - 4, size });
  }
  return hits;
}
export function parseMp4Meta(input) {
  const bytes = input instanceof Uint8Array ? input : new Uint8Array(input || []);
  const out = { width: 0, height: 0, durationSec: 0 };
  const u32 = (o) => ((bytes[o] << 24) | (bytes[o + 1] << 16) | (bytes[o + 2] << 8) | bytes[o + 3]) >>> 0;
  for (const b of findBox(bytes, 'mvhd')) {
    const ver = bytes[b.start + 8];
    if (ver === 1) {
      const timescale = u32(b.start + 28);
      const durHi = u32(b.start + 32), durLo = u32(b.start + 36);
      if (timescale > 0) out.durationSec = ((durHi * 4294967296) + durLo) / timescale;
    } else {
      const timescale = u32(b.start + 20);
      const duration = u32(b.start + 24);
      if (timescale > 0 && duration > 0) out.durationSec = duration / timescale;
    }
    if (out.durationSec > 0) break;
  }
  for (const b of findBox(bytes, 'tkhd')) {
    if (b.start + b.size > bytes.length) continue;
    const w = u32(b.start + b.size - 8) >> 16;
    const h = u32(b.start + b.size - 4) >> 16;
    if (w > 0 && h > 0 && w <= 7680 && h <= 7680) { out.width = w; out.height = h; break; }
  }
  if (!out.width && !out.height && !out.durationSec) return null;
  return out;
}

export async function probeVideoUrl(url) {
  try {
    const head = await fetch(url, { method: 'HEAD' });
    const total = +(head.headers.get('content-length') || 0);
    const parts = [];
    const firstEnd = Math.min(total || 2097152, 2097152);
    const r1 = await fetch(url, { headers: { Range: `bytes=0-${firstEnd - 1}` } });
    parts.push(new Uint8Array(await r1.arrayBuffer()));
    if (total > 4194304) {
      const r2 = await fetch(url, { headers: { Range: `bytes=${total - 2097152}-${total - 1}` } });
      parts.push(new Uint8Array(await r2.arrayBuffer()));
    }
    const size = parts.reduce((a, p) => a + p.length, 0);
    const all = new Uint8Array(size);
    let off = 0;
    for (const p of parts) { all.set(p, off); off += p.length; }
    const meta = parseMp4Meta(all);
    return { ...(meta || { width: 0, height: 0, durationSec: 0 }), sizeBytes: total || size };
  } catch {
    return { width: 0, height: 0, durationSec: 0, sizeBytes: 0 };
  }
}

/* ---------------- ffmpeg filtergraph (executed by the agent) ---------------- */
const escDraw = (s) => String(s || '')
  .replace(/\\/g, '\\\\')
  .replace(/'/g, "\\'")
  .replace(/:/g, '\\:')
  .replace(/%/g, '%%')
  .replace(/[\r\n]+/g, ' ')
  .trim();

/**
 * Build the filter_complex for: intro card + watermarked main + outro card.
 * Inputs: 0 = source video, 1 = transparent logo PNG (looped image).
 * `mainDuration` (seconds, 0 = unknown) and `hasAudio` come from ffprobe.
 */
export function buildFilterGraph({
  canvasW = 1920, canvasH = 1080, fps = 30,
  introSeconds = 2.5, outroSeconds = 3,
  mainDuration = 0, hasAudio = true, watermark = true,
  slogan = BRAND.slogan, cta = BRAND.cta, siteText = BRAND.siteText,
  fontFile = '', headingFontFile = '', headingBoldFontFile = '', bodyBoldFontFile = '',
  vehicle = null,
} = {}) {
  const W = Math.round(canvasW), H = Math.round(canvasH);
  const intro = Math.max(0, Number(introSeconds) || 0);
  const outro = Math.max(0, Number(outroSeconds) || 0);
  const dur = Number(mainDuration) || 0;
  /* Windows drive letters (C:/...) must escape the colon or ffmpeg's
   * filter parser treats it as an option separator. */
  const escFont = (p) => String(p).replace(/\\/g, '/').replace(/:/g, '\\:').replace(/'/g, "\\'");
  const fontOpt = fontFile ? `fontfile=${escFont(fontFile)}:` : '';
  const headFontOpt = headingFontFile ? `fontfile=${escFont(headingFontFile)}:` : fontOpt;
  const bodyBoldOpt = bodyBoldFontFile ? `fontfile=${escFont(bodyBoldFontFile)}:` : fontOpt;
  const headBoldOpt = headingBoldFontFile ? `fontfile=${escFont(headingBoldFontFile)}:` : headFontOpt;
  const fontFor = (head, bold) => head ? (bold ? headBoldOpt : headFontOpt) : (bold ? bodyBoldOpt : fontOpt);
  const isShorts = H > W;
  const logoBigW = Math.round(Math.min(W * 0.36, H * 0.3));
  const wmW = Math.round(W * 0.11);
  const margin = Math.round(W * 0.013);

  /* Auto-fit: never let a line overflow the frame (bold serif glyphs avg
   * ~0.70 of the font size; keep text within ~88% of the width with the
   * place box inside ~91% — verified against rendered frames). */
  const fitFs = (text, targetFsW) =>
    Math.max(13, Math.round(W * Math.min(targetFsW, 1.28 / Math.max(1, String(text).length))));

  /* One centred drawtext at an absolute Y. win=[start,end] adds a gentle
   * 0.55s fade-in/out inside the window and disables the line outside it. */
  const drawAt = (text, { fs, color, head = false, bold = false, y, win = null, boxAlpha = 0 }) => {
    let s = `drawtext=${fontFor(head, bold)}text='${escDraw(text)}':fontsize=${fs}:fontcolor=${color}:x=(w-text_w)/2:y=${Math.round(y)}`;
    if (win) {
      const [a, b] = win; const f = 0.55;
      s += `:enable='between(t,${a.toFixed(2)},${b.toFixed(2)})':alpha='max(0,min(1,min((t-${a.toFixed(2)})/${f},(${b.toFixed(2)}-t)/${f})))'`;
    }
    if (boxAlpha > 0) s += `:box=1:boxcolor=black@${boxAlpha}:boxborderw=${Math.max(8, Math.round(W * 0.012))}`;
    return s;
  };

  /* A centred block of card lines starting at y0, uniformly shrunk if its
   * height would run past the safe bottom margin. */
  const cardBlock = (lines, y0) => {
    const items = lines.map((l) => ({ ...l, fs: fitFs(l.text, l.fsW) }));
    const total = items.reduce((s0, l) => s0 + l.fs * 1.45, 0);
    const avail = Math.max(50, Math.round(H * 0.96) - y0);
    const scale = total > avail ? avail / total : 1;
    let y = y0; const draws = [];
    for (const l of items) {
      const fs = Math.max(13, Math.round(l.fs * scale));
      draws.push(drawAt(l.text, { fs, color: l.color, head: l.head, bold: l.bold, y }));
      y += fs * 1.45;
    }
    return draws.join(',');
  };

  const fadeSeg = (segDur, tag) => {
    const parts = [`fade=t=in:st=0:d=0.4`];
    if (segDur > 0.9) parts.push(`fade=t=out:st=${Math.max(0, segDur - 0.4).toFixed(3)}:d=0.4`);
    return `${tag},${parts.join(',')}`;
  };

  const chains = [];
  /* logo split: one copy per consumer that is actually enabled */
  const logoUses = [];
  if (watermark) logoUses.push('[lgW]');
  if (intro > 0) logoUses.push('[lgI]');
  if (outro > 0) logoUses.push('[lgO]');
  if (logoUses.length === 1) chains.push(`[1:v]null${logoUses[0]}`);
  else if (logoUses.length > 1) chains.push(`[1:v]split=${logoUses.length}${logoUses.join('')}`);
  if (watermark) {
    /* the logo input is looped/infinite: trim each copy to its segment
     * length or the overlay (framesync) never reaches EOF */
    const trimWm = dur > 0 ? `,trim=end=${dur.toFixed(3)},setpts=PTS-STARTPTS` : '';
    chains.push(`[lgW]scale=${wmW}:-1:flags=lanczos,format=rgba,colorchannelmixer=aa=0.85${trimWm}[wm]`);
  }

  /* ---- intro card: logo on top, then the big message block ---- */
  if (intro > 0) {
    chains.push(`color=c=0x0A0B0D:s=${W}x${H}:r=${fps}:d=${intro}[bgI]`);
    chains.push(`[lgI]scale=${logoBigW}:-1:flags=lanczos,format=rgba,trim=end=${intro.toFixed(3)},setpts=PTS-STARTPTS[lgIs]`);
    const introLines = [
      { text: BRAND.cardLines.introHead, fsW: 0.058, color: 'white', head: true, bold: true },
      { text: BRAND.cardLines.introSearch, fsW: 0.046, color: 'white', head: false, bold: true },
      { text: BRAND.cardLines.introOrVisit, fsW: 0.038, color: 'white@0.92', head: false, bold: true },
      { text: siteText, fsW: 0.082, color: '0xE3B341', head: false, bold: true },
      { text: slogan, fsW: 0.027, color: '0xE8EAEE', head: true, bold: false },
    ];
    chains.push(
      `[bgI][lgIs]overlay=(W-w)/2:${Math.round(H * 0.045)}:format=auto:eof_action=endall,` +
      `${cardBlock(introLines, Math.round(H * (isShorts ? 0.34 : 0.4)))},` +
      `format=yuv420p,settb=AVTB[introRaw]`,
    );
    chains.push(`[introRaw]${fadeSeg(intro, '').replace(/^,/, '')}[introV]`);
  }

  /* ---- main segment: contained scale/pad, watermark top-right ---- */
  let mainChain = `[0:v]scale=${W}:${H}:force_original_aspect_ratio=decrease:flags=lanczos,fps=${fps},pad=${W}:${H}:(ow-iw)/2:(oh-ih)/2:color=0x0A0B0D,setsar=1,settb=AVTB`;
  if (dur > 0) mainChain += `,trim=end=${dur.toFixed(3)},setpts=PTS-STARTPTS`;
  if (watermark) {
    mainChain += `[mainBg];[mainBg][wm]overlay=W-w-${margin}:24:format=auto:eof_action=endall`;
  }
  /* PROMOTIONAL OVERLAYS ON THE FOOTAGE (big, permanent):
   *  1) Vehicle block at the top for the first seconds — this vehicle's
   *     own name, FOR SALE line and real price from the listing.
   *  2) PERMANENT promotional panel in the lower centre with the exact
   *     dealership lines — it fades in once at the start and stays on
   *     screen for the whole video (no appearing/disappearing messages).
   *     Shorts anchor higher (platform UI covers the bottom); every size
   *     auto-fits the frame width, and the whole panel is scaled down
   *     when needed so it never covers too much of a landscape frame. */
  {
    const draws = [];
    const vName = vehicle ? [vehicle.brand, vehicle.model, vehicle.year].filter(Boolean).join(' ').toUpperCase().slice(0, 46) : '';
    const locRaw = vehicle && vehicle.location ? String(vehicle.location) : '';
    const vSub = vehicle ? (/usa|united states/i.test(locRaw) || !locRaw ? 'FOR SALE IN USA' : `FOR SALE IN ${locRaw.toUpperCase()}`.slice(0, 42)) : '';
    const vPrice = vehicle ? (Number(vehicle.price) > 0 ? `${vehicle.currency || 'USD'} ${Number(vehicle.price).toLocaleString('en-US')}` : 'PRICE ON REQUEST') : '';
    if (vName) {
      const vEnd = dur > 0 ? (dur < 20 ? Math.max(4.5, dur * 0.5) : 7.3) : 7.3;
      const vWin = [0.3, vEnd];
      const nameFs = fitFs(vName, 0.054);
      const subFs = fitFs(vSub, 0.034);
      const priceFs = fitFs(vPrice, 0.05);
      const top0 = Math.round(H * (isShorts ? 0.125 : 0.09));
      draws.push(drawAt(vName, { fs: nameFs, color: 'white', head: true, bold: true, y: top0, win: vWin, boxAlpha: 0.45 }));
      draws.push(drawAt(vSub, { fs: subFs, color: 'white@0.95', head: false, bold: true, y: top0 + nameFs * 1.25, win: vWin, boxAlpha: 0.4 }));
      draws.push(drawAt(vPrice, { fs: priceFs, color: '0xE3B341', head: false, bold: true, y: top0 + nameFs * 1.25 + subFs * 1.3, win: vWin, boxAlpha: 0.45 }));
    }
    /* permanent panel: on screen from just after the start until the
     * main segment ends (gentle fade in/out at the two ends only).
     * Generous spacing between lines (each line's sp) so every line is
     * easy to read slowly and copy exactly. */
    const permWin = [0.35, dur > 0 ? Math.max(1.5, dur - 1.0) : 9999];
    {
      const advance = (ln, fs, isLast) => fs * 1.28 + (isLast ? 0 : fs * (ln.sp || 0));
      const rawSizes = BRAND.permanentLines.map((ln) => fitFs(ln.text, ln.fsW));
      const rawH = rawSizes.reduce((s0, fs, i) => s0 + advance(BRAND.permanentLines[i], fs, i === rawSizes.length - 1) + (i === rawSizes.length - 1 ? fs * 0.28 : 0), 0);
      const maxBlockH = Math.round(H * (isShorts ? 0.62 : 0.52));
      const scaleP = rawH > maxBlockH ? maxBlockH / rawH : 1;
      const sizes = rawSizes.map((fs) => Math.max(13, Math.round(fs * scaleP)));
      const blockH = sizes.reduce((s0, fs, i) => s0 + advance(BRAND.permanentLines[i], fs, i === sizes.length - 1) + (i === sizes.length - 1 ? fs * 0.28 : 0), 0);
      const centerY = Math.round(H * (isShorts ? 0.42 : 0.66));
      let top = centerY - blockH / 2;
      top = Math.max(Math.round(H * 0.22), Math.min(top, Math.round(H * 0.96) - blockH));
      let y = top;
      BRAND.permanentLines.forEach((ln, li) => {
        draws.push(drawAt(ln.text, { fs: sizes[li], color: ln.color, head: ln.head, bold: ln.bold, y, win: permWin, boxAlpha: 0.45 }));
        y += advance(ln, sizes[li], li === BRAND.permanentLines.length - 1);
      });
    }
    chains.push(mainChain + (watermark ? '' : '') + `,${draws.join(',')},format=yuv420p[mainRaw]`);
  }
  chains.push(`[mainRaw]${dur > 0.9 ? fadeSeg(dur, '').replace(/^,/, '') : 'null'}[mainV]`);

  /* ---- outro card: brand, promise, categories, big website, slogan ---- */
  if (outro > 0) {
    chains.push(`color=c=0x0A0B0D:s=${W}x${H}:r=${fps}:d=${outro}[bgO]`);
    chains.push(`[lgO]scale=${logoBigW}:-1:flags=lanczos,format=rgba,trim=end=${outro.toFixed(3)},setpts=PTS-STARTPTS[lgOs]`);
    const outroLines = [
      { text: 'DM MOTOR GROUP', fsW: 0.075, color: '0xC5A253', head: true, bold: true },
      { text: 'YOUR NEXT VEHICLE STARTS HERE!', fsW: 0.046, color: 'white', head: false, bold: true },
      ...BRAND.categoriesLines.map((text) => ({ text, fsW: 0.044, color: 'white@0.95', head: false, bold: true })),
      { text: siteText, fsW: 0.082, color: '0xE3B341', head: false, bold: true },
      { text: slogan, fsW: 0.027, color: '0xE8EAEE', head: true, bold: false },
    ];
    chains.push(
      `[bgO][lgOs]overlay=(W-w)/2:${Math.round(H * 0.045)}:format=auto:eof_action=endall,` +
      `${cardBlock(outroLines, Math.round(H * (isShorts ? 0.34 : 0.4)))},` +
      `format=yuv420p,settb=AVTB[introRawO]`,
    );
    chains.push(`[introRawO]${fadeSeg(outro, '').replace(/^,/, '')}[outroV]`);
  }

  /* ---- audio: silent pads for cards, source audio for the main segment ---- */
  if (intro > 0) chains.push(`anullsrc=r=44100:cl=stereo,atrim=0:${intro},asetpts=PTS-STARTPTS[ia]`);
  if (hasAudio && dur > 0) chains.push(`[0:a]aresample=44100,atrim=end=${dur.toFixed(3)},asetpts=PTS-STARTPTS[ma]`);
  else if (hasAudio) chains.push(`[0:a]aresample=44100,asetpts=PTS-STARTPTS[ma]`);
  else chains.push(`anullsrc=r=44100:cl=stereo,atrim=0:${dur > 0 ? dur : 1},asetpts=PTS-STARTPTS[ma]`);
  if (outro > 0) chains.push(`anullsrc=r=44100:cl=stereo,atrim=0:${outro},asetpts=PTS-STARTPTS[oa]`);

  /* concat expects interleaved segment pairs: [v0][a0][v1][a1]... */
  const segLabels = [];
  let segCount = 0;
  if (intro > 0) { segLabels.push('[introV][ia]'); segCount++; }
  segLabels.push('[mainV][ma]'); segCount++;
  if (outro > 0) { segLabels.push('[outroV][oa]'); segCount++; }
  if (segCount === 1) {
    chains.push(`[mainV]null[vout]`);
    chains.push(`[ma]anull[aout]`);
  } else {
    chains.push(`${segLabels.join('')}concat=n=${segCount}:v=1:a=1[vout][aout]`);
  }

  return chains.join(';');
}
