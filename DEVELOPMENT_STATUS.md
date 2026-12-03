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

## Incomplete / Planned Features
- Native `.accdb` / `.mdb` import via Jackcess/UCanAccess bridge (not yet integrated)
- Visual drag-and-drop Query Builder & Form Control Palette
- Full VBA-compatible runtime (currently provides an independent module editor)

## Known Limitations
- SQLite is the sole active storage backend; Access-specific field metadata is stored in `_oa_field_meta`.
