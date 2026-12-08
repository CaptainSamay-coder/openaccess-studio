import { afterEach, describe, expect, it } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { AccessDbEngine } from '../engine/accessDbEngine.mjs';

const jarPath = path.resolve('access-engine/target/access-engine.jar');
const runtimeName = process.platform === 'win32' ? 'java.exe' : 'java';
const bundledJava = path.resolve('build/java-runtime/bin', runtimeName);
const hasAccessBuild = fs.existsSync(jarPath) && fs.existsSync(bundledJava);
const suite = hasAccessBuild ? describe : describe.skip;

suite('AccessDbEngine (.accdb)', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'openaccess-accdb-test-'));
  const databasePath = path.join(tmpDir, 'transfer.accdb');
  const engine = new AccessDbEngine();

  afterEach(async () => {
    await engine.closeDatabase();
  });

  it('creates, imports, exports, saves imported Access queries, and reopens an .accdb file', async () => {
    await engine.createDatabase(databasePath);
    await engine.createTable('Flights', [
      { name: 'ID', accessType: 'AutoNumber', isPrimary: true },
      { name: 'Callsign', accessType: 'Short Text' },
      { name: 'Notes', accessType: 'Long Text' }
    ]);
    await engine.insertRow('Flights', { Callsign: 'OA,204', Notes: 'Line one\nLine "two"' });

    const csv = await engine.exportCsv('Flights');
    expect(csv).toContain('"OA,204"');
    expect((await engine.importCsv('FromCsv', `\uFEFF${csv}`)).inserted).toBe(1);
    expect((await engine.getRows('FromCsv'))[0]).toMatchObject({ Callsign: 'OA,204', Notes: 'Line one\nLine "two"' });

    const json = await engine.exportJson('Flights');
    expect((await engine.importJson('FromJson', json)).inserted).toBe(1);
    expect((await engine.getRows('FromJson'))[0]).toMatchObject({ Callsign: 'OA,204', Notes: 'Line one\nLine "two"' });
    expect((await engine.exportExcel('Flights')).length).toBeGreaterThan(0);

    const imported = await engine.importAccessDatabase({
      tables: [{ name: 'SourcePeople', columns: [{ name: 'Person Name', adoType: 202 }, { name: 'Age', adoType: 3 }, { name: 'Created At', adoType: 7 }], rows: [['Ada Lovelace', 36, '2021-06-14T00:00:00.0000000']] }],
      queries: [{ name: 'PeopleByAge', sql: 'SELECT * FROM SourcePeople WHERE Age > 30', queryType: 0 }]
    });
    expect(imported).toMatchObject({ inserted: 1, queries: [{ name: 'PeopleByAge' }] });
    expect((await engine.getRows('SourcePeople'))[0]).toMatchObject({ 'Person Name': 'Ada Lovelace', Age: 36, 'Created At': '2021-06-14 00:00:00.0' });
    expect((await engine.listObjects()).find((object) => object.name === 'PeopleByAge')?.definition.sql).toContain('SELECT * FROM SourcePeople');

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
  }, 120_000);
});
