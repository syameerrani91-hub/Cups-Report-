import React, { useCallback, useEffect, useRef, useState } from 'react';
import { listProjects, saveProject, getProject } from './lib/db.js';
import { runQC } from './lib/qc.js';
import { useToast, Icon, FileButton } from './components/ui.jsx';
import Dashboard from './components/Dashboard.jsx';
import ProjectForm from './components/ProjectForm.jsx';
import UploadCentre from './components/UploadCentre.jsx';
import DataManager from './components/DataManager.jsx';
import PhotoManager from './components/PhotoManager.jsx';
import Comparison from './components/Comparison.jsx';
import QCPanel from './components/QCPanel.jsx';
import ReportStudio from './components/ReportStudio.jsx';
import IsonicViewer from './components/IsonicViewer.jsx';
import { projectActions } from './lib/projectActions.js';
import { stats } from './lib/model.js';

// A step counts as done when the data it produces exists (shown as a tick in the sidebar).
const stepDone = (p, k) => {
  if (!p) return false;
  if (k === 'project') return !!(p.info.projectNo && p.info.clientName && p.info.platform);
  if (k === 'isonic') return (p.isonic || []).some((e) => e.interp);
  if (k === 'data') return p.points.length > 0;
  if (k === 'photos') return (p.photos || []).length > 0;
  if (k === 'compare') return !!p.finalCreated;
  return false;
};

const NAV = [
  { key: 'project', label: 'Project Information', n: '1' },
  { key: 'isonic', label: 'ISONIC Interpretation', n: '2' },
  { key: 'data', label: 'Results Table', n: '3' },
  { key: 'photos', label: 'Photos & CUPS Scans', n: '4' },
  // PR -> FR Comparison step removed from the menu (user 2026-12-16): the final dataset is made
  // automatically when the Final Report is opened.
  { key: 'qc', label: 'QC Validation', n: '5' },
  { key: 'report', label: 'Report & Export', n: '6' },
  { key: 'upload', label: 'Import Excel / PDF', n: '⇪' },
];

