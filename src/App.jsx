import React, { useCallback, useEffect, useRef, useState } from 'react';
import { listProjects, saveProject, getProject } from './lib/db.js';
import { runQC } from './lib/qc.js';
import { useToast } from './components/ui.jsx';
import Dashboard from './components/Dashboard.jsx';
import ProjectForm from './components/ProjectForm.jsx';
import UploadCentre from './components/UploadCentre.jsx';
import DataManager from './components/DataManager.jsx';
import PhotoManager from './components/PhotoManager.jsx';
import Comparison from './components/Comparison.jsx';
import QCPanel from './components/QCPanel.jsx';
import ReportStudio from './components/ReportStudio.jsx';
import IsonicViewer from './components/IsonicViewer.jsx';

const NAV = [
  { key: 'project', label: 'Project Information', n: '1' },
  { key: 'upload', label: 'Data Upload Centre', n: '2' },
  { key: 'data', label: 'Inspection Data', n: '3' },
  { key: 'photos', label: 'Photos & CUPS Scans', n: '4' },
  { key: 'compare', label: 'PR → FR Comparison', n: '5' },
  { key: 'qc', label: 'QC Validation', n: '6' },
  { key: 'report', label: 'Report Preview & Export', n: '7' },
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
    latest.current = p;
    setProject(p);
    setView(to);
  };

  const close = async () => { clearTimeout(timer.current); await persist(); setProject(null); latest.current = null; setView('dashboard'); refresh(); };

  const ctx = { project, update, toast, setView, refresh, open };
  const qcPR = project ? runQC(project, 'PR') : null;
  const qcFR = project && project.finalCreated ? runQC(project, 'FR') : null;

  return (
    <div className="app">
      <aside className="sidebar">
        <div className="brand" onClick={close} title="Back to dashboard">
          <div className="brand-mark">CUPS</div>
          <div><div className="brand-title">Inspection Report Studio</div><div className="brand-sub">Corrosion Under Pipe Support</div></div>
        </div>
        <nav>
          <button className={`nav-item ${view === 'dashboard' ? 'active' : ''}`} onClick={close}><span className="nav-n">⌂</span>Dashboard</button>
          <button className={`nav-item ${view === 'isonic' ? 'active' : ''}`} onClick={() => setView('isonic')}><span className="nav-n">〰</span>ISONIC Viewer</button>
          {project && (
            <>
              <div className="nav-project" title={project.info.projectNo}>
                <div className="np-label">Open project</div>
                <div className="np-no">{project.info.projectNo || 'Untitled project'}</div>
                <div className="np-sub">{project.info.platform} {project.info.clientName && `· ${project.info.clientName}`}</div>
              </div>
              {NAV.map((n) => (
                <button key={n.key} className={`nav-item ${view === n.key ? 'active' : ''}`} onClick={() => setView(n.key)}>
                  <span className="nav-n">{n.n}</span>{n.label}
                  {n.key === 'qc' && qcPR && <span className={`nav-pill ${(qcFR || qcPR).errors ? 'err' : 'ok'}`}>{(qcFR || qcPR).errors || '✓'}</span>}
                </button>
              ))}
            </>
          )}
        </nav>
        <div className="sidebar-foot">
          {project && <div className={`save save-${saveState}`}>{saveState === 'saving' ? 'Saving…' : saveState === 'error' ? 'Save error' : 'All changes saved locally'}</div>}
          <div className="muted small">Data is stored in this browser (IndexedDB). Use project backup to move between computers.</div>
        </div>
      </aside>
      <main className="main">
        {view === 'isonic' ? (
          <IsonicViewer project={project} update={update} toast={toast} />
        ) : view === 'dashboard' || !project ? (
          <Dashboard projects={projects} refresh={refresh} open={open} toast={toast} openViewer={() => setView('isonic')} />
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
