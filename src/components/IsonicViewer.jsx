import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Card, FileButton } from './ui.jsx';
import { parseFmp, toFSH, dbVsCurve, value } from '../lib/fmp.js';
import { inferPoint, dirLabel, sha256, imageSize } from '../lib/images.js';
import { putBlob } from '../lib/db.js';
import { uid } from '../lib/model.js';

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
const ISONIC = stops([[0, [252, 232, 230]], [0.15, [246, 190, 186]], [0.35, [229, 57, 53]], [0.55, [255, 235, 59]], [0.7, [76, 175, 80]], [0.82, [0, 188, 212]], [0.92, [25, 55, 160]], [1, [0, 0, 0]]]);
const JET = (t) => { const c = (x) => Math.max(0, Math.min(1, x)); return [c(1.5 - Math.abs(4 * t - 3)), c(1.5 - Math.abs(4 * t - 2)), c(1.5 - Math.abs(4 * t - 1))].map((v) => Math.round(v * 255)); };
const GREY = (t) => { const v = Math.round(255 * (1 - t)); return [v, v, v]; };
const PALETTES = { isonic: ISONIC, jet: JET, grey: GREY };
const lut = (pal) => Array.from({ length: 256 }, (_, i) => (PALETTES[pal] || ISONIC)(i / 255));

const fmtH = (raw, g = 1) => (raw >= 1023 ? '> 200%' : `${(toFSH(raw) * g).toFixed(1)}%`);
const scanMm = (rec, s) => (rec.header.range > 0 ? ((s + 0.5) / rec.scans) * rec.header.range : null);
const fmtL = (rec, s) => { const mm = scanMm(rec, s); return mm === null ? `A-scan ${s}` : `${mm.toFixed(1)} mm`; };

// Strongest sample within +-win of k in A-scan s (snaps a click onto the echo).
function snap(rec, s, k, win = 8) {
  let best = k, bv = -1;
  for (let i = Math.max(0, k - win); i <= Math.min(rec.samples - 1, k + win); i++) { const v = value(rec, s, i); if (v > bv) { bv = v; best = i; } }
  return best;
}

// B-scan into ctx at (x,y,w,h). x: scan position, y: sample with 0 at the bottom (as ISONIC).
function drawBScan(ctx, rec, x, y, w, h, { gainDb, pal, fullScale }) {
  const img = ctx.createImageData(rec.scans, rec.samples);
  const g = Math.pow(10, gainDb / 20); const L = lut(pal);
  for (let s = 0; s < rec.scans; s++) for (let k = 0; k < rec.samples; k++) {
    const f = Math.min(1, (toFSH(value(rec, s, k)) * g) / fullScale);
    const c = L[Math.round(f * 255)]; const o = ((rec.samples - 1 - k) * rec.scans + s) * 4;
    img.data[o] = c[0]; img.data[o + 1] = c[1]; img.data[o + 2] = c[2]; img.data[o + 3] = 255;
  }
  const off = document.createElement('canvas'); off.width = rec.scans; off.height = rec.samples;
  off.getContext('2d').putImageData(img, 0, 0);
  ctx.imageSmoothingEnabled = false; ctx.drawImage(off, x, y, w, h);
}
const bxy = (rec, s, k, x, y, w, h) => [x + ((s + 0.5) / rec.scans) * w, y + h - ((k + 0.5) / rec.samples) * h];

