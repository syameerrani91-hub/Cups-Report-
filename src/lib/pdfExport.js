// Renders the report model to PDF with pdfmake (fully client-side).
import { tint as shade, accent as accentOf } from './color.js';
const sgAccent = (fill) => {
  const n = parseInt(String(fill || '').replace('#', ''), 16); const c = [(n >> 16) & 255, (n >> 8) & 255, n & 255];
  return Math.max(...c) - Math.min(...c) < 12 ? '#8C94A3' : accentOf(fill); // near-grey fills (restricted, pending) stay grey
};
let pdfMakePromise = null;
async function getPdfMake() {
  if (!pdfMakePromise) {
    pdfMakePromise = Promise.all([import('pdfmake/build/pdfmake'), import('pdfmake/build/vfs_fonts')]).then(([pm, vfs]) => {
      const pdfMake = pm.default || pm;
      const v = vfs.default || vfs;
      pdfMake.vfs = v.pdfMake ? v.pdfMake.vfs : v;
      return pdfMake;
    });
  }
  return pdfMakePromise;
}

const A4 = { w: 595.28, h: 841.89 };
const NAVY = '#13294B', ACCENT = '#2B6CB0';
const fmtSignDate = (d) => { const m = String(d || '').match(/^(\d{4})-(\d{2})-(\d{2})$/); return m ? `${m[3]}/${m[2]}/${m[1]}` : String(d || ''); };
let MOD = false; // modern template active for the current render
const MLINE = { hLineWidth: (i, node) => (i === 0 || i === node.table.body.length ? 0.8 : 0.5), vLineWidth: () => 0.5, hLineColor: () => '#C5CCD8', vLineColor: () => '#DDE2EA', paddingTop: () => 4, paddingBottom: () => 4, paddingLeft: () => 4, paddingRight: () => 4 };
const LINE = { hLineWidth: () => 0.75, vLineWidth: () => 0.75, hLineColor: () => '#000', vLineColor: () => '#000', paddingTop: () => 4, paddingBottom: () => 4, paddingLeft: () => 3, paddingRight: () => 3 };

export function buildDocDefinition(model) {
  const isFR = model.type === 'FR';
  const hasCover = model.sections[0]?.blocks[0]?.t === 'cover';
  MOD = model.template === 'modern';
  const topMargin = MOD ? 92 : isFR ? 100 : model.legend ? 178 : 110;
  const margins = [45, topMargin, 45, 55];
  const content = [];
  model.sections.forEach((sec, i) => {
    const avail = (sec.orientation === 'landscape' ? A4.h : A4.w) - margins[0] - margins[2];
    const nodes = sec.blocks.map((b) => block(b, avail, model, topMargin)).filter(Boolean);
    const node = { stack: nodes };
    if (i > 0) { node.pageBreak = 'before'; node.pageOrientation = sec.orientation; }
    content.push(node);
  });
  const firstOrientation = model.sections[0]?.orientation || 'portrait';
  return {
    pageSize: 'A4',
    pageOrientation: firstOrientation,
    pageMargins: margins,
    info: { title: `${model.headerTitle} ${model.reportNo || ''}`.trim(), subject: 'CUPS Inspection Report', creator: 'CUPS Inspection Report Studio' },
    defaultStyle: { font: 'Roboto', fontSize: 10, color: '#000' },
    background: (page, size) => (MOD && hasCover && page === 1 ? { canvas: coverBackground(model.sections[0].blocks[0].coverStyle, size, model.sections[0].blocks[0].coverTint) } : null),
    watermark: model.draft ? { text: 'DRAFT', color: '#C00000', opacity: 0.07, bold: true } : undefined,
    header: (page, count, size) => {
      if (hasCover && page === 1) return null;
      return header(model, size.orientation === 'landscape' ? A4.h : A4.w);
    },
    footer: (page, count, size) => {
      if (MOD) {
        if (hasCover && page === 1) return { text: `${model.reportNo || ''}`, color: '#FFFFFF', fontSize: 9, margin: [45, 22, 0, 0] };
        const w = size?.width || 595.28;
        return { stack: [
          { canvas: [{ type: 'line', x1: 45, y1: 0, x2: w - 45, y2: 0, lineWidth: 0.6, lineColor: '#C5CCD8' }] },
          { columns: [
            { text: [{ text: `${model.reportNo || ''}`, bold: true, color: NAVY }, { text: model.draft ? '   DRAFT - not for issue' : '', color: '#C00000' }], fontSize: 8, margin: [45, 8, 0, 0] },
            { text: [{ text: 'Page ' }, { text: String(page), bold: true }, { text: ' of ' }, { text: String(count) }], alignment: 'right', fontSize: 8.5, color: '#444', margin: [0, 8, 45, 0] },
          ] },
        ], margin: [0, 14, 0, 0] };
      }
      if (hasCover && page === 1) return { canvas: [{ type: 'line', x1: 45, y1: 5, x2: A4.w - 45, y2: 5, lineWidth: 1.2 }] };
      return { columns: [{ text: model.draft ? 'DRAFT - not for issue' : '', fontSize: 8, color: '#C00000', margin: [45, 18, 0, 0] }, { text: [{ text: 'Page ' }, { text: String(page), bold: true }, { text: ' of ' }, { text: String(count), bold: true }], alignment: 'right', fontSize: 10, margin: [0, 18, 55, 0] }] };
    },
    content,
  };
}

function modernHeader(model, pageW) {
  // Client logo left, contractor (Velosi) logo right, title centred. Empty logo
  // zones show a faint placeholder on drafts only, so issued reports stay clean.
  const W = pageW - 90, LW = 120, LH = 40;
  const zone = (l, align, name) => (l
    ? { image: l.dataUrl, fit: [LW, LH], alignment: align }
    : model.draft
      ? { table: { widths: [LW - 8], body: [[{ text: name, fontSize: 6.5, bold: true, color: '#A7AFBD', characterSpacing: 0.6, alignment: 'center', margin: [0, 13, 0, 13] }]] }, layout: { hLineWidth: () => 0.6, vLineWidth: () => 0.6, hLineColor: () => '#D0D5DD', vLineColor: () => '#D0D5DD', hLineStyle: () => ({ dash: { length: 3 } }), vLineStyle: () => ({ dash: { length: 3 } }) } }
      : { text: '' });
  return { margin: [45, 20, 45, 0], stack: [
    { columns: [
      { width: LW, stack: [zone(model.logos.client, 'left', 'CLIENT LOGO')] },
      { width: '*', stack: [
        { text: model.headerTitle, bold: true, fontSize: 14, color: NAVY, alignment: 'center', margin: [0, 12, 0, 0] },
      ] },
      { width: LW, stack: [zone(model.logos.contractor, 'right', 'VELOSI LOGO')] },
    ], columnGap: 10 },
    { canvas: [{ type: 'rect', x: 0, y: 9, w: W, h: 1.6, color: NAVY }] } /* blue corner accents removed (user 2026-12-17) */,
  ] };
}

function header(model, pageW) {
  if (MOD) return modernHeader(model, pageW);
  const logo = (l) => (l ? { image: l.dataUrl, fit: [105, 42], alignment: 'center', margin: [0, 6, 0, 4] } : { text: '', margin: [0, 26, 0, 26] });
  const isFR = model.type === 'FR';
  const w = pageW - 60;
  const bar = {
    margin: [30, 25, 30, 0],
    table: { widths: [w * 0.22, w * 0.56 - 12, w * 0.22], body: [[logo(model.logos.client), { text: model.headerTitle, bold: true, fontSize: isFR ? 17 : 13, alignment: 'center', margin: [0, 16, 0, 0] }, logo(model.logos.contractor)]] },
    layout: { ...LINE, hLineWidth: () => 1, vLineWidth: (i) => (isFR || i === 0 || i === 3 ? 1 : 0) },
  };
  if (!model.legend) return bar;
  return { stack: [bar, (({ outerW, ...t }) => ({ ...t, margin: [45, 14, 45, 0] }))(table(model.legend, pageW - 90))] };
}

