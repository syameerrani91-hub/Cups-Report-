import test from 'node:test';
import assert from 'node:assert/strict';
import { dropOldScans, dedupeScans } from '../src/lib/scanDedupe.js';

const scan = (id, dir, extra = {}) => ({ id, blobId: 'b' + id, pointId: 'p4', category: 'scan', assignSource: 'isonic', direction: dir, hash: 'h' + id, order: 0, ...extra });

test('re-opened file: the earlier downstream scan is replaced, upstream kept', () => {
  const d = { photos: [scan('a', 'downstream'), scan('u', 'upstream')], isonic: [{ id: 'e1', scanPhotoId: 'a' }] };
  assert.deepEqual(dropOldScans(d, 'p4', 'downstream'), ['ba']);
  assert.deepEqual(d.photos.map((x) => x.id), ['u']);
  assert.equal(d.isonic[0].scanPhotoId, null);
});

test('existing duplicates: keep the scan of the latest saved interpretation', () => {
  const d = { photos: [scan('a', 'downstream', { order: 5 }), scan('b', 'downstream', { order: 1 }), scan('u', 'upstream')],
    isonic: [{ id: 'e1', scanPhotoId: 'a', savedAt: '2026-12-17T10:00:00Z' }, { id: 'e2', scanPhotoId: 'b', savedAt: '2026-12-17T12:00:00Z' }] };
  assert.deepEqual(dedupeScans(d), ['ba']);
  assert.deepEqual(d.photos.map((x) => x.id).sort(), ['b', 'u']);
  assert.equal(d.isonic[0].scanPhotoId, null);
});

test('identical pictures uploaded by hand are printed once; different ones stay', () => {
  const m = (id, hash) => ({ id, blobId: 'b' + id, pointId: 'p1', category: 'scan', direction: '', hash });
  const d = { photos: [m('x', 'same'), m('y', 'same'), m('z', 'other')], isonic: [] };
  dedupeScans(d);
  assert.deepEqual(d.photos.map((x) => x.id), ['x', 'z']);
});

import { reportScan } from '../src/lib/scanDedupe.js';
test('one sample scan per pipe support: picked > highest wall loss > first', () => {
  const p = { photos: [scan('u', 'upstream', { order: 1 }), scan('d', 'downstream', { order: 2 })],
    isonic: [{ scanPhotoId: 'u', interp: { wallLoss: '12' } }, { scanPhotoId: 'd', interp: { wallLoss: '31' } }] };
  assert.equal(reportScan(p, 'p4').id, 'd');
  p.photos[0].inReport = true;
  assert.equal(reportScan(p, 'p4').id, 'u');
  const q = { photos: [scan('d', 'downstream'), scan('u', 'upstream')], isonic: [] };
  assert.equal(reportScan(q, 'p4').id, 'u');
  assert.equal(reportScan(q, 'none'), null);
});
