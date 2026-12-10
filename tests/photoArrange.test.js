import { test } from 'node:test';
import assert from 'node:assert/strict';
import { arrange } from '../src/lib/photoArrange.js';

const points = [{ id: 'a', lineNo: '50-PL-04522', point: 'PS-1' }, { id: 'b', lineNo: '50-DC-64107', point: 'PS-2' }, { id: 'c', lineNo: '50-DC-64107', point: 'PS-3' }];

test('folder name picks the pipe support, shot order fills the slots', () => {
  const r = arrange([
    { path: '50-PL-04522 PS-1/IMG_0001.jpg' }, { path: '50-PL-04522 PS-1/IMG_0002.jpg' }, { path: '50-PL-04522 PS-1/IMG_0003.jpg' }, { path: '50-PL-04522 PS-1/IMG_0004.jpg' },
    { path: '50-DC-64107 PS-3/IMG_0005.jpg' },
  ], points);
  assert.deepEqual(r.map((x) => [x.pointId, x.category, x.source]), [['a', 'general', 'folder'], ['a', 'access', 'folder'], ['a', 'bottom', 'folder'], ['a', 'additional', 'folder'], ['c', 'general', 'folder']]);
});

test('keyword in the name wins; filled slots are skipped; unknown support is left alone', () => {
  const r = arrange([{ path: '50-DC-64107_PS2_bottom.jpg' }, { path: '50-DC-64107_PS2_x.jpg' }, { path: 'IMG_9999.jpg' }], points, [{ pointId: 'b', category: 'general' }]);
  assert.deepEqual(r.map((x) => [x.pointId, x.category]), [['b', 'bottom'], ['b', 'access'], [null, '']]);
});