function cellNode(c, size, align) {
  const n = { fontSize: c.size || size, alignment: c.align || align, bold: !!c.bold };
  if (c.pageRef) n.pageReference = c.pageRef;
  else if (c.runs) n.text = c.runs.map((r) => ({ text: r.text, color: r.color || c.color || '#000' }));
  else n.text = c.text ?? '';
  if (c.color) n.color = c.color;
  if (c.fill) n.fillColor = c.fill;
  if (c.colSpan) n.colSpan = c.colSpan;
  n.margin = [1, 3, 1, 3];
  if (!c.pill && !c.bar && !c.sub) return n;
  const fs = n.fontSize;
  const out = { stack: [], margin: c.inset ? [c.inset, 3, 1, 3] : n.margin, alignment: n.alignment };
  if (c.fill) out.fillColor = c.fill;
  if (c.colSpan) out.colSpan = c.colSpan;
  delete n.fillColor; delete n.colSpan; n.margin = [0, 0, 0, 0];
  if (c.pill) {
    // rounded soft pill behind the label
    const pf = fs - 0.5, w = String(c.text).length * pf * 0.56 + 12, h = pf + 6;
    out.stack.push({ canvas: [{ type: 'rect', x: 0, y: 0, w, h, r: h / 2, color: c.pill.bg }] });
    out.stack.push({ text: c.text, bold: true, fontSize: pf, color: c.pill.fg, alignment: 'left', relativePosition: { x: 6, y: -h + 2.4 } });
  } else out.stack.push(n);
  if (c.bar) {
    const W = 42, a = Math.max(0, Math.min(100, +c.bar.from || 0)), z = Math.max(a, Math.min(100, +c.bar.to || 0));
    const shapes = [{ type: 'rect', x: 0, y: 0, w: W, h: 4, r: 2, color: '#EAECF0' }, { type: 'rect', x: (W * a) / 100, y: 0, w: Math.max(2, (W * (z - a)) / 100), h: 4, r: 2, color: c.bar.color }];
    for (const m of c.bar.marks || []) shapes.push({ type: 'line', x1: (W * m) / 100, y1: -1.5, x2: (W * m) / 100, y2: 5.5, lineWidth: 0.6, lineColor: '#98A2B3' });
    out.stack.push({ canvas: shapes, margin: [0, 2.5, 0, 0] });
  }
  if (c.sub) out.stack.push({ text: c.sub, fontSize: c.subSize || fs - 1, color: '#667085', margin: [0, 1, 0, 0] });
  return out;
}

function table(b, avail) {
  const total = b.fullWidth ? avail : Math.min(avail, b.maxWidth || avail);
  const sum = b.widths.reduce((a, x) => a + x, 0);
  // per-column overhead = left+right padding + vertical line of the layout used below, so the table never runs past the margin
  const n = b.widths.length;
  const pad = b.style === 'ledger' ? 9 : MOD ? 8 : 6, vl = b.style === 'ledger' || MOD ? 0.5 : 0.75;
  const inner = total - n * pad - (n + 1) * vl;
  const widths = b.widths.map((x) => (x / sum) * inner);
  const size = b.size || 9;
  if (b.style === 'ledger') {
    // clean ledger: light header with a navy rule, hairline row dividers, column lines (user 2026-12-17)
    const header = (b.header || []).map((r) => r.map((c) => ({ ...cellNode({ ...c, text: String(c.text || '').toUpperCase(), bold: true, color: '#475467', size: 6.8 }, size, c.align || 'left'), fillColor: '#F5F7FA', characterSpacing: 0.3, margin: [1, 3, 1, 3] })));
    const body = (b.body || []).map((r) => r.map((c) => cellNode(c, size, b.align || 'left')));
    const hr = header.length;
    return {
      outerW: total,
      table: { widths, headerRows: hr, dontBreakRows: true, keepWithHeaderRows: 1, body: [...header, ...body] },
      layout: { hLineWidth: (i, node) => (i === 0 ? 0.5 : i === hr ? 1.4 : i === node.table.body.length ? 0.8 : 0.5), hLineColor: (i, node) => (i === 0 ? '#D9DEE6' : i === hr ? NAVY : i === node.table.body.length ? '#C5CCD8' : '#EAECF0'), vLineWidth: () => 0.5, vLineColor: () => '#D9DEE6', paddingTop: () => (b.tight ? 2.2 : 3.5), paddingBottom: () => (b.tight ? 1.8 : 3), paddingLeft: () => 4.5, paddingRight: () => 4.5 },
    };
  }
  const navyHead = (c) => (MOD && (!c.fill || c.fill === '#D9D9D9') ? { ...c, fill: NAVY, color: '#FFFFFF', bold: true } : c);
  const header = (b.header || []).map((r) => r.map((c) => cellNode(navyHead(c), size, 'center')));
  const body = (b.body || []).map((r, ri) => r.map((c) => cellNode(MOD && !c.fill && ri % 2 === 1 ? { ...c, fill: '#F4F6FA' } : c, size, b.align || 'left')));
  if (b.dense) [...header, ...body].forEach((r) => r.forEach((n) => { n.margin = [1, 1, 1, 1]; }));
  return {
    outerW: total,
    table: { widths, headerRows: b.repeatHeader ? header.length : header.length ? header.length : 0, dontBreakRows: true, keepWithHeaderRows: 1, body: [...header, ...body], heights: b.rowHeight && !MOD ? () => b.rowHeight : undefined },
    layout: MOD ? (b.dense ? { ...MLINE, paddingTop: () => 2, paddingBottom: () => 2 } : MLINE) : LINE,
  };
}

function center(node, width, avail) {
  if (width >= avail - 1) return node;
  return { columns: [{ width: '*', text: '' }, { width, ...node }, { width: '*', text: '' }] };
}

function photoCell(it, w, h) {
  if (it.missing) return { stack: [{ text: 'PHOTO MISSING', bold: true, color: '#C00000', fontSize: 11 }, { text: `${it.caption} - Pending Verification`, color: '#C00000', fontSize: 8, margin: [0, 4, 0, 0] }], alignment: 'center', margin: [0, h / 2 - 14, 0, h / 2 - 14], fillColor: '#FFF4F4' };
  return { image: it.img.dataUrl, fit: [w - 14, h], alignment: 'center', margin: [0, 6, 0, 6] };
}

