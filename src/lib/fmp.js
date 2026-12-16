// Reader for ISONIC .fmp files (ISONIC Office "FloorMap" records, header "CKW:9").
// Layout worked out from sample files and the ISONIC Office Map2005 control:
//   - header with date and operator name
//   - uint16 flag, then the reference curve (uint16, same units as the A-scans)
//   - "ASCANS" followed by a raw-deflate block of uint16 rectified A-scans
// Amplitude in %FSH = raw * 100 / 511 (raw 1023 is shown by ISONIC as "> 200%").
// dB relative to the stored curve = 20 * log10(raw / curve[sample]).
// Other header numbers (gain, velocity, range) are shown as read but their
// meaning is not confirmed, so nothing here feeds a report value.
import { parseIsonicName } from './images.js';

export const SAMPLES = 400;
export const toFSH = (raw) => (raw * 100) / 511;
// Amplitude as % of the DAC (reference) curve at that sample: DAC = 100%.
export const toDAC = (raw, ref) => (raw > 0 && ref > 0 ? (raw / ref) * 100 : null);
export const dbVsCurve = (raw, ref) => (raw > 0 && ref > 0 ? 20 * Math.log10(raw / ref) : null);

async function inflateRaw(bytes) {
  const ds = new DecompressionStream('deflate-raw');
  const stream = new Blob([bytes]).stream().pipeThrough(ds);
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

const find = (u8, str, from = 0) => {
  const s = [...str].map((c) => c.charCodeAt(0));
  outer: for (let i = from; i <= u8.length - s.length; i++) {
    for (let j = 0; j < s.length; j++) if (u8[i + j] !== s[j]) continue outer;
    return i;
  }
  return -1;
};

const stepOk = (v) => (Number.isFinite(v) && v > 0 && v < 50 ? v : 1);
export async function parseFmp(buffer, fileName = '') {
  const u8 = new Uint8Array(buffer);
  const dv = new DataView(u8.buffer, u8.byteOffset, u8.byteLength);
  if (find(u8, 'CKW:', 0) !== 4) throw new Error(`${fileName || 'File'} is not an ISONIC .fmp record`);
  const f32 = (o) => (o + 4 <= u8.length ? dv.getFloat32(o, true) : null);
  const head = new TextDecoder('latin1').decode(u8.subarray(0, 0x200));
  const date = (head.match(/\d{2}-[A-Za-z]{3}-\d{4}/) || [''])[0];
  const nameLen = u8[0x10a];
  const operator = new TextDecoder('latin1').decode(u8.subarray(0x10c, 0x10c + Math.max(0, nameLen - 1))).replace(/\0/g, '');
  const a = find(u8, 'ASCANS', 0x10c);
  if (a < 0) throw new Error(`${fileName || 'File'}: no A-scan data found`);
  // reference curve: after the name's null terminator comes a uint16 flag, then the curve
  const c0 = 0x10c + nameLen + 2;
  const curve = new Uint16Array(SAMPLES);
  for (let i = 0; i < SAMPLES && c0 + i * 2 + 2 <= a; i++) curve[i] = dv.getUint16(c0 + i * 2, true);
  const raw = await inflateRaw(u8.subarray(a + 6));
  const n = Math.floor(raw.length / 2 / SAMPLES);
  const data = new Uint16Array(n * SAMPLES);
  const rdv = new DataView(raw.buffer, raw.byteOffset, raw.byteLength);
  for (let i = 0; i < data.length; i++) data[i] = rdv.getUint16(i * 2, true);
  let max = 0, at = [0, 0];
  for (let s = 0; s < n; s++) for (let k = 0; k < SAMPLES; k++) { const v = data[s * SAMPLES + k]; if (v > max) { max = v; at = [s, k]; } }
  const id = parseIsonicName(fileName);
  return {
    fileName, date, operator, line: id.line, ps: id.ps, direction: id.direction,
    // step (0x3f): mm per A-scan along the scan (1.0 in the files seen, matches ISONIC's L).
    // range (0xf8): A-scan range in mm = the B-scan's Y axis in ISONIC (500 for L2960, 370 for L2950).
    header: { gain: f32(0x0f), velocity: f32(0x1b), range: f32(0xf8), step: stepOk(f32(0x3f)) },
    curve, scans: n, samples: SAMPLES, data,
    peak: { raw: max, fsh: toFSH(max), scan: at[0], sample: at[1], db: dbVsCurve(max, curve[at[1]]) },
  };
}

export const value = (rec, scan, sample) => rec.data[scan * rec.samples + sample];
