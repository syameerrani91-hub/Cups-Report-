import React, { useState } from 'react';
import { Card, Badge, Text, Field } from './ui.jsx';
import { runQC } from '../lib/qc.js';
import { finalDataHash, approvalValid } from '../lib/model.js';
import { today } from '../lib/calc.js';

const GOTO = { /* approval: card on this page (FR tab) */ info: 'project', signoff: 'project', logos: 'project', ids: 'data', dupes: 'data', thickness: 'data', results: 'data', calc: 'data', class: 'data', verify: 'data', compare: 'data', photos: 'photos', photoAssign: 'photos' };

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
              {verifyIds.length > 1 && <button className="btn small" onClick={() => { if (!window.confirm(`Mark all ${verifyIds.length} imported records as verified?\nOnly do this after you have checked them against the source data.`)) return; update((d) => { verifyIds.forEach((id) => { for (const st of [d.prelim, d.final]) if (st && st[id]) st[id].verified = true; }); }); toast && toast(`${verifyIds.length} record(s) marked as verified`); }}>Mark all {verifyIds.length} verified</button>}
              {GOTO[check] && <button className="btn small" onClick={() => setView(GOTO[check])}>Fix →</button>}
            </div>}>
            <ul className="qc-list">
              {shown.map((i, k) => <li key={k} className={`qc-${i.level}`}><Badge kind={i.level === 'error' ? 'red' : 'amber'}>{i.level.toUpperCase()}</Badge> {i.message}
                {/* reported vs calculated wall loss: the user can accept the reported value with a note (was only on the removed Comparison page) */}
                {type === 'FR' && check === 'calc' && i.level === 'error' && i.pointId && /reported wall loss/.test(i.message) && <button className="btn tiny" style={{ marginLeft: 8 }} onClick={() => {
                  const note = window.prompt('Why is the reported wall loss correct? (kept with the row as its verification note)', p.final[i.pointId]?.verifiedNote || '');
                  if (!note || !note.trim()) return;
                  update((d) => { for (const st of [d.prelim, d.final]) if (st && st[i.pointId]) st[i.pointId].verified = true; d.final[i.pointId].verifiedNote = note.trim(); d.final[i.pointId].verifiedAt = new Date().toISOString(); });
                  toast && toast('Accepted with note - row marked verified');
                }}>Accept with note…</button>}
              </li>)}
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
      {type === 'FR' && p.finalCreated && <ApprovalCard p={p} update={update} toast={toast} setView={setView} />}
      {!items.length && <div className="empty">Nothing to show.</div>}
    </div>
  );
}

const worst = (l) => (l.some((i) => i.level === 'error') ? 'error' : l.some((i) => i.level === 'warning') ? 'warning' : 'pass');
const icon = (l) => (l === 'error' ? '✖' : l === 'warning' ? '▲' : '✔');

// Final data approval. Was on the removed PR -> FR Comparison page, so the FR
// could never leave DRAFT (bug check 2026-12-17). Rows are verified in the Results Table.
function ApprovalCard({ p, update, toast, setView }) {
  const [approver, setApprover] = useState(p.finalApproval?.by || p.info.fr.approved?.name || p.info.fr.reviewed?.name || '');
  const total = p.points.length;
  const verified = p.points.filter((pt) => p.final[pt.id]?.verified).length;
  const valid = approvalValid(p);
  const approve = () => {
    if (verified < total) return toast && toast('All final records must be verified before approval', 'error');
    if (!approver.trim()) return toast && toast('Enter the approver name', 'error');
    update((d) => { d.finalApproval = { approved: true, by: approver.trim(), date: today(), hash: finalDataHash(d) }; });
    toast && toast('Final inspection data approved');
  };
  return (
    <Card title={<span>{valid ? '✔' : '▲'} Approve final inspection data</span>} actions={verified < total ? <button className="btn small" onClick={() => setView('data')}>Verify rows →</button> : null}>
      <p className="muted small">The Final Report can be issued (no DRAFT) only after every row is verified in the Results Table and the final data is approved here. Any later change to the final data cancels the approval.</p>
      <div className="row gap" style={{ alignItems: 'flex-end', flexWrap: 'wrap' }}>
        <Field label="Rows verified"><div className="stat-v small">{verified} / {total}</div></Field>
        <Field label="Approved by"><Text value={approver} onChange={setApprover} /></Field>
        <button className="btn primary" disabled={!total || verified < total || valid} onClick={approve}>{valid ? 'Approved' : p.finalApproval?.approved ? 'Re-approve final data' : 'Approve final data'}</button>
        {p.finalApproval?.approved && <button className="btn" onClick={() => update((d) => { d.finalApproval = { approved: false, by: '', date: '', hash: '' }; })}>Revoke approval</button>}
      </div>
      {p.finalApproval?.approved && (valid ? <div className="notice ok mt">Approved by {p.finalApproval.by} on {p.finalApproval.date}.</div> : <div className="notice warn mt">Final data changed after approval on {p.finalApproval.date} - re-approval required.</div>)}
    </Card>
  );
}
