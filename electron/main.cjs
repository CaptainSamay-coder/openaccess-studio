const { app, BrowserWindow, ipcMain, dialog } = require('electron');
const { autoUpdater } = require('electron-updater');
const path = require('node:path');
const fs = require('node:fs');

let engine = null;
let mainWindow = null;

async function initEngine() {
  const { OpenAccessEngine } = await import('../engine/dbEngine.mjs');
  engine = new OpenAccessEngine();
}

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1380,
    height: 880,
    minWidth: 1024,
    minHeight: 680,
    title: 'OpenAccess Studio',
    icon: path.join(__dirname, '..', 'public', 'app-icon.png'),
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true
    }
  });

  if (process.env.VITE_DEV_SERVER_URL) {
    mainWindow.loadURL(process.env.VITE_DEV_SERVER_URL);
  } else {
    mainWindow.loadFile(path.join(__dirname, '..', 'dist', 'index.html'));
  }
}

app.whenReady().then(async () => {
  await initEngine();

  ipcMain.handle('db:create', async (_e, filePath) => {
    if (!filePath) {
      const res = await dialog.showSaveDialog(mainWindow, {
        title: 'Create OpenAccess Database',
        defaultPath: 'MyDatabase.oadb',
        filters: [{ name: 'OpenAccess Database', extensions: ['oadb', 'sqlite', 'db'] }]
      });
      if (res.canceled || !res.filePath) return null;
      filePath = res.filePath;
    }
    return engine.createDatabase(filePath);
  });

  ipcMain.handle('db:open', async (_e, filePath) => {
    if (!filePath) {
      const res = await dialog.showOpenDialog(mainWindow, {
        title: 'Open OpenAccess Database',
        properties: ['openFile'],
        filters: [{ name: 'OpenAccess Database', extensions: ['oadb', 'sqlite', 'db'] }]
      });
      if (res.canceled || !res.filePaths[0]) return null;
      filePath = res.filePaths[0];
    }
    return engine.openDatabase(filePath);
  });

  ipcMain.handle('db:close', () => { engine.closeDatabase(); return true; });
  ipcMain.handle('db:info', () => engine.getDatabaseInfo());
  ipcMain.handle('db:createTable', (_e, name, fields) => engine.createTable(name, fields));
  ipcMain.handle('db:getTableSchema', (_e, name) => engine.getTableSchema(name));
  ipcMain.handle('db:dropTable', (_e, name) => { engine.dropTable(name); return true; });
  ipcMain.handle('db:renameTable', (_e, oldName, newName) => { engine.renameTable(oldName, newName); return true; });
  ipcMain.handle('db:getRows', (_e, name, limit) => engine.getRows(name, limit));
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
      defaultPath: `backup-${Date.now()}.oadb`,
      filters: [{ name: 'OpenAccess Database', extensions: ['oadb', 'sqlite'] }]
    });
    if (res.canceled || !res.filePath) return null;
    return engine.backupDatabase(res.filePath);
  });
  ipcMain.handle('db:exportCsv', async (_e, tableName) => {
    const csv = engine.exportCsv(tableName);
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
    const json = engine.exportJson(tableName);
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
    const buf = engine.exportExcel(tableName);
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

  createWindow();
  if (app.isPackaged) {
    autoUpdater.checkForUpdatesAndNotify().catch(() => {});
  }
});

app.on('window-all-closed', () => {
  if (engine) engine.closeDatabase();
  if (process.platform !== 'darwin') app.quit();
});
