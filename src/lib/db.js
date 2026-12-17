// Local persistent storage (IndexedDB). Projects are stored as JSON; every
// uploaded file (photo, scan, spreadsheet, document, logo, generated report)
// is stored once as a Blob keyed by id, so a project can be reopened later
// without re-uploading anything.

const DB_NAME = 'cups-report-studio';
const DB_VERSION = 1;
let dbPromise = null;

function open() {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains('projects')) db.createObjectStore('projects', { keyPath: 'id' });
      if (!db.objectStoreNames.contains('blobs')) db.createObjectStore('blobs');
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
  return dbPromise;
}

function tx(store, mode, fn) {
  return open().then(
    (db) =>
      new Promise((resolve, reject) => {
        const t = db.transaction(store, mode);
        const s = t.objectStore(store);
        let result;
        Promise.resolve(fn(s)).then((r) => (result = r));
        t.oncomplete = () => resolve(result);
        t.onerror = () => reject(t.error);
        t.onabort = () => reject(t.error || new Error('Storage transaction aborted (disk quota?)'));
      })
  );
}

const reqP = (r) => new Promise((res, rej) => { r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); });

export const listProjects = () => tx('projects', 'readonly', (s) => reqP(s.getAll()));
export const getProject = (id) => tx('projects', 'readonly', (s) => reqP(s.get(id)));
export const saveProject = (p) => tx('projects', 'readwrite', (s) => { s.put(JSON.parse(JSON.stringify(p))); });
export const deleteProjectRecord = (id) => tx('projects', 'readwrite', (s) => { s.delete(id); });

export const putBlob = (id, blob) => tx('blobs', 'readwrite', (s) => { s.put(blob, id); });
export const getBlob = (id) => tx('blobs', 'readonly', (s) => reqP(s.get(id)));
export const deleteBlob = (id) => tx('blobs', 'readwrite', (s) => { s.delete(id); });

export async function deleteProject(project) {
  const ids = allBlobIds(project);
  for (const id of ids) await deleteBlob(id);
  await deleteProjectRecord(project.id);
}

export function allBlobIds(p) {
  const ids = new Set();
  (p.photos || []).forEach((x) => x.blobId && ids.add(x.blobId));
  (p.files || []).forEach((x) => x.blobId && ids.add(x.blobId));
  (p.isonic || []).forEach((x) => x.blobId && ids.add(x.blobId));
  (p.generated || []).forEach((x) => x.blobId && ids.add(x.blobId));
  Object.values(p.logos || {}).forEach((x) => x && ids.add(x));
  ['pr', 'fr'].forEach((t) => ['prepared', 'reviewed', 'approved'].forEach((r) => {
    const sig = p.info?.[t]?.[r]?.signatureBlobId; if (sig) ids.add(sig);
  }));
  return [...ids];
}

// ---- Project backup (portable single .json file with embedded files) ----
const blobToB64 = (blob) => new Promise((res) => { const r = new FileReader(); r.onload = () => res(r.result); r.readAsDataURL(blob); });

export async function exportProjectBackup(p) {
  const blobs = {};
  for (const id of allBlobIds(p)) {
    const b = await getBlob(id);
    if (b) blobs[id] = await blobToB64(b);
  }
  return new Blob([JSON.stringify({ format: 'cups-report-studio-backup', version: 1, project: p, blobs })], { type: 'application/json' });
}

export async function importProjectBackup(file, newId) {
  let data;
  try { data = JSON.parse(await file.text()); } catch { throw new Error('This file is not a valid .json project file'); }
  if (data.format !== 'cups-report-studio-backup' || !data.project) throw new Error('Not a CUPS Report Studio backup file');
  // same project already in this browser: ask before replacing it (bug check 2026-12-17)
  const existing = await getProject(data.project.id);
  if (existing && !window.confirm(`Project ${existing.info?.projectNo || data.project.id} is already in this browser. Replace it with the version in this file?`)) return null;
  for (const [id, url] of Object.entries(data.blobs || {})) {
    const blob = await (await fetch(url)).blob();
    await putBlob(id, blob);
  }
  const p = data.project;
  if (newId) p.id = newId;
  await saveProject(p);
  return p;
}
