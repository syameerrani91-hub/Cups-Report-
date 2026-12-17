// Builds a renderer-neutral report model from project data. Both the PDF and
// the Word exporters render this same model, so preview == PDF == Word content.
import { parsePercent, parseNum, isBlank, longDate, describeBand, bandFor, PENDING, detectClassText, classify, DEFAULT_CRITERIA } from './calc.js';
import { EQUIPMENT_HEAD, defaultEquipment, DEFAULT_FR_TEXT, recordClass, orderedPoints, resolveTokens, catLabel, approvalValid, FR_SECTIONS, reportNoOf } from './model.js';
import { reportImage, blobDataUrl, dirLabel } from './images.js';
import { runQC } from './qc.js';
import { accent as accentOf, tint } from './color.js';

const RED = '#FF0000';
const HEAD_FILL = '#D9D9D9';
const pend = () => ({ text: PENDING, color: RED });
// Restricted / not inspected rows: red in the Classic (Velosi) layout, neutral slate in Modern (user request).
const resCol = (p) => ((p.options?.template || 'modern') === 'modern' ? '#475467' : RED);

export async function buildReport(p, type) {
  // Modern layout shows restricted supports in neutral grey, not red (user request); Classic keeps the client colours.
  if ((p.options?.template || 'modern') === 'modern') p = { ...p, criteria: { ...p.criteria, restrictedFill: '#ECEEF3' } };
  const isFR = type === 'FR';
  const ri = { ...(isFR ? p.info.fr : p.info.pr), reportNo: reportNoOf(p, isFR ? 'FR' : 'PR') };
  const hidden = new Set((isFR ? p.sections.fr.hidden : p.sections.pr.hidden) || []);
  const tx = isFR ? p.text.fr : p.text.pr;
  const ds = isFR ? 'final' : 'prelim';
  const R = (s) => resolveTokens(s, p, ds);
  const qc = runQC(p, type);
  const logos = { client: await blobDataUrl(p.logos.client, 900), contractor: await blobDataUrl(p.logos.contractor, 900) };
  const sig = async (s) => (s.signatureBlobId ? blobDataUrl(s.signatureBlobId, 500) : null);
  const signers = {};
  // Prepared by is always the same person on the PR and the FR (user 2026-12-17): taken from the PR sign-off.
  for (const r of ['prepared', 'reviewed', 'approved']) { const x = r === 'prepared' ? p.info.pr.prepared : ri[r]; signers[r] = { ...x, img: await sig(x) }; }

  const modern = (p.options?.template || 'modern') === 'modern';
  const model = {
    type,
    template: modern ? 'modern' : 'classic',
    fileBase: (ri.reportNo || `${p.info.projectNo || 'CUPS'}-${type}`).replace(/[^\w.-]+/g, '_') + (ri.revision ? `_Rev${ri.revision}` : ''),
    reportNo: ri.reportNo,
    revision: ri.revision || '',
    headerTitle: isFR ? 'Final Inspection Report' : R(tx.headerTitle),
    logos,
    legend: !isFR && !modern && !hidden.has('legend') ? legendTable(p) : null,
    draft: qc.errors > 0 || (isFR && !approvalValid(p)),
    qc,
    sections: [],
  };

  // ---------------- Cover ----------------
  if (!hidden.has('cover')) {
    model.sections.push({
      orientation: 'portrait', header: false, footer: false,
      blocks: [{
        t: 'cover',
        logos: isFR ? [logos.contractor, logos.client] : [logos.client, logos.contractor],
        title: [isFR ? 'Final Inspection Report' : 'Preliminary Inspection Report', p.info.platform ? `(${p.info.platform})` : ''],
        subtitle: [String(p.info.technique || '').toUpperCase(), 'ON', String(p.info.scopeTitle || '').toUpperCase(), p.info.clientName ? `(${p.info.clientName.toUpperCase()})` : `(${PENDING})`],
        reportNo: ri.reportNo ? (isFR ? `Report No: ${ri.reportNo}` : ri.reportNo) : `Report No: ${PENDING}`,
        dateLine: p.info.startDate && p.info.endDate ? `Inspection date: ${longDate(p.info.startDate)} - ${longDate(p.info.endDate)}` : `Inspection date: ${PENDING}`,
        signers,
        modernTitle: isFR ? 'Final Inspection Report' : 'Preliminary Inspection Report',
        clientLogo: logos.client, contractorLogo: logos.contractor, clientName: p.info.clientName || '', contractorName: p.info.contractor || '', draft: qc.errors > 0 || (isFR && !approvalValid(p)),
        // one fixed formal cover, no choices (user 2026-12-17 "cover aku nak macam ni, aku tak nak pilih")
        coverStyle: 'formal',
        formal: {
          kind: isFR ? 'FINAL' : 'PRELIMINARY',
          heading: `${(p.info.technique || '').match(/\(([^)]+)\)/)?.[1] || 'CUPS'} ${isFR ? 'FINAL' : 'PRELIMINARY'} REPORT`,
          technique: `${String(p.info.technique || 'Corrosion Under Pipe Support (CUPS)').toUpperCase()} INSPECTION`,
          scope: String(p.info.scopeTitle || PENDING).toUpperCase(),
          platform: String(p.info.platform || PENDING).toUpperCase(),
          client: p.info.clientName || PENDING,
          line: [p.info.startDate && p.info.endDate ? `${longDate(p.info.startDate)} – ${longDate(p.info.endDate)}` : ''].filter(Boolean).join(''), // date only - no pipe-support count (user 2026-12-17)
          rows: [
            ['Client', p.info.clientName || PENDING, 'Report No.', ri.reportNo || PENDING],
            ['Platform / Asset', p.info.platform || PENDING, 'Revision', ri.revision || '-'],
            ['Location', p.info.location || PENDING, 'Inspection Date', p.info.startDate && p.info.endDate ? `${longDate(p.info.startDate)} – ${longDate(p.info.endDate)}` : PENDING],
            ['Inspection scope', p.info.scopeTitle ? `${p.info.technique || 'CUPS'} on ${String(p.info.scopeTitle).toLowerCase()}` : PENDING],
          ],
        },
        modernSub: `${p.info.technique || 'CUPS'} on ${String(p.info.scopeTitle || 'selected pipe supports').toLowerCase()}`,
        info: [
          ['Client', p.info.clientName || PENDING], ['Platform / Asset', p.info.platform || PENDING],
          ['Report No.', ri.reportNo || PENDING], ['Revision', ri.revision || '-'],
          ['Inspection Date', p.info.startDate && p.info.endDate ? `${longDate(p.info.startDate)} – ${longDate(p.info.endDate)}` : PENDING],
          ['Inspection Contractor', p.info.contractor || ''],
        ],
      }],
    });
  }

  if (!isFR) {
    // ---------------- Preliminary ----------------
    const blocks = [];
    if (modern) {
      blocks.push({ t: 'heading', text: 'Inspection at a Glance' });
      if (!hidden.has('summary')) blocks.push({ t: 'para', text: R(tx.summary), size: 9.5 });
      blocks.push(...dashboard(p, 'prelim', false, true));
      // deck-area distribution table removed (user request)
      // Results table follows on the same page, with a compact one-row legend.
      if (!hidden.has('table')) blocks.push({ t: 'subheading', text: 'Preliminary inspection results' });
    } else if (!hidden.has('summary')) blocks.push({ t: 'para', text: R(tx.summary), size: 9 });
    if (!hidden.has('table')) blocks.push(prTable(p));
    // legend under the findings table (user 2026-12-17)
    if (modern && !hidden.has('legend')) blocks.push({ t: 'spacer', h: 6 }, legendStrip(p));
    // remarks & status follow the legend on the same page (no near-empty legend page)
    if (modern) blocks.push({ t: 'spacer', h: 14 }, ...prStatus(p, ri));
    model.sections.push({ orientation: 'landscape', header: 'pr', blocks });
    return model;
  }

  // ---------------- Final ----------------
  const front = [];
  if (!hidden.has('revision')) {
    const rows = (tx.revisions || []).map((r) => r.map((c) => ({ text: c || '' })));
    while (rows.length < 5) rows.push([{ text: '' }, { text: '' }, { text: '' }, { text: '' }]);
    front.push({ t: 'heading', text: 'REVISION STATUS / SUMMARY OF CHANGES', center: true, underline: true });
    front.push({ t: 'table', widths: [1, 1.4, 1.4, 1.4], header: [hdr(['Revision', 'Revised Paragraphs', 'Revision Description', 'Reason for Revision'], { fill: null })], body: rows, align: 'center', size: 10, rowHeight: 26 });
    model.sections.push({ orientation: 'portrait', header: 'fr', blocks: front.splice(0) });
  }

  const numbered = FR_SECTIONS.filter((s) => /^\d/.test(s.label) && !hidden.has(s.key));
  const num = {}; numbered.forEach((s, i) => { num[s.key] = `${i + 1}.0`; });
  const title = (k) => (modern && k === 'equipment' ? 'Equipment' : FR_SECTIONS.find((s) => s.key === k).label.replace(/^\d+\.0\s*/, '').replace(' (per pipe support)', '')); // Modern: equipment only, no acceptance criteria (user request)


  if (!hidden.has('toc')) {
    const rows = [];
    if (modern) numbered.forEach((s) => rows.push([{ text: num[s.key], bold: true, color: '#13294B' }, { text: title(s.key), align: 'left' }, { pageRef: `sec_${s.key}` }]));
    else numbered.forEach((s) => { rows.push([{ text: num[s.key] }, { text: '' }, { text: title(s.key) }, { pageRef: `sec_${s.key}` }]); rows.push([{ text: '' }, { text: '' }, { text: '' }, { text: '' }]); });
    model.sections.push({ orientation: 'portrait', header: 'fr', blocks: [
      { t: 'heading', text: 'TABLE OF CONTENTS', center: true, underline: true },
      modern
        ? { t: 'table', widths: [0.7, 4, 0.9], header: [[{ text: 'Section', bold: true }, { text: 'Description', bold: true, align: 'left' }, { text: 'Page', bold: true }]], body: rows, align: 'center', size: 10.5 }
        : { t: 'table', widths: [0.6, 0.6, 3.3, 1.4], header: [[{ text: 'Section', bold: true, colSpan: 2 }, { text: '' }, { text: 'Description', bold: true }, { text: 'Page No', bold: true }]], body: rows, align: 'center', size: 10, rowHeight: 14 },
    ] });
  }

  const body = [];
  const H = (k) => body.push({ t: 'heading', text: `${num[k]}      ${title(k)}`, id: `sec_${k}`, toc: true });
  if (!hidden.has('exec')) { H('exec'); paras(body, R(tx.exec)); if (modern) { body.push(...dashboard(p, 'final', false, false)); /* legend moved next to the summary table (user request) */ model.sections.push({ orientation: 'portrait', header: 'fr', blocks: body.splice(0) }); } }
  if (!hidden.has('intro')) { H('intro'); paras(body, R(tx.intro)); }
  if (!hidden.has('objective')) { H('objective'); paras(body, R(tx.objective)); }
  if (!hidden.has('scope')) { H('scope'); body.push({ t: 'bullets', items: (tx.scope || []).map(R) }); }
  if (!hidden.has('conclusion')) { H('conclusion'); if (tx.conclusionIntro) paras(body, R(tx.conclusionIntro)); if ((tx.conclusion || []).length) body.push({ t: 'bullets', items: (tx.conclusion || []).map(R) }); if (modern) body.push(...frConclusion(p)); }
  if (body.length) model.sections.push({ orientation: 'portrait', header: 'fr', blocks: body.splice(0) });

  if (!hidden.has('equipment')) {
    H('equipment');
    const eq = (tx.equipment || []).filter(([a]) => !(modern && /evaluation software/i.test(a))); // Modern: equipment only (user request)
    if (modern) body.push(equipmentTable(p, tx));
    else body.push({ t: 'table', widths: [1, 2.6], body: eq.map(([a, b]) => [{ text: a, bold: true }, { text: b, bold: true }]), align: 'center', size: 9 });
    body.push({ t: 'spacer', h: 6 });
    body.push({ ...gridTable('Piping calibration block', tx.calibration), dense: modern });
    body.push({ t: 'spacer', h: 6 });
    body.push({ ...gridTable('Probe type - Reference dB', tx.probeRef, true), dense: modern });
    body.push({ t: 'spacer', h: 10 });
    if (modern) body.push({ t: 'subheading', text: 'CUPS indication classification' }, classificationTable(p));
    // wall loss calculation block removed (user 2026-12-17)
    if (!modern) {
      paras(body, (tx.acceptance || []).map(R).join('\n\n'));
      body.push({ t: 'bullets', items: p.criteria.bands.map((b) => `${describeBand(b)}  :  ${b.label} Indication`), indent: 60 });
    }
    model.sections.push({ orientation: 'portrait', header: 'fr', blocks: body.splice(0) });
  }

  if (!hidden.has('summaryTable')) {
    H('summaryTable');
    body.push({ t: 'para', text: R(tx.summaryTitle), bold: true });
    body.push(...[].concat(modern ? frLedger(p) : frSummaryTable(p)));
    if (modern) body.push({ t: 'spacer', h: 6 }, legendStrip(p)); // legend under the findings table (user 2026-12-17)
    model.sections.push({ orientation: 'portrait', header: 'fr', blocks: body.splice(0) });
  }

  if (!hidden.has('details')) {
    const pts = orderedPoints(p, 'FR');
    let first = true;
    // empty project: keep the heading so the TOC page reference resolves (bug 2026-12-17)
    if (!pts.length) model.sections.push({ orientation: 'portrait', header: 'fr', blocks: [{ t: 'heading', text: `${num.details}      ${title('details')}`, id: 'sec_details', toc: true }, { t: 'para', text: 'No pipe supports recorded yet - Pending Verification.' }] });
    for (let i = 0; i < pts.length; i++) {
      const pt = pts[i];
      const rec = p.final[pt.id] || {};
      if (modern) { model.sections.push({ orientation: 'portrait', header: 'fr', blocks: await modernSheet(p, pt, rec, i, pts.length, first ? { t: 'heading', text: `${num.details}      ${title('details')}`, id: 'sec_details', toc: true } : null), pointId: pt.id }); first = false; continue; }
      const blocks = [];
      if (first) { blocks.push({ t: 'heading', text: `${num.details}      ${title('details')}`, id: 'sec_details', toc: true }); first = false; }
      else blocks.push({ t: 'spacer', h: 24 });
      blocks.push({ t: 'para', text: `${i + 1}) Pipe Support: ${pt.lineNo || PENDING} / ${compactPS(pt.point)}`, size: 10.5 });
      blocks.push({ t: 'spacer', h: 6 });
      if (modern) { blocks.push(banner(p, pt, rec)); blocks.push({ t: 'spacer', h: 8 }); }
      blocks.push(detailTable(p, pt, rec));
      blocks.push({ t: 'spacer', h: 18 });
      const photos = (cat) => p.photos.filter((x) => x.pointId === pt.id && x.category === cat).sort((a, b) => (a.order || 0) - (b.order || 0));
      const slot = async (cat, ph) => (ph ? { img: await reportImage(ph, 1800), caption: ph.caption || catLabel(cat) } : { missing: true, caption: catLabel(cat) });
      const gen = photos('general'), bot = photos('bottom'), acc = photos('access'), add = photos('additional');
      const items = [];
      items.push(await slot('general', gen[0]), await slot('bottom', bot[0]));
      for (const ph of [...gen.slice(1), ...bot.slice(1)]) items.push(await slot(ph.category, ph));
      const lower = [];
      lower.push(await slot('access', acc[0]));
      for (const ph of [...acc.slice(1), ...add]) lower.push(await slot(ph.category, ph));
      blocks.push({ t: 'photos', rows: chunk(items, 2) });
      blocks.push({ t: 'spacer', h: 14 });
      blocks.push({ t: 'photos', rows: lower.length === 1 ? [lower] : [[lower[0]], ...chunk(lower.slice(1), 2)] });
      model.sections.push({ orientation: 'portrait', header: 'fr', blocks, pointId: pt.id });

      // ISONIC scans: Upstream first, then Downstream, then any others;
      // two scans share a page so each support's pair sits together.
      const scans = photos('scan').sort((a, b) => dirRank(a) - dirRank(b) || (a.order || 0) - (b.order || 0));
      const needScan = rec.status === 'Completed';
      if (scans.length || needScan) {
        const scanTitle = (s) => {
          const custom = s.caption && s.caption !== 'CUPS Scan Image' ? s.caption : `Sample Scan: ${pt.lineNo} (${compactPS(pt.point)})`;
          const d = dirLabel(s.direction);
          return d && !custom.toLowerCase().includes(d.toLowerCase()) ? `${custom} - ${d}` : custom;
        };
        const pages = [];
        if (!scans.length) pages.push([{ t: 'scan', title: `Sample Scan: ${pt.lineNo} (${compactPS(pt.point)})`, missing: true }]);
        const half = scans.length > 1;
        for (let i = 0; i < scans.length; i += half ? 2 : 1) {
          const pg = [];
          for (const s of scans.slice(i, i + (half ? 2 : 1))) pg.push({ t: 'scan', title: scanTitle(s), direction: s.direction || '', half, img: await reportImage(s, 2200) });
          pages.push(pg);
        }
        pages.forEach((pg, pi) => {
          const sb = [{ t: 'spacer', h: half ? 8 : 24 }];
          pg.forEach((b, bi) => { if (bi) sb.push({ t: 'spacer', h: 14 }); sb.push(b); });
          if (p.options?.frScanOnOwnPage !== false || pi > 0) model.sections.push({ orientation: 'portrait', header: 'fr', blocks: sb, pointId: pt.id });
          else model.sections[model.sections.length - 1].blocks.push(...sb);
        });
      }
    }
  }
  // appendices removed from the Modern FR (user 2026-12-17)
  return model;
}

