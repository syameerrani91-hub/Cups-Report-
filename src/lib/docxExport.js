// Renders the report model to an editable Word document (.docx).
import {
  Document, Packer, Paragraph, TextRun, Table, TableRow, TableCell, WidthType, ImageRun, Header, Footer,
  AlignmentType, PageNumber, PageBreak, TableLayoutType, PageOrientation, BorderStyle, ShadingType, VerticalAlign, Bookmark, PageReference, UnderlineType,
} from 'docx';
import { dataUrlToBytes, fit } from './images.js';
import { tint } from './color.js';

const TW = 20; // twips per pt
const PX = 96 / 72; // docx image px per pt
const A4 = { w: 595.28, h: 841.89 };
const M = { l: 45, r: 45, b: 50 };
const FONT = 'Tahoma';
const hex = (c) => { if (!c) return undefined; let h = c.replace('#', '').toUpperCase(); if (h.length === 3) h = h.split('').map((x) => x + x).join(''); return h; };
const border = { style: BorderStyle.SINGLE, size: 6, color: '000000' };
const NAVY = '#13294B', ACCENT = '#2B6CB0';
let MOD = false;
const NONE = { style: BorderStyle.NONE, size: 0, color: 'FFFFFF' };
const noBorders = { top: NONE, bottom: NONE, left: NONE, right: NONE };
const mb = { style: BorderStyle.SINGLE, size: 4, color: 'C5CCD8' };
const mBorders = { top: mb, bottom: mb, left: { ...mb, color: 'DDE2EA' }, right: { ...mb, color: 'DDE2EA' } };
const shade = (f) => (f ? { fill: hex(f), type: ShadingType.CLEAR, color: 'auto' } : undefined);
const borders = { top: border, bottom: border, left: border, right: border };

const run = (text, o = {}) => new TextRun({ text: String(text ?? ''), font: FONT, size: Math.round((o.size || 10) * 2), bold: !!o.bold, color: hex(o.color), underline: o.underline ? { type: UnderlineType.SINGLE } : undefined });
const para = (children, o = {}) => new Paragraph({ children, alignment: o.align || AlignmentType.LEFT, spacing: { after: (o.after ?? 120), before: o.before || 0, line: o.line || 300 }, indent: o.indent ? { left: o.indent * TW } : undefined, bullet: o.bullet ? { level: 0 } : undefined, keepNext: !!o.keepNext });
const ALIGN = { center: AlignmentType.CENTER, left: AlignmentType.LEFT, right: AlignmentType.RIGHT, justify: AlignmentType.JUSTIFIED };

function img(i, maxWpt, maxHpt) {
  if (!i) return null;
  const f = fit(i.width, i.height, maxWpt * PX, maxHpt * PX);
  return new ImageRun({ type: i.type === 'png' ? 'png' : 'jpg', data: dataUrlToBytes(i.dataUrl), transformation: { width: f.width, height: f.height } });
}

function cellParas(c, size, align, keep) {
  const a = ALIGN[c.align || align] || AlignmentType.CENTER;
  if (c.pageRef) return [new Paragraph({ alignment: a, children: [new PageReference(c.pageRef)] })];
  if (c.pill) {
    // soft "pill": shaded bold run padded with non-breaking spaces
    const out = [new Paragraph({ alignment: a, keepNext: !!keep, spacing: { after: 0, before: 0 }, children: [new TextRun({ text: `\u00A0\u00A0${c.text}\u00A0\u00A0`, font: FONT, size: Math.round(((c.size || size) - 0.5) * 2), bold: true, color: hex(c.pill.fg), shading: { type: ShadingType.CLEAR, color: 'auto', fill: hex(c.pill.bg) } })] })];
    return out;
  }
  const lines = c.runs ? [c.runs] : String(c.text ?? '').split('\n').map((t) => [{ text: t }]);
  const ps = lines.map((rs) => new Paragraph({ alignment: a, keepNext: !!keep, spacing: { after: 0, before: 0 }, children: rs.map((r) => run(r.text, { size: c.size || size, bold: c.bold, color: r.color || c.color })) }));
  if (c.sub) ps.push(new Paragraph({ alignment: a, spacing: { after: 0, before: 20 }, children: [run(c.sub, { size: (c.size || size) - 1, color: '#667085' })] }));
  if (c.bar) {
    // small text gauge: filled / empty blocks on a 0-100% scale (10 steps)
    const a0 = Math.round(Math.max(0, +c.bar.from || 0) / 10), z0 = Math.max(a0 + 1, Math.round(Math.min(100, +c.bar.to || 0) / 10));
    const seg = (t, col) => new TextRun({ text: t, font: FONT, size: 10, color: hex(col) });
    ps.push(new Paragraph({ alignment: a, spacing: { after: 0, before: 30 }, children: [seg('\u25AC'.repeat(a0), '#EAECF0'), seg('\u25AC'.repeat(z0 - a0), c.bar.color), seg('\u25AC'.repeat(Math.max(0, 10 - z0)), '#EAECF0')] }));
  }
  return ps;
}

