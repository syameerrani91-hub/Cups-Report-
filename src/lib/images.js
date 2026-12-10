import { getBlob } from './db.js';
import { normLine, normPoint } from './calc.js';

export async function sha256(blob) {
  const buf = await blob.arrayBuffer();
  const h = await crypto.subtle.digest('SHA-256', buf);
  return [...new Uint8Array(h)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

export function loadImage(src) {
  return new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = () => rej(new Error('Cannot decode image')); i.src = src; });
}

export async function imageSize(blob) {
  const url = URL.createObjectURL(blob);
  try { const i = await loadImage(url); return { width: i.naturalWidth, height: i.naturalHeight }; } finally { URL.revokeObjectURL(url); }
}

// ---- Filename inference (suggestion only; user confirms) ----
// ISONIC exports / screenshots are named <line>.<ps>.<upstream|downstream>,
// e.g. "L2950.ps1.upstream..fmp" or "L2950.ps1.upstream.png".
export function parseIsonicName(name) {
  const base = String(name || '').replace(/\.[a-z0-9]{2,4}$/i, '');
  const dm = base.match(/(?:^|[^a-z])(up|down)[\s_-]?stream(?![a-z])/i) || base.match(/(?:^|[._\s-])(us|ds)(?=[._\s-]|$)/i);
  const dir = dm ? (/^(up|us)$/i.test(dm[1]) ? 'upstream' : 'downstream') : '';
  const pm = base.match(/^(.*?)[._\s-]+(?:ps|pipe\s*support|support)[\s_-]*(\d+)/i);
  return { line: pm ? pm[1].replace(/[._\s-]+$/, '') : '', ps: pm ? `PS-${parseInt(pm[2], 10)}` : '', direction: dir };
}
export const DIRECTIONS = [{ value: '', label: '-' }, { value: 'upstream', label: 'Upstream' }, { value: 'downstream', label: 'Downstream' }];
export const dirLabel = (d) => (d === 'upstream' ? 'Upstream' : d === 'downstream' ? 'Downstream' : '');

export function inferCategory(name) {
  const s = name.toLowerCase();
  if (parseIsonicName(name).direction) return 'scan';
  if (/(scan|cups|srut|a-?scan|b-?scan|result|sample)/.test(s)) return 'scan';
  if (/(bottom|btm|under)/.test(s)) return 'bottom';
  if (/(access|ap\b|close|closeup|close-up)/.test(s)) return 'access';
  if (/(general|gv|overall|overview)/.test(s)) return 'general';
  if (/(add|extra|other|north|south|east|west|side)/.test(s)) return 'additional';
  return '';
}

// Returns the single point whose line no (and PS no, when present) appears in
// the file name, or null when there is no match or the match is ambiguous.
export function inferPoint(name, points) {
  const base = name.replace(/\.[^.]+$/, '');
  const nb = normLine(base);
  const psm = base.toUpperCase().match(/(?:PS|PIPE\s*SUPPORT|SUPPORT)\s*[-_ ]?\s*(\d+)/);
  const ps = psm ? `PS-${parseInt(psm[1], 10)}` : null;
  let cands = points.filter((p) => { const l = normLine(p.lineNo); return l.length >= 5 && nb.includes(l); });
  if (!cands.length) {
    // allow match on the line-number core without prefix (e.g. UNKNOWN/...)
    cands = points.filter((p) => { const core = normLine(String(p.lineNo).split('/').pop()); return core.length >= 5 && nb.includes(core); });
  }
  if (!cands.length) {
    // ISONIC style short line id (e.g. "L2950") that is part of the full line no.
    const iso = normLine(parseIsonicName(name).line);
    if (iso.length >= 4) cands = points.filter((p) => normLine(p.lineNo).includes(iso));
  }
  if (ps) cands = cands.filter((p) => normPoint(p.point) === ps);
  if (cands.length === 1) return cands[0];
  return null;
}

