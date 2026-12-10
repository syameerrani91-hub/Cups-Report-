import React, { useState } from 'react';
import { newProject, demoProject, uid, stats } from '../lib/model.js';
import { DEFAULT_CRITERIA } from '../lib/calc.js';
import { accent } from '../lib/color.js';
import { saveProject, deleteProject, exportProjectBackup, importProjectBackup, getBlob, putBlob, allBlobIds } from '../lib/db.js';
import { download, templateWorkbook } from '../lib/xlsxExport.js';
import { Card, FileButton } from './ui.jsx';

export default function Dashboard({ projects, refresh, open, toast, openViewer }) {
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

  const PAGE = 8;
  const [q, setQ] = useState('');
  const [stF, setStF] = useState('');
  const [page, setPage] = useState(0);
  const filtered = projects.filter((p) => (!stF || p.status === stF) && (!q || `${p.info.projectNo} ${p.info.clientName} ${p.info.platform}`.toLowerCase().includes(q.toLowerCase())));
  const shown = filtered.slice(page * PAGE, (page + 1) * PAGE);

  // ---- aggregates for the overview ----
  const agg = { minor: 0, major: 0, severe: 0, restricted: 0, clean: 0, pending: 0, supports: 0, images: 0 };
  for (const p of projects) {
    const ds = p.finalCreated && Object.keys(p.final || {}).length ? 'final' : 'prelim';
    const s = stats(p, ds);
    agg.minor += s.minor; agg.major += s.major; agg.severe += s.severe; agg.restricted += s.restricted + s.notInspected;
    agg.pending += s.unclassified + (s.total - s.inspected - s.restricted - s.notInspected);
    agg.clean += Math.max(0, s.inspected - s.minor - s.major - s.severe - s.unclassified);
    agg.supports += s.total; agg.images += (p.photos || []).length;
  }
  const bands = (projects[0]?.criteria?.bands) || DEFAULT_CRITERIA.bands;
  const col = (l, d) => accent(bands.find((b) => b.label === l)?.fill || d);
  const slices = [
    { label: 'No significant indication', value: agg.clean, color: '#2E7D32' },
    { label: 'Minor', value: agg.minor, color: col('Minor', '#D9E1F2') },
    { label: 'Major', value: agg.major, color: col('Major', '#FFF2CC') },
    { label: 'Severe', value: agg.severe, color: col('Severe', '#FF6600') },
    { label: 'Restricted / not inspected', value: agg.restricted, color: '#B71C1C' },
    { label: 'Pending', value: agg.pending, color: '#A7AFBD' },
  ];
  const pipeline = ['Draft', 'Pending Review', 'Approved', 'Issued'].map((st) => ({ st, n: projects.filter((p) => p.status === st).length }));
  const hour = new Date().getHours();
  const greet = hour < 12 ? 'Good morning' : hour < 18 ? 'Good afternoon' : 'Good evening';
  const today = new Date().toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });

  return (
    <div className="page dash">
      <section className="dash-hero">
        <div>
          <div className="dash-date">{today}</div>
          <h1>{greet} 👋</h1>
          <p>Prepare Preliminary and Final CUPS inspection reports - from ISONIC scans to client-ready PDF and Word.</p>
          <div className="row gap wrap dash-hero-actions">
            <button className="btn hero-primary" onClick={create}>+ New project</button>
            <button className="btn hero-ghost" onClick={openViewer}>〰 ISONIC Viewer</button>
            <button className="btn hero-ghost" onClick={demo}>Load reference example</button>
            <FileButton className="btn hero-ghost" accept=".json" onFiles={restore}>Restore backup</FileButton>
          </div>
        </div>
        <div className="dash-hero-art" aria-hidden="true">
          <svg viewBox="0 0 220 140" width="220" height="140">
            <defs><linearGradient id="pipe" x1="0" x2="0" y1="0" y2="1"><stop offset="0" stopColor="#ffffff55" /><stop offset="1" stopColor="#ffffff18" /></linearGradient></defs>
            <rect x="0" y="38" width="220" height="44" rx="22" fill="url(#pipe)" />
            <rect x="92" y="82" width="36" height="48" rx="4" fill="#ffffff30" />
            <rect x="70" y="126" width="80" height="8" rx="3" fill="#ffffff40" />
            <path d="M20 60 h22 l6 -14 l8 28 l8 -22 l6 8 h30 l6 -18 l8 34 l6 -16 h80" fill="none" stroke="#7FD1FF" strokeWidth="2.5" strokeLinejoin="round" />
            <circle cx="110" cy="76" r="5" fill="#FF8A3D" />
          </svg>
        </div>
      </section>

      <div className="kpis">
        <Kpi icon="folder" tone="navy" label="Projects" value={projects.length} sub={`${agg.supports} pipe supports`} />
        <Kpi icon="doc" tone="blue" label="Preliminary reports" value={prGen} sub="generated" />
        <Kpi icon="check" tone="green" label="Final reports" value={frGen} sub="generated" />
        <Kpi icon="clock" tone="amber" label="Pending review" value={pending} sub={`${drafts} in draft`} />
        <Kpi icon="image" tone="violet" label="Photos & scans" value={agg.images} sub="in library" />
      </div>

      <div className="dash-grid">
        <Card title="Findings across all projects" className="dash-card">
          {agg.supports ? <Donut slices={slices} total={agg.supports} /> : <div className="empty">Findings appear here once inspection data is entered.</div>}
        </Card>
        <Card title="Report pipeline" className="dash-card">
          <div className="pipeline">
            {pipeline.map(({ st, n }, i) => (
              <div key={st} className={`pipe-step tone-${i}`}>
                <div className="pipe-n">{n}</div>
                <div className="pipe-l">{st}</div>
                <div className="pipe-bar"><span style={{ width: `${projects.length ? (n / projects.length) * 100 : 0}%` }} /></div>
              </div>
            ))}
          </div>
          <button className="btn small mt" onClick={() => download(templateWorkbook(), 'CUPS_import_template.xlsx')}>⬇ Download Excel import template</button>
        </Card>
      </div>

      <div className="section-head">
        <h3>Projects</h3><span className="muted small">{projects.length} total</span>
        {projects.length > 0 && (
          <div className="row gap proj-filters">
            <input className="search" placeholder="Search project no., client, platform…" value={q} onChange={(e) => { setQ(e.target.value); setPage(0); }} />
            <select value={stF} onChange={(e) => { setStF(e.target.value); setPage(0); }}>
              <option value="">All status</option>{['Draft', 'Pending Review', 'Approved', 'Issued'].map((x) => <option key={x}>{x}</option>)}
            </select>
          </div>
        )}
      </div>
      {!projects.length ? (
        <div className="card empty dash-empty">
          <div className="dash-empty-icon">📋</div>
          <b>No projects yet</b>
          <div className="muted">Create a new project, or load the reference example to see a complete dataset with QC findings.</div>
          <div className="row gap" style={{ justifyContent: 'center', marginTop: 12 }}>
            <button className="btn primary" onClick={create}>+ New project</button>
            <button className="btn" onClick={demo}>Load reference example</button>
          </div>
        </div>
      ) : (
        <div className="card proj-list">
          <table className="tbl proj-tbl">
            <thead><tr><th>Project</th><th>Client / Platform</th><th>Inspection dates</th><th>Supports</th><th style={{ width: 170 }}>Results</th><th>Reports</th><th>Status</th><th>Updated</th><th /></tr></thead>
            <tbody>
              {shown.map((p) => {
                const ds = p.finalCreated && Object.keys(p.final || {}).length ? 'final' : 'prelim';
                const s = stats(p, ds);
                const segs = [
                  [s.inspected - s.minor - s.major - s.severe - s.unclassified, '#2E7D32'], [s.minor, col('Minor', '#D9E1F2')], [s.major, col('Major', '#FFF2CC')],
                  [s.severe, col('Severe', '#FF6600')], [s.restricted + s.notInspected, '#B71C1C'], [s.total - s.inspected - s.restricted - s.notInspected + s.unclassified, '#D9DDE4'],
                ];
                const hasPR = (p.generated || []).some((g) => g.type === 'PR'), hasFR = (p.generated || []).some((g) => g.type === 'FR');
                return (
                  <tr key={p.id} onDoubleClick={() => open(p.id)}>
                    <td><a className="proj-no" onClick={() => open(p.id)}>{p.info.projectNo || <i>Untitled</i>}</a></td>
                    <td className="ellipsis" style={{ maxWidth: 260 }}>{p.info.clientName || <span className="muted">—</span>}<div className="muted tiny-t">{p.info.platform}</div></td>
                    <td className="small nowrap">{p.info.startDate || '—'} → {p.info.endDate || '—'}</td>
                    <td className="center">{s.total}</td>
                    <td>
                      <div className="sev-bar slim" title={`Minor ${s.minor} · Major ${s.major} · Severe ${s.severe} · Restricted ${s.restricted + s.notInspected} (${ds === 'final' ? 'final' : 'preliminary'} data)`}>
                        {segs.filter(([v]) => v > 0).map(([v, c], i) => <span key={i} style={{ flex: v, background: c }} />)}
                      </div>
                      <div className="tiny-t muted">{s.minor} Mi · {s.major} Ma · <b style={{ color: s.severe ? '#C62828' : undefined }}>{s.severe} Se</b></div>
                    </td>
                    <td className="nowrap"><span className={`rep-chip ${hasPR ? 'on' : ''}`}>PR</span> <span className={`rep-chip ${hasFR ? 'on' : p.finalCreated ? 'half' : ''}`}>FR</span></td>
                    <td><span className={`status-pill st-${(p.status || 'Draft').replace(/\s+/g, '-').toLowerCase()}`}>{p.status}</span></td>
                    <td className="small nowrap muted">{new Date(p.updatedAt).toLocaleDateString()}</td>
                    <td className="nowrap right">
                      <button className="btn small primary" onClick={() => open(p.id)}>Open</button>{' '}
                      <details className="more">
                        <summary className="btn small">⋯</summary>
                        <div className="more-menu">
                          <button onClick={() => duplicate(p)}>Duplicate</button>
                          <button onClick={() => backup(p)}>Backup</button>
                          <button className="danger" onClick={() => remove(p)}>Delete</button>
                        </div>
                      </details>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          {!filtered.length && <div className="empty">No project matches the search.</div>}
          {filtered.length > PAGE && (
            <div className="pager">
              <span className="muted small">Showing {page * PAGE + 1}-{Math.min(filtered.length, (page + 1) * PAGE)} of {filtered.length}</span>
              <div className="row gap">
                <button className="btn small" disabled={page === 0} onClick={() => setPage(page - 1)}>◀ Prev</button>
                <button className="btn small" disabled={(page + 1) * PAGE >= filtered.length} onClick={() => setPage(page + 1)}>Next ▶</button>
              </div>
            </div>
          )}
        </div>
      )}

      <div className="section-head"><h3>Workflow</h3></div>
      <div className="flow">
        {[
          ['Project Information', 'Report numbers, dates, sign-off, logos, criteria'],
          ['Data Upload Centre', 'Excel / PDF / Word, photos and ISONIC scans'],
          ['Inspection Data', 'Preliminary and Final kept separate'],
          ['Photos & CUPS Scans', 'Auto-arranged per pipe support'],
          ['PR → FR Comparison', 'Compare, verify and approve'],
          ['QC Validation', 'Clear errors before issue'],
          ['Preview & Export', 'PDF · Word · Excel'],
        ].map(([t, d], i) => (
          <div key={t} className="flow-step"><div className="flow-n">{i + 1}</div><div className="flow-t">{t}</div><div className="flow-d">{d}</div></div>
        ))}
      </div>
    </div>
  );
}

const ICONS = {
  folder: 'M3 6a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z',
  doc: 'M7 3h7l5 5v11a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2zm7 0v5h5M9 13h6M9 17h6',
  check: 'M12 3a9 9 0 1 1 0 18a9 9 0 0 1 0-18zm-4 9l3 3l5-6',
  clock: 'M12 3a9 9 0 1 1 0 18a9 9 0 0 1 0-18zm0 4v5l3 2',
  image: 'M4 5h16v14H4zM4 16l5-5l4 4l3-3l4 4M15 9.5a1.5 1.5 0 1 0 0 .01',
};
const Kpi = ({ icon, tone, label, value, sub }) => (
  <div className={`kpi tone-${tone}`}>
    <div className="kpi-icon"><svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d={ICONS[icon]} /></svg></div>
    <div><div className="kpi-v">{value}</div><div className="kpi-l">{label}</div><div className="kpi-s">{sub}</div></div>
  </div>
);

function Donut({ slices, total }) {
  const R = 54, C = 2 * Math.PI * R;
  const sum = slices.reduce((a, s) => a + s.value, 0) || 1;
  let off = 0;
  return (
    <div className="donut-wrap">
      <svg viewBox="0 0 140 140" width="170" height="170">
        <circle cx="70" cy="70" r={R} fill="none" stroke="#EEF1F5" strokeWidth="18" />
        {slices.filter((s) => s.value > 0).map((s) => {
          const len = (s.value / sum) * C;
          const el = <circle key={s.label} cx="70" cy="70" r={R} fill="none" stroke={s.color} strokeWidth="18" strokeDasharray={`${len} ${C - len}`} strokeDashoffset={-off} transform="rotate(-90 70 70)" />;
          off += len; return el;
        })}
        <text x="70" y="68" textAnchor="middle" fontSize="26" fontWeight="700" fill="#13294B">{total}</text>
        <text x="70" y="86" textAnchor="middle" fontSize="10" fill="#6B7385">pipe supports</text>
      </svg>
      <ul className="donut-legend">
        {slices.map((s) => (
          <li key={s.label}><i style={{ background: s.color }} /><span className="grow">{s.label}</span><b>{s.value}</b><span className="muted pct">{Math.round((s.value / sum) * 100)}%</span></li>
        ))}
      </ul>
    </div>
  );
}
