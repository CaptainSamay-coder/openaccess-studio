const { app, BrowserWindow, ipcMain, dialog, shell, Menu } = require('electron');
const { autoUpdater } = require('electron-updater');
const path = require('node:path');
const fs = require('node:fs');
const os = require('node:os');
const { spawn } = require('node:child_process');
const { isTrustedRendererEvent, isTrustedRendererUrl } = require('./ipcSecurity.cjs');

let engine = null;
let mainWindow = null;
let updateCheckPromise = null;
let updateTimer = null;
let updateDownloaded = false;
let pendingUpdateVersion = '';
let lastUpdateState = { status: 'idle' };
const appUserModelId = 'com.captainsamay.openaccessstudio';
const appIconPng = path.join(__dirname, '..', 'public', 'app-icon.png');
const appIconIco = path.join(__dirname, '..', 'public', 'app-icon.ico');

if (process.platform === 'win32') {
  app.setAppUserModelId(appUserModelId);
}

async function initEngine() {
  const { OpenAccessEngine } = await import('../engine/dbEngine.mjs');
  engine = new OpenAccessEngine();
}

async function createAccessEngine() {
  const { AccessDbEngine } = await import('../engine/accessDbEngine.mjs');
  return new AccessDbEngine();
}

async function useSqliteEngine() {
  if (!engine?.db || typeof engine.db.exec !== 'function') {
    if (engine?.closeDatabase) await engine.closeDatabase();
    await initEngine();
  }
}

// Packaged builds keep app code in app.asar, which PowerShell cannot open. Scripts
// listed in electron-builder's asarUnpack live beside it in app.asar.unpacked.
function electronResourcePath(fileName) {
  const packagedDirectory = __dirname.includes('app.asar')
    ? __dirname.replace('app.asar', 'app.asar.unpacked')
    : __dirname;
  const candidates = [
    path.join(packagedDirectory, fileName),
    path.join(__dirname, fileName),
    path.join(process.resourcesPath || '', 'electron', fileName)
  ];
  return candidates.find((candidate) => fs.existsSync(candidate)) || candidates[0];
}

function readAccessDatabase(databasePath) {
  if (process.platform !== 'win32') {
    throw new Error('Microsoft Access database import is currently available on Windows with the Access Database Engine installed.');
  }
  const importScript = electronResourcePath('importAccess.ps1');
  const tempDirectory = fs.mkdtempSync(path.join(os.tmpdir(), 'openaccess-import-'));
  const outputPath = path.join(tempDirectory, 'access-data.json');
  return new Promise((resolve, reject) => {
    const child = spawn('powershell.exe', [
      '-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', importScript,
      '-DatabasePath', databasePath, '-OutputPath', outputPath
    ], { windowsHide: true });
    let stderr = '';
    child.stderr.setEncoding('utf8');
    child.stderr.on('data', (chunk) => { stderr += chunk; });
    child.on('error', (error) => {
      fs.rmSync(tempDirectory, { recursive: true, force: true });
      reject(new Error(`Could not start the Access import helper: ${error.message}`));
    });
    child.on('close', (code) => {
      try {
        if (code !== 0 || !fs.existsSync(outputPath)) {
          throw new Error(stderr.trim() || `Access import helper exited with code ${code}.`);
        }
        const json = fs.readFileSync(outputPath, 'utf8').replace(/^\uFEFF/, '');
        resolve(JSON.parse(json));
      } catch (error) {
        reject(error);
      } finally {
        fs.rmSync(tempDirectory, { recursive: true, force: true });
      }
    });
  });
}

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1380,
    height: 880,
    minWidth: 1024,
    minHeight: 680,
    title: 'OpenAccess Studio',
    icon: process.platform === 'win32' ? appIconIco : appIconPng,
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true
    }
  });

  if (process.platform !== 'darwin') mainWindow.setMenuBarVisibility(false);

  if (process.platform === 'win32') {
    mainWindow.setAppDetails({ appId: appUserModelId, appIconPath: appIconIco });
  }

  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:\/\//i.test(url)) void shell.openExternal(url);
    return { action: 'deny' };
  });
  mainWindow.webContents.on('will-navigate', (event, url) => {
    if (isTrustedRendererUrl(url, process.env.VITE_DEV_SERVER_URL || '', path.join(__dirname, '..', 'dist', 'index.html'))) return;
    event.preventDefault();
    if (/^https?:\/\//i.test(url)) void shell.openExternal(url);
  });

  if (process.env.VITE_DEV_SERVER_URL) {
    mainWindow.loadURL(process.env.VITE_DEV_SERVER_URL);
  } else {
    mainWindow.loadFile(path.join(__dirname, '..', 'dist', 'index.html'));
  }
}

