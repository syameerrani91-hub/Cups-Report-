import React, { useEffect, useRef, useState } from 'react';
import { getBlob } from '../lib/db.js';

export function Field({ label, children, hint, wide }) {
  return (
    <label className={`field ${wide ? 'wide' : ''}`}>
      <span className="field-label">{label}</span>
      {children}
      {hint && <span className="field-hint">{hint}</span>}
    </label>
  );
}

export function Text({ value, onChange, placeholder, type = 'text', ...rest }) {
  return <input type={type} value={value ?? ''} placeholder={placeholder} onChange={(e) => onChange(e.target.value)} {...rest} />;
}

export function Area({ value, onChange, rows = 4, ...rest }) {
  return <textarea rows={rows} value={value ?? ''} onChange={(e) => onChange(e.target.value)} {...rest} />;
}

export function Select({ value, onChange, options, ...rest }) {
  return (
    <select value={value ?? ''} onChange={(e) => onChange(e.target.value)} {...rest}>
      {options.map((o) => (typeof o === 'string' ? <option key={o} value={o}>{o}</option> : <option key={o.value} value={o.value}>{o.label}</option>))}
    </select>
  );
}

export const Badge = ({ kind = 'grey', children, title }) => <span className={`badge badge-${kind}`} title={title}>{children}</span>;

export function Card({ title, actions, children, className = '' }) {
  return (
    <section className={`card ${className}`}>
      {(title || actions) && (
        <header className="card-head">
          <h3>{title}</h3>
          <div className="card-actions">{actions}</div>
        </header>
      )}
      <div className="card-body">{children}</div>
    </section>
  );
}

export function Modal({ title, onClose, children, wide, footer }) {
  useEffect(() => {
    const h = (e) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', h);
    return () => window.removeEventListener('keydown', h);
  }, [onClose]);
  return (
    <div className="modal-bg" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className={`modal ${wide ? 'modal-wide' : ''}`}>
        <header className="modal-head"><h3>{title}</h3><button className="btn ghost" onClick={onClose}>✕</button></header>
        <div className="modal-body">{children}</div>
        {footer && <footer className="modal-foot">{footer}</footer>}
      </div>
    </div>
  );
}

// Loads a stored blob as an object URL for previews.
export function useBlobUrl(blobId) {
  const [url, setUrl] = useState(null);
  useEffect(() => {
    let u = null, alive = true;
    if (!blobId) { setUrl(null); return undefined; }
    getBlob(blobId).then((b) => { if (alive && b) { u = URL.createObjectURL(b); setUrl(u); } });
    return () => { alive = false; if (u) URL.revokeObjectURL(u); };
  }, [blobId]);
  return url;
}

export function Thumb({ blobId, alt, className = 'thumb', onClick, children }) {
  const url = useBlobUrl(blobId);
  return (
    <div className={className} onClick={onClick}>
      {url ? <img src={url} alt={alt || ''} draggable={false} /> : <div className="thumb-empty">…</div>}
      {children}
    </div>
  );
}

export function FileButton({ accept, multiple, onFiles, children, className = 'btn', directory = false }) {
  const ref = useRef();
  useEffect(() => { if (directory && ref.current) { ref.current.setAttribute('webkitdirectory', ''); ref.current.setAttribute('directory', ''); } }, [directory]);
  return (
    <>
      <button type="button" className={className} onClick={() => ref.current.click()}>{children}</button>
      <input ref={ref} type="file" hidden accept={accept} multiple={multiple} onChange={(e) => { const f = [...e.target.files]; e.target.value = ''; if (f.length) onFiles(f); }} />
    </>
  );
}

export function DropZone({ onFiles, children, accept }) {
  const [over, setOver] = useState(false);
  const ref = useRef();
  return (
    <div
      className={`dropzone ${over ? 'over' : ''}`}
      onDragOver={(e) => { e.preventDefault(); setOver(true); }}
      onDragLeave={() => setOver(false)}
      onDrop={(e) => { e.preventDefault(); setOver(false); const f = [...e.dataTransfer.files]; if (f.length) onFiles(f); }}
      onClick={() => ref.current.click()}
    >
      {children}
      <input ref={ref} type="file" hidden multiple accept={accept} onChange={(e) => { const f = [...e.target.files]; e.target.value = ''; if (f.length) onFiles(f); }} />
    </div>
  );
}

// Small editable grid (array of arrays of strings)
export function GridEditor({ value, onChange, headerRow = true, minCols = 1 }) {
  const g = value && value.length ? value : [['']];
  const set = (r, c, v) => onChange(g.map((row, i) => (i === r ? row.map((x, j) => (j === c ? v : x)) : row)));
  const cols = Math.max(minCols, ...g.map((r) => r.length));
  return (
    <div className="grid-editor">
      <table>
        <tbody>
          {g.map((row, r) => (
            <tr key={r} className={headerRow && r === 0 ? 'gh' : ''}>
              {Array.from({ length: cols }).map((_, c) => (
                <td key={c}><input value={row[c] ?? ''} onChange={(e) => set(r, c, e.target.value)} /></td>
              ))}
              <td className="ge-act"><button className="btn tiny ghost" title="Delete row" onClick={() => onChange(g.filter((_, i) => i !== r))}>✕</button></td>
            </tr>
          ))}
        </tbody>
      </table>
      <div className="row gap">
        <button className="btn tiny" onClick={() => onChange([...g, Array(cols).fill('')])}>+ Row</button>
        <button className="btn tiny" onClick={() => onChange(g.map((r) => [...r, '']))}>+ Column</button>
        {cols > 1 && <button className="btn tiny" onClick={() => onChange(g.map((r) => r.slice(0, cols - 1)))}>− Column</button>}
      </div>
    </div>
  );
}

// Editable list of strings (bullets)
export function ListEditor({ value, onChange, rows = 2 }) {
  const items = value || [];
  return (
    <div className="list-editor">
      {items.map((t, i) => (
        <div key={i} className="list-item">
          <span className="bullet">•</span>
          <textarea rows={rows} value={t} onChange={(e) => onChange(items.map((x, j) => (j === i ? e.target.value : x)))} />
          <div className="col">
            <button className="btn tiny ghost" disabled={i === 0} onClick={() => { const a = [...items]; [a[i - 1], a[i]] = [a[i], a[i - 1]]; onChange(a); }}>↑</button>
            <button className="btn tiny ghost" onClick={() => onChange(items.filter((_, j) => j !== i))}>✕</button>
          </div>
        </div>
      ))}
      <button className="btn tiny" onClick={() => onChange([...items, ''])}>+ Add item</button>
    </div>
  );
}

export function useToast() {
  const [msg, setMsg] = useState(null);
  const t = useRef();
  const show = (text, kind = 'info') => { setMsg({ text, kind }); clearTimeout(t.current); t.current = setTimeout(() => setMsg(null), kind === 'error' ? 7000 : 3500); };
  const node = msg ? <div className={`toast toast-${msg.kind}`} onClick={() => setMsg(null)}>{msg.text}</div> : null;
  return [show, node];
}