function table(b, avail) {
  const total = b.fullWidth ? avail : Math.min(avail, b.maxWidth || avail);
  const sum = b.widths.reduce((a, x) => a + x, 0);
  const widths = b.widths.map((x) => Math.round((x / sum) * total * TW));
  const size = b.size || 9;
  const ledger = b.style === 'ledger';
  const nb = { style: BorderStyle.NONE, size: 0, color: 'FFFFFF' };
  const vl = { style: BorderStyle.SINGLE, size: 4, color: 'D9DEE6' };
  const lb = (isHeader) => ({ top: isHeader ? vl : nb, left: vl, right: vl, bottom: isHeader ? { style: BorderStyle.SINGLE, size: 12, color: hex(NAVY) } : { style: BorderStyle.SINGLE, size: 4, color: 'EAECF0' } });
  const mk = (row, isHeader, rowIdx = 0) => {
    const cells = [];
    for (let i = 0; i < row.length; i++) {
      let c = row[i];
      if (ledger) {
        if (isHeader) c = { ...c, text: String(c.text || '').toUpperCase(), bold: true, color: '#475467', size: 7, fill: '#F5F7FA' };
        cells.push(new TableCell({ children: cellParas(c, size, b.align || 'left', b.keep), width: { size: widths[i], type: WidthType.DXA }, shading: c.fill ? { fill: hex(c.fill), type: ShadingType.CLEAR, color: 'auto' } : undefined, verticalAlign: VerticalAlign.CENTER, borders: lb(isHeader), margins: { top: 80, bottom: 80, left: 80, right: 80 } }));
        continue;
      }
      if (MOD && isHeader && (!c.fill || c.fill === '#D9D9D9')) c = { ...c, fill: NAVY, color: '#FFFFFF', bold: true, runs: c.runs && c.runs.map((r) => ({ ...r, color: '#FFFFFF' })) };
      else if (MOD && !isHeader && !c.fill && rowIdx % 2 === 1) c = { ...c, fill: '#F4F6FA' };
      const span = c.colSpan || 1;
      cells.push(new TableCell({
        children: cellParas(c, size, isHeader ? 'center' : b.align || 'left', b.keep),
        columnSpan: span > 1 ? span : undefined,
        width: { size: widths.slice(i, i + span).reduce((a, x) => a + x, 0), type: WidthType.DXA },
        shading: c.fill ? { fill: hex(c.fill), type: ShadingType.CLEAR, color: 'auto' } : undefined,
        verticalAlign: VerticalAlign.CENTER, borders: MOD ? mBorders : borders,
        margins: MOD ? (b.dense ? { top: 30, bottom: 30, left: 60, right: 60 } : { top: 70, bottom: 70, left: 80, right: 80 }) : { top: 60, bottom: 60, left: 60, right: 60 },
      }));
      i += span - 1;
    }
    return new TableRow({ children: cells, tableHeader: isHeader && b.repeatHeader !== false, cantSplit: true, height: b.rowHeight ? { value: b.rowHeight * TW, rule: 'atLeast' } : undefined });
  };
  return new Table({ width: { size: widths.reduce((a, x) => a + x, 0), type: WidthType.DXA }, columnWidths: widths, alignment: AlignmentType.CENTER, rows: [...(b.header || []).map((r) => mk(r, true)), ...(b.body || []).map((r, ri) => mk(r, false, ri))] });
}

function photoTable(row, avail) {
  const two = row.length === 2;
  const cw = two ? avail * 0.48 : avail * 0.54;
  const h = two ? 195 : 225;
  const cell = (children, fill) => new TableCell({ children, borders, width: { size: Math.round(cw * TW), type: WidthType.DXA }, verticalAlign: VerticalAlign.CENTER, shading: fill ? { fill, type: ShadingType.CLEAR, color: 'auto' } : undefined, margins: { top: 80, bottom: 80, left: 60, right: 60 } });
  const imgs = row.map((it) => it.missing
    ? cell([para([run('PHOTO MISSING', { bold: true, color: '#C00000', size: 11 })], { align: AlignmentType.CENTER, before: 1200, after: 60 }), para([run(`${it.caption} - Pending Verification`, { color: '#C00000', size: 8 })], { align: AlignmentType.CENTER, after: 1200 })], 'FFF4F4')
    : cell([new Paragraph({ alignment: AlignmentType.CENTER, children: [img(it.img, cw - 14, h)] })]));
  const caps = row.map((it) => cell([para([run(it.caption, { size: 10 })], { align: AlignmentType.CENTER, after: 0 })]));
  return new Table({ alignment: AlignmentType.CENTER, columnWidths: row.map(() => Math.round(cw * TW)), rows: [new TableRow({ children: imgs, cantSplit: true }), new TableRow({ children: caps, cantSplit: true })] });
}

// n equal columns of framed images with a caption (below) or a heading (above).
function gridTable(items, avail, n, h) {
  const cw = avail / n;
  const cell = (it) => {
    const kids = [];
    const chip = (d) => new TextRun({ text: ` ${d === 'upstream' ? 'UPSTREAM' : 'DOWNSTREAM'} `, font: FONT, size: 15, bold: true, color: 'FFFFFF', shading: { type: ShadingType.CLEAR, color: 'auto', fill: hex(d === 'upstream' ? ACCENT : NAVY) } });
    if (it.head) kids.push(para([...(it.direction ? [chip(it.direction)] : []), run(`  ${it.head}`, { size: 8.5, color: '#344054' })], { after: 60 }));
    const pad = Math.round(Math.min(h, 120) * 6);
    if (it.missing) kids.push(para([run(it.missText, { bold: true, color: '#C00000', size: 9 })], { align: AlignmentType.CENTER, before: pad, after: 40 }), para([run('Pending Verification', { color: '#C00000', size: 7.5 })], { align: AlignmentType.CENTER, after: pad }));
    else kids.push(new Paragraph({ alignment: AlignmentType.CENTER, children: [img(it.img, cw - 16, h)] }));
    if (it.caption) kids.push(para([run(it.caption, { bold: true, size: 8, color: NAVY })], { align: AlignmentType.CENTER, after: 0 }));
    return new TableCell({ children: kids, borders: mBorders, width: { size: Math.round(cw * TW), type: WidthType.DXA }, shading: it.missing ? shade('#FFF4F4') : undefined, margins: { top: 60, bottom: 60, left: 60, right: 60 } });
  };
  const cells = items.map(cell);
  while (cells.length < n) cells.push(new TableCell({ children: [para([])], borders: noBorders, width: { size: Math.round(cw * TW), type: WidthType.DXA } }));
  return new Table({ alignment: AlignmentType.CENTER, columnWidths: Array(n).fill(Math.round(cw * TW)), rows: [new TableRow({ children: cells, cantSplit: true })] });
}