function block(b, avail, model, topMargin) {
  switch (b.t) {
    case 'cover': return cover(b, avail, topMargin);
    case 'heading': if (MOD) return { stack: [{ text: b.text.replace(/\s{2,}/g, '  '), id: b.id, bold: true, fontSize: 13, color: NAVY }, /* blue underline removed (user 2026-12-17) */], alignment: b.center ? 'center' : 'left', margin: [0, 8, 0, b.center ? 12 : 10] }; return { text: b.text, id: b.id, bold: true, fontSize: 11, decoration: b.underline ? 'underline' : undefined, alignment: b.center ? 'center' : 'left', margin: [b.center ? 0 : 8, 6, 0, 8] };
    case 'subheading': return { text: b.text.toUpperCase(), bold: true, fontSize: 9.5, color: NAVY, characterSpacing: 0.6, margin: [0, 10, 0, 6] };
    case 'pagebreak': return { text: '', pageBreak: 'after' };
    case 'group': return { stack: b.blocks.map((x) => block(x, avail, model, topMargin)), unbreakable: true };
    case 'callout': return { table: { widths: ['*'], body: [[{ text: b.text, bold: true, fontSize: 10, color: b.color, fillColor: b.fill, margin: [10, 7, 10, 7] }]] }, layout: { hLineWidth: () => 0, vLineWidth: (i) => (i === 0 ? 4 : 0), vLineColor: () => b.color }, margin: [0, 0, 0, 4] };
    case 'kpis': {
      const n = b.items.length;
      if (b.compact) return { table: { widths: Array(n).fill((avail - 6 * (n - 1)) / n), /* white 6pt gaps between tiles, no padding: strip ends at the margin (critique v43) */ body: [b.items.map((k) => ({ columns: [{ width: 'auto', text: String(k.value), fontSize: 13, bold: true, color: k.color }, { width: '*', text: k.label, fontSize: 7, color: k.color, margin: [5, 3, 0, 0] }], fillColor: k.fill, margin: [6, 3, 4, 3] }))] }, layout: { hLineWidth: () => 0, vLineWidth: (i) => (i === 0 || i === n ? 0 : 6), vLineColor: () => '#FFFFFF', paddingLeft: () => 0, paddingRight: () => 0 } };
      // Slim summary strip: one bordered row; each cell = coloured marker, number, label.
      const cells = b.items.map((k) => {
        const ac = k.hero ? NAVY : (k.accent || k.color);
        return { columns: [
          { width: 3, canvas: [{ type: 'rect', x: 0, y: 1, w: 3, h: 26, r: 1.5, color: ac }] },
          { width: '*', stack: [
            { text: [{ text: String(k.value), fontSize: 15, bold: true, color: k.hero ? NAVY : shade(ac, -0.1) }, k.hero ? { text: '' } : { text: `  ${k.pct ?? 0}%`, fontSize: 7, color: '#98A2B3' }] },
            { text: k.label, fontSize: 7, color: '#475467', margin: [0, 1, 0, 0] },
          ], margin: [6, 0, 0, 0] },
        ], margin: [8, 6, 4, 6] };
      });
      return { table: { widths: Array(n).fill('*'), body: [cells] }, layout: { hLineWidth: () => 0.6, vLineWidth: (i) => (i === 0 || i === n ? 0.6 : 0.4), hLineColor: () => '#D0D5DD', vLineColor: () => '#E4E7EC', paddingLeft: () => 0, paddingRight: () => 0, paddingTop: () => 0, paddingBottom: () => 0 }, margin: [0, 0, 0, 6], unbreakable: true };
    }
    case 'bar': {
      const total = Math.max(1, b.segments.reduce((a, x) => a + x.value, 0));
      let x = 0;
      const rects = b.segments.map((sg) => { const w = (sg.value / total) * avail; const r = { type: 'rect', x, y: 0, w, h: 16, color: sg.fill }; x += w; return r; });
      return { stack: [
        { text: 'DISTRIBUTION OF RESULTS', bold: true, fontSize: b.compact ? 7 : 8, color: '#667085', margin: [0, 0, 0, b.compact ? 2 : 4] },
        { canvas: b.compact ? rects.map((r) => ({ ...r, h: 7 })) : rects.map((r, i) => ({ ...r, h: 14, color: sgAccent(b.segments[i].fill), r: 0 })) },
        { margin: [0, b.compact ? 3 : 7, 0, 0], fontSize: b.compact ? 7 : 8, columns: b.segments.map((sg) => ({ width: 'auto', columns: [{ width: 10, canvas: b.compact ? [{ type: 'rect', x: 0, y: 1.5, w: 8, h: 8, color: sg.fill, lineColor: '#999', lineWidth: 0.3 }] : [{ type: 'ellipse', x: 4, y: 5.5, r1: 4, r2: 4, color: sgAccent(sg.fill) }] }, { width: 'auto', text: [{ text: sg.label }, { text: `  ${sg.value}`, bold: true }], fontSize: 8, color: '#344054', margin: [2, 0, 14, 0] }] })) },
      ] };
    }
    case 'legendCards': return legendCards(b, avail);
    case 'banner': {
      // critique v43: wall loss / thickness are in the table right below, so the banner shows only the classification and action
      return { table: { widths: ['*'], body: [[{ stack: [{ text: b.title, bold: true, fontSize: 12, color: b.color }, { text: b.sub || '', fontSize: 8.5, color: b.color, margin: [0, 3, 0, 0] }], margin: [10, 8, 4, 8] }]] }, layout: { hLineWidth: () => 0, vLineWidth: (i) => (i === 0 ? 5 : 0), vLineColor: () => NAVY, fillColor: () => b.fill } };
    }
    case 'para': return { text: b.text, bold: !!b.bold, color: b.color, fontSize: b.size || 10, alignment: b.justify ? 'justify' : 'left', lineHeight: 1.35, margin: [8, 0, 0, 8] };
    case 'bullets': return { ul: b.items.map((t) => ({ text: t, margin: [0, 0, 0, 3] })), fontSize: 10, lineHeight: 1.35, alignment: MOD ? 'left' : 'justify', margin: [b.indent || 14, 0, 0, 10] };
    case 'spacer': return { text: '', margin: [0, b.h || 0, 0, 0] };
    case 'table': {
      const t = table(b, avail);
      const width = t.outerW || t.table.widths.reduce((a, x) => a + x + 6.75, 0);
      delete t.outerW;
      return center(t, width, avail);
    }
    case 'psTitle': return { stack: [
      { columns: [
        { width: 'auto', table: { body: [[{ text: String(b.no).padStart(2, '0'), bold: true, fontSize: 15, color: '#FFFFFF', fillColor: NAVY, margin: [7, 3, 7, 3] }]] }, layout: 'noBorders' },
        { width: '*', stack: [{ text: b.title, bold: true, fontSize: 14, color: NAVY }, { text: b.sub || ' ', fontSize: 8.5, color: '#667085', margin: [0, 2, 0, 0] }], margin: [10, 0, 0, 0] },
        { width: 'auto', text: `Pipe support ${b.no} of ${b.of}`, fontSize: 8, color: '#667085', margin: [0, 4, 0, 0] },
      ] },
    ], margin: [0, 0, 0, 10] };
    case 'scanRow': {
      // one scan: bigger and centred (user request); two scans: side by side
      // wide scan image (B-scan | A-scan side by side, 2026-12-17): one per row, full width
      // a missing scan is drawn in the same wide shape as today's scan image, so the page looks the same once it is uploaded
      const wide = b.items.some((it) => (it.img && (it.img.width || 0) / (it.img.height || 1) > 1.4) || (it.missing && b.items.length === 1));
      if (wide && b.items.length > 1) return { stack: b.items.map((it) => block({ ...b, items: [it], wideN: b.items.length }, avail, model, topMargin)) };
      const one = b.items.length === 1, gap = 10, cw = wide ? avail : one ? avail * 0.56 : (avail - gap) / 2, fitH = wide ? (b.wideN > 1 ? 200 : 215) : one ? 205 : 185;
      const cell = (it) => {
        const chip = it.direction ? { text: ` ${it.direction === 'upstream' ? 'UPSTREAM' : 'DOWNSTREAM'} `, bold: true, color: '#FFFFFF', background: it.direction === 'upstream' ? ACCENT : NAVY, fontSize: 7.5 } : null;
        const head = { text: chip ? [chip, { text: '  ' + it.title, fontSize: 8.5, color: '#344054' }] : { text: it.title, fontSize: 8.5, color: '#344054' }, margin: [0, 0, 0, 4] };
        if (it.missing) return { stack: [head, { table: { widths: [cw - 8], body: [[{ stack: [{ text: 'CUPS SCAN IMAGE MISSING', bold: true, color: '#C00000', fontSize: 10 }, { text: 'Pending Verification', fontSize: 8, color: '#C00000', margin: [0, 4, 0, 0] }], alignment: 'center', margin: [0, wide ? fitH / 2 - 14 : 90, 0, wide ? fitH / 2 - 14 : 90], fillColor: '#FFF4F4' }]] }, layout: MLINE }] };
        return { stack: [head, { table: { widths: [cw - 8], body: [[{ image: it.img.dataUrl, width: Math.min(cw - 16, fitH * ((it.img.width || 4) / (it.img.height || 3))), alignment: 'center', margin: [0, 2, 0, 2] }]] }, layout: MLINE }] };
      };
      const cols = b.items.map((it) => ({ width: cw, ...cell(it) }));
      if (one) { cols[0].stack[0].alignment = 'center'; return { columns: [cols[0]], unbreakable: true, margin: [(avail - cw) / 2, 0, 0, 8] }; }
      return { columns: cols, columnGap: gap, unbreakable: true, margin: [0, 0, 0, 8] };
    }
    case 'photos': {
      const out = [];
      if (b.small) {
        const gap = 8;
        for (const row of b.rows) {
          const n = b.cols || Math.max(3, row.length), cw = (avail - gap * (n - 1)) / n, h = n === 2 ? 100 : n > 3 ? 92 : 120;
          const cols = row.map((it) => ({ width: cw, stack: [
            { table: { widths: [cw - 8], body: [[it.missing
              ? { stack: [{ text: 'PHOTO MISSING', bold: true, color: '#C00000', fontSize: 9 }, { text: 'Pending Verification', color: '#C00000', fontSize: 7.5, margin: [0, 3, 0, 0] }], alignment: 'center', margin: [0, h / 2 - 12, 0, h / 2 - 12], fillColor: '#FFF4F4' }
              : { image: it.img.dataUrl, fit: [cw - 14, h], alignment: 'center', margin: [0, 3, 0, 3] }]] }, layout: MLINE },
            { text: it.caption, fontSize: 8, bold: true, color: NAVY, alignment: 'center', margin: [0, 4, 0, 0] },
          ] }));
          out.push({ columns: cols, columnGap: gap, unbreakable: true, margin: [0, 0, 0, 10] });
        }
        return { stack: out };
      }
      for (const row of b.rows) {
        const two = row.length === 2;
        const cw = two ? avail * 0.48 : avail * 0.54;
        const h = two ? 195 : 225;
        const t = {
          table: { widths: row.map(() => cw - 6.75), body: [row.map((it) => photoCell(it, cw, h)), row.map((it) => ({ text: it.caption, alignment: 'center', fontSize: 10, margin: [0, 3, 0, 3] }))] },
          layout: { ...LINE, paddingTop: () => 0, paddingBottom: () => 0 },
        };
        out.push({ ...center(t, cw * row.length, avail), unbreakable: true, margin: [0, 0, 0, 14] });
      }
      return { stack: out };
    }
    case 'scan': {
      const title = { text: b.title, fontSize: 10, margin: [8, 0, 0, 14] };
      if (b.missing) return { stack: [title, center({ table: { widths: [avail * 0.8], body: [[{ stack: [{ text: 'CUPS SCAN IMAGE MISSING', bold: true, color: '#C00000', fontSize: 12 }, { text: 'Pending Verification - upload and assign the scan image for this inspection point', fontSize: 9, color: '#C00000', margin: [0, 6, 0, 0] }], alignment: 'center', margin: [0, 200, 0, 200], fillColor: '#FFF4F4' }]] }, layout: LINE }, avail * 0.8 + 6.75, avail)], unbreakable: true };
      const t2 = b.direction ? { text: [{ text: ` ${b.direction === 'upstream' ? 'UPSTREAM' : 'DOWNSTREAM'} `, bold: true, color: '#FFFFFF', background: b.direction === 'upstream' ? ACCENT : NAVY, fontSize: 8 }, { text: '   ' + b.title, fontSize: 10 }], margin: [8, 0, 0, 8] } : title;
      return { stack: [t2, { image: b.img.dataUrl, fit: [avail * 0.95, b.half ? 300 : 590], alignment: 'center' }], unbreakable: true };
    }
    default: return null;
  }
}

