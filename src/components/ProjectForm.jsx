import React, { useState } from 'react';
import { Field, Text, Select, Card, FileButton, Thumb, Badge } from './ui.jsx';
import { PROJECT_STATUSES, uid } from '../lib/model.js';
import { putBlob } from '../lib/db.js';
import { DEFAULT_CRITERIA, describeBand } from '../lib/calc.js';
import { ASME_FIELDS } from '../lib/asme.js';

export default function ProjectForm({ project: p, update, toast }) {
  const [tab, setTab] = useState(p.activeType === 'FR' ? 'fr' : 'pr');
  const setInfo = (k) => (v) => update((d) => { d.info[k] = v; });
  const setRI = (t, k) => (v) => update((d) => { d.info[t][k] = v; });
  const setSigner = (t, r, k) => (v) => update((d) => { d.info[t][r][k] = v; });

  const uploadTo = async (files, apply) => {
    const f = files[0];
    if (!/^image\//.test(f.type)) return toast('Please choose an image file (PNG/JPG)', 'error');
    const id = uid('blob');
    await putBlob(id, f);
    update((d) => apply(d, id));
  };

  return (
    <div className="page">
      <div className="page-head">
        <div><h1>Project Information</h1><p className="muted">All fields remain editable at any time. Changes save automatically.</p></div>
        <div className="row gap">
          <Field label="Project status"><Select value={p.status} onChange={(v) => update((d) => { d.status = v; })} options={PROJECT_STATUSES} /></Field>
          <Field label="Active report type"><Select value={p.activeType} onChange={(v) => update((d) => { d.activeType = v; })} options={[{ value: 'PR', label: 'Preliminary (PR)' }, { value: 'FR', label: 'Final (FR)' }]} /></Field>
        </div>
      </div>

      <Card title="Project details">
        <div className="form-grid">
          <Field label="Project Number"><Text value={p.info.projectNo} onChange={setInfo('projectNo')} placeholder="AM-P-26-XXX" /></Field>
          <Field label="Client Name"><Text value={p.info.clientName} onChange={setInfo('clientName')} placeholder="e.g. HIBISCUS MALAYSIA LIMITED" /></Field>
          <Field label="Platform / Asset Name"><Text value={p.info.platform} onChange={setInfo('platform')} placeholder="e.g. KNDW-D" /></Field>
          <Field label="Inspection Technique"><Text value={p.info.technique} onChange={setInfo('technique')} /></Field>
          <Field label="Scope title (cover)"><Text value={p.info.scopeTitle} onChange={setInfo('scopeTitle')} /></Field>
          <Field label="Inspection Location"><Text value={p.info.location} onChange={setInfo('location')} placeholder="e.g. Labuan" /></Field>
          <Field label="Inspection Start Date"><Text type="date" value={p.info.startDate} onChange={setInfo('startDate')} /></Field>
          <Field label="Inspection End Date"><Text type="date" value={p.info.endDate} onChange={setInfo('endDate')} /></Field>
          <Field label="Mobilisation Date"><Text type="date" value={p.info.mobilisationDate} onChange={setInfo('mobilisationDate')} /></Field>
          <Field label="Inspection Contractor"><Text value={p.info.contractor} onChange={setInfo('contractor')} /></Field>
        </div>
      </Card>

      <Card title="Examination record (ASME Section V)" actions={<span className="muted small">Printed in the Final Report under Equipment. Blank items print as "Pending Verification".</span>}>
        <div className="form-grid">
          {ASME_FIELDS.map((f) => (
            <Field key={f.key} label={`${f.label}${f.ref ? `  ${f.ref}` : ''}`}><Text value={(p.asme || {})[f.key] || ''} onChange={(v) => update((d) => { d.asme = { ...(d.asme || {}), [f.key]: v }; })} placeholder={f.hint} /></Field>
          ))}
        </div>
      </Card>

      <Card title="Report details & sign-off" actions={
        <div className="tabs">
          <button className={tab === 'pr' ? 'on' : ''} onClick={() => setTab('pr')}>Preliminary (PR)</button>
          <button className={tab === 'fr' ? 'on' : ''} onClick={() => setTab('fr')}>Final (FR)</button>
        </div>
      }>
        <div className="form-grid">
          <Field label="Report Number"><Text value={p.info[tab].reportNo} onChange={setRI(tab, 'reportNo')} placeholder={tab === 'pr' ? 'AM-P-26-XXX-PR-001' : 'AM-P-26-XXX-CUPS-FR-001'} /></Field>
          <Field label="Report Revision"><Text value={p.info[tab].revision} onChange={setRI(tab, 'revision')} /></Field>
        </div>
        <table className="tbl signoff">
          <thead><tr><th /><th>Name</th><th>Position</th><th>Date</th><th>Signature image (optional)</th></tr></thead>
          <tbody>
            {['prepared', 'reviewed', 'approved'].map((r) => (
              <tr key={r}>
                <th>{r[0].toUpperCase() + r.slice(1)} by</th>
                <td><Text value={p.info[tab][r].name} onChange={setSigner(tab, r, 'name')} /></td>
                <td><Text value={p.info[tab][r].position} onChange={setSigner(tab, r, 'position')} /></td>
                <td><Text value={p.info[tab][r].date} onChange={setSigner(tab, r, 'date')} placeholder="dd/mm/yyyy" /></td>
                <td className="row gap">
                  {p.info[tab][r].signatureBlobId && <Thumb blobId={p.info[tab][r].signatureBlobId} className="sig-thumb" />}
                  <FileButton className="btn small" accept="image/*" onFiles={(f) => uploadTo(f, (d, id) => { d.info[tab][r].signatureBlobId = id; })}>Upload</FileButton>
                  {p.info[tab][r].signatureBlobId && <button className="btn small ghost" onClick={() => update((d) => { d.info[tab][r].signatureBlobId = null; })}>Remove</button>}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </Card>

      <Card title="Logos">
        <div className="logo-row">
          {[['client', 'Client logo'], ['contractor', 'Inspection contractor logo']].map(([k, label]) => (
            <div key={k} className="logo-box">
              <div className="field-label">{label}</div>
              {p.logos[k] ? <Thumb blobId={p.logos[k]} className="logo-thumb" /> : <div className="logo-thumb empty">No logo</div>}
              <div className="row gap">
                <FileButton className="btn small" accept="image/*" onFiles={(f) => uploadTo(f, (d, id) => { d.logos[k] = id; })}>{p.logos[k] ? 'Replace' : 'Upload'}</FileButton>
                {p.logos[k] && <button className="btn small ghost" onClick={() => update((d) => { d.logos[k] = null; })}>Remove</button>}
              </div>
            </div>
          ))}
          <p className="muted small">Logos appear on the cover and in every page header. PNG with transparent or white background recommended.</p>
        </div>
      </Card>

      <CriteriaEditor p={p} update={update} />
    </div>
  );
}

function CriteriaEditor({ p, update }) {
  const c = p.criteria;
  const setBand = (i, k, v) => update((d) => { d.criteria.bands[i][k] = v; });
  const num = (v) => (v === '' ? '' : +v);
  // gap detection for display
  const gaps = [];
  const sorted = [...c.bands].sort((a, b) => a.min - b.min);
  for (let i = 1; i < sorted.length; i++) {
    const a = sorted[i - 1], b = sorted[i];
    if (a.max < b.min || (a.max === b.min && !a.maxInc && !b.minInc)) gaps.push(`${a.max}% … ${b.min}% (between ${a.label} and ${b.label})`);
  }
  return (
    <Card title="Acceptance criteria (client agreed)" actions={<button className="btn small" onClick={() => update((d) => { d.criteria = { ...structuredClone(DEFAULT_CRITERIA) }; })}>Reset to reference criteria</button>}>
      <table className="tbl criteria">
        <thead><tr><th>Classification</th><th>From (%)</th><th>Incl.</th><th>To (%)</th><th>Incl.</th><th>Report colour</th><th>Legend text</th><th>What it means (client)</th><th>Recommended action</th><th /></tr></thead>
        <tbody>
          {c.bands.map((b, i) => (
            <tr key={i}>
              <td><Text value={b.label} onChange={(v) => setBand(i, 'label', v)} /></td>
              <td><Text type="number" value={b.min} onChange={(v) => setBand(i, 'min', num(v))} /></td>
              <td><input type="checkbox" checked={b.minInc} onChange={(e) => setBand(i, 'minInc', e.target.checked)} /></td>
              <td><Text type="number" value={b.max} onChange={(v) => setBand(i, 'max', num(v))} /></td>
              <td><input type="checkbox" checked={b.maxInc} onChange={(e) => setBand(i, 'maxInc', e.target.checked)} /></td>
              <td><input type="color" value={b.fill} onChange={(e) => setBand(i, 'fill', e.target.value)} /></td>
              <td><span className="legend-chip" style={{ background: b.fill }}>{describeBand(b)} Wall Loss</span></td>
              <td><Text value={b.meaning || ''} onChange={(v) => setBand(i, 'meaning', v)} /></td>
              <td><Text value={b.action || ''} onChange={(v) => setBand(i, 'action', v)} /></td>
              <td><button className="btn tiny ghost" onClick={() => update((d) => { d.criteria.bands.splice(i, 1); })}>✕</button></td>
            </tr>
          ))}
        </tbody>
      </table>
      <div className="row gap mt">
        <button className="btn small" onClick={() => update((d) => { d.criteria.bands.push({ label: 'New', min: 0, max: 0, minInc: true, maxInc: true, fill: '#EEEEEE', text: '#000000' }); })}>+ Add band</button>
        <Field label="Calculation tolerance (pp)"><Text type="number" value={c.calcTolerance} onChange={(v) => update((d) => { d.criteria.calcTolerance = num(v); })} /></Field>
        <Field label="PR vs FR tolerance (pp)"><Text type="number" value={c.compareTolerance} onChange={(v) => update((d) => { d.criteria.compareTolerance = num(v); })} /></Field>
        <Field label="Action for restricted access"><Text value={c.restrictedAction ?? DEFAULT_CRITERIA.restrictedAction} onChange={(v) => update((d) => { d.criteria.restrictedAction = v; })} /></Field>
      </div>
      {gaps.length > 0 && (
        <div className="notice warn mt">
          <b>Boundary gaps not covered by the criteria:</b> {gaps.join('; ')}. Values falling in a gap are <b>not</b> classified automatically - they are shown as
          "Classification Pending Verification" until you confirm a classification for the record or adjust the criteria with the client.
        </div>
      )}
      <p className="muted small mt">Wall loss (%) = (Reference thickness − Remaining thickness) / Reference thickness × 100. Reference = nominal wall thickness unless a record is set to "verified reference". Preliminary measured thickness is never used in the final calculation.</p>
      <Badge kind="blue">{c.name}</Badge>
    </Card>
  );
}
