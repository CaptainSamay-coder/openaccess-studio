<div align="center">
  <img src="public/app-icon.png" alt="OpenAccess Studio Logo" width="110" height="110" />
  <h1>OpenAccess Studio</h1>
  <p>
    <strong>A free, student-built independent desktop database application for Windows and Linux.</strong>
  </p>

  <p>
    <a href="https://github.com/CaptainSamay-coder/openaccess-studio/releases/latest">
      <img src="https://img.shields.io/github/v/release/CaptainSamay-coder/openaccess-studio?style=for-the-badge&color=2563eb&label=Latest%20Release" alt="Latest Release" />
    </a>
    <img src="https://img.shields.io/badge/Platform-Windows%20%7C%20Linux-0f172a?style=for-the-badge" alt="Platform: Windows | Linux" />
    <img src="https://img.shields.io/badge/Stack-Electron%20%2B%20React%20%2B%20Java-1e293b?style=for-the-badge" alt="Built with Electron + React + Java" />
    <a href="LICENSE.md">
      <img src="https://img.shields.io/badge/License-All%20Rights%20Reserved-b91c1c?style=for-the-badge" alt="License: All Rights Reserved" />
    </a>
  </p>

  <p>
    <a href="https://github.com/CaptainSamay-coder/openaccess-studio/releases/latest"><strong>⬇ Download Latest Release</strong></a>
    &nbsp;&nbsp;|&nbsp;&nbsp;
    <a href="#-screenshots"><strong>Screenshots</strong></a>
    &nbsp;&nbsp;|&nbsp;&nbsp;
    <a href="#-features"><strong>Features</strong></a>
    &nbsp;&nbsp;|&nbsp;&nbsp;
    <a href="#-installation"><strong>Installation</strong></a>
    &nbsp;&nbsp;|&nbsp;&nbsp;
    <a href="#-compatibility--limitations"><strong>Compatibility</strong></a>
    &nbsp;&nbsp;|&nbsp;&nbsp;
    <a href="https://github.com/CaptainSamay-coder/openaccess-studio/issues/new/choose"><strong>Report a Bug</strong></a>
  </p>
</div>

<br />

<div align="center">
  <table>
    <tr>
      <td align="center" width="33%">
        <h3>🎓 Why It Exists</h3>
        <p>Built by <strong>Captain Samay</strong> so students and educators can complete database assignments—including <code>.accdb</code> &amp; <code>.mdb</code> files—without needing a paid Microsoft Access license.</p>
      </td>
      <td align="center" width="33%">
        <h3>💻 Cross-Platform</h3>
        <p>Runs natively on <strong>Windows</strong> and <strong>Linux</strong> with a bundled, trimmed Java runtime—no separate Java or Microsoft Access installation required.</p>
      </td>
      <td align="center" width="33%">
        <h3>⚖️ Independent Software</h3>
        <p>OpenAccess Studio is an independent project and is <strong>not</strong> affiliated with, endorsed by, or an official product of Microsoft Corporation.</p>
      </td>
    </tr>
  </table>
</div>

---

<h2 id="-download">⬇ Download Latest Release</h2>

<table>
  <tr>
    <th>Platform</th>
    <th>Installer / Package</th>
    <th>Auto-Updates</th>
  </tr>
  <tr>
    <td><strong>Windows</strong></td>
    <td><code>OpenAccess-Studio-Setup-&lt;version&gt;.exe</code> (NSIS Installer)</td>
    <td>✅ Built-in (<code>electron-updater</code>)</td>
  </tr>
  <tr>
    <td><strong>Linux (AppImage)</strong></td>
    <td><code>OpenAccess-Studio-*.AppImage</code></td>
    <td>✅ Built-in (<code>electron-updater</code>)</td>
  </tr>
  <tr>
    <td><strong>Linux (Debian / Ubuntu)</strong></td>
    <td><code>openaccess-studio_*.deb</code></td>
    <td>Manual update via new release</td>
  </tr>
</table>

<p align="center">
  <a href="https://github.com/CaptainSamay-coder/openaccess-studio/releases/latest">
    <img src="https://img.shields.io/badge/Download%20from-GitHub%20Releases-2563eb?style=for-the-badge&logo=github" alt="Download from GitHub Releases" />
  </a>
</p>

---

