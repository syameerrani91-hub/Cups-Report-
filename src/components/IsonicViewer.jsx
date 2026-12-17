import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Card, FileButton } from './ui.jsx';
import { parseFmp, toFSH, toDAC, value } from '../lib/fmp.js';
import { dirLabel, sha256, imageSize } from '../lib/images.js';
import { putBlob, getBlob, deleteBlob } from '../lib/db.js';
import { uid, addPoint, STATUSES } from '../lib/model.js';
import { applyIsonicToPoint } from '../lib/isonicResults.js';
import { dropOldScans } from '../lib/scanDedupe.js';
import { normLine, normPoint } from '../lib/calc.js';

// ---- colour maps: t in 0..1 -> [r,g,b] ----
const stops = (s) => (t) => {
  for (let i = 1; i < s.length; i++) {
    if (t <= s[i][0]) {
      const [t0, c0] = s[i - 1], [t1, c1] = s[i]; const f = (t - t0) / (t1 - t0 || 1);
      return c0.map((v, j) => Math.round(v + (c1[j] - v) * f));
    }
  }
  return s[s.length - 1][1];
};
// ISONIC-style: pale pink background, red, yellow, green, cyan, blue, black at full scale.
// Fitted pixel-by-pixel to an ISONIC FloorMap-L screenshot of L2960 at 0 dB (2026-12-16):
// white -> red linear up to ~16% FSH, red -> orange -> yellow by ~35% FSH. Above that the
// screenshot had no data, so green / cyan / blue / black are kept as before.
const ISONIC = stops([[0, [255, 245, 245]], [0.16, [255, 0, 0]], [0.25, [255, 120, 0]], [0.35, [245, 232, 0]], [0.55, [40, 180, 60]], [0.75, [0, 190, 220]], [0.9, [30, 50, 200]], [1, [0, 0, 0]]]);
const JET = (t) => { const c = (x) => Math.max(0, Math.min(1, x)); return [c(1.5 - Math.abs(4 * t - 3)), c(1.5 - Math.abs(4 * t - 2)), c(1.5 - Math.abs(4 * t - 1))].map((v) => Math.round(v * 255)); };
const GREY = (t) => { const v = Math.round(255 * (1 - t)); return [v, v, v]; };
const PALETTES = { isonic: ISONIC, jet: JET, grey: GREY };
const lut = (pal) => Array.from({ length: 256 }, (_, i) => (PALETTES[pal] || ISONIC)(i / 255));

const fmtH = (raw, g = 1) => (raw >= 1023 ? '> 200%' : `${(toFSH(raw) * g).toFixed(1)}%`);
// H relative to the DAC curve (DAC = 100%). A saturated sample (1023) is shown as at least that value.
const fmtDac = (rec, raw, k) => { const d = toDAC(raw, rec.curve?.[k]); return d === null ? '- % DAC' : `${raw >= 1023 ? '≥ ' : ''}${d.toFixed(1)}% DAC`; };
// X: one A-scan per step (mm) from the file header, as ISONIC's L.
const stepOf = (rec) => rec.header.step || 1;
const scanMm = (rec, s) => s * stepOf(rec);
export const scanLen = (rec) => rec.scans * stepOf(rec);
const fmtL = (rec, s) => { const mm = scanMm(rec, s); return mm === null ? `A-scan ${s}` : `${mm.toFixed(2)} mm`; };
// Distance ahead of the probe (along the A-scan / sound path). Needs the
// A-scan range the operator reads off the ISONIC screen: the file's own
// time-base calibration is not decoded yet, so nothing is assumed.
const rangeOf = (v) => { const n = parseFloat(String(v || '').replace(',', '.')); return Number.isFinite(n) && n > 0 ? n : null; };
const aheadMm = (rec, k, range) => (range ? ((k + 0.5) / rec.samples) * range : null);
const fmtA = (rec, k, range) => { const mm = aheadMm(rec, k, range); return mm === null ? `sample ${k}` : `${mm.toFixed(2)} mm`; };
// Two-point measurement: along the scan (left-right) and ahead (forward).
export function measure(rec, a, b, range) {
  const dl = scanMm(rec, b.s) !== null ? Math.abs(scanMm(rec, b.s) - scanMm(rec, a.s)) : null;
  const da = range ? Math.abs(aheadMm(rec, b.k, range) - aheadMm(rec, a.k, range)) : null;
  return { along: dl, ahead: da, direct: dl !== null && da !== null ? Math.hypot(dl, da) : null, dScans: Math.abs(b.s - a.s), dSamples: Math.abs(b.k - a.k) };
}
const fmtMeas = (m) => [
  `ΔX ${m.along !== null ? `${m.along.toFixed(2)} mm` : `${m.dScans} A-scans`}`,
  `ΔY ${m.ahead !== null ? `${m.ahead.toFixed(2)} mm` : `${m.dSamples} samples`}`,
  m.direct !== null ? `Direct ${m.direct.toFixed(2)} mm` : '',
].filter(Boolean).join('  ·  ');
function drawMeasure(ctx, rec, meas, x, y, w, h, range, scale = 1) {
  if (!meas || !meas.a) return;
  const [ax, ay] = bxy(rec, meas.a.s, meas.a.k, x, y, w, h);
  ctx.save(); ctx.lineWidth = 2 * scale;
  if (meas.fromBottom) {
    // vertical dimension from the bottom (0) up to the point
    const yb = y + h;
    ctx.strokeStyle = '#0B5FFF'; ctx.lineWidth = 2.5 * scale;
    ctx.beginPath(); ctx.moveTo(ax, yb); ctx.lineTo(ax, ay); ctx.stroke();
    ctx.lineWidth = 2 * scale; ctx.beginPath(); ctx.moveTo(ax - 7 * scale, yb - 1); ctx.lineTo(ax + 7 * scale, yb - 1); ctx.moveTo(ax - 7 * scale, ay); ctx.lineTo(ax + 7 * scale, ay); ctx.stroke();
    ctx.setLineDash([5 * scale, 4 * scale]); ctx.strokeStyle = '#0B5FFF88'; ctx.beginPath(); ctx.moveTo(x, ay); ctx.lineTo(x + w, ay); ctx.stroke(); ctx.setLineDash([]);
    const t = `Y = ${fmtA(rec, meas.a.k, range)} from bottom`;
    ctx.font = `bold ${12 * scale}px Arial`; ctx.textBaseline = 'middle';
    const tw = ctx.measureText(t).width + 10 * scale, tx = ax + (ax + tw + 12 * scale < x + w ? 10 * scale : -tw - 10 * scale), ty = (ay + yb) / 2;
    ctx.fillStyle = '#ffffffee'; ctx.fillRect(tx, ty - 9 * scale, tw, 18 * scale); ctx.fillStyle = '#0B2A6B'; ctx.textAlign = 'left'; ctx.fillText(t, tx + 5 * scale, ty);
    ctx.fillStyle = '#0B5FFF'; ctx.beginPath(); ctx.arc(ax, ay, 4 * scale, 0, Math.PI * 2); ctx.fill();
    ctx.restore(); return;
  }
  if (meas.b) {
    const [bx2, by2] = bxy(rec, meas.b.s, meas.b.k, x, y, w, h);
    ctx.setLineDash([6 * scale, 4 * scale]); ctx.strokeStyle = '#000';
    ctx.beginPath(); ctx.moveTo(ax, ay); ctx.lineTo(bx2, ay); ctx.lineTo(bx2, by2); ctx.stroke();
    ctx.setLineDash([]); ctx.strokeStyle = '#0B5FFF'; ctx.lineWidth = 2.5 * scale;
    ctx.beginPath(); ctx.moveTo(ax, ay); ctx.lineTo(bx2, by2); ctx.stroke();
    const m = measure(rec, meas.a, meas.b, range);
    ctx.font = `bold ${12 * scale}px Arial`; ctx.textBaseline = 'middle';
    const tag = (t, tx, ty) => { const tw = ctx.measureText(t).width + 10 * scale; ctx.fillStyle = '#ffffffee'; ctx.fillRect(tx - tw / 2, ty - 9 * scale, tw, 18 * scale); ctx.fillStyle = '#0B2A6B'; ctx.textAlign = 'center'; ctx.fillText(t, tx, ty); };
    tag(m.along !== null ? `ΔX ${m.along.toFixed(2)} mm` : `ΔX ${m.dScans}`, (ax + bx2) / 2, ay + (by2 > ay ? -12 : 12) * scale);
    tag(m.ahead !== null ? `ΔY ${m.ahead.toFixed(2)} mm` : `ΔY ${m.dSamples} smp`, bx2 + (bx2 > ax ? 40 : -40) * scale, (ay + by2) / 2);
    ctx.fillStyle = '#0B5FFF'; ctx.beginPath(); ctx.arc(bx2, by2, 4 * scale, 0, Math.PI * 2); ctx.fill();
  }
  ctx.fillStyle = '#0B5FFF'; ctx.beginPath(); ctx.arc(ax, ay, 4 * scale, 0, Math.PI * 2); ctx.fill();
  ctx.restore();
}

