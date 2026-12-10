import React, { useState } from 'react';
import { Card, Badge, Text, Field } from './ui.jsx';
import { createFinalFromPrelim, finalDataHash, approvalValid } from '../lib/model.js';
import { resultSummary, diffRecord } from '../lib/qc.js';
import { today } from '../lib/calc.js';

export default function Comparison({ project: p, update, toast, setView }) {
  const [notes, setNotes] = useState({});
  const [approver, setApprover] = useState(p.finalApproval?.by || p.info.fr.reviewed.name || '');

  if (!p.finalCreated) {
    return (
      <div className="page">
        <div className="page-head"><div><h1>Preliminary → Final Conversion</h1></div></div>
        <Card title="Create the Final Report dataset from this preliminary project">
          <div className="two-col">
            <div>
              <h4>Re-used automatically</h4>
              <ul className="ticks">
                <li>Project and client information, logos, sign-off names</li>
                <li>Pipe identification: Line No., pipe size, deck area, inspection points ({p.points.length})</li>
                <li>All uploaded photographs and CUPS scan images ({p.photos.length}) and their assignments</li>
                <li>Supporting documents ({p.files.length})</li>
                <li>Inspection status and surface condition - as <i>unverified suggestions</i></li>
              </ul>
            </div>
            <div>
              <h4>NOT copied (entered/imported separately)</h4>
              <ul className="crosses">
                <li>Nominal and remaining wall thickness</li>
                <li>Final wall loss (%) and result text</li>
                <li>Final classification and remarks</li>
                <li>Preliminary measured thickness is never used as a final reference thickness</li>
              </ul>
            </div>
          </div>
          <button className="btn primary mt" disabled={!p.points.length} onClick={() => { update((d) => createFinalFromPrelim(d)); toast('Final dataset created. Enter or import final thickness data next.'); }}>Create Final Report data from Preliminary</button>
        </Card>
      </div>
    );
  }

  const rows = p.points.map((pt) => {
    const a = p.prelim[pt.id], b = p.final[pt.id];
    const d = a && b ? diffRecord(a, b, p) : { differs: true, summary: 'record missing' };
    return { pt, a, b, d };
  });
  const verified = rows.filter((r) => r.b?.verified).length;
  const differing = rows.filter((r) => r.d.differs).length;
  const valid = approvalValid(p);

  const verify = (r, val) => {
    if (val && r.d.differs && !(notes[r.pt.id] || r.b.verifiedNote)) return toast('Results differ - enter a verification note explaining which value is correct before verifying.', 'error');
    update((d) => { const f = d.final[r.pt.id]; f.verified = val; f.verifiedNote = val ? notes[r.pt.id] || f.verifiedNote || '' : f.verifiedNote; f.verifiedAt = val ? new Date().toISOString() : ''; });
  };
  const approve = () => {
    if (verified < rows.length) return toast('All final records must be verified before approval', 'error');
    if (!approver.trim()) return toast('Enter the approver name', 'error');
    update((d) => { d.finalApproval = { approved: true, by: approver.trim(), date: today(), hash: finalDataHash(d) }; });
    toast('Final inspection data approved');
  };

  return (
    <div className="page wide">
      <div className="page-head">
        <div><h1>Preliminary vs Final Comparison</h1><p className="muted">Differences beyond {p.criteria.compareTolerance} percentage points, status changes and classification changes are highlighted and require verification.</p></div>
        <button className="btn" onClick={() => setView('data')}>Edit final data →</button>
      </div>
      <div className="stats">
        <div className="stat"><div className="stat-v">{rows.length}</div><div className="stat-l">Records</div></div>
        <div className="stat"><div className="stat-v">{differing}</div><div className="stat-l">Differ PR vs FR</div></div>
        <div className="stat"><div className="stat-v">{verified}/{rows.length}</div><div className="stat-l">Verified</div></div>
        <div className={`stat ${valid ? 'ok' : 'accent'}`}><div className="stat-v">{valid ? 'Approved' : p.finalApproval?.approved ? 'Stale' : 'Not approved'}</div><div className="stat-l">Final data approval</div></div>
      </div>
      <Card>
        <table className="tbl cmp">
          <thead><tr><th>No.</th><th>Pipe ID</th><th>Point</th><th>Preliminary Result</th><th>Final Result</th><th>Difference</th><th>Notes</th><th>Verification Status</th><th>Verification note</th><th /></tr></thead>
          <tbody>
            {rows.map((r, i) => (
              <tr key={r.pt.id} className={r.d.differs && !r.b?.verified ? 'row-diff' : ''}>
                <td>{i + 1}</td><td>{r.pt.lineNo}</td><td>{r.pt.point}</td>
                <td>{resultSummary(r.a, p)}</td>
                <td>{resultSummary(r.b, p)}</td>
                <td className="nowrap">{r.d.diff === null || r.d.diff === undefined ? '—' : `${r.d.diff > 0 ? '+' : ''}${r.d.diff} pp`}</td>
                <td className="small">{r.d.differs ? <span className="err-text">{r.d.summary}</span> : <span className="muted">consistent</span>}</td>
                <td>{r.b?.verified ? <Badge kind="green">Verified</Badge> : <Badge kind={r.d.differs ? 'red' : 'amber'}>Pending Verification</Badge>}</td>
                <td><Text value={notes[r.pt.id] ?? r.b?.verifiedNote ?? ''} onChange={(v) => setNotes({ ...notes, [r.pt.id]: v })} placeholder={r.d.differs ? 'required - why final value is correct' : 'optional'} className="w-l" disabled={r.b?.verified} /></td>
                <td>{r.b?.verified ? <button className="btn tiny" onClick={() => verify(r, false)}>Undo</button> : <button className="btn tiny primary" onClick={() => verify(r, true)}>Verify</button>}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </Card>
      <Card title="Approve final inspection data">
        <p>The Final Report can only be issued (non-draft) after every record is verified and the final dataset is approved. Any later change to final data invalidates the approval.</p>
        <div className="row gap">
          <Field label="Approved by"><Text value={approver} onChange={setApprover} /></Field>
          <button className="btn primary" disabled={verified < rows.length} onClick={approve}>Approve final data</button>
          {p.finalApproval?.approved && <button className="btn" onClick={() => update((d) => { d.finalApproval = { approved: false, by: '', date: '', hash: '' }; })}>Revoke approval</button>}
        </div>
        {p.finalApproval?.approved && (valid ? <div className="notice ok mt">Approved by {p.finalApproval.by} on {p.finalApproval.date}.</div> : <div className="notice warn mt">Final data changed after approval on {p.finalApproval.date} - re-approval required.</div>)}
      </Card>
    </div>
  );
}
