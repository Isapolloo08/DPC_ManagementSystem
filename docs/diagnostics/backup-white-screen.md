# Backup white-screen diagnosis (2026-10-13)

The reported desktop symptom is an entirely white window while exporting a roughly 400 MB backup, with no downloaded file. Memory exhaustion during backup export is the leading explanation. The affected PC's crash log was not available, so this is not a confirmed diagnosis of that particular machine.

## Pre-fix code evidence (line numbers from the diagnosed version)

- `server/src/routes/backup.ts:276`: export loads complete database table arrays into process memory, retains them in `tables`, then serializes the entire payload with `res.json` at line 461. This exports database records, not arbitrary files on the user's computer.
- `client/src/api.ts:160`: the HTTP client parses the entire JSON response into JavaScript objects.
- `client/src/components/settings/BackupModal.tsx:134-143`: the UI then synchronously serializes these objects again with indentation, constructs a Blob and starts a download. There are multiple large representations of the data before download starts. A JavaScript catch cannot recover a renderer terminated by out-of-memory failure.
- `server/src/middleware/requestTimeout.ts:7`: backup export has the default 15-second socket timeout. A delayed export can time out before its async handler finishes; the export catch also attempts a JSON error response without checking `headersSent`. This is a separate failure risk and was not reproduced as the cause of the white screen.
- `electron/main.js`: currently logs console messages and load failures but has no `render-process-gone` handler to record renderer termination reason or offer recovery.
- Preview queries in `/backup/year-details/:year` each limit results to 100. Preview size does not establish that the complete export can fit in memory.

## Controlled reproduction

A temporary Playwright harness exercised the actual Settings UI, BackupModal submit handler, HTTP client, JSON export response and download. All API data was synthetic; it made no database writes.

The fixture contained 100,000 synthetic attendance rows. Compact JSON was approximately 34 MiB; the UI's formatted JSON was approximately 38 MiB.

- Default Chromium memory settings: passed; file download completed and Settings remained visible. Download flow took approximately 1.9-2.1 seconds.
- 64/128 MiB old-generation heap caps: passed for this fixture.
- 32 MiB old-generation cap: failed before any download. Repeated with browser diagnostics enabled; stderr reported `V8 javascript OOM (Reached heap limit)` and a fatal exception. The download assertion timed out after renderer failure.

Invocation for the failing probe was `npx playwright test tests/e2e/backup-diagnostic.spec.ts`, with `BACKUP_DIAGNOSTIC_HEAP=32` and `DEBUG=pw:browser` set in the child shell. The temporary fixture/instrumentation was removed after diagnosis. The cap intentionally simulated memory pressure; the actual 400 MB file and affected PC's memory conditions were not reproduced. Chromium evidence demonstrates the vulnerable failure mechanism, not a captured Electron incident from that PC.

## Recommended correction

Generate a consistent backup using bounded database reads and write it incrementally to a file/response. In Electron, download/save directly to disk outside the renderer; avoid parsing and reserializing a full backup in the UI. Maintain password verification and the existing backup format/restore compatibility. Report preparation, save completion, cancellation and errors distinctly. Add export-specific timeout/cancellation handling and persistent renderer crash diagnostics. Raising the heap or timeout alone does not remove the large-memory design.

No application behavior or database contents were changed for this investigation.


## Implemented correction

Backup export now uses repeatable-read PostgreSQL cursors with 250-row fetches, writing JSON to a private temporary file. The database transaction finishes before network download starts. Counts and existing format fields are retained; the server streams the completed file with a SHA-256 digest and removes temporary files after success, disconnect, or failure. Export uses a 20-minute operation deadline rather than the default 15-second socket timeout.

Electron uses an authenticated main-process save operation. The renderer sends only scope and authorization inputs. Download bytes stream to a sibling partial file; the checksum is checked before the completed file replaces the chosen destination. Errors preserve existing backups. Cancelling the Save dialog makes no export request. Browser fallback reads response bytes as a Blob without parsing or reserializing JSON. Desktop success follows the completed disk save; browser copy explicitly says the download has started. Renderer termination reasons are written to `renderer-crashes.log` in Electron userData, with a reload option.

Validation:
- A synthetic 400 MiB HTTP download completed under a 64 MiB JavaScript heap cap. Heap use at completion was approximately 9 MiB (not a peak measurement).
- A synthetic 402 MiB database snapshot completed under the same heap cap. Heap use at completion was approximately 17 MiB (not a peak measurement); database rows were provided by a bounded cursor fixture.
- Password, transport and digest failures preserve an existing destination and remove partial files.
- Browser Settings/download regression passed under the 32 MiB cap that caused the old JSON path to fail.
- Nine Settings browser tests passed, including native save cancellation/error/success through a mocked preload bridge.
- Real PostgreSQL isolated invitation-sync integration passed including full backup export and restore. This was a small dataset; a 400 MiB restore was not exercised.

The 400 MiB native test exercises the production download helper with a local HTTP server, not the packaged Electron dialog. Installing a rebuilt desktop application is required to deploy the preload/main-process changes to other PCs.