// Modern equipment register: Item | Brand | Model | Serial No. Blank cells are
// Pending Verification. Empty CUPS-unit model/S/N fall back to the old
// "Model – S/N 123" text from the Equipment grid (no values are invented).
function equipmentTable(p, tx) {
  const g = p.equipmentList && p.equipmentList.length > 1 ? p.equipmentList : defaultEquipment();
  const old = ((tx.equipment || []).find(([a]) => /cups equipment/i.test(a)) || [])[1] || '';
  const m = old.match(/^(.*?)\s*[–-]\s*S\/?N[:\s]*([\w-]+)/i);
  const rows = g.slice(1).filter((r) => r.some((x) => String(x || '').trim())).map((r, i) => {
    const c = [0, 1, 2, 3].map((j) => String(r[j] || '').trim());
    if (/cups unit/i.test(c[0]) && m) { if (!c[2]) c[2] = m[1].trim(); if (!c[3]) c[3] = m[2]; }
    return [{ text: c[0] || PENDING, bold: true, color: c[0] ? NAVY : RED }, ...c.slice(1).map((v) => (v ? { text: v } : pend()))];
  });
  return { t: 'table', style: 'ledger', widths: [1.1, 1.2, 1.4, 1.4], header: [EQUIPMENT_HEAD.map((x) => ({ text: x }))], body: rows, align: 'left', size: 9, fullWidth: true };
}

