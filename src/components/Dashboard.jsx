import React from 'react';
import { newProject, demoProject, uid } from '../lib/model.js';
import { saveProject, deleteProject, exportProjectBackup, importProjectBackup, getBlob, putBlob, allBlobIds } from '../lib/db.js';
import { download, templateWorkbook } from '../lib/xlsxExport.js';
import { Badge, Card, FileButton } from './ui.jsx';

export default function Dashboard({ projects, refresh, open, toast }) {
  const prGen = projects.filter((p) => (p.generated || []).some((g) => g.type === 'PR')).length;
  const frGen = projects.filter((p) => (p.generated || []).some((g) => g.type === 'FR')).length;
  const drafts = projects.filter((p) => p.status === 'Draft').length;
  const pending = projects.filter((p) => p.status === 'Pending Review').length;

  const create = async () => { const p = newProject(); await saveProject(p); await refresh(); open(p.id, 'project'); };
  const demo = async () => { const p = demoProject(); await saveProject(p); await refresh(); toast('Reference project AM-P-25-043 loaded (data only - add logos and photos to complete).'); open(p.id, 'qc'); };
  const remove = async (p) => {
    if (!window.confirm(`Delete project ${p.info.projectNo || p.id} and all its uploaded files? This cannot be undone.`)) return;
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
    c.logos.client = re(c.logos.client); c.logos.contractor = re(c.logos.contractor);
    ['pr', 'fr'].forEach((t) => ['prepared', 'reviewed', 'approved'].forEach((r) => { c.info[t][r].signatureBlobId = re(c.info[t][r].signatureBlobId); }));
    await saveProject(c); refresh(); toast('Project duplicated');
  };
  const backup = async (p) => { toast('Preparing backup…'); download(await exportProjectBackup(p), `${(p.info.projectNo || 'project').replace(/\W+/g, '_')}_backup.cupsproj.json`); };
  const restore = async ([f]) => {
    try { const p = await importProjectBackup(f); await refresh(); toast(`Project ${p.info.projectNo} restored`); } catch (e) { toast(e.message, 'error'); }
  };

  return (
    <div className="page">
      <div className="page-head">
        <div><h1>Dashboard</h1><p className="muted">Preliminary and Final CUPS inspection reports</p></div>
        <div className="row gap">
          <FileButton accept=".json" onFiles={restore}>Restore backup</FileButton>
          <button className="btn" onClick={demo}>Load reference example (AM-P-25-043)</button>
          <button className="btn primary" onClick={create}>+ New project</button>
        </div>
      </div>
      <div className="stats">
        <Stat label="Total projects" value={projects.length} />
        <Stat label="Preliminary reports generated" value={prGen} />
        <Stat label="Final reports generated" value={frGen} />
        <Stat label="Draft" value={drafts} />
        <Stat label="Pending review" value={pending} accent />
      </div>
      <Card title="Recent projects" actions={<button className="btn small" onClick={() => download(templateWorkbook(), 'CUPS_import_template.xlsx')}>Download Excel import template</button>}>
        {!projects.length ? (
          <div className="empty">No projects yet. Create a new project, or load the reference example to see a complete dataset with QC findings.</div>
        ) : (
          <table className="tbl">
            <thead><tr><th>Project No.</th><th>Client / Platform</th><th>Inspection dates</th><th>Records</th><th>Reports</th><th>Status</th><th>Last updated</th><th /></tr></thead>
            <tbody>
              {projects.map((p) => (
                <tr key={p.id}>
                  <td><a className="link" onClick={() => open(p.id)}>{p.info.projectNo || <i>Untitled</i>}</a></td>
                  <td>{p.info.clientName}<div className="muted small">{p.info.platform}</div></td>
                  <td className="small">{p.info.startDate} → {p.info.endDate}</td>
                  <td>{p.points.length}<div className="muted small">{p.photos.length} images</div></td>
                  <td>
                    <Badge kind={(p.generated || []).some((g) => g.type === 'PR') ? 'green' : 'grey'}>PR</Badge>{' '}
                    <Badge kind={(p.generated || []).some((g) => g.type === 'FR') ? 'green' : p.finalCreated ? 'amber' : 'grey'}>FR</Badge>
                  </td>
                  <td><Badge kind={p.status === 'Draft' ? 'grey' : p.status === 'Pending Review' ? 'amber' : 'green'}>{p.status}</Badge></td>
                  <td className="small">{new Date(p.updatedAt).toLocaleString()}</td>
                  <td className="nowrap">
                    <button className="btn small primary" onClick={() => open(p.id)}>Open</button>{' '}
                    <button className="btn small" onClick={() => duplicate(p)}>Duplicate</button>{' '}
                    <button className="btn small" onClick={() => backup(p)}>Backup</button>{' '}
                    <button className="btn small danger" onClick={() => remove(p)}>Delete</button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Card>
      <Card title="Workflow">
        <ol className="workflow">
          <li><b>Project Information</b> - report numbers, dates, sign-off, logos and acceptance criteria.</li>
          <li><b>Data Upload Centre</b> - drop Excel/CSV/PDF/Word files, photographs and CUPS scans together; verify extracted data before import.</li>
          <li><b>Inspection Data</b> - edit preliminary and final datasets separately; wall loss is calculated but never overwrites your values.</li>
          <li><b>Photos & CUPS Scans</b> - assign each image to a pipe support and photo slot; annotate scans.</li>
          <li><b>PR → FR Comparison</b> - create the final dataset, compare with preliminary, verify and approve.</li>
          <li><b>QC Validation</b> - errors and warnings that must be cleared before issue.</li>
          <li><b>Report Preview & Export</b> - edit text and sections, preview every page, export PDF / Word / Excel.</li>
        </ol>
      </Card>
    </div>
  );
}

const Stat = ({ label, value, accent }) => (
  <div className={`stat ${accent ? 'accent' : ''}`}><div className="stat-v">{value}</div><div className="stat-l">{label}</div></div>
);