function registerTrustedIpc(channel, handler) {
  ipcMain['handle'](channel, (event, ...args) => {
    const appHtmlPath = path.join(__dirname, '..', 'dist', 'index.html');
    if (!isTrustedRendererEvent(event, mainWindow, process.env.VITE_DEV_SERVER_URL || '', appHtmlPath)) {
      throw new Error(`Rejected IPC request from an untrusted renderer for ${channel}.`);
    }
    return handler(event, ...args);
  });
}

function publishUpdateState(state) {
  lastUpdateState = state;
  if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.send('app:update-state', state);
}

function canUseAutoUpdater() {
  return process.platform === 'win32' || (process.platform === 'linux' && Boolean(process.env.APPIMAGE));
}

async function checkForUpdates() {
  if (!app.isPackaged) return { status: 'development' };
  if (!canUseAutoUpdater()) return { status: 'manual-install' };
  if (updateCheckPromise) return updateCheckPromise;

  updateCheckPromise = autoUpdater.checkForUpdates().then((result) => {
    if (!result) return { status: 'checking' };
    return {
      status: result.isUpdateAvailable ? 'available' : 'current',
      version: result.isUpdateAvailable ? result.updateInfo?.version : app.getVersion(),
    };
  }).catch((error) => ({ status: 'error', message: error?.message || 'Could not check for updates.' }))
    .finally(() => { updateCheckPromise = null; });
  return updateCheckPromise;
}

function startUpdateChecks() {
  if (!app.isPackaged || !canUseAutoUpdater()) return;
  autoUpdater.autoDownload = true;
  autoUpdater.autoInstallOnAppQuit = true;
  autoUpdater.on('checking-for-update', () => publishUpdateState({ status: 'checking' }));
  autoUpdater.on('update-available', (info) => {
    pendingUpdateVersion = info.version || '';
    publishUpdateState({ status: 'available', version: pendingUpdateVersion });
  });
  autoUpdater.on('update-not-available', () => publishUpdateState({ status: 'current', version: app.getVersion() }));
  autoUpdater.on('download-progress', (progress) => publishUpdateState({ status: 'downloading', version: pendingUpdateVersion, percent: Math.round(progress.percent) }));
  autoUpdater.on('update-downloaded', (info) => {
    updateDownloaded = true;
    pendingUpdateVersion = info.version || pendingUpdateVersion;
    publishUpdateState({ status: 'downloaded', version: pendingUpdateVersion });
  });
  autoUpdater.on('error', (error) => publishUpdateState({ status: 'error', message: error?.message || 'The update check failed.' }));

  void checkForUpdates();
  updateTimer = setInterval(() => { void checkForUpdates(); }, 6 * 60 * 60 * 1000);
  updateTimer.unref?.();
}

