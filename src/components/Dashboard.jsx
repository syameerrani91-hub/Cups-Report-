import React from 'react';
import { stats } from '../lib/model.js';
import { projectActions } from '../lib/projectActions.js';
import { DEFAULT_CRITERIA } from '../lib/calc.js';
import { accent } from '../lib/color.js';
import { download, templateWorkbook } from '../lib/xlsxExport.js';
import { Card, FileButton } from './ui.jsx';

export default function Dashboard({ projects, refresh, open, toast, openViewer }) {
  const prGen = projects.filter((p) => (p.generated || []).some((g) => g.type === 'PR')).length;
  const frGen = projects.filter((p) => (p.generated || []).some((g) => g.type === 'FR')).length;
  const drafts = projects.filter((p) => p.status === 'Draft').length;
  const pending = projects.filter((p) => p.status === 'Pending Review').length;

  const { create, demo, restore } = projectActions({ refresh, open, toast });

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
    { label: 'No significant indication', value: agg.clean, color: '#43A047' },
    { label: 'Minor', value: agg.minor, color: col('Minor', '#D9E1F2') },
    { label: 'Major', value: agg.major, color: col('Major', '#FFF2CC') },
    { label: 'Severe', value: agg.severe, color: col('Severe', '#FF6600') },
    { label: 'Restricted / not inspected', value: agg.restricted, color: '#8B7BB8' },
    { label: 'Pending', value: agg.pending, color: '#A7AFBD' },
  ];
  const pipeline = ['Draft', 'Pending Review', 'Approved', 'Issued'].map((st) => ({ st, n: projects.filter((p) => (p.status || 'Draft') === st).length }));
  const hour = new Date().getHours();
  const greet = hour < 12 ? 'Good morning' : hour < 18 ? 'Good afternoon' : 'Good evening';
  const today = new Date().toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
  const last = projects[0];

  return (
    <div className="page dash">
      <section className="dash-hero">
        <div className="dash-hero-text">
          <div className="dash-date">{today}</div>
          <h1>{greet}</h1>
          <p>Prepare Preliminary and Final CUPS inspection reports, from ISONIC scans to client-ready PDF and Word.</p>
          <div className="row gap wrap dash-hero-actions">
            <button className="btn hero-primary" onClick={create}>+ New project</button>
            <button className="btn hero-ghost" onClick={demo}>Load reference example</button>
          </div>
        </div>
        {last ? <ContinueCard p={last} open={open} col={col} /> : (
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
        )}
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
        <div className="dash-col">
          <Card title="Report pipeline" className="dash-card">
            <div className="pipeline">
              {pipeline.map(({ st, n }, i) => (
                <div key={st} className={`pipe-step tone-${i} ${n ? '' : 'zero'}`}>
                  <div className="pipe-n">{n}</div>
                  <div className="pipe-l">{st}</div>
                </div>
              ))}
            </div>
            <div className="pipe-track">
              {pipeline.map(({ st, n }, i) => n > 0 && <span key={st} className={`tone-${i}`} style={{ flex: n }} title={`${st}: ${n}`} />)}
            </div>
          </Card>
          <Card title="Quick tools" className="dash-card">
            <div className="tools">
              <button className="tool" onClick={openViewer}><ToolIcon d="M3 12h4l2-6l4 12l2-6h6" /><span><b>ISONIC Viewer</b><small>Open and measure .fmp scans</small></span></button>
              <button className="tool" onClick={() => download(templateWorkbook(), 'CUPS_import_template.xlsx')}><ToolIcon d="M12 4v11m-5-5l5 5l5-5M5 20h14" /><span><b>Excel import template</b><small>Download blank .xlsx</small></span></button>
              <FileButton className="tool" accept=".json" onFiles={restore}><ToolIcon d="M4 12a8 8 0 1 0 3-6.2M4 4v4h4" /><span><b>Restore backup</b><small>Load a project .json</small></span></FileButton>
            </div>
          </Card>
        </div>
      </div>

      <Card title="Workflow" className="dash-card flow-card">
        <ol className="flow">
          {[
            ['Project Information', 'Report numbers, dates, sign-off, logos, criteria'],
            ['Data Upload Centre', 'Excel / PDF / Word, photos and ISONIC scans'],
            ['Inspection Data', 'Preliminary and Final kept separate'],
            ['Photos & CUPS Scans', 'Auto-arranged per pipe support'],
            ['PR → FR Comparison', 'Compare, verify and approve'],
            ['QC Validation', 'Clear errors before issue'],
            ['Preview & Export', 'PDF · Word · Excel'],
          ].map(([t, d], i) => (
            <li key={t} className="flow-step"><div className="flow-n">{i + 1}</div><div className="flow-t">{t}</div><div className="flow-d">{d}</div></li>
          ))}
        </ol>
      </Card>
    </div>
  );
}

