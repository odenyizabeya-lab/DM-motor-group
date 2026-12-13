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
    'Looking for your dream car?',
    'Search Google for DMMotorGroup.com and explore our vehicles.',
  ],
  /* big call-to-action shown large on intro + outro cards */
  bigPromo: 'Search DM Motor Group on Google, visit dmmotorgroup.com, and buy your car today!',
  bigPromoLines: [
    'SEARCH DM MOTOR GROUP ON GOOGLE',
    'VISIT DMMOTORGROUP.COM TO BUY YOUR CAR',
  ],
  /* full promotional block (description/first comment; video cards use the
   * emoji-free lines below — video fonts cannot render colour emoji) */
  promoBlock: [
    '🚘 Looking to Buy a Vehicle?',
    '',
    'Find us on Google! Simply type DM Motor Group into Google Search or enter our official website address exactly as shown below:👇',
    '',
    '🌐  dmmotorgroup.com',
    '',
    'Your destination for cars, SUVs, luxury vehicles, sports cars, pickup trucks, vans, commercial vehicles and much more!',
    '',
    'DM MOTOR GROUP – YOUR NEXT VEHICLE STARTS HERE!',
  ].join('\n'),
  cardLines: {
    introHead: 'Looking to Buy a Vehicle?',
    introFind: 'Find us on Google — simply type DM Motor Group into Google Search',
    outroDest1: 'Your destination for cars, SUVs, luxury vehicles, sports cars,',
    outroDest2: 'pickup trucks, vans, commercial vehicles and much more!',
    outroFinal: 'DM MOTOR GROUP – YOUR NEXT VEHICLE STARTS HERE!',
  },
  /* big promotional panel drawn on the vehicle footage itself (middle of
   * frame, gentle float + fade edges; emoji-free for video fonts) */
  footageLines: [
    { text: 'LOOKING TO BUY A VEHICLE?', color: 'white', fsW: 0.03, offH: -0.105, head: true },
    { text: 'Search DM Motor Group on Google or visit:', color: 'white@0.95', fsW: 0.02, offH: -0.05 },
    { text: 'dmmotorgroup.com', color: '0xE3B341', fsW: 0.04, offH: 0.012 },
    { text: 'Cars • SUVs • Luxury Vehicles • Sports Cars • Pickup Trucks • Vans • Commercial Vehicles.', color: 'white@0.95', fsW: 0.0165, offH: 0.082 },
    { text: 'DM MOTOR GROUP – YOUR NEXT VEHICLE STARTS HERE!', color: '0xC5A253', fsW: 0.024, offH: 0.138 },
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
  fontFile = '', headingFontFile = '',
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
  const sloganFs = Math.max(20, Math.round(W * 0.026));
  const ctaFs = Math.max(18, Math.round(W * 0.022));
  const siteFs = Math.max(14, Math.round(W * 0.013));
  const logoBigW = Math.round(W * 0.52);
  const wmW = Math.round(W * 0.11);
  const margin = Math.round(W * 0.013);
  const wmLabelY = 24 + wmW + 8; /* transparent logo is square, so its rendered height == its width */

  const drawLine = (text, yExpr, color, fs, useHead) =>
    `drawtext=${useHead ? headFontOpt : fontOpt}text='${escDraw(text)}':fontsize=${fs}:fontcolor=${color}:x=(w-text_w)/2:y=${yExpr}`;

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

  /* ---- intro card ---- */
  if (intro > 0) {
    chains.push(`color=c=0x0A0B0D:s=${W}x${H}:r=${fps}:d=${intro}[bgI]`);
    chains.push(`[lgI]scale=${logoBigW}:-1:flags=lanczos,format=rgba,trim=end=${intro.toFixed(3)},setpts=PTS-STARTPTS[lgIs]`);
    const logoYOffset = Math.round(H * 0.14);
    const bigFs = Math.max(26, Math.round(W * 0.032));
    const smallFs = Math.max(15, Math.round(W * 0.017));
    chains.push(
      `[bgI][lgIs]overlay=(W-w)/2:(H-h)/2-${logoYOffset}:format=auto:eof_action=endall,` +
      `${drawLine(slogan, `(h-text_h)/2+${Math.round(H * 0.2)}`, '0xE8EAEE', sloganFs, true)},` +
      `${drawLine(BRAND.cardLines.introHead, `(h-text_h)/2+${Math.round(H * 0.255)}`, 'white', Math.round(sloganFs * 0.85), false)},` +
      `${drawLine(BRAND.cardLines.introFind, `(h-text_h)/2+${Math.round(H * 0.295)}`, 'white@0.9', smallFs, false)},` +
      `${drawLine(siteText, `(h-text_h)/2+${Math.round(H * 0.345)}`, '0xC5A253', bigFs, false)},` +
      `format=yuv420p,settb=AVTB[introRaw]`,
    );
    chains.push(`[introRaw]${fadeSeg(intro, '').replace(/^,/, '')}[introV]`);
  }

  /* ---- main segment: contained scale/pad, watermark top-right (never centre/bottom) ---- */
  let mainChain = `[0:v]scale=${W}:${H}:force_original_aspect_ratio=decrease:flags=lanczos,fps=${fps},pad=${W}:${H}:(ow-iw)/2:(oh-ih)/2:color=0x0A0B0D,setsar=1,settb=AVTB`;
  if (dur > 0) mainChain += `,trim=end=${dur.toFixed(3)},setpts=PTS-STARTPTS`;
  if (watermark) {
    mainChain += `[mainBg];[mainBg][wm]overlay=W-w-${margin}:24:format=auto:eof_action=endall`;
    /* PROMOTIONAL PANEL ON THE FOOTAGE: the full DM Motor Group message
     * big and bold in the middle of the frame, over a subtle transparent
     * dark background per line. The whole block floats smoothly up and
     * down (gentle sine, 5s period) and fades in/out over the first/last
     * second of the main segment. The website address is the largest
     * line. Replaces the old single-pill banner (same message, bigger). */
    const floatAmp = Math.round(H * 0.018);
    const fadeExpr = dur > 2 ? `:alpha='if(lt(t,1),t,if(gt(t,${(dur - 1).toFixed(3)}),${(dur - 1).toFixed(3)}-t,1))'` : '';
    const promoDraws = BRAND.footageLines.map((ln) => {
      const fs = Math.max(15, Math.round(W * ln.fsW));
      const yOff = Math.round(H * ln.offH);
      const yExpr = `(h-text_h)/2+${yOff}+${floatAmp}*sin(2*PI*t/5)`;
      return `drawtext=${ln.head ? headFontOpt : fontOpt}text='${escDraw(ln.text)}':fontsize=${fs}:fontcolor=${ln.color}:x=(w-text_w)/2:y='${yExpr}'${fadeExpr}:box=1:boxcolor=black@0.38:boxborderw=14`;
    }).join(',');
    chains.push(mainChain + `,${promoDraws},format=yuv420p[mainRaw]`);
  } else {
    chains.push(mainChain + `,format=yuv420p[mainRaw]`);
  }
  chains.push(`[mainRaw]${dur > 0.9 ? fadeSeg(dur, '').replace(/^,/, '') : 'null'}[mainV]`);

  /* ---- outro card ---- */
  if (outro > 0) {
    chains.push(`color=c=0x0A0B0D:s=${W}x${H}:r=${fps}:d=${outro}[bgO]`);
    chains.push(`[lgO]scale=${logoBigW}:-1:flags=lanczos,format=rgba,trim=end=${outro.toFixed(3)},setpts=PTS-STARTPTS[lgOs]`);
    const promoFs = Math.max(15, Math.round(W * 0.017));
    const bigFsO = Math.max(24, Math.round(W * 0.027));
    chains.push(
      `[bgO][lgOs]overlay=(W-w)/2:(H-h)/2-${Math.round(H * 0.16)}:format=auto:eof_action=endall,` +
      `${drawLine(slogan, `(h-text_h)/2+${Math.round(H * 0.16)}`, '0xE8EAEE', sloganFs, true)},` +
      `${drawLine(cta, `(h-text_h)/2+${Math.round(H * 0.21)}`, '0xC5A253', ctaFs, false)},` +
      `${drawLine(BRAND.cardLines.outroDest1, `(h-text_h)/2+${Math.round(H * 0.265)}`, 'white@0.92', promoFs, false)},` +
      `${drawLine(BRAND.cardLines.outroDest2, `(h-text_h)/2+${Math.round(H * 0.3)}`, 'white@0.92', promoFs, false)},` +
      `${drawLine(BRAND.cardLines.outroFinal, `(h-text_h)/2+${Math.round(H * 0.355)}`, '0xC5A253', bigFsO, false)},` +
      `${drawLine(siteText, `(h-text_h)/2+${Math.round(H * 0.405)}`, 'white', Math.round(siteFs * 1.4), false)},` +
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
