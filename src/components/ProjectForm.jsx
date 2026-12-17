import React, { useState } from 'react';
import { Field, Text, Select, Card, FileButton, Thumb, Badge, GridEditor, Icon } from './ui.jsx';
import { PROJECT_STATUSES, uid, defaultEquipment, reportNoOf } from '../lib/model.js';
import { putBlob } from '../lib/db.js';
import { DEFAULT_CRITERIA, describeBand } from '../lib/calc.js';

const POSITIONS = ['NDT Technician', 'Project Engineer', 'Project Manager'];

export default function ProjectForm({ project: p, update, toast }) {
  const [tab, setTab] = useState(p.activeType === 'FR' ? 'fr' : 'pr');
  const setInfo = (k) => (v) => update((d) => { d.info[k] = v; });
  const setRI = (t, k) => (v) => update((d) => { d.info[t][k] = v; });
  // Prepared by is shared by the PR and FR (user 2026-12-17); reviewed / approved are per report.
  const sgn = (t, r) => (r === 'prepared' ? 'pr' : t);
  const setSigner = (t, r, k) => (v) => update((d) => { d.info[sgn(t, r)][r][k] = v; if (r === 'prepared') d.info.fr.prepared[k] = v; });

  const uploadTo = async (files, apply) => {
    const f = files[0];
    if (!/^image\//.test(f.type)) return toast('Please choose an image file (PNG/JPG)', 'error');
    const id = uid('blob');
    await putBlob(id, f);
    update((d) => apply(d, id));
  };

  return (
    <div className="page">
      {(() => {
        // Everything on this page the report needs (Approved by may stay blank - client may sign the copy).
        const eq = (p.equipmentList || []).slice(1);
        const sg = p.info[sgn(tab, 'reviewed')] || {};
        const req = [p.info.projectNo, p.info.clientName, p.info.platform, p.info.technique, p.info.location, p.info.startDate, p.info.endDate, p.info.contractor,
          eq.some((row) => (row || []).slice(1).some((c) => String(c || '').trim())) ? 'eq' : '',
          p.info.pr?.prepared?.name, sg.reviewed?.name, p.logos?.client, p.logos?.contractor];
        const filled = req.filter((x) => String(x || '').trim()).length;
        const pct = Math.round((filled / req.length) * 100);
        const days = p.info.startDate && p.info.endDate ? Math.round((new Date(p.info.endDate) - new Date(p.info.startDate)) / 86400000) + 1 : null;
        return (
          <div className="pi-hero">
            <div className="pi-hero-main">
              <div className="pi-eyebrow">Project information</div>
              <h1 className="pi-title">{p.info.projectNo || 'New project'}</h1>
              <div className="pi-sub">{[p.info.clientName, p.info.platform, p.info.location].filter(Boolean).join('  ·  ') || 'Fill in the project details below. Changes save automatically.'}</div>
              <div className="pi-chips">
                <span className="pi-chip"><Icon k="calendar" size={14} />{days ? `${days} day${days > 1 ? 's' : ''} on site` : 'Dates not set'}</span>
                <span className="pi-chip"><Icon k="data" size={14} />{p.points.length} pipe support{p.points.length === 1 ? '' : 's'}</span>
                <span className="pi-chip"><Icon k="tool" size={14} />{p.info.contractor || 'Contractor not set'}</span>
              </div>
            </div>
            <div className="pi-hero-side">
              <div className="pi-ring" style={{ '--pct': pct }} title={`${filled} of ${req.length} items filled: details, dates, equipment, prepared / reviewed by, logos`}><b>{pct}%</b><span>complete</span></div>
              <div className="pi-ctl">
                <span className="pi-ctl-l">Status</span>
                <div className="seg">{PROJECT_STATUSES.map((x) => <button key={x} className={p.status === x ? 'on' : ''} onClick={() => update((d) => { d.status = x; })}>{x}</button>)}</div>
                <span className="pi-ctl-l">Active report</span>
                <div className="seg">{[['PR', 'Preliminary'], ['FR', 'Final']].map(([v, l]) => <button key={v} className={p.activeType === v ? 'on' : ''} onClick={() => update((d) => { d.activeType = v; })}>{l}</button>)}</div>
              </div>
            </div>
          </div>
        );
      })()}

      <div className="pi-grid">
        <Card title={<span className="ch"><span className="ch-ic"><Icon k="id" /></span>Identification</span>}>
          <div className="form-grid two">
            <Field label="Project number" hint="Report numbers are made from this"><Text value={p.info.projectNo} onChange={setInfo('projectNo')} placeholder="AM-P-26-001" /></Field>
            <Field label="Client name"><Text value={p.info.clientName} onChange={setInfo('clientName')} placeholder="e.g. HIBISCUS MALAYSIA LIMITED" /></Field>
            <Field label="Platform / asset name"><Text value={p.info.platform} onChange={setInfo('platform')} placeholder="e.g. KNDW-D" /></Field>
            <Field label="Inspection contractor"><Text value={p.info.contractor} onChange={setInfo('contractor')} /></Field>
          </div>
        </Card>
        <Card title={<span className="ch"><span className="ch-ic"><Icon k="scope" /></span>Scope</span>}>
          <div className="form-grid two">
            <Field label="Inspection technique"><Text value={p.info.technique} onChange={setInfo('technique')} /></Field>
            <Field label="Scope title (cover)"><Text value={p.info.scopeTitle} onChange={setInfo('scopeTitle')} /></Field>
            <Field label="Inspection location" wide><Text value={p.info.location} onChange={setInfo('location')} placeholder="e.g. Labuan" /></Field>
          </div>
        </Card>
        <Card title={<span className="ch"><span className="ch-ic"><Icon k="calendar" /></span>Schedule</span>} className="pi-span">
          <div className="form-grid three">
            <Field label="Mobilisation date"><Text type="date" value={p.info.mobilisationDate} onChange={setInfo('mobilisationDate')} /></Field>
            <Field label="Inspection start date"><Text type="date" value={p.info.startDate} onChange={setInfo('startDate')} /></Field>
            <Field label="Inspection end date"><Text type="date" value={p.info.endDate} onChange={setInfo('endDate')} /></Field>
          </div>
        </Card>
      </div>

      <Card title={<span className="ch"><span className="ch-ic"><Icon k="tool" /></span>Equipment</span>} actions={<span className="muted small">Printed under 6.0 Equipment. Add a row per probe if more than one was used. Blank cells print as "Pending Verification".</span>}>
        <GridEditor value={p.equipmentList && p.equipmentList.length ? p.equipmentList : defaultEquipment()} onChange={(g) => update((d) => { d.equipmentList = g; })} minCols={4} />
      </Card>

      <Card title={<span className="ch"><span className="ch-ic"><Icon k="sign" /></span>Report details & sign-off</span>} actions={
        <div className="tabs">
          <button className={tab === 'pr' ? 'on' : ''} onClick={() => setTab('pr')}>Preliminary (PR)</button>
          <button className={tab === 'fr' ? 'on' : ''} onClick={() => setTab('fr')}>Final (FR)</button>
        </div>
      }>
        <div className="form-grid">
          <Field label="Report Number" hint="Set automatically from the project number"><div className={`auto-no ${reportNoOf(p, tab) ? '' : 'empty'}`}>{reportNoOf(p, tab) || `Enter the project number under Identification (e.g. AM-P-26-001) → AM-P-26-001-CUPS-${tab.toUpperCase()}-001`}</div></Field>
          <Field label="Report Revision"><Text value={p.info[tab].revision} onChange={setRI(tab, 'revision')} /></Field>
        </div>
        <table className="tbl signoff">
          <thead><tr><th /><th>Name</th><th>Position</th><th>Date</th><th>Signature image (optional)</th></tr></thead>
          <tbody>
            {['prepared', 'reviewed', 'approved'].map((r) => (
              <tr key={r}>
                <th>{r[0].toUpperCase() + r.slice(1)} by{r === 'prepared' && <div className="muted tiny-t" style={{ textTransform: 'none', fontWeight: 400 }}>same for PR & FR</div>}</th>
                <td><Text value={p.info[sgn(tab, r)][r].name} onChange={setSigner(tab, r, 'name')} /></td>
                <td><select value={p.info[sgn(tab, r)][r].position || ''} onChange={(e) => setSigner(tab, r, 'position')(e.target.value)}>
                  <option value="">- choose -</option>
                  {[...new Set([...POSITIONS, p.info[sgn(tab, r)][r].position].filter(Boolean))].map((x) => <option key={x}>{x}</option>)}
                </select></td>
                <td><Text type="date" value={p.info[sgn(tab, r)][r].date || ''} onChange={setSigner(tab, r, 'date')} /></td>{/* sign-off date back on the cover (user 2026-12-17) */}
                <td className="row gap">
                  {p.info[sgn(tab, r)][r].signatureBlobId && <Thumb blobId={p.info[sgn(tab, r)][r].signatureBlobId} className="sig-thumb" />}
                  <FileButton className="btn small" accept="image/*" onFiles={(f) => uploadTo(f, (d, id) => { d.info[sgn(tab, r)][r].signatureBlobId = id; if (r === 'prepared') d.info.fr.prepared.signatureBlobId = id; })}>Upload</FileButton>
                  {p.info[sgn(tab, r)][r].signatureBlobId && <button className="btn small ghost" onClick={() => update((d) => { d.info[sgn(tab, r)][r].signatureBlobId = null; if (r === 'prepared') d.info.fr.prepared.signatureBlobId = null; })}>Remove</button>}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </Card>

      <Card title={<span className="ch"><span className="ch-ic"><Icon k="image" /></span>Logos</span>}>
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
    <Card title={<span className="ch"><span className="ch-ic"><Icon k="qc" /></span>Acceptance criteria (client agreed)</span>} actions={<button className="btn small" onClick={() => update((d) => { d.criteria = { ...structuredClone(DEFAULT_CRITERIA) }; })}>Reset to reference criteria</button>}>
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
