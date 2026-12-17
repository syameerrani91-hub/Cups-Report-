// File extraction: spreadsheets, PDFs, Word documents. Everything extracted
// here is shown to the user for verification before it touches a dataset.
import * as XLSX from 'xlsx';

export const IMPORT_FIELDS = [
  { key: '', label: '— ignore —' },
  { key: 'no', label: 'No.' },
  { key: 'lineNo', label: 'Line No. / Pipe ID' },
  { key: 'pipeSize', label: 'Pipe Size' },
  { key: 'deck', label: 'Location' },
  { key: 'point', label: 'Inspection Point' },
  { key: 'measuredThk', label: 'Measured Thickness (preliminary)' },
  { key: 'nominalWT', label: 'Nominal Wall Thickness' },
  { key: 'remainingWT', label: 'Remaining Wall Thickness' },
  { key: 'probe', label: 'Probe Used' },
  { key: 'surface', label: 'Surface Condition' },
  { key: 'wallLoss', label: 'Result / Wall Loss (%)' },
  { key: 'classification', label: 'Indication Classification' },
  { key: 'remarks', label: 'Remarks' },
  { key: 'status', label: 'Inspection Status' },
];

// Most specific synonyms first; matching uses the longest synonym found.
const SYN = {
  no: ['no', 'no.', 'sn', 's/n', 'item', 'serial', 'serial no'],
  lineNo: ['line no', 'line number', 'pipe id', 'line id', 'pipe tag', 'line tag', 'tag no', 'line', 'pipe no'],
  pipeSize: ['pipe size', 'nps', 'size', 'diameter', 'pipe dia'],
  deck: ['location', 'deck area', 'deck', 'area', 'level', 'elevation'],
  point: ['inspection point', 'pipe support no', 'support no', 'inspection location', 'point', 'ps no', 'support'],
  measuredThk: ['measured thickness', 'measured thk', 'measured wt', 'ut thickness', 'thickness measured', 'measured'],
  nominalWT: ['nominal wall thickness', 'nominal thickness', 'nominal wt', 'nominal', 'nwt'],
  remainingWT: ['remaining wall thickness', 'remaining thickness', 'remaining wt', 'remaining', 'rwt'],
  probe: ['probe used', 'probe uesd', 'probe type', 'probe'],
  surface: ['surface condition', 'surface', 'condition'],
  wallLoss: ['result (%wall loss)', 'results (%wall loss)', 'approx. wall loss', 'approx wall loss', '% wall loss', 'wall loss', 'result', 'results', 'metal loss'],
  classification: ['indication classification', 'classification', 'indication', 'severity'],
  remarks: ['remarks', 'remark', 'comments', 'comment', 'notes'],
  status: ['inspection status', 'status'],
};
const n = (s) => String(s ?? '').toLowerCase().replace(/\s+/g, ' ').trim();

export function guessField(header) {
  const h = n(header);
  if (!h) return { key: '', score: 0 };
  let best = { key: '', score: 0 };
  for (const [key, syns] of Object.entries(SYN)) {
    for (const s of syns) {
      let score = 0;
      if (h === s) score = 100 + s.length;
      else if (s.length > 2 && h.includes(s)) score = s.length;
      if (score > best.score) best = { key, score };
    }
  }
  return best;
}

// Find the header row: the row (within first 30) with most recognised headings.
export function detectHeaderRow(aoa) {
  let best = { row: 0, hits: 0 };
  for (let r = 0; r < Math.min(aoa.length, 30); r++) {
    const used = new Set();
    let hits = 0;
    for (const c of aoa[r] || []) {
      const g = guessField(c);
      if (g.key && !used.has(g.key)) { used.add(g.key); hits++; }
    }
    if (hits > best.hits) best = { row: r, hits };
  }
  return best;
}

export function autoMapping(headers) {
  const taken = new Map();
  const map = headers.map(() => '');
  headers.forEach((h, i) => {
    const g = guessField(h);
    if (!g.key) return;
    const prev = taken.get(g.key);
    if (prev === undefined || prev.score < g.score) {
      if (prev) map[prev.i] = '';
      taken.set(g.key, { i, score: g.score });
      map[i] = g.key;
    }
  });
  return map;
}

// Detects whether a table is preliminary (measured thickness) or final (nominal/remaining).
export function guessTarget(mapping) {
  if (mapping.includes('nominalWT') || mapping.includes('remainingWT')) return 'final';
  return 'prelim';
}

