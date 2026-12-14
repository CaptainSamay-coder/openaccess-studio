import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Braces, Play, Plus, Save, Table2 } from 'lucide-react';
import type { DbInfo } from '../types';
import { buildQuerySql, createQueryDesignRows, type QueryColumnDesign } from '../services/queryDesigner.mjs';

type Relationship = { from_table: string; from_field: string; to_table: string; to_field: string };

export const AccessQueryDesigner = React.memo(function AccessQueryDesigner({ name, dbInfo, onSaved, setStatus }: {
  name: string;
  dbInfo: DbInfo;
  onSaved: () => Promise<void>;
  setStatus: (status: string) => void;
}) {
  const object = dbInfo.objects.find((item) => item.kind === 'query' && item.name === name);
  const definition = object?.definition || {};
  const initialTables = (definition.tables as string[] | undefined) || (definition.table ? [definition.table] : []);
  const [tables, setTables] = useState<string[]>(initialTables.length ? initialTables : dbInfo.tables.slice(0, 1));
  const [tableToAdd, setTableToAdd] = useState('');
  const [schemas, setSchemas] = useState<Record<string, Array<{ name: string; accessType?: string }>>>({});
  const [columns, setColumns] = useState<QueryColumnDesign[]>(Array.isArray(definition.columns) ? definition.columns : []);
  const [relationships, setRelationships] = useState<Relationship[]>([]);
  const [mode, setMode] = useState<'design' | 'sql'>(() => definition.table || definition.tables?.length ? 'design' : 'sql');
  const [sql, setSql] = useState<string>(definition.sql || 'SELECT 1 AS Result;');
  const [result, setResult] = useState<any>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    setTableToAdd(dbInfo.tables.find((table) => !tables.includes(table)) || '');
  }, [dbInfo.tables, tables]);

  useEffect(() => {
    let active = true;
    const load = async () => {
      try {
        const [nextSchemas, nextRelationships] = await Promise.all([
          Promise.all(tables.map(async (table) => [table, await window.openAccess.getTableSchema(table)] as const)),
          window.openAccess.listRelationships()
        ]);
        if (!active) return;
        const mapped = Object.fromEntries(nextSchemas);
        setSchemas(mapped);
        setRelationships(nextRelationships as Relationship[]);
        setColumns((current) => {
          const defaults = createQueryDesignRows(mapped, { ...definition, tables });
          const previous = new Map(current.map((column) => [`${column.table}\u0000${column.field}`, column]));
          return defaults.map((column) => previous.get(`${column.table}\u0000${column.field}`) || column);
        });
      } catch (reason: any) {
        if (active) setError(reason?.message || 'Could not load table fields and relationships.');
      }
    };
    if (tables.length) void load();
    else { setSchemas({}); setColumns([]); }
    return () => { active = false; };
  }, [tables, definition]);

  const buildSql = useCallback(() => buildQuerySql({ tables, columns, relationships }), [tables, columns, relationships]);
  const joinWarnings = useMemo(() => tables.slice(1).filter((table) => !relationships.some((relationship) =>
    relationship.from_table === table && tables.slice(0, tables.indexOf(table)).includes(relationship.to_table) ||
    relationship.to_table === table && tables.slice(0, tables.indexOf(table)).includes(relationship.from_table)
  )), [tables, relationships]);

  const updateColumn = (table: string, field: string, patch: Partial<QueryColumnDesign>) => {
    setColumns((current) => current.map((column) => column.table === table && column.field === field ? { ...column, ...patch } : column));
  };

  const run = async () => {
    setError(null);
    setBusy(true);
    try {
      const statement = mode === 'design' ? buildSql() : sql;
      if (mode === 'design') setSql(statement);
      const queryResult = await window.openAccess.runSql(statement);
      setResult(queryResult);
      setStatus(`Query ${name} executed`);
    } catch (reason: any) {
      setError(reason?.message || 'The query could not be run.');
    } finally {
      setBusy(false);
    }
  };

  const save = async () => {
    setError(null);
    setBusy(true);
    try {
      const statement = mode === 'design' ? buildSql() : sql;
      setSql(statement);
      const savedDefinition = mode === 'design' ? {
        sql: statement,
        tables,
        columns,
        table: tables[0] || '',
        selectedCols: columns.filter((column) => column.show).map((column) => column.field),
        criteria: '',
        sortBy: ''
      } : { sql: statement };
      await window.openAccess.saveObject('query', name, savedDefinition);
      await onSaved();
      setStatus(`Saved query ${name}`);
    } catch (reason: any) {
      setError(reason?.message || 'The query could not be saved.');
    } finally {
      setBusy(false);
    }
  };

  const addTable = () => {
    if (!tableToAdd || tables.includes(tableToAdd)) return;
    setTables((current) => [...current, tableToAdd]);
  };

  return (
    <section className="query-designer" aria-label={`Query designer for ${name}`}>
      <header className="query-designer-header">
        <div className="query-designer-title">
          <span className="query-designer-icon"><Braces size={18} /></span>
          <div><h2>Query Design</h2><p>{name} · {tables.length} {tables.length === 1 ? 'table' : 'tables'} · {columns.filter((column) => column.show).length} output fields</p></div>
        </div>
        <div className="query-designer-actions">
          <button className="btn-sec" onClick={() => {
            if (mode === 'design') {
              try { setSql(buildSql()); setError(null); } catch (reason: any) { setError(reason.message); return; }
            }
            setMode((current) => current === 'design' ? 'sql' : 'design');
          }}>{mode === 'design' ? <><Braces size={14} /> SQL View</> : <><Table2 size={14} /> Design View</>}</button>
          <button className="btn-sec" disabled={busy} onClick={() => void save()}><Save size={14} /> Save</button>
          <button className="btn-accent" disabled={busy} onClick={() => void run()}><Play size={14} /> {busy ? 'Working…' : 'Run'}</button>
        </div>
      </header>

      {mode === 'design' ? <>
        <div className="query-table-shelf">
          <div className="query-table-shelf-label"><Table2 size={14} /><strong>Tables</strong><span>Relationships become joins automatically</span></div>
          <div className="query-table-chips">
            {tables.map((table, index) => <span className="query-table-chip" key={table}><Table2 size={13} />{table}{index > 0 && <button type="button" aria-label={`Remove ${table}`} onClick={() => setTables((current) => current.filter((item) => item !== table))}>×</button>}</span>)}
            {dbInfo.tables.length > tables.length && <div className="query-add-table"><select aria-label="Choose a table to add" value={tableToAdd} onChange={(event) => setTableToAdd(event.target.value)}><option value="">Add a table…</option>{dbInfo.tables.filter((table) => !tables.includes(table)).map((table) => <option key={table} value={table}>{table}</option>)}</select><button className="btn-sec" disabled={!tableToAdd} onClick={addTable}><Plus size={13} /> Add</button></div>}
          </div>
        </div>

        {joinWarnings.length > 0 && <p className="query-join-warning" role="note">{joinWarnings.length === 1 ? `No saved relationship connects ${joinWarnings[0]}; the query will use every matching row combination.` : `No saved relationships connect ${joinWarnings.join(', ')}; the query will use every matching row combination.`}</p>}

        <div className="query-grid-wrap">
          <table className="query-design-grid">
            <thead><tr><th>Field</th><th>Table</th><th>Sort</th><th className="query-show-heading">Show</th><th>Criteria</th><th>Or</th></tr></thead>
            <tbody>
              {columns.map((column) => <tr key={`${column.table}:${column.field}`}>
                <td><strong>{column.field}</strong><small>{schemas[column.table]?.find((field) => field.name === column.field)?.accessType || 'Field'}</small></td>
                <td>{column.table}</td>
                <td><select aria-label={`Sort ${column.table}.${column.field}`} value={column.sort || ''} onChange={(event) => updateColumn(column.table, column.field, { sort: event.target.value as QueryColumnDesign['sort'] })}><option value="">(not sorted)</option><option value="Ascending">Ascending</option><option value="Descending">Descending</option></select></td>
                <td className="query-show-cell"><input type="checkbox" aria-label={`Show ${column.table}.${column.field}`} checked={column.show !== false} onChange={(event) => updateColumn(column.table, column.field, { show: event.target.checked })} /></td>
                <td><input aria-label={`Criteria for ${column.table}.${column.field}`} placeholder="e.g. > 100 or = 'Active'" value={column.criteria || ''} onChange={(event) => updateColumn(column.table, column.field, { criteria: event.target.value })} /></td>
                <td><input aria-label={`Or criteria for ${column.table}.${column.field}`} placeholder="optional" value={column.orCriteria || ''} onChange={(event) => updateColumn(column.table, column.field, { orCriteria: event.target.value })} /></td>
              </tr>)}
              {!columns.length && <tr><td colSpan={6} className="query-grid-empty">Add a table to start choosing fields.</td></tr>}
            </tbody>
          </table>
        </div>
        <p className="query-grid-hint">Criteria examples: <code>&gt; 100</code>, <code>= 'Active'</code>, <code>Like 'Sam%'</code>, <code>Is Null</code>. Use the Or column for alternate values.</p>
      </> : <label className="query-sql-editor-label">SQL statement<textarea aria-label="SQL query editor" rows={9} value={sql} spellCheck={false} onChange={(event) => setSql(event.target.value)} /></label>}

      {error && <div className="query-designer-error" role="alert">{error}</div>}
      {result?.kind === 'rows' && <section className="query-result-panel" aria-label="Query results">
        <div className="query-result-title"><strong>Results</strong><span>{result.rows.length.toLocaleString()} rows{result.truncated ? ' · preview limited to keep the app responsive' : ''}</span></div>
        {result.truncated && <p className="query-limit-note">Showing the first {result.rows.length} rows. Add criteria to narrow this query.</p>}
        <div className="query-results"><table className="grid-table"><thead><tr>{result.columns.map((column: string) => <th key={column}>{column}</th>)}</tr></thead><tbody>{result.rows.map((row: Record<string, any>, index: number) => <tr key={index}>{result.columns.map((column: string) => <td key={column}>{String(row[column] ?? '')}</td>)}</tr>)}</tbody></table></div>
      </section>}
      {result?.kind === 'exec' && <p className="query-exec-result">Query complete · {result.changes} rows affected</p>}
    </section>
  );
});