// Colour-card legend: accent strip, level badge, range, 0-100 % scale.
function legendStrip(b, avail) {
  const n = b.cards.length, gap = 6, cw = (avail - gap * (n - 1)) / n, iw = cw - 12;
  const cell = (c) => ({
    fillColor: c.bg,
    stack: [
      { canvas: [{ type: 'rect', x: 0, y: 0, w: cw, h: 3, color: c.accent }] },
      { margin: [6, 3, 6, 4], stack: [
        { text: c.title.toUpperCase(), bold: true, fontSize: 6.5, color: shade(c.accent, -0.35), characterSpacing: 0.2 },
        { text: c.range, bold: true, fontSize: 8, color: '#1D2433', margin: [0, 1, 0, 0] },
        c.scale
          ? { canvas: [{ type: 'rect', x: 0, y: 0, w: iw, h: 3, r: 1.5, color: '#E3E7EE' }, { type: 'rect', x: (iw * Math.max(0, c.scale[0])) / 100, y: 0, w: Math.max(3, (iw * (Math.min(100, c.scale[1]) - Math.max(0, c.scale[0]))) / 100), h: 3, r: 1.5, color: c.accent }], margin: [0, 3, 0, 0] }
          : { text: ' ', fontSize: 3, margin: [0, 3, 0, 0] },
      ] },
    ],
  });
  const cells = [], widths = [];
  b.cards.forEach((c, i) => { if (i) { cells.push({ text: '' }); widths.push(gap - 0.01); } cells.push(cell(c)); widths.push(cw); });
  return { table: { widths, body: [cells] }, layout: { hLineWidth: () => 0, vLineWidth: () => 0, paddingLeft: () => 0, paddingRight: () => 0, paddingTop: () => 0, paddingBottom: () => 0 }, margin: [0, 0, 0, 6], unbreakable: true };
}

function legendCards(b, avail) {
  if (b.compact) return legendStrip(b, avail);
  const n = b.cards.length;
  const perRow = avail > 600 ? n : 3;
  const gap = 8;
  const rows = [];
  for (let i = 0; i < n; i += perRow) rows.push(b.cards.slice(i, i + perRow));
  const cw = (avail - gap * (perRow - 1)) / perRow;
  const card = (c) => {
    const iw = cw - 16;
    const badge = { width: 18, canvas: [{ type: 'ellipse', x: 8, y: 8, r1: 8, r2: 8, color: c.accent }], };
    const badgeTxt = c.icon === '✓'
      ? { width: 0, canvas: [{ type: 'polyline', points: [{ x: -14, y: 8 }, { x: -10.5, y: 11.5 }, { x: -4, y: 4.5 }], lineWidth: 1.8, lineColor: '#FFFFFF' }] }
      : { text: c.icon || String(c.level), bold: true, color: '#FFFFFF', fontSize: 8.5, alignment: 'center', relativePosition: { x: -18, y: 2.5 }, width: 18 };
    const scale = c.scale ? [
      { canvas: [
        { type: 'rect', x: 0, y: 0, w: iw, h: 6, r: 3, color: '#E3E7EE' },
        { type: 'rect', x: (iw * Math.max(0, c.scale[0])) / 100, y: 0, w: Math.max(4, (iw * (Math.min(100, c.scale[1]) - Math.max(0, c.scale[0]))) / 100), h: 6, r: 3, color: c.accent },
      ], margin: [0, 6, 0, 1] },
      { columns: [{ text: '0', width: '*' }, { text: '50', width: '*', alignment: 'center' }, { text: '100%', width: '*', alignment: 'right' }], fontSize: 6, color: '#8A94A6' },
    ] : [{ canvas: [{ type: 'rect', x: 0, y: 0, w: iw, h: 6, r: 3, color: c.accent, fillOpacity: 0.25 }], margin: [0, 6, 0, 1] }, { text: ' ', fontSize: 6 }];
    return {
      fillColor: c.bg,
      margin: [0, 0, 0, 0],
      stack: [
        { canvas: [{ type: 'rect', x: 0, y: 0, w: cw, h: 4, color: c.accent }] },
        { margin: [8, 7, 8, 8], stack: [
          { columns: [badge, badgeTxt, { width: '*', text: c.title.toUpperCase(), bold: true, fontSize: 8, color: shade(c.accent, -0.35), characterSpacing: 0.3, margin: [4, 3, 0, 0] }] },
          { text: c.range, bold: true, fontSize: 11, color: '#1D2433', margin: [0, 7, 0, 0] },
          ...scale,
          { text: c.meaning || '', fontSize: 8, color: '#344054', margin: [0, 5, 0, 0] },
          { canvas: [{ type: 'line', x1: 0, y1: 0, x2: iw, y2: 0, lineWidth: 0.4, lineColor: shade(c.accent, 0.5) }], margin: [0, 6, 0, 4] },
          { text: [{ text: 'ACTION  ', bold: true, color: shade(c.accent, -0.3), fontSize: 6.5, characterSpacing: 0.5 }, { text: c.action || '', fontSize: 7.5, color: '#1D2433' }] },
        ] },
      ],
    };
  };
  const out = rows.map((r) => {
    const cells = []; const widths = [];
    r.forEach((c, i) => { if (i) { cells.push({ text: '' }); widths.push(gap - 0.01); } cells.push(card(c)); widths.push(cw); });
    return { table: { widths, body: [cells] }, layout: { hLineWidth: () => 0, vLineWidth: () => 0, paddingLeft: () => 0, paddingRight: () => 0, paddingTop: () => 0, paddingBottom: () => 0 }, margin: [0, 0, 0, gap] };
  });
  return { stack: out, unbreakable: true };
}

