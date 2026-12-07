# Access and REA findings

## Microsoft Access

- The installed application observed on this computer is `C:\Program Files\Microsoft Office\root\Office16\MSACCESS.EXE`. Its current SHA-256 is `6a91fd1b93a41e85dd7cc960143957e93042fce704ca2db81988020ce8039f48`.
- A live screen inspection showed Access's Backstage navigation (Home, New, Open, Account and Options), time-based greeting, blank database and template choices, and recent-database list. No personal database was opened or modified.
- The prior saved Ghidra overview is copied to [ghidra-access-overview.txt](ghidra-access-overview.txt). It records 46,714 recovered functions and 4,117 non-default names, plus strings for datasheet formatting, form/report/query settings and split-form orientation. The older recorded PE hash differs from the current executable, so treat those detailed findings as historical until the fresh current-binary search finishes. Ghidra output is not Microsoft's source code; no Access PDB was found in that earlier analysis.

## REA analysis of OpenAccess Studio

- REA 7.0's JavaScript/Electron analyzer inspected the packaged `app.asar` using an exact three-file selection (`electron/main.cjs`, `electron/preload.cjs`, and the renderer bundle). It parsed 3 files, recorded 88 findings, and reported one BrowserWindow, one contextBridge API, 39 exposed bridge members, and 39 main IPC handlers. The scope intentionally excluded 4,156 other packaged files.
- A focused semantic run on `electron/main.cjs` and `electron/preload.cjs` recorded 100 findings and found 39 literal renderer IPC transmissions and 39 main handlers. REA marked the pairings ambiguous; this is an analysis limitation, not proof of a broken IPC channel. Runtime behavior still needs separate scenario testing.
- REA's release exposure audit found 31 dependency source maps containing embedded sources in the first package. Electron Builder now excludes `*.map` files from the packaged app. The rebuilt ASAR inventory contains zero `.map` entries. In the follow-up exposure audit, source-map checks were `unknown` because the analyzer skipped many package members; the direct complete ASAR path listing is the evidence that none remain.
- REA's Windows native-UI capture route is unavailable on this host because that provider requires macOS. Access's visible Home screen was inspected through the desktop UI instead. No screenshots of private databases were collected.

## Changes guided by the findings

- Added a visible, selected-state Datasheet / Design view switch directly above the active table workspace. Both choices activate the existing document tabs, preserving each view's separate editor state.
- Added `Ctrl+Shift+D` to switch between the active table's Datasheet and Design views. It does not intercept typing in text inputs, textareas, selects or content-editable controls.
- Removed the unused AppX packaging target from the Windows build configuration; the release workflow builds the configured NSIS installer.
- Excluded dependency source maps from packaged releases based on REA's exposure finding.
- Added a Help-tab manual updater action, update status/progress and restart-to-install; packaged Windows and AppImage builds now check at startup and every six hours. Linux `.deb` installs report the manual update path.
- Updated the release workflow to publish Linux `latest-linux.yml` metadata and make the Windows job wait for the Linux release-creation job, avoiding a first-release upload race.

## Verification

- `npm test` equivalent local Vitest run: 1 test file and 1 engine integration test passed.
- TypeScript compilation and Vite production build passed after the view switch was added.
- Windows x64 NSIS packaging completed locally with publishing disabled. See the `release` folder for the local preview installer; it has not been uploaded or published.
- The packaged updater's 1.0.2-to-1.0.3 download-and-install flow has not been verified because 1.0.3 has not been published.
- Linux AppImage / `.deb` packaging remains delegated to the existing GitHub Actions Linux job and was not rebuilt on this Windows host.

## Current Access workspace inspection (2026-12-07)

- The user created a blank `Database5.accdb` in `C:\Users\Samay Ghosh\OneDrive\Documents`. We inspected its live Access accessibility tree; we did not create or modify objects in it.
- Observed contextual `Table Fields` and `Table` ribbon tabs, a `View` split button, Short Text / Number / Currency / Date & Time / Yes/No field commands, field properties and validation controls, the status-bar `Datasheet View` and `Design View` buttons, record navigation/search, navigation-pane search and object groups, and document tabs. This is direct UI evidence for an active blank table, not evidence for every designer or workflow.
- The UIA tree was readable but Windows provided no clickable coordinate geometry, so ribbon tab activation and further workflow exploration could not be completed in this pass.
- A follow-up used Access's real Alt key tips to select the Create tab. The ribbon exposed Table / Table Design, Query Wizard / Query Design / SQL Query, Form / Form Design / Blank Form / Form Wizard, Report / Report Design / Blank Report / Report Wizard / Labels, and Macro / Module / Class Module / Visual Basic. This is observed command inventory, not a completed interaction test of each command.

## Current REA evidence (2026-12-07)

- `inspect-pe-resources` examined the current installed `MSACCESS.EXE` (SHA-256 `6a91fd1b93a41e85dd7cc960143957e93042fce704ca2db81988020ce8039f48`): 2,222 resource entries and 1,104 resources, including 108 directory paths under `UIFILE`. Payloads (apart from icon-group relationships) remain opaque; this identifies resource organization only and does not reconstruct the runtime ribbon. Full evidence is retained at `D:\REA\rea-temp\OpenAccessStudio-research\access-pe-resources-20261207.json` (REA evidence `ev_c523419c7f58696d14505fc9e341c07e2393705d839638d52e7441a591ef44e5`).
- `inspect-artifact dist` inventoried all 32 entries in the current renderer build. `analyze-javascript-application dist --artifact-format directory --source-path assets/index-CRqxEE06.js --semantic-analysis structure-only` parsed the selected bundled renderer source and reconstructed a partial static application graph. One inventoried source file was intentionally left unanalyzed; static parsing is not runtime verification. Evidence is saved outside the repository at `D:\REA\rea-temp\OpenAccessStudio-research\oas-js-analysis-20261207.json` (analysis evidence `ev_2a83d0f65604fb67a0656b990dbaf68c88d7af293240ca4211c4af6ec190ac40`).
- REA's native UI capture provider is unavailable on Windows; the visible app was inspected with desktop accessibility controls. No payload extraction, proprietary code reuse, or branding reuse was performed.
- The current build's first-run appearance was inspected in a separate Electron profile: Aviation Dark, the selected appearance dropdown, and `Good evening` were visible. A manual OpenAccess Studio workflow created a temporary SQLite `.oadb`, changed a table field in Design View, saved the design, added a record, closed/reloaded the renderer, reopened the database, and confirmed the record persisted. After fixing the stale datasheet count on inserts, adding the next record displayed both rows and updated the count immediately without using Refresh. The throwaway database is `C:\Users\Samay Ghosh\AppData\Local\Temp\OpenAccessStudio-Workflow-20261207.oadb`.