export function rowsFromTable(aoa, headerRow, mapping) {
  const out = [];
  let prev = null;
  for (let r = headerRow + 1; r < aoa.length; r++) {
    const row = aoa[r] || [];
    if (row.every((c) => String(c ?? '').trim() === '')) continue;
    const rec = {};
    mapping.forEach((k, i) => { if (k) rec[k] = row[i] === undefined || row[i] === null ? '' : String(row[i]).trim(); });
    // merged cells in Excel leave blanks below: inherit line no / size / deck from previous record
    if (prev && !rec.lineNo && rec.point) for (const f of ['lineNo', 'pipeSize', 'deck']) if (!rec[f]) rec[f] = prev[f];
    if (!rec.lineNo && !rec.point) continue;
    // ignore repeated header rows on later pages
    if (guessField(rec.lineNo).key === 'lineNo' && guessField(rec.point || '').key === 'point') continue;
    out.push(rec);
    prev = rec;
  }
  return out;
}

// ---------- Spreadsheets ----------
export async function readSpreadsheet(file) {
  const buf = await file.arrayBuffer();
  const wb = XLSX.read(buf, { type: 'array', cellDates: false, raw: false });
  const sheets = wb.SheetNames.map((name) => {
    const aoa = XLSX.utils.sheet_to_json(wb.Sheets[name], { header: 1, raw: false, defval: '', blankrows: false });
    return { name, aoa };
  });
  const text = sheets.map((s) => s.aoa.map((r) => r.join(' ')).join('\n')).join('\n');
  return { kind: 'table', tables: sheets.filter((s) => s.aoa.length).map((s) => ({ name: `Sheet: ${s.name}`, aoa: s.aoa })), text };
}

// ---------- PDF ----------
let pdfjsPromise = null;
export function getPdfjs() {
  if (!pdfjsPromise) {
    pdfjsPromise = Promise.all([import('pdfjs-dist/build/pdf.mjs'), import('pdfjs-dist/build/pdf.worker.min.mjs?raw')]).then(([pdfjs, worker]) => {
      const url = URL.createObjectURL(new Blob([worker.default], { type: 'text/javascript' }));
      pdfjs.GlobalWorkerOptions.workerSrc = url;
      return pdfjs;
    });
  }
  return pdfjsPromise;
}

export async function readPdf(file) {
  const pdfjs = await getPdfjs();
  const doc = await pdfjs.getDocument({ data: new Uint8Array(await file.arrayBuffer()) }).promise;
  const pages = [];
  const tables = [];
  for (let i = 1; i <= doc.numPages; i++) {
    const page = await doc.getPage(i);
    const tc = await page.getTextContent();
    const items = tc.items.filter((it) => it.str && it.str.trim()).map((it) => ({ str: it.str, x: it.transform[4], y: it.transform[5], w: it.width, h: Math.abs(it.transform[3]) || 8 }));
    const lines = groupLines(items);
    pages.push(lines.map((l) => l.cells.map((c) => c.str).join('  ')).join('\n'));
    const t = tableFromLines(lines);
    if (t) tables.push({ name: `PDF page ${i} table`, aoa: t, page: i });
  }
  // Merge tables that share the same header (multi-page tables)
  const merged = [];
  for (const t of tables) {
    const last = merged[merged.length - 1];
    if (last && JSON.stringify(last.aoa[0]) === JSON.stringify(t.aoa[0])) { last.aoa.push(...t.aoa.slice(1)); last.name += `, ${t.page}`; }
    else merged.push({ ...t, name: t.name.replace(' table', '') + ' table' });
  }
  return { kind: 'pdf', pages: doc.numPages, text: pages.map((p, i) => `--- Page ${i + 1} ---\n${p}`).join('\n\n'), tables: merged, pdfDoc: doc };
}

