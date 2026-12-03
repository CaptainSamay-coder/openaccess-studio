import { describe, it, expect, afterEach } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { OpenAccessEngine } from '../engine/dbEngine.mjs';

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'openaccess-test-'));
const dbPath = path.join(tmpDir, 'test.oadb');
const backupPath = path.join(tmpDir, 'backup.oadb');

describe('OpenAccessEngine', () => {
  const engine = new OpenAccessEngine();

  afterEach(() => {
    engine.closeDatabase();
  });

  it('creates, opens, and manages tables, records, queries, objects, relationships, CSV, and backup', () => {
    const info = engine.createDatabase(dbPath);
    expect(info.name).toBe('test.oadb');

    const schema = engine.createTable('Students', [
      { name: 'ID', accessType: 'AutoNumber', isPrimary: true },
      { name: 'FullName', accessType: 'Short Text', required: true },
      { name: 'Balance', accessType: 'Currency' }
    ]);
    expect(schema.length).toBe(3);

    const ins = engine.insertRow('Students', { FullName: 'Samay Ghosh', Balance: 500 });
    expect(ins.lastInsertRowid).toBe(1);

    const rows = engine.getRows('Students');
    expect(rows.length).toBe(1);
    expect(rows[0].FullName).toBe('Samay Ghosh');

    engine.updateRow('Students', rows[0]._rowid_, { Balance: 750 });
    expect(engine.getRows('Students')[0].Balance).toBe(750);

    const q = engine.runSql('SELECT FullName, Balance FROM Students WHERE Balance > ?', [600]);
    expect(q.kind).toBe('rows');
    expect(q.rows.length).toBe(1);

    engine.saveObject('query', 'HighBalance', { sql: 'SELECT * FROM Students' });
    expect(engine.listObjects().length).toBe(1);

    const csv = engine.exportCsv('Students');
    expect(csv).toContain('Samay Ghosh');

    const imp = engine.importCsv('ImportedStudents', csv);
    expect(imp.inserted).toBe(1);

    const rels = engine.addRelationship('Students', 'ID', 'ImportedStudents', 'ID', true);
    expect(rels.length).toBe(1);
    const relsAfterDel = engine.deleteRelationship(rels[0].id);
    expect(relsAfterDel.length).toBe(0);

    const json = engine.exportJson('Students');
    expect(json).toContain('Samay Ghosh');
    const jsonImp = engine.importJson('JsonStudents', json);
    expect(jsonImp.inserted).toBe(1);

    const xlsxBuf = engine.exportExcel('Students');
    expect(xlsxBuf.length).toBeGreaterThan(0);
    const xlsxImp = engine.importExcel('ExcelStudents', xlsxBuf);
    expect(xlsxImp.inserted).toBe(1);

    const compact = engine.compactAndRepair();
    expect(compact.ok).toBe(true);

    const bk = engine.backupDatabase(backupPath);
    expect(fs.existsSync(bk.backupPath)).toBe(true);

    engine.deleteRow('Students', rows[0]._rowid_);
    expect(engine.getRows('Students').length).toBe(0);

    // Primary key duplicate rejection
    engine.insertRow('Students', { ID: 99, FullName: 'First' });
    expect(() => engine.insertRow('Students', { ID: 99, FullName: 'Dup' })).toThrow();

    // Local scrypt user management
    const users = engine.createUser('samay', 'secret123', 'admin');
    expect(users.length).toBe(1);
    const auth = engine.authenticateUser('samay', 'secret123');
    expect(auth.role).toBe('admin');
    expect(() => engine.authenticateUser('samay', 'wrong')).toThrow();
    engine.changePassword('samay', 'newpass456');
    expect(engine.authenticateUser('samay', 'newpass456').username).toBe('samay');
    expect(engine.deleteUser(auth.id).length).toBe(0);
  });
});
