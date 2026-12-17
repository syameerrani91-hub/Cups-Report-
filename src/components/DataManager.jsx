import React, { useEffect, useState } from 'react';
import { Card, Badge, Text, WrapText } from './ui.jsx';
import { addPoint, recordClass, isNDD, NDD, STATUSES, SURFACES, REMARK_OPTIONS, deckCase, emptyFinal, emptyPrelim, createFinalFromPrelim } from '../lib/model.js';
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

  const remarkOpts = [...new Set([...REMARK_OPTIONS, ...Object.values(p.prelim || {}), ...Object.values(p.final || {})].map((x) => (typeof x === 'string' ? x : x && x.remarks) || '').map((x) => x.trim()).filter(Boolean))];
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
          {/* Remarks: pick a standard remark or type a new one; remarks already used in this project are offered too */}
          <table className="tbl data fit flat">
            <colgroup>
              <col style={{ width: 26 }} /><col style={{ width: 34 }} /><col className="c-line" /><col style={{ width: 46 }} /><col style={{ width: 46 }} />
              <col style={{ width: 138 }} /><col style={{ width: 58 }} /><col style={{ width: 66 }} /><col style={{ width: 50 }} /><col style={{ width: 98 }} />
              <col className="c-text" /><col className="c-text" /><col style={{ width: 108 }} /><col style={{ width: 58 }} /><col style={{ width: 24 }} />
            </colgroup>
            <thead>
              <tr>
                <th><input type="checkbox" title="Select all shown" checked={vis.length > 0 && vis.every((x) => picked.has(x.id))} onChange={(e) => setPicked(e.target.checked ? new Set(vis.map((x) => x.id)) : new Set())} /></th>
                <th>No.</th><th>Line No.</th><th className="center">PS</th><th className="center">Size</th><th>Location</th>
                <th className="center">Nominal<span className="unit">(mm)</span></th>
                <th className="center">Remaining<span className="unit">(mm)</span></th>
                <th className="center" title="Wall loss">WL<span className="unit">(%)</span></th>
                <th>Classification</th><th>Result</th><th>Remarks</th><th>Surface</th>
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
                const calc = calcWallLoss(r);
                const calcMismatch = calc.value !== null && wl !== null && Math.abs(calc.value - wl) > (p.criteria.calcTolerance ?? 2);
                const restricted = r.status !== 'Completed';
                return (
                  <tr key={pt.id} className={`${restricted ? 'row-restricted' : ''} ${r.verified ? '' : 'row-unverified'} ${picked.has(pt.id) ? 'row-picked' : ''}`}>
                    <td><input type="checkbox" checked={picked.has(pt.id)} onChange={() => pick(pt.id)} /></td>
                    <td className="nowrap"><div className="no-cell">{i + 1}
                      <div className="mv"><button className="btn tiny ghost mv-b" title="Move up" aria-label="Move up" onClick={() => move(i, -1)}>▲</button><button className="btn tiny ghost mv-b" title="Move down" aria-label="Move down" onClick={() => move(i, 1)}>▼</button></div></div>
                    </td>
                    <td><WrapText value={pt.lineNo} onChange={(v) => setPt(pt.id, 'lineNo', v)} className={`fw strong ${pt.lineNo ? '' : 'req'}`} placeholder="Line no." /></td>
                    <td><Text value={pt.point} onChange={(v) => setPt(pt.id, 'point', v)} className={`fw num ${pt.point ? '' : 'req'}`} placeholder="PS" /></td>
                    <td><Text value={pt.pipeSize} onChange={(v) => setPt(pt.id, 'pipeSize', v)} className="fw num" placeholder="—" /></td>
                    <td><DeckSelect value={pt.deck} onChange={(v) => setPt(pt.id, 'deck', v)} extra={p.points.map((x) => x.deck)} /></td>
                    <td><Text value={r.nominalWT} onChange={(v) => setRec(pt.id, 'nominalWT', v)} className={`fw num ${!r.nominalWT && !restricted ? 'req' : ''}`} placeholder="—" /></td>
                    <td><Text value={r.remainingWT} onChange={(v) => setRec(pt.id, 'remainingWT', v)} className="fw num" placeholder={isNDD(r) ? 'N/A' : '—'} /></td>
                    <td>
                      <Text value={r.wallLoss} onChange={(v) => setRec(pt.id, 'wallLoss', v)} className={`fw num strong ${calcMismatch ? 'warn-in' : ''}`} placeholder={isNDD(r) ? 'N/A' : '—'} title={calc.value !== null ? `Worked out from nominal / remaining: ${calc.value.toFixed(1)}%${calcMismatch ? ' - differs from the value entered' : ''}` : ''} />
                    </td>
                    <td><ClassPick r={r} cls={cls} wl={wl} crit={crit} p={p} onChange={(v) => setRec(pt.id, 'classOverride', v)} /></td>
                    <td><WrapText value={r.resultText} onChange={(v) => setRec(pt.id, 'resultText', v)} className="fw" placeholder={restricted ? 'Restricted scan area' : '—'} /></td>
                    <td><RemarkPick value={r.remarks} onChange={(v) => setRec(pt.id, 'remarks', v)} options={remarkOpts} /></td>
                    <td><select className="fw" value={r.surface} onChange={(e) => setRec(pt.id, 'surface', e.target.value)}><option value="">—</option>{[...new Set([...SURFACES, r.surface].filter(Boolean))].map((s) => <option key={s}>{s}</option>)}</select></td>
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
      <p className="muted small">Fields outlined in red are required for the report. Unverified rows (imported, not yet checked) have a yellow edge. Values you type are marked as manual and are never overwritten by later imports. {isFinal && ''}</p>
    </div>
  );
}

