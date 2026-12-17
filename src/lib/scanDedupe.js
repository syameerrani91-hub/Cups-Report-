// One CUPS scan image per pipe support and direction (upstream / downstream).
// A second copy appeared when the same .fmp file was removed from the ISONIC list and opened
// again (the old picture is kept on removal), or when Confirm/Update was pressed twice quickly.

const isIsonicScan = (x) => x.category === 'scan' && x.assignSource === 'isonic';
const dirOf = (x) => x.direction || '';

// Before a new scan picture is saved: drop the earlier ISONIC pictures of the same pipe support and direction.
// Returns the blob ids of the dropped pictures so the caller can delete them.
export function dropOldScans(d, pointId, direction, keepId = null) {
  const gone = d.photos.filter((x) => x.id !== keepId && x.pointId === pointId && isIsonicScan(x) && dirOf(x) === (direction || ''));
  if (!gone.length) return [];
  const ids = new Set(gone.map((x) => x.id));
  d.photos = d.photos.filter((x) => !ids.has(x.id));
  for (const e of d.isonic || []) if (ids.has(e.scanPhotoId)) e.scanPhotoId = null;
  return gone.map((x) => x.blobId);
}

// Clean-up for projects that already hold duplicates: per pipe support and direction keep the ISONIC picture of the
// most recently saved interpretation (else the newest), and drop exact copies (same file hash) of any scan.
export function dedupeScans(d) {
  const dropped = [];
  const savedAt = new Map((d.isonic || []).filter((e) => e.scanPhotoId).map((e) => [e.scanPhotoId, e.savedAt || '']));
  const groups = new Map();
  for (const x of d.photos) if (isIsonicScan(x) && x.pointId) {
    const k = `${x.pointId}|${dirOf(x)}`;
    if (!groups.has(k)) groups.set(k, []);
    groups.get(k).push(x);
  }
  const drop = new Set();
  for (const list of groups.values()) {
    if (list.length < 2) continue;
    list.sort((a, b) => String(savedAt.get(b.id) || '').localeCompare(String(savedAt.get(a.id) || '')) || (b.order || 0) - (a.order || 0));
    list.slice(1).forEach((x) => drop.add(x.id));
  }
  const seen = new Set();
  for (const x of d.photos) if (x.category === 'scan' && x.pointId && x.hash && !drop.has(x.id)) {
    const k = `${x.pointId}|${dirOf(x)}|${x.hash}`;
    if (seen.has(k)) drop.add(x.id); else seen.add(k);
  }
  if (!drop.size) return dropped;
  for (const x of d.photos) if (drop.has(x.id)) dropped.push(x.blobId);
  d.photos = d.photos.filter((x) => !drop.has(x.id));
  for (const e of d.isonic || []) if (drop.has(e.scanPhotoId)) e.scanPhotoId = null;
  return dropped;
}

// The ONE sample scan printed for a pipe support (user 2026-12-17: "semua sample scan aku nk satu je").
// It is the scan the operator last confirmed / updated in ISONIC Interpretation (that save marks it inReport);
// "Use in report" on the Photos page can change it. Older projects without a mark: the latest ISONIC save, else the first scan.
const rank = (x) => (x.direction === 'upstream' ? 0 : x.direction === 'downstream' ? 1 : 2);
export function reportScan(p, pointId) {
  const scans = (p.photos || []).filter((x) => x.pointId === pointId && x.category === 'scan')
    .sort((a, b) => rank(a) - rank(b) || (a.order || 0) - (b.order || 0));
  if (scans.length < 2) return scans[0] || null;
  const picked = scans.find((x) => x.inReport);
  if (picked) return picked;
  const saved = new Map((p.isonic || []).filter((e) => e.scanPhotoId).map((e) => [e.scanPhotoId, e.savedAt || '']));
  const latest = scans.filter((x) => saved.has(x.id)).sort((a, b) => String(saved.get(b.id)).localeCompare(String(saved.get(a.id))))[0];
  return latest || scans[0];
}