function modernCover(b, avail) {
  const s = b.signers;
  const sig = (x) => (x.img ? { image: x.img.dataUrl, fit: [90, 30], alignment: 'center' } : { text: ' ', margin: [0, 10, 0, 10] });
  const w4 = [avail * 0.19, avail * 0.27, avail * 0.27, avail * 0.27].map((x) => x - 8);
  const headCell = (t) => ({ text: t, bold: true, color: '#FFFFFF', fillColor: NAVY, alignment: 'center', margin: [0, 4, 0, 4] });
  const lab = (t) => ({ text: t, bold: true, color: NAVY, fillColor: '#EEF2F8', margin: [4, 5, 4, 5] });
  const val = (t) => ({ text: t || '', alignment: 'center', margin: [0, 5, 0, 5] });
  // Cover v13 (user 2026-12-17 "buat lagi menarik, nampak modern"): full navy hero with an
  // A-scan style signal trace, logos in one white card, big title, report-no chip,
  // project details as tiles, then the approval block.
  const half = avail / 2;
  // white chip that hugs the logo (no spare white around it - user 2026-12-17)
  const logo = (l, name, ph, right) => {
    const P = 7;
    let iw = 120, ih = 34;
    if (l) { const k = Math.min(160 / (l.width || 160), 46 / (l.height || 46)); iw = (l.width || 160) * k; ih = (l.height || 46) * k; }
    const cw = iw + P * 2, ch = ih + P * 2, x0 = right ? half - cw : 0;
    const inner = l ? { image: l.dataUrl, width: iw, height: ih, relativePosition: { x: x0 + P, y: -ch + P } }
      : { text: b.draft || !name ? `${ph} LOGO` : name, width: cw, alignment: 'center', fontSize: b.draft || !name ? 6.5 : 11, bold: true, color: b.draft || !name ? '#A7AFBD' : NAVY, characterSpacing: 1, relativePosition: { x: x0, y: -ch / 2 - 5 } };
    return { width: half, stack: [{ canvas: [{ type: 'rect', x: x0, y: 0, w: cw, h: ch, r: 5, color: '#FFFFFF' }] }, inner] };
  };
  const eyebrow = [b.info[1][1] && b.info[1][1] !== 'Pending Verification' ? b.info[1][1] : '', 'CUPS INSPECTION'].filter(Boolean).join('   ·   ');
  const repNo = (b.info.find(([k]) => k === 'Report No.') || [])[1] || '';
  const tiles = b.info.filter(([k]) => k !== 'Report No.' && k !== 'Inspection Contractor'); // no contractor on any cover (user 2026-12-17)
  const tile = ([k, v]) => ({ stack: [
    { text: k.toUpperCase(), fontSize: 6.8, bold: true, color: '#667085', characterSpacing: 0.9 },
    { text: v || '-', fontSize: 10, bold: true, color: NAVY, margin: [0, 4, 0, 0] },
  ], margin: [9, 7, 6, 7] });
  const rows = []; for (let r = 0; r < tiles.length; r += 3) rows.push([0, 1, 2].map((c) => (tiles[r + c] ? tile(tiles[r + c]) : { text: '' })));
  const approval = (w) => ({ table: { widths: w, body: [
    [{ text: '', fillColor: NAVY }, headCell('Prepared'), headCell('Reviewed'), headCell('Approved')],
    [lab('Name'), val(s.prepared.name), val(s.reviewed.name), val(s.approved.name)],
    [lab('Position'), val(s.prepared.position), val(s.reviewed.position), val(s.approved.position)],
    [{ ...lab('Sign'), margin: [4, 14, 4, 14] }, sig(s.prepared), sig(s.reviewed), sig(s.approved)],
  ] }, layout: MLINE, unbreakable: true });
  const titleTwo = b.modernTitle.replace(' Report', '\nReport');
  if (b.coverStyle === 'split') {
    // Split: navy side column with the title, white right side with logos, details and approval
    const RX = 258, RW = A4.w - RX - 40;
    const lg = (l, name, ph) => (l ? { image: l.dataUrl, fit: [128, 44] } : { text: b.draft || !name ? `${ph} LOGO` : name, fontSize: b.draft || !name ? 7 : 12, bold: true, color: b.draft || !name ? '#A7AFBD' : NAVY, characterSpacing: 1, margin: [0, 14, 0, 14] });
    const item = ([k, v]) => ({ stack: [{ text: k.toUpperCase(), fontSize: 6.8, bold: true, color: '#667085', characterSpacing: 0.9 }, { text: v || '-', fontSize: 10.5, bold: true, color: NAVY, margin: [0, 3, 0, 0] }], margin: [0, 0, 8, 18] });
    const rw4 = [RW * 0.2, RW * 0.8 / 3, RW * 0.8 / 3, RW * 0.8 / 3].map((x) => x - 8);
    return { stack: [
      { absolutePosition: { x: 36, y: 70 }, columns: [{ width: 172, stack: [
        { text: eyebrow.toUpperCase(), fontSize: 7.5, bold: true, color: '#7FB2FF', characterSpacing: 1.6, lineHeight: 1.4 },
        { text: titleTwo, fontSize: 30, bold: true, color: '#FFFFFF', lineHeight: 1.05, margin: [0, 14, 0, 0] },
        { text: b.modernSub, fontSize: 10.5, color: '#C9D6EA', margin: [0, 14, 0, 0], lineHeight: 1.25 },
        { text: 'REPORT NO.', fontSize: 7, bold: true, color: '#7FB2FF', characterSpacing: 1.2, margin: [0, 230, 0, 4] },
        { text: repNo, fontSize: 10.5, bold: true, color: '#FFFFFF' },
      ] }] },
      { absolutePosition: { x: RX, y: 54 }, columns: [{ width: RW, stack: [
        { columns: [{ width: RW / 2, ...lg(b.clientLogo, b.clientName, 'CLIENT'), alignment: 'left' }, { width: RW / 2, ...lg(b.contractorLogo, b.contractorName, 'CONTRACTOR'), alignment: 'right' }] },
        { canvas: [{ type: 'line', x1: 0, y1: 0, x2: RW, y2: 0, lineWidth: 0.6, lineColor: '#D0D5DD' }], margin: [0, 30, 0, 70] },
        { text: 'PROJECT DETAILS', fontSize: 8, bold: true, color: '#3D8BFF', characterSpacing: 1.4, margin: [0, 0, 0, 14] },
        { columns: [{ width: '*', stack: tiles.filter((_, i) => i % 2 === 0).map(item) }, { width: '*', stack: tiles.filter((_, i) => i % 2 === 1).map(item) }] },
        { text: 'DOCUMENT APPROVAL', fontSize: 8, bold: true, color: '#3D8BFF', characterSpacing: 1.4, margin: [0, 50, 0, 8] },
        { ...approval(rw4), fontSize: 8.5 },
      ] }] },
    ] };
  }
  if (b.coverStyle === 'formal') {
    // Formal centred cover (user 2026-12-17 reference layout): logos, centred title block,
    // status badge, 4-column info table, approval table. Plain white page.
    const f = b.formal;
    const lg = (l, name, ph, al) => (l ? { width: 200, image: l.dataUrl, fit: [150, 46], alignment: al } : { width: 200, text: b.draft || !name ? `${ph} LOGO` : name, fontSize: b.draft || !name ? 7 : 11, bold: true, color: b.draft || !name ? '#A7AFBD' : NAVY, characterSpacing: 1, alignment: al, margin: [0, 14, 0, 0] });
    const C = (t, o = {}) => ({ text: t, alignment: 'center', ...o });
    const L = (t) => ({ text: t, bold: true, fontSize: 9, color: '#1D2939', fillColor: '#E6EBF2', margin: [8, 8, 4, 8] });
    const V = (t) => ({ text: t || '-', fontSize: 9, color: '#1D2939', margin: [8, 8, 4, 8] });
    const body = f.rows.map((r) => (r.length === 2 ? [L(r[0]), { ...V(r[1]), colSpan: 3 }, {}, {}] : [L(r[0]), V(r[1]), L(r[2]), V(r[3])]));
    const grid = { hLineWidth: () => 0.6, vLineWidth: () => 0.6, hLineColor: () => '#98A2B3', vLineColor: () => '#98A2B3', paddingLeft: () => 0, paddingRight: () => 0, paddingTop: () => 0, paddingBottom: () => 0 };
    const H = (t) => ({ text: t, bold: true, fontSize: 8.5, color: '#FFFFFF', fillColor: '#0B3A6E', alignment: 'center', margin: [0, 6, 0, 6] });
    const RL = (t) => ({ text: t, bold: true, fontSize: 8.5, color: '#1D2939', fillColor: '#E6EBF2', margin: [6, 6, 4, 6] });
    const RV = (t) => ({ text: t || '', fontSize: 8.5, alignment: 'center', margin: [2, 6, 2, 6] });
    const aw = [avail * 0.2, avail * 0.8 / 3, avail * 0.8 / 3, avail * 0.8 / 3];
    // Cover blocks are placed absolutely, so estimate how tall the wrapped text gets: long client /
    // platform names must push the blocks apart instead of overlapping (bug 2026-12-17).
    const lines = (t, w, pt) => Math.max(1, Math.ceil((String(t || '').length * pt * 0.55) / Math.max(20, w - 14)));
    const rowH = (r) => (r.length === 2 ? lines(r[1], avail * 0.82, 9) : Math.max(lines(r[0], avail * 0.18, 9), lines(r[1], avail * 0.32, 9), lines(r[2], avail * 0.18, 9), lines(r[3], avail * 0.32, 9))) * 11.5 + 16.5;
    const infoH = f.rows.reduce((t, r) => t + rowH(r), 0);
    const titleH = 202 + (f.line ? 30 : 0) + (lines(f.technique, avail, 15) - 1) * 18 + (lines(f.scope, avail, 13) - 1) * 16 + (lines(f.platform, avail, 13) - 1) * 16;
    const need = titleH + 20 + infoH + 22;
    let titleY = 175, signY = 612; // normal layout
    if (titleY + need > signY) titleY = Math.max(110, signY - need); // long text: lift the title first
    if (titleY + need > signY) signY = Math.min(652, titleY + need); // then let the sign-off box slide down
    const infoY = signY - 22 - infoH;
    const sigBig = (x) => (x.img ? { image: x.img.dataUrl, fit: [110, 46], alignment: 'center', margin: [0, 4, 0, 4] } : { text: ' ', margin: [0, 20, 0, 20] });
    return { stack: [
      { absolutePosition: { x: 45, y: 36 }, columns: [lg(b.clientLogo, b.clientName, 'CLIENT', 'left'), { width: '*', text: '' }, lg(b.contractorLogo, b.contractorName, 'CONTRACTOR', 'right')] },
      { absolutePosition: { x: 45, y: titleY }, columns: [{ width: avail, stack: [
        C(f.heading, { fontSize: 26, bold: true, color: '#101828' }),
        C(f.technique, { fontSize: 15, bold: true, color: '#0B3A6E', characterSpacing: 0.6, margin: [0, 22, 0, 0] }),
        C('on', { fontSize: 10, color: '#667085', margin: [0, 18, 0, 0] }),
        C(f.scope, { fontSize: 13, bold: true, color: '#101828', margin: [0, 18, 0, 0] }),
        C('at', { fontSize: 10, color: '#667085', margin: [0, 18, 0, 0] }),
        C(f.platform, { fontSize: 13, bold: true, color: '#101828', margin: [0, 18, 0, 0] }),
        ...(f.line ? [C(f.line, { fontSize: 10, bold: true, color: '#0B3A6E', margin: [0, 18, 0, 0] })] : []),
        // PRELIMINARY / FINAL badge removed (user 2026-12-17 "ni buang")
      ] }] },
      // project info sits right above the sign-off box (user 2026-12-17: no big empty gap between them)
      { absolutePosition: { x: 45, y: infoY }, columns: [{ width: avail, table: { widths: [avail * 0.18, avail * 0.32, avail * 0.18, avail * 0.32].map((w) => w - 1.2), body }, layout: grid }] },
      // sign-off box sits low on the page (user 2026-12-17 "align dekat bawah sikit")
      { absolutePosition: { x: 45, y: signY }, columns: [{ width: avail, table: { widths: aw.map((w) => w - 1.2), body: [
        [H(''), H('Prepared by'), H('Reviewed by'), H('Approved by')],
        [RL('Name'), RV(s.prepared.name), RV(s.reviewed.name), RV(s.approved.name)],
        [RL('Position'), RV(s.prepared.position), RV(s.reviewed.position), RV(s.approved.position)],
        [RL('Date'), RV(fmtSignDate(s.prepared.date)), RV(fmtSignDate(s.reviewed.date)), RV(fmtSignDate(s.approved.date))], // blank = write by hand (user 2026-12-17)
        [{ ...RL('Sign'), margin: [6, 24, 4, 24] }, sigBig(s.prepared), sigBig(s.reviewed), sigBig(s.approved)], // taller sign row (user 2026-12-17)
      ] }, layout: grid }] },
    ] };
  }
  if (b.coverStyle === 'white') {
    // White (user 2026-12-17 "warna ni dah cantik"): white page with ultrasonic wavefront arcs,
    // navy title; project details stacked vertically in one table (report no. first, no contractor)
    const det = [['Report No.', repNo], ...tiles.filter(([k]) => k !== 'Inspection Contractor')];
    const lg = (l, name, ph, al) => (l ? { width: 180, image: l.dataUrl, fit: [160, 48], alignment: al } : { width: 180, text: b.draft || !name ? `${ph} LOGO` : name, fontSize: b.draft || !name ? 7 : 12, bold: true, color: b.draft || !name ? '#A7AFBD' : NAVY, characterSpacing: 1, alignment: al, margin: [0, 16, 0, 0] });
    const dk = b.coverTint === 'navy'; // dark navy title area (user 2026-12-17 "biru gelap macam sebelum ni")
    return { stack: [
      { absolutePosition: { x: 45, y: 40 }, columns: [lg(b.clientLogo, b.clientName, 'CLIENT', 'left'), { width: '*', text: '' }, lg(b.contractorLogo, b.contractorName, 'CONTRACTOR', 'right')] },
      { absolutePosition: { x: 45, y: 160 }, columns: [{ width: avail, stack: [
        { text: eyebrow.toUpperCase(), fontSize: 8.5, bold: true, color: dk ? '#7FB2FF' : '#3D8BFF', characterSpacing: 2, margin: [22, 0, 0, 10] },
        { text: titleTwo, fontSize: 38, bold: true, color: dk ? '#FFFFFF' : '#0E2140', lineHeight: 1.0, margin: [22, 0, 0, 0] },
        { text: b.modernSub, fontSize: 12, color: dk ? '#C9D6EA' : '#475467', margin: [22, 14, 0, 0] },
        // report information block, three layouts (user 2026-12-17: darker background, "not project details")
        // no heading above the block (user 2026-12-17 "takyah tulis report information")
        { text: '', margin: [0, 28, 0, 0] },
        coverDetails(b.coverDetails || 'rows', det, avail, COVER_TINTS[b.coverTint] ? '#FFFFFF' : null, dk ? '#3D8BFF' : null),
      ] }] },
      { absolutePosition: { x: 45, y: 520 }, columns: [{ width: avail, stack: [
        { text: 'DOCUMENT APPROVAL', bold: true, fontSize: 8.5, color: NAVY, characterSpacing: 1.2, margin: [0, 6, 0, 8] },
        { ...approval(w4), unbreakable: false, fillColor: '#FFFFFF' },
      ] }] },
    ] };
  }
  if (b.coverStyle === 'minimal') {
    // inspection contractor not listed on the cover (user 2026-12-17)
    const tiles4 = tiles.filter(([k]) => k !== 'Inspection Contractor');
    // Logos on the white strip; title on the blueprint panel; details + approval on the light base
    const lg = (l, name, ph, al) => (l ? { width: 180, image: l.dataUrl, fit: [160, 48], alignment: al } : { width: 180, text: b.draft || !name ? `${ph} LOGO` : name, fontSize: b.draft || !name ? 7 : 12, bold: true, color: b.draft || !name ? '#A7AFBD' : NAVY, characterSpacing: 1, alignment: al, margin: [0, 16, 0, 0] });
    const tag = (t, x, y, col = '#8FB4E8') => ({ text: t, absolutePosition: { x, y }, fontSize: 6, bold: true, color: col, characterSpacing: 1 });
    return { stack: [
      { absolutePosition: { x: 45, y: 40 }, columns: [lg(b.clientLogo, b.clientName, 'CLIENT', 'left'), { width: '*', text: '' }, lg(b.contractorLogo, b.contractorName, 'CONTRACTOR', 'right')] },
      { absolutePosition: { x: 45, y: 150 }, columns: [{ width: avail, stack: [
        { text: eyebrow.toUpperCase(), fontSize: 8, bold: true, color: '#7FB2FF', characterSpacing: 2 },
        { text: titleTwo, fontSize: 34, bold: true, color: '#FFFFFF', lineHeight: 1.02, margin: [0, 12, 0, 0] },
        { text: b.modernSub, fontSize: 11, color: '#C9D6EA', margin: [0, 12, 0, 0], lineHeight: 1.2 },
        { margin: [0, 20, 0, 0], table: { widths: [112, 206], body: [['Report No.', repNo], ...tiles4].map(([k, v]) => [
        { text: k.toUpperCase(), fontSize: 6.8, bold: true, color: '#7FB2FF', characterSpacing: 0.9, margin: [10, 7, 4, 5] },
        { text: v || '-', fontSize: 10, bold: true, color: '#FFFFFF', margin: [4, 5, 6, 5] },
      ]) }, layout: { hLineWidth: () => 0.6, vLineWidth: (i) => (i === 0 ? 3 : 0), vLineColor: () => '#3D8BFF', hLineColor: () => '#2A4A78', fillColor: () => '#13294B', paddingLeft: () => 0, paddingRight: () => 0, paddingTop: () => 0, paddingBottom: () => 0 } },
      ] }] },
      // project details inside the navy panel, under the report no. (user 2026-12-17)
      { absolutePosition: { x: 45, y: 552 }, columns: [{ width: avail, stack: [
        { text: 'DOCUMENT APPROVAL', bold: true, fontSize: 8.5, color: NAVY, characterSpacing: 1.2, margin: [0, 6, 0, 8] },
        { ...approval(w4), unbreakable: false },
      ] }] },
    ] };
  }
  return {
    absolutePosition: { x: 45, y: 46 },
    stack: [
      { columns: [logo(b.clientLogo, b.clientName, 'CLIENT'), logo(b.contractorLogo, b.contractorName, 'CONTRACTOR', true)], columnGap: 0 },
      { text: eyebrow.toUpperCase(), fontSize: 8.5, bold: true, color: '#7FB2FF', characterSpacing: 2, margin: [0, 92, 0, 10] },
      { text: b.modernTitle.replace(' Report', '\nReport'), fontSize: 38, bold: true, color: '#FFFFFF', lineHeight: 1.02 },
      { text: b.modernSub, fontSize: 12.5, color: '#C9D6EA', margin: [0, 14, 0, 0] },
      { columns: [{ width: 'auto', table: { body: [[
        { text: 'REPORT NO.', fontSize: 7, bold: true, color: '#0B1B33', characterSpacing: 1, fillColor: '#7FB2FF', margin: [8, 5, 8, 4] },
        { text: repNo, fontSize: 10.5, bold: true, color: '#FFFFFF', fillColor: '#1E3A66', margin: [10, 4, 12, 4] },
      ]] }, layout: 'noBorders' }], margin: [0, 20, 0, 0] },
      { table: { widths: [avail / 3 - 2.5, avail / 3 - 2.5, avail / 3 - 2.5], body: rows }, layout: { hLineWidth: (i) => (i === 0 ? 0 : 0.6), vLineWidth: (i) => (i === 0 ? 3 : 0.6), vLineColor: (i) => (i === 0 ? '#3D8BFF' : '#E4E7EC'), hLineColor: () => '#E4E7EC', fillColor: () => '#F7F9FC', paddingLeft: () => 0, paddingRight: () => 0, paddingTop: () => 0, paddingBottom: () => 0 }, margin: [0, 122, 0, 0] },
      { text: 'DOCUMENT APPROVAL', bold: true, fontSize: 8.5, color: NAVY, characterSpacing: 1.2, margin: [0, 22, 0, 6] },
      { table: { widths: w4, body: [
        [{ text: '', fillColor: NAVY }, headCell('Prepared'), headCell('Reviewed'), headCell('Approved')],
        [lab('Name'), val(s.prepared.name), val(s.reviewed.name), val(s.approved.name)],
        [lab('Position'), val(s.prepared.position), val(s.reviewed.position), val(s.approved.position)],
        [{ ...lab('Sign'), margin: [4, 14, 4, 14] }, sig(s.prepared), sig(s.reviewed), sig(s.approved)],
      ] }, layout: MLINE, unbreakable: true },
    ],
  };
}