function modernHeader(model, pageW) {
  const w = pageW - 90;
  const cell = (children, width, align) => new TableCell({ borders: noBorders, verticalAlign: VerticalAlign.CENTER, width: { size: Math.round(width * TW), type: WidthType.DXA }, children: [new Paragraph({ alignment: align, children })] });
  const logo = (l, name) => (l ? [img(l, 110, 38)] : model.draft ? [run(name, { size: 6.5, bold: true, color: '#A7AFBD' })] : []);
  const kids = [
    new Table({ alignment: AlignmentType.CENTER, columnWidths: [110, w - 220, 110].map((x) => Math.round(x * TW)), rows: [new TableRow({ children: [
      cell(logo(model.logos.client, 'CLIENT LOGO'), 110, AlignmentType.LEFT),
      new TableCell({ borders: noBorders, verticalAlign: VerticalAlign.CENTER, width: { size: Math.round((w - 220) * TW), type: WidthType.DXA }, children: [
        para([run(model.headerTitle, { bold: true, size: model.type === 'FR' ? 14 : 12, color: NAVY })], { align: AlignmentType.CENTER, after: 0, line: 260 }),
      ] }),
      cell(logo(model.logos.contractor, 'VELOSI LOGO'), 110, AlignmentType.RIGHT),
    ] })] }),
    new Paragraph({ spacing: { before: 80, after: 0 }, border: { bottom: { style: BorderStyle.SINGLE, size: 18, color: hex(NAVY), space: 1 } }, children: [] }),
  ];
  if (model.draft) kids.push(para([run('DRAFT - not for issue', { bold: true, color: '#C00000', size: 8 })], { align: AlignmentType.RIGHT, after: 0, before: 40 }));
  return new Header({ children: kids });
}

function headerFor(model, pageW) {
  if (MOD) return modernHeader(model, pageW);
  const w = pageW - 60;
  const logoCell = (l) => new TableCell({ borders, verticalAlign: VerticalAlign.CENTER, width: { size: Math.round(w * 0.22 * TW), type: WidthType.DXA }, children: [new Paragraph({ alignment: AlignmentType.CENTER, children: l ? [img(l, 105, 42)] : [] })] });
  const kids = [
    new Table({
      alignment: AlignmentType.CENTER, columnWidths: [w * 0.22, w * 0.56, w * 0.22].map((x) => Math.round(x * TW)),
      rows: [new TableRow({ children: [logoCell(model.logos.client), new TableCell({ borders, verticalAlign: VerticalAlign.CENTER, width: { size: Math.round(w * 0.56 * TW), type: WidthType.DXA }, children: [para([run(model.headerTitle, { bold: true, size: model.type === 'FR' ? 17 : 13 })], { align: AlignmentType.CENTER, after: 0 })] }), logoCell(model.logos.contractor)] })],
    }),
  ];
  if (model.legend) { kids.push(para([], { after: 120 })); kids.push(table(model.legend, pageW - 90)); }
  if (model.draft) kids.push(para([run('DRAFT - not for issue', { bold: true, color: '#C00000', size: 9 })], { align: AlignmentType.RIGHT, after: 0 }));
  return new Header({ children: kids });
}

const modernFooter = (model) => new Footer({ children: [new Paragraph({
  border: { top: { style: BorderStyle.SINGLE, size: 4, color: 'C5CCD8', space: 4 } },
  tabStops: [{ type: 'right', position: Math.round((A4.w - M.l - M.r) * TW) }],
  children: [
    run(model.reportNo || '', { size: 8, bold: true, color: NAVY }),
    run(model.draft ? '   DRAFT - not for issue' : '', { size: 8, color: '#C00000' }),
    new TextRun({ font: FONT, size: 16, color: '667085', children: ['\tPage ', PageNumber.CURRENT, ' of ', PageNumber.TOTAL_PAGES] }),
  ] })] });
const footer = (model) => MOD ? modernFooter(model) : new Footer({ children: [new Paragraph({ alignment: AlignmentType.RIGHT, children: [new TextRun({ font: 'Arial', size: 20, children: ['Page ', PageNumber.CURRENT, ' of ', PageNumber.TOTAL_PAGES] })] })] });

function legendStrip(b, avail) {
  const n = b.cards.length, gap = 6, cw = (avail - gap * (n - 1)) / n;
  const cells = [], widths = [];
  b.cards.forEach((c, i) => {
    if (i) { cells.push(new TableCell({ borders: noBorders, width: { size: gap * TW, type: WidthType.DXA }, children: [new Paragraph({ children: [] })] })); widths.push(gap); }
    cells.push(new TableCell({
      width: { size: Math.round(cw * TW), type: WidthType.DXA }, shading: shade(c.bg),
      borders: { ...noBorders, top: { style: BorderStyle.SINGLE, size: 24, color: hex(c.accent) } }, margins: { top: 50, bottom: 60, left: 100, right: 100 },
      children: [
        para([run(c.title.toUpperCase(), { bold: true, size: 6.5, color: tint(c.accent, -0.35) })], { after: 0, line: 220 }),
        para([run(c.range, { bold: true, size: 8, color: '#1D2433' })], { after: 0, line: 220 }),
      ],
    }));
    widths.push(cw);
  });
  return [new Table({ layout: TableLayoutType.FIXED, columnWidths: widths.map((x) => Math.round(x * TW)), width: { size: Math.round(widths.reduce((a, x) => a + x, 0) * TW), type: WidthType.DXA }, rows: [new TableRow({ cantSplit: true, children: cells })] }), para([], { after: 80, keepNext: true })];
}

