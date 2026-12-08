# OpenAccess Studio — Development Status

**Created by Captain Samay**

## 1.0.4 build — direct Access database files (2026-12-09)
- Kept the existing renderer and application UI unchanged. New databases default to `.accdb`; opening `.accdb` / `.mdb` selects a new UCanAccess/Jackcess JDBC engine, while `.oadb` and SQLite keep using the existing Node SQLite engine.
- Added a packaged Java bridge and Maven build script. The bridge creates Access 2010-format `.accdb` files and supports SQL, table/field inspection, record paging, and the OpenAccess object metadata used by the existing table/query/form/report workspace.
- OpenAccess forms, reports, macros, modules, and relationships are application metadata, not native Access objects. VBA is not executed. Full Access query/field behavior, attachment and calculated fields, relationship enforcement, compact/repair, and editing of every native Access property are not claimed as supported.
- Source builds require a Java 11+ JDK with `jlink`. The build now creates a trimmed platform-specific Java runtime alongside `access-engine/target/access-engine.jar`; electron-builder is configured to include both. A runtime build is not an installer build.
- Existing databases are never overwritten by the create command. Opening an Access database creates OpenAccess metadata tables in that file when needed; this adds metadata but does not migrate or copy existing records. Make a backup before editing important `.accdb` / `.mdb` files.
- Verification: the complete application build succeeds and all 7 automated checks pass, including creating, importing, exporting, and reopening a temporary `.accdb`. The Windows x64 NSIS installer also packages successfully. Linux installers are built by the tagged GitHub Actions workflow; the 1.0.3-to-1.0.4 in-place updater path has not been exercised on a clean installed client.

## Data transfer and runtime fixes (2026-12-08)
- Replaced comma-splitting CSV import with a quoted-field parser that supports commas, escaped quotes, and line breaks inside fields. CSV imports validate column counts, sanitize field names, and roll back on an error. Empty-table CSV exports now include column headers.
- JSON import accepts exported arrays, a single object, or an object containing a `records` / `data` array; it handles a UTF-8 BOM, multiple record shapes, and imports atomically in SQLite.
- The Windows Access import helper now reads DAO QueryDefs (name, SQL, and type) in addition to table records. Imported query SQL is stored in OpenAccess query metadata and surfaced in the import status. DAO availability and other query-read issues are reported as warnings.
- Java batch insertion reduces per-record bridge requests. The build now creates a platform-specific trimmed Java runtime and configures it as an application resource; no installer was built.
- Verification completed: all 7 automated checks pass, including a real temporary `.accdb` create/import/export/reopen flow using the generated runtime. A separate DAO check extracted a saved `SELECT` QueryDef from a disposable Access-format file (1 query, 0 warnings) and confirmed internal `_OA_` tables are omitted. The UI dialogs were not driven manually and no installer was built, so release packaging remains unverified.
- JSON/CSV imports infer field types and use Long Text for large values; importing into an existing 255-character Short Text field safely widens it while preserving existing rows. Regression coverage reproduces the `SUPABASE_DUMP.POSTS` overflow case.

## Recent Bug Fix: Create Ribbon Buttons
- **Root Cause:** `handleNewTable` and `handleNewObject` in `src/App.tsx` called `window.prompt()`, which is unsupported in Electron's `BrowserWindow` and silently returned `null`/no-op.
- **Fix:** Replaced `window.prompt()` and `window.confirm()` with in-app React modal dialogs (`nameModal` and `confirmModal`) with `try/catch` error reporting to the status bar. All 6 Create buttons (`Table`, `Query Design`, `Form Design`, `Report Design`, `Macro`, `Module`) now open the modal, persist to SQLite, refresh the Navigation Pane, and open the corresponding designer tab.

