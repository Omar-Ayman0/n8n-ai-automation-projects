# Changelog

## 2026-11-27 — ASTROHEALTH automation layer added as project 1

### Added
- `astrohealth-n8n-automation/`: README in the standard 12-section format plus a Team & Collaboration section, the five workflow exports (byte-identical copies, checksums recorded), `docs/` (workflow reference, setup, limitations), `scripts/set-backend-url.js`, five architecture and workflow diagrams (Mermaid), and `tests/run-code-node-tests.js` with a generated report (87 offline checks).
- Root README: featured section 1 (previous projects renumbered 2 to 8), directory row, structure tree, testing table and skills rows.

### Notes
- Screenshots: three n8n canvas captures and two dashboard captures from the source repository. In the WF01 capture a truncated backend host name was painted over; the dashboard captures were cropped to remove the signed-in user's name and photo.
- The five workflow files were not edited. Sticky notes inside them are older than the backend (for example "endpoints not yet implemented", "authenticated"); the README documents this instead of changing the files.
- Statements about the backend come from reading its source; the backend and n8n were not run. The README lists what is and is not verified.
- Also: corrected two leftover "no recorded execution" sentences in the certificate project's test header and report.

## 2026-11-17 — Certificate Automation System added

### Added
- `certificate-automation-system/`: README in the standard 12-section format, `workflow.json` (the sanitized export, unchanged), three canvas screenshots and `tests/run-code-node-tests.js` with a generated report (32 offline checks: Code nodes, duplicate-check expression, status written at each step, wiring).
- Root README: featured section, directory row (Alexa, RAG and Multi-Agent renumbered to 8, 9 and 10), structure tree, testing table and skills lists.
- `tests/run-code-node-tests.js`: graph checks now cover all ten workflows.

### Evidence added
- Recorded issue-lane run: ledger screenshot, delivered-email screenshot and the generated certificate (PNG). The email address and the `cert_id` derived from it are redacted; the Google Sheets address bar (it shows the spreadsheet ID) and profile area were cropped out. The PDF itself is not included because its file name and certificate ID contain the address.

### Notes
- The three screenshots were cropped to remove the browser address bar (it showed the n8n host and workflow ID), the profile icon and the empty log panel. The editor canvas itself is unchanged.
- Only the issue lane has a recorded run; the README says what is not demonstrated and lists limitations found by reading the export.

## 2026-11-17 — Consistency and completeness pass

Workflow exports, `Code.gs` and all sample data are unchanged. Only documentation, tests and repository hygiene were touched.

### Added
- Root README: **Intelligent Invoice Processing System** and **Students Booking System V2** (featured sections, diagrams, directory rows), OCR.space and Apps Script `LockService` in the skills and stack lists, idempotency and deterministic-validation concepts, a three-script testing table, and an updated structure tree.
- `students-booking-system-v2/tests/run-engine-tests.js` and `OFFLINE_TEST_REPORT.md`: 27 offline checks that run `Code.gs` unmodified against in-memory fakes (validation, duplicates, capacity, replay, partial-write repair) and the workflow's two Code nodes. Not a real Apps Script run and not a concurrency test.
- `tests/run-code-node-tests.js`: graph checks now cover all nine workflows (46 checks; invoice and V2 added).
- `students-booking-system-v2/docs/ARCHITECTURE.md`, a placeholder table in `docs/SETUP.md`, and three new limitations in `docs/LIMITATIONS.md`.
- `docs/PROJECT_README_TEMPLATE.md` so future projects match the existing 12-section format.
- `.gitignore`: `*.private.json`, `*.configured.json`, `node_modules/`.

### Changed
- `students-booking-system-v2/README.md` rewritten into the same 12-section format as the other projects (it previously used a different structure and had no link back to the portfolio). Its link to V1 is now a relative link.
- `invoice-processing-system/README.md`: canvas screenshot moved into section 1 like the other projects; removed the reference to `PORTFOLIO-ENTRY.md`.
- `students-booking-system/README.md`: points to V2 in limitations and status.
- Root README wording for V1 production use now says "author-reported", matching the V1 README.

### Removed from the repository (kept separately for approval)
- `Portfolio_README_Updated_with_Students_Booking_V2.md`: an older alternate root README whose content is now in `README.md`.
- `invoice-processing-system/PORTFOLIO-ENTRY.md`: instructions to paste the invoice entry into the root README, which has been done.

### Left as-is, needs a decision
- `automated-HR-recruitment-assistant/hr-ai-agent.json` is a second, slightly different export of the same workflow (the project README already says to keep one canonical file).
- Two sticky notes inside the V2 workflow JSON mention a file name (`Booking_Engine_Google_Apps_Script.gs`) and "disabled original nodes" that do not match the public export.
