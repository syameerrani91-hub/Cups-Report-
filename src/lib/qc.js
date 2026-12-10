import { ASME_FIELDS } from './asme.js';
// Report validation. QC never changes data; it only reports.
import { calcWallLoss, classify, parsePercent, parseNum, isBlank, pointKey, normLine, normPoint, referenceThickness } from './calc.js';
import { recordClass, approvalValid, PHOTO_CATEGORIES, catLabel } from './model.js';
import { inferPoint } from './images.js';

const CHECKS = [
  ['info', 'Report number, dates, client and platform'],
  ['signoff', 'Prepared / Reviewed / Approved information'],
  ['logos', 'Client and contractor logos'],
  ['asme', 'ASME Section V examination record'],
  ['ids', 'Pipe identification and inspection points'],
  ['dupes', 'Duplicate inspection records'],
  ['thickness', 'Thickness values'],
  ['results', 'Results / wall loss values'],
  ['calc', 'Wall loss calculations'],
  ['class', 'Indication classifications'],
  ['verify', 'User verification of imported data'],
  ['compare', 'Preliminary vs final consistency'],
  ['approval', 'Final inspection data approval'],
  ['photos', 'Photographs present for each inspection point'],
  ['photoAssign', 'Photograph assignment and duplicates'],
];

export function runQC(p, type /* 'PR' | 'FR' */) {
  const issues = [];
  const add = (level, check, message, pointId) => issues.push({ level, check, message, pointId });
  const info = p.info;
  const ri = type === 'FR' ? info.fr : info.pr;
  const ptLabel = (pt) => `${pt.lineNo || '[no Line No.]'} / ${pt.point || '[no point]'}`;

  // ---- project information ----
  if (isBlank(ri.reportNo)) add('error', 'info', `Missing ${type} report number`);
  if (isBlank(info.startDate) || isBlank(info.endDate)) add('error', 'info', 'Missing inspection start/end date');
  else if (info.endDate < info.startDate) add('error', 'info', 'Inspection end date is before start date');
  if (type === 'FR' && isBlank(info.mobilisationDate)) add('warning', 'info', 'Mobilisation date missing (used in Introduction)');
  if (type === 'FR' && isBlank(info.location)) add('warning', 'info', 'Inspection location missing (used in Introduction)');
  if (info.mobilisationDate && info.startDate && info.mobilisationDate > info.startDate) add('warning', 'info', 'Mobilisation date is after inspection start date');
  if (isBlank(info.clientName)) add('error', 'info', 'Missing client name');
  if (isBlank(info.platform)) add('error', 'info', 'Missing platform / asset name');
  if (isBlank(info.projectNo)) add('warning', 'info', 'Missing project number');
  if (isBlank(ri.revision)) add('warning', 'info', 'Report revision not set');

  for (const r of ['prepared', 'reviewed']) {
    const s = ri[r];
    if (isBlank(s.name)) add('error', 'signoff', `${cap(r)} by: name missing`);
    if (isBlank(s.position)) add('warning', 'signoff', `${cap(r)} by: position missing`);
    if (isBlank(s.date)) add('warning', 'signoff', `${cap(r)} by: date missing`);
  }
  if (isBlank(ri.approved.name)) add('warning', 'signoff', 'Approved by: not yet filled (leave blank only if client approves on signed copy)');

  if (!p.logos.client) add('warning', 'logos', 'Client logo not uploaded');
  if (!p.logos.contractor) add('warning', 'logos', 'Contractor logo not uploaded');
  if (type === 'FR') { const miss = ASME_FIELDS.filter((f) => !String((p.asme || {})[f.key] || '').trim()); if (miss.length) miss.forEach((f) => add('warning', 'asme', `${f.label} not entered (ASME V record ${f.ref || 'item'})`)); else add('pass', 'asme', 'All ASME Section V examination record items entered'); }

  // ---- records ----
  if (!p.points.length) add('error', 'ids', 'No inspection records');
  const seen = new Map();
  const ds = type === 'FR' ? p.final : p.prelim;
  if (type === 'FR' && !p.finalCreated) add('error', 'compare', 'Final dataset not created yet - use "Create Final Report data from Preliminary" in the Comparison module');

  for (const pt of p.points) {
    const L = ptLabel(pt);
    if (isBlank(pt.lineNo)) add('error', 'ids', `Record ${p.points.indexOf(pt) + 1}: missing pipe identification (Line No.)`, pt.id);
    else if (/unknown/i.test(pt.lineNo)) add('warning', 'ids', `${L}: Line No. contains "UNKNOWN" - confirm pipe identification`, pt.id);
    if (isBlank(pt.point)) add('error', 'ids', `${L}: missing inspection point`, pt.id);
    if (isBlank(pt.pipeSize)) add('warning', 'ids', `${L}: pipe size missing`, pt.id);
    if (isBlank(pt.deck)) add('warning', 'ids', `${L}: deck area missing`, pt.id);
    const k = pointKey(pt.lineNo, pt.point);
    if (seen.has(k)) add('error', 'dupes', `Duplicate record: ${L} appears more than once`, pt.id); else seen.set(k, pt);

    const r = ds[pt.id];
    if (!r) { if (type === 'PR' || p.finalCreated) add('error', 'results', `${L}: no ${type === 'FR' ? 'final' : 'preliminary'} data record`, pt.id); continue; }
    const completed = r.status === 'Completed';
    const wl = parsePercent(r.wallLoss);

    if (type === 'PR') {
      if (completed && isBlank(r.measuredThk)) add('error', 'thickness', `${L}: measured thickness missing (will print "Pending Verification")`, pt.id);
      if (completed && isBlank(r.probe)) add('warning', 'thickness', `${L}: probe used not recorded`, pt.id);
    } else {
      if (isBlank(r.nominalWT) && r.refBasis !== 'verified') add(completed ? 'error' : 'warning', 'thickness', `${L}: nominal wall thickness missing`, pt.id);
      if (r.refBasis === 'verified' && isBlank(r.refWT)) add('error', 'thickness', `${L}: reference basis is "verified reference" but no reference thickness entered`, pt.id);
      if (completed && isBlank(r.remainingWT)) add('error', 'thickness', `${L}: remaining wall thickness missing`, pt.id);
      const c = calcWallLoss(r);
      if (c.error) add('error', 'calc', `${L}: ${c.error}`, pt.id);
      if (completed && c.value !== null) {
        if (wl !== null && Math.abs(c.value - wl) > (p.criteria.calcTolerance ?? 2)) {
          const msg = `${L}: reported wall loss ${wl}% ≠ calculated ${c.value.toFixed(1)}% from (${c.ref} − ${c.rem}) / ${c.ref} [${r.refBasis === 'verified' ? 'verified reference' : 'nominal'}]`;
          add(r.verified && r.verifiedNote ? 'warning' : 'error', 'calc', r.verified && r.verifiedNote ? `${msg} - accepted by user: "${r.verifiedNote}"` : msg, pt.id);
        }
        if (wl === null && isBlank(r.resultText) && c.value > (p.criteria.calcTolerance ?? 2)) add('warning', 'calc', `${L}: calculated wall loss ${c.value.toFixed(1)}% not yet accepted as the reported value`, pt.id);
        if (wl === null && /no wall degradation/i.test(r.resultText) && c.value > (p.criteria.calcTolerance ?? 2)) add('error', 'calc', `${L}: result says "no wall degradation" but thicknesses give ${c.value.toFixed(1)}% loss`, pt.id);
      }
    }
    if (completed && wl === null && isBlank(r.resultText)) add('error', 'results', `${L}: no result / wall loss recorded`, pt.id);
    if (!completed && wl !== null) add('warning', 'results', `${L}: status is ${r.status} but a wall loss value (${wl}%) is recorded`, pt.id);

    // classification
    if (completed && wl !== null) {
      const cl = classify(wl, p.criteria);
      if (cl.ambiguous && !r.classOverride) add('warning', 'class', `${L}: ${cl.reason}`, pt.id);
      const eff = recordClass(r, p.criteria).label;
      if (r.classOverride && cl.label && r.classOverride !== cl.label) add('warning', 'class', `${L}: manual classification "${r.classOverride}" differs from criteria result "${cl.label}" for ${wl}%`, pt.id);
      if (r.classReported && eff && r.classReported !== eff) add('error', 'class', `${L}: source data says "${r.classReported} Indication" but ${wl}% is "${eff}" under the acceptance criteria`, pt.id);
      for (const t of [r.remarks, r.resultText]) {
        const m = String(t || '').match(/\b(minor|major|severe)\b/i);
        if (m && eff && m[1].toLowerCase() !== eff.toLowerCase() && !r.classReported) add('error', 'class', `${L}: text mentions "${m[1]}" but classification is "${eff}"`, pt.id);
      }
    }
    if (!r.verified && /^import/.test(r.source || '')) add('warning', 'verify', `${L}: imported values not yet verified by user`, pt.id);
  }

  // ---- preliminary vs final ----
  if (type === 'FR' && p.finalCreated) {
    for (const pt of p.points) {
      const a = p.prelim[pt.id], b = p.final[pt.id];
      if (!a || !b) continue;
      const d = diffRecord(a, b, p);
      if (d.differs && !b.verified) add('warning', 'compare', `${ptLabel(pt)}: preliminary vs final differ (${d.summary}) - verify in Comparison`, pt.id);
    }
    const unverified = p.points.filter((pt) => p.final[pt.id] && !p.final[pt.id].verified).length;
    if (unverified) add('error', 'approval', `${unverified} final record(s) not yet verified`);
    if (!p.finalApproval?.approved) add('error', 'approval', 'Final inspection data has not been approved');
    else if (!approvalValid(p)) add('error', 'approval', 'Final data changed after approval - re-approval required');
  }

  // ---- photographs (Final report) ----
  if (type === 'FR') {
    const hashUse = new Map();
    const ptIds = new Set(p.points.map((x) => x.id));
    for (const ph of p.photos) {
      if (!ph.pointId) continue;
      if (!ptIds.has(ph.pointId)) { add('error', 'photoAssign', `Photo "${ph.fileName}" assigned to a deleted inspection point`); continue; }
      const arr = hashUse.get(ph.hash) || []; arr.push(ph); hashUse.set(ph.hash, arr);
      const pt = p.points.find((x) => x.id === ph.pointId);
      if (!ph.category) add('error', 'photoAssign', `Photo "${ph.fileName}" (${ptLabel(pt)}) has no category`, pt.id);
      if (ph.assignSource === 'filename' && !ph.confirmed) add('warning', 'photoAssign', `Photo "${ph.fileName}" auto-assigned from file name to ${ptLabel(pt)} - confirm`, pt.id);
      const sug = inferPoint(ph.fileName, p.points);
      if (sug && sug.id !== pt.id) add('error', 'photoAssign', `Photo "${ph.fileName}" is assigned to ${ptLabel(pt)} but its file name refers to ${ptLabel(sug)}`, pt.id);
    }
    for (const [, arr] of hashUse) if (arr.length > 1) add('error', 'photoAssign', `Duplicate photograph: same image used ${arr.length}× (${arr.map((x) => x.fileName).join(', ')})`);
    for (const pt of p.points) {
      const r = p.final[pt.id];
      const restricted = r && r.status !== 'Completed';
      for (const c of PHOTO_CATEGORIES.filter((c) => c.required)) {
        if (c.key === 'scan' && restricted) continue;
        const n = p.photos.filter((x) => x.pointId === pt.id && x.category === c.key).length;
        if (!n) add('warning', 'photos', `${ptLabel(pt)}: missing ${catLabel(c.key)} - blank area will be flagged in report`, pt.id);
      }
    }
    const un = p.photos.filter((x) => !x.pointId).length;
    if (un) add('warning', 'photoAssign', `${un} uploaded photo(s)/scan(s) not assigned to any inspection point`);
  }

  const relevant = CHECKS.filter(([k]) => type === 'FR' || !['calc', 'compare', 'approval', 'photos', 'photoAssign'].includes(k));
  const passes = relevant.filter(([k]) => !issues.some((i) => i.check === k)).map(([k, label]) => ({ level: 'pass', check: k, message: label }));
  return {
    issues: [...issues, ...passes],
    errors: issues.filter((i) => i.level === 'error').length,
    warnings: issues.filter((i) => i.level === 'warning').length,
    passed: passes.length,
    checks: relevant,
  };
}