// Editable grids with defaults for older projects.
const grid = (tx, k) => (tx[k] && tx[k].length ? tx[k] : DEFAULT_FR_TEXT[k]);
// Grid (first row = header) as a ledger table; blank cells -> Pending Verification.
function ledgerGrid(g, R, widths, emptyText) {
  const [head, ...rows] = g;
  const n = head.length;
  const body = rows.filter((r) => r.some((x) => String(x || '').trim())).map((r) => Array.from({ length: n }, (_, j) => {
    const v = R(String(r[j] || '').trim());
    return j === 0 ? { text: v || PENDING, bold: true, color: v ? NAVY : RED } : v ? { text: v } : pend();
  }));
  if (!body.length) body.push([{ text: emptyText || PENDING, color: emptyText ? '#475467' : RED, colSpan: n }, ...Array(n - 1).fill({ text: '' })]);
  return { t: 'table', style: 'ledger', widths: widths || head.map(() => 1), header: [head.map((h) => ({ text: h }))], body, align: 'left', size: 8.5, fullWidth: true };
}


// Personnel grid; when none entered, list the report's prepared/reviewed signers (qualification details pending).
function personnelGrid(p, tx) {
  const g = grid(tx, 'personnel');
  if (g.slice(1).some((r) => r.some((x) => String(x || '').trim()))) return g;
  const fr = p.info.fr || {};
  const rows = ['prepared', 'reviewed'].map((k) => fr[k]).filter((x) => x && x.name).map((x) => [x.name, x.position || '', '', '', '', '']);
  return [g[0], ...rows];
}

function appendices(p, tx, R) {
  const scans = [];
  p.points.forEach((pt, i) => {
    const r = p.final[pt.id]; const k = classify2(p, r); const t = tone(p, k); const wl = parsePercent(r?.wallLoss);
    const ph = p.photos.filter((x) => x.pointId === pt.id && x.category === 'scan');
    const ids = ph.length ? ph.map((x) => (x.caption && x.caption !== 'CUPS Scan Image' ? x.caption : `${pt.lineNo} (${compactPS(pt.point)})`) + (x.direction ? ` - ${x.direction}` : '')).join('\n') : '';
    scans.push([{ text: String(i + 1).padStart(2, '0'), color: '#98A2B3' }, ids ? { text: ids } : k.key === 'restricted' || k.key === 'notinsp' ? { text: 'No scan (not fully scanned)', color: '#475467' } : pend(), { text: wl === null ? '-' : `${wl}%`, bold: true, color: t.fg }, k.key === 'pending' ? pend() : { text: t.label, pill: t }]);
  });
  return [
    { t: 'heading', text: 'Appendices' },
    { t: 'subheading', text: 'Appendix A - Scan records' },
    { t: 'table', style: 'ledger', widths: [0.4, 3, 0.8, 1.2], header: [['No', 'Scan identification', 'Wall loss', 'Classification'].map((x) => ({ text: x }))], body: scans, align: 'left', size: 8, fullWidth: true, repeatHeader: true },
    { t: 'group', blocks: [{ t: 'subheading', text: 'Appendix B - Personnel qualifications' }, ledgerGrid(personnelGrid(p, tx), R, [1.4, 1.2, 1, 0.6, 1, 0.8])] },
    { t: 'group', blocks: [{ t: 'subheading', text: 'Appendix C - Calibration and reference records' }, ledgerGrid(grid(tx, 'calRecords'), R, [1.6, 2, 1])] },
  ];
}