function legendCards(b, avail) {
  if (b.compact) return legendStrip(b, avail);
  const n = b.cards.length;
  const perRow = avail > 600 ? n : 3;
  const gap = 8;
  const cw = (avail - gap * (perRow - 1)) / perRow;
  const iw = cw - 16;
  const fixed = (widths, rows, o = {}) => new Table({ layout: TableLayoutType.FIXED, columnWidths: widths.map((x) => Math.round(x * TW)), width: { size: Math.round(widths.reduce((a, x) => a + x, 0) * TW), type: WidthType.DXA }, rows, ...o });
  const scale = (c) => {
    const lo = Math.max(0, c.scale[0]), hi = Math.min(100, c.scale[1]);
    const segs = [[lo, '#E3E7EE'], [Math.max(3, hi - lo), c.accent], [100 - hi, '#E3E7EE']].filter(([w]) => w > 0.5);
    const tot = segs.reduce((a, [w]) => a + w, 0);
    const ws = segs.map(([w]) => (w / tot) * iw);
    return [
      fixed(ws, [new TableRow({ height: { value: 6 * TW, rule: 'exact' }, children: segs.map(([, col], i) => new TableCell({ borders: noBorders, shading: shade(col), width: { size: Math.round(ws[i] * TW), type: WidthType.DXA }, children: [new Paragraph({ children: [] })] })) })]),
      new Paragraph({ tabStops: [{ type: 'center', position: Math.round((iw / 2) * TW) }, { type: 'right', position: Math.round(iw * TW) }], spacing: { after: 0, before: 20 }, children: [run('0', { size: 6, color: '#8A94A6' }), run('\t50', { size: 6, color: '#8A94A6' }), run('\t100%', { size: 6, color: '#8A94A6' })] }),
    ];
  };
  const card = (c) => new TableCell({
    width: { size: Math.round(cw * TW), type: WidthType.DXA }, shading: shade(c.bg),
    borders: { ...noBorders, top: { style: BorderStyle.SINGLE, size: 36, color: hex(c.accent) } },
    margins: { top: 120, bottom: 140, left: 160, right: 160 },
    children: [
      para([new TextRun({ text: c.icon === '✓' ? '\u2714  ' : `${c.icon || c.level}  `, font: c.icon === '✓' ? 'Segoe UI Symbol' : FONT, size: 18, bold: true, color: hex(c.accent) }), run(c.title.toUpperCase(), { bold: true, size: 8, color: tint(c.accent, -0.35) })], { after: 80, line: 240 }),
      para([run(c.range, { bold: true, size: 11, color: '#1D2433' })], { after: 60, line: 260 }),
      ...(c.scale ? scale(c) : [para([], { after: 0 })]),
      para([run(c.meaning || '', { size: 8, color: '#344054' })], { before: 80, after: 60, line: 240 }),
      new Paragraph({ border: { top: { style: BorderStyle.SINGLE, size: 4, color: hex(tint(c.accent, 0.5)), space: 3 } }, spacing: { after: 0, line: 240 }, children: [run('ACTION  ', { bold: true, size: 6.5, color: tint(c.accent, -0.3) }), run(c.action || '', { size: 7.5, color: '#1D2433' })] }),
    ],
  });
  const out = [];
  for (let i = 0; i < n; i += perRow) {
    const r = b.cards.slice(i, i + perRow);
    const cells = []; const widths = [];
    r.forEach((c, j) => { if (j) { cells.push(new TableCell({ borders: noBorders, width: { size: gap * TW, type: WidthType.DXA }, children: [new Paragraph({ children: [] })] })); widths.push(gap); } cells.push(card(c)); widths.push(cw); });
    out.push(fixed(widths, [new TableRow({ cantSplit: true, children: cells })]), para([], { after: 100, keepNext: true }));
  }
  return out;
}