function ContinueCard({ p, open, col }) {
  const ds = p.finalCreated && Object.keys(p.final || {}).length ? 'final' : 'prelim';
  const s = stats(p, ds);
  const st = p.status || 'Draft';
  const when = p.updatedAt ? new Date(p.updatedAt).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' }) : '';
  const parts = [
    ['Minor', s.minor, col('Minor', '#D9E1F2')], ['Major', s.major, col('Major', '#FFF2CC')], ['Severe', s.severe, col('Severe', '#FF6600')],
    ['Restricted', s.restricted + s.notInspected, '#8B7BB8'], ['Unclassified', s.unclassified, '#A7AFBD'],
  ];
  const clean = Math.max(0, s.inspected - s.minor - s.major - s.severe - s.unclassified);
  return (
    <div className="continue">
      <div className="continue-k">Continue where you left off</div>
      <div className="row between gap">
        <div className="continue-no ellipsis">{p.info.projectNo || 'Untitled project'}</div>
        <span className={`status-pill st-${st.replace(/\s+/g, '-').toLowerCase()}`}>{st}</span>
      </div>
      <div className="continue-sub ellipsis">{[p.info.clientName, p.info.platform].filter(Boolean).join(' · ') || 'Client and platform not set'}</div>
      <div className="continue-bar">
        {clean > 0 && <span style={{ flex: clean, background: '#43A047' }} />}
        {parts.map(([l, n, c]) => n > 0 && <span key={l} style={{ flex: n, background: c }} title={`${l}: ${n}`} />)}
      </div>
      <div className="row between continue-foot">
        <span>{s.total} PS · {s.inspected} inspected{when ? ` · updated ${when}` : ''}</span>
        <button className="btn hero-primary small" onClick={() => open(p.id)}>Open →</button>
      </div>
    </div>
  );
}

const ToolIcon = ({ d }) => (
  <i className="tool-ic"><svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round"><path d={d} /></svg></i>
);

const ICONS = {
  folder: 'M3 6a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z',
  doc: 'M7 3h7l5 5v11a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2zm7 0v5h5M9 13h6M9 17h6',
  check: 'M12 3a9 9 0 1 1 0 18a9 9 0 0 1 0-18zm-4 9l3 3l5-6',
  clock: 'M12 3a9 9 0 1 1 0 18a9 9 0 0 1 0-18zm0 4v5l3 2',
  image: 'M4 5h16v14H4zM4 16l5-5l4 4l3-3l4 4M15 9.5a1.5 1.5 0 1 0 0 .01',
};
const Kpi = ({ icon, tone, label, value, sub }) => (
  <div className={`kpi tone-${tone} ${value ? '' : 'zero'}`}>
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
      <svg viewBox="0 0 140 140" width="200" height="200">
        <circle cx="70" cy="70" r={R} fill="none" stroke="#EEF1F5" strokeWidth="16" />
        {slices.filter((s) => s.value > 0).map((s) => {
          const len = (s.value / sum) * C;
          const el = <circle key={s.label} cx="70" cy="70" r={R} fill="none" stroke={s.color} strokeWidth="16" strokeDasharray={`${len} ${C - len}`} strokeDashoffset={-off} transform="rotate(-90 70 70)" />;
          off += len; return el;
        })}
        <text x="70" y="68" textAnchor="middle" fontSize="26" fontWeight="700" fill="#13294B">{total}</text>
        <text x="70" y="86" textAnchor="middle" fontSize="10" fill="#6B7385">pipe supports</text>
      </svg>
      <ul className="donut-legend">
        {slices.map((s) => (
          <li key={s.label} className={s.value ? '' : 'zero'}><i style={{ background: s.color }} /><span className="grow">{s.label}</span><b>{s.value}</b><span className="muted pct">{Math.round((s.value / sum) * 100)}%</span></li>
        ))}
      </ul>
    </div>
  );
}