// Modern FR conclusion, generated from the final data (reference sample 11.1-11.5).
function frConclusion(p) {
  const bands = p.criteria.bands;
  const rows = p.points.map((pt) => ({ pt, r: p.final[pt.id], c: classify2(p, p.final[pt.id]) }));
  const name = (x) => `${x.pt.lineNo || PENDING} ${compactPS(x.pt.point)}`;
  const wlOf = (x) => parsePercent(x.r?.wallLoss);
  const done = rows.filter((x) => ['band', 'none', 'unclassified'].includes(x.c.key));
  const notDone = rows.filter((x) => !['band', 'none', 'unclassified'].includes(x.c.key));
  const wls = done.map(wlOf).filter((v) => v !== null);
  const count = (lab) => rows.filter((x) => x.c.key === 'band' && x.c.label === lab).length;
  const out = [];
  out.push({ t: 'subheading', text: 'Inspection completion' });
  out.push({ t: 'bullets', items: [`${done.length} of ${rows.length} planned pipe supports were screened by CUPS.${notDone.length ? ` Not fully scanned: ${notDone.map(name).join(', ')}.` : ' No outstanding items.'}`] });
  out.push({ t: 'subheading', text: 'General condition' });
  const parts = [rows.filter((x) => x.c.key === 'none').length ? `${rows.filter((x) => x.c.key === 'none').length} no significant indication` : '', ...bands.map((b) => (count(b.label) ? `${count(b.label)} ${b.label}` : ''))].filter(Boolean);
  const cmp = done.map((x) => { const pv = parsePercent(x.r?.prevWallLoss), cv = wlOf(x); return pv !== null && cv !== null ? +(cv - pv).toFixed(1) : null; }).filter((v) => v !== null);
  const top = done.filter((x) => wlOf(x) !== null).sort((a, b) => wlOf(b) - wlOf(a))[0];
  const gen = !wls.length ? 'No wall loss values recorded yet (Pending Verification).'
    : `${done.length} pipe support${done.length > 1 ? 's were' : ' was'} assessed. ${wls.length > 1 && Math.min(...wls) !== Math.max(...wls) ? `Wall loss ranged from ${Math.min(...wls)}% to ${Math.max(...wls)}%; the highest` : 'The highest'} wall loss of ${wlOf(top)}% was recorded at ${name(top)}${top.c.key === 'band' ? ` (${top.c.label} indication)` : ''}. Overall result: ${parts.join(', ')}.`;
  out.push({ t: 'para', text: gen, size: 9.5 });
  if (cmp.length) out.push({ t: 'bullets', items: [
    ...(cmp.length ? [`Compared with the previous campaign${p.info.prevCampaign ? ` (${p.info.prevCampaign})` : ''}: ${cmp.length} support${cmp.length > 1 ? 's' : ''} with a previous result; change from ${Math.min(...cmp) > 0 ? '+' : ''}${Math.min(...cmp)} to ${Math.max(...cmp) > 0 ? '+' : ''}${Math.max(...cmp)} percentage points. No corrosion rate is derived.`] : [])] });
  const sig = rows.filter((x) => (x.c.key === 'band' && bands.findIndex((b) => b.label === x.c.label) > 0) || x.c.key === 'unclassified').sort((a, b) => (wlOf(b) ?? -1) - (wlOf(a) ?? -1));
  if (sig.length) {
    out.push({ t: 'group', blocks: [{ t: 'subheading', text: 'Significant indications' }, { t: 'table', style: 'ledger', widths: [0.4, 1.8, 0.7, 0.9, 1.3], header: [['No', 'Line no.', 'Point', 'Wall loss', 'Classification'].map((t) => ({ text: t }))], body: sig.map((x) => {
      const t = tone(p, x.c);
      return [{ text: String(p.points.indexOf(x.pt) + 1).padStart(2, '0'), color: '#98A2B3' }, { text: x.pt.lineNo || PENDING, bold: true, color: NAVY }, { text: compactPS(x.pt.point) }, { text: wlOf(x) === null ? PENDING : `${wlOf(x)}%`, bold: true, color: t.fg }, { text: t.label, pill: t }];
    }), align: 'left', size: 8.5, fullWidth: true }] });
  } else out.push({ t: 'subheading', text: 'Significant indications' }, { t: 'bullets', items: [`No ${bands.slice(1).map((b) => b.label).join(' or ')} indications were found.`] });
  out.push({ t: 'subheading', text: 'Recommended follow-up actions (for client decision)' });
  const recs = [...bands].reverse().filter((b) => count(b.label)).map((b) => `${b.label} (${count(b.label)}): ${bandAction(b)}.`);
  if (notDone.length) recs.push(`Not fully scanned (${notDone.length}): client to decide whether access improvement or another method is needed.`);
  if (rows.some((x) => x.c.key === 'unclassified')) recs.push('Classification pending: confirm the classification of boundary values with the client.');
  out.push({ t: 'bullets', items: recs.length ? recs : ['Continue routine monitoring at the next inspection opportunity.'] });
  out.push({ t: 'callout', text: 'Limitations. Screening results only. No fitness-for-service, acceptance or rejection decision is made in this report.', fill: '#FFF8E6', color: '#5B4300' });
  return out;
}

// Distribution of results by deck area (reference sample layout).
function deckTable(p, ds) {
  const store = ds === 'final' ? p.final : p.prelim;
  const bands = p.criteria.bands;
  const rows = new Map();
  for (const pt of p.points) {
    const deck = String(pt.deck || '').trim() || PENDING;
    if (!rows.has(deck)) rows.set(deck, { n: 0, none: 0, res: 0, other: 0, ...Object.fromEntries(bands.map((b) => [b.label, 0])) });
    const r = rows.get(deck); r.n++;
    const c = classify2(p, store[pt.id]);
    if (c.key === 'band') r[c.label]++; else if (c.key === 'none') r.none++; else if (c.key === 'restricted' || c.key === 'notinsp') r.res++; else r.other++;
  }
  const tot = { n: 0, none: 0, res: 0, ...Object.fromEntries(bands.map((b) => [b.label, 0])) };
  const cell = (v, fg) => (v ? { text: String(v), bold: true, color: fg, align: 'center' } : { text: '-', color: '#98A2B3', align: 'center' });
  const body = [...rows.entries()].map(([deck, r]) => {
    Object.keys(tot).forEach((k) => { tot[k] += r[k] || 0; });
    return [{ text: deck, bold: true, color: deck === PENDING ? RED : NAVY }, { text: String(r.n), align: 'center' }, cell(r.none, '#2E7D32'), ...bands.map((b) => cell(r[b.label], tone(p, { key: 'band', label: b.label }).fg)), cell(r.res, '#475467')];
  });
  body.push([{ text: 'Total', bold: true }, { text: String(tot.n), bold: true, align: 'center' }, cell(tot.none, '#2E7D32'), ...bands.map((b) => cell(tot[b.label], tone(p, { key: 'band', label: b.label }).fg)), cell(tot.res, '#475467')].map((c) => ({ ...c, fill: '#F5F7FA' })));
  const head = ['Deck area', 'Supports', 'No significant', ...bands.map((b) => b.label), 'Restricted'].map((t, i) => ({ text: t, align: i ? 'center' : 'left' }));
  return { t: 'group', blocks: [{ t: 'subheading', text: 'Distribution by deck area' }, { t: 'table', style: 'ledger', widths: [2, 0.8, 1, ...bands.map(() => 0.8), 0.9], header: [head], body, align: 'left', size: 8.5, fullWidth: true }, { t: 'spacer', h: 8 }] };
}

