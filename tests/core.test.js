import test from 'node:test';
import assert from 'node:assert/strict';
import { classify, calcWallLoss, parsePercent, normPoint, pointKey, DEFAULT_CRITERIA } from '../src/lib/calc.js';
import { demoProject, stats, createFinalFromPrelim, newProject, addPoint, applyImport, finalDataHash } from '../src/lib/model.js';
import { runQC } from '../src/lib/qc.js';
import { autoMapping, detectHeaderRow, rowsFromTable, guessTarget, detectMetadata } from '../src/lib/importers.js';
import { inferPoint, inferCategory } from '../src/lib/images.js';

test('classification follows criteria and never guesses gap values', () => {
  assert.equal(classify(22).label, 'Minor');
  assert.equal(classify(31).label, 'Major');
  assert.equal(classify(72).label, 'Severe');
  assert.equal(classify(30).label, '');
  assert.ok(classify(30).ambiguous);
  assert.ok(classify(50.5).ambiguous);
});

test('wall loss uses reference thickness and flags remaining > reference', () => {
  assert.equal(calcWallLoss({ nominalWT: '28.58', remainingWT: '19.72' }).value, 31);
  assert.equal(Math.round(calcWallLoss({ nominalWT: '10', refBasis: 'verified', refWT: '8', remainingWT: '6' }).value), 25);
  assert.match(calcWallLoss({ nominalWT: '6.02', remainingWT: '12.5' }).error, /exceeds/);
});

test('parsing helpers', () => {
  assert.equal(parsePercent('72% Severe Indication'), 72);
  assert.equal(parsePercent('No wall degradation was detected.'), null);
  assert.equal(normPoint('PIPE SUPPORT-4'), 'PS-4');
  assert.equal(normPoint('PS1'), 'PS-1');
  assert.equal(pointKey('100-DC-64110(Actual Tag)', 'PS-1'), pointKey('100-DC-64110', 'PS1'));
});

test('reference demo project: 16 points, PR stats', () => {
  const p = demoProject();
  assert.equal(p.points.length, 16);
  const s = stats(p, 'prelim');
  assert.equal(s.restricted, 2);
  assert.equal(s.severe, 1);
  assert.equal(s.minor, 9);
  const f = stats(p, 'final');
  assert.equal(f.restricted, 2);
  assert.equal(f.major, 1); // 31% is Major under the criteria
});

test('QC catches the inconsistencies in the reference FR', () => {
  const p = demoProject();
  const qc = runQC(p, 'FR');
  const msgs = qc.issues.map((i) => i.message).join('\n');
  assert.match(msgs, /100-VH-63202.*reported wall loss 21% ≠ calculated 57/);
  assert.match(msgs, /80-PL-10104-91430Y.*exceeds reference/);
  assert.match(msgs, /300-PL-04515.*"Severe Indication".*"Major"/);
  assert.match(msgs, /50-PL-04522.*reported wall loss 23% ≠ calculated 52/);
  assert.match(msgs, /preliminary vs final differ.*72% → 31%/);
  assert.match(msgs, /not been approved/);
  assert.ok(qc.errors > 0);
});

test('PR->FR conversion never copies preliminary results', () => {
  const p = newProject();
  const pt = addPoint(p, { lineNo: 'X-1', point: 'PS-1' });
  Object.assign(p.prelim[pt.id], { wallLoss: '40', measuredThk: '12', resultText: 'x', remarks: 'r', surface: 'Satisfactory' });
  createFinalFromPrelim(p);
  const f = p.final[pt.id];
  assert.equal(f.wallLoss, ''); assert.equal(f.nominalWT, ''); assert.equal(f.remainingWT, ''); assert.equal(f.remarks, '');
  assert.equal(f.verified, false);
});

test('import never overwrites verified/manual values', () => {
  const p = newProject();
  const pt = addPoint(p, { lineNo: 'A-1', point: 'PS-1' });
  p.prelim[pt.id].wallLoss = '20'; p.prelim[pt.id].verified = true;
  const rep = applyImport(p, [{ lineNo: 'A-1', point: 'PS1', wallLoss: '25%' }], 'prelim', 'merge', 'f.xlsx');
  assert.equal(p.prelim[pt.id].wallLoss, '20');
  assert.equal(rep.conflicts.length, 1);
});

