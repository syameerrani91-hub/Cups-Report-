import { test } from 'node:test';
import assert from 'node:assert/strict';
import { isonicResult, applyIsonicToPoint } from '../src/lib/isonicResults.js';
import { emptyPrelim } from '../src/lib/model.js';

const e = (direction, interp, savedAt = '2026-12-10T01:00:00Z') => ({ pointId: 'p1', direction, interp, savedAt });

test('highest typed wall loss of the scans wins, labels keep direction', () => {
  const r = isonicResult([e('upstream', { status: 'Completed', wallLoss: '18', label: '18% Wall Loss Noted' }), e('downstream', { status: 'Completed', wallLoss: '31%', label: '31% Wall Loss Noted' })]);
  assert.equal(r.status, 'Completed');
  assert.equal(r.wallLoss, '31');
  assert.equal(r.resultText, 'Upstream: 18% Wall Loss Noted; Downstream: 31% Wall Loss Noted');
});

test('restricted scans give no wall loss; one completed scan makes the PS completed', () => {
  assert.equal(isonicResult([e('upstream', { status: 'Restricted', label: 'Restricted scan area' })]).status, 'Restricted');
  const r = isonicResult([e('upstream', { status: 'Restricted', wallLoss: '40' }), e('downstream', { status: 'Completed', wallLoss: '' })]);
  assert.equal(r.status, 'Completed');
  assert.equal(r.wallLoss, '');
});

test('no interpretation -> nothing', () => {
  assert.equal(isonicResult([{ pointId: 'p1' }]), null);
});

test('verified record is never changed; manual fields are kept', () => {
  const d = { prelim: { p1: { ...emptyPrelim(), verified: true, wallLoss: '10' } }, isonic: [e('', { status: 'Completed', wallLoss: '45' })] };
  assert.deepEqual(applyIsonicToPoint(d, 'p1'), { skipped: 'verified' });
  assert.equal(d.prelim.p1.wallLoss, '10');
  d.prelim.p1 = { ...emptyPrelim(), wallLoss: '12', manual: ['wallLoss'] };
  d.isonic[0].interp.measuredThk = '12.1';
  assert.deepEqual(applyIsonicToPoint(d, 'p1'), { kept: ['wallLoss'] });
  assert.equal(d.prelim.p1.wallLoss, '12');
  assert.equal(d.prelim.p1.measuredThk, '12.1');
  assert.equal(d.prelim.p1.source, 'ISONIC Viewer');
});

test('nominal thk from the viewer goes to the final dataset only', async () => {
  const { applyIsonicToPoint } = await import('../src/lib/isonicResults.js');
  const d = { isonic: [{ pointId: 'p1', direction: 'upstream', savedAt: '1', interp: { status: 'Completed', nominalWT: '8.74', measuredThk: '8.19', wallLoss: '26' } }], prelim: {}, final: { p1: { nominalWT: '', manual: [], verified: false } } };
  applyIsonicToPoint(d, 'p1');
  assert.equal(d.final.p1.nominalWT, '8.74');
  assert.equal(d.prelim.p1.measuredThk, '8.19');
  assert.equal(d.prelim.p1.nominalWT, undefined);
  d.final.p1 = { nominalWT: '9', manual: ['nominalWT'], verified: false };
  const r = applyIsonicToPoint(d, 'p1');
  assert.equal(d.final.p1.nominalWT, '9');
  assert.ok(r.kept.includes('nominalWT'));
});