function blocks(b, avail) {
  switch (b.t) {
    case 'heading': {
      if (MOD) {
        const r = run(b.text.replace(/\s{2,}/g, '  '), { bold: true, size: 13, color: NAVY });
        return [new Paragraph({ alignment: b.center ? AlignmentType.CENTER : AlignmentType.LEFT, keepNext: true, spacing: { before: 160, after: 200 }, border: b.center ? undefined : { bottom: { style: BorderStyle.SINGLE, size: 12, color: hex(ACCENT), space: 3 } }, children: [b.id ? new Bookmark({ id: b.id, children: [r] }) : r] })];
      }
      const r = run(b.text, { bold: true, size: 11, underline: b.underline });
      return [para([b.id ? new Bookmark({ id: b.id, children: [r] }) : r], { align: b.center ? AlignmentType.CENTER : AlignmentType.LEFT, before: 120, after: 160, keepNext: true })];
    }
    case 'para': return [para([run(b.text, { bold: b.bold, size: b.size || 10, color: b.color })], { align: b.justify ? AlignmentType.JUSTIFIED : AlignmentType.LEFT, line: 360 })];
    case 'bullets': return b.items.map((t) => para([run(t)], { bullet: true, align: AlignmentType.JUSTIFIED, line: 360, after: 60 }));
    case 'spacer': return [para([], { after: Math.round((b.h || 0) * TW) })];
    case 'table': return [table(b, avail), para([], { after: 60 })];
    case 'photos': return b.small ? b.rows.flatMap((row) => [gridTable(row.map((it) => ({ head: null, missing: it.missing, img: it.img, caption: it.caption, missText: 'PHOTO MISSING' })), avail, b.cols || Math.max(3, row.length), b.cols === 2 ? 115 : row.length > 3 ? 92 : 120), para([], { after: 120 })]) : b.rows.flatMap((row) => [photoTable(row, avail), para([], { after: 200 })]);
    case 'scanRow': return [gridTable(b.items.map((it) => ({ head: it.title, direction: it.direction, missing: it.missing, img: it.img, missText: 'CUPS SCAN IMAGE MISSING' })), avail, 2, 185), para([], { after: 120 })];
    case 'psTitle': return [new Table({ width: { size: Math.round(avail * TW), type: WidthType.DXA }, columnWidths: [Math.round(40 * TW), Math.round((avail - 40) * TW)], rows: [new TableRow({ children: [
      new TableCell({ borders: noBorders, shading: shade(NAVY), verticalAlign: VerticalAlign.CENTER, width: { size: Math.round(40 * TW), type: WidthType.DXA }, children: [para([run(String(b.no).padStart(2, '0'), { bold: true, size: 15, color: '#FFFFFF' })], { align: AlignmentType.CENTER, after: 0 })] }),
      new TableCell({ borders: noBorders, verticalAlign: VerticalAlign.CENTER, margins: { left: 200 }, width: { size: Math.round((avail - 40) * TW), type: WidthType.DXA }, children: [para([run(b.title, { bold: true, size: 14, color: NAVY })], { after: 0 }), para([run(`${b.sub ? b.sub + '   ·   ' : ''}Pipe support ${b.no} of ${b.of}`, { size: 8.5, color: '#667085' })], { after: 0 })] }),
    ] })] }), para([], { after: 160 })];
    case 'scan': {
      const out = [para([run(b.title)], { after: 240, keepNext: true })];
      if (b.missing) out.push(para([run('CUPS SCAN IMAGE MISSING - Pending Verification', { bold: true, color: '#C00000', size: 12 })], { align: AlignmentType.CENTER, before: 2400, after: 2400 }));
      else out.push(new Paragraph({ alignment: AlignmentType.CENTER, children: [img(b.img, avail * 0.95, b.half ? 285 : 560)] }));
      return out;
    }
    case 'cover': return MOD ? (b.formal ? formalCover(b, avail) : modernCover(b, avail)) : cover(b, avail);
    case 'subheading': return [para([new TextRun({ text: b.text.toUpperCase(), font: FONT, size: 19, bold: true, color: hex(NAVY), characterSpacing: 12 })], { before: 200, after: 100, keepNext: true })];
    case 'group': return b.blocks.flatMap((x) => blocks(x.t === 'table' ? { ...x, keep: true } : x, avail));
    case 'pagebreak': return [new Paragraph({ children: [new PageBreak()] })];
    case 'callout': return [new Table({ width: { size: Math.round(avail * TW), type: WidthType.DXA }, columnWidths: [Math.round(avail * TW)], rows: [new TableRow({ children: [new TableCell({
      borders: { ...noBorders, left: { style: BorderStyle.SINGLE, size: 32, color: hex(b.color) } }, shading: shade(b.fill), margins: { top: 120, bottom: 120, left: 200, right: 200 },
      children: [para([run(b.text, { bold: true, color: b.color })], { after: 0 })] })] })] }), para([], { after: 80 })];
    case 'kpis': {
      const n = b.items.length; const gap = 8; const cw = (avail - gap * (n - 1)) / n;
      const cells = [];
      b.items.forEach((k, i) => {
        if (i) cells.push(new TableCell({ borders: noBorders, width: { size: gap * TW, type: WidthType.DXA }, children: [new Paragraph({ children: [] })] }));
        cells.push(new TableCell({ borders: b.compact ? noBorders : { top: mb, bottom: mb, right: NONE, left: { style: BorderStyle.SINGLE, size: 24, color: hex(k.hero ? NAVY : k.accent || k.color) } }, shading: b.compact ? shade(k.fill) : undefined, verticalAlign: VerticalAlign.CENTER, width: { size: Math.round(cw * TW), type: WidthType.DXA }, margins: b.compact ? { top: 40, bottom: 40, left: 80, right: 40 } : { top: 70, bottom: 70, left: 120, right: 40 }, children: b.compact ? [
          para([run(String(k.value), { size: 13, bold: true, color: k.color }), run(`  ${k.label}`, { size: 7, color: k.color })], { after: 0, line: 240 }),
        ] : [
          para([run(String(k.value), { size: 15, bold: true, color: k.hero ? NAVY : tint(k.accent || k.color, -0.1) }), ...(k.hero ? [] : [run(`  ${k.pct ?? 0}%`, { size: 7, color: '#98A2B3' })])], { after: 0, line: 260 }),
          para([run(k.label, { size: 7, color: '#475467' })], { after: 0, line: 240 }),
        ] }));
      });
      const widths = b.items.flatMap((_, i) => (i ? [gap, cw] : [cw])).map((x) => Math.round(x * TW));
      return [new Table({ layout: TableLayoutType.FIXED, columnWidths: widths, width: { size: widths.reduce((a, x) => a + x, 0), type: WidthType.DXA }, rows: [new TableRow({ children: cells })] }), para([], { after: b.compact ? 40 : 120 })];
    }
    case 'bar': {
      const total = Math.max(1, b.segments.reduce((a, x) => a + x.value, 0));
      const segs = b.segments.filter((sg) => sg.value > 0);
      const widths = segs.map((sg) => Math.max(1, Math.round((sg.value / total) * avail * TW)));
      const out = [para([run('DISTRIBUTION OF RESULTS', { bold: true, size: 8, color: '#667085' })], { after: 60, keepNext: true })];
      if (segs.length) out.push(new Table({ layout: TableLayoutType.FIXED, columnWidths: widths, width: { size: widths.reduce((a, x) => a + x, 0), type: WidthType.DXA }, rows: [new TableRow({ height: { value: (b.compact ? 7 : 12) * TW, rule: 'exact' }, children: segs.map((sg, i) => new TableCell({ borders: noBorders, shading: shade(sg.fill), width: { size: widths[i], type: WidthType.DXA }, children: [new Paragraph({ children: [] })] })) })] }));
      const legend = [];
      b.segments.forEach((sg) => { legend.push(new TextRun({ text: '\u25A0 ', font: FONT, size: 20, color: hex(sg.fill === '#FFFFFF' ? '#BBBBBB' : sg.fill) })); legend.push(run(`${sg.label} (${sg.value})     `, { size: 8 })); });
      out.push(para(legend, { before: b.compact ? 40 : 80, after: b.compact ? 60 : 160 }));
      return out;
    }
    case 'legendCards': return legendCards(b, avail);
    case 'banner': {
      const gw = 150;
      const pct = b.wl === null || b.wl === undefined ? null : Math.max(0, Math.min(100, b.wl));
      const right = [];
      if (pct === null) right.push(para([run(b.thk || '', { size: 9, color: '#333333' })], { align: AlignmentType.RIGHT, after: 0 }));
      else {
        right.push(para([run(`${b.wl}%`, { bold: true, size: 16, color: '#111111' }), run('  wall loss', { size: 8, color: '#111111' })], { align: AlignmentType.RIGHT, after: 40, line: 260 }));
        const fw = Math.round((gw * pct) / 100);
        const cols = [fw, gw - fw].filter((x) => x > 0).map((x) => Math.round(x * TW));
        const gb = { style: BorderStyle.SINGLE, size: 4, color: '888888' };
        right.push(new Table({ alignment: AlignmentType.RIGHT, layout: TableLayoutType.FIXED, columnWidths: cols, width: { size: cols.reduce((a, x) => a + x, 0), type: WidthType.DXA }, rows: [new TableRow({ height: { value: 7 * TW, rule: 'exact' }, children: cols.map((w, i) => new TableCell({ borders: { top: gb, bottom: gb, left: i === 0 ? gb : NONE, right: i === cols.length - 1 ? gb : NONE }, shading: shade(fw > 0 && i === 0 ? '#333333' : '#FFFFFF'), width: { size: w, type: WidthType.DXA }, children: [new Paragraph({ children: [] })] })) })] }));
        right.push(para([run(b.thk || '', { size: 7.5, color: '#333333' })], { align: AlignmentType.RIGHT, after: 0, before: 40 }));
      }
      const lw = avail - gw - 30;
      return [new Table({ layout: TableLayoutType.FIXED, columnWidths: [Math.round(lw * TW), Math.round((gw + 30) * TW)], width: { size: Math.round(avail * TW), type: WidthType.DXA }, rows: [new TableRow({ cantSplit: true, children: [
        new TableCell({ borders: { ...noBorders, left: { style: BorderStyle.SINGLE, size: 40, color: hex(NAVY) } }, shading: shade(b.fill), verticalAlign: VerticalAlign.CENTER, margins: { top: 140, bottom: 140, left: 200, right: 80 }, width: { size: Math.round(lw * TW), type: WidthType.DXA }, children: [
          para([run(b.title, { bold: true, size: 12, color: b.color })], { after: 40, line: 260 }),
          para([run(b.sub || '', { size: 8.5, color: b.color })], { after: 0, line: 240 }),
        ] }),
        new TableCell({ borders: noBorders, shading: shade(b.fill), verticalAlign: VerticalAlign.CENTER, margins: { top: 140, bottom: 140, left: 80, right: 200 }, width: { size: Math.round((gw + 30) * TW), type: WidthType.DXA }, children: right }),
      ] })] }), para([], { after: 60 })];
    }
    default: return [];
  }
}