## Completed Features
- Electron desktop shell with `contextIsolation: true`, `nodeIntegration: false`, `sandbox: true`
- SQLite database engine (`engine/dbEngine.mjs`) using Node.js built-in `node:sqlite`
- Full Ribbon UI (`File`, `Home`, `Create`, `External Data`, `Database Tools`, `Help`)
- Left Navigation Pane with search, collapsible groups, and object management
- Table Designer, Datasheet View, Query Editor, Form View, Report Print/PDF Preview, Macro Builder, Module Editor, and Relationships View
- CSV Import/Export, Database Backup, and Compact & Repair
- Light and Dark themes
- Access-style File backstage, quick-access controls, and initial Form and Report design views
- Database home after opening a file, with table/object counts, guided creation cards, empty-state instructions, and direct datasheet/design access
- Collapsible Navigation Pane with an F11 keyboard shortcut
- Refined form designer with a field palette, canvas preview, captions, control-type selection, and reordered controls
- Bound Split Form view with synchronized record selection, a scrollable datasheet, and stacked / side-by-side layouts; its mode options were cross-checked against strings recovered from Access
- Updated OpenAccess Studio brand mark in the title bar, backstage, welcome screen, and admin view
- Table design saves now rebuild within a transaction and copy data for fields with matching names; changes that remove columns require a clear in-app confirmation
- Time-aware File screen greeting; report pages load 100 rows at a time, and print/PDF actions prepare the complete report only when requested
- Large query previews stop after 250 rows and disclose the preview limit; datasheet search is debounced to keep typing responsive
- Heavy workspace panes are memoized so status-bar updates don't rerender table, query, form, and report editors
- Legacy Windows Access import copies `.accdb` / `.mdb` tables and records through ACE into the current database; direct Access-file opening is now available in the 1.0.4 preview above
- Supabase Auth registration/sign-in with a protected Admin view for registered cloud users and submitted reviews
- Reviews are stored in `openaccess_reviews`; RLS allows public inserts with field validation and restricts review reads to the verified owner admin role. The URL and publishable key are configured in ignored `.env.local`.
- Removed the previous renderer-side raw-key fetch path and clear its legacy localStorage values on startup; the app uses only a publishable key and never embeds a secret key

## Incomplete / Planned Features
- Native Access forms, reports, queries, macros, modules, VBA, and full Access feature compatibility
- Import of Access queries, forms, reports, macros, modules, relationships, attachments, and other complex Access field types
- Visual drag-and-drop Query Builder & Form Control Palette
- Full VBA-compatible runtime (currently provides an independent module editor)

## Known Limitations
- SQLite is the active storage backend; Access imports create or add tables in an `.oadb` file. Table structures are mapped to SQLite types, and unsupported complex Access objects are not copied.
- Access import requires Windows and a working Microsoft Access Database Engine (ACE) provider compatible with the app's architecture.
- Existing OpenAccess local accounts and reviews are not automatically uploaded to Supabase; cloud Auth accounts start separately and old reviews need a deliberate import if desired.

## Access Binary Analysis
- Ghidra 12.2 imported the installed 64-bit `MSACCESS.EXE` into the persistent project at `D:\REA\ghidra-projects\OpenAccessStudioAccess.gpr`.
- Two auto-analysis passes were run against that saved program with a 15-minute per-file limit and saved partial results. A later pass completed successfully in 496 seconds and saved the updated analysis.
- The initial timeouts were Ghidra's per-file analysis deadline, not crashes. The first pass spent about 814 seconds in Call-Fixup Installer; after those results were saved, the later pass finished in 496 seconds.
- A read-only Ghidra script wrote `D:\REA\ghidra-projects\OpenAccessStudioAccess-overview.txt`: 46,714 recovered functions, including 4,117 with non-default names, and Access UI/settings strings such as Split Form orientation, datasheet formatting, and form/report/query permissions. No Access PDB was found, so function labels and decompilation are not equivalent to source code.
- REA 7.0's built-in PE unwind reader independently identified the same executable as x86-64 PE32+ (SHA-256 `15b00032f0c86ffad1afb7ef7744b20f9d2ae449b7103bac40f176ad16063cc1`), with 37,112 primary function entries and 313 chained entries in its exception directory. This count excludes leaf functions with no unwind entry.
- REA 7.0 on Windows cannot open a caller-selected existing Ghidra project; that feature is supported only by its Linux/macOS launch path. Removed the unsupported project-path keys from REA's persisted configuration. The Ghidra project is saved and auto-analysis succeeded in Ghidra's native headless runner.

