// Places uploaded site photographs into the photo slots of their pipe support.
// Which support: from the folder or file name (inferPoint). Which slot: a
// keyword in the name (general / bottom / access ...), otherwise the order the
// photos were taken (file-name order), filling General -> Bottom -> Access ->
// Additional. Nothing is guessed when the support is unknown; every placement
// is left unconfirmed for the user to check.
import { inferPoint, inferCategory } from './images.js';

const SLOT_ORDER = ['general', 'bottom', 'access'];

export const pathOf = (f) => f.webkitRelativePath || f.relativePath || f.name;
export const byName = (a, b) => pathOf(a).localeCompare(pathOf(b), undefined, { numeric: true });

// photos: [{ path, ... }] in upload order; existing: project photos.
// Returns [{ pointId, category, source }] per photo.
export function arrange(photos, points, existing = []) {
  const used = {}; // pointId -> Set(category)
  for (const x of existing) if (x.pointId && x.category) (used[x.pointId] ||= new Set()).add(x.category);
  const out = photos.map((ph) => {
    const pt = inferPoint(ph.path, points);
    const named = inferCategory(ph.path.split('/').pop());
    return { pointId: pt ? pt.id : null, category: named && named !== 'scan' ? named : '', source: pt ? (ph.path.includes('/') ? 'folder' : 'filename') : '' };
  });
  for (const o of out) if (o.pointId && o.category) (used[o.pointId] ||= new Set()).add(o.category);
  for (const o of out) {
    if (!o.pointId || o.category) continue;
    const u = (used[o.pointId] ||= new Set());
    o.category = SLOT_ORDER.find((c) => !u.has(c)) || 'additional';
    u.add(o.category);
  }
  return out;
}