// Formal centred cover, same layout as the PDF (user 2026-12-17).
function formalCover(b, avail) {
  const f = b.formal, s = b.signers, out = [];
  const C = AlignmentType.CENTER;
  const half = avail / 2;
  const lc = (l, name, ph, right) => new TableCell({ borders: noBorders, verticalAlign: VerticalAlign.CENTER, width: { size: Math.round(half * TW), type: WidthType.DXA }, children: [
    new Paragraph({ alignment: right ? AlignmentType.RIGHT : AlignmentType.LEFT, spacing: { after: 0 }, children: l ? [img(l, 150, 46)] : b.draft || !name ? [run(`${ph} LOGO`, { size: 7, bold: true, color: '#A7AFBD' })] : [run(name, { size: 11, bold: true, color: NAVY })] }),
  ] });
  out.push(new Table({ columnWidths: [half, half].map((x) => Math.round(x * TW)), rows: [new TableRow({ children: [lc(b.clientLogo, b.clientName, 'CLIENT'), lc(b.contractorLogo, b.contractorName, 'CONTRACTOR', true)] })] }));
  const ctr = (t, o, before, after) => para([run(t, o)], { align: C, before, after, line: 280 });
  out.push(ctr(f.heading, { size: 22, bold: true, color: '#101828' }, 1500, 0));
  out.push(new Paragraph({ alignment: C, spacing: { before: 120, after: 280 }, children: [new TextRun({ text: '\u2014'.repeat(9), font: FONT, size: 28, bold: true, color: '0B3A6E' })] }));
  out.push(ctr(f.technique, { size: 15, bold: true, color: '#0B3A6E' }, 0, 220));
  out.push(ctr('on', { size: 10, color: '#667085' }, 0, 220));
  out.push(ctr(f.scope, { size: 13, bold: true, color: '#101828' }, 0, 220));
  out.push(ctr('at', { size: 10, color: '#667085' }, 0, 220));
  out.push(ctr(f.platform, { size: 13, bold: true, color: '#101828' }, 0, 220));
  if (f.line) out.push(ctr(f.line, { size: 10, bold: true, color: '#0B3A6E' }, 0, 220));
  out.push(para([], { after: 700 }));
  const gb = { style: BorderStyle.SINGLE, size: 4, color: '98A2B3' };
  const gB = { top: gb, bottom: gb, left: gb, right: gb };
  const cell = (t, w, o = {}) => new TableCell({ borders: gB, columnSpan: o.span, shading: shade(o.fill), verticalAlign: VerticalAlign.CENTER, width: { size: Math.round(w * TW), type: WidthType.DXA }, margins: { top: 90, bottom: 90, left: 110, right: 90 }, children: [para(o.img !== undefined ? (o.img ? [img(o.img, 90, 30)] : []) : [run(t || (o.lab ? '' : '-'), { size: 8.5, bold: !!o.bold, color: o.color || '#1D2939' })], { after: 0, line: 250, align: o.center ? C : AlignmentType.LEFT })] });
  const iw = [0.18, 0.32, 0.18, 0.32].map((x) => x * avail);
  const L = (t, w) => cell(t, w, { bold: true, fill: '#E6EBF2', lab: true });
  out.push(new Table({ columnWidths: iw.map((x) => Math.round(x * TW)), rows: f.rows.map((r) => new TableRow({ cantSplit: true, children: r.length === 2 ? [L(r[0], iw[0]), cell(r[1], iw[1] + iw[2] + iw[3], { span: 3 })] : [L(r[0], iw[0]), cell(r[1], iw[1]), L(r[2], iw[2]), cell(r[3], iw[3])] })) }));
  out.push(para([], { after: 500 }));
  const aw = [0.2, 0.8 / 3, 0.8 / 3, 0.8 / 3].map((x) => x * avail);
  const H = (t, w) => cell(t, w, { bold: true, fill: '#0B3A6E', color: '#FFFFFF', center: true, lab: true });
  const R = (lab, vals, sign) => new TableRow({ cantSplit: true, height: { value: (sign ? 50 : 22) * TW, rule: 'atLeast' }, children: [L(lab, aw[0]), ...vals.map((v, i) => (sign ? cell('', aw[i + 1], { img: v.img || null }) : cell(v, aw[i + 1], { center: true, lab: true })))] });
  out.push(new Table({ columnWidths: aw.map((x) => Math.round(x * TW)), rows: [
    new TableRow({ cantSplit: true, children: [H('', aw[0]), H('Prepared by', aw[1]), H('Reviewed by', aw[2]), H('Approved by', aw[3])] }),
    R('Name', [s.prepared.name, s.reviewed.name, s.approved.name]),
    R('Position', [s.prepared.position, s.reviewed.position, s.approved.position]),
    R('Sign', [s.prepared, s.reviewed, s.approved], true),
  ] }));
  return out;
}