// PR closing page: inspection status, auto remarks from the data, report status note.
function prStatus(p, ri) {
  const bands = p.criteria.bands;
  const list = (pred) => p.points.filter((pt) => pred(classify2(p, p.prelim[pt.id]), pt));
  const done = list((c) => c.key === 'band' || c.key === 'none' || c.key === 'unclassified');
  const out = list((c) => c.key === 'restricted' || c.key === 'notinsp' || c.key === 'pending');
  const name = (pt) => `${pt.lineNo || PENDING} ${compactPS(pt.point)}`;
  const wl = (pt) => { const v = parsePercent(p.prelim[pt.id]?.wallLoss); return v === null ? '' : ` (${v}%)`; };
  const remarks = [];
  for (const b of [...bands].reverse().slice(0, bands.length - 1)) {
    const hits = list((c) => c.key === 'band' && c.label === b.label);
    if (hits.length) remarks.push(`${b.label} indication${hits.length > 1 ? 's' : ''} (${hits.length}): ${hits.map((pt) => name(pt) + wl(pt)).join(', ')}.`);
  }
  const unc = list((c) => c.key === 'unclassified');
  if (unc.length) remarks.push(`Classification pending verification (${unc.length}): ${unc.map((pt) => name(pt) + wl(pt)).join(', ')}.`);
  if (out.length) remarks.push(`Not fully scanned (${out.length}): ${out.map(name).join(', ')}.`);
  if (!p.points.length) remarks.push('No inspection records yet (Pending Verification).');
  else if (!remarks.length) remarks.push('No significant indications were recorded.');
  const kv = (k, v) => [{ text: k, bold: true, color: NAVY }, typeof v === 'string' ? { text: v } : v];
  return [
    { t: 'heading', text: 'Remarks and Report Status' },
    { t: 'subheading', text: 'Inspection status' },
    { t: 'table', style: 'ledger', widths: [1.4, 3], header: [[{ text: 'Item' }, { text: 'Status' }]], body: [
      kv('Pipe supports planned / inspected', `${p.points.length} / ${done.length}`),
      kv('CUPS scan completed', `${done.length} of ${p.points.length}`),
      kv('Outstanding inspection items', out.length ? out.map(name).join(', ') : 'None'),
    ], align: 'left', size: 9, fullWidth: true },
    { t: 'subheading', text: 'Remarks' },
    { t: 'bullets', items: remarks },
    { t: 'callout', text: 'The results in this preliminary report are subject to review. CUPS results are screening estimates of wall loss; further examination may be needed to establish the actual remaining wall thickness. The indication bands are project-specific classifications agreed with the client, not acceptance or rejection criteria.', fill: '#FFF8E6', color: '#5B4300' },
  ];
}

// Modern: tone (text colour + soft pill fill) per result category.
function tone(p, k) {
  if (k.key === 'band') { const b = bandFor(k.label, p.criteria); const fg = accentOf(b?.fill || '#555555'); return { fg, bg: tint(fg, 0.86), label: k.label }; }
  if (k.key === 'none') return { fg: '#2E7D32', bg: '#E7F4EA', label: 'No significant' };
  if (k.key === 'restricted') return { fg: '#475467', bg: '#EEF0F4', label: 'Restricted' };
  if (k.key === 'notinsp') return { fg: '#475467', bg: '#EEF0F4', label: 'Not inspected' };
  return { fg: '#C00000', bg: '#FDECEC', label: 'Pending Verification' };
}
const limits = (p) => p.criteria.bands.slice(0, -1).map((b) => b.max).filter((x) => Number.isFinite(+x));

// Classification legend (Modern, Equipment section): pill, range with a 0-100% scale, meaning, action.
function classificationTable(p) {
  const none = tone(p, { key: 'none' });
  const rows = [
    [{ text: 'No significant', pill: none }, { text: 'No measurable loss', color: none.fg, bold: true }, { text: 'Noise or slight indication only' }, { text: 'Routine monitoring' }],
    ...p.criteria.bands.map((b) => {
      const t = tone(p, { key: 'band', label: b.label });
      return [{ text: b.label, pill: t }, { text: `${describeBand(b)} wall loss`, bold: true, color: t.fg, bar: { from: b.min, to: b.max, color: t.fg } }, { text: b.meaning || fallback(b).meaning || '' }, { text: bandAction(b) }];
    }),
  ];
  return { t: 'table', style: 'ledger', widths: [1, 1.15, 1.45, 2.1], header: [['Classification', 'Wall loss range', 'Meaning', 'Recommended action'].map((x) => ({ text: x }))], body: rows, align: 'left', size: 8.5, fullWidth: true };
}

