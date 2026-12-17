import { DEFAULT_CRITERIA, isBlank, normLine, normPoint, pointKey, parseNum, parsePercent, detectClassText, isRestrictedText, longDate, classify } from './calc.js';

export const uid = (p = 'id') => `${p}_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;

export const STATUSES = ['Completed', 'Restricted', 'Not Inspected'];
export const PROJECT_STATUSES = ['Draft', 'Pending Review', 'Approved', 'Issued'];
export const SURFACES = ['Satisfactory', 'Rusty Surface', 'Coating Damage', 'Others', 'N/A'];

export const PHOTO_CATEGORIES = [
  { key: 'general', label: 'General View', required: true },
  { key: 'access', label: 'Close View', required: true }, // was 'Access Point View'; close-up of the support (user, 2026-12-10)
  // 2026-12-16: per PS the user wants only the CUPS scan + General View + Close View.
  // bottom / additional are kept so older projects still open; the UI no longer offers them.
  { key: 'bottom', label: 'View From Bottom Side', required: false, legacy: true },
  { key: 'additional', label: 'Additional Inspection View', required: false, legacy: true },
  { key: 'scan', label: 'CUPS Scan Image', required: true },
];
export const SLOT_CATEGORIES = PHOTO_CATEGORIES.filter((c) => !c.legacy);
export const catLabel = (k) => PHOTO_CATEGORIES.find((c) => c.key === k)?.label || k;

export const PR_SECTIONS = [
  { key: 'cover', label: 'Cover page' },
  { key: 'summary', label: 'Preliminary inspection summary' },
  { key: 'legend', label: 'CUPS indication legend' },
  { key: 'table', label: 'Preliminary inspection data table' },
];
export const FR_SECTIONS = [
  { key: 'cover', label: 'Cover page' },
  { key: 'revision', label: 'Revision status / summary of changes' },
  { key: 'toc', label: 'Table of contents' },
  { key: 'exec', label: '1.0 Executive Summary' },
  { key: 'intro', label: '2.0 Introduction' },
  { key: 'objective', label: '3.0 Objective' },
  { key: 'scope', label: '4.0 Scope of Work' },
  { key: 'conclusion', label: '5.0 Conclusion and Recommendation' },
  { key: 'equipment', label: '6.0 Equipment & Acceptance Criteria' },
  { key: 'summaryTable', label: '7.0 Inspection Summary' },
  { key: 'details', label: '8.0 Detailed Inspection Findings (per pipe support)' },
  { key: 'appendix', label: 'Appendices (Modern)' },
];

export const TOKENS = {
  '{{client}}': 'Client name',
  '{{platform}}': 'Platform / asset',
  '{{location}}': 'Inspection location',
  '{{total}}': 'No. of pipe supports in scope',
  '{{inspected}}': 'No. inspected (completed)',
  '{{indications}}': 'No. with wall-loss indication',
  '{{minor}}': 'No. Minor', '{{major}}': 'No. Major', '{{severe}}': 'No. Severe',
  '{{restricted}}': 'No. restricted scan',
  '{{startDate}}': 'Start date', '{{endDate}}': 'End date', '{{mobDate}}': 'Mobilisation date',
  '{{contractor}}': 'Inspection contractor', '{{technique}}': 'Technique',
};

const signer = () => ({ name: '', position: '', date: '', signatureBlobId: null });
// Report number is set by the studio from the project number (user 2026-12-16):
// <project no>-CUPS-PR-001 for the Preliminary, <project no>-CUPS-FR-001 for the Final.
export const projectBaseNo = (no) => String(no || '').trim().replace(/(-CUPS)?-(PR|FR)-\d+$/i, '');
export const reportNoOf = (p, type) => { const base = projectBaseNo(p?.info?.projectNo); return base ? `${base}-CUPS-${String(type).toUpperCase()}-001` : ''; };
const reportInfo = (rev = 'A') => ({ reportNo: '', revision: rev, prepared: signer(), reviewed: signer(), approved: signer() });

// Older projects saved the original template wording; these are swapped for the corrected text when a report is built.
export const LEGACY_TEXT = new Map([
  ['A total of {{total}} pipe support were inspected with Corrosion Under Pipe Support (CUPS) technique at {{platform}} platform as per client requirement. Of these, {{indications}} pipe support was observe the wall loss while {{restricted}} pipe support had restricted scan area due to the limited access for the probe and the rest of the pipe support was inspected successfully.', 'A total of {{total}} pipe supports were inspected using the Corrosion Under Pipe Support (CUPS) technique at {{platform}} platform as per client requirement. Of these, wall loss was observed at {{indications}} pipe support(s), {{restricted}} pipe support(s) had a restricted scan area due to limited probe access, and the remaining pipe supports were inspected successfully.'],
  ['The remaining pipe support to be continued monitored in future inspection within next opportunity.', 'The pipe supports shall continue to be monitored in future inspections at the next opportunity.'],
]);
export const upgradeText = (t) => (typeof t === 'string' && LEGACY_TEXT.has(t) ? LEGACY_TEXT.get(t) : t);

export const DEFAULT_FR_TEXT = {
  exec: 'A Corrosion Under Pipe Support (CUPS) technique using guided ultrasonic wave was carried out on selected piping with pipe supports at {{client}} ({{platform}}). A total of {{total}} pipe supports were inspected, with {{indications}} of them showing significant signs of localized corrosion or metal loss at the time of inspection and {{restricted}} pipe supports had restricted scan areas due to limited access for the probe. Please refer to Inspection Summary for further details.',
  intro: 'As requested by {{client}} ({{platform}}), Corrosion Under Pipe Support (CUPS) was carried out on selected piping with pipe supports at {{client}} ({{platform}}).\n\nThe inspection team was mobilised to {{location}}, on {{mobDate}}, whereby the above inspection was carried out from {{startDate}} till {{endDate}} at {{client}} ({{platform}}).',
  objective: 'The purpose of the inspection was to screen for corrosion or metal loss at the selected piping. There are visual indications of suspected metal loss occurring at some of the supports from the client.',
  scope: [
    'To carry out 100% screening on selected pipe support as requested by the client.',
    'To locate any signs of significant corrosion.',
    'To estimate the metal loss (If any)',
    'To report any other anomalies found during the inspection.',
    'To submit a full inspection, report complete with sketches, scan results and photography proof.',
  ],
  conclusionIntro: 'Based on the inspection result the following conclusion shall be applied:',
  conclusion: [
    'A total of {{total}} pipe supports were inspected using the Corrosion Under Pipe Support (CUPS) technique at {{platform}} platform as per client requirement. Of these, wall loss was observed at {{indications}} pipe support(s), {{restricted}} pipe support(s) had a restricted scan area due to limited probe access, and the remaining pipe supports were inspected successfully.',
    'The pipe supports shall continue to be monitored in future inspections at the next opportunity.',
  ],
  acceptance: [
    'The acceptance criteria shall be determined by the client since this inspection has been carried out with the agreed conditions as discussed in pre-mobilised meeting. Hence, if there is any sign of significant indications present at the inspected areas shall highlight to the client.',
    'Since this is a screening tool, the client shall decide if further investigation shall be carry out to determine the actual severity of the findings.',
    'All flaws indicated in the CUPS shall be classified as following:',
  ],
  equipment: [
    ['CUPS Equipment', 'ISONIC 2006 – S/N 804600708116'],
    ['Evaluation Software', 'CUPS INSPECTION SOFTWARE & CUPS POST PROCESSING SOFTWARE'],
  ],
  calibration: [
    ['Size', '2"', '4"', '6"', '8"', '10"', '12"'],
    ['Thickness(mm)', 'NA', '8', '10', '12', '16', '20'],
    ['Length(mm)', 'NA', '500', '500', '500', '500', '500'],
  ],
  probeRef: [
    ['Probe Type \\ Reference dB', '2"', '4"', '6"', '8"', '10"', '12"'],
    ['2"', 'NA', '', '', '', '', ''],
    ['4"', 'NA', '76dB', '', '', '', ''],
    ['6"', 'NA', '', '85dB', '', '', ''],
    ['8"', 'NA', '', '', '84dB', '', ''],
    ['10"', 'NA', '', '', '', '70.5dB', ''],
    ['12"', 'NA', '', '', '', '', '71dB'],
    ['Flat', 'NA', '', '', '64dB', '79dB', '86dB'],
  ],
  revisions: [
    ['A', '-', 'Issued for use', '-'],
  ],
  // Modern template extras (from the reference sample). Blank cells print as Pending Verification.
  distribution: [['Copy', 'Recipient', 'Format'], ['1', '{{client}}', 'PDF'], ['2', 'Velosi - project file', 'PDF']],
  methodology: [['Parameter', 'Information'], ['Written procedure', ''], ['Surface preparation', ''], ['Probe selection', ''], ['Probe positioning', ''], ['Scan coverage', ''], ['Reference arrangement', ''], ['Signal evaluation', ''], ['Personnel', '']],
  personnel: [['Name', 'Role', 'Scheme', 'Level', 'Cert. No.', 'Expiry']],
  calRecords: [['Record', 'Reference', 'Status'], ['Instrument calibration certificate', '', ''], ['Reference block certificates', '', ''], ['Sensitivity verification log', '', '']],
  summaryTitle: '{{client}} – ({{platform}})',
};

export const DEFAULT_PR_TEXT = {
  headerTitle: 'PRELIMINARY REPORT ( {{platform}} PLATFORM )',
  summary: 'A total of {{total}} pipe supports were screened using Corrosion Under Pipe Support (CUPS) technique at {{platform}} between {{startDate}} and {{endDate}}. {{indications}} pipe supports show wall-loss indications ({{minor}} Minor, {{major}} Major, {{severe}} Severe) and {{restricted}} pipe supports had restricted scan areas. These results are preliminary and subject to verification in the Final Inspection Report.',
};

// Equipment register printed in the Modern FR (Item | Brand | Model | Serial No.).
export const EQUIPMENT_HEAD = ['Item', 'Brand', 'Model', 'Serial No.'];
export const defaultEquipment = () => [EQUIPMENT_HEAD, ['CUPS unit', '', '', ''], ['Probe', '', '', ''], ['Encoder', '', '', '']];

export function newProject() {
  const now = new Date().toISOString();
  return {
    id: uid('prj'),
    schema: 1,
    createdAt: now,
    updatedAt: now,
    status: 'Draft',
    activeType: 'PR',
    info: {
      projectNo: '', clientName: '', clientShort: '', platform: '', technique: 'Corrosion Under Pipe Support (CUPS)',
      location: '', startDate: '', endDate: '', mobilisationDate: '', contractor: 'Velosi', scopeTitle: 'SELECTED PIPE SUPPORTS',
      pr: reportInfo('A'), fr: reportInfo('A'),
    },
    logos: { client: null, contractor: null },
    criteria: JSON.parse(JSON.stringify(DEFAULT_CRITERIA)),
    points: [],
    prelim: {},
    final: {},
    finalCreated: false,
    finalApproval: { approved: false, by: '', date: '', hash: '' },
    photos: [],
    files: [],
    isonic: [], // ISONIC .fmp files with the operator's interpretation
    text: { pr: JSON.parse(JSON.stringify(DEFAULT_PR_TEXT)), fr: JSON.parse(JSON.stringify(DEFAULT_FR_TEXT)) },
    sections: { pr: { hidden: ['summary'] }, fr: { hidden: ['revision'] } }, // revision page off by default (user request)
    revisionPageOff: true,
    options: { frRestrictedLast: true, frScanOnOwnPage: true, template: 'modern' },
    generated: [],
  };
}

// Standard remarks offered in the Results Table (free text still allowed).
export const REMARK_OPTIONS = [
  'Slightly / Noise Indication',
  'Minor Indication',
  'Major Indication',
  'Severe Indication',
  'No wall degradation was detected.',
  'CUPS cannot be done due to scanning probe access limited',
  'Restricted scan area',
  'Not inspected - no access',
];

export const emptyPrelim = () => ({ status: 'Completed', measuredThk: '', probe: '', surface: '', wallLoss: '', resultText: '', classReported: '', classOverride: '', remarks: '', verified: false, source: 'manual', manual: [] });
export const emptyFinal = () => ({ status: 'Completed', nominalWT: '', remainingWT: '', refBasis: 'nominal', refWT: '', wallLoss: '', wallLossSource: '', resultText: '', classReported: '', classOverride: '', remarks: '', surface: '', verified: false, verifiedNote: '', source: 'manual', manual: [] });

export function addPoint(p, fields = {}) {
  const pt = { id: uid('pt'), lineNo: '', pipeSize: '', deck: '', point: 'PS-1', ...fields };
  p.points.push(pt);
  p.prelim[pt.id] = emptyPrelim();
  if (p.finalCreated) p.final[pt.id] = emptyFinal();
  return pt;
}

export function findPoint(p, lineNo, point) {
  const k = pointKey(lineNo, point);
  const exact = p.points.find((x) => pointKey(x.lineNo, x.point) === k);
  if (exact) return exact;
  // Fallback: compare the tag after any "UNKNOWN/" style prefix, only if unique.
  const core = (s) => normLine(String(s || '').split('/').pop());
  const c = p.points.filter((x) => core(x.lineNo) === core(lineNo) && core(lineNo).length >= 5 && normPoint(x.point) === normPoint(point));
  return c.length === 1 ? c[0] : null;
}

// Effective classification for a record (dataset 'prelim' | 'final').
// No Defect Detected (user 2026-12-17): scan checked, no indication. Classification "NDD",
// wall loss N/A, remaining thickness N/A (nothing measured). Set by the ISONIC
// "No defect detected" label or by picking NDD in the Results Table.
export const NDD = 'NDD';
export const isNDD = (r) => !!r && (r.status || 'Completed') === 'Completed' && (r.classOverride === NDD || (!r.classOverride && /no defect detected/i.test(r.resultText || '') && !(parsePercent(r.wallLoss) > 0)));

export function recordClass(rec, criteria) {
  if (!rec) return { label: '', source: '' };
  if (rec.status === 'Restricted') return { label: 'Restricted', source: 'status' };
  if (rec.status === 'Not Inspected') return { label: 'Not Inspected', source: 'status' };
  if (isNDD(rec)) return { label: NDD, source: 'ndd' };
  if (rec.classOverride) return { label: rec.classOverride, source: 'override' };
  const wl = parsePercent(rec.wallLoss);
  if (wl === null) return { label: '', source: 'none' };
  const c = classify(wl, criteria);
  if (c.ambiguous) return { label: '', source: 'ambiguous', reason: c.reason };
  return { label: c.label, source: 'criteria' };
}

// Points ordered for a given report.
export function orderedPoints(p, type) {
  const pts = [...p.points];
  if (type === 'FR' && p.options?.frRestrictedLast) {
    const r = (pt) => (p.final[pt.id]?.status === 'Restricted' ? 1 : 0);
    return pts.map((x, i) => [x, i]).sort((a, b) => r(a[0]) - r(b[0]) || a[1] - b[1]).map((x) => x[0]);
  }
  return pts;
}

export function stats(p, dataset) {
  const ds = dataset === 'final' ? p.final : p.prelim;
  const s = { total: p.points.length, inspected: 0, restricted: 0, notInspected: 0, minor: 0, major: 0, severe: 0, indications: 0, unclassified: 0 };
  for (const pt of p.points) {
    const r = ds[pt.id];
    if (!r) continue;
    if (r.status === 'Restricted') { s.restricted++; continue; }
    if (r.status === 'Not Inspected') { s.notInspected++; continue; }
    s.inspected++;
    const c = recordClass(r, p.criteria).label;
    if (c === NDD) { /* inspected, no defect */ } else if (c === 'Minor') s.minor++; else if (c === 'Major') s.major++; else if (c === 'Severe') s.severe++;
    else if (parsePercent(r.wallLoss) !== null) s.unclassified++;
  }
  s.indications = s.minor + s.major + s.severe + s.unclassified;
  return s;
}

export function resolveTokens(text, p, dataset = 'final') {
  if (!text) return '';
  const s = stats(p, dataset);
  const i = p.info;
  const map = {
    '{{client}}': i.clientName || '[Client - Pending Verification]',
    '{{platform}}': i.platform || '[Platform - Pending Verification]',
    '{{location}}': i.location || '[Location - Pending Verification]',
    '{{total}}': s.total, '{{inspected}}': s.inspected, '{{indications}}': s.indications,
    '{{minor}}': s.minor, '{{major}}': s.major, '{{severe}}': s.severe, '{{restricted}}': s.restricted,
    '{{startDate}}': longDate(i.startDate) || '[Start date - Pending Verification]',
    '{{endDate}}': longDate(i.endDate) || '[End date - Pending Verification]',
    '{{mobDate}}': longDate(i.mobilisationDate) || '[Mobilisation date - Pending Verification]',
    '{{contractor}}': i.contractor || '', '{{technique}}': i.technique || '',
  };
  return String(text).replace(/\{\{\w+\}\}/g, (m) => (m in map ? String(map[m]) : m));
}

// ---------- Preliminary -> Final conversion ----------
// Re-uses identification (points), photos and project info. Final results
// start EMPTY: nothing from the preliminary result columns is copied into
// the final dataset. Status/surface are carried over as unverified
// suggestions because they describe physical access/condition.
export function createFinalFromPrelim(p) {
  for (const pt of p.points) {
    if (p.final[pt.id]) continue;
    const pr = p.prelim[pt.id] || {};
    // nominal WT typed in the ISONIC viewer is a final-dataset value, so it carries over
    const nom = [...(p.isonic || [])].filter((e) => e.pointId === pt.id && e.interp && String(e.interp.nominalWT || '').trim()).sort((a, b) => String(b.savedAt || '').localeCompare(String(a.savedAt || '')))[0];
    p.final[pt.id] = { ...emptyFinal(), status: pr.status || 'Completed', surface: pr.surface || '', nominalWT: nom ? String(nom.interp.nominalWT).trim() : '', source: 'carried from preliminary (identification only)' };
    // The operator's own ISONIC interpretation (not the preliminary table) fills the final result
    // so a Final Report can be produced straight away (user 2026-12-16). Still unverified.
    const iso = (p.isonic || []).filter((e) => e.pointId === pt.id && e.interp);
    if (iso.length) {
      const wls = iso.filter((e) => (e.interp.status || 'Completed') === 'Completed').map((e) => parseFloat(String(e.interp.wallLoss || '').replace('%', ''))).filter(Number.isFinite);
      const lab = iso.map((e) => String(e.interp.label || '').trim()).filter(Boolean);
      const thk = iso.map((e) => String(e.interp.measuredThk || '').trim()).find(Boolean) || '';
      Object.assign(p.final[pt.id], { remainingWT: thk, wallLoss: wls.length ? String(Math.max(...wls)) : '', wallLossSource: wls.length ? 'ISONIC interpretation' : '', resultText: lab.join('; '), source: 'ISONIC Viewer' });
    }
  }
  p.finalCreated = true;
  p.finalApproval = { approved: false, by: '', date: '', hash: '' };
  if (!p.info.fr.reportNo && p.info.pr.reportNo) p.info.fr.reportNo = p.info.pr.reportNo.replace(/PR/i, 'FR');
  for (const r of ['prepared', 'reviewed', 'approved']) {
    if (!p.info.fr[r].name) p.info.fr[r] = { ...p.info.pr[r], date: '', signatureBlobId: p.info.pr[r].signatureBlobId };
  }
  p.activeType = 'FR';
}

export function finalDataHash(p) {
  const s = JSON.stringify(p.points.map((pt) => {
    const f = p.final[pt.id] || {};
    return [pt.lineNo, pt.point, pt.pipeSize, f.status, f.nominalWT, f.remainingWT, f.refBasis, f.refWT, f.wallLoss, f.classOverride, f.remarks, f.resultText, f.surface];
  }));
  let h = 0;
  for (let i = 0; i < s.length; i++) h = (Math.imul(31, h) + s.charCodeAt(i)) | 0;
  return String(h);
}

export const approvalValid = (p) => p.finalApproval?.approved && p.finalApproval.hash === finalDataHash(p);

// ---------- Applying imported rows ----------
export const FIELD_DEFS = {
  identity: ['lineNo', 'pipeSize', 'deck', 'point'],
  prelim: ['status', 'measuredThk', 'probe', 'surface', 'wallLoss', 'resultText', 'classReported', 'remarks'],
  final: ['status', 'nominalWT', 'remainingWT', 'surface', 'wallLoss', 'resultText', 'classReported', 'remarks'],
};

// rows: [{lineNo, pipeSize, deck, point, measuredThk, nominalWT, remainingWT, probe, surface, wallLoss(raw), classification, remarks, status}]
export function applyImport(p, rows, target, mode, sourceName) {
  const report = { added: 0, updated: 0, conflicts: [], skipped: 0 };
  if (target === 'final' && !p.finalCreated) { p.finalCreated = true; }
  for (const raw of rows) {
    if (isBlank(raw.lineNo) && isBlank(raw.point)) { report.skipped++; continue; }
    const pointLabel = isBlank(raw.point) ? '' : normPoint(raw.point);
    let pt = mode === 'append' ? null : findPoint(p, raw.lineNo, pointLabel);
    let isNew = false;
    if (!pt) {
      pt = addPoint(p, { lineNo: String(raw.lineNo || '').trim(), pipeSize: String(raw.pipeSize || '').trim(), deck: String(raw.deck || '').trim(), point: pointLabel });
      if (target === 'final') p.final[pt.id] = p.final[pt.id] || emptyFinal();
      isNew = true; report.added++;
    } else {
      for (const f of ['pipeSize', 'deck']) if (isBlank(pt[f]) && !isBlank(raw[f])) pt[f] = String(raw[f]).trim();
      report.updated++;
    }
    const ds = target === 'final' ? p.final : p.prelim;
    if (!ds[pt.id]) ds[pt.id] = target === 'final' ? emptyFinal() : emptyPrelim();
    const rec = ds[pt.id];
    const incoming = normaliseImportedValues(raw, target);
    for (const [k, v] of Object.entries(incoming)) {
      if (isBlank(v)) continue;
      const cur = rec[k];
      const protectedField = rec.verified || (rec.manual || []).includes(k);
      if (!isBlank(cur) && String(cur) !== String(v) && protectedField) {
        report.conflicts.push(`${pt.lineNo} ${pt.point}: ${k} kept "${cur}" (verified/manual) - file has "${v}"`);
        continue;
      }
      rec[k] = v;
    }
    if (incoming.wallLoss && target === 'final') rec.wallLossSource = 'imported';
    rec.source = `import: ${sourceName}`;
    if (!isNew && !rec.verified) rec.verified = false;
  }
  return report;
}

export function normaliseImportedValues(raw, target) {
  const out = {};
  const resultRaw = raw.wallLoss;
  const remarks = raw.remarks;
  const restricted = isRestrictedText(resultRaw) || isRestrictedText(remarks) || /restrict/i.test(raw.status || '');
  const notInsp = /not\s*inspected/i.test(raw.status || '');
  out.status = restricted ? 'Restricted' : notInsp ? 'Not Inspected' : (!isBlank(raw.status) && /complet/i.test(raw.status) ? 'Completed' : 'Completed');
  const pct = parsePercent(resultRaw);
  if (pct !== null) out.wallLoss = String(pct);
  else if (!isBlank(resultRaw)) out.resultText = String(resultRaw).trim();
  const cls = detectClassText(raw.classification) || detectClassText(resultRaw) || detectClassText(remarks);
  if (cls) out.classReported = cls;
  if (!isBlank(remarks)) out.remarks = String(remarks).trim();
  if (!isBlank(raw.surface)) out.surface = String(raw.surface).trim();
  const num = (v) => { const n = parseNum(v); return n === null ? '' : String(n); };
  if (target === 'prelim') {
    if (!isBlank(raw.measuredThk)) out.measuredThk = num(raw.measuredThk);
    if (!isBlank(raw.probe)) out.probe = String(raw.probe).trim();
  } else {
    if (!isBlank(raw.nominalWT)) out.nominalWT = num(raw.nominalWT);
    if (!isBlank(raw.remainingWT)) out.remainingWT = num(raw.remainingWT);
  }
  return out;
}

// ---------- Reference demo project (from AM-P-25-043 PR-002 / FR-002) ----------
export function demoProject() {
  const p = newProject();
  Object.assign(p.info, {
    projectNo: 'AM-P-25-043', clientName: 'HIBISCUS MALAYSIA LIMITED', clientShort: 'Hibiscus', platform: 'KNDW-D',
    location: 'Labuan', startDate: '2025-05-13', endDate: '2025-05-24', mobilisationDate: '2025-05-12', contractor: 'Velosi',
  });
  p.info.pr.reportNo = 'AM-P-25-043-PR-002';
  p.info.fr.reportNo = 'AM-P-25-043-CUPS-FR-002';
  const sg = (name, position, date) => ({ name, position, date, signatureBlobId: null });
  p.info.pr.prepared = sg('Carl Ryan Kanyan', 'NDT Engineer', '25/05/2025');
  p.info.pr.reviewed = sg('Hafizul Ali', 'Project Manager', '26/05/2025');
  p.info.fr.prepared = sg('Carl Ryan Kanyan', 'NDT Engineer', '07/06/2025');
  p.info.fr.reviewed = sg('Hafizul Ali', 'Project Manager', '10/06/2025');
  const PR = [
    ['300-PL-04515', "12''", 'MEZZANINE DECK', 'PS-1', '30.5', '300 Curvature', 'Satisfactory', '72% Severe Indication', 'SRUT Completed'],
    ['250-VH-62110', "10''", 'MEZZANINE DECK', 'PS-1', '12.1', '250 Curvature', 'Satisfactory', '22% Minor Indication', 'SRUT Completed'],
    ['UNKNOWN/50-PL-04605-251490X', "2''", 'MEZZANINE DECK', 'PS-1', 'N/A', 'N/A', 'N/A', 'SRUT cannot be done due to scanning probe access limited.', 'SRUT Restricted Scan Area'],
    ['50-PL-04522', "2''", 'MEZZANINE DECK', 'PS-1', '12.1', '100 Curvature', 'Satisfactory', '23% Minor Indication', 'SRUT Completed'],
    ['80-PL-04502', "3.2''", 'MEZZANINE DECK', 'PS-1', '13.5', '100 Curvature', 'Satisfactory', '23% Minor Indication', 'SRUT Completed'],
    ['50-PL-04513', "2''", 'MEZZANINE DECK', 'PS-1', '12.3', '100 Curvature', 'Satisfactory', 'Slightly Indication/Noise', 'SRUT Completed'],
    ['50-PG-06013', "2''", 'CELLAR DECK', 'PS-1', '13.5', '100 Curvature', 'Satisfactory', '26% Minor Indication', 'SRUT Completed'],
    ['50-PG-04315', "2''", 'CELLAR DECK', 'PS-1', '12.1', '100 Curvature', 'Satisfactory', 'Slightly Indication/Noise', 'SRUT Completed'],
    ['100-VH-63202', "4''", 'CELLAR DECK', 'PS-1', '12.5', '100 Curvature', 'Satisfactory', '21% Minor Indication', 'SRUT Completed'],
    ['100-DC-64110(Actual Tag)', "4''", 'CELLAR DECK', 'PS-1', '12', '100 Curvature', 'Satisfactory', '20% Minor Indication', 'SRUT Completed'],
    ['80-PL-10104-91430Y', "3.2''", 'SUMP DECK', 'PS-1', '19.1', '100 Curvature', 'Satisfactory', '18% Minor Indication', 'SRUT Completed'],
    ['50-DC-64107', "2''", 'SUMP DECK', 'PS-1', '14.1', '100 Curvature', 'Rusty Surface', '28% Minor Indication', 'SRUT Completed'],
    ['50-DC-64107', "2''", 'SUMP DECK', 'PS-2', 'N/A', 'N/A', 'N/A', 'SRUT cannot be done due to scanning probe access limited.', 'SRUT Restricted Scan Area'],
    ['50-DC-64107', "2''", 'SUMP DECK', 'PS-3', '14.1', '100 Curvature', 'Satisfactory', 'Slightly Indication/Noise', 'SRUT Completed'],
    ['50-DC-64107', "2''", 'SUMP DECK', 'PS-4', '14.1', '100 Curvature', 'Satisfactory', 'Slightly Indication/Noise', 'SRUT Completed'],
    ['50-DC-64107', "2''", 'SUMP/SEA DECK', 'PS-5', '14.1', '100 Curvature', 'Rusty Surface', '27% Minor Indication', 'SRUT Completed'],
  ];
  applyImport(p, PR.map(([lineNo, pipeSize, deck, point, measuredThk, probe, surface, wallLoss, remarks]) => ({ lineNo, pipeSize, deck, point, measuredThk, probe, surface, wallLoss, remarks })), 'prelim', 'merge', 'AM-P-25-043-PR-002 (reference)');
  const FR = [
    ['300-PL-04515', 'PS-1', '28.58', '19.72', 'Satisfactory', '31%', 'Severe Indication'],
    ['250-VH-62110', 'PS-1', '7.8', '6.084', 'Satisfactory', '22%', 'Minor Indication'],
    ['50-PL-04522', 'PS-1', '14', '6.72', 'Satisfactory', '23%', 'Minor Indication'],
    ['80-PL-04502', 'PS-1', '8.74', '8.57', 'Satisfactory', '23%', 'Minor Indication'],
    ['50-PL-04513', 'PS-1', '11.13', '11.13', 'Satisfactory', 'No wall degradation was detected.', 'Slightly /Noise Indication'],
    ['50-PG-06013', 'PS-1', '8.74', '8.19', 'Satisfactory', '26%', 'Minor Indication'],
    ['50-PG-04315', 'PS-1', '11.07', '11.07', 'Satisfactory', 'No wall degradation was detected.', 'Slightly /Noise Indication'],
    ['100-VH-63202', 'PS-1', '11.07', '4.76', 'Satisfactory', '21%', 'Minor Indication'],
    ['100-DC-64110', 'PS-1', '6.02', '4.82', 'Satisfactory', '20%', 'Minor Indication'],
    ['80-PL-10104-91430Y', 'PS-1', '6.02', '12.5', 'Satisfactory', '18%', 'Minor Indication'],
    ['50-DC-64107', 'PS-1', '15.24', '4.1', 'Rusty Surface', '28%', 'Minor Indication'],
    ['50-DC-64107', 'PS-3', '5.54', '5.54', 'Satisfactory', 'No wall degradation was detected.', 'Slightly /Noise Indication'],
    ['50-DC-64107', 'PS-4', '5.54', '5.54', 'Satisfactory', 'No wall degradation was detected.', 'Slightly /Noise Indication'],
    ['50-DC-64107', 'PS-5', '5.54', '4', 'Satisfactory', '27%', 'Minor Indication'],
    ['UNKNOWN/50-PL-04605-251490X', 'PS-1', '5.54', '5.54', 'N/A', 'CUPS restricted scan area', 'CUPS cannot be done due to scanning probe access limited'],
    ['50-DC-64107', 'PS-2', '5.54', '5.54', 'Satisfactory', 'CUPS restricted scan area', 'CUPS cannot be done due to scanning probe access limited'],
  ];
  createFinalFromPrelim(p);
  applyImport(p, FR.map(([lineNo, point, nominalWT, remainingWT, surface, wallLoss, remarks]) => ({ lineNo, point, nominalWT, remainingWT, surface, wallLoss, remarks })), 'final', 'merge', 'AM-P-25-043-CUPS-FR-002 (reference)');
  p.activeType = 'PR';
  return p;
}

export { normLine, normPoint, pointKey };

// Location shown in Title Case when it was typed all in capitals (e.g. SUMP/SEA DECK -> Sump/Sea Deck).
export const deckCase = (d) => { const t = String(d || '').trim(); return t && t === t.toUpperCase() && /[A-Z]{2}/.test(t) ? t.toLowerCase().replace(/(^|[\s/(-])([a-z])/g, (m, a, b) => a + b.toUpperCase()) : t; };
