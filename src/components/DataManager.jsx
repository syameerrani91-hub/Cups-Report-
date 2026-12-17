import React, { useEffect, useState } from 'react';
import { Card, Badge, Text } from './ui.jsx';
import { addPoint, recordClass, STATUSES, SURFACES, REMARK_OPTIONS, emptyFinal, emptyPrelim, createFinalFromPrelim } from '../lib/model.js';
import { calcWallLoss, classify, parsePercent, PENDING } from '../lib/calc.js';
import { exportWorkbook, download } from '../lib/xlsxExport.js';

export default function DataManager({ project: p, update, toast, setView }) {
  const [q, setQ] = useState('');
  const [picked, setPicked] = useState(() => new Set());
  const pick = (id) => setPicked((s0) => { const n = new Set(s0); if (n.has(id)) n.delete(id); else n.add(id); return n; });
  const delPicked = () => {
    const ids = [...picked].filter((id) => p.points.some((x) => x.id === id));
    if (!ids.length) return;
    const nPh = p.photos.filter((x) => ids.includes(x.pointId)).length;
    if (!window.confirm(`Delete ${ids.length} selected record(s) from BOTH preliminary and final datasets?${nPh ? `\n${nPh} assigned photo(s) will become unassigned.` : ''}`)) return;
    update((d) => { d.points = d.points.filter((x) => !ids.includes(x.id)); ids.forEach((id) => { delete d.prelim[id]; delete d.final[id]; }); d.photos.forEach((x) => { if (ids.includes(x.pointId)) x.pointId = null; }); });
    setPicked(new Set()); toast(`${ids.length} record(s) deleted`);
  };
  // One Results Table for both reports (user 2026-12-17): each row edits the preliminary and the
  // final record together, so the PR and the FR always print the same result. Measured thk (PR)
  // and Remaining thk (FR) are the same reading; nominal / basis / previous WL are final-only,
  // probe is preliminary-only.
  useEffect(() => { if (!p.finalCreated) update((d) => createFinalFromPrelim(d)); }, [p.finalCreated]); // eslint-disable-line
  const isFinal = true;
  const view = (id) => {
    const a = p.prelim[id] || emptyPrelim(), b = (p.final && p.final[id]) || emptyFinal();
    const pick2 = (k) => (String(b[k] ?? '').trim() ? b[k] : a[k]);
    return { ...b, status: b.status || a.status, wallLoss: pick2('wallLoss'), resultText: pick2('resultText'), surface: pick2('surface'), remarks: pick2('remarks'), classOverride: pick2('classOverride'), classReported: pick2('classReported'),
      remainingWT: String(b.remainingWT ?? '').trim() ? b.remainingWT : a.measuredThk, probe: a.probe, verified: !!(b.verified && (a.verified || !p.prelim[id])), source: b.source || a.source };
  };
  const SHARED = ['status', 'wallLoss', 'resultText', 'surface', 'remarks', 'classOverride'];

  const setPt = (id, k, v) => update((d) => { const pt = d.points.find((x) => x.id === id); pt[k] = v; });
  const setRec = (id, k, v) => update((d) => {
    if (!d.prelim[id]) d.prelim[id] = emptyPrelim();
    if (!d.final[id]) d.final[id] = emptyFinal();
    const put = (r, key) => { r[key] = v; if (!r.manual.includes(key)) r.manual.push(key); };
    if (SHARED.includes(k)) { put(d.prelim[id], k); put(d.final[id], k); }
    else if (k === 'remainingWT') { put(d.final[id], 'remainingWT'); put(d.prelim[id], 'measuredThk'); }
    else if (k === 'probe') put(d.prelim[id], k);
    else put(d.final[id], k);
    if (k === 'wallLoss') d.final[id].wallLossSource = 'manual';
  });
  const setVerified = (ids, on) => update((d) => ids.forEach((id) => { for (const st of [d.prelim, d.final]) if (st && st[id]) st[id].verified = on; }));
  const move = (i, dir) => update((d) => { const j = i + dir; if (j < 0 || j >= d.points.length) return; [d.points[i], d.points[j]] = [d.points[j], d.points[i]]; });
  const del = (pt) => {
    const nPh = p.photos.filter((x) => x.pointId === pt.id).length;
    if (!window.confirm(`Delete record ${pt.lineNo} / ${pt.point} from BOTH preliminary and final datasets?${nPh ? `\n${nPh} assigned photo(s) will become unassigned.` : ''}`)) return;
    update((d) => { d.points = d.points.filter((x) => x.id !== pt.id); delete d.prelim[pt.id]; delete d.final[pt.id]; d.photos.forEach((x) => { if (x.pointId === pt.id) x.pointId = null; }); });
  };
  const add = () => update((d) => { const last = d.points[d.points.length - 1]; addPoint(d, { lineNo: '', pipeSize: last?.pipeSize || '', deck: last?.deck || '', point: 'PS-1' }); });
  const verifyAll = () => setVerified(vis.map((pt) => pt.id), true);

  const vis = p.points.filter((pt) => !q || `${pt.lineNo} ${pt.point} ${pt.deck}`.toLowerCase().includes(q.toLowerCase()));
  const bandOpts = ['', ...p.criteria.bands.map((b) => b.label)];

  return (
    <div className="page wide">
      <div className="page-head">
        <div><h1>Results Table</h1><p className="muted">Filled from ISONIC Interpretation (or an Excel / PDF import). Check each row and tick Verified. One table for both reports: the Preliminary and the Final Report print from the same rows.</p></div>
        <div className="row gap">
          <button className="btn" onClick={() => setView('isonic')}>← ISONIC Interpretation</button>
          <button className="btn" onClick={() => setView('upload')}>Import Excel / PDF</button>
          <button className="btn" onClick={() => download(exportWorkbook(p), `${p.info.projectNo || 'CUPS'}_inspection_data.xlsx`)}>Export Excel</button>
        </div>
      </div>
      <div className="row gap between">
        <div />
        <div className="row gap">
          <datalist id="loc-list">{[...new Set(['Top Deck', 'Sea Deck', 'Mezzanine Deck', 'Middle Deck', ...p.points.map((x) => x.deck).filter(Boolean)])].map((x) => <option key={x} value={x} />)}</datalist>
          <input className="search" placeholder="Filter by line / point / location" value={q} onChange={(e) => setQ(e.target.value)} />
          <button className="btn" onClick={verifyAll} disabled={!p.finalCreated}>Mark visible as verified</button>
          <button className="btn primary" onClick={add}>+ Add inspection point</button>
        </div>
      </div>

      {!p.finalCreated ? (
        <Card>
          <div className="empty">
            Preparing the results table…
          </div>
        </Card>
      ) : (
        <div className="data-wrap">
          {picked.size > 0 && (
            <div className="bulk-bar">
              <b>{picked.size} selected</b>
              <button className="btn small danger" onClick={delPicked}>Delete selected</button>
              <button className="btn small ghost" onClick={() => setPicked(new Set())}>Clear selection</button>
            </div>
          )}
          {isFinal && (
            <div className="row gap" style={{ margin: '4px 0 8px' }}>
              <span className="small">Previous campaign (optional, for comparison):</span>
              <Text value={p.info.prevCampaign} onChange={(v) => update((d) => { d.info.prevCampaign = v; })} placeholder="e.g. March 2024" className="w-m" />
              <span className="muted small">Enter previous wall loss per row under "Wall Loss". Shown in the report only when filled.</span>
            </div>
          )}
          {/* Remarks: pick a standard remark or type a new one; remarks already used in this project are offered too */}
          <datalist id="remark-options">
            {[...new Set([...REMARK_OPTIONS, ...Object.values(p.prelim || {}), ...Object.values(p.final || {})].map((x) => (typeof x === 'string' ? x : x && x.remarks) || '').map((x) => x.trim()).filter(Boolean))].map((x) => <option key={x} value={x} />)}
          </datalist>
          <table className="tbl data fit">
            <colgroup>
              <col style={{ width: 28 }} /><col style={{ width: 40 }} /><col className="c-pipe" /><col style={{ width: 118 }} />
              <col style={{ width: isFinal ? 114 : 104 }} /><col style={{ width: isFinal ? 92 : 74 }} /><col style={{ width: 150 }} /><col className="c-result" />
              <col style={{ width: 66 }} /><col style={{ width: 30 }} />
            </colgroup>
            <thead>
              <tr>
                <th><input type="checkbox" title="Select all shown" checked={vis.length > 0 && vis.every((x) => picked.has(x.id))} onChange={(e) => setPicked(e.target.checked ? new Set(vis.map((x) => x.id)) : new Set())} /></th>
                <th>No.</th>
                <th>Line No.<small>Size · Location</small></th>
                <th>PS<small>Status · Probe</small></th>
                {isFinal ? <th>Nominal WT<small>Remaining · Basis</small></th> : <th>Thk (mm)<small>Probe used</small></th>}
                <th>WL (%){isFinal && <small>Calc · Previous</small>}</th>
                <th>Classification</th>
                <th>Result text (if no %)<small>Remarks · Surface</small></th>
                <th className="center">Verified</th><th />
              </tr>
            </thead>
            <tbody>
              {vis.map((pt) => {
                const i = p.points.indexOf(pt);
                const r = view(pt.id);
                const cls = recordClass(r, p.criteria);
                const wl = parsePercent(r.wallLoss);
                const crit = wl !== null ? classify(wl, p.criteria) : null;
                const calc = isFinal ? calcWallLoss(r) : null;
                const calcMismatch = calc && calc.value !== null && wl !== null && Math.abs(calc.value - wl) > (p.criteria.calcTolerance ?? 2);
                const restricted = r.status !== 'Completed';
                return (
                  <tr key={pt.id} className={`${restricted ? 'row-restricted' : ''} ${r.verified ? '' : 'row-unverified'} ${picked.has(pt.id) ? 'row-picked' : ''}`}>
                    <td><input type="checkbox" checked={picked.has(pt.id)} onChange={() => pick(pt.id)} /></td>
                    <td className="nowrap"><div className="no-cell">{i + 1}
                      <div className="mv"><button className="btn tiny ghost mv-b" title="Move up" aria-label="Move up" onClick={() => move(i, -1)}>▲</button><button className="btn tiny ghost mv-b" title="Move down" aria-label="Move down" onClick={() => move(i, 1)}>▼</button></div></div>
                    </td>
                    <td>
                      <Text value={pt.lineNo} onChange={(v) => setPt(pt.id, 'lineNo', v)} className={`fw strong ${pt.lineNo ? '' : 'req'}`} title={pt.lineNo || ''} placeholder="Line no." />
                      <div className="sub2"><Text value={pt.pipeSize} onChange={(v) => setPt(pt.id, 'pipeSize', v)} className="sz" placeholder="Size" title="Pipe size" /><Text value={pt.deck} onChange={(v) => setPt(pt.id, 'deck', v)} className="fw" list="loc-list" placeholder="Location" title={pt.deck || 'Location'} /></div>
                    </td>
                    <td>
                      <Text value={pt.point} onChange={(v) => setPt(pt.id, 'point', v)} className={`fw ${pt.point ? '' : 'req'}`} placeholder="PS" />
                      <select className="fw sub" value={r.status} onChange={(e) => setRec(pt.id, 'status', e.target.value)}>{STATUSES.map((s) => <option key={s}>{s}</option>)}</select>
                      <Text value={r.probe} onChange={(v) => setRec(pt.id, 'probe', v)} className="fw sub" placeholder="Probe" title={r.probe ? `Probe: ${r.probe}` : 'Probe used'} />
                    </td>
                    {isFinal ? (
                      <td>
                        <Text value={r.nominalWT} onChange={(v) => setRec(pt.id, 'nominalWT', v)} className={`fw ${!r.nominalWT && !restricted ? 'req' : ''}`} placeholder="Nominal mm" title="Nominal wall thickness (mm) - Final Report" />
                        <Text value={r.remainingWT} onChange={(v) => setRec(pt.id, 'remainingWT', v)} className={`fw sub ${!r.remainingWT && !restricted ? 'req' : ''}`} placeholder="Remaining mm" title="Remaining / measured thickness (mm) - printed as Measured Thk in the PR" />
                        <select className="fw sub" value={r.refBasis} onChange={(e) => setRec(pt.id, 'refBasis', e.target.value)} title="Reference basis for the wall-loss check"><option value="nominal">Nominal WT</option><option value="verified">Verified ref.</option></select>
                        {r.refBasis === 'verified' && <Text value={r.refWT} onChange={(v) => setRec(pt.id, 'refWT', v)} className="fw sub" placeholder="ref mm" />}
                      </td>
                    ) : (
                      <td>
                        <Text value={r.measuredThk} onChange={(v) => setRec(pt.id, 'measuredThk', v)} className={`fw ${!r.measuredThk && !restricted ? 'req' : ''}`} placeholder="mm" title="Measured thickness (mm)" />
                        <Text value={r.probe} onChange={(v) => setRec(pt.id, 'probe', v)} className="fw sub" placeholder="Probe" title={r.probe || 'Probe used'} />
                      </td>
                    )}
                    <td>
                      <Text value={r.wallLoss} onChange={(v) => setRec(pt.id, 'wallLoss', v)} className="fw strong" placeholder="%" title={isFinal && r.wallLossSource ? `Source: ${r.wallLossSource}` : 'Wall loss (%)'} />
                      {isFinal && (
                        <>
                          <div className="calc-l" title="Calculated from nominal and remaining thickness - for checking only">
                            {calc.value !== null ? <b className={calcMismatch || calc.error ? 'err-text' : ''}>{calc.value.toFixed(1)}%</b> : <span className="muted">calc —</span>}
                            {calc.value !== null && !calc.error && wl === null && <button className="btn tiny" title="Copy calculated value into Wall Loss - you remain responsible for verifying it" onClick={() => update((d) => { const x = d.final[pt.id]; x.wallLoss = String(+calc.value.toFixed(1)); x.wallLossSource = 'calculated (accepted by user)'; if (!x.manual.includes('wallLoss')) x.manual.push('wallLoss'); })}>Use</button>}
                          </div>
                          {(calc.error || calcMismatch) && <div className="err-text tiny-t">{calc.error || '≠ reported'}</div>}
                          <Text value={r.prevWallLoss} onChange={(v) => setRec(pt.id, 'prevWallLoss', v)} className="fw sub" placeholder="prev %" title="Wall loss from the previous campaign (optional)" />
                        </>
                      )}
                    </td>
                    <td className="cls-cell">
                      {cls.label ? <ClassBadge label={cls.label} p={p} /> : wl !== null ? <Badge kind="red" title={cls.reason || crit?.reason}>{PENDING}</Badge> : <span className="muted">—</span>}
                      {!restricted && wl !== null && (
                        <select className="override fw" value={r.classOverride} title="Manual classification override (flagged in QC if it differs from criteria)" onChange={(e) => setRec(pt.id, 'classOverride', e.target.value)}>
                          {bandOpts.map((b) => <option key={b} value={b}>{b ? `Set: ${b}` : 'Auto (criteria)'}</option>)}
                        </select>
                      )}
                      {r.classReported && cls.label && r.classReported !== cls.label && <div><Badge kind="amber" title="Classification stated in the imported source data">source: {r.classReported}</Badge></div>}
                    </td>
                    <td>
                      <Text value={r.resultText} onChange={(v) => setRec(pt.id, 'resultText', v)} className="fw" placeholder={restricted ? 'e.g. restricted scan area' : 'e.g. No wall degradation'} title={r.resultText || ''} />
                      <div className="sub2">
                        <Text value={r.remarks} onChange={(v) => setRec(pt.id, 'remarks', v)} className="fw" list="remark-options" placeholder="Remarks" title={r.remarks || 'Remarks'} />
                        <select className="surf" value={r.surface} onChange={(e) => setRec(pt.id, 'surface', e.target.value)} title="Surface condition"><option value="">Surface…</option>{[...new Set([...SURFACES, r.surface].filter(Boolean))].map((s) => <option key={s}>{s}</option>)}</select>
                      </div>
                    </td>
                    <td className="center"><input type="checkbox" checked={!!r.verified} onChange={(e) => setVerified([pt.id], e.target.checked)} title={r.source} /></td>
                    <td><button className="btn tiny ghost danger del-x" title="Delete this row" aria-label="Delete row" onClick={() => del(pt)}>✕</button></td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          {!vis.length && <div className="empty">No results yet. Interpret the ISONIC files in step 2, add inspection points manually, or import a spreadsheet.</div>}
        </div>
      )}
      <p className="muted small">Fields outlined in red are required for the report. Unverified rows (imported, not yet checked) have a yellow edge. Values you type are marked as manual and are never overwritten by later imports. {isFinal && 'Calculated wall loss is shown for checking only - it is copied into the report value only when you press "Use".'}</p>
    </div>
  );
}

export function ClassBadge({ label, p }) {
  const b = p.criteria.bands.find((x) => x.label === label);
  if (!b) return <Badge kind={label === 'Restricted' ? 'purple' : 'grey'}>{label}</Badge>;
  return <span className="badge" style={{ background: b.fill, color: b.text, border: '1px solid #0002' }}>{label}</span>;
}
