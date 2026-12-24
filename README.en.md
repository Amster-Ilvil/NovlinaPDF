# NovlinaPDF

[简体中文](README.md) · [日本語](README.ja.md) · English

**[Open the web app](https://amster-ilvil.github.io/NovlinaPDF/)**

Extract and organize Japanese PDF text in your browser, including vertical and horizontal layouts.

1. Open a PDF to see its page count. Use the Page Manager to browse thumbnails, jump or zoom, and mark a cover, illustrations, or pages to skip.
2. Process the book and check the original pages, text, and chapters. Adjust the settings and run again as needed.
3. Export EPUB, TXT, per-chapter TXT ZIP, raw text in physical column order, or JSON.

The **JSON translation backfill** page compares old and new evidence JSON. It only auto-matches unique source identities with exactly unchanged source text; duplicate IDs, changed text, split/merge ambiguity, and legacy ordinal matches require review. Existing new translations are kept by default. Apply one or many matches, undo/redo, export updated JSON and a verification report, or produce bilingual TXT/EPUB with each translation after its source paragraph. JSON does not contain page images, so this EPUB is text-only; re-export from the source PDF workbench when covers or illustrations are needed.

Choose Simplified Chinese (default), Japanese, or English. Files stay on your device and originals are never modified. Scans can be previewed, but extraction requires a text layer. This tool does not perform OCR.

Build locally: `npm ci`, then `npm run build`. Static output is in `dist/`.
[AGPL-3.0-or-later](LICENSE) · [MuPDF.js](https://github.com/ArtifexSoftware/mupdf)