// Modern inspection summary: one clean ledger row per pipe support.
function frLedger(p) {
  const marks = limits(p);
  const hasPrev = p.points.some((pt) => parsePercent(p.final[pt.id]?.prevWallLoss) !== null);
  const noMm = (c) => (c.color === RED || !c.text ? c : { ...c, text: c.text.replace(/mm(\*?)$/, '$1') });
  const body = orderedPoints(p, 'FR').map((pt, i) => {
    const r = p.final[pt.id];
    const k = classify2(p, r);
    const t = tone(p, k);
    const wl = r ? parsePercent(r.wallLoss) : null;
    let wlc;
    if (k.key === 'pending') wlc = pend();
    else if (k.key === 'restricted' || k.key === 'notinsp') wlc = { text: '-', color: '#98A2B3' };
    else if (wl !== null) wlc = { text: `${wl}%`, bold: true, size: 9.5, color: t.fg, bar: { from: 0, to: wl, color: t.fg, marks } };
    else wlc = { text: 'Nil', color: '#98A2B3' };
    let rem = '';
    if (k.key === 'restricted' || k.key === 'notinsp') rem = r.remarks || r.resultText || (k.key === 'restricted' ? 'Restricted scan area' : 'Not inspected');
    else if (r?.remarks && !detectClassText(r.remarks)) rem = r.remarks;
    const row = [
      { text: String(i + 1).padStart(2, '0'), color: '#98A2B3', align: 'center' },
      pt.lineNo ? { text: pt.lineNo, bold: true, color: NAVY, sub: compactPS(pt.point) || PENDING } : { ...pend(), sub: compactPS(pt.point) },
      { text: pt.pipeSize || '', align: 'center' },
      { ...noMm(thkCell(r, 'nominal')), align: 'center' }, { ...noMm(thkCell(r, 'remaining')), align: 'center' },
      { text: r?.surface || 'N/A' },
      wlc,
      k.key === 'pending' ? pend() : { text: t.label, pill: t, inset: 8 },
      { text: rem, color: '#475467', size: 7.5 },
    ];
    if (hasPrev) {
      // previous campaign shown under the current wall loss (keeps the table on one page)
      const pv = parsePercent(r?.prevWallLoss);
      const ch = pv !== null && wl !== null ? +(wl - pv).toFixed(1) : null;
      row[6] = { ...row[6], subSize: 6.5, sub: pv === null ? 'Prev. NA' : `Prev. ${pv}%${ch === null ? '' : ` (${ch > 0 ? '+' : ''}${ch})`}` };
    }
    return row;
  });
  const h = (text, align) => ({ text, align });
  const head = [h('No', 'center'), h('Pipe support'), h('Size', 'center'), h('Nominal\n(mm)', 'center'), h('Remaining\n(mm)', 'center'), h('Surface'), h(hasPrev ? 'Wall loss / prev.' : 'Wall loss'), h('Classification'), h('Remarks')];
  const widths = hasPrev ? [0.3, 1.38, 0.42, 0.66, 0.74, 0.84, 0.9, 1.06, 1.12] : [0.3, 1.4, 0.42, 0.66, 0.74, 0.86, 0.78, 1.08, 1.2];
  const tbl = { t: 'table', style: 'ledger', widths, header: [head], body, align: 'left', size: 8, repeatHeader: true, fullWidth: true, tight: body.length > 10 }; // tighter rows so the legend fits under the table
  if (!hasPrev) return tbl;
  return [tbl, { t: 'para', size: 7.5, color: '#667085', text: `Prev. = wall loss from the previous campaign${p.info.prevCampaign ? ` (${p.info.prevCampaign})` : ''}; change in percentage points. NA: no previous result. No corrosion rate is derived.` }];
}

// Modern template: one compact sheet per pipe support - title, result
// banner, data row, the three site photos side by side, then the ISONIC
// scans side by side (Upstream | Downstream).
async function modernSheet(p, pt, rec, i, n, heading) {
  const blocks = [];
  if (heading) blocks.push(heading);
  blocks.push({ t: 'psTitle', no: i + 1, of: n, title: `${pt.lineNo || PENDING}  /  ${compactPS(pt.point)}`, sub: [pt.deck, pt.pipeSize ? `${pt.pipeSize} pipe` : ''].filter(Boolean).join('  ·  ') });
  blocks.push(banner(p, pt, rec), { t: 'spacer', h: 6 }, detailTable(p, pt, rec), { t: 'spacer', h: 10 });
  const photos = (cat) => p.photos.filter((x) => x.pointId === pt.id && x.category === cat).sort((a, b) => (a.order || 0) - (b.order || 0));
  const slot = async (cat, ph) => (ph ? { img: await reportImage(ph, 1400), caption: ph.caption || catLabel(cat) } : { missing: true, caption: catLabel(cat) });
  const gen = photos('general'), bot = photos('bottom'), acc = photos('access'), add = photos('additional');
  // Two columns: General View | Close View (bottom-side view used as the close view when no close-up was taken)
  const close = acc[0] || bot[0];
  const items = [await slot('general', gen[0]), { ...(await slot('access', close)), caption: close && close.caption && close.caption !== catLabel(close.category) ? close.caption : 'Close View' }];
  // only these two are printed in the Modern sheet (user request); other photos stay in the project for Classic
  const scans = photos('scan').sort((a, b) => dirRank(a) - dirRank(b) || (a.order || 0) - (b.order || 0));
  if (scans.length || rec.status === 'Completed') {
    const its = [];
    for (const sc of scans) its.push({ title: sc.caption && sc.caption !== 'CUPS Scan Image' ? sc.caption : `${pt.lineNo} (${compactPS(pt.point)})`, direction: sc.direction || '', img: await reportImage(sc, 1600) });
    const rows = its.length ? chunk(its, 2).map((r) => ({ t: 'scanRow', items: r })) : [{ t: 'scanRow', items: [{ missing: true, title: `${pt.lineNo} (${compactPS(pt.point)})` }] }];
    // keep the heading with the first row of scans
    blocks.push({ t: 'group', blocks: [{ t: 'subheading', text: 'CUPS scan results' }, rows[0]] }, ...rows.slice(1));
  }
  // site photographs below the scans (user request)
  blocks.push({ t: 'group', blocks: [{ t: 'subheading', text: 'Site photographs' }, { t: 'photos', small: true, cols: 2, rows: chunk(items, 2) }] });
  return blocks;
}

// ------------------------------------------------------------------
const chunk = (a, n) => { const o = []; for (let i = 0; i < a.length; i += n) o.push(a.slice(i, i + n)); return o; };
const dirRank = (ph) => (ph.direction === 'upstream' ? 0 : ph.direction === 'downstream' ? 1 : 2);
const compactPS = (s) => String(s || '').replace(/^PS-?/i, 'PS');
const psLong = (s) => { const m = String(s || '').match(/(\d+)/); return m ? `PIPE SUPPORT-${m[1]}` : s || PENDING; };
function paras(arr, text) { String(text || '').split(/\n\s*\n/).filter((t) => t.trim()).forEach((t) => arr.push({ t: 'para', text: t.trim(), justify: true })); }
function hdr(labels, opts = {}) { return labels.map((l) => ({ text: l, bold: true, fill: opts.fill === undefined ? HEAD_FILL : opts.fill })); }
const mm = (v) => { const n = parseNum(v); return n === null ? null : `${n.toFixed(2)}mm`; }; // thickness readings always 2 d.p. (user request)

function gridTable(label, grid, shadeEmpty = false) {
  if (!grid || !grid.length) return { t: 'spacer', h: 0 };
  const cols = grid[0].length;
  const header = [grid[0].map((c, i) => ({ text: i === 0 ? (c || label) : c, bold: true }))];
  const body = grid.slice(1).map((row) => row.map((c, i) => ({ text: c || '', bold: true, fill: shadeEmpty && i > 0 && !c ? '#BFBFBF' : null })));
  return { t: 'table', widths: [2, ...Array(cols - 1).fill(1)], header, body, align: 'center', size: 9, caption: label };
}

function legendTable(p) {
  const bands = p.criteria.bands;
  return {
    t: 'table', widths: bands.map(() => 1), align: 'center', size: 8, maxWidth: 260,
    header: [[{ text: 'CUPS Indication Legend', bold: true, colSpan: bands.length, size: 10 }, ...bands.slice(1).map(() => ({ text: '' }))], bands.map((b) => ({ text: `${b.label} Indication`, bold: true }))],
    body: [bands.map((b) => ({ text: `${describeBand(b)} Wall Loss`, fill: b.fill, color: b.text }))],
  };
}

function resultCell(p, rec, isFR) {
  if (!rec) return pend();
  if (rec.status === 'Restricted') return { text: rec.resultText || (isFR ? 'CUPS restricted scan area' : 'Restricted scan area'), color: isFR ? resCol(p) : '#000' };
  if (rec.status === 'Not Inspected') return { text: rec.resultText || 'Not inspected', color: resCol(p) };
  const wl = parsePercent(rec.wallLoss);
  const cls = recordClass(rec, p.criteria);
  if (wl === null) return rec.resultText ? { text: rec.resultText } : pend();
  const band = bandFor(cls.label, p.criteria);
  if (!cls.label) return { runs: [{ text: `${wl}% ` }, { text: '(Classification Pending Verification)', color: RED }] };
  return { text: isFR ? `${wl}%` : `${wl}% ${cls.label} Indication`, fill: band?.fill, color: band?.text };
}

