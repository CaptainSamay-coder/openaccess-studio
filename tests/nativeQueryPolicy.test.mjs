import { describe, expect, it } from 'vitest';
import { nativeQueryExecutionPolicy, sqlActionKind } from '../src/services/nativeQueryPolicy.mjs';

describe('native Access QueryDef execution policy', () => {
  it('allows SELECT, UNION, and Crosstab SQL only when their type agrees', () => {
    expect(nativeQueryExecutionPolicy('SELECT', 'SELECT * FROM Crew;')).toEqual({ mode: 'read' });
    expect(nativeQueryExecutionPolicy('UNION', 'SELECT Name FROM Crew UNION SELECT Name FROM Guests;')).toEqual({ mode: 'read' });
    expect(nativeQueryExecutionPolicy('CROSS_TAB', 'TRANSFORM Count(*) SELECT Rank FROM Crew PIVOT Name;')).toEqual({ mode: 'read' });
    expect(nativeQueryExecutionPolicy('SELECT', 'DELETE FROM Crew;')).toEqual({ mode: 'unsupported' });
  });

  it('allows only matching append, update, and delete action SQL', () => {
    expect(nativeQueryExecutionPolicy('APPEND', 'INSERT INTO Target SELECT * FROM Staging;')).toEqual({ mode: 'action', action: 'append' });
    expect(nativeQueryExecutionPolicy('UPDATE', 'UPDATE Target SET Active=0;')).toEqual({ mode: 'action', action: 'update' });
    expect(nativeQueryExecutionPolicy('DELETE', 'DELETE * FROM Target;')).toEqual({ mode: 'action', action: 'delete' });
    expect(nativeQueryExecutionPolicy('APPEND', 'DROP TABLE Target;')).toEqual({ mode: 'unsupported' });
    expect(nativeQueryExecutionPolicy('MAKE_TABLE', 'SELECT * INTO Archive FROM Target;')).toEqual({ mode: 'unsupported' });
  });

  it('detects SQL actions for confirmation and ignores read queries and comments', () => {
    expect(sqlActionKind('-- remove selected data\nDELETE FROM Target WHERE ID=4;')).toBe('delete');
    expect(sqlActionKind('/* update */ UPDATE Target SET Name=\'A\';')).toBe('update');
    expect(sqlActionKind('SELECT * FROM Target;')).toBeNull();
    expect(sqlActionKind('DROP TABLE Target;')).toBe('schema change');
  });
});
