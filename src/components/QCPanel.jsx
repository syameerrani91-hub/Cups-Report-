import React, { useState } from 'react';
import { Card, Badge } from './ui.jsx';
import { runQC } from '../lib/qc.js';

const GOTO = { info: 'project', signoff: 'project', logos: 'project', ids: 'data', dupes: 'data', thickness: 'data', results: 'data', calc: 'data', class: 'data', verify: 'data', compare: 'data', approval: 'data', photos: 'photos', photoAssign: 'photos' };

export default function QCPanel({ project: p, setView, update, toast }) {
  const [open, setOpen] = useState({});
  const [type, setType] = useState(p.finalCreated && p.activeType === 'FR' ? 'FR' : 'PR');
  const [show, setShow] = useState('all');
  const qc = runQC(p, type);
  const label = Object.fromEntries(qc.checks);
  const items = qc.issues.filter((i) => show === 'all' || i.level === show);
  const groups = {};
  for (const i of items) (groups[i.check] = groups[i.check] || []).push(i);
  const order = ['error', 'warning', 'pass'];

  return (
    <div className="page">
      <div className="page-head">
        <div><h1>QC Validation</h1><p className="muted">Automatic checks run before any report is generated. QC never corrects technical data - it only reports. Missing information prints as "Pending Verification".</p></div>
        <div className="tabs big">
          <button className={type === 'PR' ? 'on' : ''} onClick={() => setType('PR')}>Preliminary Report</button>
          <button className={type === 'FR' ? 'on' : ''} onClick={() => setType('FR')}>Final Report</button>
        </div>
      </div>
      <div className="stats">
        <button className={`stat ok ${show === 'pass' ? 'sel' : ''}`} onClick={() => setShow(show === 'pass' ? 'all' : 'pass')}><div className="stat-v">{qc.passed}</div><div className="stat-l">Checks passed</div></button>
        <button className={`stat warn ${show === 'warning' ? 'sel' : ''}`} onClick={() => setShow(show === 'warning' ? 'all' : 'warning')}><div className="stat-v">{qc.warnings}</div><div className="stat-l">Warnings</div></button>
        <button className={`stat err ${show === 'error' ? 'sel' : ''}`} onClick={() => setShow(show === 'error' ? 'all' : 'error')}><div className="stat-v">{qc.errors}</div><div className="stat-l">Errors requiring correction</div></button>
        <div className={`stat ${qc.errors ? 'err' : qc.warnings ? 'warn' : 'ok'}`}><div className="stat-v">{qc.errors ? 'Draft only' : qc.warnings ? 'Review needed' : 'Ready to issue'}</div><div className="stat-l">{type} issue status{qc.errors ? ` - fix ${qc.errors} error(s) first` : qc.warnings ? ` - ${qc.warnings} warning(s) to check before issuing` : ''}</div></div>
      </div>
      {Object.entries(groups).filter(([, list]) => worst(list) !== 'pass').sort((a, b) => order.indexOf(worst(a[1])) - order.indexOf(worst(b[1]))).map(([check, list]) => {
        // Many identical row-level messages (e.g. 15 x "not yet verified") are folded into one summary line.
        const many = list.length > 4 && !open[check];
        const shown = many ? list.slice(0, 3) : list;
        const verifyIds = check === 'verify' ? list.map((i) => i.pointId).filter(Boolean) : [];
        return (
          <Card key={check} title={<span>{icon(worst(list))} {label[check] || check} <span className="muted small">({list.length})</span></span>}
            actions={<div className="row gap">
              {verifyIds.length > 1 && <button className="btn small" onClick={() => { if (!window.confirm(`Mark all ${verifyIds.length} imported ${type === 'FR' ? 'final' : 'preliminary'} records as verified?\nOnly do this after you have checked them against the source data.`)) return; update((d) => { const st = type === 'FR' ? d.final : d.prelim; verifyIds.forEach((id) => { if (st[id]) st[id].verified = true; }); }); toast && toast(`${verifyIds.length} record(s) marked as verified`); }}>Mark all {verifyIds.length} verified</button>}
              {GOTO[check] && <button className="btn small" onClick={() => setView(GOTO[check])}>Fix →</button>}
            </div>}>
            <ul className="qc-list">
              {shown.map((i, k) => <li key={k} className={`qc-${i.level}`}><Badge kind={i.level === 'error' ? 'red' : 'amber'}>{i.level.toUpperCase()}</Badge> {i.message}</li>)}
            </ul>
            {list.length > 4 && <button className="btn small ghost qc-more" onClick={() => setOpen({ ...open, [check]: !open[check] })}>{open[check] ? 'Show less' : `Show all ${list.length}`}</button>}
          </Card>
        );
      })}
      {(() => {
        const passed = Object.entries(groups).filter(([, list]) => worst(list) === 'pass');
        if (!passed.length) return null;
        return (
          <Card title={<span>✔ Passed checks <span className="muted small">({passed.length})</span></span>}>
            <ul className="qc-pass-list">{passed.map(([check]) => <li key={check}><Badge kind="green">PASS</Badge> {label[check] || check}</li>)}</ul>
          </Card>
        );
      })()}
      {!items.length && <div className="empty">Nothing to show.</div>}
    </div>
  );
}

const worst = (l) => (l.some((i) => i.level === 'error') ? 'error' : l.some((i) => i.level === 'warning') ? 'warning' : 'pass');
const icon = (l) => (l === 'error' ? '✖' : l === 'warning' ? '▲' : '✔');