function modernCover(b, avail) {
  const out = [];
  // Logo card: client (left) | inspection contractor (right), on a navy band with the title.
  const C = AlignmentType.CENTER;
  const lc = (l, name, cap, ph, side) => new TableCell({ borders: { top: NONE, bottom: NONE, left: NONE, right: NONE }, shading: shade('#FFFFFF'), verticalAlign: VerticalAlign.CENTER, margins: { top: 120, bottom: 360, left: 0, right: 0 }, width: { size: Math.round((avail / 2) * TW), type: WidthType.DXA }, children: [
    new Paragraph({ alignment: side === 'r' ? AlignmentType.RIGHT : AlignmentType.LEFT, spacing: { after: 0 }, children: l ? [img(l, avail / 2 - 70, 56)] : b.draft || !name ? [run(`${ph} LOGO`, { size: 7, bold: true, color: '#A7AFBD' })] : [run(name, { size: 15, bold: true, color: NAVY })] }),
  ] });
  const band = (children) => new TableRow({ children: [new TableCell({ columnSpan: 2, borders: noBorders, shading: shade(NAVY), margins: { top: 120, bottom: 300, left: 200, right: 200 }, children })] });
  out.push(new Table({ columnWidths: [avail / 2, avail / 2].map((x) => Math.round(x * TW)), rows: [
    new TableRow({ children: [lc(b.clientLogo, b.clientName, 'CLIENT', 'CLIENT', 'l'), lc(b.contractorLogo, b.contractorName, 'INSPECTION CONTRACTOR', (b.contractorName || 'CONTRACTOR').toUpperCase(), 'r')] }),
    band([
      para([new TextRun({ text: `${b.info[1][1] && b.info[1][1] !== 'Pending Verification' ? b.info[1][1] + '  ·  ' : ''}CUPS INSPECTION`, font: FONT, size: 17, bold: true, color: '8FB4E8', characterSpacing: 24 })], { before: 360, after: 80 }),
      new Paragraph({ spacing: { after: 160 }, border: { bottom: { style: BorderStyle.SINGLE, size: 24, color: '4F8FDB', space: 6 } }, children: [run(b.modernTitle, { size: 28, bold: true, color: '#FFFFFF' })] }),
      para([run(b.modernSub, { size: 13, color: '#D5DEEC' })], { before: 120, after: 200 }),
      para([new TextRun({ text: 'REPORT NO.   ', font: FONT, size: 15, bold: true, color: '8FB4E8', characterSpacing: 16 }), run((b.info.find(([k]) => k === 'Report No.') || [])[1] || '', { size: 11, bold: true, color: '#FFFFFF' })], { before: 120, after: 120 }),
    ]),
  ] }));
  out.push(para([], { after: 500 }));
  const cellOf = (children, width, o = {}) => new TableCell({ borders: mBorders, verticalAlign: VerticalAlign.CENTER, shading: shade(o.fill), width: { size: Math.round(width * TW), type: WidthType.DXA }, margins: { top: 90, bottom: 90, left: 100, right: 100 }, children });
  const lab = (t, w) => cellOf([para([run(t, { bold: true, color: NAVY })], { after: 0, line: 260 })], w, { fill: '#EEF2F8' });
  const iw = [avail * 0.3, avail * 0.7];
  out.push(new Table({ columnWidths: iw.map((x) => Math.round(x * TW)), rows: b.info.filter(([k]) => k !== 'Report No.').map(([k, v]) => new TableRow({ cantSplit: true, children: [lab(k, iw[0]), cellOf([para([run(v, { bold: k === 'Report No.' })], { after: 0, line: 260 })], iw[1])] })) }));
  out.push(new Paragraph({ spacing: { before: 600, after: 120 }, keepNext: true, children: [new TextRun({ text: 'DOCUMENT APPROVAL', font: FONT, size: 18, bold: true, color: hex(NAVY), characterSpacing: 12 })] }));
  const s = b.signers;
  const w4 = [0.19, 0.27, 0.27, 0.27].map((x) => x * avail);
  const head = (t, w) => cellOf([para(t ? [run(t, { bold: true, color: '#FFFFFF' })] : [], { align: AlignmentType.CENTER, after: 0 })], w, { fill: NAVY });
  const val = (x, w, sign) => cellOf([new Paragraph({ alignment: AlignmentType.CENTER, children: sign ? (x.img ? [img(x.img, 90, 30)] : []) : [run(x || '')] })], w);
  const row = (label, key, sign) => new TableRow({ cantSplit: true, height: { value: (sign ? 50 : 22) * TW, rule: 'atLeast' }, children: [lab(label, w4[0]), ...['prepared', 'reviewed', 'approved'].map((k, i) => val(sign ? s[k] : s[k][key], w4[i + 1], sign))] });
  out.push(new Table({ columnWidths: w4.map((x) => Math.round(x * TW)), rows: [
    new TableRow({ cantSplit: true, tableHeader: true, children: [head('', w4[0]), head('Prepared', w4[1]), head('Reviewed', w4[2]), head('Approved', w4[3])] }),
    row('Name', 'name'), row('Position', 'position'), row('Sign', null, true),
  ] }));
  return out;
}

