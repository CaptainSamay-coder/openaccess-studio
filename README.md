# OpenAccess Studio

**Created by Captain Samay**

An independent desktop database development environment inspired by Microsoft Access, built with **Electron**, **React**, **TypeScript**, SQLite for legacy `.oadb` files, and a Java Access database bridge for `.accdb` files.

## How to Use
1. **Launch:** Double-click **OpenAccess Studio** on your Desktop (or run `run-openaccess.bat`).
2. **Create or Open a Database:** Use the **File** screen to create a blank Microsoft Access `.accdb` database, start from a Contacts / Task Tracker / Inventory table template, or open an existing `.accdb` / `.mdb` directly. Existing `.oadb` and SQLite files remain supported.
3. **Create Tables:** A new blank database opens an initial `Table1` in **Datasheet View**, with an AutoNumber `ID` field. Use **Click to Add** or **Table Fields** to add a typed column, or choose **Create → Table Design** to define fields and properties first. Use the **Table** contextual ribbon to switch Datasheet/Design View, refresh, rename, or delete the current table.
4. **Create Queries:** Go to **Create → Query Design**, select a table, fields, criteria, and sorting (or switch to **SQL View**), then click **Run** and **Save Query**.
5. **Create Forms & Reports:** Use **Create → Form Design** to bind a table and navigate/edit records, or **Create → Report Design** to build a report. Previews show 100 records per page; Print and Export PDF include the full report.
6. **Macros & Modules:** Use **Create → Macro** to automate `ShowMessage`, `OpenTable`, `OpenForm`, `OpenReport`, or `RunQuery`, and **Create → Module** to edit and save code modules.
7. **Import / Export & Tools:** Use **External Data** for CSV, JSON, Excel, and Access table imports, plus CSV/JSON/Excel exports. **Database Tools** includes the **Database Documenter**, **Relationships**, and **Compact & Repair**.

## Features
- **Office-Style Ribbon:** `File`, `Home`, `Create`, `External Data`, `Database Tools`, and `Help` tabs, plus contextual `Table Fields` and `Table` tabs. The command search accepts implemented actions such as “create table” and “design view”.
- **Appearance:** Aviation Dark is the first-run default, with Classic Light, Classic Dark, and the ivory-and-purple 6–7 meme theme selectable in the title bar. Previously saved choices remain honored.
- **Database workspace:** Opening a database with tables opens its first table directly in Datasheet View; a blank database creates and opens `Table1`. The database home remains accessible with object counts, guided creation actions, and direct links to datasheets and designers.
- **Navigation Pane:** Categorized object explorer (`Tables`, `Queries`, `Forms`, `Reports`, `Macros`, `Modules`) with an object-type filter, text search, Design/Datasheet views, and delete actions. Press **F11** to collapse or expand it.
- **Document tabs:** Right-click a tab to close it, close other tabs, or close all tabs. Form tabs retain their unsaved-change discard prompt during group closing.
- **Table Designer & Datasheet View:** Create/modify tables with supported Access-like field types and edit records inline. Datasheet columns include a `Click to Add` field menu, type-specific add actions, and real checkboxes for Yes/No fields; field defaults are persisted in both SQLite and native `.accdb` schemas. Common field validation rules (`>=`, `Between`, `In`, `Like`, `Is Null`, and chained And/Or conditions) are enforced on insert and edit; unsupported expressions are rejected with a clear message. Saving a design migrates matching columns and records in a transaction for SQLite, and removed-column data is called out before saving.
- **Table Properties:** The Table contextual ribbon shows the open table's database path, live row count, fields, primary keys, saved relationships, and supported field properties. It is a read-only summary with direct links to Design View and the relationship designer.
- **Database Documenter:** Inspect searchable table schemas, live record counts, field properties, relationships, and saved query/form/report/macro/module definitions. Export a standalone script-free HTML report; unsupported native Access objects are clearly outside the report's scope.
- **Query System:** SQL editor and execution engine with result grid and saved query objects.
- **Visual Query Design:** Access-style field grid with Show, Sort, Criteria, Or, and optional Totals rows; build Group By, Sum, Count, Average, Min, Max, and filter-only fields, and select Inner/Left/Right joins for related tables. Switch to SQL View and run or save queries. Bracketed prompts such as `[Enter status:]` open a parameter dialog and bind values safely. Tables without a saved relationship are clearly identified as a Cartesian join.
- **Responsive large-data views:** Datasheet records are paged, filtered, counted, and sorted in SQLite, with 200 records loaded at a time; search applies across the full table. Report rows are paged in SQLite; query previews cap at 250 rows with a clear notice.
- **Form & Report Designers:** The form designer provides a field palette, canvas preview, editable captions/control types, and reorder controls. Bound forms support record navigation/editing and a synchronized Split Form with a datasheet and stacked or side-by-side layout; reports are printable and exportable as PDF.
- **Macro & Module Editors:** Sandboxed macro action builder and module code editor.
- **External Data & Utilities:** CSV import/export, SQLite-consistent database snapshots, relationships, and Compact & Repair. The File page also creates a standalone database copy and opens a prefilled email or WhatsApp message; attach the saved `.accdb` / `.oadb` file yourself before sending. OpenAccess/SQLite files use SQLite's online backup API for snapshots and `VACUUM` + `PRAGMA integrity_check` for Compact & Repair; `.accdb` / `.mdb` files are compacted through DAO, which requires Windows with Microsoft Access or the Access Database Engine installed, keeps a `<name>.accdb.pre-compact-<timestamp>.bak` copy, and reopens the database afterwards.
- **Access database files:** Create new `.accdb` files and open/edit `.accdb` and `.mdb` tables directly on Windows and Linux through UCanAccess/Jackcess. Large Number values beyond JavaScript's exact integer range are carried as decimal strings through datasheets and query results. OpenAccess-specific forms, reports, macros, modules, and other object definitions are stored in `_OA_` metadata tables inside the same file; this does not create native Access forms, reports, macros, or VBA. Some advanced Access field types, expressions, and database features are not fully supported. Back up important Access files before editing them with any third-party tool.
- **Access import command:** The separate **Import Access Database** workflow copies table records, saved query SQL, and supported relationships into the currently open database. On Windows it reads using ACE OLEDB when available and falls back to Microsoft Access DAO automation if the provider is unavailable. Imported queries are OpenAccess query objects and are not native Access QueryDefs; unsupported objects and relationships appear in the import summary. Use **Open** to work directly with an `.accdb` / `.mdb` file cross-platform.
- **Cloud accounts and reviews (optional):** Supabase Auth registration and an admin-only view of registered users and submitted reviews. Reviews are stored in Supabase; only the verified project owner can read them. The build contains only the Supabase project URL and publishable key.
- **Electron boundary:** IPC calls are accepted only from the app's top-level renderer at the expected local page or configured Vite development origin. External web links are sent to the system browser.
- **Appearance:** Includes Access-inspired burgundy/light styling, Aviation Dark, the 6–7 meme palette, and original OpenAccess Studio Flight Deck. VIP Aurora uses an 8-digit local PIN for a visual-only unlock and includes a Behind the Studio panel with project and compatibility notes. Set `VITE_VIP_THEME_PIN_SHA256` as a local build variable and as a GitHub Actions secret to enable the PIN in published builds; the app does not send it to a server and it does not authorize database or account access.