app.whenReady().then(async () => {
  // The renderer owns the ribbon and File backstage. Electron's default menu bar
  // duplicates those commands and makes the desktop shell feel unlike a database IDE.
  if (process.platform !== 'darwin') Menu.setApplicationMenu(null);
  await initEngine();

  registerTrustedIpc('db:create', async (_e, filePath) => {
    if (!filePath) {
      const res = await dialog.showSaveDialog(mainWindow, {
        title: 'Create OpenAccess Database',
        defaultPath: 'MyDatabase.accdb',
        filters: [{ name: 'Microsoft Access database', extensions: ['accdb'] }, { name: 'OpenAccess / SQLite database', extensions: ['oadb', 'sqlite', 'db'] }]
      });
      if (res.canceled || !res.filePath) return null;
      filePath = res.filePath;
    }
    if (!path.extname(filePath)) filePath = `${filePath}.accdb`;
    const extension = path.extname(filePath).toLowerCase();
    if (extension === '.accdb') {
      const nextEngine = await createAccessEngine();
      const info = await nextEngine.createDatabase(filePath);
      if (engine?.closeDatabase) await engine.closeDatabase();
      engine = nextEngine;
      return info;
    }
    if (!['.oadb', '.sqlite', '.db'].includes(extension)) {
      throw new Error(`Unsupported database file extension “${extension}”. Create an .accdb or .oadb database.`);
    }
    await useSqliteEngine();
    return engine.createDatabase(filePath);
  });

  registerTrustedIpc('db:open', async (_e, filePath) => {
    if (!filePath) {
      const res = await dialog.showOpenDialog(mainWindow, {
        title: 'Open OpenAccess Database',
        properties: ['openFile'],
        filters: [
          { name: 'OpenAccess and SQLite databases', extensions: ['oadb', 'sqlite', 'db'] },
          { name: 'Microsoft Access databases', extensions: ['accdb', 'mdb'] }
        ]
      });
      if (res.canceled || !res.filePaths[0]) return null;
      filePath = res.filePaths[0];
    }
    if (/\.(accdb|mdb)$/i.test(filePath)) {
      const nextEngine = await createAccessEngine();
      const info = await nextEngine.openDatabase(filePath);
      if (engine?.closeDatabase) await engine.closeDatabase();
      engine = nextEngine;
      return info;
    }
    await useSqliteEngine();
    return engine.openDatabase(filePath);
  });

  registerTrustedIpc('app:get-version', () => app.getVersion());
  registerTrustedIpc('app:get-update-state', () => lastUpdateState);
  registerTrustedIpc('app:check-updates', () => checkForUpdates());
  registerTrustedIpc('app:install-update', () => {
    if (!updateDownloaded || !canUseAutoUpdater()) return false;
    autoUpdater.quitAndInstall(false, true);
    return true;
  });

  registerTrustedIpc('db:close', async () => { await engine.closeDatabase(); await initEngine(); return true; });
  registerTrustedIpc('db:info', () => engine.getDatabaseInfo());
  registerTrustedIpc('db:createTable', (_e, name, fields) => engine.createTable(name, fields));
  registerTrustedIpc('db:saveTableDesign', (_e, name, fields) => engine.saveTableDesign(name, fields));
  registerTrustedIpc('db:getTableSchema', (_e, name) => engine.getTableSchema(name));
  registerTrustedIpc('db:dropTable', (_e, name) => { engine.dropTable(name); return true; });
  registerTrustedIpc('db:renameTable', (_e, oldName, newName) => { engine.renameTable(oldName, newName); return true; });
  registerTrustedIpc('db:getRows', (_e, name, limit) => engine.getRows(name, limit));
  registerTrustedIpc('db:getDatasheetPage', (_e, name, limit, offset, sortBy, sortAsc, filter) => engine.getDatasheetPage(name, limit, offset, sortBy, sortAsc, filter));
  registerTrustedIpc('db:getRecordIndex', (_e, name, field, value) => engine.getRecordIndex(name, field, value));
  registerTrustedIpc('db:getReportPage', (_e, name, limit, offset, sortBy) => engine.getReportPage(name, limit, offset, sortBy));
  registerTrustedIpc('db:insertRow', (_e, name, row) => engine.insertRow(name, row));
  registerTrustedIpc('db:updateRow', (_e, name, rowid, patch, original) => engine.updateRow(name, rowid, patch, original));
  registerTrustedIpc('db:deleteRow', (_e, name, rowid, original) => engine.deleteRow(name, rowid, original));
  registerTrustedIpc('db:runSql', (_e, sql, params) => engine.runSql(sql, params));
  registerTrustedIpc('db:saveObject', (_e, kind, name, def, grp) => engine.saveObject(kind, name, def, grp));
  registerTrustedIpc('db:listObjects', () => engine.listObjects());
  registerTrustedIpc('db:deleteObject', (_e, kind, name) => { engine.deleteObject(kind, name); return true; });
  registerTrustedIpc('db:addRelationship', (_e, fT, fF, tT, tF, ri) => engine.addRelationship(fT, fF, tT, tF, ri));
  registerTrustedIpc('db:listRelationships', () => engine.listRelationships());
  registerTrustedIpc('db:deleteRelationship', (_e, id) => engine.deleteRelationship(id));
  registerTrustedIpc('db:createUser', (_e, u, p, r) => engine.createUser(u, p, r));
  registerTrustedIpc('db:authenticateUser', (_e, u, p) => engine.authenticateUser(u, p));
  registerTrustedIpc('db:changePassword', (_e, u, p) => engine.changePassword(u, p));
  registerTrustedIpc('db:listUsers', () => engine.listUsers());
  registerTrustedIpc('db:deleteUser', (_e, id) => engine.deleteUser(id));
  registerTrustedIpc('db:addReview', (_e, email, rating, comment) => engine.addReview(email, rating, comment));
  registerTrustedIpc('db:listReviews', () => engine.listReviews());
  registerTrustedIpc('db:compact', () => engine.compactAndRepair({ helperPath: electronResourcePath('compactAccess.ps1') }));
  registerTrustedIpc('db:saveDocumentation', async (_e, html, databaseName) => {
    if (typeof html !== 'string' || html.length > 12_000_000) throw new Error('The database documentation is empty or exceeds the 12 MB export limit.');
    if (!/^<!doctype html>/i.test(html.trimStart()) || /<\s*script\b/i.test(html) || !/Content-Security-Policy/i.test(html)) {
      throw new Error('The documentation export must be a self-contained HTML report without scripts.');
    }
    const safeName = String(databaseName || 'Database').replace(/[<>:"/\\|?*\x00-\x1f]/g, '_').trim().slice(0, 100) || 'Database';
    const res = await dialog.showSaveDialog(mainWindow, {
      title: 'Export Database Documentation',
      defaultPath: `${safeName}-documentation.html`,
      filters: [{ name: 'HTML document', extensions: ['html'] }]
    });
    if (res.canceled || !res.filePath) return null;
    fs.writeFileSync(res.filePath, html, 'utf8');
    return { path: res.filePath };
  });
  registerTrustedIpc('db:backup', async () => {
    const res = await dialog.showSaveDialog(mainWindow, {
      title: 'Backup Database',
      defaultPath: `backup-${Date.now()}${/\.accdb$/i.test(engine.dbPath || '') ? '.accdb' : '.oadb'}`,
      filters: [{ name: 'Database backup', extensions: ['accdb', 'oadb', 'sqlite'] }]
    });
    if (res.canceled || !res.filePath) return null;
    return engine.backupDatabase(res.filePath);
  });
  registerTrustedIpc('db:share', async (_e, method) => {
    if (!['email', 'whatsapp'].includes(method)) throw new Error('Choose email or WhatsApp to share this database.');
    const sourcePath = engine.dbPath;
    if (!sourcePath) throw new Error('Open a database before sharing it.');
    const extension = /\.accdb$/i.test(sourcePath) ? 'accdb' : 'oadb';
    const baseName = path.basename(sourcePath, path.extname(sourcePath));
    const res = await dialog.showSaveDialog(mainWindow, {
      title: 'Create a shareable database copy',
      defaultPath: `${baseName}-share.${extension}`,
      filters: [{ name: `${extension.toUpperCase()} database`, extensions: [extension] }]
    });
    if (res.canceled || !res.filePath) return null;
    if (path.resolve(res.filePath).toLowerCase() === path.resolve(sourcePath).toLowerCase()) {
      throw new Error('Choose a different file name so the open database is not overwritten.');
    }
    const result = await engine.backupDatabase(res.filePath);
    const fileName = path.basename(res.filePath);
    const message = `OpenAccess Studio database: ${fileName}. I have saved a copy for you; please attach it to this message.`;
    const target = method === 'whatsapp'
      ? `https://wa.me/?text=${encodeURIComponent(message)}`
      : `mailto:?subject=${encodeURIComponent(`OpenAccess Studio database: ${fileName}`)}&body=${encodeURIComponent(`${message}\n\nSaved copy: ${res.filePath}\n\nPlease attach the saved database file before sending.`)}`;
    await shell.openExternal(target);
    return { ...result, method, fileName };
  });
  registerTrustedIpc('db:exportCsv', async (_e, tableName) => {
    const csv = await engine.exportCsv(tableName);
    const res = await dialog.showSaveDialog(mainWindow, {
      title: `Export ${tableName} to CSV`,
      defaultPath: `${tableName}.csv`,
      filters: [{ name: 'CSV', extensions: ['csv'] }]
    });
    if (res.canceled || !res.filePath) return null;
    fs.writeFileSync(res.filePath, csv, 'utf8');
    return { path: res.filePath };
  });
  registerTrustedIpc('db:importCsv', async (_e, tableName) => {
    const res = await dialog.showOpenDialog(mainWindow, {
      title: 'Import CSV',
      properties: ['openFile'],
      filters: [{ name: 'CSV', extensions: ['csv'] }]
    });
    if (res.canceled || !res.filePaths[0]) return null;
    const csvText = fs.readFileSync(res.filePaths[0], 'utf8');
    const target = tableName || path.basename(res.filePaths[0], '.csv').replace(/[^A-Za-z0-9_]/g, '_');
    return engine.importCsv(target, csvText);
  });

  registerTrustedIpc('db:exportJson', async (_e, tableName) => {
    const json = await engine.exportJson(tableName);
    const res = await dialog.showSaveDialog(mainWindow, {
      title: `Export ${tableName} to JSON`,
      defaultPath: `${tableName}.json`,
      filters: [{ name: 'JSON', extensions: ['json'] }]
    });
    if (res.canceled || !res.filePath) return null;
    fs.writeFileSync(res.filePath, json, 'utf8');
    return { path: res.filePath };
  });

  registerTrustedIpc('db:importJson', async (_e, tableName) => {
    const res = await dialog.showOpenDialog(mainWindow, {
      title: 'Import JSON',
      properties: ['openFile'],
      filters: [{ name: 'JSON', extensions: ['json'] }]
    });
    if (res.canceled || !res.filePaths[0]) return null;
    const jsonText = fs.readFileSync(res.filePaths[0], 'utf8');
    const target = tableName || path.basename(res.filePaths[0], '.json').replace(/[^A-Za-z0-9_]/g, '_');
    return engine.importJson(target, jsonText);
  });

  registerTrustedIpc('db:exportPdf', async (_e, defaultName) => {
    const res = await dialog.showSaveDialog(mainWindow, {
      title: 'Export Report to PDF',
      defaultPath: `${defaultName || 'Report'}.pdf`,
      filters: [{ name: 'PDF', extensions: ['pdf'] }]
    });
    if (res.canceled || !res.filePath) return null;
    const pdfBuffer = await mainWindow.webContents.printToPDF({ printBackground: true });
    fs.writeFileSync(res.filePath, pdfBuffer);
    return { path: res.filePath };
  });

  registerTrustedIpc('db:exportExcel', async (_e, tableName) => {
    const buf = await engine.exportExcel(tableName);
    const res = await dialog.showSaveDialog(mainWindow, {
      title: `Export ${tableName} to Excel`,
      defaultPath: `${tableName}.xlsx`,
      filters: [{ name: 'Excel Workbook', extensions: ['xlsx'] }]
    });
    if (res.canceled || !res.filePath) return null;
    fs.writeFileSync(res.filePath, buf);
    return { path: res.filePath };
  });

  registerTrustedIpc('db:importExcel', async (_e, tableName) => {
    const res = await dialog.showOpenDialog(mainWindow, {
      title: 'Import Excel',
      properties: ['openFile'],
      filters: [{ name: 'Excel Workbook', extensions: ['xlsx', 'xls'] }]
    });
    if (res.canceled || !res.filePaths[0]) return null;
    const buf = fs.readFileSync(res.filePaths[0]);
    const target = tableName || path.basename(res.filePaths[0], path.extname(res.filePaths[0])).replace(/[^A-Za-z0-9_]/g, '_');
    return engine.importExcel(target, buf);
  });

  registerTrustedIpc('db:importAccess', async () => {
    const res = await dialog.showOpenDialog(mainWindow, {
      title: 'Import Microsoft Access tables',
      properties: ['openFile'],
      filters: [{ name: 'Microsoft Access databases', extensions: ['accdb', 'mdb'] }]
    });
    if (res.canceled || !res.filePaths[0]) return null;
    const payload = await readAccessDatabase(res.filePaths[0]);
    return engine.importAccessDatabase(payload);
  });

  createWindow();
  startUpdateChecks();
});

app.on('window-all-closed', () => {
  if (updateTimer) clearInterval(updateTimer);
  if (engine) engine.closeDatabase();
  if (process.platform !== 'darwin') app.quit();
});