function cover(b, avail) {
  const out = [];
  for (const l of b.logos) out.push(new Paragraph({ alignment: AlignmentType.CENTER, spacing: { after: 360 }, children: l ? [img(l, 210, 85)] : [run('[logo]', { color: '#AAAAAA' })] }));
  out.push(para([run(b.title.filter(Boolean).join(' '), { size: 22 })], { align: AlignmentType.CENTER, before: 200, after: 500 }));
  b.subtitle.forEach((t, i) => out.push(para([run(t, { size: 13 })], { align: AlignmentType.CENTER, after: i === 3 ? 500 : 200 })));
  out.push(para([run(b.reportNo, { size: 15 })], { align: AlignmentType.CENTER, after: 300 }));
  out.push(para([run(b.dateLine, { size: 10.5 })], { align: AlignmentType.CENTER, after: 500 }));
  const s = b.signers;
  const sig = (x) => (x.img ? { image: x.img } : { text: '' });
  const rows = [
    [{ text: '' }, { text: 'Prepared', bold: true }, { text: 'Reviewed', bold: true }, { text: 'Approved', bold: true }],
    [{ text: 'Name', bold: true }, { text: s.prepared.name }, { text: s.reviewed.name }, { text: s.approved.name }],
    [{ text: 'Position', bold: true }, { text: s.prepared.position }, { text: s.reviewed.position }, { text: s.approved.position }],
    [{ text: 'Sign', bold: true }, sig(s.prepared), sig(s.reviewed), sig(s.approved)],
  ];
  const widths = [0.22, 0.26, 0.26, 0.26].map((x) => Math.round(x * avail * TW));
  out.push(new Table({
    alignment: AlignmentType.CENTER, columnWidths: widths,
    rows: rows.map((r, ri) => new TableRow({ cantSplit: true, height: { value: (ri === 4 ? 50 : 22) * TW, rule: 'atLeast' }, children: r.map((c, i) => new TableCell({ borders, verticalAlign: VerticalAlign.CENTER, margins: { top: 80, bottom: 80, left: 100, right: 100 }, width: { size: widths[i], type: WidthType.DXA }, children: [new Paragraph({ alignment: AlignmentType.CENTER, spacing: { before: 0, after: 0 }, children: c.image ? [img(c.image, 95, 34)] : [run(c.text, { bold: c.bold })] })] })) })),
  }));
  return out;
}

export async function renderDocx(model) {
  MOD = model.template === 'modern';
  const hasCover = model.sections[0]?.blocks[0]?.t === 'cover';
  const sections = model.sections.map((sec, i) => {
    const land = sec.orientation === 'landscape';
    const pageW = land ? A4.h : A4.w;
    const avail = pageW - M.l - M.r;
    const isCover = hasCover && i === 0;
    const top = isCover ? 60 : MOD ? 95 : model.type === 'FR' ? 100 : model.legend ? 170 : 105;
    return {
      properties: {
        page: { size: { width: Math.round(A4.w * TW), height: Math.round(A4.h * TW), orientation: land ? PageOrientation.LANDSCAPE : PageOrientation.PORTRAIT }, margin: { top: top * TW, bottom: M.b * TW, left: M.l * TW, right: M.r * TW, header: 25 * TW, footer: 20 * TW } },
      },
      headers: isCover ? { default: new Header({ children: [] }) } : { default: headerFor(model, pageW) },
      footers: isCover ? { default: new Footer({ children: [] }) } : { default: footer(model) },
      children: sec.blocks.flatMap((b) => blocks(b, avail)),
    };
  });
  const doc = new Document({ creator: 'CUPS Inspection Report Studio', title: `${model.headerTitle} ${model.reportNo || ''}`, features: { updateFields: true }, styles: { default: { document: { run: { font: FONT, size: 20 } } } }, sections });
  return Packer.toBlob(doc);
}
