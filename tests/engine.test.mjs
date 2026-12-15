import { describe, it, expect, afterEach } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { OpenAccessEngine } from '../engine/dbEngine.mjs';
import { buildQuerySql } from '../src/services/queryDesigner.mjs';

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'openaccess-test-'));
const dbPath = path.join(tmpDir, 'test.oadb');
const backupPath = path.join(tmpDir, 'backup.oadb');

describe('OpenAccessEngine', () => {
  const engine = new OpenAccessEngine();

  afterEach(() => {
    engine.closeDatabase();
  });

  it('creates, opens, and manages tables, records, queries, objects, relationships, CSV, and backup', async () => {
    const info = engine.createDatabase(dbPath);
    expect(info.name).toBe('test.oadb');

    const schema = engine.createTable('Students', [
      { name: 'ID', accessType: 'AutoNumber', isPrimary: true },
      { name: 'FullName', accessType: 'Short Text', required: true },
      { name: 'Balance', accessType: 'Currency' },
      { name: 'Active', accessType: 'Yes/No', defaultValue: 'No' },
      { name: 'Verified', accessType: 'Yes/No', defaultValue: 'Yes' }
    ]);
    expect(schema.length).toBe(5);

    const ins = engine.insertRow('Students', { FullName: 'Samay Ghosh', Balance: 500 });
    expect(ins.lastInsertRowid).toBe(1);

    const rows = engine.getRows('Students');
    expect(rows.length).toBe(1);
    expect(rows[0].FullName).toBe('Samay Ghosh');
    expect(rows[0].Active).toBe(0);
    expect(rows[0].Verified).toBe(1);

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
    const visualQuery = buildQuerySql({
      tables: ['Students', 'ImportedStudents'],
      columns: [
        { table: 'Students', field: 'FullName', show: true },
        { table: 'ImportedStudents', field: 'FullName', show: true, criteria: "= 'Samay Ghosh'" }
      ],
      relationships: rels
    });
    const visualResult = engine.runSql(visualQuery);
    expect(visualResult.kind).toBe('rows');
    expect(visualResult.rows).toEqual([{ 'Students.FullName': 'Samay Ghosh', 'ImportedStudents.FullName': 'Samay Ghosh' }]);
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

    const bk = await engine.backupDatabase(backupPath);
    expect(fs.existsSync(bk.backupPath)).toBe(true);
    const backupEngine = new OpenAccessEngine();
    backupEngine.openDatabase(backupPath);
    expect(backupEngine.getRows('Students')).toHaveLength(1);
    backupEngine.closeDatabase();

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

  it('creates unique and duplicate-friendly field indexes and preserves them through table redesign', () => {
    const indexedDbPath = path.join(tmpDir, 'indexed.oadb');
    engine.createDatabase(indexedDbPath);
    engine.createTable('IndexedRows', [
      { name: 'ID', accessType: 'AutoNumber', isPrimary: true },
      { name: 'Code', accessType: 'Short Text', indexed: 'Yes (No Duplicates)' },
      { name: 'Category', accessType: 'Short Text', indexed: 'Yes (Duplicates OK)' }
    ]);
    expect(engine.getTableSchema('IndexedRows').map(({ name, indexed }) => [name, indexed])).toEqual([
      ['ID', 'No'], ['Code', 'Yes (No Duplicates)'], ['Category', 'Yes (Duplicates OK)']
    ]);
    engine.insertRow('IndexedRows', { Code: 'A', Category: 'Group' });
    expect(() => engine.insertRow('IndexedRows', { Code: 'A', Category: 'Other' })).toThrow();
    engine.saveTableDesign('IndexedRows', [
      { name: 'ID', accessType: 'AutoNumber', isPrimary: true },
      { name: 'Code', accessType: 'Short Text', indexed: 'Yes (No Duplicates)' },
      { name: 'Category', accessType: 'Short Text', indexed: 'Yes (Duplicates OK)' },
      { name: 'Notes', accessType: 'Long Text' }
    ]);
    expect(engine.getTableSchema('IndexedRows').find(({ name }) => name === 'Code')?.indexed).toBe('Yes (No Duplicates)');
    expect(() => engine.insertRow('IndexedRows', { Code: 'A', Category: 'Group' })).toThrow();
  });

  it('keeps Yes/No defaults numeric when adding fields to a populated table', () => {
    engine.createDatabase(path.join(tmpDir, 'yes-no-defaults.oadb'));
    const originalFields = engine.createTable('Flags', [
      { name: 'ID', accessType: 'AutoNumber', isPrimary: true },
      { name: 'Label', accessType: 'Short Text' }
    ]);
    engine.insertRow('Flags', { Label: 'existing' });
    engine.saveTableDesign('Flags', [
      ...originalFields,
      { name: 'Disabled', accessType: 'Yes/No', defaultValue: 'No' },
      { name: 'Enabled', accessType: 'Yes/No', defaultValue: 'Yes' }
    ]);
    const row = engine.getRows('Flags')[0];
    expect(row.Disabled).toBe(0);
    expect(row.Enabled).toBe(1);
  });

  it('imports Access relationships as joins and reports integrity limits for SQLite files', () => {
    engine.createDatabase(path.join(tmpDir, 'relationships.oadb'));
    const result = engine.importAccessDatabase({
      tables: [
        { name: 'Parents', columns: [{ name: 'Parent Code', adoType: 202 }], rows: [['P-1']] },
        { name: 'Children', columns: [{ name: 'Parent Code', adoType: 202 }], rows: [['P-1']] }
      ],
      relationships: [
        { name: 'ParentChildren', fromTable: 'Children', fromFields: ['Parent Code'], toTable: 'Parents', toFields: ['Parent Code'], enforceRi: true },
        { name: 'CompositeLink', fromTable: 'Children', fromFields: ['Parent Code', 'Parent Code'], toTable: 'Parents', toFields: ['Parent Code', 'Parent Code'], enforceRi: false }
      ]
    });
    expect(result.relationships).toMatchObject([{ sourceName: 'ParentChildren', fromTable: 'Children', fromField: 'Parent Code', toTable: 'Parents', toField: 'Parent Code', enforceRi: false, native: false }]);
    expect(result.skippedRelationships).toMatchObject([{ sourceName: 'CompositeLink' }]);
    expect(result.warnings.join(' ')).toContain('referential integrity was not enabled');
    expect(engine.listRelationships()).toHaveLength(1);
  });

  it('never overwrites an existing database and keeps the active database open after failed create/open attempts', () => {
    const activePath = path.join(tmpDir, 'protected-active.oadb');
    const invalidPath = path.join(tmpDir, 'not-a-database.oadb');
    engine.createDatabase(activePath);
    engine.createTable('KeepMe', [{ name: 'Value', accessType: 'Short Text' }]);
    engine.insertRow('KeepMe', { Value: 'existing data' });
    const bytesBefore = fs.readFileSync(activePath);

    expect(() => engine.createDatabase(activePath)).toThrow(/existing files are never overwritten/i);
    expect(fs.readFileSync(activePath).equals(bytesBefore)).toBe(true);
    expect(engine.getRows('KeepMe')[0].Value).toBe('existing data');

    fs.writeFileSync(invalidPath, 'leave this file alone');
    expect(() => engine.openDatabase(invalidPath)).toThrow();
    expect(fs.readFileSync(invalidPath, 'utf8')).toBe('leave this file alone');
    expect(engine.getRows('KeepMe')[0].Value).toBe('existing data');
  });

  it('pages, filters, and sorts the full table in SQLite for datasheet views', () => {
    engine.createDatabase(path.join(tmpDir, 'datasheet-pages.oadb'));
    engine.createTable('Entries', [
      { name: 'ID', accessType: 'AutoNumber', isPrimary: true },
      { name: 'Label', accessType: 'Short Text' },
      { name: 'Score', accessType: 'Number' }
    ]);
    for (let index = 0; index < 450; index += 1) {
      engine.insertRow('Entries', { Label: `Entry ${index}`, Score: index });
    }

    const secondPage = engine.getDatasheetPage('Entries', 200, 200);
    expect(secondPage.total).toBe(450);
    expect(secondPage.rows).toHaveLength(200);
    expect(secondPage.rows[0].Label).toBe('Entry 200');

    const filtered = engine.getDatasheetPage('Entries', 100, 0, 'Score', false, 'ENTRY 42');
    expect(filtered.total).toBe(11);
    expect(filtered.rows[0].Label).toBe('Entry 429');

    const descending = engine.getDatasheetPage('Entries', 3, 0, 'Score', false);
    expect(descending.rows.map((row) => row.Score)).toEqual([449, 448, 447]);

    engine.createTable('Codes', [
      { name: 'Code', accessType: 'Short Text', isPrimary: true },
      { name: 'Label', accessType: 'Short Text' }
    ]);
    engine.insertRow('Codes', { Code: 'Z', Label: 'inserted first' });
    engine.insertRow('Codes', { Code: 'A', Label: 'inserted second' });
    engine.insertRow('Codes', { Code: 'a', Label: 'case-distinct key' });
    const defaultCodePage = engine.getDatasheetPage('Codes', 10, 0);
    expect(defaultCodePage.rows.map((row) => row.Code)).toEqual(['A', 'Z', 'a']);
    const insertedCodeIndex = engine.getRecordIndex('Codes', 'Code', 'A');
    expect(defaultCodePage.rows[insertedCodeIndex].Label).toBe('inserted second');
    expect(engine.getRecordIndex('Codes', 'Code', 'a')).toBe(2);
  });

  it('preserves exact Large Number integers in OADB records, reports, queries, and exports', () => {
    const largeDbPath = path.join(tmpDir, 'large-integer.oadb');
    engine.createDatabase(largeDbPath);
    engine.createTable('LargeValues', [{ name: 'Value', accessType: 'Large Number' }]);
    const exactValue = '9007199254740993';
    engine.insertRow('LargeValues', { Value: exactValue });

    expect(engine.getRows('LargeValues')[0].Value).toBe(exactValue);
    expect(engine.getDatasheetPage('LargeValues').rows[0].Value).toBe(exactValue);
    expect(engine.getReportPage('LargeValues').rows[0].Value).toBe(exactValue);
    expect(engine.runSql('SELECT Value FROM LargeValues').rows).toEqual([{ Value: exactValue }]);
    expect(engine.exportJson('LargeValues')).toContain(exactValue);
    expect(engine.exportCsv('LargeValues')).toContain(exactValue);
  });

  it('completes a table design-to-datasheet workflow and preserves schema and records after reopening', () => {
    const workflowPath = path.join(tmpDir, 'table-workflow.oadb');
    engine.createDatabase(workflowPath);
    engine.createTable('FlightLog', [
      { name: 'ID', accessType: 'AutoNumber', isPrimary: true },
      { name: 'FlightNumber', accessType: 'Short Text', required: true },
      { name: 'Origin', accessType: 'Short Text' }
    ]);

    engine.insertRow('FlightLog', { FlightNumber: 'OA204', Origin: 'DEL' });
    const initialSchema = engine.getTableSchema('FlightLog');
    const redesignedSchema = initialSchema.map((field) => field.name === 'Origin'
      ? { ...field, description: 'Departure airport' }
      : field);
    redesignedSchema.push({
      name: 'Status', accessType: 'Short Text', required: true, defaultValue: 'Scheduled'
    });
    engine.saveTableDesign('FlightLog', redesignedSchema);

    let schema = engine.getTableSchema('FlightLog');
    expect(schema.find((field) => field.name === 'Origin').description).toBe('Departure airport');
    expect(schema.find((field) => field.name === 'Status')).toMatchObject({
      accessType: 'Short Text', required: true, defaultValue: 'Scheduled'
    });
    let rows = engine.getRows('FlightLog');
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ FlightNumber: 'OA204', Origin: 'DEL', Status: 'Scheduled' });

    const invalidSchema = [...schema, {
      name: 'Gate', accessType: 'Short Text', required: true, defaultValue: ''
    }];
    expect(() => engine.saveTableDesign('FlightLog', invalidSchema)).toThrow(/required.*default value/i);
    expect(engine.getTableSchema('FlightLog').map((field) => field.name)).toEqual(schema.map((field) => field.name));
    expect(engine.getRows('FlightLog')[0].FlightNumber).toBe('OA204');

    engine.updateRow('FlightLog', rows[0]._rowid_, { Origin: 'BOM' });
    let page = engine.getDatasheetPage('FlightLog', 20, 0, 'FlightNumber', true, 'oa204');
    expect(page.total).toBe(1);
    expect(page.rows[0]).toMatchObject({ FlightNumber: 'OA204', Origin: 'BOM', Status: 'Scheduled' });

    engine.closeDatabase();
    engine.openDatabase(workflowPath);
    schema = engine.getTableSchema('FlightLog');
    rows = engine.getRows('FlightLog');
    expect(schema.find((field) => field.name === 'Origin').description).toBe('Departure airport');
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ FlightNumber: 'OA204', Origin: 'BOM', Status: 'Scheduled' });
  });

  it('imports and exports quoted CSV records and JSON records without losing fields', () => {
    engine.createDatabase(path.join(tmpDir, 'transfer-roundtrip.oadb'));
    engine.createTable('Transfer', [
      { name: 'ID', accessType: 'AutoNumber', isPrimary: true },
      { name: 'Name', accessType: 'Short Text' },
      { name: 'Notes', accessType: 'Long Text' }
    ]);
    engine.insertRow('Transfer', { Name: 'Ghosh, Samay', Notes: 'Line one\nLine "two"' });

    const csv = engine.exportCsv('Transfer');
    expect(csv).toContain('"Ghosh, Samay"');
    expect(engine.importCsv('CsvRoundTrip', `\uFEFF${csv}`).inserted).toBe(1);
    expect(engine.getRows('CsvRoundTrip')[0]).toMatchObject({ Name: 'Ghosh, Samay', Notes: 'Line one\nLine "two"' });
    expect(engine.exportCsv('CsvRoundTrip')).toContain('Line ""two""');

    const json = engine.exportJson('Transfer');
    expect(engine.importJson('JsonRoundTrip', json).inserted).toBe(1);
    expect(engine.getRows('JsonRoundTrip')[0]).toMatchObject({ Name: 'Ghosh, Samay', Notes: 'Line one\nLine "two"' });
    expect(engine.importJson('WrappedJson', JSON.stringify({ records: [{ 'Contact name': 'Ada' }] })).inserted).toBe(1);
    expect(engine.getRows('WrappedJson')[0]['Contact name']).toBe('Ada');
  });

  it('exports headers for an empty CSV table and rolls back malformed imports', () => {
    engine.createDatabase(path.join(tmpDir, 'empty-export.oadb'));
    engine.createTable('EmptyTable', [{ name: 'Value', accessType: 'Short Text' }]);
    expect(engine.exportCsv('EmptyTable')).toBe('Value');
    expect(() => engine.importCsv('BrokenRows', 'A,B\n1,2,3')).toThrow(/expected 2/i);
    expect(engine.listTables()).not.toContain('BrokenRows');
  });

  it('enforces common Access validation rules on inserts and edits', () => {
    engine.createDatabase(path.join(tmpDir, 'validation.oadb'));
    engine.createTable('Validated', [
      { name: 'ID', accessType: 'AutoNumber', isPrimary: true },
      { name: 'Age', accessType: 'Number', validationRule: 'Between 0 And 120' },
      { name: 'Callsign', accessType: 'Short Text', validationRule: 'Like "OA*"' },
      { name: 'Role', accessType: 'Short Text', validationRule: 'In ("Admin", "User")' }
    ]);
    const inserted = engine.insertRow('Validated', { Age: 35, Callsign: 'OA-204', Role: 'Admin' });
    expect(() => engine.insertRow('Validated', { Age: -1, Callsign: 'OA-205', Role: 'User' })).toThrow(/Age.*validation rule/i);
    expect(() => engine.insertRow('Validated', { Age: 35, Callsign: 'XX-1', Role: 'User' })).toThrow(/Callsign.*validation rule/i);
    expect(() => engine.insertRow('Validated', { Age: 35, Callsign: 'OA-205', Role: 'Guest' })).toThrow(/Role.*validation rule/i);
    expect(() => engine.updateRow('Validated', inserted.lastInsertRowid, { Age: 121 })).toThrow(/Age.*validation rule/i);
    expect(engine.getRows('Validated')[0].Age).toBe(35);
  });
});