// X / Y rulers: thin dashed lines from the point down to the X axis and across to
// the Y axis. Values are shown in the readout bar below, not on the plot (they hid the cursor).
function axisGuides(ctx, rec, pt, w, h, range, col) {
  const [x, y] = bxy(rec, pt.s, pt.k, 0, 0, w, h);
  ctx.save();
  ctx.strokeStyle = col; ctx.globalAlpha = 0.85; ctx.setLineDash([5, 4]); ctx.lineWidth = 1.2;
  ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x, h); ctx.moveTo(x, y); ctx.lineTo(0, y); ctx.stroke(); ctx.setLineDash([]); ctx.globalAlpha = 1;
  ctx.restore();
}

// Strongest sample within +-win of k in A-scan s (snaps a click onto the echo).
function snap(rec, s, k, win = 8) {
  let best = k, bv = -1;
  for (let i = Math.max(0, k - win); i <= Math.min(rec.samples - 1, k + win); i++) { const v = value(rec, s, i); if (v > bv) { bv = v; best = i; } }
  return best;
}

// B-scan into ctx at (x,y,w,h). x: scan position, y: sample with 0 at the bottom (as ISONIC).
function drawBScan(ctx, rec, x, y, w, h, { gainDb, pal, fullScale, normDac }) {
  const img = ctx.createImageData(rec.scans, rec.samples);
  const g = Math.pow(10, gainDb / 20); const L = lut(pal);
  for (let s = 0; s < rec.scans; s++) for (let k = 0; k < rec.samples; k++) {
    const raw = value(rec, s, k);
    const v = normDac ? (toDAC(raw, rec.curve[k]) ?? 0) : toFSH(raw); // Normalize to DAC: colour by % of the DAC curve
    const f = Math.min(1, (v * g) / fullScale);
    const c = L[Math.round(f * 255)]; const o = ((rec.samples - 1 - k) * rec.scans + s) * 4;
    img.data[o] = c[0]; img.data[o + 1] = c[1]; img.data[o + 2] = c[2]; img.data[o + 3] = 255;
  }
  const off = document.createElement('canvas'); off.width = rec.scans; off.height = rec.samples;
  off.getContext('2d').putImageData(img, 0, 0);
  ctx.imageSmoothingEnabled = false; ctx.drawImage(off, x, y, w, h); // no smoothing: sharp pixels as ISONIC (user 2026-12-16)
}
const bxy = (rec, s, k, x, y, w, h) => [x + ((s + 0.5) / rec.scans) * w, y + h - ((k + 0.5) / rec.samples) * h];

// A-scan: white panel with dotted grid, black trace, reference curve (ISONIC look).
// dark: ISONIC screen look (black, green trace, red DAC curve) for the viewer; the report keeps white.
function drawAScan(ctx, rec, s, x, y, w, h, { gainDb, showCurve, cursor, dark }) {
  const g = Math.pow(10, gainDb / 20);
  const C = dark ? { bg: '#000', grid: '#1F8F3A', frame: '#2FAE4E', trace: '#3CFF5A', dac: '#FF3B30', cur: '#FFD400' } : { bg: '#fff', grid: '#9AA3B2', frame: '#1C2330', trace: '#111', dac: '#3B4A63', cur: '#2B6CB0' };
  ctx.save();
  ctx.fillStyle = C.bg; ctx.fillRect(x, y, w, h);
  ctx.fillStyle = C.grid;
  for (let i = 1; i < 10; i++) for (let j = 1; j < 10; j++) { const px = x + (i / 10) * w, py = y + (j / 10) * h; ctx.fillRect(px - 2, py - 0.5, 4, 1); ctx.fillRect(px - 0.5, py - 2, 1, 4); }
  ctx.strokeStyle = C.frame; ctx.lineWidth = 1; ctx.strokeRect(x + 0.5, y + 0.5, w - 1, h - 1);
  ctx.beginPath();
  for (let k = 0; k < rec.samples; k++) {
    const v = Math.min(100, toFSH(value(rec, s, k)) * g); const px = x + ((k + 0.5) / rec.samples) * w, py = y + h - (v / 100) * h;
    if (k) ctx.lineTo(px, py); else ctx.moveTo(px, py);
  }
  ctx.strokeStyle = C.trace; ctx.lineWidth = Math.max(1, w / 500); ctx.stroke();
  if (showCurve) {
    ctx.beginPath();
    for (let k = 0; k < rec.samples; k++) {
      const v = Math.min(100, toFSH(rec.curve[k]) * g); const px = x + ((k + 0.5) / rec.samples) * w, py = y + h - (v / 100) * h;
      if (k) ctx.lineTo(px, py); else ctx.moveTo(px, py);
    }
    ctx.strokeStyle = C.dac; ctx.lineWidth = Math.max(1, w / 450); ctx.stroke();
    const k0 = Math.round(rec.samples * 0.82), vy = y + h - (Math.min(100, toFSH(rec.curve[k0]) * g) / 100) * h;
    const fs = Math.max(10, Math.round(w / 70)); ctx.font = `600 ${fs}px Inter, system-ui, sans-serif`;
    ctx.fillStyle = C.dac; ctx.textAlign = 'center'; ctx.textBaseline = 'bottom';
    ctx.fillText('DAC 100%', x + ((k0 + 0.5) / rec.samples) * w, Math.max(y + fs + 2, vy - 4));
  }
  if (cursor !== null && cursor !== undefined) {
    const px = x + ((cursor + 0.5) / rec.samples) * w;
    ctx.strokeStyle = C.cur; ctx.setLineDash([4, 3]); ctx.beginPath(); ctx.moveTo(px, y); ctx.lineTo(px, y + h); ctx.stroke(); ctx.setLineDash([]);
  }
  ctx.restore();
}
const axy = (rec, s, k, x, y, w, h, g) => [x + ((k + 0.5) / rec.samples) * w, y + h - (Math.min(100, toFSH(value(rec, s, k)) * g) / 100) * h];

function arrow(ctx, sx, sy, ex, ey, lw) {
  ctx.strokeStyle = '#000'; ctx.fillStyle = '#000'; ctx.lineWidth = lw;
  ctx.beginPath(); ctx.moveTo(sx, sy); ctx.lineTo(ex, ey); ctx.stroke();
  const a = Math.atan2(ey - sy, ex - sx), hl = lw * 7;
  ctx.beginPath(); ctx.moveTo(ex, ey); ctx.lineTo(ex - hl * Math.cos(a - 0.35), ey - hl * Math.sin(a - 0.35)); ctx.lineTo(ex - hl * Math.cos(a + 0.35), ey - hl * Math.sin(a + 0.35)); ctx.closePath(); ctx.fill();
}
function wrapText(ctx, text, maxW) {
  const out = []; let line = '';
  for (const word of String(text).split(/\s+/)) { const t = line ? `${line} ${word}` : word; if (ctx.measureText(t).width > maxW && line) { out.push(line); line = word; } else line = t; }
  if (line) out.push(line); return out;
}

// Scan images saved before the side-by-side layout (2026-12-17) are redrawn from the
// stored .fmp file and the saved interpretation, so old projects get the new picture
// without pressing "Update confirmed defect". Same photo id; only the picture changes.
export const SNAPSHOT_LAYOUT = 2;
export async function refreshScanImages(project, update) {
  const todo = (project.isonic || []).filter((e) => e.interp && e.scanPhotoId && e.blobId && (e.snapLayout || 1) < SNAPSHOT_LAYOUT && project.photos.some((x) => x.id === e.scanPhotoId));
  const done = [];
  for (const e of todo) {
    try {
      const b = await getBlob(e.blobId); if (!b) continue;
      const rec = await parseFmp(await b.arrayBuffer(), e.fileName);
      const it = e.interp;
      const range = rangeOf(it.range) || (rec.header.range > 0 ? rec.header.range : 400);
      const opts = { gainDb: it.gainDb ?? 0, pal: it.pal || 'isonic', fullScale: it.fullScale ?? 100, showCurve: true, meas: it.meas || null, range, normDac: !!it.normDac };
      const canvas = renderSnapshot(rec, it.mark || null, it.label || '', opts);
      const blob = await new Promise((res) => canvas.toBlob(res, 'image/png'));
      const file = new File([blob], `${rec.fileName.replace(/\.+fmp$/i, '').replace(/\.+$/, '')}.png`, { type: 'image/png' });
      const blobId = uid('blob'); await putBlob(blobId, file);
      done.push({ entryId: e.id, photoId: e.scanPhotoId, blobId, hash: await sha256(file), width: canvas.width, height: canvas.height });
    } catch { /* unreadable file: keep the old picture */ }
  }
  if (!done.length) return 0;
  const oldBlobs = [];
  update((d) => {
    for (const r of done) {
      const ph = d.photos.find((x) => x.id === r.photoId); const e = d.isonic.find((x) => x.id === r.entryId);
      if (!ph || !e) continue;
      oldBlobs.push(ph.blobId);
      Object.assign(ph, { blobId: r.blobId, hash: r.hash, width: r.width, height: r.height });
      e.snapLayout = SNAPSHOT_LAYOUT;
    }
  });
  oldBlobs.forEach((id) => deleteBlob(id).catch(() => {}));
  return done.length;
}