<h2 id="-screenshots">📸 Screenshots</h2>

<div align="center">
  <table>
    <tr>
      <td align="center" width="50%">
        <img src="docs/screenshots/home-screen.png" alt="OpenAccess Studio Home Screen" />
        <br />
        <strong>Home Screen &amp; Templates</strong>
        <br />
        <sub>Aviation Dark theme with Blank, Contacts, Task tracker, and Inventory templates plus recent databases.</sub>
      </td>
      <td align="center" width="50%">
        <img src="docs/screenshots/datasheet-view.png" alt="OpenAccess Studio Datasheet View" />
        <br />
        <strong>Datasheet View &amp; Navigation Pane</strong>
        <br />
        <sub>Editing an <code>.accdb</code> table inline with <code>Click to Add</code> columns and categorized object explorer.</sub>
      </td>
    </tr>
  </table>
</div>

<div align="center">
  <table>
    <tr>
      <td align="center">
        <img src="docs/screenshots/ribbon-create.png" alt="Create Ribbon Tab" />
        <br />
        <strong>Create Ribbon Tab</strong> — <sub>Tables, Query Wizard, Query Design, Forms, Reports, Macros, and Modules.</sub>
      </td>
    </tr>
    <tr>
      <td align="center">
        <img src="docs/screenshots/ribbon-table-fields.png" alt="Table Fields Ribbon Tab" />
        <br />
        <strong>Table Fields Contextual Tab</strong> — <sub>Add typed fields (<code>Short Text</code>, <code>Number</code>, <code>Currency</code>, <code>Date/Time</code>, <code>Yes/No</code>) and configure Properties &amp; Validation.</sub>
      </td>
    </tr>
    <tr>
      <td align="center">
        <img src="docs/screenshots/ribbon-table.png" alt="Table Ribbon Tab" />
        <br />
        <strong>Table Contextual Tab</strong> — <sub>Switch between Datasheet &amp; Design View, inspect Table Properties, refresh, rename, or delete tables.</sub>
      </td>
    </tr>
  </table>
</div>

---

<h2 id="-features">✨ Features</h2>

<table>
  <tr>
    <td valign="top" width="50%">
      <h3>🗂️ Workspace &amp; Navigation</h3>
      <ul>
        <li><strong>Office-Style Ribbon:</strong> <code>File</code>, <code>Home</code>, <code>Create</code>, <code>External Data</code>, <code>Database Tools</code>, and <code>Help</code> tabs, plus contextual <code>Table Fields</code> &amp; <code>Table</code> tabs and command search.</li>
        <li><strong>Navigation Pane:</strong> Categorized explorer (<code>Tables</code>, <code>Queries</code>, <code>Forms</code>, <code>Reports</code>, <code>Macros</code>, <code>Modules</code>) with filtering &amp; search (press <kbd>F11</kbd> to toggle).</li>
        <li><strong>Document Tabs:</strong> Multi-tab workspace with right-click close, close others, and close all.</li>
        <li><strong>Themes:</strong> Aviation Dark (default), Classic Light, Classic Dark, Flight Deck, and more.</li>
      </ul>
    </td>
    <td valign="top" width="50%">
      <h3>📊 Tables &amp; Data</h3>
      <ul>
        <li><strong>Datasheet &amp; Table Designer:</strong> Access-style field types, <code>Click to Add</code> columns, inline editing, and <code>Yes/No</code> checkboxes.</li>
        <li><strong>Validation Rules:</strong> Enforces <code>&gt;=</code>, <code>Between</code>, <code>In</code>, <code>Like</code>, <code>Is Null</code>, and chained <code>And</code>/<code>Or</code> conditions.</li>
        <li><strong>Large-Data Paging:</strong> 200 records per page in Datasheet View; 250-row cap on query previews.</li>
        <li><strong>Relationships &amp; Properties:</strong> Visual Relationships designer and read-only Table Properties summary.</li>
      </ul>
    </td>
  </tr>
  <tr>
    <td valign="top" width="50%">
      <h3>🔍 Queries, Forms &amp; Reports</h3>
      <ul>
        <li><strong>Visual Query Design:</strong> Field grid with <code>Show</code>, <code>Sort</code>, <code>Criteria</code>, <code>Or</code>, <code>Totals</code> (<code>Group By</code>, <code>Sum</code>, <code>Count</code>, <code>Average</code>, <code>Min</code>, <code>Max</code>), joins, and bracketed parameter prompts.</li>
        <li><strong>SQL View:</strong> Write, execute, and save SQL queries directly.</li>
        <li><strong>Form &amp; Report Designers:</strong> Field palette, canvas preview, bound navigation/editing, Split Forms, and printable/PDF-exportable Reports.</li>
      </ul>
    </td>
    <td valign="top" width="50%">
      <h3>🛠️ Automation &amp; Tools</h3>
      <ul>
        <li><strong>Macros &amp; Modules:</strong> Sandboxed macro builder (<code>ShowMessage</code>, <code>OpenTable</code>, <code>OpenForm</code>, <code>OpenReport</code>, <code>RunQuery</code>) and module code editor.</li>
        <li><strong>Import &amp; Export:</strong> CSV, JSON, and Excel import/export, plus <strong>Import Access Database</strong>.</li>
        <li><strong>Database Documenter:</strong> Searchable schemas and standalone script-free HTML report export.</li>
        <li><strong>Compact &amp; Repair:</strong> SQLite <code>VACUUM</code> + integrity check for <code>.oadb</code>; DAO compaction (with <code>.bak</code> backup) for <code>.accdb</code>/<code>.mdb</code> on Windows.</li>
      </ul>
    </td>
  </tr>