// Classification in one control: shows the class (coloured like its band) and lets the operator
// override it. "Auto" = from the acceptance criteria.
function ClassPick({ r, cls, wl, crit, p, onChange }) {
  if (r.status !== 'Completed') return <ClassBadge label={cls.label} p={p} />;
  if (wl === null && !r.classOverride && !isNDD(r)) return <span className="muted">—</span>;
  const ndd = isNDD(r);
  const auto = crit && !crit.ambiguous ? crit.label : '';
  const b = p.criteria.bands.find((x) => x.label === cls.label);
  const style = ndd ? { background: '#EEF0F4', color: '#344054', borderColor: '#0002' } : b ? { background: b.fill, color: b.text, borderColor: '#0002' } : { background: 'var(--red-bg)', color: 'var(--red)', borderColor: '#c6282844' };
  return (
    <select className="fw cls-pick" style={style} value={r.classOverride || ''} onChange={(e) => onChange(e.target.value)}
      title={r.classOverride ? 'Set by hand (flagged in QC if it differs from the criteria)' : cls.reason || crit?.reason || 'From the acceptance criteria'}>
      <option value="">{ndd && !r.classOverride ? 'NDD' : auto || PENDING}</option>
      <option value={NDD}>NDD - No Defect Detected</option>
      {p.criteria.bands.map((x) => <option key={x.label} value={x.label}>{x.label}{x.label === auto ? '' : ' (set)'}</option>)}
    </select>
  );
}

export function ClassBadge({ label, p }) {
  const b = p.criteria.bands.find((x) => x.label === label);
  if (!b) return <Badge kind={label === 'Restricted' ? 'purple' : 'grey'}>{label}</Badge>;
  return <span className="badge" style={{ background: b.fill, color: b.text, border: '1px solid #0002' }}>{label}</span>;
}

// Offshore platform decks (user 2026-12-17: pick the location from a list). "Other…" lets the operator type one.
export const DECKS = ['Helideck', 'Top Deck', 'Upper Deck', 'Main Deck', 'Weather Deck', 'Drilling Deck', 'Wellhead Deck', 'Process Deck', 'Production Deck', 'Utility Deck', 'Mezzanine Deck', 'Middle Deck', 'Lower Deck', 'Cellar Deck', 'Sub-Cellar Deck', 'Sump Deck', 'Spider Deck', 'Sea Deck', 'Boat Landing'];
const deckKey = (v) => String(v || '').trim().toLowerCase();
export function DeckSelect({ value, onChange, extra = [] }) {
  const [typing, setTyping] = useState(false);
  const known = [...DECKS];
  for (const x of extra) if (String(x || '').trim() && !known.some((k) => deckKey(k) === deckKey(x))) known.push(String(x).trim());
  const cur = known.find((k) => deckKey(k) === deckKey(value)) || '';
  if (typing) return <input autoFocus className="fw" defaultValue="" placeholder="Type the deck" onBlur={(e) => { if (e.target.value.trim()) onChange(e.target.value.trim()); setTyping(false); }} onKeyDown={(e) => { if (e.key === 'Enter') e.target.blur(); if (e.key === 'Escape') setTyping(false); }} />;
  return (
    <select className={`fw ${cur ? '' : 'empty-sel'}`} value={cur} onChange={(e) => { if (e.target.value === '__other') setTyping(true); else onChange(e.target.value); }}>
      <option value="">Choose deck…</option>
      {known.map((k) => <option key={k} value={k}>{deckCase(k)}</option>)}
      <option value="__other">Other (type)…</option>
    </select>
  );
}

// Remarks: text that wraps (never cut off) plus a small list button with the standard remarks and those already used.
function RemarkPick({ value, onChange, options }) {
  return (
    <div className="remark-pick">
      <WrapText value={value} onChange={onChange} className="fw" placeholder="—" />
      <select className="rp-list" value="" title="Pick a standard remark" aria-label="Pick a standard remark" onChange={(e) => e.target.value && onChange(e.target.value)}>
        <option value="">Pick a remark…</option>
        {options.map((x) => <option key={x} value={x}>{x}</option>)}
      </select>
    </div>
  );
}
