import React, { useEffect, useRef, useState } from 'react';
import { Card, Badge, Area, Text, GridEditor, ListEditor, Field } from './ui.jsx';
import { PR_SECTIONS, FR_SECTIONS, TOKENS, DEFAULT_FR_TEXT, DEFAULT_PR_TEXT, resolveTokens, uid, createFinalFromPrelim, reportNoOf } from '../lib/model.js';
import { buildReport } from '../lib/reportModel.js';
import { refreshScanImages } from './IsonicViewer.jsx';
import { dedupeScans } from '../lib/scanDedupe.js';
import { renderPdf } from '../lib/pdfExport.js';
import { renderDocx } from '../lib/docxExport.js';
import { exportWorkbook, download } from '../lib/xlsxExport.js';
import { getPdfjs } from '../lib/importers.js';
import { putBlob, getBlob, deleteBlob } from '../lib/db.js';

export default function ReportStudio({ project: p, update, toast, setView, persist }) {
  const [type, setType] = useState(p.activeType === 'FR' && p.finalCreated ? 'FR' : 'PR');
  const [busy, setBusy] = useState('');
  const [pages, setPages] = useState(0);
  const [stale, setStale] = useState(true);
  const [auto, setAuto] = useState(true);
  const [zoom, setZoom] = useState(1);
  const [meta, setMeta] = useState(null);
  const host = useRef();
  const genId = useRef(0);

  // redraw scan images saved in the old stacked layout (once per project)
  // a pipe support showed the same scan twice (re-opened .fmp file): keep one scan per direction
  useEffect(() => {
    const extra = dedupeScans(structuredClone(p));
    if (!extra.length) return;
    update((d) => { dedupeScans(d); });
    extra.forEach((b) => deleteBlob(b).catch(() => {}));
    toast(`${extra.length} duplicate CUPS scan image(s) removed`);
  }, [p.id]); // eslint-disable-line
  useEffect(() => { refreshScanImages(p, update).then((n) => { if (n) toast(`${n} CUPS scan image(s) redrawn in the new B-scan | A-scan layout`); }).catch(() => {}); }, [p.id]); // eslint-disable-line
  const key = JSON.stringify([type, p.updatedAt]);
  useEffect(() => { setStale(true); if (!auto) return undefined; const t = setTimeout(() => refresh(), 1200); return () => clearTimeout(t); }, [key, auto, zoom]); // eslint-disable-line

  async function refresh() {
    const my = ++genId.current;
    setBusy('Rendering preview…');
    try {
      const model = await buildReport(p, type);
      const blob = await renderPdf(model);
      if (my !== genId.current) return;
      const pdfjs = await getPdfjs();
      const doc = await pdfjs.getDocument({ data: new Uint8Array(await blob.arrayBuffer()) }).promise;
      const el = host.current;
      if (!el) return;
      el.innerHTML = '';
      setPages(doc.numPages);
      setMeta({ draft: model.draft, errors: model.qc.errors, warnings: model.qc.warnings });
      const dpr = window.devicePixelRatio || 1;
      for (let i = 1; i <= doc.numPages; i++) {
        if (my !== genId.current) return;
        const page = await doc.getPage(i);
        const vp = page.getViewport({ scale: 1.25 * zoom * dpr });
        const wrap = document.createElement('div'); wrap.className = 'pv-page';
        const c = document.createElement('canvas'); c.width = vp.width; c.height = vp.height; c.style.width = `${vp.width / dpr}px`; c.style.height = `${vp.height / dpr}px`;
        const lab = document.createElement('div'); lab.className = 'pv-label'; lab.textContent = `Page ${i} of ${doc.numPages}`;
        wrap.appendChild(c); wrap.appendChild(lab); el.appendChild(wrap);
        await page.render({ canvasContext: c.getContext('2d'), viewport: vp }).promise;
      }
      setStale(false);
    } catch (e) {
      console.error(e); toast(`Preview failed: ${e.message}`, 'error');
    } finally { if (my === genId.current) setBusy(''); }
  }

  async function exportAs(fmt) {
    setBusy(`Generating ${fmt.toUpperCase()}…`);
    try {
      await persist();
      if (fmt === 'xlsx') { download(exportWorkbook(p), `${p.info.projectNo || 'CUPS'}_inspection_data.xlsx`); return; }
      const model = await buildReport(p, type);
      if (model.draft) {
        const why = type === 'FR' && model.qc.issues.some((i) => i.check === 'approval' && i.level === 'error') ? 'final data is not verified/approved' : `${model.qc.errors} QC error(s) remain`;
        if (!window.confirm(`This report cannot be issued yet: ${why}.\n\nExport a DRAFT copy (watermarked "DRAFT") for internal review?`)) return;
      }
      const blob = fmt === 'pdf' ? await renderPdf(model) : await renderDocx(model);
      const name = `${model.fileBase}${model.draft ? '_DRAFT' : ''}.${fmt}`;
      download(blob, name);
      const blobId = uid('blob');
      await putBlob(blobId, blob);
      update((d) => {
        d.generated.unshift({ id: uid('gen'), type, format: fmt, fileName: name, at: new Date().toISOString(), blobId, draft: model.draft, revision: (type === 'FR' ? d.info.fr : d.info.pr).revision });
        // keep the 20 most recent generated files
        const drop = d.generated.splice(20);
        drop.forEach((g) => deleteBlob(g.blobId));
        if (!model.draft && d.status === 'Draft') d.status = 'Pending Review';
      });
      toast(`${name} generated${model.draft ? ' (DRAFT)' : ''}`);
    } catch (e) { console.error(e); toast(`Export failed: ${e.message}`, 'error'); } finally { setBusy(''); }
  }

  const sections = type === 'FR' ? FR_SECTIONS : PR_SECTIONS;
  const hidden = new Set(p.sections[type === 'FR' ? 'fr' : 'pr'].hidden);
  const toggle = (k) => update((d) => { const s = d.sections[type === 'FR' ? 'fr' : 'pr']; s.hidden = s.hidden.includes(k) ? s.hidden.filter((x) => x !== k) : [...s.hidden, k]; });
  const tx = type === 'FR' ? p.text.fr : p.text.pr;
  const setTx = (k) => (v) => update((d) => { d.text[type === 'FR' ? 'fr' : 'pr'][k] = v; });
  const reset = (k) => update((d) => { d.text[type === 'FR' ? 'fr' : 'pr'][k] = structuredClone((type === 'FR' ? DEFAULT_FR_TEXT : DEFAULT_PR_TEXT)[k]); });
  const ds = type === 'FR' ? 'final' : 'prelim';

  // Insert a {{field}} at the cursor of a text box; the box below it always shows the printed wording.
  const insertToken = (k, tok) => {
    const el = document.getElementById(`tb-${type}-${k}`);
    const v = tx[k] || '';
    const at = el && typeof el.selectionStart === 'number' ? el.selectionStart : v.length;
    setTx(k)(v.slice(0, at) + tok + v.slice(el && typeof el.selectionEnd === 'number' ? el.selectionEnd : at));
  };
  const textBlock = ({ k, label, rows = 4 }) => (
    <div className="tb" key={k}>
      <div className="row between"><span className="field-label">{label}</span>
        <span className="row gap">
          <select className="tok-ins" value="" title="Insert a field that fills in automatically from the project" onChange={(e) => e.target.value && insertToken(k, e.target.value)}>
            <option value="">+ Insert field</option>
            {Object.entries(TOKENS).map(([t, d]) => <option key={t} value={t}>{d}</option>)}
          </select>
          <button className="btn tiny ghost" onClick={() => reset(k)}>Reset</button>
        </span>
      </div>
      <Area id={`tb-${type}-${k}`} rows={rows} value={tx[k]} onChange={setTx(k)} />
      {/\{\{/.test(tx[k] || '') && <div className="resolved"><span className="resolved-l">Prints as</span>{resolveTokens(tx[k], p, ds)}</div>}
    </div>
  );

  return (
    <div className="page full">
      <div className="page-head">
        <div><h1>Report Preview & Export</h1><p className="muted">Edit text and sections on the left; the preview on the right is the exact PDF that will be exported. Tables come from the Results Table, images from Photos & CUPS Scans.</p></div>
        <div className="rt-switch" role="tablist">
          {[['PR', 'Preliminary Report', 'PR'], ['FR', 'Final Report', 'FR']].map(([k, l, code]) => (
            <button key={k} role="tab" aria-selected={type === k} className={`rt-opt ${k.toLowerCase()} ${type === k ? 'on' : ''}`} onClick={() => { if (k === 'FR' && !p.finalCreated) { update((d) => createFinalFromPrelim(d)); toast('Final dataset created from the project data and ISONIC results'); } setType(k); }}>
              <span className="rt-code">{code}</span>
              <span className="rt-txt"><b>{l}</b><small>{reportNoOf(p, k) || 'Enter the project no.'}</small></span>
              {type === k && <span className="rt-tick">✓</span>}
            </button>
          ))}
        </div>
      </div>
      <div className="export-bar">
        <button className="btn primary" disabled={!!busy} onClick={() => exportAs('pdf')}>⬇ {type} – PDF</button>
        {/* Word export removed from the studio - PDF only (user 2026-12-17) */}
        <button className="btn" disabled={!!busy} onClick={() => exportAs('xlsx')}>⬇ Inspection data – Excel</button>
        <span className="sep" />
        {meta && (meta.draft ? <Badge kind="red">DRAFT – {meta.errors} QC error(s){type === 'FR' ? ' / approval pending' : ''}</Badge> : meta.warnings ? <Badge kind="amber">{meta.warnings} QC warning(s) to check before issuing</Badge> : <Badge kind="green">Ready to issue</Badge>)}
        {meta && <button className="btn small ghost" onClick={() => setView('qc')}>QC details →</button>}
        <span className="grow" />
        {busy && <span className="busy">{busy}</span>}
      </div>
      <div className="studio">
        <div className="studio-edit">
          <Card title="Report style">
            <div className="seg">
              {[['modern', 'Modern (client-friendly)'], ['classic', 'Classic (Velosi standard)']].map(([k, l]) => (
                <button key={k} className={`btn small ${(p.options.template || 'modern') === k ? 'primary' : 'ghost'}`} onClick={() => update((d) => { d.options.template = k; })}>{l}</button>
              ))}
            </div>
            {/* cover style choices removed - one fixed formal cover (user 2026-12-17) */}
            <p className="muted small">Modern adds a results dashboard, a plain-language legend and one summary sheet per pipe support. Classic matches the original layout.</p>
          </Card>
          <Card title="Sections">
            {sections.map((s) => <label key={s.key} className="chk"><input type="checkbox" checked={!hidden.has(s.key)} onChange={() => toggle(s.key)} /> {s.label}</label>)}
            {type === 'FR' && (
              <>
                <label className="chk"><input type="checkbox" checked={!!p.options.frRestrictedLast} onChange={(e) => update((d) => { d.options.frRestrictedLast = e.target.checked; })} /> List restricted-access supports last</label>
                <label className="chk"><input type="checkbox" checked={p.options.frScanOnOwnPage !== false} onChange={(e) => update((d) => { d.options.frScanOnOwnPage = e.target.checked; })} /> CUPS scan on its own page</label>
              </>
            )}
          </Card>
          {type === 'PR' ? (
            <Card title="Preliminary report text">
              {textBlock({ k: "headerTitle", label: "Page header title", rows: 1 })}
              {textBlock({ k: "summary", label: "Preliminary inspection summary (shown when the section is ticked)", rows: 5 })}
              <p className="muted small">Legend colours and ranges come from the acceptance criteria in Project Information.</p>
            </Card>
          ) : (
            <>
              <Card title="Revision status / summary of changes"><GridEditor value={[['Revision', 'Revised Paragraphs', 'Revision Description', 'Reason for Revision'], ...(tx.revisions || [])]} onChange={(g) => setTx('revisions')(g.slice(1))} /></Card>
              <Card title="1.0 – 4.0 Text">
                {textBlock({ k: "exec", label: "1.0 Executive Summary", rows: 6 })}
                {textBlock({ k: "intro", label: "2.0 Introduction (blank line = new paragraph)", rows: 6 })}
                {textBlock({ k: "objective", label: "3.0 Objective", rows: 3 })}
                <div className="field-label">4.0 Scope of Work</div>
                <ListEditor value={tx.scope} onChange={setTx('scope')} />
              </Card>
              <Card title="5.0 Conclusion and Recommendation">
                {textBlock({ k: "conclusionIntro", label: "Introductory sentence", rows: 2 })}
                <div className="field-label">Conclusions / recommendations</div>
                <ListEditor value={tx.conclusion} onChange={(v) => setTx('conclusion')(v)} rows={3} />
                {tx.conclusion?.some((c) => /\{\{/.test(c)) && <div className="resolved">{tx.conclusion.map((c) => resolveTokens(c, p, ds)).join('\n• ')}</div>}
              </Card>
              <Card title="6.0 Equipment & Acceptance Criteria">
                <div className="field-label">Equipment</div><GridEditor value={tx.equipment} onChange={setTx('equipment')} headerRow={false} />
                <div className="field-label">Piping calibration block</div><GridEditor value={tx.calibration} onChange={setTx('calibration')} />
                <div className="field-label">Probe type / reference dB</div><GridEditor value={tx.probeRef} onChange={setTx('probeRef')} />
                <div className="field-label">Acceptance criteria paragraphs</div><ListEditor value={tx.acceptance} onChange={setTx('acceptance')} rows={3} />
                <p className="muted small">The classification bullet list is generated from the acceptance criteria bands.</p>
              </Card>
              {(p.options?.template || 'modern') === 'modern' && (
                <Card title="Modern template: document control & appendices">
                  <p className="muted small">Blank cells print as "Pending Verification". Placeholders such as {'{{client}}'} are allowed.</p>
                  <div className="field-label">Appendix B - Personnel qualifications (empty = report signers listed)</div><GridEditor value={tx.personnel || DEFAULT_FR_TEXT.personnel} onChange={setTx('personnel')} />
                  <div className="field-label">Appendix C - Calibration and reference records</div><GridEditor value={tx.calRecords || DEFAULT_FR_TEXT.calRecords} onChange={setTx('calRecords')} />
                </Card>
              )}
              <Card title="7.0 Inspection Summary">{textBlock({ k: "summaryTitle", label: "Table title", rows: 1 })}</Card>
            </>
          )}
          <Card title="Auto-filled fields">
            <p className="muted small">Text in {'{{ }}'} is replaced from the project data when the report is made. Use "+ Insert field" above a text box to add one.</p>
            <div className="tokens">{Object.entries(TOKENS).map(([t, d]) => <div key={t}><code>{t}</code> {d}</div>)}</div>
          </Card>
          <Card title={`Generated files (${p.generated.length})`}>
            {!p.generated.length ? <div className="muted small">None yet.</div> : (
              <table className="tbl compact">
                <tbody>{p.generated.map((g) => (
                  <tr key={g.id}><td>{g.fileName}{g.draft && <> <Badge kind="red">draft</Badge></>}</td><td className="small">{new Date(g.at).toLocaleString()}</td>
                    <td><button className="btn tiny" onClick={async () => { const b = await getBlob(g.blobId); if (b) download(b, g.fileName); else toast('File no longer stored', 'error'); }}>Download</button></td></tr>
                ))}</tbody>
              </table>
            )}
          </Card>
        </div>
        <div className="studio-preview">
          <div className="pv-bar">
            <button className="btn small" onClick={refresh} disabled={!!busy}>↻ Refresh preview</button>
            <label className="chk"><input type="checkbox" checked={auto} onChange={(e) => setAuto(e.target.checked)} /> Auto-refresh</label>
            <span className="muted small">{pages ? `${pages} page(s)` : ''} {stale && pages ? '· outdated' : ''}</span>
            <span className="grow" />
            <button className="btn tiny" onClick={() => setZoom(Math.max(0.5, zoom - 0.15))}>−</button>
            <span className="small">{Math.round(zoom * 100)}%</span>
            <button className="btn tiny" onClick={() => setZoom(Math.min(2, zoom + 0.15))}>+</button>
          </div>
          <div className="pv-scroll"><div ref={host} className="pv-host" /></div>
        </div>
      </div>
    </div>
  );
}