function remarksText(p, rec, isFR) {
  if (!rec) return pend();
  if (rec.status !== 'Completed') return { text: rec.remarks || (rec.status === 'Restricted' ? 'Restricted scan area' : 'Not inspected'), color: resCol(p) };
  if (!isFR) return rec.remarks ? { text: rec.remarks } : { text: '' };
  const cls = recordClass(rec, p.criteria).label;
  const base = ['Minor', 'Major', 'Severe'].includes(cls) ? `${cls} Indication` : '';
  const rem = rec.remarks && !(base && detectClassText(rec.remarks)) ? rec.remarks : '';
  const t = [base, rem].filter(Boolean).join(' - ');
  return t ? { text: t } : pend();
}

function prTable(p) {
  const header = [hdr(['No', 'Line No.', 'Pipe Size', 'Measured Thickness', 'Probe Used', 'Location', 'Inspection Point', 'Surface Condition', 'Result (%Wall Loss)', 'Remarks'])];
  const body = orderedPoints(p, 'PR').map((pt, i) => {
    const r = p.prelim[pt.id] || {};
    const restricted = r.status !== 'Completed';
    const line = /^unknown\//i.test(pt.lineNo) ? { runs: [{ text: pt.lineNo.slice(0, 8), color: RED }, { text: pt.lineNo.slice(8) }] } : pt.lineNo ? { text: pt.lineNo } : pend();
    return [
      { text: String(i + 1) }, line, pt.pipeSize ? { text: pt.pipeSize } : pend(),
      mm(r.measuredThk) ? { text: mm(r.measuredThk) } : restricted ? { text: 'N/A' } : pend(),
      r.probe ? { text: r.probe } : restricted ? { text: 'N/A' } : { text: '' },
      { text: pt.deck || '' }, pt.point ? { text: pt.point } : pend(),
      { text: r.surface || (restricted ? 'N/A' : '') },
      resultCell(p, r, false), { ...remarksText(p, r, false), color: restricted ? resCol(p) : undefined },
    ];
  });
  return { t: 'table', widths: [0.45, 1.25, 0.8, 0.95, 0.95, 1, 0.9, 0.9, 1.6, 0.85], header, body, align: 'center', size: 8, rowHeight: 34, repeatHeader: true };
}

function frSummaryTable(p) {
  const header = [hdr(['No', 'Line No.', 'Inspection Point', 'Pipe Size', 'Nominal Wall Thickness', 'Remaining Wall Thickness', 'Surface Condition', 'Results\n(%Wall Loss)', 'Remarks'])];
  const body = orderedPoints(p, 'FR').map((pt, i) => {
    const r = p.final[pt.id];
    return [
      { text: String(i + 1) }, pt.lineNo ? { text: pt.lineNo } : pend(), { text: pt.point || PENDING }, { text: pt.pipeSize || '' },
      thkCell(r, 'nominal'), thkCell(r, 'remaining'), { text: r?.surface || 'N/A' },
      resultCell(p, r, true), remarksText(p, r, true),
    ];
  });
  return { t: 'table', widths: [0.35, 1.3, 0.8, 0.6, 0.75, 0.75, 0.9, 1.3, 1.6], header, body, align: 'center', size: 7.5, rowHeight: 26, repeatHeader: true, fullWidth: true };
}

function thkCell(r, which) {
  if (!r) return pend();
  if (which === 'nominal') {
    const v = r.refBasis === 'verified' ? r.refWT : r.nominalWT;
    return mm(v) ? { text: mm(v) + (r.refBasis === 'verified' ? '*' : '') } : r.status === 'Completed' ? pend() : { text: 'N/A' };
  }
  return mm(r.remainingWT) ? { text: mm(r.remainingWT) } : r.status === 'Completed' ? pend() : { text: 'N/A' };
}

function detailTable(p, pt, rec) {
  const header = [hdr(['PIPE ID', 'INSPECTION POINT', 'PIPE SIZE (inch)', 'NOMINAL WALL THICKNESS', 'REMAINING WALL THICKNESS', 'APPROX. WALL LOSS (%)', 'REMARKS'])];
  const res = resultCell(p, rec, true);
  return {
    t: 'table', widths: [1.1, 1.1, 0.8, 0.9, 0.9, 1, 1.4], header, align: 'center', size: 8, fullWidth: true,
    body: [[pt.lineNo ? { text: pt.lineNo } : pend(), { text: psLong(pt.point) }, { text: pt.pipeSize || '' }, thkCell(rec, 'nominal'), thkCell(rec, 'remaining'), { ...res, fill: null }, remarksText(p, rec, true)]],
  };
}

export { classify };

// ---------------- Modern template: client-friendly summary ----------------
const NAVY = '#13294B';
const NONE = { label: 'No significant indication', fill: '#DCEFE0', text: '#1B5E20' };
const fallback = (b) => DEFAULT_CRITERIA.bands.find((d) => d.label === b.label) || {};
const bandMeaning = (b) => b.meaning || fallback(b).meaning || '';
const bandAction = (b) => b.action || fallback(b).action || '';

function classify2(p, r) {
  if (!r) return { key: 'pending' };
  if (r.status === 'Restricted') return { key: 'restricted' };
  if (r.status === 'Not Inspected') return { key: 'notinsp' };
  const c = recordClass(r, p.criteria);
  if (c.label) return { key: 'band', label: c.label };
  if (parsePercent(r.wallLoss) !== null) return { key: 'unclassified' };
  if (r.resultText || r.status === 'Completed') return { key: 'none' };
  return { key: 'pending' };
}