</table>

---

<h2 id="-installation">🚀 Installation</h2>

<details open>
  <summary><strong>Windows (NSIS Installer)</strong></summary>
  <ol>
    <li>Download <code>OpenAccess-Studio-Setup-&lt;version&gt;.exe</code> from <a href="https://github.com/CaptainSamay-coder/openaccess-studio/releases/latest">GitHub Releases</a>.</li>
    <li>Run the installer and follow the on-screen prompts.</li>
    <li>Launch <strong>OpenAccess Studio</strong> from the Desktop shortcut or Start Menu.</li>
  </ol>
</details>

<details>
  <summary><strong>Linux (AppImage &amp; .deb)</strong></summary>
  <p><strong>Option 1: AppImage (Recommended)</strong></p>

```bash
chmod +x OpenAccess-Studio-*.AppImage
./OpenAccess-Studio-*.AppImage
```

  <p><strong>Option 2: Debian / Ubuntu (<code>.deb</code>)</strong></p>

```bash
sudo dpkg -i openaccess-studio_*.deb
```
</details>

<details>
  <summary><strong>Running from Source (Developers)</strong></summary>
  <p>Requires <strong>Node.js 22+</strong> and a <strong>Java 11+ JDK</strong> (including <code>jlink</code>; Maven is downloaded on first build):</p>

```bash
npm install
npm run build
npm start
```

  <p>Run automated tests with <code>npm test</code>, or launch via <code>run-openaccess.bat</code> (Windows) / <code>./run-openaccess.sh</code> (Linux).</p>
</details>

---

<h2 id="-supported-formats">📁 Supported Formats</h2>

<table>
  <tr>
    <th>Format</th>
    <th align="center">Read / Edit</th>
    <th align="center">Create New</th>
    <th>Engine / Notes</th>
  </tr>
  <tr>
    <td><strong><code>.accdb</code></strong> (Microsoft Access)</td>
    <td align="center">✅</td>
    <td align="center">✅</td>
    <td>Cross-platform via UCanAccess / Jackcess Java bridge</td>
  </tr>
  <tr>
    <td><strong><code>.mdb</code></strong> (Legacy Access)</td>
    <td align="center">✅</td>
    <td align="center">❌</td>
    <td>Cross-platform via UCanAccess / Jackcess Java bridge</td>
  </tr>
  <tr>
    <td><strong><code>.oadb</code> / SQLite</strong></td>
    <td align="center">✅</td>
    <td align="center">✅</td>
    <td>Native SQLite engine</td>
  </tr>
  <tr>
    <td><strong>CSV / JSON / Excel</strong></td>
    <td align="center">Import &amp; Export</td>
    <td align="center">—</td>
    <td>Via <strong>External Data</strong></td>
  </tr>
</table>

---

<h2 id="-compatibility--limitations">⚠️ Compatibility &amp; Limitations</h2>