// Cover "report information" block for the white cover: slate rows, navy panel, or a card grid.
function coverDetails(style, det, avail, card, bar) {
  const Z = { paddingLeft: () => 0, paddingRight: () => 0, paddingTop: () => 0, paddingBottom: () => 0 };
  if (style === 'grid') {
    const [rep, ...rest] = det;
    const cell = ([k, v], big) => ({ stack: [
      { text: k.toUpperCase(), fontSize: 6.8, bold: true, color: '#5B6B82', characterSpacing: 0.9 },
      { text: v || '-', fontSize: big ? 15 : 10.5, bold: true, color: '#0E2140', margin: [0, 3, 0, 0] },
    ], fillColor: card || '#E3E9F2', margin: [16, 9, 10, 9] });
    const rows = [[{ ...cell(rep, true), colSpan: 2 }, {}]];
    for (let i = 0; i < rest.length; i += 2) rows.push([cell(rest[i]), rest[i + 1] ? cell(rest[i + 1]) : { text: '', fillColor: card || '#E3E9F2' }]);
    return { table: { widths: [avail / 2 - 3, avail / 2 - 3], body: rows }, layout: { ...Z, hLineWidth: (i) => (i === 0 || i === rows.length ? 0 : 1.5), vLineWidth: (i) => (i === 0 ? 6 : i === 1 ? 1.5 : 0), vLineColor: (i) => (i === 0 ? bar || '#0E2140' : card ? '#D9E2EE' : '#FFFFFF'), hLineColor: () => (card ? '#D9E2EE' : '#FFFFFF') } };
  }
  if (style === 'rows') {
    // plain label | value rows, no fill and no row lines (user 2026-12-17 "susunan tulisan macam ni")
    const dk = !!bar;
    return { table: { widths: [130, avail - 136], body: det.map(([k, v]) => [
      { text: k.toUpperCase(), fontSize: 7, bold: true, color: dk ? '#8FB4E8' : '#667085', characterSpacing: 1, margin: [16, 7, 4, 5] },
      { text: v || '-', fontSize: 11, bold: true, color: dk ? '#FFFFFF' : '#0E2140', margin: [4, 5, 6, 5] },
    ]) }, layout: { ...Z, hLineWidth: () => 0, vLineWidth: (i) => (i === 0 ? 6 : 0), vLineColor: () => bar || '#0E2140' } };
  }
  const navy = style === 'navy';
  return { table: { widths: [140, avail - 146], body: det.map(([k, v]) => [
    { text: k.toUpperCase(), fontSize: 6.8, bold: true, color: navy ? '#8FB4E8' : '#5B6B82', characterSpacing: 0.9, margin: [16, 8, 4, 6] },
    { text: v || '-', fontSize: 10.5, bold: true, color: navy ? '#FFFFFF' : '#0E2140', margin: [4, 6, 10, 6] },
  ]) }, layout: { ...Z, hLineWidth: (i) => (i === 0 || i === det.length ? 0 : 0.8), hLineColor: () => (navy ? '#1F3A63' : '#FFFFFF'), vLineWidth: (i) => (i === 0 ? 6 : 0), vLineColor: () => (navy ? '#3D8BFF' : bar || '#0E2140'), fillColor: () => (navy ? '#0E2140' : card || '#E3E9F2') } };
}

