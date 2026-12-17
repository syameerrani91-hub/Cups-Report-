import React, { useEffect, useRef, useState } from 'react';
import { Card, Badge, Thumb, FileButton, Modal, useBlobUrl } from './ui.jsx';
import { PHOTO_CATEGORIES, SLOT_CATEGORIES, catLabel, uid } from '../lib/model.js';
import { reportScan } from '../lib/scanDedupe.js';
import { putBlob, deleteBlob, getBlob } from '../lib/db.js';
import { arrange, pathOf, byName } from '../lib/photoArrange.js';
import { sha256, inferPoint, inferCategory, imageSize, drawAnnotations, loadImage, parseIsonicName, DIRECTIONS, dirLabel } from '../lib/images.js';

export default function PhotoManager({ project: p, update, toast }) {
  const [sel, setSel] = useState(p.points[0]?.id || null);
  const [filter, setFilter] = useState('unassigned');
  const [annot, setAnnot] = useState(null);
  const [preview, setPreview] = useState(null);
  const pt = p.points.find((x) => x.id === sel);

  const upload = async (files, kind) => {
    let added = 0, dup = 0;
    const hashes = new Set(p.photos.map((x) => x.hash));
    const newPhotos = [];
    const imgs = files.filter((f) => /^image\//.test(f.type)).sort(byName);
    // site photographs: find the pipe support from folder / file name, then fill its slots in shot order
    const plan = kind === 'photo' ? arrange(imgs.map((f) => ({ path: pathOf(f) })), p.points, p.photos) : null;
    for (const [i, f] of imgs.entries()) {
      const hash = await sha256(f);
      if (hashes.has(hash)) { dup++; continue; }
      hashes.add(hash);
      const blobId = uid('blob'); await putBlob(blobId, f);
      const { width, height } = await imageSize(f).catch(() => ({}));
      const k = kind || (inferCategory(f.name) === 'scan' ? 'scan' : 'photo');
      let pointId, cat, src;
      if (plan) ({ pointId, category: cat, source: src } = plan[i]);
      else { const ip = inferPoint(pathOf(f), p.points); pointId = ip?.id || null; cat = k === 'scan' ? 'scan' : inferCategory(f.name) || (ip ? 'general' : ''); src = ip ? 'filename' : ''; }
      newPhotos.push({ id: uid('ph'), blobId, hash, fileName: f.name, kind: k, width, height, pointId, category: cat, caption: catLabel(cat) || '', order: Date.now() + added, annotations: [], direction: parseIsonicName(f.name).direction, assignSource: src, confirmed: false, uploadedAt: new Date().toISOString() });
      added++;
    }
    update((d) => { d.photos.push(...newPhotos); });
    const placed = newPhotos.filter((x) => x.pointId).length;
    toast(`${added} image(s) added${placed ? `, ${placed} placed on their pipe support (please confirm)` : ''}${added - placed ? `, ${added - placed} in the library to assign` : ''}${dup ? `, ${dup} duplicate(s) skipped` : ''}`);
  };

  // Files dropped (or chosen) straight onto a slot: placed there and confirmed. A single-photo
  // slot (General / Close) keeps only the new photo - the old one goes back to the library.
  const dropFiles = async (files, pointId, cat, multi) => {
    const imgs = [...files].filter((f) => /^image\//.test(f.type)).sort(byName);
    if (!imgs.length) return toast('Only image files can go in a photo slot', 'error');
    const use = multi ? imgs : imgs.slice(0, 1);
    const fresh = []; const reuse = [];
    for (const [i, f] of use.entries()) {
      const hash = await sha256(f);
      const old = p.photos.find((x) => x.hash === hash) || fresh.find((x) => x.hash === hash);
      if (old) { reuse.push(old.id); continue; }
      const blobId = uid('blob'); await putBlob(blobId, f);
      const { width, height } = await imageSize(f).catch(() => ({}));
      fresh.push({ id: uid('ph'), blobId, hash, fileName: f.name, kind: cat === 'scan' ? 'scan' : 'photo', width, height, pointId, category: cat, caption: catLabel(cat), order: Date.now() + i, annotations: [], direction: parseIsonicName(f.name).direction, assignSource: 'manual', confirmed: true, uploadedAt: new Date().toISOString() });
    }
    update((d) => {
      if (!multi) d.photos.forEach((x) => { if (x.pointId === pointId && x.category === cat) { x.pointId = null; x.category = ''; x.confirmed = false; } });
      for (const id of reuse) { const x = d.photos.find((y) => y.id === id); Object.assign(x, { pointId, category: cat, assignSource: 'manual', confirmed: true, order: Date.now() }); if (!x.caption || PHOTO_CATEGORIES.some((c) => c.label === x.caption)) x.caption = catLabel(cat); if (cat === 'scan') x.kind = 'scan'; }
      d.photos.push(...fresh);
    });
    toast(`${catLabel(cat)}: ${use.length} image(s) placed${imgs.length > use.length ? ` (only the first is used here)` : ''}`);
  };

  const assign = (photoId, pointId, category) => update((d) => {
    const ph = d.photos.find((x) => x.id === photoId);
    const oldDefault = !ph.caption || ph.caption === catLabel(ph.category);
    ph.pointId = pointId; ph.category = category;
    if (oldDefault) ph.caption = catLabel(category);
    if (category === 'scan') ph.kind = 'scan';
    ph.assignSource = 'manual'; ph.confirmed = true;
    ph.order = Date.now();
  });
  const patch = (photoId, fn) => update((d) => { fn(d.photos.find((x) => x.id === photoId)); });
  const remove = async (ph) => {
    if (!window.confirm(`Delete image "${ph.fileName}" from the project?`)) return;
    update((d) => { d.photos = d.photos.filter((x) => x.id !== ph.id); });
    await deleteBlob(ph.blobId);
  };
  const replace = async (ph, [f]) => {
    const hash = await sha256(f);
    const other = p.photos.find((x) => x.hash === hash && x.id !== ph.id);
    if (other) return toast(`That image is already used as "${other.fileName}"`, 'error');
    const blobId = uid('blob'); await putBlob(blobId, f);
    const { width, height } = await imageSize(f).catch(() => ({}));
    const old = ph.blobId;
    patch(ph.id, (x) => { Object.assign(x, { blobId, hash, fileName: f.name, width, height, annotations: x.kind === 'scan' ? [] : x.annotations, confirmed: true, assignSource: 'manual' }); });
    await deleteBlob(old);
    toast('Image replaced - assignment and caption kept');
  };
  const autoAssign = () => {
    let n = 0;
    update((d) => {
      for (const ph of d.photos) {
        if (ph.pointId) continue;
        const ip = inferPoint(ph.fileName, d.points);
        if (!ip) continue;
        const cat = ph.kind === 'scan' ? 'scan' : inferCategory(ph.fileName) || 'general';
        Object.assign(ph, { pointId: ip.id, category: cat, caption: ph.caption || catLabel(cat), direction: ph.direction || parseIsonicName(ph.fileName).direction, assignSource: 'filename', confirmed: false });
        n++;
      }
    });
    setTimeout(() => toast(n ? `${n} image(s) assigned from file names - please confirm each one` : 'No unambiguous file-name matches found'), 0);
  };
  const confirmAll = () => update((d) => { d.photos.forEach((x) => { if (x.pointId === sel) x.confirmed = true; }); });

  const lib = p.photos.filter((x) => (filter === 'unassigned' ? !x.pointId : filter === 'scan' ? x.kind === 'scan' : filter === 'unconfirmed' ? x.pointId && !x.confirmed : true));
  const completeness = (id) => {
    const rec = p.final[id] || p.prelim[id];
    const need = PHOTO_CATEGORIES.filter((c) => c.required && !(c.key === 'scan' && rec && rec.status !== 'Completed'));
    const have = need.filter((c) => p.photos.some((x) => x.pointId === id && x.category === c.key)).length;
    return { have, need: need.length };
  };

  return (
    <div className="page wide">
      <div className="page-head">
        <div><h1>Photos & CUPS Scans</h1><p className="muted">Upload a folder per joint (folder named by line no. and PS, e.g. <code>50-PL-04522 PS-1</code>) and the photos are placed automatically: the first one taken goes to General View, the next to Close View. A keyword in the file name (general / close) overrides the order. Extra photos stay in the library. Check and confirm; drag to correct.</p></div>
        <div className="row gap">
          <FileButton multiple accept="image/*" onFiles={(f) => upload(f, 'photo')}>Upload photographs</FileButton>
          <FileButton directory multiple onFiles={(f) => upload(f, 'photo')} className="btn primary">Upload photo folders</FileButton>
          <FileButton multiple accept="image/*" onFiles={(f) => upload(f, 'scan')}>Upload CUPS scans</FileButton>
          <button className="btn" onClick={autoAssign}>Auto-assign from file names</button>
        </div>
      </div>
      <div className="photo-layout">
        <div className="pl-points">
          <h4>Inspection points</h4>
          {p.points.map((x, i) => {
            const c = completeness(x.id);
            const unconf = p.photos.some((ph) => ph.pointId === x.id && !ph.confirmed);
            return (
              <button key={x.id} className={`pt-item ${sel === x.id ? 'on' : ''}`} onClick={() => setSel(x.id)}
                onDragOver={(e) => e.preventDefault()} onDrop={(e) => { const id = e.dataTransfer.getData('photo'); if (id) assign(id, x.id, p.photos.find((y) => y.id === id)?.kind === 'scan' ? 'scan' : 'general'); }}>
                <span>{i + 1}. {x.lineNo || '[no line]'} <b>{x.point}</b></span>
                <span>{unconf && <Badge kind="amber" title="auto-assigned, not confirmed">?</Badge>} <Badge kind={c.have === c.need ? 'green' : c.have ? 'amber' : 'grey'}>{c.have}/{c.need}</Badge></span>
              </button>
            );
          })}
          {!p.points.length && <div className="empty small">Add inspection records first.</div>}
        </div>

        <div className="pl-board">
          {pt ? (
            <Card title={`Report layout: ${pt.lineNo} / ${pt.point}`} actions={<button className="btn small" onClick={confirmAll}>Confirm all assignments</button>}>
              {/* same order as the report sheet: CUPS scan on top, then General View | Close View */}
              <div className="slot-row one scan"><Slot cat="scan" pt={pt} big multi {...{ p, assign, patch, remove, replace, setAnnot, setPreview, dropFiles }} /></div>
              <div className="slot-row two">
                <Slot cat="general" pt={pt} {...{ p, assign, patch, remove, replace, setAnnot, setPreview, dropFiles }} />
                <Slot cat="access" pt={pt} {...{ p, assign, patch, remove, replace, setAnnot, setPreview, dropFiles }} />
              </div>
              {['bottom', 'additional'].some((c) => p.photos.some((x) => x.pointId === pt.id && x.category === c)) && (
                <div className="slot-row two legacy">
                  <div className="small muted" style={{ gridColumn: '1 / -1' }}>Older photo slots (not printed in the report) - drag a photo to General or Close View, or unassign it.</div>
                  {['bottom', 'additional'].filter((c) => p.photos.some((x) => x.pointId === pt.id && x.category === c)).map((c) => <Slot key={c} cat={c} pt={pt} multi {...{ p, assign, patch, remove, replace, setAnnot, setPreview, dropFiles }} />)}
                </div>
              )}
            </Card>
          ) : <div className="empty">Select an inspection point.</div>}
        </div>

        <div className="pl-lib">
          <div className="row between"><h4>Image library ({p.photos.length})</h4></div>
          <div className="tabs small">
            {[['unassigned', 'Unassigned'], ['unconfirmed', 'To confirm'], ['scan', 'Scans'], ['all', 'All']].map(([k, l]) => <button key={k} className={filter === k ? 'on' : ''} onClick={() => setFilter(k)}>{l}</button>)}
          </div>
          <div className="lib-grid">
            {lib.map((ph) => (
              <div key={ph.id} className="lib-card" draggable onDragStart={(e) => e.dataTransfer.setData('photo', ph.id)}>
                <Thumb blobId={ph.blobId} className="thumb" onClick={() => setPreview(ph)} />
                <div className="lib-name" title={ph.fileName}>{ph.fileName}</div>
                <div className="row gap tiny-t"><Badge kind={ph.kind === 'scan' ? 'blue' : 'grey'}>{ph.kind}</Badge>{ph.pointId && <Badge kind={ph.confirmed ? 'green' : 'amber'}>{ph.confirmed ? 'assigned' : 'suggested'}</Badge>}</div>
                <select value={ph.pointId || ''} onChange={(e) => assign(ph.id, e.target.value || null, ph.category || (ph.kind === 'scan' ? 'scan' : 'general'))}>
                  <option value="">— unassigned —</option>
                  {p.points.map((x) => <option key={x.id} value={x.id}>{x.lineNo} / {x.point}</option>)}
                </select>
                <select value={ph.category || ''} onChange={(e) => assign(ph.id, ph.pointId, e.target.value)} disabled={!ph.pointId}>
                  <option value="">— slot —</option>
                  {SLOT_CATEGORIES.map((c) => <option key={c.key} value={c.key}>{c.label}</option>)}
                </select>
                <div className="row gap">
                  {ph.pointId && !ph.confirmed && <button className="btn tiny primary" onClick={() => patch(ph.id, (x) => { x.confirmed = true; })}>Confirm</button>}
                  <button className="btn tiny danger" onClick={() => remove(ph)}>Delete</button>
                </div>
              </div>
            ))}
            {!lib.length && <div className="empty small">Nothing here.</div>}
          </div>
        </div>
      </div>
      {annot && <Annotator photo={p.photos.find((x) => x.id === annot)} onClose={() => setAnnot(null)} onSave={(a) => { patch(annot, (x) => { x.annotations = a; }); setAnnot(null); }} />}
      {preview && <Modal title={preview.fileName} wide onClose={() => setPreview(null)}><FullImage blobId={preview.blobId} /></Modal>}
    </div>
  );
}

function FullImage({ blobId }) { const url = useBlobUrl(blobId); return url ? <img src={url} className="full-img" alt="" /> : null; }

const dirRank = (ph) => (ph.direction === 'upstream' ? 0 : ph.direction === 'downstream' ? 1 : 2);

function Slot({ cat, pt, p, assign, patch, remove, replace, setAnnot, setPreview, dropFiles, multi, big }) {
  const [over, setOver] = useState(false);
  const photos = p.photos.filter((x) => x.pointId === pt.id && x.category === cat).sort((a, b) => (cat === 'scan' ? dirRank(a) - dirRank(b) : 0) || (a.order || 0) - (b.order || 0));
  const rec = p.final[pt.id] || p.prelim[pt.id];
  const inRep = cat === 'scan' ? reportScan(p, pt.id) : null;
  const required = PHOTO_CATEGORIES.find((c) => c.key === cat).required && !(cat === 'scan' && rec && rec.status !== 'Completed');
  const reorder = (ph, dir) => {
    const i = photos.indexOf(ph), j = i + dir;
    if (j < 0 || j >= photos.length) return;
    const a = photos[i].order || 0, b = photos[j].order || 0;
    patch(photos[i].id, (x) => { x.order = b; }); patch(photos[j].id, (x) => { x.order = a === b ? b + 1 : a; });
  };
  return (
    <div className={`slot ${over ? 'over' : ''} ${big ? 'big' : ''}`} onDragOver={(e) => { e.preventDefault(); setOver(true); }} onDragLeave={() => setOver(false)} onDrop={(e) => { e.preventDefault(); setOver(false); const id = e.dataTransfer.getData('photo'); if (id) assign(id, pt.id, cat); else if (e.dataTransfer.files?.length) dropFiles(e.dataTransfer.files, pt.id, cat, multi); }}>
      <div className="slot-head"><b>{catLabel(cat)}</b>{required && !photos.length && <Badge kind="grey">{cat === 'scan' ? 'no scan yet' : 'no photo yet'}</Badge>}{photos.length > 1 && !multi && <Badge kind="amber">{photos.length} images</Badge>}</div>
      {!photos.length && <FileButton className="slot-empty" accept="image/*" multiple={!!multi} onFiles={(f) => dropFiles(f, pt.id, cat, multi)}><b>{cat === 'scan' ? 'Add CUPS scan image' : required ? 'Add photo' : 'Optional'}</b><span>{cat === 'scan' ? 'Comes from ISONIC Interpretation, or drag a scan image here / click to choose' : 'Drag a photo here from your computer, or click to choose'}</span></FileButton>}
      <div className={multi ? 'slot-multi' : ''}>
        {photos.map((ph) => (
          <div key={ph.id} className="slot-photo" draggable onDragStart={(e) => e.dataTransfer.setData('photo', ph.id)}>
            <Thumb blobId={ph.blobId} className={big ? 'slot-img big' : 'slot-img'} onClick={() => setPreview(ph)}>
              {ph.annotations?.length > 0 && <span className="ann-count">{ph.annotations.length} label(s)</span>}
            </Thumb>
            <input className="caption" value={ph.caption} onChange={(e) => patch(ph.id, (x) => { x.caption = e.target.value; })} placeholder="Caption" />
            <div className="row gap wrap">
              {!ph.confirmed && <button className="btn tiny primary" title={`Suggested from file name "${ph.fileName}"`} onClick={() => patch(ph.id, (x) => { x.confirmed = true; })}>Confirm</button>}
              {photos.length > 1 && <><button className="btn tiny ghost" onClick={() => reorder(ph, -1)}>◀</button><button className="btn tiny ghost" onClick={() => reorder(ph, 1)}>▶</button></>}
              <FileButton className="btn tiny" accept="image/*" onFiles={(f) => replace(ph, f)}>Replace</FileButton>
              {cat === 'scan' && <select className="tiny-select" title="Scan direction (from ISONIC file name)" value={ph.direction || ''} onChange={(e) => patch(ph.id, (x) => { x.direction = e.target.value; })}>{DIRECTIONS.map((d) => <option key={d.value} value={d.value}>{d.value ? d.label : 'Direction'}</option>)}</select>}
              {cat === 'scan' && ph.direction && <Badge kind="blue">{dirLabel(ph.direction)}</Badge>}
              {cat === 'scan' && photos.length > 1 && (inRep && inRep.id === ph.id
                ? <Badge kind="green" title={ph.inReport ? 'Printed in the report (last confirmed in ISONIC Interpretation, or picked here)' : 'Picked automatically: the scan last saved in ISONIC Interpretation'}>In report</Badge>
                : <button className="btn tiny" title="Only one sample scan is printed per pipe support" onClick={() => photos.forEach((x) => patch(x.id, (y) => { y.inReport = x.id === ph.id; }))}>Use in report</button>)}
              {cat === 'scan' && <button className="btn tiny" onClick={() => setAnnot(ph.id)}>Annotate</button>}
              <button className="btn tiny ghost" onClick={() => assign(ph.id, null, '')}>Unassign</button>
            </div>
            <div className="muted tiny-t" title={ph.fileName}>{ph.fileName}</div>
          </div>
        ))}
      </div>
    </div>
  );
}

// Click-to-place annotation editor; labels are burned into the exported image.
function Annotator({ photo, onClose, onSave }) {
  const [ann, setAnn] = useState(() => structuredClone(photo.annotations || []));
  const [active, setActive] = useState(null);
  const [mode, setMode] = useState('label');
  const canvas = useRef();
  const imgRef = useRef();

  useEffect(() => {
    let url;
    getBlob(photo.blobId).then(async (b) => { url = URL.createObjectURL(b); imgRef.current = await loadImage(url); draw(); });
    return () => url && URL.revokeObjectURL(url);
  }, [photo.blobId]); // eslint-disable-line
  useEffect(() => { draw(); }); // eslint-disable-line

  function draw() {
    const img = imgRef.current, c = canvas.current;
    if (!img || !c) return;
    const scale = Math.min(1, 1100 / img.naturalWidth);
    c.width = img.naturalWidth * scale; c.height = img.naturalHeight * scale;
    const ctx = c.getContext('2d');
    ctx.drawImage(img, 0, 0, c.width, c.height);
    drawAnnotations(ctx, c.width, c.height, ann);
    const a = ann.find((x) => x.id === active);
    if (a) { ctx.strokeStyle = '#0066FF'; ctx.lineWidth = 2; ctx.setLineDash([5, 4]); ctx.strokeRect(a.x * c.width - 40, a.y * c.height - 20, 80, 40); ctx.setLineDash([]); }
  }
  const click = (e) => {
    const r = canvas.current.getBoundingClientRect();
    const x = (e.clientX - r.left) / r.width, y = (e.clientY - r.top) / r.height;
    if (!active) return;
    setAnn(ann.map((a) => (a.id !== active ? a : mode === 'label' ? { ...a, x, y } : { ...a, targets: [...(a.targets || []), { x, y }] })));
    if (mode === 'label') setMode('target');
  };
  const addLabel = () => { const id = uid('ann'); setAnn([...ann, { id, text: '__% wall loss noted', x: 0.8, y: 0.3, targets: [] }]); setActive(id); setMode('label'); };
  const cur = ann.find((a) => a.id === active);

  return (
    <Modal title={`Annotate CUPS scan - ${photo.fileName}`} wide onClose={onClose} footer={<><button className="btn" onClick={onClose}>Cancel</button><button className="btn primary" onClick={() => onSave(ann)}>Save annotations</button></>}>
      <div className="annot">
        <div className="annot-side">
          <button className="btn small primary" onClick={addLabel}>+ Add callout label</button>
          {ann.map((a) => (
            <div key={a.id} className={`annot-item ${a.id === active ? 'on' : ''}`} onClick={() => setActive(a.id)}>
              <textarea rows={2} value={a.text} onChange={(e) => setAnn(ann.map((x) => (x.id === a.id ? { ...x, text: e.target.value } : x)))} />
              <div className="row gap"><span className="muted tiny-t">{(a.targets || []).length} arrow(s)</span>
                <button className="btn tiny ghost" onClick={(e) => { e.stopPropagation(); setAnn(ann.map((x) => (x.id === a.id ? { ...x, targets: [] } : x))); }}>Clear arrows</button>
                <button className="btn tiny danger" onClick={(e) => { e.stopPropagation(); setAnn(ann.filter((x) => x.id !== a.id)); setActive(null); }}>Delete</button></div>
            </div>
          ))}
          {cur && (
            <div className="notice small">
              <div className="tabs small"><button className={mode === 'label' ? 'on' : ''} onClick={() => setMode('label')}>Place label</button><button className={mode === 'target' ? 'on' : ''} onClick={() => setMode('target')}>Add arrow target</button></div>
              {mode === 'label' ? 'Click on the scan where the yellow label box should sit.' : 'Click the indication(s) the arrow(s) should point to (e.g. on the B-scan and on the A-scan).'}
            </div>
          )}
        </div>
        <canvas ref={canvas} className="annot-canvas" onClick={click} />
      </div>
    </Modal>
  );
}
