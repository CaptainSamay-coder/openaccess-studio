const { app, BrowserWindow, ipcMain, dialog, shell, Menu } = require('electron');
const { autoUpdater } = require('electron-updater');
const path = require('node:path');
const fs = require('node:fs');
const os = require('node:os');
const { spawn } = require('node:child_process');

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

function readAccessDatabase(databasePath) {
  if (process.platform !== 'win32') {
    throw new Error('Microsoft Access database import is currently available on Windows with the Access Database Engine installed.');
  }
  const importScript = path.join(__dirname, 'importAccess.ps1');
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

  if (process.env.VITE_DEV_SERVER_URL) {
    mainWindow.loadURL(process.env.VITE_DEV_SERVER_URL);
  } else {
    mainWindow.loadFile(path.join(__dirname, '..', 'dist', 'index.html'));
  }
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

  ipcMain.handle('db:create', async (_e, filePath) => {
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

  ipcMain.handle('db:open', async (_e, filePath) => {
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

  ipcMain.handle('app:get-version', () => app.getVersion());
  ipcMain.handle('app:get-update-state', () => lastUpdateState);
  ipcMain.handle('app:check-updates', () => checkForUpdates());
  ipcMain.handle('app:install-update', () => {
    if (!updateDownloaded || !canUseAutoUpdater()) return false;
    autoUpdater.quitAndInstall(false, true);
    return true;
  });

  ipcMain.handle('db:close', async () => { await engine.closeDatabase(); await initEngine(); return true; });
  ipcMain.handle('db:info', () => engine.getDatabaseInfo());
  ipcMain.handle('db:createTable', (_e, name, fields) => engine.createTable(name, fields));
  ipcMain.handle('db:saveTableDesign', (_e, name, fields) => engine.saveTableDesign(name, fields));
  ipcMain.handle('db:getTableSchema', (_e, name) => engine.getTableSchema(name));
  ipcMain.handle('db:dropTable', (_e, name) => { engine.dropTable(name); return true; });
  ipcMain.handle('db:renameTable', (_e, oldName, newName) => { engine.renameTable(oldName, newName); return true; });
  ipcMain.handle('db:getRows', (_e, name, limit) => engine.getRows(name, limit));
  ipcMain.handle('db:getDatasheetPage', (_e, name, limit, offset, sortBy, sortAsc, filter) => engine.getDatasheetPage(name, limit, offset, sortBy, sortAsc, filter));
  ipcMain.handle('db:getReportPage', (_e, name, limit, offset, sortBy) => engine.getReportPage(name, limit, offset, sortBy));
  ipcMain.handle('db:insertRow', (_e, name, row) => engine.insertRow(name, row));
  ipcMain.handle('db:updateRow', (_e, name, rowid, patch) => engine.updateRow(name, rowid, patch));
  ipcMain.handle('db:deleteRow', (_e, name, rowid) => engine.deleteRow(name, rowid));
  ipcMain.handle('db:runSql', (_e, sql, params) => engine.runSql(sql, params));
  ipcMain.handle('db:saveObject', (_e, kind, name, def, grp) => engine.saveObject(kind, name, def, grp));
  ipcMain.handle('db:listObjects', () => engine.listObjects());
  ipcMain.handle('db:deleteObject', (_e, kind, name) => { engine.deleteObject(kind, name); return true; });
  ipcMain.handle('db:addRelationship', (_e, fT, fF, tT, tF, ri) => engine.addRelationship(fT, fF, tT, tF, ri));
  ipcMain.handle('db:listRelationships', () => engine.listRelationships());
  ipcMain.handle('db:deleteRelationship', (_e, id) => engine.deleteRelationship(id));
  ipcMain.handle('db:createUser', (_e, u, p, r) => engine.createUser(u, p, r));
  ipcMain.handle('db:authenticateUser', (_e, u, p) => engine.authenticateUser(u, p));
  ipcMain.handle('db:changePassword', (_e, u, p) => engine.changePassword(u, p));
  ipcMain.handle('db:listUsers', () => engine.listUsers());
  ipcMain.handle('db:deleteUser', (_e, id) => engine.deleteUser(id));
  ipcMain.handle('db:addReview', (_e, email, rating, comment) => engine.addReview(email, rating, comment));
  ipcMain.handle('db:listReviews', () => engine.listReviews());
  ipcMain.handle('db:compact', () => engine.compactAndRepair());
  ipcMain.handle('db:backup', async () => {
    const res = await dialog.showSaveDialog(mainWindow, {
      title: 'Backup Database',
      defaultPath: `backup-${Date.now()}${/\.accdb$/i.test(engine.dbPath || '') ? '.accdb' : '.oadb'}`,
      filters: [{ name: 'Database backup', extensions: ['accdb', 'oadb', 'sqlite'] }]
    });
    if (res.canceled || !res.filePath) return null;
    return engine.backupDatabase(res.filePath);
  });
  ipcMain.handle('db:exportCsv', async (_e, tableName) => {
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
  ipcMain.handle('db:importCsv', async (_e, tableName) => {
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

  ipcMain.handle('db:exportJson', async (_e, tableName) => {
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

  ipcMain.handle('db:importJson', async (_e, tableName) => {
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

  ipcMain.handle('db:exportPdf', async (_e, defaultName) => {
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

  ipcMain.handle('db:exportExcel', async (_e, tableName) => {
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

  ipcMain.handle('db:importExcel', async (_e, tableName) => {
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

  ipcMain.handle('db:importAccess', async () => {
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