function dashboard(p, ds, withLegend, compact) {
  const store = ds === 'final' ? p.final : p.prelim;
  const bands = p.criteria.bands;
  const cnt = { none: 0, restricted: 0, notinsp: 0, unclassified: 0, pending: 0 };
  bands.forEach((b) => { cnt[b.label] = 0; });
  const findings = [];
  for (const pt of p.points) {
    const r = store[pt.id];
    const c = classify2(p, r);
    if (c.key === 'band') cnt[c.label]++; else cnt[c.key]++;
    const rank = c.key === 'band' ? bands.findIndex((b) => b.label === c.label) : c.key === 'unclassified' ? 50 : c.key === 'restricted' || c.key === 'notinsp' ? -1 : -9;
    const attention = (c.key === 'band' && rank > 0) || c.key === 'unclassified'; // restricted supports are not listed here (user request)
    if (attention) findings.push({ pt, r, c, rank, wl: parsePercent(r?.wallLoss) ?? -1 });
  }
  const restrictedFill = p.criteria.restrictedFill || '#FDE2E1';
  const scope = Math.max(1, p.points.length);
  const kpis = [
    { label: 'Pipe supports in scope', value: p.points.length, fill: NAVY, color: '#FFFFFF', hero: true },
    { label: NONE.label, value: cnt.none, fill: NONE.fill, color: NONE.text, accent: '#2E7D32' },
    ...bands.map((b) => ({ label: `${b.label} indication`, value: cnt[b.label], fill: b.fill, color: b.text || '#000000', accent: accentOf(b.fill) })),
    { label: 'Restricted / not inspected', value: cnt.restricted + cnt.notinsp, fill: restrictedFill, color: '#475467', accent: '#475467' },
  ];
  kpis.forEach((k) => { if (!k.hero) k.pct = Math.round((k.value / scope) * 100); });
  const segments = [
    { label: NONE.label, value: cnt.none, fill: NONE.fill },
    ...bands.map((b) => ({ label: b.label, value: cnt[b.label], fill: b.fill })),
    { label: 'Classification pending', value: cnt.unclassified, fill: '#FFE0B2' },
    { label: 'Restricted / not inspected', value: cnt.restricted + cnt.notinsp, fill: restrictedFill },
    { label: 'Result pending', value: cnt.pending, fill: '#E0E0E0' },
  ].filter((x) => x.value > 0);
  const out = [{ t: 'kpis', items: kpis, compact }, { t: 'spacer', h: compact ? 3 : 6 }, { t: 'bar', segments, total: p.points.length, compact }, { t: 'spacer', h: compact ? 3 : 6 }];

  const high = bands.slice(1).map((b) => b.label);
  const nHigh = findings.filter((f) => f.c.key === 'band' || f.c.key === 'unclassified').length;
  const nRes = cnt.restricted + cnt.notinsp;
  if (!p.points.length) out.push({ t: 'callout', text: 'No pipe supports entered yet - results Pending Verification.', fill: '#FDECEC', color: '#C00000' });
  else out.push({ t: 'callout', text: nHigh
    ? `${nHigh} pipe support${nHigh > 1 ? 's' : ''} need${nHigh > 1 ? '' : 's'} attention (${high.join(' / ')} indication${cnt.unclassified ? ' or classification pending' : ''}).${nRes ? ` ${nRes} could not be fully scanned.` : ''}`
    : `No ${high.join(' or ')} indications were found.${nRes ? ` ${nRes} pipe support${nRes > 1 ? 's' : ''} could not be fully scanned.` : ''}`, fill: nHigh ? '#FFF4E5' : '#E8F5E9', color: nHigh ? '#8A4B00' : '#1B5E20' });

  // 'Key findings requiring attention' table removed (user 2026-12-17)
  if (out) return out;
  out.push({ t: 'subheading', text: 'Key findings requiring attention' });
  if (!findings.length) out.push({ t: 'para', text: 'None - all inspected pipe supports show no indication above the lowest classification.', size: 9.5 });
  else {
    findings.sort((a, b) => b.rank - a.rank || b.wl - a.wl);
    const restrictedAction = p.criteria.restrictedAction || DEFAULT_CRITERIA.restrictedAction;
    const body = findings.map((f, i) => {
      const band = f.c.key === 'band' ? bands.find((b) => b.label === f.c.label) : null;
      const chip = band ? { text: `${band.label}`, fill: band.fill, color: band.text, bold: true }
        : f.c.key === 'unclassified' ? { text: 'Pending classification', fill: '#FFE0B2', bold: true }
        : { text: f.c.key === 'restricted' ? 'Restricted' : 'Not inspected', fill: restrictedFill, color: '#475467', bold: true };
      return [
        { text: String(i + 1) }, { text: `${f.pt.lineNo} / ${compactPS(f.pt.point)}`, bold: true, align: 'left' }, { text: f.pt.deck || '' },
        { text: f.wl >= 0 ? `${f.wl}%` : '—' }, chip,
        { text: band ? bandAction(band) : f.c.key === 'unclassified' ? 'Confirm classification with client' : restrictedAction, align: 'left' },
      ];
    });
    out.push({ t: 'table', widths: compact ? [0.3, 1.6, 1.1, 0.6, 0.9, 2.6] : [0.3, 1.6, 1, 0.65, 0.95, 2.4], header: [hdr(['#', 'Pipe support', 'Location', 'Wall loss', 'Class', 'Recommended action'])], body, align: 'center', size: 8.5, repeatHeader: true, fullWidth: true });
  }
  if (withLegend) out.push(legendGroup(p));
  return out;
}

// Plain-language legend, kept together on one page: one colour card per
// classification with its wall-loss range drawn on a 0-100 % scale.
const legendStrip = (p) => ({ t: 'group', blocks: [{ t: 'subheading', text: 'Legend' }, legendGroup(p, true)] });
function legendGroup(p, compact = false) {
  const bands = p.criteria.bands;
  const restrictedFill = p.criteria.restrictedFill || '#FDE2E1';
  const cards = [
    { title: 'No significant indication', range: 'No measurable loss', meaning: 'Noise or slight indication only', action: 'Routine monitoring', fill: NONE.fill, accent: '#2E7D32', icon: '✓' },
    ...bands.map((b, i) => ({ title: `${b.label} indication`, range: `${describeBand(b)} wall loss`, meaning: bandMeaning(b), action: bandAction(b), fill: b.fill, accent: accentOf(b.fill), scale: [b.min, b.max], level: i + 1, levels: bands.length })),
  ];
  // Card background: a light tint; strong colours (e.g. Severe orange) get a lighter one.
  cards.forEach((c) => { c.bg = tint(c.fill, accentOf(c.fill) === String(c.fill).toUpperCase() ? 0.8 : 0.55); });
  if (compact) return { t: 'group', blocks: [{ t: 'legendCards', cards, compact: true }] };
  return { t: 'group', blocks: [
    { t: 'subheading', text: 'How to read the results' },
    { t: 'legendCards', cards },
    { t: 'para', text: 'Wall loss (%) = (Nominal thickness − Remaining thickness) ÷ Nominal thickness × 100. CUPS is a screening method; final decisions on further action rest with the client.', size: 8, color: '#555555' },
  ] };
}

function banner(p, pt, rec) {
  const c = classify2(p, rec);
  const wl = parsePercent(rec?.wallLoss);
  const band = c.key === 'band' ? bandFor(c.label, p.criteria) : null;
  let title, fill, color, sub;
  if (c.key === 'restricted' || c.key === 'notinsp') { title = c.key === 'restricted' ? 'RESTRICTED SCAN AREA' : 'NOT INSPECTED'; fill = p.criteria.restrictedFill || '#FDE2E1'; color = '#475467'; sub = rec?.remarks || rec?.resultText || 'Probe access limited - no CUPS result'; }
  else if (band) { title = `${band.label.toUpperCase()} INDICATION`; fill = band.fill; color = band.text || '#000'; sub = bandAction(band); }
  else if (c.key === 'unclassified') { title = 'CLASSIFICATION PENDING'; fill = '#FFE0B2'; color = '#8A4B00'; sub = 'Wall loss falls outside the agreed criteria bands - confirm with client'; }
  else if (c.key === 'none') { title = 'NO SIGNIFICANT INDICATION'; fill = NONE.fill; color = NONE.text; sub = rec?.resultText || 'No wall degradation detected'; }
  else { title = 'RESULT PENDING VERIFICATION'; fill = '#EEEEEE'; color = '#C00000'; sub = ''; }
  const nom = parseNum(rec?.refBasis === 'verified' ? rec?.refWT : rec?.nominalWT), rem = parseNum(rec?.remainingWT);
  return { t: 'banner', title, sub, fill, color, wl: wl, gaugeFill: band ? band.fill : fill, thk: nom !== null && rem !== null ? `Nominal ${nom.toFixed(2)} mm  ·  Remaining ${rem.toFixed(2)} mm` : '' };
}
