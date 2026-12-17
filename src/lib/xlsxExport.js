import * as XLSX from 'xlsx';
import { calcWallLoss, parsePercent } from './calc.js';
import { recordClass, reportNoOf, isNDD } from './model.js';
import { runQC, resultSummary, diffRecord } from './qc.js';

export function exportWorkbook(p) {
  const wb = XLSX.utils.book_new();
  const i = p.info;
  const info = [
    ['Field', 'Value'],
    ['Project Number', i.projectNo], ['Client', i.clientName], ['Platform / Asset', i.platform], ['Technique', i.technique],
    ['Location', i.location], ['Inspection Start', i.startDate], ['Inspection End', i.endDate], ['Mobilisation Date', i.mobilisationDate],
    ['Contractor', i.contractor], ['Project Status', p.status],
    ['PR Report No', reportNoOf(p, 'PR')], ['PR Revision', i.pr.revision], ['PR Prepared', i.pr.prepared.name], ['PR Reviewed', i.pr.reviewed.name], ['PR Approved', i.pr.approved.name],
    ['FR Report No', reportNoOf(p, 'FR')], ['FR Revision', i.fr.revision], ['FR Prepared', i.fr.prepared.name], ['FR Reviewed', i.fr.reviewed.name], ['FR Approved', i.fr.approved.name],
    ['Final data approved', p.finalApproval?.approved ? `Yes - ${p.finalApproval.by} ${p.finalApproval.date}` : 'No'],
    [], ['Acceptance criteria'], ...p.criteria.bands.map((b) => [b.label, `${b.minInc ? '>=' : '>'} ${b.min}% and ${b.maxInc ? '<=' : '<'} ${b.max}%`]),
  ];
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(info), 'Project Info');

  const pr = [['No.', 'Line No.', 'Pipe Size', 'Location', 'Inspection Point', 'Measured Thickness (mm)', 'Probe Used', 'Surface Condition', 'Wall Loss (%)', 'Result Text', 'Indication Classification', 'Remarks', 'Inspection Status', 'Verified', 'Source']];
  p.points.forEach((pt, n) => {
    const r = p.prelim[pt.id] || {};
    pr.push([n + 1, pt.lineNo, pt.pipeSize, pt.deck, pt.point, isNDD(r) ? 'N/A' : r.measuredThk, r.probe, r.surface, isNDD(r) ? 'N/A' : parsePercent(r.wallLoss) ?? '', r.resultText, recordClass(r, p.criteria).label, r.remarks, r.status, r.verified ? 'Yes' : 'No', r.source]);
  });
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(pr), 'Preliminary Data');

  if (p.finalCreated) {
    const fr = [['No.', 'Line No.', 'Pipe Size', 'Location', 'Inspection Point', 'Nominal Wall Thickness (mm)', 'Reference Basis', 'Verified Reference Thickness (mm)', 'Remaining Wall Thickness (mm)', 'Calculated Wall Loss (%)', 'Reported Wall Loss (%)', 'Result Text', 'Indication Classification', 'Surface Condition', 'Remarks', 'Inspection Status', 'Verified', 'Verification Note']];
    p.points.forEach((pt, n) => {
      const r = p.final[pt.id] || {};
      const c = calcWallLoss(r);
      fr.push([n + 1, pt.lineNo, pt.pipeSize, pt.deck, pt.point, r.nominalWT, r.refBasis === 'verified' ? 'Verified reference' : 'Nominal', r.refWT, isNDD(r) ? 'N/A' : r.remainingWT, isNDD(r) ? 'N/A' : c.value ?? '', isNDD(r) ? 'N/A' : parsePercent(r.wallLoss) ?? '', // NDD: N/A (user 2026-12-17)
       r.resultText, recordClass(r, p.criteria).label, r.surface, r.remarks, r.status, r.verified ? 'Yes' : 'No', r.verifiedNote]);
    });
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(fr), 'Final Data');
    const cmp = [['Pipe ID', 'Inspection Point', 'Preliminary Result', 'Final Result', 'Difference (pp)', 'Differences', 'Verification Status']];
    p.points.forEach((pt) => {
      const a = p.prelim[pt.id], b = p.final[pt.id];
      const d = a && b ? diffRecord(a, b, p) : { summary: 'missing record' };
      cmp.push([pt.lineNo, pt.point, resultSummary(a, p), resultSummary(b, p), d.diff ?? '', d.summary, b?.verified ? 'Verified' : 'Pending Verification']);
    });
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(cmp), 'PR vs FR Comparison');
  }

  const qc = [['Report', 'Level', 'Check', 'Message']];
  for (const t of ['PR', 'FR']) {
    if (t === 'FR' && !p.finalCreated) continue;
    for (const x of runQC(p, t).issues) qc.push([t, x.level.toUpperCase(), x.check, x.message]);
  }
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(qc), 'QC');

  const out = XLSX.write(wb, { bookType: 'xlsx', type: 'array' });
  return new Blob([out], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
}

export function templateWorkbook() {
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([
    ['No', 'Line No.', 'Pipe Size', 'Measured Thickness', 'Probe Used', 'Location', 'Inspection Point', 'Surface Condition', 'Result (%Wall Loss)', 'Remarks', 'Inspection Status'],
    [1, '300-PL-04515', "12''", '30.5mm', '300 Curvature', 'MEZZANINE DECK', 'PS-1', 'Satisfactory', '72% Severe Indication', 'SRUT Completed', 'Completed'],
  ]), 'Preliminary template');
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([
    ['No', 'Line No.', 'Inspection Point', 'Pipe Size', 'Nominal Wall Thickness', 'Remaining Wall Thickness', 'Surface Condition', 'Results (%Wall Loss)', 'Remarks', 'Inspection Status'],
    [1, '300-PL-04515', 'PS-1', "12''", '28.58mm', '19.72mm', 'Satisfactory', '31%', 'Major Indication', 'Completed'],
  ]), 'Final template');
  const out = XLSX.write(wb, { bookType: 'xlsx', type: 'array' });
  return new Blob([out], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
}

export function download(blob, name) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob); a.download = name;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 4000);
}