// Report image: clean, report-style layout. B-scan (bigger) left, A-scan +
// value chips right, side by side (user 2026-12-17). Navy title bar, B-scan with
// X / Y axes, grid and %FSH colour scale, the marked indication with a
// callout, the A-scan at the marked X with a cursor at Y, and value chips.
function renderSnapshot(rec, mark, label, opts) {
  const W = 2220, H = 1110, g = Math.pow(10, opts.gainDb / 20);
  const NAVY = '#13294B', INK = '#1D2939', MUTED = '#667085', LINE = '#D0D5DD', BLUE = '#2B6CB0';
  const c = document.createElement('canvas'); c.width = W; c.height = H;
  const ctx = c.getContext('2d'); ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, W, H);
  const font = (px, b) => `${b ? 'bold ' : ''}${px}px Roboto, Arial, Helvetica, sans-serif`;
  const rr = (x, y, w, h, r) => { ctx.beginPath(); ctx.moveTo(x + r, y); ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r); ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r); ctx.closePath(); };
  const hasX = true, lenX = scanLen(rec), rngY = opts.range || null;
  // title bar
  ctx.fillStyle = NAVY; ctx.fillRect(0, 0, W, 86);
  ctx.fillStyle = '#fff'; ctx.font = font(32, true); ctx.textAlign = 'left'; ctx.textBaseline = 'middle';
  ctx.fillText(rec.fileName.replace(/\.+fmp$/i, '').replace(/\.+$/, ''), 40, 43);
  ctx.font = font(22); ctx.fillStyle = '#C9D3E6'; ctx.textAlign = 'right';
  // date / operator not printed on the scan image (user 2026-12-17)
  // B-scan panel
  const bx = 120, by = 150, bh = 820, bw = Math.round(bh * 1.13); // ISONIC B-scan proportion (user screenshots)
  ctx.fillStyle = INK; ctx.font = font(22, true); ctx.textAlign = 'left'; ctx.textBaseline = 'alphabetic';
  ctx.fillText('B-SCAN', bx, by - 22);
  drawBScan(ctx, rec, bx, by, bw, bh, opts);
  // grid + ticks
  ctx.strokeStyle = 'rgba(255,255,255,0.45)'; ctx.lineWidth = 1;
  const stepX = lenX > 500 ? 100 : 50;
  ctx.fillStyle = MUTED; ctx.font = font(20); ctx.textAlign = 'center'; ctx.textBaseline = 'top';
  for (let v = 0; v <= lenX + 0.01; v += stepX) { const px = bx + (v / lenX) * bw; if (v > 0 && v < lenX) { ctx.beginPath(); ctx.moveTo(px, by); ctx.lineTo(px, by + bh); ctx.stroke(); } ctx.fillText(String(v), px, by + bh + 10); }
  ctx.font = font(20, true); ctx.fillStyle = INK; ctx.fillText(hasX ? 'X  -  Distance from datum (mm)' : 'X  -  Distance from datum (A-scan no.)', bx + bw / 2, by + bh + 40);
  const maxY = rngY || rec.samples, stepY = maxY / 4;
  ctx.font = font(20); ctx.fillStyle = MUTED; ctx.textAlign = 'right'; ctx.textBaseline = 'middle';
  for (let i = 0; i <= 4; i++) { const py = by + bh - (i / 4) * bh; if (i > 0 && i < 4) { ctx.beginPath(); ctx.moveTo(bx, py); ctx.lineTo(bx + bw, py); ctx.stroke(); } ctx.fillText(String(Math.round(i * stepY)), bx - 12, py); }
  ctx.save(); ctx.translate(bx - 80, by + bh / 2); ctx.rotate(-Math.PI / 2); ctx.textAlign = 'center'; ctx.font = font(20, true); ctx.fillStyle = INK;
  ctx.fillText('Y  -  Range (mm)', 0, 0); ctx.restore();
  ctx.strokeStyle = LINE; ctx.lineWidth = 2; ctx.strokeRect(bx, by, bw, bh);
  // colour scale
  const sx = bx + bw + 40, sw = 22;
  const LUT = lut(opts.pal);
  for (let i = 0; i < bh; i++) { const col = LUT[Math.round((1 - i / bh) * 255)]; ctx.fillStyle = `rgb(${col[0]},${col[1]},${col[2]})`; ctx.fillRect(sx, by + i, sw, 1.5); }
  ctx.strokeStyle = LINE; ctx.strokeRect(sx, by, sw, bh);
  ctx.fillStyle = MUTED; ctx.font = font(18); ctx.textAlign = 'left'; ctx.textBaseline = 'middle';
  ctx.fillText(`${opts.fullScale}%`, sx + sw + 8, by + 8); ctx.fillText('0%', sx + sw + 8, by + bh - 8);
  ctx.save(); ctx.translate(sx + sw + 30, by + bh / 2); ctx.rotate(-Math.PI / 2); ctx.textAlign = 'center'; ctx.fillText('Amplitude (%FSH)', 0, 0); ctx.restore();
  // measurement overlay
  if (opts.meas && (opts.meas.b || opts.meas.fromBottom)) drawMeasure(ctx, rec, opts.meas, bx, by, bw, bh, opts.range, 2);
  // marked indication: crosshair + ring + callout
  const s = mark ? mark.s : rec.peak.scan, k = mark ? mark.k : rec.peak.sample;
  if (mark) {
    const [mx, my] = bxy(rec, mark.s, mark.k, bx, by, bw, bh);
    ctx.setLineDash([8, 6]); ctx.strokeStyle = 'rgba(19,41,75,0.85)'; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.moveTo(mx, by); ctx.lineTo(mx, by + bh); ctx.moveTo(bx, my); ctx.lineTo(bx + bw, my); ctx.stroke(); ctx.setLineDash([]);
    ctx.lineWidth = 4; ctx.strokeStyle = '#fff'; ctx.beginPath(); ctx.arc(mx, my, 16, 0, Math.PI * 2); ctx.stroke();
    ctx.lineWidth = 2.5; ctx.strokeStyle = NAVY; ctx.beginPath(); ctx.arc(mx, my, 16, 0, Math.PI * 2); ctx.stroke();
    if (label.trim()) {
      ctx.font = font(24, true);
      const lines = wrapText(ctx, label.trim(), 340);
      const lw = Math.max(...lines.map((l) => ctx.measureText(l).width)) + 40, lh = lines.length * 32 + 24;
      let lx = mx + 60, ly = Math.max(by + 20, my - lh - 70);
      if (lx + lw > bx + bw - 10) lx = mx - 60 - lw;
      ctx.strokeStyle = NAVY; ctx.lineWidth = 2.5; ctx.beginPath(); ctx.moveTo(mx + (lx > mx ? 12 : -12), my - 12); ctx.lineTo(lx > mx ? lx : lx + lw, ly + lh / 2); ctx.stroke();
      ctx.save(); ctx.shadowColor = 'rgba(0,0,0,0.25)'; ctx.shadowBlur = 12; ctx.shadowOffsetY = 3;
      rr(lx, ly, lw, lh, 10); ctx.fillStyle = '#fff'; ctx.fill(); ctx.restore();
      rr(lx, ly, lw, lh, 10); ctx.strokeStyle = NAVY; ctx.lineWidth = 2.5; ctx.stroke();
      ctx.fillStyle = '#F5A524'; ctx.fillRect(lx + 2, ly + 10, 6, lh - 20);
      ctx.fillStyle = NAVY; ctx.textAlign = 'left'; ctx.textBaseline = 'top';
      lines.forEach((l, i) => ctx.fillText(l, lx + 22, ly + 12 + i * 32));
    }
  } else if (label.trim()) {
    ctx.font = font(24, true);
    const lines = wrapText(ctx, label.trim(), 420);
    const lw = Math.max(...lines.map((l) => ctx.measureText(l).width)) + 40, lh = lines.length * 32 + 24;
    const lx = bx + 24, ly = by + 24;
    ctx.save(); ctx.shadowColor = 'rgba(0,0,0,0.25)'; ctx.shadowBlur = 12; ctx.shadowOffsetY = 3;
    rr(lx, ly, lw, lh, 10); ctx.fillStyle = '#fff'; ctx.fill(); ctx.restore();
    rr(lx, ly, lw, lh, 10); ctx.strokeStyle = NAVY; ctx.lineWidth = 2.5; ctx.stroke();
    ctx.fillStyle = '#2e7d32'; ctx.fillRect(lx + 2, ly + 10, 6, lh - 20);
    ctx.fillStyle = NAVY; ctx.textAlign = 'left'; ctx.textBaseline = 'top';
    lines.forEach((l, i) => ctx.fillText(l, lx + 22, ly + 12 + i * 32));
  }
  // A-scan panel
  const ax = bx + bw + 210, ay = by, aw = W - ax - 50, ah = Math.round(aw / 1.52); // ISONIC A-scan proportion, right of the B-scan
  ctx.fillStyle = INK; ctx.font = font(22, true); ctx.textAlign = 'left'; ctx.textBaseline = 'alphabetic';
  ctx.fillText(`A-SCAN  at  X = ${fmtL(rec, s)}`, ax, ay - 22);
  drawAScan(ctx, rec, s, ax, ay, aw, ah, { ...opts, cursor: mark ? k : null });
  ctx.strokeStyle = LINE; ctx.lineWidth = 2; ctx.strokeRect(ax, ay, aw, ah);
  ctx.fillStyle = MUTED; ctx.font = font(18); ctx.textAlign = 'center'; ctx.textBaseline = 'top';
  ctx.fillText('Y  -  Range (mm)', ax + aw / 2, ay + ah + 10);
  if (mark) { const [px, py] = axy(rec, s, k, ax, ay, aw, ah, g); ctx.fillStyle = '#F5A524'; ctx.strokeStyle = NAVY; ctx.lineWidth = 2; ctx.beginPath(); ctx.arc(px, py, 6, 0, Math.PI * 2); ctx.fill(); ctx.stroke(); }
  // value chips
  const raw = value(rec, s, k);
  const chips = [['X · Distance from datum', fmtL(rec, s)], ['Y · Range', fmtA(rec, k, opts.range)], ['Amplitude', fmtDac(rec, raw, k)]]; // H vs DAC (DAC = 100%); no dB chip (user request)
  // chips in one row under the A-scan, bottom-aligned with the B-scan
  const gap = 20, cw = (aw - gap * 2) / 3, cy = ay + ah + 70, ch = by + bh - cy;
  chips.forEach(([kk, vv], i) => {
    const cx0 = ax + i * (cw + gap), y = cy;
    rr(cx0, y, cw, ch, 10); ctx.fillStyle = '#F5F7FA'; ctx.fill(); ctx.strokeStyle = '#E4E7EC'; ctx.lineWidth = 1.5; ctx.stroke();
    ctx.fillStyle = BLUE; ctx.fillRect(cx0, y + 14, 5, ch - 28);
    ctx.textAlign = 'left'; ctx.textBaseline = 'top'; ctx.fillStyle = MUTED; ctx.font = font(17, true); ctx.fillText(kk.toUpperCase(), cx0 + 18, y + 20);
    ctx.fillStyle = NAVY; ctx.font = font(40, true); ctx.fillText(vv, cx0 + 22, y + ch / 2 - 4);
  });
  // footer
  ctx.fillStyle = MUTED; ctx.font = font(17); ctx.textAlign = 'left'; ctx.textBaseline = 'alphabetic';
  ctx.fillText(`Display gain ${opts.gainDb > 0 ? '+' : ''}${opts.gainDb} dB  ·  colour full scale ${opts.fullScale}% FSH${opts.range ? `  ·  Y range ${opts.range} mm` : ''}  ·  H = % of DAC curve (DAC = 100%)`, ax, H - 22);
  return c;
}