## Supabase Cloud Setup
1. Copy `.env.example` to `.env.local` and set `VITE_SUPABASE_URL` to the project URL and `VITE_SUPABASE_PUBLISHABLE_KEY` to the project's publishable key. Never use a Supabase secret/service-role key in this desktop app.
2. Run `supabase/migrations/202612060001_admin_portal.sql`, `supabase/migrations/202612070001_reviews.sql`, and `supabase/migrations/202612090001_owner_admin_auth_fix.sql` in the Supabase SQL Editor. The migrations create the protected users/reviews tables; the latest one repairs admin authorization by checking the signed-in, email-confirmed owner account directly in `auth.users` without exposing that table.
3. Sign in with `captainsamay@gmail.com` and the password for that existing Supabase account. The account must have a confirmed email. If sign-in reports an unconfirmed address, use **Resend verification email**; if the password is not accepted, use **Forgot password?**. After applying a migration, sign out and back in to get a fresh session.
4. Build and launch the app. Sign in with that administrator account and select **Admin** to view registered users and reviews. **Leave Review** submits the rating and comment to Supabase. A reviewer's email is optional. You can also view submitted rows directly in Supabase **Table Editor → public → openaccess_reviews**.

Existing `.oadb` accounts and reviews remain local until you explicitly import them; passwords are never copied to Supabase.

## Local Development
```powershell
npm install
npm run build
npm start
```

The build compiles the Access database bridge and creates a trimmed, platform-specific Java runtime. Building from source requires a Java 11+ JDK (including `jlink`) and downloads Maven on first use. Packaged applications include the runtime, so users do not need Java installed separately for `.accdb` / `.mdb` support.

## Automated Tests
```powershell
npm test
```

## Linux Installation & Running
1. Download the `.AppImage` or `.deb` from GitHub Releases (or GitHub Actions artifacts).
2. For **AppImage**:
   ```bash
   chmod +x OpenAccess-Studio-*.AppImage
   ./OpenAccess-Studio-*.AppImage
   ```
3. For **Debian/Ubuntu (`.deb`)**:
   ```bash
   sudo dpkg -i openaccess-studio_*.deb
   ```
4. Or run from source: `./run-openaccess.sh`.

## Updates

- Packaged Windows NSIS and Linux AppImage builds use the GitHub Releases feed configured through `electron-updater`, check at startup and every six hours, and expose a manual **Help → Check for Updates** action with download status and restart-to-install.
- The Linux release workflow also publishes `latest-linux.yml`, which the AppImage updater needs to locate a newer build.
- Linux `.deb` installations require manual replacement from a newer release; `electron-updater` does not update `.deb` packages.
- Release builds publish a Windows NSIS installer, Linux AppImage and `.deb`, plus platform updater metadata. Windows NSIS and Linux AppImage builds check and install updates in-app; Linux `.deb` updates remain manual. End-to-end updates from installed older releases still need testing against published release assets.