// Cover backgrounds, one per cover style (user picks in Report & Export).
const COVER_TINTS = { white: null, ice: '#EEF3F9', sky: '#E3EDFB', steel: '#D9E2EE', navy: '#0E2140' }; // title-area colour on the white cover (user 2026-12-17)
function coverBackground(style, size, tint) {
  const W = size.width, H = size.height;
  if (style === 'formal') return [];
  const foot = { type: 'rect', x: 0, y: H - 40, w: W, h: 40, color: '#0E2140' };
  if (style === 'split') return [
    { type: 'rect', x: 0, y: 0, w: 228, h: H, color: '#0E2140' },
    { type: 'polyline', closePath: true, points: [{ x: 0, y: H * 0.62 }, { x: 228, y: H * 0.5 }, { x: 228, y: H }, { x: 0, y: H }], color: '#13294B' },
    ...[0, 1, 2, 3, 4, 5].map((i) => ({ type: 'ellipse', x: 228, y: H * 0.5, r1: 40 + i * 32, r2: 40 + i * 32, lineWidth: 0.6, lineColor: i % 2 ? '#1F3A63' : '#24467A' })),
    { type: 'rect', x: 0, y: 0, w: 228, h: 0.1, color: '#0E2140' },
    { type: 'rect', x: 228, y: 0, w: 5, h: H, color: '#3D8BFF' },
    { type: 'rect', x: 233, y: 0, w: W - 233, h: H, color: '#FFFFFF' },
    { type: 'rect', x: 233, y: H - 40, w: W - 233, h: 40, color: '#F3F5F9' },
  ];
  if (style === 'white') return [
    ...(COVER_TINTS[tint] ? [{ type: 'rect', x: 0, y: 118, w: W, h: 500 - 118, color: COVER_TINTS[tint] }] : []),
    // wavefront arcs removed (user 2026-12-17 "logo bulat ni xpayah")
    ...(COVER_TINTS[tint] ? [] : [{ type: 'line', x1: 45, y1: 118, x2: W - 45, y2: 118, lineWidth: 0.6, lineColor: '#D0D5DD' }]),
    { type: 'rect', x: 45, y: 182, w: 6, h: 118, color: tint === 'navy' ? '#3D8BFF' : '#0E2140' },
    { type: 'rect', x: 0, y: 500, w: W, h: H - 500, color: '#F3F5F9' },
    foot,
  ];
  if (style === 'minimal') {
    // white logo strip on top, then a navy "blueprint" panel with a line drawing of a pipe on a
    // pipe support, the CUPS probe and its beam path to the contact zone (user 2026-12-17)
    const T = 118, B = 520;
    return [
      { type: 'line', x1: 45, y1: T, x2: W - 45, y2: T, lineWidth: 0.6, lineColor: '#D0D5DD' },
      { type: 'rect', x: 0, y: T, w: W, h: B - T, color: '#0E2140' },
      // background grid and pipe-support drawing removed (user 2026-12-17): plain navy panel
      { type: 'rect', x: 0, y: B, w: W, h: 4, color: '#3D8BFF' },
      { type: 'rect', x: 0, y: B + 4, w: W, h: H - B - 4, color: '#F3F5F9' },
      foot,
    ];
  }
  // 'hero' (v13)
  return [
    { type: 'rect', x: 0, y: 0, w: W, h: 470, color: '#0E2140' },
    { type: 'polyline', closePath: true, points: [{ x: W * 0.52, y: 0 }, { x: W, y: 0 }, { x: W, y: 470 }, { x: W * 0.78, y: 470 }], color: '#13294B' },
    ...Array.from({ length: 15 }, (_, i) => ({ type: 'line', x1: W * 0.55 + i * 18, y1: 140, x2: W * 0.55 + i * 18, y2: 455, lineWidth: 0.4, lineColor: '#1F3A63' })),
    ...Array.from({ length: 9 }, (_, i) => ({ type: 'line', x1: W * 0.55, y1: 140 + i * 39, x2: W, y2: 140 + i * 39, lineWidth: 0.4, lineColor: '#1F3A63' })),
    { type: 'polyline', points: coverTrace(W, 440), lineWidth: 3, lineColor: '#1B4C8F' },
    { type: 'polyline', points: coverTrace(W, 440), lineWidth: 1.1, lineColor: '#5FA2FF' },
    { type: 'rect', x: 0, y: 470, w: W, h: 4, color: '#3D8BFF' },
    foot,
  ];
}

