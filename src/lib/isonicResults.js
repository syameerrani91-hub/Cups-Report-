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
  return { status, wallLoss: wls.length ? String(Math.max(...wls)) : '', measuredThk: thk, resultText };
}

// Mutates project d. Returns { skipped: 'verified' } or { kept: [field...] }.
export function applyIsonicToPoint(d, pointId) {
  const res = isonicResult((d.isonic || []).filter((e) => e.pointId === pointId));
  if (!res) return { kept: [] };
  if (!d.prelim[pointId]) d.prelim[pointId] = emptyPrelim();
  const r = d.prelim[pointId];
  if (r.verified) return { skipped: 'verified' };
  const kept = [];
  for (const [k, v] of Object.entries(res)) {
    if ((r.manual || []).includes(k) && String(r[k] ?? '') !== String(v)) { kept.push(k); continue; }
    if (k === 'measuredThk' && !v) continue; // never blank a thickness the operator did not re-enter
    r[k] = v;
  }
  r.source = 'ISONIC Viewer';
  return { kept };
}
