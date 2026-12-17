import React, { useState } from 'react';
import { Card, Badge, Text } from './ui.jsx';
import { addPoint, recordClass, STATUSES, SURFACES, REMARK_OPTIONS, emptyFinal, emptyPrelim, createFinalFromPrelim } from '../lib/model.js';
import { calcWallLoss, classify, parsePercent, PENDING } from '../lib/calc.js';
import { exportWorkbook, download } from '../lib/xlsxExport.js';

export default function DataManager({ project: p, update, toast, setView }) {
  const [tab, setTab] = useState(p.activeType === 'FR' && p.finalCreated ? 'final' : 'prelim');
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
  const isFinal = tab === 'final';
  const ds = isFinal ? p.final : p.prelim;

  const setPt = (id, k, v) => update((d) => { const pt = d.points.find((x) => x.id === id); pt[k] = v; });
  const setRec = (id, k, v) => update((d) => {
    const store = isFinal ? d.final : d.prelim;
    if (!store[id]) store[id] = isFinal ? emptyFinal() : emptyPrelim();
    const r = store[id];
    r[k] = v;
    if (!r.manual.includes(k)) r.manual.push(k);
    if (k === 'wallLoss' && isFinal) r.wallLossSource = 'manual';
  });
  const move = (i, dir) => update((d) => { const j = i + dir; if (j < 0 || j >= d.points.length) return; [d.points[i], d.points[j]] = [d.points[j], d.points[i]]; });
  const del = (pt) => {
    const nPh = p.photos.filter((x) => x.pointId === pt.id).length;
    if (!window.confirm(`Delete record ${pt.lineNo} / ${pt.point} from BOTH preliminary and final datasets?${nPh ? `\n${nPh} assigned photo(s) will become unassigned.` : ''}`)) return;
    update((d) => { d.points = d.points.filter((x) => x.id !== pt.id); delete d.prelim[pt.id]; delete d.final[pt.id]; d.photos.forEach((x) => { if (x.pointId === pt.id) x.pointId = null; }); });
  };
  const add = () => update((d) => { const last = d.points[d.points.length - 1]; addPoint(d, { lineNo: '', pipeSize: last?.pipeSize || '', deck: last?.deck || '', point: 'PS-1' }); });
  const verifyAll = () => update((d) => { const s = isFinal ? d.final : d.prelim; vis.forEach((pt) => { if (s[pt.id]) s[pt.id].verified = true; }); });

  const vis = p.points.filter((pt) => !q || `${pt.lineNo} ${pt.point} ${pt.deck}`.toLowerCase().includes(q.toLowerCase()));
  const bandOpts = ['', ...p.criteria.bands.map((b) => b.label)];

  return (
    <div className="page wide">
      <div className="page-head">
        <div><h1>Results Table</h1><p className="muted">Filled from ISONIC Interpretation (or an Excel / PDF import). Check each row and tick Verified. Preliminary and final results are kept as separate datasets.</p></div>
        <div className="row gap">
          <button className="btn" onClick={() => setView('isonic')}>← ISONIC Interpretation</button>
          <button className="btn" onClick={() => setView('upload')}>Import Excel / PDF</button>
          <button className="btn" onClick={() => download(exportWorkbook(p), `${p.info.projectNo || 'CUPS'}_inspection_data.xlsx`)}>Export Excel</button>
        </div>
      </div>
      <div className="row gap between">
        <div className="tabs big">
          <button className={!isFinal ? 'on' : ''} onClick={() => setTab('prelim')}>Preliminary dataset</button>
          <button className={isFinal ? 'on' : ''} onClick={() => setTab('final')}>Final dataset {!p.finalCreated && <Badge>not created</Badge>}</button>
        </div>
        <div className="row gap">
          <datalist id="loc-list">{[...new Set(['Top Deck', 'Sea Deck', 'Mezzanine Deck', 'Middle Deck', ...p.points.map((x) => x.deck).filter(Boolean)])].map((x) => <option key={x} value={x} />)}</datalist>
          <input className="search" placeholder="Filter by line / point / location" value={q} onChange={(e) => setQ(e.target.value)} />
          <button className="btn" onClick={verifyAll} disabled={isFinal && !p.finalCreated}>Mark visible as verified</button>
          <button className="btn primary" onClick={add}>+ Add inspection point</button>
        </div>
      </div>

      {isFinal && !p.finalCreated ? (
        <Card>
          <div className="empty">
            The final dataset has not been created yet. It is created from the preliminary project data (identification, photos, project information) with <b>empty</b> final results.
            <div className="mt"><button className="btn primary" onClick={() => { update((d) => createFinalFromPrelim(d)); toast('Final dataset created - enter nominal and remaining wall thickness'); }}>Create final dataset from preliminary</button></div>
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
          <table className="tbl data">
            <thead>
              <tr>
                <th className="stk stk-1"><input type="checkbox" title="Select all shown" checked={vis.length > 0 && vis.every((x) => picked.has(x.id))} onChange={(e) => setPicked(e.target.checked ? new Set(vis.map((x) => x.id)) : new Set())} /></th><th className="stk stk-2">No.</th><th className="stk stk-3">Line No.</th><th>Size</th><th>Location</th><th>PS</th><th>Status</th>
                {isFinal ? <><th>Nominal WT (mm)</th><th>Reference basis</th><th>Calculated WL</th></> : <><th title="Measured thickness (mm)">Thk (mm)</th><th>Probe Used</th></>}
                <th>WL (%)</th><th>Classification</th><th>Result text (if no %)</th><th>Surface</th><th>Remarks</th><th>Verified</th><th />
              </tr>
            </thead>
            <tbody>
              {vis.map((pt) => {
                const i = p.points.indexOf(pt);
                const r = ds[pt.id] || (isFinal ? emptyFinal() : emptyPrelim());
                const cls = recordClass(r, p.criteria);
                const wl = parsePercent(r.wallLoss);
                const crit = wl !== null ? classify(wl, p.criteria) : null;
                const calc = isFinal ? calcWallLoss(r) : null;
                const calcMismatch = calc && calc.value !== null && wl !== null && Math.abs(calc.value - wl) > (p.criteria.calcTolerance ?? 2);
                const restricted = r.status !== 'Completed';
                return (
                  <tr key={pt.id} className={`${restricted ? 'row-restricted' : ''} ${r.verified ? '' : 'row-unverified'} ${picked.has(pt.id) ? 'row-picked' : ''}`}>
                    <td className="stk stk-1"><input type="checkbox" checked={picked.has(pt.id)} onChange={() => pick(pt.id)} /></td>
                    <td className="nowrap stk stk-2"><div className="no-cell">{i + 1}
                      <div className="mv"><button className="btn tiny ghost mv-b" title="Move up" aria-label="Move up" onClick={() => move(i, -1)}>▲</button><button className="btn tiny ghost mv-b" title="Move down" aria-label="Move down" onClick={() => move(i, 1)}>▼</button></div></div>
                    </td>
                    <td className="stk stk-3"><Text value={pt.lineNo} onChange={(v) => setPt(pt.id, 'lineNo', v)} className={pt.lineNo ? 'w-line' : 'w-line req'} title={pt.lineNo || ''} /></td>
                    <td><Text value={pt.pipeSize} onChange={(v) => setPt(pt.id, 'pipeSize', v)} className="w-xs" /></td>
                    <td><Text value={pt.deck} onChange={(v) => setPt(pt.id, 'deck', v)} className="w-loc" list="loc-list" placeholder="choose or type" title={pt.deck || ''} /></td>
                    <td><Text value={pt.point} onChange={(v) => setPt(pt.id, 'point', v)} className={pt.point ? 'w-xs' : 'w-xs req'} /></td>
                    <td><select className="w-status" value={r.status} onChange={(e) => setRec(pt.id, 'status', e.target.value)}>{STATUSES.map((s) => <option key={s}>{s}</option>)}</select></td>
                    {isFinal ? (
                      <>
                        <td><Text value={r.nominalWT} onChange={(v) => setRec(pt.id, 'nominalWT', v)} className={!r.nominalWT && !restricted ? 'w-s req' : 'w-s'} placeholder="mm" /><div className="muted tiny-t">Remaining:</div><Text value={r.remainingWT} onChange={(v) => setRec(pt.id, 'remainingWT', v)} className={!r.remainingWT && !restricted ? 'w-s req' : 'w-s'} placeholder="mm" /></td>
                        <td>
                          <select value={r.refBasis} onChange={(e) => setRec(pt.id, 'refBasis', e.target.value)}><option value="nominal">Nominal WT</option><option value="verified">Verified reference</option></select>
                          {r.refBasis === 'verified' && <Text value={r.refWT} onChange={(v) => setRec(pt.id, 'refWT', v)} className="w-s" placeholder="ref mm" />}
                        </td>
                        <td className="nowrap">
                          {calc.value !== null ? <b className={calcMismatch || calc.error ? 'err-text' : ''}>{calc.value.toFixed(1)}%</b> : <span className="muted">—</span>}
                          {calc.error && <div className="err-text tiny-t">{calc.error}</div>}
                          {calc.value !== null && !calc.error && wl === null && <div><button className="btn tiny" title="Copy calculated value into Wall Loss - you remain responsible for verifying it" onClick={() => update((d) => { const x = d.final[pt.id]; x.wallLoss = String(+calc.value.toFixed(1)); x.wallLossSource = 'calculated (accepted by user)'; if (!x.manual.includes('wallLoss')) x.manual.push('wallLoss'); })}>Use</button></div>}
                          {calcMismatch && <div className="err-text tiny-t">≠ reported</div>}
                        </td>
                      </>
                    ) : (
                      <>
                        <td><Text value={r.measuredThk} onChange={(v) => setRec(pt.id, 'measuredThk', v)} className={!r.measuredThk && !restricted ? 'w-xs req' : 'w-xs'} placeholder="mm" /></td>
                        <td><Text value={r.probe} onChange={(v) => setRec(pt.id, 'probe', v)} className="w-probe" /></td>
                      </>
                    )}
                    <td><Text value={r.wallLoss} onChange={(v) => setRec(pt.id, 'wallLoss', v)} className="w-xs" placeholder="%" />{isFinal && r.wallLossSource && <div className="muted tiny-t">{r.wallLossSource}</div>}{isFinal && <><div className="muted tiny-t">Previous:</div><Text value={r.prevWallLoss} onChange={(v) => setRec(pt.id, 'prevWallLoss', v)} className="w-s" placeholder="prev %" title="Wall loss from the previous campaign (optional)" /></>}</td>
                    <td className="cls-cell">
                      {cls.label ? <ClassBadge label={cls.label} p={p} /> : wl !== null ? <Badge kind="red" title={cls.reason || crit?.reason}>{PENDING}</Badge> : <span className="muted">—</span>}
                      {!restricted && wl !== null && (
                        <select className="override" value={r.classOverride} title="Manual classification override (flagged in QC if it differs from criteria)" onChange={(e) => setRec(pt.id, 'classOverride', e.target.value)}>
                          {bandOpts.map((b) => <option key={b} value={b}>{b ? `Set: ${b}` : 'Auto (criteria)'}</option>)}
                        </select>
                      )}
                      {r.classReported && cls.label && r.classReported !== cls.label && <div><Badge kind="amber" title="Classification stated in the imported source data">source: {r.classReported}</Badge></div>}
                    </td>
                    <td><Text value={r.resultText} onChange={(v) => setRec(pt.id, 'resultText', v)} className="w-l" placeholder={restricted ? 'e.g. restricted scan area' : 'e.g. No wall degradation'} /></td>
                    <td><select className="w-surf" value={r.surface} onChange={(e) => setRec(pt.id, 'surface', e.target.value)}><option value="" />{[...new Set([...SURFACES, r.surface].filter(Boolean))].map((s) => <option key={s}>{s}</option>)}</select></td>
                    <td><Text value={r.remarks} onChange={(v) => setRec(pt.id, 'remarks', v)} className="w-l" list="remark-options" placeholder="Choose or type" /></td>
                    <td className="center"><input type="checkbox" checked={!!r.verified} onChange={(e) => update((d) => { (isFinal ? d.final : d.prelim)[pt.id].verified = e.target.checked; })} title={r.source} /></td>
                    <td><button className="btn tiny danger" onClick={() => del(pt)}>Delete</button></td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          {!vis.length && <div className="empty">No results yet. Interpret the ISONIC files in step 2, add inspection points manually, or import a spreadsheet.</div>}
        </div>
      )}
      <p className="muted small">Fields outlined in red are required for the report. Unverified rows (imported, not yet checked) have a yellow edge. Line No. stays fixed on the left while you scroll sideways. Values you type are marked as manual and are never overwritten by later imports. {isFinal && 'Calculated wall loss is shown for checking only - it is copied into the report value only when you press "Use".'}</p>
    </div>
  );
}

export function ClassBadge({ label, p }) {
  const b = p.criteria.bands.find((x) => x.label === label);
  if (!b) return <Badge kind={label === 'Restricted' ? 'purple' : 'grey'}>{label}</Badge>;
  return <span className="badge" style={{ background: b.fill, color: b.text, border: '1px solid #0002' }}>{label}</span>;
}
