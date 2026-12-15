import { afterEach, describe, expect, it } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { AccessDbEngine } from '../engine/accessDbEngine.mjs';
import { buildQuerySql } from '../src/services/queryDesigner.mjs';
import { bindQueryParameterValues, prepareQueryParameters } from '../src/services/queryParameters.mjs';

const jarPath = path.resolve('access-engine/target/access-engine.jar');
const runtimeName = process.platform === 'win32' ? 'java.exe' : 'java';
const bundledJava = path.resolve('build/java-runtime/bin', runtimeName);
const hasAccessBuild = fs.existsSync(jarPath) && fs.existsSync(bundledJava);
const suite = hasAccessBuild ? describe : describe.skip;

suite('AccessDbEngine (.accdb)', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'openaccess-accdb-test-'));
  const databasePath = path.join(tmpDir, 'transfer.accdb');
  const actionDatabasePath = path.join(tmpDir, 'action-queries.accdb');
  const largeNumberDatabasePath = path.join(tmpDir, 'large-number.accdb');
  const engine = new AccessDbEngine();

  afterEach(async () => {
    await engine.closeDatabase();
  });

  it('surfaces native Access QueryDefs as read-only query objects and prefers them over same-name metadata', async () => {
    const listingEngine = new AccessDbEngine();
    listingEngine._sql = async () => ({ rows: [
      { kind: 'query', name: 'NativeLookup', definition: JSON.stringify({ sql: 'SELECT 99', source: 'Imported' }), group_name: 'Imported', created_at: '', updated_at: '' },
      { kind: 'form', name: 'CrewForm', definition: '{}', group_name: 'Default', created_at: '', updated_at: '' }
    ] });
    listingEngine._request = async (op) => op === 'nativeQueries' ? [
      { name: 'NativeLookup', sql: 'SELECT 1 AS Result', queryType: 'SELECT', objectId: 25 },
      { name: 'AppendCrew', sql: 'INSERT INTO Crew SELECT * FROM Staging', queryType: 'APPEND', objectId: 26 }
    ] : [];
    const objects = await listingEngine.listObjects();
    expect(objects.filter((object) => object.kind === 'query')).toEqual([
      { kind: 'query', name: 'NativeLookup', group_name: 'Access Queries', definition: { sql: 'SELECT 1 AS Result', source: 'Native Access QueryDef', nativeAccess: true, readOnly: true, accessQueryType: 'SELECT', nativeObjectId: 25 }, nativeAccess: true, queryType: 'SELECT', objectId: 25 },
      { kind: 'query', name: 'AppendCrew', group_name: 'Access Queries', definition: { sql: 'INSERT INTO Crew SELECT * FROM Staging', source: 'Native Access QueryDef', nativeAccess: true, readOnly: true, accessQueryType: 'APPEND', nativeObjectId: 26 }, nativeAccess: true, queryType: 'APPEND', objectId: 26 }
    ]);
    expect(objects.find((object) => object.kind === 'form')?.name).toBe('CrewForm');
  });

  it('runs append, update, and delete action SQL on an ACCDB and returns affected-row counts', async () => {
    await engine.createDatabase(actionDatabasePath);
    await engine.createTable('Staging', [{ name: 'Name', accessType: 'Short Text' }]);
    await engine.createTable('Target', [{ name: 'ID', accessType: 'AutoNumber', isPrimary: true }, { name: 'Name', accessType: 'Short Text' }]);
    await engine.insertRow('Staging', { Name: 'Asha' });
    await engine.insertRow('Target', { Name: 'Remove' });

    const appended = await engine.runSql('INSERT INTO Target (Name) SELECT Name FROM Staging');
    expect(appended).toMatchObject({ kind: 'exec', changes: 1 });
    expect((await engine.getRows('Target')).map((row) => row.Name)).toEqual(['Remove', 'Asha']);

    const updated = await engine.runSql("UPDATE Target SET Name='Updated' WHERE Name='Asha'");
    expect(updated).toMatchObject({ kind: 'exec', changes: 1 });
    const deleted = await engine.runSql("DELETE FROM Target WHERE Name='Remove'");
    expect(deleted).toMatchObject({ kind: 'exec', changes: 1 });
    expect((await engine.getRows('Target')).map((row) => row.Name)).toEqual(['Updated']);
  });

  it('recognizes Access Large Number fields and preserves exact 64-bit values in records and query results', async () => {
    await engine.createDatabase(largeNumberDatabasePath);
    await engine.createTable('LargeValues', [{ name: 'Value', accessType: 'Large Number' }]);
    const exactValue = '9007199254740993';
    await engine.insertRow('LargeValues', { Value: exactValue });
    // Simulate a native Access field whose type metadata was not created by OpenAccess Studio.
    await engine._sql('DELETE FROM [_OA_FieldMeta] WHERE [table_name]=?', ['LargeValues']);

    const schema = await engine.getTableSchema('LargeValues');
    expect(schema[0]).toMatchObject({ accessType: 'Large Number', sqlType: 'BIGINT' });
    expect((await engine.getRows('LargeValues'))[0].Value).toBe(exactValue);
    expect((await engine.runSql('SELECT [Value] FROM [LargeValues]')).rows).toEqual([{ Value: exactValue }]);
  });

  it('stores table design defaults as native .accdb defaults', async () => {
    const defaultsPath = path.join(tmpDir, 'native-defaults.accdb');
    await engine.createDatabase(defaultsPath);
    await engine.createTable('DefaultValues', [
      { name: 'ID', accessType: 'AutoNumber', isPrimary: true },
      { name: 'Status', accessType: 'Short Text', defaultValue: 'Pending' },
      { name: 'Attempts', accessType: 'Number', defaultValue: '3' },
      { name: 'Enabled', accessType: 'Yes/No', defaultValue: 'Yes' }
    ]);
    await engine.insertRow('DefaultValues', {});
    expect((await engine.getRows('DefaultValues'))[0]).toMatchObject({ Status: 'Pending', Attempts: 3, Enabled: true });
    expect((await engine.getTableSchema('DefaultValues')).find((field) => field.name === 'Status')?.defaultValue).toBe('Pending');
  });

  it('enforces Access validation rules before inserting or editing .accdb rows', async () => {
    const validationPath = path.join(tmpDir, 'validated.accdb');
    await engine.createDatabase(validationPath);
    await engine.createTable('Validated', [
      { name: 'ID', accessType: 'AutoNumber', isPrimary: true },
      { name: 'Age', accessType: 'Number', validationRule: 'Between 0 And 120' },
      { name: 'Callsign', accessType: 'Short Text', validationRule: 'Like "OA*"' }
    ]);
    const inserted = await engine.insertRow('Validated', { Age: 35, Callsign: 'OA-204' });
    await expect(engine.insertRow('Validated', { Age: -1, Callsign: 'OA-205' })).rejects.toThrow(/Age.*validation rule/i);
    await expect(engine.insertRow('Validated', { Age: 35, Callsign: 'XX-1' })).rejects.toThrow(/Callsign.*validation rule/i);
    await expect(engine.updateRow('Validated', inserted.lastInsertRowid, { Age: 121 })).rejects.toThrow(/Age.*validation rule/i);
    expect((await engine.getRows('Validated'))[0]).toMatchObject({ Age: 35, Callsign: 'OA-204' });
  });

  it.runIf(process.platform === 'win32')('reads a real Access-created file and imports its tables, records, and saved query', async (context) => {
    const sourcePath = path.join(tmpDir, 'access-com-fixture.accdb');
    const targetPath = path.join(tmpDir, 'access-com-import.accdb');
    const helperPath = path.resolve('electron/importAccess.ps1');
    const payloadPath = path.join(tmpDir, 'access-com-payload.json');
    const quotePs = (value) => String(value).replaceAll("'", "''");
    const createScript = `$ErrorActionPreference='Stop'; $app=$null; try { $app=New-Object -ComObject Access.Application; $app.Visible=$false; $app.NewCurrentDatabase('${quotePs(sourcePath)}',12); $db=$app.CurrentDb(); $db.Execute('CREATE TABLE ImportPeople (ID LONG CONSTRAINT PK_ImportPeople PRIMARY KEY, Name TEXT(80))'); $field=$db.TableDefs.Item('ImportPeople').Fields.Item('Name'); try { $field.Properties.Item('DefaultValue').Value="'General'" } catch { $field.Properties.Append($db.CreateProperty('DefaultValue',10,"'General'")) }; try { $field.Properties.Item('ValidationRule').Value='Like "OA-*"' } catch { $field.Properties.Append($db.CreateProperty('ValidationRule',10,'Like "OA-*"')) }; $db.Execute("INSERT INTO ImportPeople (ID, Name) VALUES (1, 'OA-204')"); [void]$db.CreateQueryDef('PeopleLookup','SELECT ID, Name FROM ImportPeople'); $app.CloseCurrentDatabase(); $app.Quit(); exit 0 } catch { if ($null -ne $app) { try { $app.Quit() } catch {} }; Write-Error $_; exit 23 }`;
    const created = spawnSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', createScript], { encoding: 'utf8', windowsHide: true, timeout: 90_000 });
    if (created.error || created.status !== 0) {
      const detail = `${created.error?.message || ''} ${created.stderr || ''}`;
      if (/class not registered|cannot find|not installed|could not start/i.test(detail)) context.skip();
      throw new Error(`Could not create Access COM test fixture: ${detail}`);
    }
    const extracted = spawnSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', helperPath, '-DatabasePath', sourcePath, '-OutputPath', payloadPath], { encoding: 'utf8', windowsHide: true, timeout: 60_000, env: { ...process.env, OPENACCESS_FORCE_ACCESS_DAO: '1' } });
    if (extracted.error || extracted.status !== 0 || !fs.existsSync(payloadPath)) {
      const detail = `${extracted.error?.message || ''} ${extracted.stderr || ''}`;
      if (/class not registered|ACE OLEDB was unavailable|could not read this Access database/i.test(detail)) context.skip();
      throw new Error(`Access import helper failed: ${detail}`);
    }
    const payload = JSON.parse(fs.readFileSync(payloadPath, 'utf8'));
    const target = new AccessDbEngine();
    try {
      await target.createDatabase(targetPath);
      const imported = await target.importAccessDatabase(payload);
      expect(imported).toMatchObject({ tables: ['ImportPeople'], inserted: 1, queries: [{ sourceName: 'PeopleLookup', name: 'PeopleLookup' }] });
      expect((await target.getRows('ImportPeople'))[0]).toMatchObject({ ID: 1, Name: 'OA-204' });
      expect((await target.getTableSchema('ImportPeople')).find((field) => field.name === 'Name')).toMatchObject({ defaultValue: "'General'", validationRule: 'Like "OA-*"' });
      await expect(target.insertRow('ImportPeople', { ID: 2, Name: 'Invalid' })).rejects.toThrow(/Name.*validation rule/i);
      const savedQuery = (await target.listObjects()).find((object) => object.name === 'PeopleLookup');
      expect((await target.runSql(savedQuery.definition.sql)).rows).toEqual([{ ID: 1, Name: 'OA-204' }]);
      expect(payload.warnings).toEqual([]);
    } finally {
      await target.closeDatabase();
    }
  }, 120_000);

  it('creates, imports, exports, saves imported Access queries, and reopens an .accdb file', async () => {
    await engine.createDatabase(databasePath);
    await engine.createTable('Flights', [
      { name: 'ID', accessType: 'AutoNumber', isPrimary: true },
      { name: 'Callsign', accessType: 'Short Text', indexed: 'Yes (No Duplicates)' },
      { name: 'LastService', accessType: 'Date/Time' },
      { name: 'Active', accessType: 'Yes/No' },
      { name: 'TripCount', accessType: 'Number' },
      { name: 'HourlyRate', accessType: 'Currency' },
      { name: 'Notes', accessType: 'Long Text' }
    ]);
    const insertedFlight = await engine.insertRow('Flights', { Callsign: 'OA,204', LastService: '2026-01-02 09:30:00', Active: true, TripCount: 12, HourlyRate: 42.5, Notes: 'Line one\nLine "two"' });
    expect(insertedFlight.lastInsertRowid).toBe(1);
    expect(await engine.getRecordIndex('Flights', 'ID', insertedFlight.lastInsertRowid)).toBe(0);
    expect((await engine.getTableSchema('Flights')).map((field) => field.accessType)).toEqual(['AutoNumber', 'Short Text', 'Date/Time', 'Yes/No', 'Number', 'Currency', 'Long Text']);
    expect((await engine.getTableSchema('Flights')).find((field) => field.name === 'Callsign')?.indexed).toBe('Yes (No Duplicates)');
    await expect(engine.insertRow('Flights', { Callsign: 'OA,204' })).rejects.toThrow();
    expect((await engine.getRows('Flights'))[0]).toMatchObject({ Active: true, TripCount: 12, HourlyRate: 42.5 });
    const parameterized = prepareQueryParameters('SELECT [Callsign] FROM [Flights] WHERE [Callsign] = [Flight code?]');
    const promptedResult = await engine.runSql(parameterized.sql, bindQueryParameterValues(parameterized, { 'flight code': 'OA,204' }));
    expect(promptedResult.rows).toEqual([{ Callsign: 'OA,204' }]);

    await engine.createTable('Pilots', [
      { name: 'ID', accessType: 'Number', isPrimary: true },
      { name: 'Name', accessType: 'Short Text' }
    ]);
    await engine.createTable('PilotFlights', [
      { name: 'ID', accessType: 'Number', isPrimary: true },
      { name: 'PilotID', accessType: 'Number' },
      { name: 'Callsign', accessType: 'Short Text' }
    ]);
    await engine.insertRow('Pilots', { ID: 7, Name: 'Ada Lovelace' });
    await engine.insertRow('Pilots', { ID: 8, Name: 'Grace Hopper' });
    await engine.insertRow('PilotFlights', { ID: 1, PilotID: 7, Callsign: 'OA204' });
    await engine.insertRow('PilotFlights', { ID: 2, PilotID: null, Callsign: 'OA205' });
    const totalsSql = buildQuerySql({ tables: ['PilotFlights'], columns: [
      { table: 'PilotFlights', field: 'PilotID', show: true, total: 'GROUP BY' },
      { table: 'PilotFlights', field: 'ID', show: true, total: 'COUNT', criteria: '>= 1' }
    ] });
    const totalsResult = await engine.runSql(totalsSql);
    expect(totalsResult.rows.map((row) => Object.values(row))).toEqual([[7, 1], [null, 1]]);
    const relations = await engine.addRelationship('PilotFlights', 'PilotID', 'Pilots', 'ID', true, { cascadeUpdates: true, cascadeDeletes: true });
    expect(relations).toHaveLength(1);
    expect(relations[0]).toMatchObject({ from_table: 'PilotFlights', from_field: 'PilotID', from_fields: ['PilotID'], to_table: 'Pilots', to_field: 'ID', to_fields: ['ID'], enforce_ri: true, cascade_updates: true, cascade_deletes: true, native: true, readOnly: true });
    await expect(engine.insertRow('PilotFlights', { ID: 2, PilotID: 999, Callsign: 'ORPHAN' })).rejects.toThrow();
    await expect(engine.deleteRelationship(relations[0].id)).rejects.toThrow(/read-only/i);
    expect(await engine.listRelationships()).toHaveLength(1);
    // A pre-existing native relationship has a synthetic string ID when no _OA_ metadata row matches it.
    await engine._sql('DELETE FROM [_OA_Relationships]');
    const nativeOnlyRelationships = await engine.listRelationships();
    expect(nativeOnlyRelationships[0].id).toMatch(/^native-/);
    await expect(engine.deleteRelationship(nativeOnlyRelationships[0].id)).rejects.toThrow(/read-only/i);
    expect(await engine.listRelationships()).toHaveLength(1);
    const visualQuery = buildQuerySql({
      tables: ['Pilots', 'PilotFlights'],
      columns: [
        { table: 'Pilots', field: 'Name', show: true },
        { table: 'PilotFlights', field: 'Callsign', show: true, criteria: "Like 'OA%'" }
      ],
      relationships: relations
    });
    const visualResult = await engine.runSql(visualQuery);
    expect(visualResult.kind).toBe('rows');
    expect(visualResult.rows).toEqual([{ 'Pilots.Name': 'Ada Lovelace', 'PilotFlights.Callsign': 'OA204' }]);
    const leftJoin = buildQuerySql({
      tables: ['Pilots', 'PilotFlights'],
      columns: [{ table: 'Pilots', field: 'Name', show: true }, { table: 'PilotFlights', field: 'Callsign', show: true }],
      relationships: relations, joinTypes: { PilotFlights: 'LEFT' }
    });
    expect((await engine.runSql(leftJoin)).rows).toEqual([
      { 'Pilots.Name': 'Ada Lovelace', 'PilotFlights.Callsign': 'OA204' },
      { 'Pilots.Name': 'Grace Hopper', 'PilotFlights.Callsign': null }
    ]);
    const rightJoin = buildQuerySql({
      tables: ['Pilots', 'PilotFlights'],
      columns: [{ table: 'Pilots', field: 'Name', show: true }, { table: 'PilotFlights', field: 'Callsign', show: true }],
      relationships: relations, joinTypes: { PilotFlights: 'RIGHT' }
    });
    expect((await engine.runSql(rightJoin)).rows).toContainEqual({ 'Pilots.Name': null, 'PilotFlights.Callsign': 'OA205' });
    await engine._sql('DELETE FROM [PilotFlights] WHERE [ID]=?', [2]);
    await engine._sql('DELETE FROM [Pilots] WHERE [ID]=?', [7]);
    expect(await engine.getRows('PilotFlights')).toHaveLength(0);
    await engine.insertRow('Pilots', { ID: 7, Name: 'Ada Lovelace' });
    await engine.insertRow('PilotFlights', { ID: 2, PilotID: 7, Callsign: 'OA204' });
    await engine.createTable('SortedRecords', [
      { name: 'ID', accessType: 'Number', isPrimary: true },
      { name: 'Label', accessType: 'Short Text' }
    ]);
    await engine.insertRow('SortedRecords', { ID: 100, Label: 'first' });
    await engine.insertRow('SortedRecords', { ID: 200, Label: 'last' });
    const middleRow = await engine.insertRow('SortedRecords', { ID: 150, Label: 'middle' });
    expect(middleRow.lastInsertRowid).toBe(150);
    expect(await engine.getRecordIndex('SortedRecords', 'ID', middleRow.lastInsertRowid)).toBe(1);
    expect((await engine.getDatasheetPage('SortedRecords', 10, 0)).rows.map((row) => row.ID)).toEqual([100, 150, 200]);
    await engine.createTable('QueryPreview', [{ name: 'RowNumber', accessType: 'Number', isPrimary: true }]);
    await engine._request('insertBatch', {
      table: 'QueryPreview',
      columns: ['RowNumber'],
      rows: Array.from({ length: 2000 }, (_, index) => [index + 1])
    });
    const limitedQuery = await engine.runSql('SELECT [RowNumber] FROM [QueryPreview] ORDER BY [RowNumber]');
    expect(limitedQuery.rows).toHaveLength(250);
    expect(limitedQuery.truncated).toBe(true);
    const exactLimitQuery = await engine.runSql('SELECT [RowNumber] FROM [QueryPreview] WHERE [RowNumber] <= 250 ORDER BY [RowNumber]');
    expect(exactLimitQuery.rows).toHaveLength(250);
    expect(exactLimitQuery.truncated).toBe(false);
    const pagedRows = await engine.getRows('QueryPreview', 2500);
    expect(pagedRows).toHaveLength(2000);
    expect(pagedRows[0].RowNumber).toBe(1);
    expect(pagedRows[999].RowNumber).toBe(1000);
    expect(pagedRows[1000].RowNumber).toBe(1001);
    expect(pagedRows[1999].RowNumber).toBe(2000);
    expect(pagedRows[0]._rowid_).toBe(1);
    expect(pagedRows[299]._rowid_).toBe(300);
    const previewAfterPaging = await engine.runSql('SELECT [RowNumber] FROM [QueryPreview] ORDER BY [RowNumber]');
    expect(previewAfterPaging.rows).toHaveLength(250);
    expect(previewAfterPaging.truncated).toBe(true);
    await engine.createTable('KeylessRows', [
      { name: 'Tag', accessType: 'Short Text' },
      { name: 'Notes', accessType: 'Long Text' }
    ]);
    await engine.insertRow('KeylessRows', { Tag: 'unique', Notes: null });
    const uniqueRow = (await engine.getDatasheetPage('KeylessRows', 10, 0)).rows[0];
    await engine.updateRow('KeylessRows', uniqueRow._rowid_, { Notes: 'edited safely' }, uniqueRow);
    expect((await engine.runSql("SELECT [Notes] FROM [KeylessRows] WHERE [Tag]='unique'")).rows).toEqual([{ Notes: 'edited safely' }]);
    const editedRow = (await engine.getDatasheetPage('KeylessRows', 10, 0)).rows[0];
    await engine.deleteRow('KeylessRows', editedRow._rowid_, editedRow);
    expect((await engine.getDatasheetPage('KeylessRows', 10, 0)).total).toBe(0);

    await engine.insertRow('KeylessRows', { Tag: 'duplicate', Notes: 'same' });
    await engine.insertRow('KeylessRows', { Tag: 'duplicate', Notes: 'same' });
    const duplicateRows = (await engine.getDatasheetPage('KeylessRows', 10, 0)).rows;
    await expect(engine.updateRow('KeylessRows', duplicateRows[0]._rowid_, { Notes: 'must not change' }, duplicateRows[0])).rejects.toThrow(/indistinguishable/i);
    await expect(engine.deleteRow('KeylessRows', duplicateRows[0]._rowid_, duplicateRows[0])).rejects.toThrow(/indistinguishable/i);
    expect((await engine.runSql("SELECT [Notes] FROM [KeylessRows] WHERE [Tag]='duplicate'")).rows).toEqual([{ Notes: 'same' }, { Notes: 'same' }]);

    await engine.insertRow('KeylessRows', { Tag: 'case-check', Notes: 'same' });
    await engine.insertRow('KeylessRows', { Tag: 'CASE-CHECK', Notes: 'same' });
    const caseVariant = (await engine.getDatasheetPage('KeylessRows', 10, 0)).rows.find((row) => row.Tag === 'case-check');
    await expect(engine.deleteRow('KeylessRows', caseVariant._rowid_, caseVariant)).rejects.toThrow(/indistinguishable/i);
    await engine.saveObject('query', 'PilotDirectory', {
      sql: visualQuery,
      tables: ['Pilots', 'PilotFlights'],
      joinTypes: { PilotFlights: 'LEFT' },
      columns: [
        { table: 'Pilots', field: 'Name', show: true },
        { table: 'PilotFlights', field: 'Callsign', show: true, criteria: "Like 'OA%'" }
      ]
    });
    expect((await engine.listObjects()).find((object) => object.name === 'PilotDirectory')?.definition.joinTypes).toEqual({ PilotFlights: 'LEFT' });

    const csv = await engine.exportCsv('Flights');
    expect(csv).toContain('"OA,204"');
    expect((await engine.importCsv('FromCsv', `\uFEFF${csv}`)).inserted).toBe(1);
    expect((await engine.getRows('FromCsv'))[0]).toMatchObject({ Callsign: 'OA,204', Notes: 'Line one\nLine "two"' });

    const json = await engine.exportJson('Flights');
    expect((await engine.importJson('FromJson', json)).inserted).toBe(1);
    expect((await engine.getRows('FromJson'))[0]).toMatchObject({ Callsign: 'OA,204', Notes: 'Line one\nLine "two"' });
    expect((await engine.exportExcel('Flights')).length).toBeGreaterThan(0);

    const imported = await engine.importAccessDatabase({
      tables: [
        { name: 'SourcePeople', columns: [{ name: 'Person Name', adoType: 202 }, { name: 'Age', adoType: 3, indexed: 'Yes (No Duplicates)' }, { name: 'Created At', adoType: 7 }], rows: [['Ada Lovelace', 36, '2021-06-14T00:00:00.0000000']] },
        { name: 'SourceOrders', columns: [{ name: 'Person Name', adoType: 202 }, { name: 'OrderName', adoType: 202 }], rows: [['Ada Lovelace', 'OA-1']] },
        { name: 'SourceAttachments', columns: [{ name: 'Payload', adoType: 205, daoType: 11 }], rows: [['AQID']] }
      ],
      queries: [{ name: 'PeopleByAge', sql: 'SELECT * FROM SourcePeople WHERE Age > 30', queryType: 0 }],
      relationships: [{ name: 'PeopleOrders', fromTable: 'SourceOrders', fromFields: ['Person Name'], toTable: 'SourcePeople', toFields: ['Person Name'], enforceRi: false }]
    });
    expect(imported).toMatchObject({ inserted: 2, queries: [{ name: 'PeopleByAge' }], relationships: [{ sourceName: 'PeopleOrders', fromTable: 'SourceOrders', fromField: 'Person Name', toTable: 'SourcePeople', toField: 'Person Name', enforceRi: false, native: false }], skippedTables: [{ sourceName: 'SourceAttachments' }] });
    expect((await engine.getRows('SourcePeople'))[0]).toMatchObject({ 'Person Name': 'Ada Lovelace', Age: 36, 'Created At': '2021-06-14 00:00:00.0' });
    expect((await engine.getTableSchema('SourcePeople')).find((field) => field.name === 'Age')?.indexed).toBe('Yes (No Duplicates)');
    expect((await engine.listObjects()).find((object) => object.name === 'PeopleByAge')?.definition.sql).toContain('SELECT * FROM SourcePeople');

    const nativeImport = await engine.importAccessDatabase({
      tables: [
        { name: 'ImportedParents', columns: [{ name: 'ID', adoType: 3, daoType: 4, isAutoNumber: true, isPrimary: true }, { name: 'Title', adoType: 202, daoType: 10 }], rows: [[42, 'Parent']] },
        { name: 'ImportedChildren', columns: [{ name: 'ID', adoType: 3, daoType: 4, isAutoNumber: true, isPrimary: true }, { name: 'ParentID', adoType: 3, daoType: 4 }], rows: [[9, 42]] }
      ],
      relationships: [{ name: 'ImportedParentChild', fromTable: 'ImportedChildren', fromFields: ['ParentID'], toTable: 'ImportedParents', toFields: ['ID'], enforceRi: true, cascadeDeletes: true }]
    });
    expect(nativeImport).toMatchObject({ inserted: 2, tables: ['ImportedParents', 'ImportedChildren'], relationships: [{ sourceName: 'ImportedParentChild', fromTable: 'ImportedChildren', fromField: 'ParentID', toTable: 'ImportedParents', toField: 'ID', enforceRi: true, native: true, cascadeDeletes: true }] });
    expect((await engine.getTableSchema('ImportedParents')).find((field) => field.name === 'ID')).toMatchObject({ accessType: 'AutoNumber', isPrimary: true });

    const faithfulAccessImport = await engine.importAccessDatabase({
      tables: [{ name: 'Crew List', columns: [{ name: 'Callsign ID', daoType: 10 }, { name: 'Rank', daoType: 10 }], rows: [['OA-204', 'Captain']] }],
      queries: [{ name: 'CrewLookup', sql: "SELECT [Callsign ID], [Rank] FROM [Crew List] WHERE [Callsign ID]='OA-204'", queryType: 0 }]
    });
    expect(faithfulAccessImport).toMatchObject({ tables: ['Crew List'], queries: [{ sourceName: 'CrewLookup', name: 'CrewLookup' }] });
    const savedCrewQuery = (await engine.listObjects()).find((object) => object.name === 'CrewLookup');
    expect((await engine.runSql(savedCrewQuery.definition.sql)).rows).toEqual([{ 'Callsign ID': 'OA-204', Rank: 'Captain' }]);

    const renamedIdentifierImport = await engine.importAccessDatabase({
      tables: [{ name: 'Crew-Archive', columns: [{ name: 'Callsign-Code', daoType: 10 }], rows: [['OA-205']] }],
      queries: [{ name: 'RenamedCrewQuery', sql: 'SELECT [Callsign-Code] FROM [Crew-Archive]', queryType: 0 }]
    });
    expect(renamedIdentifierImport).toMatchObject({ tables: ['Crew_Archive'], skippedQueries: [{ sourceName: 'RenamedCrewQuery' }] });
    expect((await engine.listObjects()).some((object) => object.name === 'RenamedCrewQuery')).toBe(false);

    await engine.createTable('SUPABASE_DUMP', [{ name: 'POSTS', accessType: 'Short Text' }]);
    await engine.insertRow('SUPABASE_DUMP', { POSTS: 'previous row stays' });
    const longPosts = 'post content '.repeat(80);
    expect((await engine.importJson('SUPABASE_DUMP', JSON.stringify({ POSTS: longPosts }))).inserted).toBe(1);
    expect((await engine.getTableSchema('SUPABASE_DUMP')).find((field) => field.name === 'POSTS').accessType).toBe('Long Text');
    expect((await engine.getRows('SUPABASE_DUMP')).map((row) => row.POSTS)).toEqual(['previous row stays', longPosts]);

    const csvLargeText = 'description\n' + 'long cell '.repeat(50);
    await engine.importCsv('LargeCsv', csvLargeText);
    expect((await engine.getTableSchema('LargeCsv')).find((field) => field.name === 'description').accessType).toBe('Long Text');

    await engine.closeDatabase();
    await engine.openDatabase(databasePath);
    expect((await engine.getRows('Flights'))[0]).toMatchObject({ Callsign: 'OA,204', Notes: 'Line one\nLine "two"' });
    expect((await engine.exportJson('FromJson'))).toContain('OA,204');
    const savedDesign = (await engine.listObjects()).find((object) => object.name === 'PilotDirectory');
    expect(savedDesign?.definition).toMatchObject({ tables: ['Pilots', 'PilotFlights'], sql: visualQuery });
    expect((await engine.runSql(savedDesign.definition.sql)).rows).toEqual([{ 'Pilots.Name': 'Ada Lovelace', 'PilotFlights.Callsign': 'OA204' }]);
  }, 120_000);

  it('edits and deletes keyless rows by snapshot locator, and rejects stale, duplicate, and binary-only rows', async () => {
    const keylessPath = path.join(tmpDir, 'keyless.accdb');
    await engine.createDatabase(keylessPath);
    await engine.createTable('KeylessNotes', [
      { name: 'Title', accessType: 'Short Text' },
      { name: 'Body', accessType: 'Long Text' },
      { name: 'Amount', accessType: 'Number' },
      { name: 'LoggedAt', accessType: 'Date/Time' },
      { name: 'Tag', accessType: 'Short Text' }
    ]);
    await engine.insertRow('KeylessNotes', { Title: 'Alpha', Body: 'alpha body', Amount: 10, LoggedAt: '2026-03-15 14:45:30.5', Tag: null });
    await engine.insertRow('KeylessNotes', { Title: 'Beta', Body: 'beta body', Amount: 20, LoggedAt: '2026-04-01 08:00:00', Tag: null });
    await engine.insertRow('KeylessNotes', { Title: 'Twin', Body: 'twin body', Amount: 30, LoggedAt: '2026-05-05 05:05:05', Tag: null });
    await engine.insertRow('KeylessNotes', { Title: 'Twin', Body: 'twin body', Amount: 30, LoggedAt: '2026-05-05 05:05:05', Tag: null });

    const rows = await engine.getRows('KeylessNotes');
    expect(rows).toHaveLength(4);
    for (const row of rows) {
      expect(typeof row._rowid_).toBe('string');
      expect(row._rowid_.startsWith('oas1.')).toBe(true);
    }
    const alpha = rows.find((row) => row.Title === 'Alpha');
    const beta = rows.find((row) => row.Title === 'Beta');
    const twins = rows.filter((row) => row.Title === 'Twin');
    expect(twins).toHaveLength(2);

    // Unique keyless row with a NULL field: edit, then clear another field to NULL.
    expect(await engine.updateRow('KeylessNotes', alpha._rowid_, { Title: 'Alpha edited' })).toEqual({ changes: 1 });
    const alphaAfter = (await engine.getRows('KeylessNotes')).find((row) => row.Title === 'Alpha edited');
    expect(await engine.updateRow('KeylessNotes', alphaAfter._rowid_, { Body: null })).toEqual({ changes: 1 });
    expect((await engine.runSql("SELECT [Body] FROM [KeylessNotes] WHERE [Title]='Alpha edited'")).rows).toEqual([{ Body: null }]);

    // The locator captured before that edit is stale and must not silently match another row.
    await expect(engine.updateRow('KeylessNotes', alpha._rowid_, { Title: 'stale write' })).rejects.toThrow(/changed or is no longer present/i);
    await expect(engine.deleteRow('KeylessNotes', alpha._rowid_)).rejects.toThrow(/changed or is no longer present/i);
    expect((await engine.runSql("SELECT [Title] FROM [KeylessNotes] WHERE [Title]='Alpha edited'")).rows).toHaveLength(1);

    // Unique keyless row: delete.
    expect(await engine.deleteRow('KeylessNotes', beta._rowid_)).toEqual({ changes: 1 });

    // Identical duplicates are ambiguous: both the edit and the delete are refused and both rows stay unchanged.
    await expect(engine.updateRow('KeylessNotes', twins[0]._rowid_, { Title: 'Twin edited' })).rejects.toThrow(/indistinguishable from 1 other record/i);
    await expect(engine.deleteRow('KeylessNotes', twins[0]._rowid_)).rejects.toThrow(/indistinguishable from 1 other record/i);
    const afterRefusal = await engine.getRows('KeylessNotes');
    expect(afterRefusal.filter((row) => row.Title === 'Twin').map(({ Title, Body, Amount, LoggedAt, Tag }) => ({ Title, Body, Amount, LoggedAt, Tag }))).toEqual([
      { Title: 'Twin', Body: 'twin body', Amount: 30, LoggedAt: '2026-05-05 05:05:05.0', Tag: null },
      { Title: 'Twin', Body: 'twin body', Amount: 30, LoggedAt: '2026-05-05 05:05:05.0', Tag: null }
    ]);

    // The datasheet page locator is the same snapshot token and drives a real update.
    const page = await engine.getDatasheetPage('KeylessNotes', 10, 0);
    expect(page.total).toBe(3);
    for (const row of page.rows) expect(row._rowid_.startsWith('oas1.')).toBe(true);
    expect(await engine.updateRow('KeylessNotes', page.rows.find((row) => row.Title === 'Alpha edited')._rowid_, { Amount: 11 })).toEqual({ changes: 1 });

    // Persistence: edits and deletes survive closing and reopening the .accdb file.
    await engine.closeDatabase();
    await engine.openDatabase(keylessPath);
    const reopened = await engine.getRows('KeylessNotes');
    expect(reopened.map((row) => row.Title).sort()).toEqual(['Alpha edited', 'Twin', 'Twin']);
    expect(reopened.find((row) => row.Title === 'Alpha edited')).toMatchObject({ Body: null, Amount: 11 });
    const freshAlpha = reopened.find((row) => row.Title === 'Alpha edited');
    expect(await engine.updateRow('KeylessNotes', freshAlpha._rowid_, { Amount: 12 })).toEqual({ changes: 1 });
    expect((await engine.getRows('KeylessNotes')).find((row) => row.Title === 'Alpha edited').Amount).toBe(12);
    await expect(engine.deleteRow('KeylessNotes', freshAlpha._rowid_)).rejects.toThrow(/changed or is no longer present/i);

    // A table whose only field is binary offers no comparable column to identify a row.
    await engine.runSql('CREATE TABLE [BinaryOnly] ([Payload] BINARY)');
    await engine.insertRow('BinaryOnly', { Payload: null });
    const binaryRow = (await engine.getRows('BinaryOnly'))[0];
    expect(binaryRow._rowid_.startsWith('oas1.')).toBe(true);
    await expect(engine.deleteRow('BinaryOnly', binaryRow._rowid_)).rejects.toThrow(/No comparable fields were found/i);
    // Even a bridge call that hands over the binary field itself must refuse it as an identity.
    await expect(engine._request('mutateKeylessRow', { table: 'BinaryOnly', originalRow: { Payload: null }, patch: {}, action: 'delete' }))
      .rejects.toThrow(/No comparable fields were found/i);
    expect(await engine.getRows('BinaryOnly')).toHaveLength(1);

    // Primary-key tables keep the original behavior: the locator is the key value itself.
    await engine.createTable('KeyedNotes', [
      { name: 'ID', accessType: 'AutoNumber', isPrimary: true },
      { name: 'Title', accessType: 'Short Text' }
    ]);
    await engine.insertRow('KeyedNotes', { Title: 'Keyed' });
    const keyed = (await engine.getRows('KeyedNotes'))[0];
    expect(keyed._rowid_).toBe(1);
    expect(await engine.updateRow('KeyedNotes', keyed._rowid_, { Title: 'Keyed edited' })).toEqual({ changes: 1 });
    expect(await engine.deleteRow('KeyedNotes', keyed._rowid_)).toEqual({ changes: 1 });
    expect(await engine.getRows('KeyedNotes')).toHaveLength(0);
  }, 120_000);

  // Compaction needs DAO, which only exists on Windows with Access or the Access
  // Database Engine installed. CI runners without it skip rather than fail.
  const daoAvailable = process.platform === 'win32' && (() => {
    try {
      const probe = spawnSync('powershell.exe', [
        '-NoProfile', '-NonInteractive', '-Command',
        "try { $e = New-Object -ComObject DAO.DBEngine.120; [void][Runtime.InteropServices.Marshal]::FinalReleaseComObject($e); 'yes' } catch { 'no' }"
      ], { encoding: 'utf8', timeout: 60_000 });
      return /\byes\b/i.test(probe.stdout || '');
    } catch {
      return false;
    }
  })();

  it.skipIf(!daoAvailable)('compacts a real .accdb through DAO, preserves rows, and keeps a recoverable backup', async () => {
    const compactPath = path.join(tmpDir, 'compact-source.accdb');
    await engine.createDatabase(compactPath);
    await engine.createTable('Log', [
      { name: 'ID', accessType: 'AutoNumber', isPrimary: true },
      { name: 'Entry', accessType: 'Short Text' }
    ]);
    await engine.insertRow('Log', { Entry: 'kept row' });
    await engine.insertRow('Log', { Entry: 'deleted row' });
    await engine.deleteRow('Log', (await engine.getRows('Log')).find((row) => row.Entry === 'deleted row')._rowid_);

    const beforeBytes = fs.statSync(compactPath).size;
    const result = await engine.compactAndRepair({ helperPath: path.resolve('electron', 'compactAccess.ps1') });
    expect(result).toMatchObject({ ok: true, beforeBytes });
    expect(result.afterBytes).toBeGreaterThan(0);
    expect(fs.existsSync(result.backupPath)).toBe(true);
    expect(fs.statSync(result.backupPath).size).toBe(beforeBytes);

    // The reopened engine reads the compacted file, and the deleted row stays deleted.
    expect((await engine.getRows('Log')).map((row) => row.Entry)).toEqual(['kept row']);
    expect((await engine.getTableSchema('Log')).map((field) => field.name)).toEqual(['ID', 'Entry']);
    expect(fs.readdirSync(tmpDir).filter((name) => name.includes('.compact-'))).toEqual([]);
  }, 120_000);
});
