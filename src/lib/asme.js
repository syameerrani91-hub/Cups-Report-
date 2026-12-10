// Examination record items that ASME BPVC Section V asks an ultrasonic
// examination report to contain (Art. 4 T-492 / Art. 5 T-591 "Examination
// Records"). Values are entered by the user; a blank prints as
// "Pending Verification" and is flagged in QC - nothing is filled in by default
// except where the studio already holds the information.
export const ASME_FIELDS = [
  { key: 'code', label: 'Reference code', ref: 'T-150', hint: 'e.g. ASME BPVC Section V, 2023' },
  { key: 'procedure', label: 'Procedure no. & revision', ref: '(a)', hint: 'e.g. VEL-NDT-CUPS-001 Rev 2' },
  { key: 'acceptance', label: 'Acceptance / evaluation criteria', ref: 'T-180', hint: 'e.g. Client agreed criteria (doc no.)' },
  { key: 'instrument', label: 'Instrument & serial no.', ref: '(b)', hint: 'e.g. ISONIC 2006 – S/N 804600708116' },
  { key: 'software', label: 'Software & version', ref: '(h)', hint: 'e.g. ISONIC Office 2007 v1.x' },
  { key: 'probe', label: 'Search unit: type, frequency, size, S/N', ref: '(c)', hint: 'e.g. SRUT 100 curvature, 0.25 MHz, S/N …' },
  { key: 'mode', label: 'Wave mode / beam direction', ref: '(d)', hint: 'e.g. SH guided wave, circumferential' },
  { key: 'couplant', label: 'Couplant', ref: '(e)', hint: 'e.g. Sonotech Ultragel II' },
  { key: 'cable', label: 'Cable type & length', ref: '(f)', hint: 'e.g. LEMO-LEMO 2 m' },
  { key: 'calBlock', label: 'Calibration / reference block', ref: '(i)', hint: 'e.g. Piping calibration block, ID …' },
  { key: 'refGain', label: 'Reference level gain & settings', ref: '(k)', hint: 'e.g. see Probe type - Reference dB table' },
  { key: 'calData', label: 'Calibration data / check times', ref: '(l)', hint: 'e.g. Ref. notch 20% FSH, verified 08:00 / 17:00' },
  { key: 'surface', label: 'Scanning surface & condition', ref: '(o)', hint: 'e.g. Pipe OD adjacent to support, as found' },
  { key: 'temperature', label: 'Surface temperature', ref: '', hint: 'e.g. Ambient (28-35 °C)' },
  { key: 'operator', label: 'Examiner name & qualification', ref: '(r)', hint: 'e.g. Name, UT Level II (SNT-TC-1A), cert no.' },
  { key: 'reviewer', label: 'Reviewer name & qualification', ref: '(r)', hint: 'e.g. Name, UT Level III, cert no.' },
];

export const emptyAsme = () => Object.fromEntries(ASME_FIELDS.map((f) => [f.key, '']));