const cap = (s) => s[0].toUpperCase() + s.slice(1);

export function resultSummary(r, p, dataset) {
  if (!r) return '—';
  if (r.status === 'Restricted') return 'Restricted scan area';
  if (r.status === 'Not Inspected') return 'Not inspected';
  const wl = parsePercent(r.wallLoss);
  const cl = recordClass(r, p.criteria).label;
  if (wl !== null) return `${wl}%${cl ? ' ' + cl : ''}`;
  return r.resultText || 'Pending';
}

export function diffRecord(a, b, p) {
  const wa = parsePercent(a.wallLoss), wb = parsePercent(b.wallLoss);
  const ca = recordClass(a, p.criteria).label, cb = recordClass(b, p.criteria).label;
  const parts = [];
  let diff = null;
  if (a.status !== b.status) parts.push(`status ${a.status} → ${b.status}`);
  if (wa !== null && wb !== null) { diff = +(wb - wa).toFixed(2); if (Math.abs(diff) > (p.criteria.compareTolerance ?? 5)) parts.push(`wall loss ${wa}% → ${wb}%`); }
  else if ((wa === null) !== (wb === null)) parts.push(`wall loss ${wa ?? '—'} → ${wb ?? '—'}`);
  if (ca && cb && ca !== cb) parts.push(`class ${ca} → ${cb}`);
  if (isBlank(b.wallLoss) && isBlank(b.resultText) && b.status === 'Completed') parts.push('final result not entered');
  return { differs: parts.length > 0, summary: parts.join('; '), diff };
}
