# CUPS Inspection Report Studio

Browser application for preparing Preliminary (PR) and Final (FR) Corrosion Under
Pipe Support (CUPS) inspection reports, modelled on AM-P-25-043-PR-002 and
AM-P-25-043-CUPS-FR-002.

## Use it
Open **`CUPS-Inspection-Report-Studio.html`** in Chrome or Edge. It is one
self-contained file: no install, no server, works offline. Projects, photos,
scans and documents are stored in the browser (IndexedDB). Use **Backup** on the
dashboard to move a project to another computer, and **Restore backup** to load it.

## Modules
1. **Dashboard** - project counts, PR/FR generated, drafts, pending review, recent projects. Includes the AM-P-25-043 reference data as an example.
2. **Project Information** - project and report numbers, dates, sign-off (with optional signature images), logos, and editable acceptance criteria.
3. **Data Upload Centre** - upload several files at once: Excel/CSV, PDF, Word, photographs and CUPS scans. Finds table headers (including headers that wrap over several lines in a PDF) and suggests a column mapping. Shows what it extracted for you to check before anything is imported. Can also render a PDF page as a scan image.
4. **Inspection Data** - separate Preliminary and Final datasets. Calculated wall loss is shown next to the reported value and is copied in only when you press "Use". Imports never overwrite values that are verified or entered by hand.
5. **Photos & CUPS Scans** - each pipe support has General / Bottom / Access / Additional / Scan slots. Assign images by drag and drop. Assignments suggested from file names must be confirmed. Duplicate images are detected by content hash. Scans can be annotated with callout labels and arrows.
6. **PR -> FR Comparison** - creates the final dataset by reusing identification, photos and project information, with the result fields left empty. The comparison table must be verified, with a note wherever PR and FR differ. The final data must then be approved. Any later change to final data cancels the approval.
7. **QC Validation** - passed checks, warnings and errors. Missing values are printed as "Pending Verification".
8. **Report Preview & Export** - the Modern template shows a colour-card legend (one card per classification with its wall-loss range on a 0-100 % scale, meaning and recommended action). Also: turn sections on or off, edit text (placeholders such as `{{total}}` stay in step with the data), edit the revision, equipment and calibration tables and recommendations, and preview the exact PDF page by page. Exports: PR/FR PDF, PR/FR Word (.docx), and Excel inspection data. While QC errors remain, or the final data is not approved, exports are watermarked DRAFT.

## ISONIC scans
- Name each ISONIC screenshot `<line>.<ps>.<upstream|downstream>.png`, e.g. `L2950.ps1.upstream.png`
  (the same name the ISONIC unit gives its `.fmp` file). Upload them with **Upload CUPS scans** or in the
  Data Upload Centre: each one is suggested for the CUPS Scan slot of the matching pipe support
  (a short line id such as `L2950` matches a longer line no. that contains it). Confirm as usual.
- Scans are ordered Upstream, then Downstream, and a pair shares one page in the Final report,
  each titled with its direction. The direction can be changed per scan in Photos & CUPS Scans.
- **ISONIC Viewer** (sidebar): open `.fmp` files, view the B-scan (x = scan length in mm from the file header, y = sample, 0 at the bottom) and the A-scan with the stored reference curve. Click the indication to read H (%FSH = raw × 100 / 511, as ISONIC) and ΔVC (dB vs the reference curve), type the label (e.g. "31% Wall Loss Noted"), and add the image to the report as a CUPS scan or download it as PNG. Viewing only: no wall loss is calculated.
- `tools/isonic/fmp_reader.py` is a prototype reader for the raw `.fmp` files (header + 400 A-scans).
  Field meanings are not yet confirmed against the ISONIC software, so it is not used in reports.

## Develop
```
npm install
npm run dev      # dev server
npm test         # core logic tests (calculation, classification, QC, import mapping)
npm run build    # -> dist/index.html (single file); copy to CUPS-Inspection-Report-Studio.html
```

## Limitations
- PDF extraction reads text-based tables. Scanned (image-only) PDFs need OCR, which is not included, so enter that data manually or from Excel.
- Word files: only .docx is supported (not legacy .doc).
- Word export: Word may ask to "update fields" when the file opens. This fills in the table of contents page numbers.
- Data stays in the browser profile it was created in. Clearing site data deletes it, so keep backups.