// A-scan style trace for the cover hero (deterministic).
function coverTrace(w, base) {
  const pts = [];
  for (let x = 0; x <= w; x += 2.5) {
    const n = Math.sin(x * 0.9) * Math.sin(x * 0.37 + 1.3) * 2.2;
    const e1 = 46 * Math.exp(-(((x - w * 0.42) / 9) ** 2)) * Math.abs(Math.sin(x * 0.8));
    const e2 = 22 * Math.exp(-(((x - w * 0.71) / 7) ** 2)) * Math.abs(Math.sin(x * 0.9));
    const e3 = 12 * Math.exp(-(((x - w * 0.16) / 6) ** 2)) * Math.abs(Math.sin(x));
    pts.push({ x, y: base - Math.abs(n) - e1 - e2 - e3 });
  }
  return pts;
}

function cover(b, avail, topMargin) {
  if (MOD) return modernCover(b, avail);
  const logos = b.logos.map((l) => (l ? { image: l.dataUrl, fit: [210, 85], alignment: 'center', margin: [0, 0, 0, 22] } : { text: '[logo]', color: '#AAAAAA', alignment: 'center', margin: [0, 30, 0, 40] }));
  const s = b.signers;
  const sigCell = (x) => (x.img ? { image: x.img.dataUrl, fit: [95, 32], alignment: 'center' } : { text: '', margin: [0, 14, 0, 14] });
  const rows = [
    [{ text: '' }, { text: 'Prepared', bold: true }, { text: 'Reviewed', bold: true }, { text: 'Approved', bold: true }],
    [{ text: 'Name', bold: true }, { text: s.prepared.name }, { text: s.reviewed.name }, { text: s.approved.name }],
    [{ text: 'Position', bold: true }, { text: s.prepared.position }, { text: s.reviewed.position }, { text: s.approved.position }],
    [{ text: 'Sign', bold: true, margin: [0, 12, 0, 0] }, sigCell(s.prepared), sigCell(s.reviewed), sigCell(s.approved)],
  ].map((r) => r.map((c) => ({ alignment: 'center', fontSize: 10, ...c })));
  // Absolutely positioned so the cover layout is independent of the
  // header margin used by the other pages.
  return {
    absolutePosition: { x: 45, y: 80 },
    stack: [
      ...logos,
      { text: b.title.filter(Boolean).join('\n'), fontSize: 22, alignment: 'center', lineHeight: 1.1, margin: [0, 18, 0, 30] },
      { text: b.subtitle.slice(0, 3).join('\n\n'), fontSize: 13, alignment: 'center', lineHeight: 1.05, margin: [0, 0, 0, 14] },
      { text: b.subtitle[3], fontSize: 13, alignment: 'center', margin: [0, 0, 0, 30] },
      { text: b.reportNo, fontSize: 15, alignment: 'center', margin: [0, 0, 0, 16] },
      { text: b.dateLine, fontSize: 10.5, alignment: 'center', margin: [0, 0, 0, 30] },
      { table: { widths: [avail * 0.22 - 6.75, avail * 0.26 - 6.75, avail * 0.26 - 6.75, avail * 0.26 - 6.75], body: rows }, layout: { ...LINE, hLineWidth: (i) => 0.75, vLineWidth: (i) => 0.75, hLineColor: (i) => '#000', defaultBorder: true }, unbreakable: true },
    ],
  };
}

export async function renderPdf(model) {
  const pdfMake = await getPdfMake();
  const dd = buildDocDefinition(model);
  return new Promise((resolve, reject) => {
    try { pdfMake.createPdf(dd).getBlob((blob) => resolve(blob)); } catch (e) { reject(e); }
  });
}
