// Project-level actions shared by the dashboard and the sidebar project list.
import { newProject, demoProject, uid } from './model.js';
import { saveProject, deleteProject, exportProjectBackup, importProjectBackup, getBlob, putBlob, allBlobIds } from './db.js';
import { download } from './xlsxExport.js';

export function projectActions({ refresh, open, toast, beforeDelete }) {
  const create = async () => { const p = newProject(); await saveProject(p); await refresh(); open(p.id, 'project'); };
  const demo = async () => { const p = demoProject(); await saveProject(p); await refresh(); toast('Reference project AM-P-25-043 loaded (data only - add logos and photos to complete).'); open(p.id, 'qc'); };
  const remove = async (p) => {
    if (!window.confirm(`Delete project ${p.info.projectNo || p.id} and all its uploaded files? This cannot be undone.`)) return;
    if (beforeDelete) await beforeDelete(p);
    await deleteProject(p); refresh(); toast('Project deleted');
  };
  const duplicate = async (p) => {
    const c = structuredClone(p);
    c.id = uid('prj'); c.info.projectNo = `${p.info.projectNo || 'Project'} (copy)`; c.createdAt = c.updatedAt = new Date().toISOString(); c.generated = [];
    // blobs are immutable and shared by id; copy them so deleting one project never breaks the other
    const map = {};
    for (const id of allBlobIds(c)) { const b = await getBlob(id); if (b) { const nid = uid('blob'); await putBlob(nid, b); map[id] = nid; } }
    const re = (id) => map[id] || id;
    c.photos.forEach((x) => { x.blobId = re(x.blobId); }); c.files.forEach((x) => { x.blobId = re(x.blobId); });
    (c.isonic || []).forEach((x) => { x.blobId = re(x.blobId); }); // .fmp files too: deleting the copy must not delete the original's scans (bug 2026-12-17)
    c.logos.client = re(c.logos.client); c.logos.contractor = re(c.logos.contractor);
    ['pr', 'fr'].forEach((t) => ['prepared', 'reviewed', 'approved'].forEach((r) => { c.info[t][r].signatureBlobId = re(c.info[t][r].signatureBlobId); }));
    await saveProject(c); refresh(); toast('Project duplicated');
  };
  const backup = async (p) => { toast('Preparing backup…'); download(await exportProjectBackup(p), `${(p.info.projectNo || 'project').trim().replace(/[^\w.-]+/g, '_')}.json`); toast(`Saved ${p.info.projectNo || 'project'}.json - keep it to load the project again`); }; // file named by project no (user 2026-12-17)
  const restore = async ([f]) => {
    try { const p = await importProjectBackup(f); if (!p) return; await refresh(); toast(`Project ${p.info.projectNo} loaded`); if (open) open(p.id); } catch (e) { toast(e.message, 'error'); }
  };
  return { create, demo, remove, duplicate, backup, restore };
}
