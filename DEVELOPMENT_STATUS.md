# OpenAccess Studio — Development Status

**Created by Captain Samay**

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
- Windows `.accdb` / `.mdb` table and record import through the installed Microsoft ACE OLEDB provider into a new `.oadb` database or the currently open database
- Supabase Auth registration/sign-in with a protected registered-users Admin view; reviews are prepared as email drafts to the owner and do not appear in Admin
- The migration assigns admin to the verified owner email on the server. The project URL and publishable key are configured in ignored `.env.local`; the migration is required for cloud registrations inside the app, while review email drafts work without it
- Removed the previous renderer-side raw-key fetch path and clear its legacy localStorage values on startup; the app uses only a publishable key and never embeds a secret key

## Incomplete / Planned Features
- Direct editing of `.accdb` / `.mdb` files; current Access support copies tables and records into OpenAccess SQLite storage and leaves the source file unchanged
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