test('spreadsheet header detection and mapping', () => {
  const aoa = [['PRELIMINARY REPORT'], [], ['No', 'Line No.', 'Pipe Size', 'Measured Thickness', 'Probe Uesd', 'DECK AREA', 'Inspection Point', 'Surface Condition', 'Result (%Wall Loss)', 'Remarks'], ['1', '300-PL-04515', "12''", '30.5mm', '300 Curvature', 'MEZZ', 'PS-1', 'Satisfactory', '72% Severe Indication', 'SRUT Completed']];
  const h = detectHeaderRow(aoa);
  assert.equal(h.row, 2);
  const m = autoMapping(aoa[2]);
  assert.deepEqual(m, ['no', 'lineNo', 'pipeSize', 'measuredThk', 'probe', 'deck', 'point', 'surface', 'wallLoss', 'remarks']);
  assert.equal(guessTarget(m), 'prelim');
  const fm = autoMapping(['No', 'Line No.', 'Inspection Point', 'Pipe Size', 'Nominal Wall Thickness', 'Remaining Wall Thickness', 'Results (%Wall Loss)']);
  assert.deepEqual(fm, ['no', 'lineNo', 'point', 'pipeSize', 'nominalWT', 'remainingWT', 'wallLoss']);
  assert.equal(rowsFromTable(aoa, 2, m).length, 1);
});

test('metadata detection', () => {
  const m = detectMetadata('AM-P-25-043-PR-002 Inspection date: 13th May 2025 - 24th May 2025 (HIBISCUS MALAYSIA LIMITED)');
  assert.equal(m.prReportNo, 'AM-P-25-043-PR-002');
  assert.equal(m.startDate, '2025-05-13'); assert.equal(m.endDate, '2025-05-24');
  assert.equal(m.clientName, 'HIBISCUS MALAYSIA LIMITED');
});

test('photo filename inference', () => {
  const p = demoProject();
  assert.equal(inferPoint('300-PL-04515_PS1_general.jpg', p.points)?.lineNo, '300-PL-04515');
  assert.equal(inferPoint('50-DC-64107 PS-3 bottom.jpg', p.points)?.point, 'PS-3');
  assert.equal(inferPoint('50-DC-64107.jpg', p.points), null); // ambiguous: 5 supports
  assert.equal(inferCategory('300-PL-04515 scan.png'), 'scan');
  assert.equal(inferCategory('x_access.jpg'), 'access');
});

test('approval hash changes with data', () => {
  const p = demoProject();
  const h = finalDataHash(p);
  p.final[p.points[0].id].remarks = 'changed';
  assert.notEqual(finalDataHash(p), h);
});

test('import matches "UNKNOWN/" prefixed line numbers by tag', async () => {
  const { findPoint } = await import('../src/lib/model.js');
  const p = demoProject();
  assert.equal(findPoint(p, '50-PL-04605-251490X', 'PS-1')?.lineNo, 'UNKNOWN/50-PL-04605-251490X');
});

test('ISONIC file names give line, pipe support and scan direction', async () => {
  const { parseIsonicName } = await import('../src/lib/images.js');
  assert.deepEqual(parseIsonicName('L2950.ps1.upstream..fmp'), { line: 'L2950', ps: 'PS-1', direction: 'upstream' });
  assert.deepEqual(parseIsonicName('L2950.ps2.downstream.png'), { line: 'L2950', ps: 'PS-2', direction: 'downstream' });
  assert.equal(parseIsonicName('300-PL-04515_PS1_general.jpg').direction, '');
  assert.equal(inferCategory('L2950.ps1.downstream.jpg'), 'scan');
  const pts = [{ id: 'a', lineNo: '6"-P-L2950-A1', point: 'PS-1' }, { id: 'b', lineNo: '6"-P-L2950-A1', point: 'PS-2' }, { id: 'c', lineNo: '50-DC-64107', point: 'PS-1' }];
  assert.equal(inferPoint('L2950.ps2.upstream.png', pts)?.id, 'b');
  assert.equal(inferPoint('L9999.ps1.upstream.png', pts), null);
});

test('ISONIC .fmp reader: header, curve, A-scans and %FSH', async () => {
  const fs = await import('node:fs');
  const { parseFmp, toFSH } = await import('../src/lib/fmp.js');
  const buf = fs.readFileSync(new URL('./fixtures/L2950.ps1.downstream.fmp', import.meta.url));
  const r = await parseFmp(buf, 'L2950.ps1.downstream..fmp');
  assert.equal(r.date, '24-May-2022');
  assert.equal(r.operator, 'yuga');
  assert.equal(r.scans, 400);
  assert.equal(r.curve[0], 478);
  assert.deepEqual([r.line, r.ps, r.direction], ['L2950', 'PS-1', 'downstream']);
  assert.equal(r.peak.raw, 66);
  assert.equal(r.peak.sample, 28);
  assert.equal(Math.round(r.peak.fsh * 10) / 10, 12.9);
  assert.equal(Math.round(toFSH(511)), 100);
});
