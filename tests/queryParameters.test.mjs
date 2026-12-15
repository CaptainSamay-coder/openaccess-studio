import { describe, expect, it } from 'vitest';
import { bindQueryParameterValues, prepareQueryParameters, stripTrailingSqlTerminator } from '../src/services/queryParameters.mjs';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { OpenAccessEngine } from '../engine/dbEngine.mjs';

describe('Access-style query parameters', () => {
  it('removes the final Access statement terminator for single-statement execution', () => {
    expect(stripTrailingSqlTerminator('SELECT 1 AS Result;  ')).toBe('SELECT 1 AS Result');
    expect(stripTrailingSqlTerminator("SELECT ';' AS Value;")).toBe("SELECT ';' AS Value");
    expect(stripTrailingSqlTerminator('SELECT 1 AS Result')).toBe('SELECT 1 AS Result');
  });
  it('prompts once per label, binds every occurrence, and leaves bracket identifiers intact', () => {
    const source = `SELECT [Full Name] FROM [Customers]
      WHERE [Status] = [Enter status:] OR [Backup Status] = [Enter STATUS:]
      AND [Comment] = '[Enter fake:]' -- [Enter ignored?]
      AND [Customer ID] = [Customer ID?]`;
    const prepared = prepareQueryParameters(source);

    expect(prepared.sql).toContain('FROM [Customers]');
    expect(prepared.sql).toContain("[Comment] = '[Enter fake:]'");
    expect(prepared.sql).toContain('-- [Enter ignored?]');
    expect(prepared.sql).toContain('[Status] = ? OR [Backup Status] = ?');
    expect(prepared.sql).toContain('[Customer ID] = ?');
    expect(prepared.prompts).toEqual([
      { key: 'enter status', label: 'Enter status' },
      { key: 'customer id', label: 'Customer ID' }
    ]);
    expect(bindQueryParameterValues(prepared, { 'enter status': 'Active', 'customer id': '42' })).toEqual(['Active', 'Active', '42']);
  });

  it('does not misread comments, quoted strings, ordinary bracket names, or non-prompt SQL', () => {
    const sql = `SELECT [Enter Date] FROM [Log] WHERE [Recorded On] >= '2026-01-01' /* [Provide a value:] */`;
    const prepared = prepareQueryParameters(sql);
    expect(prepared.sql).toBe(sql);
    expect(prepared.prompts).toEqual([]);
    expect(bindQueryParameterValues(prepared, {})).toEqual([]);
  });

  it('runs a prompt as a bound SQL value, so input stays data instead of becoming SQL', () => {
    const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'openaccess-parameter-query-'));
    const engine = new OpenAccessEngine();
    try {
      engine.createDatabase(path.join(directory, 'query.oadb'));
      engine.createTable('People', [
        { name: 'ID', accessType: 'AutoNumber', isPrimary: true },
        { name: 'Name', accessType: 'Short Text' },
        { name: 'Status', accessType: 'Short Text' }
      ]);
      engine.insertRow('People', { Name: 'Asha', Status: 'Active' });
      engine.insertRow('People', { Name: 'Ravi', Status: 'Inactive' });
      const prepared = prepareQueryParameters('SELECT Name FROM People WHERE Status = [Enter status:]');
      const result = engine.runSql(prepared.sql, bindQueryParameterValues(prepared, { 'enter status': "Active' OR 1=1 --" }));
      expect(prepared.sql).toBe('SELECT Name FROM People WHERE Status = ?');
      expect(result.rows).toEqual([]);
      const active = engine.runSql(prepared.sql, bindQueryParameterValues(prepared, { 'enter status': 'Active' }));
      expect(active.rows).toEqual([{ Name: 'Asha' }]);
    } finally {
      engine.closeDatabase();
      fs.rmSync(directory, { recursive: true, force: true });
    }
  });
});