export const NO_DEFECT = 'No Defect Detected';
const blankInterp = () => ({ pointId: '', status: 'Completed', noDefect: false, pipeSize: '', wallLossMm: '', nominalWT: '', measuredThk: '', wallLoss: '' });

export default function IsonicViewer({ project, update, toast, setView }) {
  const [recs, setRecs] = useState([]);
  const [sel, setSel] = useState(0);
  const [scan, setScan] = useState(0);
  const [mark, setMark] = useState(null); // indication {s,k}
  const [label, setLabel] = useState('');
  const [hover, setHover] = useState(null);
  const [gainDb, setGain] = useState(0);
  const [pal, setPal] = useState('isonic');
  const [fullScale, setFull] = useState(100);
  const [normDac, setNormDac] = useState(false);
  const [showCurve, setShowCurve] = useState(true);
  const [drag, setDrag] = useState(false);
  const [preview, setPreview] = useState('');
  const [form, setForm] = useState(blankInterp());
  const wlAuto = useRef(false); // true while the wall loss shown was filled from the cursor (not typed)
  const driver = useRef('wl'); // which field the operator last gave: 'wl' (wall loss) or 'thk' (measured thk)
  const labelAuto = useRef(true); // label follows the wall loss until the operator types their own
  // Apply a change to the form and keep wall loss, measured thk and the label in step:
  // wall loss = (Nominal - Measured) / Nominal x 100, Measured = Nominal x (1 - WL/100).
  const edit = (patch, src) => {
    if (src === 'wl' || src === 'thk') driver.current = src;
    setForm((f0) => {
      const f = { ...f0, ...patch };
      const num = (v) => { const n = parseFloat(String(v ?? '').replace(',', '.')); return Number.isFinite(n) ? n : null; };
      if (src === 'wlmm') { const m = num(f.wallLossMm), n0 = num(f.nominalWT); if (m !== null && n0 > 0) { f.measuredThk = (n0 - m).toFixed(2); driver.current = 'thk'; src = 'thk'; } }
      const nom = num(f.nominalWT), wl = num(f.wallLoss), thk = num(f.measuredThk);
      if (f.status === 'Completed' && nom > 0) {
        if (driver.current === 'wl' && wl !== null && (src === 'wl' || src === 'nom')) f.measuredThk = (nom * (1 - wl / 100)).toFixed(2);
        if (driver.current === 'thk' && thk !== null && (src === 'thk' || src === 'nom')) { f.wallLoss = (((nom - thk) / nom) * 100).toFixed(2); wlAuto.current = false; }
      }
      // wall loss in mm = Nominal - Measured (kept as typed while the operator edits it)
      const t2 = num(f.measuredThk);
      if (patch.wallLossMm === undefined) f.wallLossMm = nom > 0 && t2 !== null ? (nom - t2).toFixed(2) : f.wallLossMm || '';
      if (labelAuto.current && f.status === 'Completed' && !f.noDefect) {
        const w = num(f.wallLoss);
        setLabel(w === null ? '' : w <= 0 ? 'No Wall Loss' : `${w.toFixed(2)}% Wall Loss`);
      }
      return f;
    });
  };
  const [tool, setTool] = useState('mark'); // 'mark' | 'measure'
  const [meas, setMeas] = useState(null); // {a:{s,k}, b:{s,k}|null}
  // Y range override is per scan (each .fmp has its own range); blank = the file's own range.
  const [rangeTxt, setRange] = useState('');
  const [saving, setSaving] = useState(false);
  const entries = project?.isonic || [];
  const entryOf = (r) => (r && r.entryId ? entries.find((x) => x.id === r.entryId) : null);
  const bRef = useRef(); const aRef = useRef();
  const rec = recs[sel];
  // Y scale: the range typed by the operator wins; otherwise the file's A-scan range (header 0xf8),
  // which is what ISONIC shows as the B-scan height (500 mm on L2960, 370 mm on L2950).
  const fileRange = rec && rec.header.range > 0 ? rec.header.range : 400; // Y range from the file (ISONIC's B-scan height)
  const range = rangeOf(rangeTxt) || fileRange;
  const opts = { gainDb, pal, fullScale, showCurve, meas, range, normDac };

  const guessPoint = (r) => {
    if (!project) return '';
    const iso = normLine(r.line); const ps = r.ps ? normPoint(r.ps) : '';
    const c = project.points.filter((p) => iso.length >= 4 && normLine(p.lineNo).includes(iso) && (!ps || normPoint(p.point) === ps));
    return c.length === 1 ? c[0].id : r.line ? 'new' : '';
  };
  const select = (r, i) => {
    const e = entryOf(r); const it = e?.interp;
    setSel(i); setHover(null);
    if (it) {
      setFull(it.fullScale || 100); setGain(it.gainDb || 0); if (it.pal) setPal(it.pal); setNormDac(!!it.normDac); setRange(it.range || '');
      setMark(it.mark || null); setScan(it.mark ? it.mark.s : r.peak.scan); setLabel(it.label || ''); setMeas(it.meas || null);
      wlAuto.current = false; driver.current = 'wl'; labelAuto.current = !it.label || /Wall Loss( Noted)?$/.test(it.label); setForm({ pointId: e.pointId && project.points.some((p) => p.id === e.pointId) ? e.pointId : guessPoint(r), status: it.status || 'Completed', noDefect: !!it.noDefect, wallLossMm: it.wallLossMm || '', pipeSize: it.pipeSize || project.points.find((p) => p.id === e.pointId)?.pipeSize || '', nominalWT: it.nominalWT || '', measuredThk: it.measuredThk || '', wallLoss: it.wallLoss || '' });
    } else {
      setFull(100); // fixed 100% FSH like ISONIC (user choice 2026-12-16)
      setNormDac(false); setRange(''); setScan(r.peak.scan); setMark(null); setLabel(''); setMeas(null);
      wlAuto.current = false; driver.current = 'wl'; labelAuto.current = true; setForm({ ...blankInterp(), pointId: guessPoint(r) });
    }
  };
  const load = async (files) => {
    const out = [];
    for (const f of files) {
      if (!/\.fmp$/i.test(f.name)) { toast(`${f.name}: not an .fmp file`, 'error'); continue; }
      try { out.push(await parseFmp(await f.arrayBuffer(), f.name)); } catch (e) { toast(e.message, 'error'); }
    }
    if (!out.length) return;
    out.sort((a, b) => a.fileName.localeCompare(b.fileName, undefined, { numeric: true }));
    if (project) {
      // keep the files with the project so the interpretation can be reopened later
      const add = [];
      for (const r of out) {
        const f = files.find((x) => x.name === r.fileName);
        const hash = await sha256(f);
        const dup = entries.find((x) => x.hash === hash) || add.find((x) => x.hash === hash);
        if (dup) { r.entryId = dup.id; continue; }
        const blobId = uid('blob'); await putBlob(blobId, f);
        const id = uid('iso'); r.entryId = id;
        add.push({ id, fileName: r.fileName, blobId, hash, direction: r.direction, pointId: '', interp: null, scanPhotoId: null, savedAt: '' });
      }
      if (add.length) update((d) => { d.isonic = [...(d.isonic || []), ...add]; });
      const open = new Set(recs.map((x) => x.entryId).filter(Boolean));
      const fresh = out.filter((r) => !open.has(r.entryId));
      if (!fresh.length) { toast('These files are already open'); return; }
      setRecs((r) => { const n = [...r, ...fresh]; select(fresh[0], r.length); return n; });
      toast(`${fresh.length} ISONIC file(s) added to this project`);
      return;
    }
    setRecs((r) => { const n = [...r, ...out]; select(out[0], r.length); return n; });
    toast(`${out.length} ISONIC file(s) opened`);
  };

  // Reopen the project's ISONIC files.
  useEffect(() => {
    let live = true;
    setRecs([]); setSel(0);
    (async () => {
      const out = [];
      for (const e of project?.isonic || []) {
        try { const b = await getBlob(e.blobId); if (!b) continue; const r = await parseFmp(await b.arrayBuffer(), e.fileName); r.entryId = e.id; out.push(r); } catch { /* unreadable file is skipped */ }
      }
      if (!live || !out.length) return;
      out.sort((a, b) => a.fileName.localeCompare(b.fileName, undefined, { numeric: true }));
      setRecs(out); select(out[0], 0);
    })();
    return () => { live = false; };
  }, [project?.id]); // eslint-disable-line

  useEffect(() => {
    if (!rec || !bRef.current) return;
    const c = bRef.current; const w = c.clientWidth, h = c.clientHeight; const dpr = window.devicePixelRatio || 1;
    c.width = w * dpr; c.height = h * dpr; const ctx = c.getContext('2d'); ctx.scale(dpr, dpr);
    drawBScan(ctx, rec, 0, 0, w, h, opts);
    const [sx] = bxy(rec, scan, 0, 0, 0, w, h);
    ctx.strokeStyle = '#1A2AA8'; ctx.lineWidth = 1.5; ctx.beginPath(); ctx.moveTo(sx, 0); ctx.lineTo(sx, h); ctx.stroke();
    if (mark) {
      const [mx, my] = bxy(rec, mark.s, mark.k, 0, 0, w, h);
      // small marker (user request): ring r=4
      ctx.strokeStyle = '#000'; ctx.lineWidth = 1.8; ctx.beginPath(); ctx.arc(mx, my, 4, 0, Math.PI * 2); ctx.stroke();
      ctx.strokeStyle = '#FFFF00'; ctx.lineWidth = 1; ctx.beginPath(); ctx.arc(mx, my, 4, 0, Math.PI * 2); ctx.stroke();
    }
    { // ISONIC: blue line at the A-scan being shown
      const cx = bxy(rec, scan, 0, 0, 0, w, h)[0]; ctx.save(); ctx.strokeStyle = '#1E40FF'; ctx.lineWidth = 1.5; ctx.beginPath(); ctx.moveTo(cx, 0); ctx.lineTo(cx, h); ctx.stroke(); ctx.restore();
    }
    drawMeasure(ctx, rec, meas, 0, 0, w, h, range);
    if (mark) axisGuides(ctx, rec, mark, w, h, range, '#13294B');
    if (hover && !(mark && hover.s === mark.s && hover.k === mark.k)) axisGuides(ctx, rec, hover, w, h, range, '#475467');
  }, [rec, scan, mark, gainDb, pal, fullScale, hover, meas, range, normDac]); // eslint-disable-line

  useEffect(() => {
    if (!rec || !aRef.current) return;
    const c = aRef.current; const w = c.clientWidth, h = c.clientHeight; const dpr = window.devicePixelRatio || 1;
    c.width = w * dpr; c.height = h * dpr; const ctx = c.getContext('2d'); ctx.scale(dpr, dpr);
    drawAScan(ctx, rec, scan, 0, 0, w, h, { gainDb, showCurve, dark: true, cursor: hover && hover.s === scan ? hover.k : null });
    if (mark && mark.s === scan) {
      const [px, py] = axy(rec, scan, mark.k, 0, 0, w, h, Math.pow(10, gainDb / 20));
      ctx.fillStyle = '#FFD600'; ctx.strokeStyle = '#000'; ctx.lineWidth = 1; ctx.beginPath(); ctx.arc(px, py, 3, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
      ctx.save(); ctx.setLineDash([4, 3]); ctx.strokeStyle = '#FFD600'; ctx.lineWidth = 1; ctx.beginPath(); ctx.moveTo(px, py); ctx.lineTo(px, h); ctx.stroke(); ctx.setLineDash([]);
      ctx.restore();
    }
    // ISONIC-style readout on the screen: L (X) at the top, Y / H at the hover point
    const hk = hover && hover.s === scan ? hover.k : mark && mark.s === scan ? mark.k : null;
    ctx.font = '600 12px Consolas, Menlo, monospace'; ctx.fillStyle = '#3CFF5A'; ctx.textBaseline = 'top'; ctx.textAlign = 'left';
    ctx.fillText(`L = ${fmtL(rec, scan)}`, 8, 6);
    if (hk !== null) { ctx.textAlign = 'right'; ctx.fillText(`Y = ${fmtA(rec, hk, range)}   H = ${fmtDac(rec, value(rec, scan, hk), hk)}`, w - 8, 6); }
  }, [rec, scan, mark, gainDb, showCurve, hover, range]);

  // live preview of the report image
  useEffect(() => {
    if (!rec) return undefined;
    const t = setTimeout(() => setPreview(renderSnapshot(rec, mark, label, opts).toDataURL('image/png')), 250);
    return () => clearTimeout(t);
  }, [rec, mark, label, gainDb, pal, fullScale, showCurve, meas, range, normDac]); // eslint-disable-line

  const posB = (e) => {
    const r = bRef.current.getBoundingClientRect();
    const s = Math.max(0, Math.min(rec.scans - 1, Math.floor(((e.clientX - r.left) / r.width) * rec.scans)));
    const k = Math.max(0, Math.min(rec.samples - 1, Math.floor((1 - (e.clientY - r.top) / r.height) * rec.samples)));
    return [s, k];
  };
  const posA = (e) => { const r = aRef.current.getBoundingClientRect(); return Math.max(0, Math.min(rec.samples - 1, Math.floor(((e.clientX - r.left) / r.width) * rec.samples))); };
  const clickB = (e) => {
    const [s, k] = posB(e);
    if (tool === 'bottom') { setMeas({ a: { s, k }, b: null, fromBottom: true }); return; }
    if (tool === 'measure') { setMeas((m) => (!m || m.b || m.fromBottom ? { a: { s, k }, b: null } : { ...m, b: { s, k } })); return; }
    setScan(s); const kk = snap(rec, s, k); undoNoDefect(); setMark({ s, k: kk }); autoWallLoss(s, kk);
  };
  const clickA = (e) => { const kk = snap(rec, scan, posA(e), 4); undoNoDefect(); setMark({ s: scan, k: kk }); autoWallLoss(scan, kk); };
  // Marking an indication means there is one: "No defect detected" is switched off.
  function undoNoDefect() { if (!form.noDefect) return; setForm((f) => ({ ...f, noDefect: false })); labelAuto.current = true; setLabel(''); }
  const cursorDac = (s, k) => { const d = rec ? toDAC(value(rec, s, k), rec.curve?.[k]) : null; return d === null ? null : d.toFixed(2); };
  // Marking a point fills Wall loss with the % DAC read at the cursor, unless the operator typed a value.
  function autoWallLoss(s, k) {
    const v = cursorDac(s, k); if (v === null) return;
    if (form.status !== 'Completed' || (String(form.wallLoss || '').trim() && !wlAuto.current)) return;
    wlAuto.current = true; edit({ wallLoss: v }, 'wl');
  }

  // Readout bar: values under the cursor while hovering, otherwise the marked point.
  const readAt = (pt, pre) => { const v = value(rec, pt.s, pt.k); return `${pre}X = ${fmtL(rec, pt.s)} · Y = ${fmtA(rec, pt.k, range)}${range ? '' : ' (enter A-scan range for mm)'} · H = ${fmtDac(rec, v, pt.k)} (${fmtH(v)} FSH)`; };
  const readout = rec && hover ? readAt(hover, '')
    : rec && mark ? readAt(mark, 'Marked: ')
      : 'Click the indication on the B-scan (or on the A-scan) to mark it. Hover to read values.';

  const live = rec && (hover || mark) ? (() => { const pt = hover || mark; const v = value(rec, pt.s, pt.k); return { mode: hover ? 'CURSOR' : 'MARKED', X: fmtL(rec, pt.s), Y: fmtA(rec, pt.k, range), H: fmtDac(rec, v, pt.k), F: `${fmtH(v)} FSH` }; })() : null;

  const markInfo = useMemo(() => {
    if (!rec || !mark) return null;
    const raw = value(rec, mark.s, mark.k);
    return { L: fmtL(rec, mark.s), A: fmtA(rec, mark.k, range), H: fmtDac(rec, raw, mark.k), fsh: fmtH(raw), k: mark.k };
  }, [rec, mark, range]);

  const fileBase = (r) => r.fileName.replace(/\.+fmp$/i, '').replace(/\.+$/, '');
  const snapshotBlob = () => new Promise((res) => renderSnapshot(rec, mark, label, opts).toBlob(res, 'image/png'));
  const downloadPng = async () => {
    const b = await snapshotBlob(); const a = document.createElement('a');
    a.href = URL.createObjectURL(b); a.download = `${fileBase(rec)}.png`; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  };


  const removeFile = () => {
    const e = entryOf(rec);
    if (!window.confirm(`Remove ${rec.fileName} from this project?${e?.interp ? '\nThe result already in the results table and the scan image are kept.' : ''}`)) return;
    if (e) { update((d) => { d.isonic = (d.isonic || []).filter((x) => x.id !== e.id); }); deleteBlob(e.blobId).catch(() => {}); }
    const n = recs.filter((_, i) => i !== sel); setRecs(n);
    if (n.length) select(n[Math.min(sel, n.length - 1)], Math.min(sel, n.length - 1)); else setMark(null);
  };

  const saveInterp = async () => {
    const e = entryOf(rec);
    if (!e) return toast('This file is not part of the project - open it again', 'error');
    if (!form.pointId) return toast('Choose the pipe support this scan belongs to', 'error');
    const nd = form.status === 'Completed' && form.noDefect;
    if (form.status === 'Completed' && !nd && !mark) return toast('Mark the indication on the B-scan first, or tick "No defect detected"', 'error');
    const existing = form.pointId !== 'new' ? project.points.find((p) => p.id === form.pointId) : null;
    if (existing && project.prelim[existing.id]?.verified && !window.confirm(`${existing.lineNo} / ${existing.point} is already verified in the results table, so its values will NOT be changed.\n\nSave the interpretation and scan image anyway?`)) return;
    setSaving(true);
    try {
      let photo = null;
      if (form.status === 'Completed' || mark) {
        const blob = await snapshotBlob();
        const file = new File([blob], `${fileBase(rec)}.png`, { type: 'image/png' });
        const blobId = uid('blob'); await putBlob(blobId, file);
        const { width, height } = await imageSize(file).catch(() => ({}));
        photo = { id: uid('ph'), blobId, hash: await sha256(file), fileName: file.name, kind: 'scan', width, height, category: 'scan', caption: 'CUPS Scan Image', order: Date.now(), annotations: [], direction: rec.direction, assignSource: 'isonic', confirmed: true, uploadedAt: new Date().toISOString() };
      }
      const old = e.scanPhotoId && project.photos.find((x) => x.id === e.scanPhotoId);
      const newPt = form.pointId === 'new' ? { id: uid('pt') } : null;
      const stamp = new Date().toISOString();
      const interp = { status: form.status, noDefect: nd, wallLossMm: form.status === 'Completed' && !nd ? String(form.wallLossMm || '').trim() : '', pipeSize: (form.pipeSize || '').trim(), nominalWT: (form.nominalWT || '').trim(), measuredThk: form.measuredThk.trim(), wallLoss: form.status === 'Completed' && !nd ? form.wallLoss.trim() : '', label: (label.trim() || (nd ? NO_DEFECT : '')), mark, meas: meas && (meas.b || meas.fromBottom) ? meas : null, gainDb, fullScale, pal, normDac, range: rangeOf(rangeTxt) ? String(rangeTxt).trim() : '' };
      const mutate = (d) => {
        let pid = form.pointId;
        if (newPt && !d.points.some((y) => y.id === newPt.id)) addPoint(d, { id: newPt.id, lineNo: rec.line || '', point: rec.ps || 'PS-1' });
        if (newPt) pid = newPt.id;
        const pt = d.points.find((y) => y.id === pid);
        // Pipe size goes to the pipe support; a verified row keeps its own value.
        if (pt && interp.pipeSize && (!String(pt.pipeSize || '').trim() || !d.prelim[pid]?.verified)) pt.pipeSize = interp.pipeSize;
        // one scan per pipe support and direction: the earlier picture (also one kept from a removed and re-opened file) is replaced
        const cur = (d.isonic || []).find((y) => y.id === e.id);
        if (cur?.scanPhotoId) d.photos = d.photos.filter((x) => x.id !== cur.scanPhotoId);
        if (photo) dropped.push(...dropOldScans(d, pid, photo.direction, null));
        // the scan confirmed / updated here is the sample scan printed in the report (user 2026-12-17)
        if (photo) { d.photos.forEach((y) => { if (y.pointId === pid && y.category === 'scan') y.inReport = false; }); d.photos.push({ ...photo, pointId: pid, inReport: true }); }
        const x = d.isonic.find((y) => y.id === e.id);
        Object.assign(x, { pointId: pid, interp, scanPhotoId: photo ? photo.id : null, savedAt: stamp, snapLayout: SNAPSHOT_LAYOUT });
        return applyIsonicToPoint(d, pid, { latest: true }); // newest edit wins in the Results Table
      };
      let dropped = [];
      const res = mutate(structuredClone(project)); // same change on a copy, to report what happened
      dropped = [];
      update(mutate);
      if (old) deleteBlob(old.blobId).catch(() => {});
      setTimeout(() => dropped.forEach((b) => deleteBlob(b).catch(() => {})), 0);
      if (newPt) setForm((f) => ({ ...f, pointId: newPt.id }));
      const name = existing ? `${existing.lineNo} / ${existing.point}` : `${rec.line} / ${rec.ps || 'PS-1'}`;
      if (existing && project.prelim[existing.id]?.verified) toast(`Saved. ${name} is verified, so the results table was not changed`);
      else if (res.kept && res.kept.length) toast(`Saved to ${name}. Kept your own table values for: ${res.kept.join(', ')}`);
      else toast(`Saved to the results table: ${name}`);
    } catch (err) { toast(`Save failed: ${err.message}`, 'error'); }
    finally { setSaving(false); }
  };

  return (
    <div className="page wide iso">
      <div className="page-head">
        <div><h1>{project ? 'ISONIC Interpretation' : 'ISONIC Viewer'}</h1><p className="muted">{project
          ? <>Open the <code>.fmp</code> files, click the indication, enter the result and press <b>Confirm defect</b>. The result goes into the preliminary results table and the picture becomes the CUPS scan image of that pipe support.</>
          : <>Open ISONIC <code>.fmp</code> files, click the indication, type the label and download the picture. Open a project to save results into its report.</>}</p></div>
        <div className="row gap">
          <FileButton className="btn primary" accept=".fmp" multiple onFiles={load}>Open .fmp files</FileButton>
          {project && setView && <button className="btn" onClick={() => setView('data')}>Results table →</button>}
          {!project && recs.length > 0 && <button className="btn" onClick={() => { setRecs([]); setSel(0); setMark(null); setHover(null); }}>Clear</button>}
        </div>
      </div>

      {!recs.length ? (
        <div className={`iso-drop ${drag ? 'over' : ''}`} onDragOver={(e) => { e.preventDefault(); setDrag(true); }} onDragLeave={() => setDrag(false)} onDrop={(e) => { e.preventDefault(); setDrag(false); load([...e.dataTransfer.files]); }}>
          <div className="iso-drop-icon">〰</div>
          <b>Drop ISONIC .fmp files here</b>
          <div className="muted small">e.g. <code>L2950.ps1.upstream.fmp</code> · several files at once is fine</div>
          <ol className="iso-how">
            <li><b>Open</b> the .fmp files of the job (named line.psN.upstream / downstream)</li>
            <li><b>Click</b> the indication on the B-scan and read the % / thickness</li>
            <li><b>Confirm defect</b> - the row and the scan image go into the report</li>
          </ol>
          {project && project.points.length > 0 && <div className="muted small">This project already has {project.points.length} row(s) in the Results Table{(project.isonic || []).length ? '' : ' (entered or imported without .fmp files)'}.</div>}
        </div>
      ) : (
        <div className="iso-layout" onDragOver={(e) => e.preventDefault()} onDrop={(e) => { e.preventDefault(); load([...e.dataTransfer.files]); }}>
          <aside className="iso-files">
            {recs.map((r, i) => (
              <button key={i} className={`iso-file ${i === sel ? 'on' : ''}`} onClick={() => select(r, i)}>
                <div className="iso-file-t">{[r.line, r.ps && r.ps.replace('-', '')].filter(Boolean).join(' · ') || r.fileName}</div>
                <div className="row gap wrap">
                  {r.direction && <span className={`dir-chip ${r.direction}`}>{dirLabel(r.direction)}</span>}
                  <span className="muted tiny-t">{r.date}</span>
                  {project && (() => { const e = entryOf(r); return e?.interp ? <span className="badge badge-green" title="Saved to the results table">✓ {e.interp.status === 'Completed' ? (e.interp.noDefect ? 'No defect' : e.interp.wallLoss ? `${e.interp.wallLoss.replace(/%$/, '')}%` : 'saved') : e.interp.status}</span> : <span className="badge badge-grey">to do</span>; })()}
                </div>
              </button>
            ))}
            <FileButton className="btn small" accept=".fmp" multiple onFiles={load}>+ Add files</FileButton>
          </aside>

          <div className="iso-main">
            <div className="iso-head">
              <div className="iso-id">
                <div className="iso-eyebrow"><span className="iso-led" />ISONIC · FloorMap-L record</div>
                <div className="iso-id-v">{rec.line || fileBase(rec)}{rec.ps && <><span className="iso-sep">/</span>{rec.ps}</>}</div>
                <div className="iso-id-s">{rec.direction && <span className={`dir-chip ${rec.direction}`}>{dirLabel(rec.direction)}</span>}<span>{rec.date || '—'}</span><span>Op. {rec.operator || '—'}</span></div>
              </div>
              <div className="iso-specs">
                <Spec k="Scan length" v={scanLen(rec)} u="mm" /><Spec k="A-scans" v={rec.scans} /><Spec k="Step" v={stepOf(rec).toFixed(1)} u="mm" />
                <Spec k="Y range" v={range} u="mm" /><Spec k="Samples" v={rec.samples} /><Spec k="Peak" v={rec.peak.fsh.toFixed(1)} u="% FSH" />
              </div>
              <div className={`iso-lcd ${markInfo ? '' : 'idle'}`}>
                <div className="iso-lcd-k">Marked indication</div>
                <div className="iso-lcd-v">{markInfo ? markInfo.H : '— % DAC'}</div>
                <div className="iso-lcd-s">{markInfo ? <>X {markInfo.L}<i>·</i>Y {markInfo.A}<i>·</i>{markInfo.fsh} FSH</> : 'Click the B-scan to mark'}</div>
              </div>
            </div>

            <div className="iso-tools"><span className="iso-tools-k">Display</span>
              <label>Display gain <b>{gainDb >= 0 ? '+' : ''}{gainDb} dB</b><input type="range" min={-12} max={24} step={1} value={gainDb} onChange={(e) => setGain(+e.target.value)} /></label>
              <label className="chk" title="As ISONIC Edit > Normalize to DAC: colours by % of the DAC curve instead of screen height"><input type="checkbox" checked={normDac} onChange={(e) => setNormDac(e.target.checked)} />Normalize to DAC</label>
              <label>Colour full scale <b>{fullScale}% {normDac ? 'DAC' : 'FSH'}</b><input type="range" min={5} max={100} step={5} value={fullScale} onChange={(e) => setFull(+e.target.value)} /></label>
              <label>Palette<select value={pal} onChange={(e) => setPal(e.target.value)}><option value="isonic">ISONIC</option><option value="jet">Rainbow</option><option value="grey">Greyscale</option></select></label>
              <label className="chk"><input type="checkbox" checked={showCurve} onChange={(e) => setShowCurve(e.target.checked)} />DAC curve (100%)</label>
              <label title="Read the A-scan range off the ISONIC screen (the distance covered by the A-scan). Used for the 'ahead' distances.">A-scan range (mm)<input className="iso-range" value={rangeTxt} onChange={(e) => setRange(e.target.value)} placeholder={`${fileRange} (from file)`} /></label>
            </div>
            <div className="iso-toolbar">
              <div className="tabs">
                <button className={tool === 'mark' ? 'on' : ''} onClick={() => setTool('mark')}>◎ Mark indication</button>
                <button className={tool === 'bottom' ? 'on' : ''} onClick={() => { setTool('bottom'); setMeas(null); }}>↕ Height from bottom</button>
                <button className={tool === 'measure' ? 'on' : ''} onClick={() => { setTool('measure'); setMeas(null); }}>📏 Two points</button>
              </div>
              {tool === 'bottom' && <span className="small">{meas && meas.fromBottom ? <><b>Y = {fmtA(rec, meas.a.k, range)} from bottom</b> <span className="muted">at X = {fmtL(rec, meas.a.s)} · click again to move</span></> : 'Click the point on the B-scan - measured straight up from the bottom (0)'}</span>}
              {tool === 'measure' && <span className="small">{!meas ? 'Click the first point on the B-scan' : !meas.b ? 'Click the second point' : <><b>{fmtMeas(measure(rec, meas.a, meas.b, range))}</b> <span className="muted">· click again to start a new measurement</span></>}</span>}
              {!range && <span className="badge badge-amber">Enter the A-scan range (mm) to show Y in mm</span>}
              {meas && <button className="btn small ghost" onClick={() => setMeas(null)}>Clear measurement</button>}
            </div>

            <div className="iso-two">
              <div>
                <Card title={<span className="iso-ct"><b>B-SCAN</b>FloorMap · click the indication</span>} actions={<span className="iso-cspec">{rec.scans} × {rec.samples} · 0–{scanLen(rec)} × 0–{range} mm · {normDac ? '% DAC' : '% FSH'} {fullScale}</span>} className="iso-card iso-panel">
                  <div className="iso-plot">
                    <div className="iso-y">{range ? <><span>{range} mm</span><span>{Math.round(range / 2)}</span><span>0</span></> : <><span>{rec.samples}</span><span>{rec.samples / 2}</span><span>0</span></>}</div>
                    <canvas ref={bRef} className="iso-b" onMouseMove={(e) => { const [s, k] = posB(e); setHover({ s, k }); }} onClick={clickB} onMouseLeave={() => setHover(null)} />
                  </div>
                  <div className="iso-x"><span>0</span><span>{Math.round(scanLen(rec) / 2)}</span><span>{scanLen(rec)} mm</span></div>
                </Card>
                <Card title={<span className="iso-ct"><b>A-SCAN</b>X = {fmtL(rec, scan)} · #{scan}</span>}
                  actions={<div className="row gap"><button className="btn small ghost" onClick={() => setScan(Math.max(0, scan - 1))}>◀</button><button className="btn small ghost" onClick={() => setScan(Math.min(rec.scans - 1, scan + 1))}>▶</button></div>} className="iso-card iso-panel">
                  <canvas ref={aRef} className="iso-a" onMouseMove={(e) => setHover({ s: scan, k: posA(e) })} onClick={clickA} onMouseLeave={() => setHover(null)} />
                  <div className="iso-x"><span>0</span><span>Y {range ? `${Math.round(range / 2)} mm` : `sample ${rec.samples / 2}`}</span><span>{range ? `${range} mm` : rec.samples}</span></div>
                </Card>
                <div className="iso-readout">{live ? <>
                  <span className={`iso-ro-mode ${live.mode === 'MARKED' ? 'mk' : ''}`}>{live.mode}</span>
                  <span><i>X</i>{live.X}</span><span><i>Y</i>{live.Y}</span><span className="hi"><i>H</i>{live.H}</span><span><i>A</i>{live.F}</span>
                </> : <span className="iso-ro-hint">{readout}</span>}</div>
              </div>

              <div>
                <Card title={<span className="iso-ct"><b>{project ? 'RESULT' : 'IMAGE'}</b>{project ? 'Interpretation' : 'Report image'}</span>} className="iso-card iso-panel">
                  {project && (
                    <div className="iso-form">
                      <label className="field"><span className="field-label">Pipe support</span>
                        <select value={form.pointId} onChange={(e) => { const pt = project.points.find((p) => p.id === e.target.value); setForm({ ...form, pointId: e.target.value, pipeSize: form.pipeSize || pt?.pipeSize || '' }); }} className={form.pointId ? '' : 'req'}>
                          <option value="">- choose -</option>
                          {rec.line && <option value="new">+ New: {rec.line} / {rec.ps || 'PS-1'}</option>}
                          {project.points.map((p) => <option key={p.id} value={p.id}>{p.lineNo || '(no line no.)'} / {p.point}</option>)}
                        </select>
                      </label>
                      {form.status === 'Completed' && (
                        <label className={`nd-toggle ${form.noDefect ? 'on' : ''}`} title="Scan checked - no indication. Saves the scan with the label No Defect Detected and no wall loss.">
                          <input type="checkbox" checked={!!form.noDefect} onChange={(e) => {
                            const on = e.target.checked;
                            setForm({ ...form, noDefect: on, wallLoss: on ? '' : form.wallLoss, wallLossMm: on ? '' : form.wallLossMm });
                            if (on) { setMark(null); labelAuto.current = false; setLabel(NO_DEFECT); wlAuto.current = false; } else { labelAuto.current = true; if (label === NO_DEFECT) setLabel(''); }
                          }} />
                          <span><b>No defect detected</b><small>Scan checked, no indication - no wall loss is recorded</small></span>
                        </label>
                      )}
                      <div className="iso-form-row">
                        <label className="field"><span className="field-label">Status</span>
                          <select value={form.status} onChange={(e) => setForm({ ...form, status: e.target.value })}>{STATUSES.map((x) => <option key={x}>{x}</option>)}</select>
                        </label>
                        <label className="field"><span className="field-label">Pipe size</span>
                          <input value={form.pipeSize || ''} onChange={(e) => setForm({ ...form, pipeSize: e.target.value })} placeholder='e.g. 6"' title="Goes to the pipe support (Size column in the results table and report)" />
                        </label>
                        <label className="field"><span className="field-label">Nominal thk (mm)</span>
                          <input value={form.nominalWT || ''} onChange={(e) => edit({ nominalWT: e.target.value }, 'nom')} placeholder="mm" title="Goes to the Final dataset (Nominal WT)" />
                        </label>
                        <label className="field"><span className="field-label">Remaining thk (mm)</span>
                          <input value={form.measuredThk} onChange={(e) => edit({ measuredThk: e.target.value }, 'thk')} placeholder="mm" />
                        </label>
                        <label className="field"><span className="field-label">Wall loss (mm)</span>
                          <input value={form.wallLossMm || ''} onChange={(e) => edit({ wallLossMm: e.target.value }, 'wlmm')} placeholder={form.noDefect ? 'none' : 'mm'} disabled={form.status !== 'Completed' || form.noDefect} title="Nominal - Remaining thickness" />
                        </label>
                        <label className="field"><span className="field-label">Wall loss (%)</span>
                          <input value={form.wallLoss} onChange={(e) => { wlAuto.current = false; edit({ wallLoss: e.target.value }, 'wl'); }} placeholder={form.noDefect ? 'none' : form.status === 'Completed' ? 'Mark the point' : 'n/a'} disabled={form.status !== 'Completed' || form.noDefect} />
                          {form.status === 'Completed' && !form.noDefect && mark && (() => { const v = cursorDac(mark.s, mark.k); if (v === null) return null; return String(form.wallLoss).trim() === v
                            ? <span className="muted tiny-t">From cursor ({v}% DAC) - edit if needed</span>
                            : <span className="muted tiny-t">Cursor reads {v}% DAC · <button type="button" className="linkbtn" onClick={(e) => { e.preventDefault(); wlAuto.current = true; edit({ wallLoss: v }, 'wl'); }}>use</button></span>; })()}
                        </label>
                      </div>
                    </div>
                  )}
                  <label className="field"><span className="field-label">{project ? 'Result / label on picture' : 'Label (typed by operator)'}</span>
                    <input value={label} onChange={(e) => { labelAuto.current = !e.target.value.trim(); setLabel(e.target.value); }} placeholder={form.status === 'Completed' ? 'e.g. 31% Wall Loss' : 'e.g. Restricted scan area'} disabled={!mark && !form.noDefect && (!project || form.status === 'Completed')} />
                  </label>
                  {!mark && form.status === 'Completed' && !form.noDefect && <div className="muted tiny-t" style={{ marginTop: 4 }}>Mark the indication first, or tick No defect detected.</div>}
                  {preview && <img className="iso-preview" src={preview} alt="Report image preview" />}
                  <div className="row gap wrap" style={{ marginTop: 10 }}>
                    {project && <button className="btn primary" disabled={saving} onClick={saveInterp}>{saving ? 'Saving…' : form.status === 'Completed' && form.noDefect ? (entryOf(rec)?.interp ? '✓ Update: no defect' : '✓ Confirm no defect → Results table') : entryOf(rec)?.interp ? '✓ Update confirmed defect' : '✓ Confirm defect → Results table'}</button>}
                    <button className="btn" onClick={downloadPng}>⬇ Download PNG</button>
                    {project && <button className="btn ghost danger" onClick={removeFile}>Remove file</button>}
                    {!project && <span className="muted small">Open a project to save results into its report.</span>}
                  </div>
                </Card>
              </div>
            </div>
            <details className="iso-help"><summary>How the values are read</summary><p className="muted tiny-t">H is given as % DAC: the DAC (reference) curve stored in the file is 100%, so H = recorded value / DAC value at that depth × 100. The % FSH in brackets is the screen height (recorded value × 100 / 511; 1023 = saturated). X (left-right, along the scan) is the A-scan number × the step in the file (1 mm per A-scan), as ISONIC's L; Y (ahead, along the A-scan) uses the A-scan range stored in the file (as ISONIC's B-scan height), or the range you type, over the 400 samples. Normalize to DAC colours the B-scan by % DAC instead of screen height, as in ISONIC. Display gain and colour scale change the picture only; H is always from the recorded values. Wall loss is not calculated from the signal - it is the value the operator enters. When a pipe support has several scans (upstream / downstream), the results table takes the highest wall loss entered and lists each label. A row already marked verified in the results table is never changed.</p></details>
          </div>
        </div>
      )}
    </div>
  );
}

const Spec = ({ k, v, u }) => (<div className="iso-spec"><div className="iso-spec-k">{k}</div><div className="iso-spec-v">{v}{u && <small>{u}</small>}</div></div>);
const Meta = ({ k, v, sub, hl }) => (
  <div className={`iso-m ${hl ? 'hl' : ''}`}><div className="iso-mk">{k}</div><div className="iso-mv">{v}</div>{sub && <div className="iso-ms">{sub}</div>}</div>
);