export function groupLines(items) {
  const sorted = [...items].sort((a, b) => b.y - a.y || a.x - b.x);
  const lines = [];
  for (const it of sorted) {
    const l = lines.find((L) => Math.abs(L.y - it.y) < Math.max(2.5, it.h * 0.35));
    if (l) l.items.push(it); else lines.push({ y: it.y, items: [it] });
  }
  for (const l of lines) {
    l.items.sort((a, b) => a.x - b.x);
    const cells = [];
    for (const it of l.items) {
      const c = cells[cells.length - 1];
      if (c && it.x - (c.x + c.w) < Math.max(4, it.h * 0.6)) { c.str += (it.x - (c.x + c.w) > 1 ? ' ' : '') + it.str; c.w = it.x + it.w - c.x; }
      else cells.push({ str: it.str, x: it.x, w: it.w });
    }
    l.cells = cells.map((c) => ({ ...c, str: c.str.trim() })).filter((c) => c.str);
  }
  return lines.sort((a, b) => b.y - a.y);
}

export function tableFromLines(lines) {
  let hi = -1, best = 0;
  lines.forEach((l, i) => {
    const used = new Set();
    l.cells.forEach((c) => { const g = guessField(c.str); if (g.key) used.add(g.key); });
    if (used.size > best) { best = used.size; hi = i; }
  });
  if (best < 2) return null;
  // Header text often wraps over several lines ("Nominal / Wall / Thickness").
  // Take every non-record line close to the best header line and cluster
  // their cells into columns by horizontal centre.
  const isRecord = (l) => l.cells.length && /^\d{1,3}$/.test(l.cells[0].str);
  const band = lines.filter((l, j) => Math.abs(l.y - lines[hi].y) <= 25 && !isRecord(l) && (j >= hi || hi - j <= 4));
  const cells = band.flatMap((l) => l.cells.map((c) => ({ ...c, y: l.y, cx: c.x + c.w / 2 }))).sort((a, b) => a.cx - b.cx);
  const header = [];
  for (const c of cells) {
    const h = header.find((k) => Math.abs(k.cx - c.cx) < 16 || (c.x < k.x + k.w && c.x + c.w > k.x && Math.abs(k.cx - c.cx) < 30));
    if (h) h.parts.push(c); else header.push({ cx: c.cx, x: c.x, w: c.w, parts: [c] });
  }
  header.forEach((h) => { h.str = h.parts.sort((a, b) => b.y - a.y).map((p) => p.str).join(' '); });
  if (new Set(header.map((h) => guessField(h.str).key).filter(Boolean)).size < 3) return null;
  lines = lines.filter((l) => !band.includes(l) && l.y < Math.max(...band.map((b) => b.y)));
  hi = -1;
  const aoa = [header.map((h) => h.str)];
  const toRow = (l) => {
    const row = header.map(() => '');
    for (const c of l.cells) {
      const idx = header.indexOf(nearest(header, c.x + c.w / 2));
      row[idx] = row[idx] ? `${row[idx]} ${c.str}` : c.str;
    }
    return row;
  };
  // Pass 1: record anchor lines (first column is a serial number).
  const body = lines;
  const parsed = body.map((l) => ({ l, row: toRow(l) }));
  const anchors = parsed.filter((x) => /^\d{1,3}$/.test(x.row[0]));
  if (!anchors.length) return null;
  const pitch = anchors.length > 1 ? Math.abs(anchors[0].l.y - anchors[1].l.y) : 30;
  const lastAnchorY = anchors[anchors.length - 1].l.y;
  // Pass 2: wrapped cell text (above or below the anchor, because cells are
  // vertically centred) is attached to the nearest anchor row.
  const recs = anchors.map((a) => ({ y: a.l.y, above: [], row: a.row, below: [] }));
  for (const x of parsed) {
    if (anchors.includes(x)) continue;
    if (x.l.y < lastAnchorY - pitch * 0.6) continue; // below the table
    const r = recs.reduce((b, c) => (Math.abs(c.y - x.l.y) < Math.abs(b.y - x.l.y) ? c : b));
    if (Math.abs(r.y - x.l.y) > Math.max(pitch * 0.6, 12)) continue;
    (x.l.y > r.y ? r.above : r.below).push(x.row);
  }
  for (const r of recs) {
    const parts = [...r.above, r.row, ...r.below];
    aoa.push(header.map((_, i) => parts.map((p) => p[i]).filter(Boolean).join(' ').replace(/(\w)- (\w)/g, '$1-$2')));
  }
  return aoa.length > 1 ? aoa : null;
}
const nearest = (header, x) => header.reduce((b, h) => (!b || Math.abs(h.cx - x) < Math.abs(b.cx - x) ? h : b), null);

