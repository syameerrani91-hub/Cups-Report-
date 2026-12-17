// Turns the operator's ISONIC interpretations (one per .fmp file, e.g. the
// upstream and downstream scan of a pipe support) into the preliminary
// result for that pipe support. Rules:
//   - nothing is calculated from the signal: wall loss is what the operator typed
//   - a pipe support's wall loss is the highest value typed for its scans
//   - a verified record is never changed
//   - a field the user typed in the results table is kept (listed in `kept`)
import { emptyPrelim } from './model.js';
import { parsePercent } from './calc.js';

const DIR = { upstream: 'Upstream', downstream: 'Downstream' };

export function isonicResult(entries) {
  const done = entries.filter((e) => e.interp);
  if (!done.length) return null;
  const st = done.map((e) => e.interp.status || 'Completed');
  const status = st.includes('Completed') ? 'Completed' : st.every((s) => s === 'Not Inspected') ? 'Not Inspected' : 'Restricted';
  const wls = done.filter((e) => (e.interp.status || 'Completed') === 'Completed').map((e) => parsePercent(e.interp.wallLoss)).filter((v) => v !== null);
  const latest = [...done].sort((a, b) => String(b.savedAt || '').localeCompare(String(a.savedAt || '')));
  const thk = latest.map((e) => String(e.interp.measuredThk || '').trim()).find(Boolean) || '';
  const labelled = done.filter((e) => String(e.interp.label || '').trim());
  const resultText = labelled.map((e) => (labelled.length > 1 && DIR[e.direction] ? `${DIR[e.direction]}: ${e.interp.label.trim()}` : e.interp.label.trim())).join('; ');
  const nominalWT = latest.map((e) => String(e.interp.nominalWT || '').trim()).find(Boolean) || '';
  return { status, wallLoss: wls.length ? String(Math.max(...wls)) : '', measuredThk: thk, resultText, nominalWT };
}

// Mutates project d. Returns { skipped: 'verified' } or { kept: [field...] }.
// latest: true when the operator presses Confirm / Update in the ISONIC screen - the
// interpretation is then the newest edit and replaces values typed earlier in the
// Results Table (user 2026-12-17: table must follow the update). Verified rows are never changed.
export function applyIsonicToPoint(d, pointId, { latest = false } = {}) {
  const res = isonicResult((d.isonic || []).filter((e) => e.pointId === pointId));
  if (!res) return { kept: [] };
  if (!d.prelim[pointId]) d.prelim[pointId] = emptyPrelim();
  const r = d.prelim[pointId];
  if (r.verified) return { skipped: 'verified' };
  const kept = [];
  const { nominalWT, ...pr } = res;
  applyNominal(d, pointId, nominalWT, kept, latest);
  const unmark = (rec, k) => { if (rec.manual) rec.manual = rec.manual.filter((x) => x !== k); };
  for (const [k, v] of Object.entries(pr)) {
    if (!latest && (r.manual || []).includes(k) && String(r[k] ?? '') !== String(v)) { kept.push(k); continue; }
    if (latest) unmark(r, k);
    if (k === 'measuredThk' && !v) continue; // never blank a thickness the operator did not re-enter
    r[k] = v;
  }
  r.source = 'ISONIC Viewer';
  // a class picked by hand earlier no longer applies to the new interpretation
  if (latest && r.classOverride) { r.classOverride = ''; unmark(r, 'classOverride'); }
  // once a final dataset exists, the interpretation also updates its result (never a verified or hand-typed value)
  const f = d.final && d.final[pointId];
  if (f && !f.verified) {
    // remaining thickness from the viewer is worked out from the FINAL nominal, so it belongs here too
    for (const [k, v] of [['wallLoss', pr.wallLoss], ['resultText', pr.resultText], ['remainingWT', pr.measuredThk]]) {
      if (k === 'remainingWT' && !v) continue;
      if (!latest && (f.manual || []).includes(k)) continue;
      if (latest) unmark(f, k);
      f[k] = v;
    }
    if (pr.wallLoss) f.wallLossSource = 'ISONIC interpretation';
    if (latest && f.classOverride) { f.classOverride = ''; unmark(f, 'classOverride'); }
  }
  return { kept };
}

// Nominal wall thickness typed in the viewer belongs to the FINAL dataset only
// (never mixed with the preliminary measured thickness). Written when the final
// record exists, is not verified, and the user did not type a nominal there.
export function applyNominal(d, pointId, nominalWT, kept = [], latest = false) {
  const v = String(nominalWT || '').trim();
  const f = d.final && d.final[pointId];
  if (!v || !f || f.verified) return;
  if (!latest && (f.manual || []).includes('nominalWT') && String(f.nominalWT ?? '') !== v) { kept.push('nominalWT'); return; }
  if (latest && f.manual) f.manual = f.manual.filter((x) => x !== 'nominalWT');
  f.nominalWT = v;
}

// Nominal thickness for a point from its saved ISONIC interpretations.
export function isonicNominal(d, pointId) {
  return isonicResult((d.isonic || []).filter((e) => e.pointId === pointId))?.nominalWT || '';
}