// A-scan: white panel with dotted grid, black trace, reference curve (ISONIC look).
function drawAScan(ctx, rec, s, x, y, w, h, { gainDb, showCurve, cursor }) {
  const g = Math.pow(10, gainDb / 20);
  ctx.save();
  ctx.fillStyle = '#fff'; ctx.fillRect(x, y, w, h);
  ctx.fillStyle = '#9AA3B2';
  for (let i = 1; i < 10; i++) for (let j = 1; j < 10; j++) { const px = x + (i / 10) * w, py = y + (j / 10) * h; ctx.fillRect(px - 2, py - 0.5, 4, 1); ctx.fillRect(px - 0.5, py - 2, 1, 4); }
  ctx.strokeStyle = '#1C2330'; ctx.lineWidth = 1; ctx.strokeRect(x + 0.5, y + 0.5, w - 1, h - 1);
  ctx.beginPath();
  for (let k = 0; k < rec.samples; k++) {
    const v = Math.min(100, toFSH(value(rec, s, k)) * g); const px = x + ((k + 0.5) / rec.samples) * w, py = y + h - (v / 100) * h;
    if (k) ctx.lineTo(px, py); else ctx.moveTo(px, py);
  }
  ctx.strokeStyle = '#111'; ctx.lineWidth = Math.max(1, w / 500); ctx.stroke();
  if (showCurve) {
    ctx.beginPath();
    for (let k = 0; k < rec.samples; k++) {
      const v = Math.min(100, toFSH(rec.curve[k]) * g); const px = x + ((k + 0.5) / rec.samples) * w, py = y + h - (v / 100) * h;
      if (k) ctx.lineTo(px, py); else ctx.moveTo(px, py);
    }
    ctx.strokeStyle = '#3B4A63'; ctx.lineWidth = Math.max(1, w / 600); ctx.stroke();
  }
  if (cursor !== null && cursor !== undefined) {
    const px = x + ((cursor + 0.5) / rec.samples) * w;
    ctx.strokeStyle = '#2B6CB0'; ctx.setLineDash([4, 3]); ctx.beginPath(); ctx.moveTo(px, y); ctx.lineTo(px, y + h); ctx.stroke(); ctx.setLineDash([]);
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

// Report image in the layout operators already use: B-scan, A-scan at the
// marked position, yellow callout with arrows to both.
function renderSnapshot(rec, mark, label, opts) {
  const W = 1600, H = 1500, g = Math.pow(10, opts.gainDb / 20);
  const c = document.createElement('canvas'); c.width = W; c.height = H;
  const ctx = c.getContext('2d'); ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, W, H);
  const font = (px, b) => `${b ? 'bold ' : ''}${px}px Arial, Helvetica, sans-serif`;
  // B-scan
  const bx = 110, by = 40, bw = 1080, bh = 860;
  drawBScan(ctx, rec, bx, by, bw, bh, opts);
  ctx.strokeStyle = '#2B3FBF'; ctx.lineWidth = 2; ctx.strokeRect(bx, by, bw, bh);
  ctx.fillStyle = '#2B3FBF'; ctx.font = font(22);
  ctx.textAlign = 'center'; ctx.textBaseline = 'top';
  const len = rec.header.range > 0 ? rec.header.range : rec.scans;
  const step = len > 500 ? 100 : 50;
  for (let v = 0; v <= len; v += step) ctx.fillText(String(v), bx + (v / len) * bw, by + bh + 8);
  ctx.textAlign = 'right'; ctx.fillText(rec.header.range > 0 ? 'mm' : 'A-scan', bx + bw, by + bh + 34);
  ctx.save(); ctx.translate(bx - 40, by + bh); ctx.rotate(-Math.PI / 2); ctx.textAlign = 'left'; ctx.textBaseline = 'middle';
  ctx.fillText('0', 0, 0); ctx.textAlign = 'right'; ctx.fillText(`${rec.samples} (sample)`, bh, 0); ctx.restore();
  if (mark) {
    const [cx] = bxy(rec, mark.s, 0, bx, by, bw, bh);
    ctx.strokeStyle = '#1A2AA8'; ctx.lineWidth = 2; ctx.beginPath(); ctx.moveTo(cx, by); ctx.lineTo(cx, by + bh); ctx.stroke();
  }
  // A-scan
  const s = mark ? mark.s : rec.peak.scan, k = mark ? mark.k : rec.peak.sample;
  const ax = 860, ay = 1060, aw = 560, ah = 320;
  ctx.fillStyle = '#000'; ctx.font = font(26); ctx.textAlign = 'center'; ctx.textBaseline = 'alphabetic';
  ctx.fillText(`L = ${fmtL(rec, s)}`, ax + aw / 2, ay - 14);
  drawAScan(ctx, rec, s, ax, ay, aw, ah, { ...opts, cursor: null });
  const raw = value(rec, s, k), dv = dbVsCurve(raw, rec.curve[k]);
  ctx.font = font(26, true); ctx.textAlign = 'left';
  ctx.fillText(`H = ${fmtH(raw)}`, ax, ay + ah + 44);
  ctx.fillText(`ΔVC = ${dv === null ? '-' : `${dv.toFixed(1)} dB`}`, ax + aw * 0.55, ay + ah + 44);
  ctx.font = font(18); ctx.fillStyle = '#555';
  ctx.fillText(`${rec.fileName}  ·  ${rec.date}  ·  ${rec.operator}`, 110, H - 24);
  // callout
  if (mark && label.trim()) {
    ctx.font = font(26);
    const lines = wrapText(ctx, label.trim(), 260);
    const lw = Math.max(...lines.map((l) => ctx.measureText(l).width)) + 36, lh = lines.length * 32 + 20;
    const lx = 1230, ly = 300;
    const [mx, my] = bxy(rec, mark.s, mark.k, bx, by, bw, bh);
    const [px, py] = axy(rec, s, k, ax, ay, aw, ah, g);
    arrow(ctx, lx + lw / 2, ly + lh, mx, my, 2.5);
    arrow(ctx, lx + lw / 2, ly + lh, px, py, 2.5);
    ctx.fillStyle = '#FFFF00'; ctx.fillRect(lx, ly, lw, lh); ctx.strokeStyle = '#000'; ctx.lineWidth = 2; ctx.strokeRect(lx, ly, lw, lh);
    ctx.fillStyle = '#000'; ctx.textAlign = 'center'; ctx.textBaseline = 'top';
    lines.forEach((l, i) => ctx.fillText(l, lx + lw / 2, ly + 12 + i * 32));
  }
  return c;
}

export default function IsonicViewer({ project, update, toast }) {
  const [recs, setRecs] = useState([]);
  const [sel, setSel] = useState(0);
  const [scan, setScan] = useState(0);
  const [mark, setMark] = useState(null); // indication {s,k}
  const [label, setLabel] = useState('');
  const [hover, setHover] = useState(null);
  const [gainDb, setGain] = useState(0);
  const [pal, setPal] = useState('isonic');
  const [fullScale, setFull] = useState(25);
  const [showCurve, setShowCurve] = useState(true);
  const [drag, setDrag] = useState(false);
  const [preview, setPreview] = useState('');
  const bRef = useRef(); const aRef = useRef();
  const rec = recs[sel];
  const opts = { gainDb, pal, fullScale, showCurve };

  const select = (r, i) => { setFull(Math.max(5, Math.min(100, Math.ceil(r.peak.fsh / 5) * 5))); setSel(i); setScan(r.peak.scan); setMark(null); setHover(null); setLabel(''); };
  const load = async (files) => {
    const out = [];
    for (const f of files) {
      if (!/\.fmp$/i.test(f.name)) { toast(`${f.name}: not an .fmp file`, 'error'); continue; }
      try { out.push(await parseFmp(await f.arrayBuffer(), f.name)); } catch (e) { toast(e.message, 'error'); }
    }
    if (!out.length) return;
    out.sort((a, b) => a.fileName.localeCompare(b.fileName, undefined, { numeric: true }));
    setRecs((r) => { const n = [...r, ...out]; select(out[0], r.length); return n; });
    toast(`${out.length} ISONIC file(s) opened`);
  };

  useEffect(() => {
    if (!rec || !bRef.current) return;
    const c = bRef.current; const w = c.clientWidth, h = c.clientHeight; const dpr = window.devicePixelRatio || 1;
    c.width = w * dpr; c.height = h * dpr; const ctx = c.getContext('2d'); ctx.scale(dpr, dpr);
    drawBScan(ctx, rec, 0, 0, w, h, opts);
    const [sx] = bxy(rec, scan, 0, 0, 0, w, h);
    ctx.strokeStyle = '#1A2AA8'; ctx.lineWidth = 1.5; ctx.beginPath(); ctx.moveTo(sx, 0); ctx.lineTo(sx, h); ctx.stroke();
    if (mark) {
      const [mx, my] = bxy(rec, mark.s, mark.k, 0, 0, w, h);
      ctx.strokeStyle = '#000'; ctx.lineWidth = 2.5; ctx.beginPath(); ctx.arc(mx, my, 8, 0, Math.PI * 2); ctx.stroke();
      ctx.strokeStyle = '#FFFF00'; ctx.lineWidth = 1.5; ctx.beginPath(); ctx.arc(mx, my, 8, 0, Math.PI * 2); ctx.stroke();
    }
    if (hover) {
      const [, hy] = bxy(rec, 0, hover.k, 0, 0, w, h);
      ctx.strokeStyle = '#00000055'; ctx.setLineDash([4, 4]); ctx.lineWidth = 1; ctx.beginPath(); ctx.moveTo(0, hy); ctx.lineTo(w, hy); ctx.stroke(); ctx.setLineDash([]);
    }
  }, [rec, scan, mark, gainDb, pal, fullScale, hover]); // eslint-disable-line

  useEffect(() => {
    if (!rec || !aRef.current) return;
    const c = aRef.current; const w = c.clientWidth, h = c.clientHeight; const dpr = window.devicePixelRatio || 1;
    c.width = w * dpr; c.height = h * dpr; const ctx = c.getContext('2d'); ctx.scale(dpr, dpr);
    drawAScan(ctx, rec, scan, 0, 0, w, h, { gainDb, showCurve, cursor: hover && hover.s === scan ? hover.k : null });
    if (mark && mark.s === scan) {
      const [px, py] = axy(rec, scan, mark.k, 0, 0, w, h, Math.pow(10, gainDb / 20));
      ctx.fillStyle = '#FFD600'; ctx.strokeStyle = '#000'; ctx.lineWidth = 1.5; ctx.beginPath(); ctx.arc(px, py, 5, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
    }
  }, [rec, scan, mark, gainDb, showCurve, hover]);

  // live preview of the report image
  useEffect(() => {
    if (!rec) return undefined;
    const t = setTimeout(() => setPreview(renderSnapshot(rec, mark, label, opts).toDataURL('image/png')), 250);
    return () => clearTimeout(t);
  }, [rec, mark, label, gainDb, pal, fullScale, showCurve]); // eslint-disable-line

  const posB = (e) => {
    const r = bRef.current.getBoundingClientRect();
    const s = Math.max(0, Math.min(rec.scans - 1, Math.floor(((e.clientX - r.left) / r.width) * rec.scans)));
    const k = Math.max(0, Math.min(rec.samples - 1, Math.floor((1 - (e.clientY - r.top) / r.height) * rec.samples)));
    return [s, k];
  };
  const posA = (e) => { const r = aRef.current.getBoundingClientRect(); return Math.max(0, Math.min(rec.samples - 1, Math.floor(((e.clientX - r.left) / r.width) * rec.samples))); };
  const clickB = (e) => { const [s, k] = posB(e); setScan(s); setMark({ s, k: snap(rec, s, k) }); };
  const clickA = (e) => { setMark({ s: scan, k: snap(rec, scan, posA(e), 4) }); };

  const readout = rec && hover ? (() => {
    const v = value(rec, hover.s, hover.k); const db = dbVsCurve(v, rec.curve[hover.k]);
    return `L = ${fmtL(rec, hover.s)} · sample ${hover.k} · H = ${fmtH(v)}${db !== null ? ` · ΔVC = ${db.toFixed(1)} dB` : ''}`;
  })() : 'Click the indication on the B-scan (or on the A-scan) to mark it. Hover to read values.';

  const markInfo = useMemo(() => {
    if (!rec || !mark) return null;
    const raw = value(rec, mark.s, mark.k);
    return { L: fmtL(rec, mark.s), H: fmtH(raw), dvc: dbVsCurve(raw, rec.curve[mark.k]), k: mark.k };
  }, [rec, mark]);

  const fileBase = (r) => r.fileName.replace(/\.+fmp$/i, '').replace(/\.+$/, '');
  const snapshotBlob = () => new Promise((res) => renderSnapshot(rec, mark, label, opts).toBlob(res, 'image/png'));
  const downloadPng = async () => {
    const b = await snapshotBlob(); const a = document.createElement('a');
    a.href = URL.createObjectURL(b); a.download = `${fileBase(rec)}.png`; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  };
  const addToReport = async () => {
    const blob = await snapshotBlob();
    const file = new File([blob], `${fileBase(rec)}.png`, { type: 'image/png' });
    const hash = await sha256(file);
    if (project.photos.some((x) => x.hash === hash)) return toast('This exact image is already in the project', 'error');
    const blobId = uid('blob'); await putBlob(blobId, file);
    const { width, height } = await imageSize(file).catch(() => ({}));
    const pt = inferPoint(file.name, project.points);
    update((d) => { d.photos.push({ id: uid('ph'), blobId, hash, fileName: file.name, kind: 'scan', width, height, pointId: pt?.id || null, category: 'scan', caption: 'CUPS Scan Image', order: Date.now(), annotations: [], direction: rec.direction, assignSource: pt ? 'filename' : '', confirmed: false, uploadedAt: new Date().toISOString() }); });
    toast(pt ? `Added as CUPS scan for ${pt.lineNo} / ${pt.point}${rec.direction ? ` (${dirLabel(rec.direction)})` : ''} - confirm it in Photos & CUPS Scans` : 'Added to the image library as a CUPS scan - assign it in Photos & CUPS Scans');
  };

  return (
    <div className="page wide iso">
      <div className="page-head">
        <div><h1>ISONIC Viewer</h1><p className="muted">Open ISONIC <code>.fmp</code> files, click the indication, type the label, and add the picture to the report. Viewing only - inspection data is not changed.</p></div>
        <div className="row gap">
          <FileButton className="btn primary" accept=".fmp" multiple onFiles={load}>Open .fmp files</FileButton>
          {recs.length > 0 && <button className="btn" onClick={() => { setRecs([]); setSel(0); setMark(null); setHover(null); }}>Clear</button>}
        </div>
      </div>

      {!recs.length ? (
        <div className={`iso-drop ${drag ? 'over' : ''}`} onDragOver={(e) => { e.preventDefault(); setDrag(true); }} onDragLeave={() => setDrag(false)} onDrop={(e) => { e.preventDefault(); setDrag(false); load([...e.dataTransfer.files]); }}>
          <div className="iso-drop-icon">〰</div>
          <b>Drop ISONIC .fmp files here</b>
          <div className="muted small">e.g. <code>L2950.ps1.upstream..fmp</code> · several files at once is fine</div>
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
                </div>
              </button>
            ))}
            <FileButton className="btn small" accept=".fmp" multiple onFiles={load}>+ Add files</FileButton>
          </aside>

          <div className="iso-main">
            <div className="iso-meta">
              <Meta k="Line" v={rec.line || '—'} /><Meta k="Pipe support" v={rec.ps || '—'} /><Meta k="Direction" v={dirLabel(rec.direction) || '—'} />
              <Meta k="Date" v={rec.date || '—'} /><Meta k="Operator" v={rec.operator || '—'} /><Meta k="Scan length" v={rec.header.range > 0 ? `${rec.header.range} mm` : '—'} />
              <Meta k="Marked indication" v={markInfo ? `H = ${markInfo.H}` : 'Click the B-scan'} sub={markInfo ? `L = ${markInfo.L} · ΔVC = ${markInfo.dvc === null ? '-' : `${markInfo.dvc.toFixed(1)} dB`}` : 'to mark the indication'} hl />
            </div>

            <div className="iso-tools">
              <label>Display gain <b>{gainDb >= 0 ? '+' : ''}{gainDb} dB</b><input type="range" min={-12} max={24} step={1} value={gainDb} onChange={(e) => setGain(+e.target.value)} /></label>
              <label>Colour full scale <b>{fullScale}% FSH</b><input type="range" min={5} max={100} step={5} value={fullScale} onChange={(e) => setFull(+e.target.value)} /></label>
              <label>Palette<select value={pal} onChange={(e) => setPal(e.target.value)}><option value="isonic">ISONIC</option><option value="jet">Rainbow</option><option value="grey">Greyscale</option></select></label>
              <label className="chk"><input type="checkbox" checked={showCurve} onChange={(e) => setShowCurve(e.target.checked)} />Reference curve</label>
            </div>

            <div className="iso-two">
              <div>
                <Card title={<span>B-scan <span className="muted small">click the indication</span></span>} className="iso-card">
                  <div className="iso-plot">
                    <div className="iso-y"><span>{rec.samples}</span><span>{rec.samples / 2}</span><span>0</span></div>
                    <canvas ref={bRef} className="iso-b" onMouseMove={(e) => { const [s, k] = posB(e); setHover({ s, k }); }} onClick={clickB} onMouseLeave={() => setHover(null)} />
                  </div>
                  <div className="iso-x"><span>0</span><span>{rec.header.range > 0 ? `${Math.round(rec.header.range / 2)}` : Math.round(rec.scans / 2)}</span><span>{rec.header.range > 0 ? `${rec.header.range} mm` : rec.scans}</span></div>
                  <div className="iso-scale"><span>0%</span><div className={`iso-bar ${pal}`} /><span>{fullScale}% FSH</span></div>
                </Card>
                <Card title={<span>A-scan · L = {fmtL(rec, scan)}</span>}
                  actions={<div className="row gap"><button className="btn small ghost" onClick={() => setScan(Math.max(0, scan - 1))}>◀</button><button className="btn small ghost" onClick={() => setScan(Math.min(rec.scans - 1, scan + 1))}>▶</button></div>} className="iso-card">
                  <canvas ref={aRef} className="iso-a" onMouseMove={(e) => setHover({ s: scan, k: posA(e) })} onClick={clickA} onMouseLeave={() => setHover(null)} />
                </Card>
                <div className="iso-readout">{readout}</div>
              </div>

              <div>
                <Card title="Report image" className="iso-card">
                  <label className="field"><span className="field-label">Label (typed by operator)</span>
                    <input value={label} onChange={(e) => setLabel(e.target.value)} placeholder="e.g. 31% Wall Loss Noted" disabled={!mark} />
                  </label>
                  {!mark && <div className="muted tiny-t" style={{ marginTop: 4 }}>Mark the indication first.</div>}
                  {preview && <img className="iso-preview" src={preview} alt="Report image preview" />}
                  <div className="row gap wrap" style={{ marginTop: 10 }}>
                    <button className="btn" onClick={downloadPng}>⬇ Download PNG</button>
                    {project
                      ? <button className="btn primary" onClick={addToReport}>Add to report as CUPS scan</button>
                      : <span className="muted small">Open a project to add this to its report.</span>}
                  </div>
                </Card>
              </div>
            </div>
            <p className="muted tiny-t">H in %FSH = recorded value × 100 / 511 (ISONIC scaling; 1023 shows as "&gt; 200%"). ΔVC = dB relative to the reference curve stored in the file. Display gain and colour scale change the picture only; H and ΔVC are always the recorded values. Scan length is read from the file header. Wall loss is not calculated here - the label is what the operator types.</p>
          </div>
        </div>
      )}
    </div>
  );
}

const Meta = ({ k, v, sub, hl }) => (
  <div className={`iso-m ${hl ? 'hl' : ''}`}><div className="iso-mk">{k}</div><div className="iso-mv">{v}</div>{sub && <div className="iso-ms">{sub}</div>}</div>
);