export async function renderPdfPage(pdfDoc, pageNo, scale = 2) {
  const page = await pdfDoc.getPage(pageNo);
  const vp = page.getViewport({ scale });
  const canvas = document.createElement('canvas');
  canvas.width = vp.width; canvas.height = vp.height;
  await page.render({ canvasContext: canvas.getContext('2d'), viewport: vp }).promise;
  return new Promise((res) => canvas.toBlob(res, 'image/png'));
}

// ---------- Word ----------
export async function readDocx(file) {
  const mammoth = (await import('mammoth/mammoth.browser.js')).default;
  const buf = await file.arrayBuffer();
  const { value: html } = await mammoth.convertToHtml({ arrayBuffer: buf });
  const dom = new DOMParser().parseFromString(html, 'text/html');
  const tables = [...dom.querySelectorAll('table')].map((t, i) => ({
    name: `Word table ${i + 1}`,
    aoa: [...t.querySelectorAll('tr')].map((tr) => [...tr.querySelectorAll('td,th')].map((td) => td.textContent.trim())),
  })).filter((t) => t.aoa.length > 1);
  const text = dom.body.innerText || dom.body.textContent;
  // embedded images
  const images = [...dom.querySelectorAll('img')].map((img) => img.getAttribute('src')).filter((s) => s && s.startsWith('data:'));
  return { kind: 'docx', text, tables, images };
}

// ---------- Metadata detection from free text ----------
export function detectMetadata(text) {
  const t = String(text || '');
  const out = {};
  const rep = t.match(/\b([A-Z]{2}-[A-Z]-\d{2}-\d{3}(?:-[A-Z]+)*-(?:PR|FR)-\d{2,3})\b/);
  if (rep) out[/-FR-/.test(rep[1]) ? 'frReportNo' : 'prReportNo'] = rep[1];
  const proj = t.match(/\b([A-Z]{2}-[A-Z]-\d{2}-\d{3})\b/);
  if (proj) out.projectNo = proj[1];
  const MON = { january: 1, february: 2, march: 3, april: 4, may: 5, june: 6, july: 7, august: 8, september: 9, october: 10, november: 11, december: 12 };
  const iso = (d, m, y) => `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
  const dr = t.match(/Inspection\s+date\s*:?\s*(\d{1,2})\s*(?:st|nd|rd|th)?\s+([A-Za-z]+)\s+(\d{4})\s*[-–to]+\s*(\d{1,2})\s*(?:st|nd|rd|th)?\s+([A-Za-z]+)\s+(\d{4})/i);
  if (dr && MON[dr[2].toLowerCase()] && MON[dr[5].toLowerCase()]) {
    out.startDate = iso(dr[1], MON[dr[2].toLowerCase()], dr[3]);
    out.endDate = iso(dr[4], MON[dr[5].toLowerCase()], dr[6]);
  }
  const mob = t.match(/mobili[sz]ed\s+to\s+([A-Za-z ]+?),?\s+on\s+(\d{1,2})\s*(?:st|nd|rd|th)?\s+([A-Za-z]+)\s+(\d{4})/i);
  if (mob && MON[mob[3].toLowerCase()]) { out.location = mob[1].trim(); out.mobilisationDate = iso(mob[2], MON[mob[3].toLowerCase()], mob[4]); }
  const client = t.match(/\(\s*((?:SEA\s+)?[A-Z][A-Z &.]+(?:LIMITED|LTD|BERHAD|BHD|SDN BHD|INC|CORPORATION))\s*\)/);
  if (client) out.clientName = client[1].trim();
  const plat = t.match(/\(([A-Z0-9]{2,6}-[A-Z0-9]{1,4})\)/);
  if (plat) out.platform = plat[1];
  const prep = t.match(/Name\s+([A-Z][a-z]+(?: [A-Z][a-z]+){0,3})\s+([A-Z][a-z]+(?: [A-Z][a-z]+){0,3})/);
  if (prep) { out.preparedBy = prep[1]; out.reviewedBy = prep[2]; }
  return out;
}

export function fileKind(name) {
  const ext = name.toLowerCase().split('.').pop();
  if (['xlsx', 'xls', 'xlsm', 'csv'].includes(ext)) return 'spreadsheet';
  if (ext === 'pdf') return 'pdf';
  if (ext === 'docx') return 'docx';
  if (['jpg', 'jpeg', 'png', 'bmp', 'gif', 'webp'].includes(ext)) return 'image';
  return 'other';
}