<ul>
  <li><strong>Not affiliated with Microsoft:</strong> OpenAccess Studio is independent software.</li>
  <li><strong>No native Access VBA execution:</strong> VBA macros and modules from <code>.accdb</code>/<code>.mdb</code> files are not executed.</li>
  <li><strong>Native Access Forms, Reports &amp; Macros:</strong> Not fully supported. OpenAccess-specific objects are stored in <code>_OA_</code> metadata tables inside the database file and do not create native Microsoft Access objects.</li>
  <li><strong>Advanced Access features:</strong> Some advanced field types, expressions, and database properties are unsupported. Always back up important files before editing.</li>
  <li><strong>Compact &amp; Repair on <code>.accdb</code>/<code>.mdb</code>:</strong> Uses DAO, which requires Windows with Microsoft Access or the Access Database Engine installed.</li>
</ul>

---

<h2 id="-technical-stack--architecture">🧱 Technical Stack &amp; Architecture</h2>

<table>
  <tr>
    <th>Layer</th>
    <th>Technology</th>
  </tr>
  <tr>
    <td><strong>Desktop Shell</strong></td>
    <td>Electron (<code>electron/main.cjs</code>) with strict IPC origin validation</td>
  </tr>
  <tr>
    <td><strong>Frontend UI</strong></td>
    <td>React 19, TypeScript, Vite, Lucide Icons</td>
  </tr>
  <tr>
    <td><strong>Access Bridge</strong></td>
    <td>Java 21 + UCanAccess / Jackcess (<code>access-engine/</code>) with trimmed <code>jlink</code> runtime</td>
  </tr>
  <tr>
    <td><strong>Local Engine</strong></td>
    <td>SQLite (<code>engine/</code>) for <code>.oadb</code> databases</td>
  </tr>
  <tr>
    <td><strong>Spreadsheets</strong></td>
    <td>SheetJS (<code>xlsx</code>) for Excel import/export</td>
  </tr>
  <tr>
    <td><strong>Optional Cloud</strong></td>
    <td>Supabase Auth &amp; Reviews (configured via <code>.env.local</code> with public URL &amp; publishable key only)</td>
  </tr>
</table>

---

<h2 id="-faq--troubleshooting">❓ FAQ &amp; Troubleshooting</h2>

<details>
  <summary><strong>Is OpenAccess Studio free?</strong></summary>
  <p>Yes. OpenAccess Studio is free to download and use.</p>
</details>

<details>
  <summary><strong>Do I need Microsoft Access or Java installed?</strong></summary>
  <p>No. Packaged Windows and Linux releases include everything needed, including a trimmed Java runtime for <code>.accdb</code> and <code>.mdb</code> support.</p>
</details>

<details>
  <summary><strong>Can I open my school <code>.accdb</code> assignment?</strong></summary>
  <p>Yes—you can open, view, and edit tables and run queries on <code>.accdb</code> and <code>.mdb</code> files. However, if your assignment requires native Microsoft Access VBA, native Access forms, or native Access reports, those features are not supported.</p>
</details>

<details>
  <summary><strong>AppImage won't launch on Linux?</strong></summary>
  <p>Ensure the file is executable: <code>chmod +x OpenAccess-Studio-*.AppImage</code>.</p>
</details>

---

<h2 id="-bug-reports--feature-requests">🐛 Bug Reports &amp; Feature Requests</h2>

<p>
  <a href="https://github.com/CaptainSamay-coder/openaccess-studio/issues/new?template=bug_report.yml">
    <img src="https://img.shields.io/badge/Report%20a-Bug-dc2626?style=for-the-badge&logo=github" alt="Report a Bug" />
  </a>
  &nbsp;
  <a href="https://github.com/CaptainSamay-coder/openaccess-studio/issues/new?template=feature_request.yml">
    <img src="https://img.shields.io/badge/Request%20a-Feature-16a34a?style=for-the-badge&logo=github" alt="Request a Feature" />
  </a>
</p>

<p><sub>Please do <strong>not</strong> attach databases containing personal, private, or sensitive information to public GitHub issues.</sub></p>

---

<div align="center">
  <p><strong>Developed by Captain Samay</strong></p>
  <p><sub>Copyright © 2026 Captain Samay. All rights reserved. See <a href="LICENSE.md">LICENSE.md</a> for full terms.</sub></p>
</div>
