# OpenAccess Studio

**Created by Captain Samay**

An independent, SQLite-backed Windows desktop database development environment inspired by Microsoft Access, built with **Electron**, **React**, **TypeScript**, and **Node.js `node:sqlite`**.

## How to Use
1. **Launch:** Double-click **OpenAccess Studio** on your Desktop (or run `run-openaccess.bat`).
2. **Create or Open a Database:** Use the **File** screen to create a `.oadb` database or open an existing `.oadb` / SQLite file. Choosing an `.accdb` or `.mdb` imports its tables and records into a new `.oadb` copy.
3. **Create Tables:** Go to the **Create** ribbon tab → click **Table**, enter a table name, define fields/types/primary keys in **Table Design**, and click **Save Design**. Switch to **Datasheet View** to add, edit, sort, or filter records.
4. **Create Queries:** Go to **Create → Query Design**, select a table, fields, criteria, and sorting (or switch to **SQL View**), then click **Run** and **Save Query**.
5. **Create Forms & Reports:** Use **Create → Form Design** to bind a table and navigate/edit records, or **Create → Report Design** to build a report. Previews show 100 records per page; Print and Export PDF include the full report.
6. **Macros & Modules:** Use **Create → Macro** to automate `ShowMessage`, `OpenTable`, `OpenForm`, `OpenReport`, or `RunQuery`, and **Create → Module** to edit and save code modules.
7. **Import / Export & Tools:** Use **External Data** for CSV, JSON, Excel, and Access table imports, plus CSV/JSON/Excel exports. **Database Tools** includes **Relationships** and **Compact & Repair**.

## Features
- **Office-Style Ribbon:** `File`, `Home`, `Create`, `External Data`, `Database Tools`, and `Help` tabs with working commands.
- **Appearance:** Aviation Dark is the first-run default, with Classic Light and Classic Dark selectable in the title bar. Previously saved light/dark choices remain honored.
- **Database workspace:** Opening a database shows a workspace dashboard with object counts, guided creation actions, and direct links to table datasheets and designers.
- **Navigation Pane:** Categorized object explorer (`Tables`, `Queries`, `Forms`, `Reports`, `Macros`, `Modules`) with search, Design/Datasheet views, and delete actions. Press **F11** to collapse or expand it.
- **Table Designer & Datasheet View:** Create/modify tables with Access field types (`Short Text`, `Long Text`, `Number`, `Large Number`, `Date/Time`, `Currency`, `AutoNumber`, `Yes/No`, `Hyperlink`, `Attachment`, `Calculated`) and edit records inline. Saving a design migrates matching columns and records in a transaction; removed-column data is called out before saving.
- **Query System:** SQL editor and execution engine with result grid and saved query objects.
- **Responsive large-data views:** Datasheet records are paged, filtered, counted, and sorted in SQLite, with 200 records loaded at a time; search applies across the full table. Report rows are paged in SQLite; query previews cap at 250 rows with a clear notice.
- **Form & Report Designers:** The form designer provides a field palette, canvas preview, editable captions/control types, and reorder controls. Bound forms support record navigation/editing and a synchronized Split Form with a datasheet and stacked or side-by-side layout; reports are printable and exportable as PDF.
- **Macro & Module Editors:** Sandboxed macro action builder and module code editor.
- **External Data & Utilities:** CSV import/export, database backup, relationships, and Compact & Repair (`VACUUM` + `PRAGMA integrity_check`).
- **Microsoft Access import:** On Windows with the matching Microsoft Access Database Engine (ACE) provider installed, import `.accdb` / `.mdb` tables and records into OpenAccess. The original Access file stays unchanged; Access forms, reports, queries, macros, VBA, and complex attachment fields are not imported.
- **Cloud accounts and reviews (optional):** Supabase Auth registration and an admin-only view of registered users and submitted reviews. Reviews are stored in Supabase; only the verified project owner can read them. The build contains only the Supabase project URL and publishable key.

## Supabase Cloud Setup
1. Copy `.env.example` to `.env.local` and set `VITE_SUPABASE_URL` to the project URL and `VITE_SUPABASE_PUBLISHABLE_KEY` to the project's publishable key. Never use a Supabase secret/service-role key in this desktop app.
2. Run `supabase/migrations/202612060001_admin_portal.sql` and `supabase/migrations/202612070001_reviews.sql` in the Supabase SQL Editor. The first migration creates the protected `openaccess_profiles` table and assigns the administrator role on the server. The second creates the review table: visitors can submit ratings/comments, but only the verified administrator can read them.
3. Register or sign in with `captainsamay@gmail.com` and confirm that email. The migration assigns the admin claim only to that verified address; sign out and back in after the migration so the role is included in your session. If sign-in reports an unconfirmed address, use **Resend verification email** in the Admin sign-in dialog.
4. Build and launch the app. Sign in with that administrator account and select **Admin** to view registered users and reviews. **Leave Review** submits the rating and comment to Supabase. A reviewer's email is optional.

Existing `.oadb` accounts and reviews remain local until you explicitly import them; passwords are never copied to Supabase.

## Local Development
```powershell
npm install
npm run build
npm start
```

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
- The 1.0.2-to-1.0.3 end-to-end upgrade path has not been exercised against a published 1.0.3 release. Do not treat the 1.0.3 local preview as a verified stable update release.
