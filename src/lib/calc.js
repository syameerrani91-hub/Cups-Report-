// Technical calculations and value parsing. Nothing here silently changes
// a verified value: these functions only compute suggestions and flags.

export const PENDING = 'Pending Verification';

export const isBlank = (v) => v === undefined || v === null || String(v).trim() === '' ;

// "30.5mm" -> 30.5, "12 mm" -> 12, "N/A" -> null
export function parseNum(v) {
  if (typeof v === 'number') return Number.isFinite(v) ? v : null;
  if (isBlank(v)) return null;
  const s = String(v).replace(',', '.');
  if (/^\s*(n\/?a|nil|-|–)\s*$/i.test(s)) return null;
  const m = s.match(/-?\d+(?:\.\d+)?/);
  return m ? parseFloat(m[0]) : null;
}

// "72% Severe Indication" -> 72 ; "No wall degradation" -> null
export function parsePercent(v) {
  if (typeof v === 'number') return v <= 1 && v > 0 && !Number.isInteger(v) ? +(v * 100).toFixed(2) : v;
  if (isBlank(v)) return null;
  const m = String(v).match(/(\d+(?:\.\d+)?)\s*%/);
  if (m) return parseFloat(m[1]);
  const plain = String(v).trim().match(/^(\d+(?:\.\d+)?)$/);
  return plain ? parseFloat(plain[1]) : null;
}

export const fmtMM = (v) => (v === null || v === undefined || v === '' ? '' : `${+(+v).toFixed(3)}mm`);
export const fmtPct = (v) => (v === null || v === undefined || v === '' ? '' : `${+(+v).toFixed(1)}%`);

// Normalised keys used to match records between files, datasets and photos.
export const normLine = (s) => String(s || '').toUpperCase().replace(/\(.*?\)/g, '').replace(/[^A-Z0-9]/g, '');
export function normPoint(s) {
  const t = String(s || '').toUpperCase();
  const m = t.match(/(?:PS|PIPE\s*SUPPORT|SUPPORT|SP)\s*[-_#]?\s*(\d+)/);
  if (m) return `PS-${parseInt(m[1], 10)}`;
  const n = t.match(/^\s*(\d+)\s*$/);
  return n ? `PS-${parseInt(n[1], 10)}` : t.trim();
}
export const pointKey = (lineNo, point) => `${normLine(lineNo)}|${normPoint(point)}`;

export function detectClassText(s) {
  const t = String(s || '').toLowerCase();
  if (/severe/.test(t)) return 'Severe';
  if (/major/.test(t)) return 'Major';
  if (/minor/.test(t)) return 'Minor';
  return '';
}
export const isRestrictedText = (s) => /restrict|cannot be done|not accessible|no access|access limited/i.test(String(s || ''));

// ---------- Acceptance criteria ----------
export const DEFAULT_CRITERIA = {
  name: 'Client agreed criteria (AM-P-25-043 reference)',
  bands: [
    { label: 'Minor', min: 0, max: 30, minInc: true, maxInc: false, fill: '#D9E1F2', text: '#000000', meaning: 'Light, localised metal loss', action: 'Continue monitoring at next scheduled inspection' },
    { label: 'Major', min: 31, max: 50, minInc: true, maxInc: true, fill: '#FFF2CC', text: '#000000', meaning: 'Moderate metal loss', action: 'Further assessment recommended - client to decide' },
    { label: 'Severe', min: 51, max: 100, minInc: true, maxInc: true, fill: '#FF6600', text: '#000000', meaning: 'Significant metal loss', action: 'Priority follow-up recommended - client to decide' },
  ],
  restrictedFill: '#FDE2E1',
  restrictedAction: 'Re-inspect when access is available, or use an alternative method',
  restrictedText: '#FF0000',
  calcTolerance: 2, // percentage points allowed between reported and calculated wall loss
  compareTolerance: 5, // percentage points allowed between preliminary and final wall loss
};

const inBand = (v, b) => (b.minInc ? v >= b.min : v > b.min) && (b.maxInc ? v <= b.max : v < b.max);

// Returns {label, band, ambiguous, reason}. Values in gaps between bands
// (e.g. exactly 30% or 30.5% with the reference criteria) are NOT guessed.
export function classify(wallLoss, criteria = DEFAULT_CRITERIA) {
  if (wallLoss === null || wallLoss === undefined || wallLoss === '') return { label: '', band: null };
  const v = +wallLoss;
  if (!Number.isFinite(v)) return { label: '', band: null };
  const hits = criteria.bands.filter((b) => inBand(v, b));
  if (hits.length === 1) return { label: hits[0].label, band: hits[0] };
  if (hits.length > 1) return { label: '', band: null, ambiguous: true, reason: `${v}% falls in more than one band (${hits.map((h) => h.label).join(', ')}) - criteria overlap` };
  return { label: '', band: null, ambiguous: true, reason: `${v}% is not covered by the acceptance criteria (boundary/gap value) - clarification required` };
}

export function bandFor(label, criteria = DEFAULT_CRITERIA) {
  return criteria.bands.find((b) => b.label.toLowerCase() === String(label || '').toLowerCase()) || null;
}

export function describeBand(b) {
  const lo = b.min === 0 && b.minInc ? '' : `${b.minInc ? '' : '>'}${b.min}`;
  if (!lo) return `${b.maxInc ? '≤' : '<'} ${b.max}%`;
  return `${lo}${b.min === b.max ? '' : ' - ' + (b.maxInc ? '' : '<') + b.max}%`;
}

// ---------- Wall loss ----------
// Final dataset only: reference thickness is nominal WT unless the user has
// selected a separately verified reference thickness for that record.
export function referenceThickness(rec) {
  if (rec.refBasis === 'verified') return parseNum(rec.refWT);
  return parseNum(rec.nominalWT);
}

export function calcWallLoss(rec) {
  const ref = referenceThickness(rec);
  const rem = parseNum(rec.remainingWT);
  if (ref === null || rem === null || ref <= 0) return { value: null, ref, rem, error: ref === null || rem === null ? null : 'Reference thickness must be > 0' };
  const value = ((ref - rem) / ref) * 100;
  const out = { value: +value.toFixed(2), ref, rem };
  if (rem > ref) out.error = `Remaining (${rem}mm) exceeds reference (${ref}mm)`;
  return out;
}

// Effective wall loss used in the report for a final record (manual/imported
// value wins; calculated value is used only if user accepted it).
export function finalWallLoss(rec) {
  const reported = parsePercent(rec.wallLoss);
  return reported;
}

export function today() {
  const d = new Date();
  return `${String(d.getDate()).padStart(2, '0')}/${String(d.getMonth() + 1).padStart(2, '0')}/${d.getFullYear()}`;
}

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const ord = (n) => (n % 10 === 1 && n % 100 !== 11 ? 'st' : n % 10 === 2 && n % 100 !== 12 ? 'nd' : n % 10 === 3 && n % 100 !== 13 ? 'rd' : 'th');
// ISO yyyy-mm-dd -> "13th May 2025"
export function longDate(iso) {
  if (!iso) return '';
  const [y, m, d] = iso.split('-').map(Number);
  if (!y || !m || !d) return iso;
  return `${d}${ord(d)} ${MONTHS[m - 1]} ${y}`;
}
export function shortDate(iso) {
  if (!iso) return '';
  const [y, m, d] = iso.split('-');
  return d && m && y ? `${d}/${m}/${y}` : iso;
}
