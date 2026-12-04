# OpenAccess Studio

**Created by Captain Samay**

An independent, SQLite-backed Windows desktop database development environment inspired by Microsoft Access, built with **Electron**, **React**, **TypeScript**, and **Node.js `node:sqlite`**.

## How to Use
1. **Launch:** Double-click **OpenAccess Studio** on your Desktop (or run `run-openaccess.bat`).
2. **Create or Open a Database:** Click **New Blank Database** (or **File → New DB**) to create a `.oadb` SQLite database file.
3. **Create Tables:** Go to the **Create** ribbon tab → click **Table**, enter a table name, define fields/types/primary keys in **Table Design**, and click **Save Design**. Switch to **Datasheet View** to add, edit, sort, or filter records.
4. **Create Queries:** Go to **Create → Query Design**, select a table, fields, criteria, and sorting (or switch to **SQL View**), then click **Run** and **Save Query**.
5. **Create Forms & Reports:** Use **Create → Form Design** to bind a table and navigate/edit records, or **Create → Report Design** to preview and **Export PDF**.
6. **Macros & Modules:** Use **Create → Macro** to automate `ShowMessage`, `OpenTable`, `OpenForm`, `OpenReport`, or `RunQuery`, and **Create → Module** to edit and save code modules.
7. **Import / Export & Tools:** Use **External Data** for CSV/JSON import & export, and **Database Tools** for **Relationships** and **Compact & Repair**.

## Features
- **Office-Style Ribbon:** `File`, `Home`, `Create`, `External Data`, `Database Tools`, and `Help` tabs with working commands.
- **Navigation Pane:** Categorized object explorer (`Tables`, `Queries`, `Forms`, `Reports`, `Macros`, `Modules`) with search, Design/Datasheet views, and delete actions.
- **Table Designer & Datasheet View:** Create/modify tables with Access field types (`Short Text`, `Long Text`, `Number`, `Large Number`, `Date/Time`, `Currency`, `AutoNumber`, `Yes/No`, `Hyperlink`, `Attachment`, `Calculated`) and edit records inline.
- **Query System:** SQL editor and execution engine with result grid and saved query objects.
- **Form & Report Designers:** Bound form record navigation/editing and printable/PDF-exportable reports.
- **Macro & Module Editors:** Sandboxed macro action builder and module code editor.
- **External Data & Utilities:** CSV import/export, database backup, relationships, and Compact & Repair (`VACUUM` + `PRAGMA integrity_check`).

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