// ---- Annotation rendering (burned into the exported image) ----
// annotation: {id, text, x, y, tx, ty} in 0..1 image fractions. (x,y) label
// box centre, (tx,ty) arrow target (optional).
export function drawAnnotations(ctx, w, h, annotations = []) {
  const fs = Math.max(14, Math.round(w / 45));
  ctx.font = `${fs}px Times New Roman, serif`;
  for (const a of annotations) {
    const lines = wrap(ctx, a.text || '', fs * 9);
    const bw = Math.max(...lines.map((l) => ctx.measureText(l).width), fs * 3) + fs;
    const bh = lines.length * fs * 1.2 + fs * 0.6;
    const bx = a.x * w - bw / 2, by = a.y * h - bh / 2;
    for (const t of a.targets || (a.tx !== undefined && a.tx !== null ? [{ x: a.tx, y: a.ty }] : [])) {
      const sx = a.x * w, sy = by + bh, ex = t.x * w, ey = t.y * h;
      ctx.strokeStyle = '#000'; ctx.lineWidth = Math.max(2, w / 500);
      ctx.beginPath(); ctx.moveTo(sx, sy); ctx.lineTo(ex, ey); ctx.stroke();
      const ang = Math.atan2(ey - sy, ex - sx), hl = fs * 0.9;
      ctx.fillStyle = '#000'; ctx.beginPath(); ctx.moveTo(ex, ey);
      ctx.lineTo(ex - hl * Math.cos(ang - 0.4), ey - hl * Math.sin(ang - 0.4));
      ctx.lineTo(ex - hl * Math.cos(ang + 0.4), ey - hl * Math.sin(ang + 0.4)); ctx.closePath(); ctx.fill();
    }
    ctx.fillStyle = '#FFFF00'; ctx.fillRect(bx, by, bw, bh);
    ctx.strokeStyle = '#000'; ctx.lineWidth = Math.max(1, w / 900); ctx.strokeRect(bx, by, bw, bh);
    ctx.fillStyle = '#000'; ctx.textAlign = 'center'; ctx.textBaseline = 'top';
    lines.forEach((l, i) => ctx.fillText(l, bx + bw / 2, by + fs * 0.3 + i * fs * 1.2));
  }
}

function wrap(ctx, text, maxW) {
  const words = text.split(/\s+/); const lines = []; let cur = '';
  for (const w of words) { const t = cur ? `${cur} ${w}` : w; if (ctx.measureText(t).width > maxW && cur) { lines.push(cur); cur = w; } else cur = t; }
  if (cur) lines.push(cur);
  return lines.length ? lines : [''];
}

// Produce a report-ready image: aspect ratio preserved, longest side capped
// (default 2000 px ≈ 300 dpi at 17 cm), annotations burned in. Cached.
const cache = new Map();
export async function reportImage(photo, maxSide = 2000) {
  const key = `${photo.blobId}|${maxSide}|${JSON.stringify(photo.annotations || [])}`;
  if (cache.has(key)) return cache.get(key);
  const blob = await getBlob(photo.blobId);
  if (!blob) return null;
  const url = URL.createObjectURL(blob);
  try {
    const img = await loadImage(url);
    const scale = Math.min(1, maxSide / Math.max(img.naturalWidth, img.naturalHeight));
    const w = Math.round(img.naturalWidth * scale), h = Math.round(img.naturalHeight * scale);
    const c = document.createElement('canvas'); c.width = w; c.height = h;
    const ctx = c.getContext('2d');
    ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, w, h);
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(img, 0, 0, w, h);
    drawAnnotations(ctx, w, h, photo.annotations);
    const isPng = /png/i.test(blob.type) && photo.kind !== 'photo';
    const dataUrl = c.toDataURL(isPng ? 'image/png' : 'image/jpeg', 0.92);
    const out = { dataUrl, width: w, height: h, type: isPng ? 'png' : 'jpg' };
    cache.set(key, out);
    return out;
  } finally { URL.revokeObjectURL(url); }
}

export async function blobDataUrl(blobId, maxSide = 1000) {
  if (!blobId) return null;
  return reportImage({ blobId, annotations: [], kind: 'logo' }, maxSide);
}

export const dataUrlToBytes = (dataUrl) => {
  const b64 = dataUrl.split(',')[1];
  const bin = atob(b64); const u = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i);
  return u;
};

// Fit (w,h) into box keeping aspect ratio.
export function fit(w, h, maxW, maxH) {
  const s = Math.min(maxW / w, maxH / h);
  return { width: Math.round(w * s), height: Math.round(h * s) };
}