## Workspace and release hardening (2026-12-07)
- Added a visible Datasheet / Design segmented switch above the active table editor, plus `Ctrl+Shift+D`; both open the existing per-table view tabs.
- REA's Electron analysis found one BrowserWindow, a single contextBridge with 39 exposed API members and 39 main IPC handlers. Static pairing remained ambiguous, so those counts are structural observations rather than proof of runtime behavior.
- REA's first release exposure audit found 31 dependency source maps with embedded source. Electron Builder now excludes source maps, and the rebuilt ASAR contains zero `.map` paths. The follow-up audit skipped package members and marks source-map checks unknown; see [research notes](research/access-analysis-notes.md) for exact coverage and limitations.
- Added a Help-tab manual update check, download status/progress and restart-to-install, with startup and six-hour update checks for Windows NSIS and Linux AppImage. Linux `.deb` updates are clearly reported as manual.
- Fixed the release workflow to attach Linux `latest-linux.yml` and sequence the Windows upload after Linux creates/updates the release. The 1.0.2 → 1.0.3 download/install upgrade remains unverified until a 1.0.3 release is approved and published.
- Restricted Windows packaging to NSIS and produced a local, unpublished 1.0.3 preview installer in `release`. GitHub Releases remain unchanged.
- The previous Ghidra overview's recorded executable hash differs from the currently installed Access executable. Do not attribute its recovered function/string inventory to the current binary until the fresh REA/Ghidra search confirms its target and finishes.

## Access workflow and first-run appearance (2026-12-07)
- Added a selectable Aviation Dark theme as the first-run default; Classic Light and Classic Dark remain available. Existing saved light/dark preference values are preserved.
- Added a regression guard around SQLite database creation/opening: creation now uses exclusive file creation and refuses an existing path; failed setup/open leaves the previously active connection untouched.
- TypeScript compilation and Vite production build passed. The engine integration suite now has two passing tests, including existing-file preservation and active-database retention after failed create/open.
- Windows UI accessibility inspection verified Access Backstage Home and New: Home/New/Open/Account/Options, the time-sensitive greeting, blank database and template list, and recent database list. No recent database was opened. The second visible Access window was minimized during follow-up; UI activation was stopped when the desktop helper detected user input.
- Full Access workspace mapping (ribbon contexts, table/query/form/report designers, relationships and import/export) remains in progress; the Access Home/New observations alone are not enough to claim UI parity.
- Live Access workspace inspection of the user's blank Database5 verified table-context ribbon tabs, field data type/property commands, Datasheet/Design view actions, record navigation/search, navigation-pane filtering/groups, and document tabs. UIA activation of additional ribbon states was blocked because Windows returned no clickable geometry; this is not full parity evidence.
- Current installed Access binary resource inventory was collected with REA: 2,222 entries / 1,104 resources, including UIFILE resource paths. These resource payloads remain opaque and do not prove runtime UI behavior. Evidence stays outside the repository at `D:\REA\rea-temp\OpenAccessStudio-research\access-pe-resources-20261207.json`.

## Admin sign-in and 1.0.3 release readiness (2026-12-07)
- Supabase Auth inspection found the owner account exists but is still unconfirmed (`Confirmed` is blank). Email/password login must be completed after opening a Supabase confirmation link; the app now offers a resend action when Auth reports an unconfirmed email.
- Added the previously referenced but missing `202612060001_admin_portal.sql` migration. It assigns the admin claim only to the confirmed owner address, synchronizes profiles, and grants row-level protected profile reads. Apply this migration and `202612070001_reviews.sql` in the intended Supabase project before relying on cloud Admin data.
- Admin sign-in now remains separate from ordinary user registration and explains the distinction between invalid credentials and a valid account without the admin claim. Password recovery is available in the dialog.
- Update notices appear in the workspace for Windows and Linux AppImage builds, with a download progress bar and install/restart action. Linux `.deb` remains a manual update path.
- Release v1.0.3 must include the Windows installer, Linux AppImage, Linux `.deb`, `latest.yml`, `latest-linux.yml`, and Windows blockmap. Full cross-platform upgrade testing still requires the published assets and an installed 1.0.2 client.
- REA inventoried the current `dist` build and parsed its selected bundled renderer JS into a partial static app graph (one source analyzed, one left outside scope). This is source structure evidence, not runtime assurance; details and IDs are in [research notes](research/access-analysis-notes.md).
- A fresh isolated preview profile visually confirmed the Aviation Dark first-run theme, `Good evening` time-based greeting, and appearance selector. On a disposable `.oadb`, manually created `FlightLog`, renamed a field in Design View, saved the schema, and switched to Datasheet View. That live pass found and fixed a stale-datasheet bug after adding the first record. In the rebuilt app, reopening the database showed the persisted `OA204` row, then adding `OA205` immediately changed the count from 1 to 2 and displayed both records without manual refresh. The temporary database is `C:\Users\Samay Ghosh\AppData\Local\Temp\OpenAccessStudio-Workflow-20261207.oadb`.