export default function App() {
  const [view, setView] = useState('dashboard');
  const [projects, setProjects] = useState([]);
  const [project, setProject] = useState(null);
  const [saveState, setSaveState] = useState('saved');
  const [toast, toastNode] = useToast();
  const timer = useRef();
  const latest = useRef(null);

  const refresh = useCallback(() => listProjects().then((l) => setProjects(l.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)))), []);
  useEffect(() => { refresh(); }, [refresh]);

  const persist = useCallback(async () => {
    if (!latest.current) return;
    try { await saveProject(latest.current); setSaveState('saved'); } catch (e) { setSaveState('error'); toast(`Save failed: ${e.message}`, 'error'); }
  }, [toast]);

  // update(fn): apply a mutation to a copy of the open project and auto-save.
  const update = useCallback((fn) => {
    setProject((prev) => {
      const next = structuredClone(prev);
      fn(next);
      next.updatedAt = new Date().toISOString();
      latest.current = next;
      return next;
    });
    setSaveState('saving');
    clearTimeout(timer.current);
    timer.current = setTimeout(persist, 400);
  }, [persist]);

  useEffect(() => {
    const h = (e) => { if (saveState === 'saving') { persist(); e.preventDefault(); e.returnValue = ''; } };
    window.addEventListener('beforeunload', h);
    return () => window.removeEventListener('beforeunload', h);
  }, [saveState, persist]);

  const open = async (id, to = 'project') => {
    await persist();
    const p = await getProject(id);
    if (!p) return toast('Project not found', 'error');
    // one-time: the Revision Status page is now off by default (it can be ticked back on in Report Preview > Sections)
    if (!p.revisionPageOff) { p.sections = p.sections || {}; p.sections.fr = p.sections.fr || { hidden: [] }; if (!p.sections.fr.hidden.includes('revision')) p.sections.fr.hidden.push('revision'); p.revisionPageOff = true; await saveProject(p); }
    latest.current = p;
    setProject(p);
    setView(to);
  };

  const close = async () => { clearTimeout(timer.current); await persist(); setProject(null); latest.current = null; setView('dashboard'); refresh(); };

  const ctx = { project, update, toast, setView, refresh, open };
  const acts = projectActions({ refresh, open, toast, beforeDelete: async (p) => { if (project && project.id === p.id) await close(); } });
  const [pq, setPq] = useState('');
  const [menu, setMenu] = useState(null);
  const plist = projects.filter((x) => !pq || `${x.info.projectNo} ${x.info.clientName} ${x.info.platform}`.toLowerCase().includes(pq.toLowerCase()));
  useEffect(() => { const h = () => setMenu(null); window.addEventListener('click', h); return () => window.removeEventListener('click', h); }, []);
  const qcPR = project ? runQC(project, 'PR') : null;
  const qcFR = project && project.finalCreated ? runQC(project, 'FR') : null;
  // Same report type the QC page opens on, so the pill and the page show the same numbers.
  const qcNav = project ? (project.finalCreated && project.activeType === 'FR' ? { t: 'FR', r: qcFR } : { t: 'PR', r: qcPR }) : null;

  return (
    <div className="app">
      <aside className="sidebar">
        <div className="brand" onClick={close} title="Back to dashboard">
          <div className="brand-mark"><Icon k="isonic" size={20} /></div>
          <div><div className="brand-title">CUPS Report Studio</div><div className="brand-sub">Corrosion Under Pipe Support</div></div>
        </div>
        <nav>
          <button className={`nav-item ${view === 'dashboard' ? 'active' : ''}`} onClick={close}><span className="nav-ic"><Icon k="dashboard" /></span>Dashboard</button>
          <div className="side-sec">
            <span>Projects <span className="side-count">{projects.length}</span></span>
            <button className="side-add" title="New project" onClick={acts.create}>+</button>
          </div>
          {projects.length > 4 && <input className="side-search" placeholder="Search projects…" value={pq} onChange={(e) => setPq(e.target.value)} />}
          <div className="side-projects">
            {!projects.length && <button className="side-empty" onClick={acts.create}>+ Create your first project</button>}
            {plist.map((x) => {
              const on = project && project.id === x.id;
              const px = on ? project : x; // the open project is newer than the saved list
              const st = stats(px, px.finalCreated && Object.keys(px.final || {}).length ? 'final' : 'prelim');
              return (
                <div key={x.id} className={`side-proj ${on ? 'on' : ''}`}>
                  <div className="side-proj-row" onClick={() => (on ? setView(view === 'dashboard' ? 'project' : view) : open(x.id))} title={x.info.projectNo}>
                    <span className="side-av">{String(x.info.clientName || x.info.projectNo || 'P').replace(/[^A-Za-z0-9]/g, '').slice(0, 2).toUpperCase() || 'P'}<i className={`side-dot st-${(x.status || 'Draft').replace(/\s+/g, '-').toLowerCase()}`} /></span>
                    <div className="grow" style={{ minWidth: 0 }}>
                      <div className="side-proj-no">{x.info.projectNo || 'Untitled project'}</div>
                      <div className="side-proj-sub">{[x.info.platform, `${st.total} PS`, st.severe ? `${st.severe} severe` : ''].filter(Boolean).join(' · ')}</div>
                    </div>
                    <button className="side-more" onClick={(e) => { e.stopPropagation(); setMenu(menu === x.id ? null : x.id); }}>⋯</button>
                  </div>
                  {menu === x.id && (
                    <div className="side-menu" onClick={(e) => e.stopPropagation()}>
                      <button onClick={() => { setMenu(null); acts.duplicate(x); }}>Duplicate</button>
                      <button onClick={() => { setMenu(null); acts.backup(x); }}>Export project (.json)</button>
                      <button className="danger" onClick={() => { setMenu(null); acts.remove(x); }}>Delete</button>
                    </div>
                  )}
                  {on && (
                    <div className="side-steps">
                      {NAV.filter((n) => n.key !== 'upload').map((n) => {
                        const done = stepDone(project, n.key);
                        return (
                          <button key={n.key} className={`nav-item sub step ${view === n.key ? 'active' : ''} ${done ? 'done' : ''}`} onClick={() => setView(n.key)}>
                            <span className="step-n">{done && view !== n.key ? '✓' : n.n}</span>
                            <span className="step-ic"><Icon k={n.key} size={15} /></span>
                            <span className="step-l">{n.label}</span>
                            {n.key === 'qc' && qcNav && <QcPill t={qcNav.t} r={qcNav.r} />}
                          </button>
                        );
                      })}
                      <button className={`nav-item sub util ${view === 'upload' ? 'active' : ''}`} onClick={() => setView('upload')}><span className="step-ic"><Icon k="upload" size={15} /></span>Import Excel / PDF</button>
                    </div>
                  )}
                </div>
              );
            })}
            {projects.length > 0 && !plist.length && <div className="side-none">No match</div>}
          </div>
        </nav>
        <div className="sidebar-foot">
          {project && <div className={`save save-${saveState}`}>{saveState === 'saving' ? 'Saving…' : saveState === 'error' ? 'Save error' : 'All changes saved locally'}</div>}
          <div className="side-io">
            {project && <button className="side-io-b" onClick={() => acts.backup(project)} title={`Download ${project.info.projectNo || 'project'}.json`}>⇩ Export .json</button>}
            <FileButton className="side-io-b" accept=".json,application/json" onFiles={acts.restore}>⇧ Import .json</FileButton>
          </div>
          <div className="muted small">Data is stored in this browser. Export the project as a .json file (named by project no.) to keep it or open it on another computer.</div>
        </div>
      </aside>
      <main className="main">
        {view === 'isonic' && project ? (
          <IsonicViewer project={project} update={update} toast={toast} setView={setView} />
        ) : view === 'dashboard' || !project ? (
          <Dashboard projects={projects} refresh={refresh} open={open} toast={toast} />
        ) : (
          <>
            {view === 'project' && <ProjectForm {...ctx} />}
            {view === 'upload' && <UploadCentre {...ctx} />}
            {view === 'data' && <DataManager {...ctx} />}
            {view === 'photos' && <PhotoManager {...ctx} />}
            {view === 'compare' && <Comparison {...ctx} />}
            {view === 'qc' && <QCPanel {...ctx} />}
            {view === 'report' && <ReportStudio {...ctx} persist={persist} />}
          </>
        )}
      </main>
      {toastNode}
    </div>
  );
}

function QcPill({ t, r }) {
  const kind = r.errors ? 'err' : r.warnings ? 'warn' : 'ok';
  const title = `${t === 'FR' ? 'Final' : 'Preliminary'} report: ${r.errors} error(s), ${r.warnings} warning(s)`;
  return <span className={`nav-pill ${kind}`} title={title}>{r.errors ? `${r.errors} ✖` : r.warnings ? `${r.warnings} ▲` : '✓'}</span>;
}
