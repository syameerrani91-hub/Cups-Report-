import React, { useState } from 'react';
import { Card, Badge } from './ui.jsx';
import { runQC } from '../lib/qc.js';

const GOTO = { asme: 'project', info: 'project', signoff: 'project', logos: 'project', ids: 'data', dupes: 'data', thickness: 'data', results: 'data', calc: 'data', class: 'data', verify: 'data', compare: 'compare', approval: 'compare', photos: 'photos', photoAssign: 'photos' };

export default function QCPanel({ project: p, setView }) {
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
        <div className={`stat ${qc.errors ? 'err' : qc.warnings ? 'warn' : 'ok'}`}><div className="stat-v">{qc.errors ? 'DRAFT only' : qc.warnings ? 'Ready with warnings' : 'Ready'}</div><div className="stat-l">{type} issue status{!qc.errors && qc.warnings ? ` - review ${qc.warnings} warning(s) before issuing` : ''}</div></div>
      </div>
      {Object.entries(groups).sort((a, b) => order.indexOf(worst(a[1])) - order.indexOf(worst(b[1]))).map(([check, list]) => (
        <Card key={check} title={<span>{icon(worst(list))} {label[check] || check}</span>} actions={GOTO[check] && worst(list) !== 'pass' && <button className="btn small" onClick={() => setView(GOTO[check])}>Fix →</button>}>
          <ul className="qc-list">
            {list.map((i, k) => <li key={k} className={`qc-${i.level}`}><Badge kind={i.level === 'error' ? 'red' : i.level === 'warning' ? 'amber' : 'green'}>{i.level === 'pass' ? 'PASS' : i.level.toUpperCase()}</Badge> {i.message}</li>)}
          </ul>
        </Card>
      ))}
      {!items.length && <div className="empty">Nothing to show.</div>}
    </div>
  );
}

const worst = (l) => (l.some((i) => i.level === 'error') ? 'error' : l.some((i) => i.level === 'warning') ? 'warning' : 'pass');
const icon = (l) => (l === 'error' ? '✖' : l === 'warning' ? '▲' : '✔');
