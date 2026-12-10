import React, { useRef, useState } from 'react';
import { Card, DropZone, Select, Badge, Field, Text } from './ui.jsx';
import { fileKind, readSpreadsheet, readPdf, readDocx, detectMetadata, detectHeaderRow, autoMapping, guessTarget, rowsFromTable, IMPORT_FIELDS, renderPdfPage } from '../lib/importers.js';
import { applyImport, normaliseImportedValues, uid, catLabel } from '../lib/model.js';
import { putBlob, getBlob, deleteBlob } from '../lib/db.js';
import { sha256, inferCategory, inferPoint, imageSize, parseIsonicName } from '../lib/images.js';
import { normPoint } from '../lib/calc.js';
import { download } from '../lib/xlsxExport.js';

export default function UploadCentre({ project: p, update, toast, setView }) {
  const [queue, setQueue] = useState([]);
  const [imageMode, setImageMode] = useState('auto');
  const seen = useRef(new Map()); // hashes added during this session (the project state may lag behind)
  const setItem = (id, patch) => setQueue((q) => q.map((x) => (x.id === id ? { ...x, ...patch } : x)));

  const addImage = async (file, item, pOverride) => {
    const hash = await sha256(file);
    const proj = pOverride || p;
    const dup = proj.photos.find((x) => x.hash === hash) || (seen.current.has(hash) ? { fileName: seen.current.get(hash) } : null);
    if (dup) { setItem(item.id, { status: 'duplicate', note: `Identical image already in library as "${dup.fileName}" - not added again` }); return null; }
    seen.current.set(hash, file.name);
    const blobId = uid('blob');
    await putBlob(blobId, file);
    const { width, height } = await imageSize(file).catch(() => ({ width: 0, height: 0 }));
    const cat = inferCategory(file.name);
    const kind = imageMode === 'scan' ? 'scan' : imageMode === 'photo' ? 'photo' : cat === 'scan' ? 'scan' : 'photo';
    const pt = inferPoint(file.name, proj.points);
    const photo = {
      id: uid('ph'), blobId, hash, fileName: file.name, kind, width, height,
      pointId: pt ? pt.id : null, category: kind === 'scan' ? 'scan' : cat && cat !== 'scan' ? cat : pt ? 'general' : '',
      caption: '', order: Date.now(), annotations: [], direction: parseIsonicName(file.name).direction, assignSource: pt ? 'filename' : '', confirmed: false, uploadedAt: new Date().toISOString(),
    };
    photo.caption = photo.category ? catLabel(photo.category) : '';
    update((d) => { d.photos.push(photo); });
    setItem(item.id, { status: 'done', note: pt ? `Added as ${kind}; suggested: ${pt.lineNo} / ${pt.point} · ${catLabel(photo.category)} (confirm in Photos)` : `Added as ${kind} - unassigned (assign in Photos & Scans)` });
    return photo;
  };

  const onFiles = async (files) => {
    const items = files.map((f) => ({ id: uid('q'), file: f, kind: fileKind(f.name), status: 'processing' }));
    setQueue((q) => [...items, ...q]);
    for (const it of items) {
      try {
        if (it.kind === 'image') { await addImage(it.file, it); continue; }
        const blobId = uid('blob');
        await putBlob(blobId, it.file);
        const rec = { id: uid('file'), blobId, name: it.file.name, kind: it.kind, size: it.file.size, uploadedAt: new Date().toISOString(), notes: '' };
        let result = null;
        if (it.kind === 'spreadsheet') result = await readSpreadsheet(it.file);
        else if (it.kind === 'pdf') result = await readPdf(it.file);
        else if (it.kind === 'docx') result = await readDocx(it.file);
        if (result) {
          result.meta = detectMetadata(result.text);
          rec.extracted = { tables: result.tables.length, meta: result.meta, chars: (result.text || '').length };
        }
        update((d) => { d.files.push(rec); });
        setItem(it.id, { status: result ? 'review' : 'done', result, fileId: rec.id, note: result ? '' : 'Stored as supporting document (no automatic extraction for this file type)' });
      } catch (e) {
        console.error(e);
        setItem(it.id, { status: 'error', note: `Could not read file: ${e.message}` });
      }
    }
  };

  return (
    <div className="page">
      <div className="page-head">
        <div><h1>Data Upload Centre</h1><p className="muted">Drop inspection spreadsheets, PDF/Word reports, photographs and CUPS scan images together. Extracted data is shown for verification - nothing enters the report until you import it.</p></div>
        <Field label="Uploaded images are">
          <Select value={imageMode} onChange={setImageMode} options={[{ value: 'auto', label: 'Auto-detect (file name)' }, { value: 'photo', label: 'Inspection photographs' }, { value: 'scan', label: 'CUPS scan images' }]} />
        </Field>
      </div>
      <DropZone onFiles={onFiles} accept=".xlsx,.xls,.xlsm,.csv,.pdf,.docx,.jpg,.jpeg,.png,.bmp,.gif,.webp,*/*">
        <div className="dz-icon">⇪</div>
        <div><b>Drop files here</b> or click to browse - multiple files at once</div>
        <div className="muted small">Excel (.xlsx/.xls) · CSV · PDF · Word (.docx) · JPG/PNG photographs · CUPS scan images · other supporting documents</div>
        <div className="muted small">Tip: name photos like <code>300-PL-04515_PS1_general.jpg</code> / <code>..._bottom</code> / <code>..._access</code> / <code>..._scan.png</code> for automatic suggestions. ISONIC screenshots named like <code>L2950.ps1.upstream.png</code> go straight to the scan slot of that pipe support, sorted Upstream then Downstream.</div>
      </DropZone>

      {queue.map((it) => (
        <QueueItem key={it.id} it={it} p={p} update={update} toast={toast} setView={setView} addImage={addImage} />
      ))}

      <Card title={`Supporting documents (${p.files.length})`}>
        {!p.files.length ? <div className="empty">No documents uploaded yet.</div> : (
          <table className="tbl">
            <thead><tr><th>File</th><th>Type</th><th>Size</th><th>Extracted</th><th>Uploaded</th><th /></tr></thead>
            <tbody>
              {p.files.map((f) => (
                <tr key={f.id}>
                  <td>{f.name}</td><td><Badge>{f.kind}</Badge></td><td className="small">{(f.size / 1024).toFixed(0)} KB</td>
                  <td className="small">{f.extracted ? `${f.extracted.tables} table(s), ${Object.keys(f.extracted.meta || {}).length} field(s)` : '—'}{f.imported ? <div className="muted">{f.imported}</div> : null}</td>
                  <td className="small">{new Date(f.uploadedAt).toLocaleString()}</td>
                  <td className="nowrap">
                    <button className="btn small" onClick={async () => { const b = await getBlob(f.blobId); if (b) download(b, f.name); }}>Download</button>{' '}
                    <button className="btn small" onClick={async () => { const b = await getBlob(f.blobId); if (b) onFiles([new File([b], f.name)]); }}>Re-extract</button>{' '}
                    <button className="btn small danger" onClick={async () => { if (!window.confirm(`Remove ${f.name}?`)) return; await deleteBlob(f.blobId); update((d) => { d.files = d.files.filter((x) => x.id !== f.id); }); }}>Remove</button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Card>
    </div>
  );
}

function QueueItem({ it, p, update, toast, setView, addImage }) {
  const icon = { spreadsheet: '▦', pdf: '▤', docx: '▤', image: '▣', other: '▢' }[it.kind];
  const st = { processing: ['blue', 'Processing…'], review: ['amber', 'Verify extracted data'], done: ['green', 'Done'], duplicate: ['amber', 'Duplicate skipped'], error: ['red', 'Error'] }[it.status];
  return (
    <Card className="queue-item" title={<span><span className="qi-icon">{icon}</span> {it.file.name}</span>} actions={<Badge kind={st[0]}>{st[1]}</Badge>}>
      {it.note && <div className="small">{it.note}</div>}
      {it.status === 'review' && it.result && <ReviewPanel it={it} p={p} update={update} toast={toast} setView={setView} addImage={addImage} />}
    </Card>
  );
}

const META_LABELS = { prReportNo: ['PR report no.', (d, v) => { d.info.pr.reportNo = v; }, (p) => p.info.pr.reportNo], frReportNo: ['FR report no.', (d, v) => { d.info.fr.reportNo = v; }, (p) => p.info.fr.reportNo], projectNo: ['Project no.', (d, v) => { d.info.projectNo = v; }, (p) => p.info.projectNo], clientName: ['Client', (d, v) => { d.info.clientName = v; }, (p) => p.info.clientName], platform: ['Platform', (d, v) => { d.info.platform = v; }, (p) => p.info.platform], startDate: ['Start date', (d, v) => { d.info.startDate = v; }, (p) => p.info.startDate], endDate: ['End date', (d, v) => { d.info.endDate = v; }, (p) => p.info.endDate], mobilisationDate: ['Mobilisation date', (d, v) => { d.info.mobilisationDate = v; }, (p) => p.info.mobilisationDate], location: ['Location', (d, v) => { d.info.location = v; }, (p) => p.info.location], preparedBy: ['Prepared by', (d, v) => { d.info[d.activeType === 'FR' ? 'fr' : 'pr'].prepared.name = v; }, (p) => p.info[p.activeType === 'FR' ? 'fr' : 'pr'].prepared.name], reviewedBy: ['Reviewed by', (d, v) => { d.info[d.activeType === 'FR' ? 'fr' : 'pr'].reviewed.name = v; }, (p) => p.info[p.activeType === 'FR' ? 'fr' : 'pr'].reviewed.name] };

function ReviewPanel({ it, p, update, toast, setView, addImage }) {
  const r = it.result;
  const [ti, setTi] = useState(() => { let best = 0, hits = -1; r.tables.forEach((t, i) => { const h = detectHeaderRow(t.aoa).hits; if (h > hits) { hits = h; best = i; } }); return best; });
  const table = r.tables[ti];
  const [headerRow, setHeaderRow] = useState(() => (table ? detectHeaderRow(table.aoa).row : 0));
  const [mapping, setMapping] = useState(() => (table ? autoMapping(table.aoa[detectHeaderRow(table.aoa).row] || []) : []));
  const [target, setTarget] = useState(() => guessTarget(mapping));
  const [mode, setMode] = useState('merge');
  const [metaSel, setMetaSel] = useState(() => Object.fromEntries(Object.keys(r.meta || {}).map((k) => [k, !META_LABELS[k]?.[2](p)])));
  const [showText, setShowText] = useState(false);
  const [pageNo, setPageNo] = useState(1);
  const [result, setResult] = useState(null);

  const chooseTable = (i) => {
    setTi(i); setSkip(new Set());
    const t = r.tables[i]; const h = detectHeaderRow(t.aoa).row; const m = autoMapping(t.aoa[h] || []);
    setHeaderRow(h); setMapping(m); setTarget(guessTarget(m));
  };
  const chooseHeader = (h) => { setSkip(new Set()); setHeaderRow(h); const m = autoMapping(table.aoa[h] || []); setMapping(m); setTarget(guessTarget(m)); };
  const allRows = table ? rowsFromTable(table.aoa, headerRow, mapping) : [];
  const [skip, setSkip] = useState(() => new Set()); // indexes the user untick (not relevant)
  const rows = allRows.filter((_, i) => !skip.has(i));
  const toggle = (i) => setSkip((s0) => { const n = new Set(s0); if (n.has(i)) n.delete(i); else n.add(i); return n; });
  const headers = table ? table.aoa[headerRow] || [] : [];
  const ncols = table ? Math.max(headers.length, ...table.aoa.slice(headerRow, headerRow + 20).map((x) => x.length)) : 0;
  const hasId = mapping.includes('lineNo') || mapping.includes('point');

  const doImport = () => {
    const rep = applyImport(structuredClone(p), rows, target, mode, it.file.name); // dry run for the summary
    update((d) => {
      applyImport(d, rows, target, mode, it.file.name);
      const f = d.files.find((x) => x.id === it.fileId);
      if (f) f.imported = `${rows.length} row(s) imported to ${target === 'final' ? 'Final' : 'Preliminary'} dataset on ${new Date().toLocaleDateString()}`;
    });
    setResult(rep);
    toast(`Imported: ${rep.added} new, ${rep.updated} updated${rep.conflicts.length ? `, ${rep.conflicts.length} protected value(s) kept` : ''}`);
  };

  const applyMeta = () => {
    const keys = Object.keys(metaSel).filter((k) => metaSel[k] && META_LABELS[k]);
    update((d) => { keys.forEach((k) => META_LABELS[k][1](d, r.meta[k])); });
    toast(`${keys.length} project field(s) updated`);
  };

  const pageAsScan = async () => {
    const blob = await renderPdfPage(r.pdfDoc, pageNo, 2.5);
    const file = new File([blob], `${it.file.name.replace(/\.pdf$/i, '')}_page${pageNo}_scan.png`, { type: 'image/png' });
    await addImage(file, { id: '_' });
    toast(`Page ${pageNo} added to the image library as a CUPS scan - assign it in Photos & Scans`);
  };
  const addDocxImages = async () => {
    let n = 0;
    for (const [i, src] of r.images.entries()) {
      const blob = await (await fetch(src)).blob();
      const ext = blob.type.includes('png') ? 'png' : 'jpg';
      await addImage(new File([blob], `${it.file.name.replace(/\.docx$/i, '')}_image${i + 1}.${ext}`, { type: blob.type }), { id: '_' });
      n++;
    }
    toast(`${n} embedded image(s) added to the library`);
  };

  return (
    <div className="review">
      {Object.keys(r.meta || {}).length > 0 && (
        <div className="review-block">
          <h4>Detected project information</h4>
          <table className="tbl compact">
            <thead><tr><th /><th>Field</th><th>Current value</th><th>Found in file</th></tr></thead>
            <tbody>
              {Object.entries(r.meta).filter(([k]) => META_LABELS[k]).map(([k, v]) => (
                <tr key={k}>
                  <td><input type="checkbox" checked={!!metaSel[k]} onChange={(e) => setMetaSel({ ...metaSel, [k]: e.target.checked })} /></td>
                  <td>{META_LABELS[k][0]}</td><td className="muted">{META_LABELS[k][2](p) || '—'}</td><td><b>{v}</b></td>
                </tr>
              ))}
            </tbody>
          </table>
          <button className="btn small" onClick={applyMeta}>Apply selected to project</button>
        </div>
      )}

      {table ? (
        <div className="review-block">
          <h4>Inspection records found</h4>
          <div className="row gap wrap">
            <Field label="Table"><Select value={ti} onChange={(v) => chooseTable(+v)} options={r.tables.map((t, i) => ({ value: i, label: `${t.name} (${t.aoa.length} rows)` }))} /></Field>
            <Field label="Header row"><Select value={headerRow} onChange={(v) => chooseHeader(+v)} options={table.aoa.slice(0, 30).map((row, i) => ({ value: i, label: `Row ${i + 1}: ${row.filter(Boolean).slice(0, 4).join(' | ').slice(0, 60)}` }))} /></Field>
            <Field label="Import into"><Select value={target} onChange={setTarget} options={[{ value: 'prelim', label: 'Preliminary dataset' }, { value: 'final', label: 'Final dataset' }]} /></Field>
            <Field label="Mode"><Select value={mode} onChange={setMode} options={[{ value: 'merge', label: 'Merge (match Line No. + Point)' }, { value: 'append', label: 'Append all as new records' }]} /></Field>
          </div>
          <div className="scroll-x">
            <table className="tbl compact mapping">
              <thead>
                <tr>{Array.from({ length: ncols }).map((_, c) => (
                  <th key={c}>
                    <div className="muted small">{headers[c] || `Col ${c + 1}`}</div>
                    <Select value={mapping[c] || ''} onChange={(v) => { const m = [...mapping]; m[c] = v; setMapping(m); }} options={IMPORT_FIELDS.map((f) => ({ value: f.key, label: f.label }))} className={mapping[c] ? 'mapped' : ''} />
                  </th>
                ))}</tr>
              </thead>
              <tbody>
                {table.aoa.slice(headerRow + 1, headerRow + 9).map((row, i) => (
                  <tr key={i}>{Array.from({ length: ncols }).map((_, c) => <td key={c} className={mapping[c] ? '' : 'muted'}>{row[c]}</td>)}</tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="row between mt">
            <h4 style={{ margin: 0 }}>Interpreted records - {rows.length} of {allRows.length} selected. Untick rows that are not relevant.</h4>
            <div className="row gap"><button className="btn tiny" onClick={() => setSkip(new Set())}>Select all</button><button className="btn tiny" onClick={() => setSkip(new Set(allRows.map((_, i) => i)))}>Select none</button></div>
          </div>
          <div className="scroll-x scroll-y">
            <table className="tbl compact">
              <thead><tr><th /><th>Line No.</th><th>Point</th><th>Size</th><th>Deck</th>{target === 'prelim' ? <><th>Measured</th><th>Probe</th></> : <><th>Nominal</th><th>Remaining</th></>}<th>Surface</th><th>Wall loss %</th><th>Result text</th><th>Class (source)</th><th>Status</th><th>Remarks</th></tr></thead>
              <tbody>
                {allRows.map((x, i) => {
                  const v = normaliseImportedValues(x, target);
                  return (
                    <tr key={i} className={skip.has(i) ? 'row-skipped' : ''}>
                      <td><input type="checkbox" checked={!skip.has(i)} onChange={() => toggle(i)} title="Import this row" /></td>
                      <td>{x.lineNo || <span className="err-text">missing</span>}</td><td>{x.point ? normPoint(x.point) : <span className="err-text">missing</span>}</td><td>{x.pipeSize}</td><td>{x.deck}</td>
                      {target === 'prelim' ? <><td>{v.measuredThk}</td><td>{v.probe}</td></> : <><td>{v.nominalWT}</td><td>{v.remainingWT}</td></>}
                      <td>{v.surface}</td><td>{v.wallLoss}</td><td className="small">{v.resultText}</td><td>{v.classReported}</td><td>{v.status}</td><td className="small">{v.remarks}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          {!hasId && <div className="notice warn">Map at least "Line No." and "Inspection Point" columns to import.</div>}
          <div className="row gap mt">
            <button className="btn primary" disabled={!hasId || !rows.length} onClick={doImport}>Import {rows.length} record(s) into {target === 'final' ? 'Final' : 'Preliminary'} dataset</button>
            {result && <button className="btn" onClick={() => setView('data')}>Open Inspection Data →</button>}
          </div>
          {result && (
            <div className="notice ok mt">
              Imported: {result.added} new record(s), {result.updated} updated, {result.skipped} skipped. Imported records are marked <b>unverified</b> until you verify them.
              {result.conflicts.length > 0 && <ul>{result.conflicts.map((c, i) => <li key={i}>{c}</li>)}</ul>}
            </div>
          )}
        </div>
      ) : (
        <div className="notice">No inspection table could be recognised in this file. The text is available below; enter data manually in Inspection Data if needed.</div>
      )}

      {r.kind === 'pdf' && (
        <div className="review-block row gap">
          <Field label="Use PDF page as CUPS scan image"><Text type="number" min={1} max={r.pages} value={pageNo} onChange={(v) => setPageNo(Math.max(1, Math.min(r.pages, +v || 1)))} /></Field>
          <button className="btn small" onClick={pageAsScan}>Render page {pageNo} → image library</button>
          <span className="muted small">Useful when scan results are delivered as PDF printouts.</span>
        </div>
      )}
      {r.kind === 'docx' && r.images?.length > 0 && (
        <div className="review-block row gap"><span>{r.images.length} embedded image(s) found.</span><button className="btn small" onClick={addDocxImages}>Add to image library</button></div>
      )}
      <div className="review-block">
        <button className="btn small ghost" onClick={() => setShowText(!showText)}>{showText ? '▾ Hide' : '▸ Show'} extracted text ({(r.text || '').length} characters)</button>
        {showText && <pre className="extracted">{r.text}</pre>}
      </div>
    </div>
  );
}
