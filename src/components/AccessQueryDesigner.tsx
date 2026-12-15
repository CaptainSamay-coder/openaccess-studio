import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Braces, Play, Plus, Save, Sigma, Table2 } from 'lucide-react';
import type { DbInfo } from '../types';
import { buildQuerySql, createQueryDesignRows, type QueryColumnDesign } from '../services/queryDesigner.mjs';
import { bindQueryParameterValues, prepareQueryParameters, stripTrailingSqlTerminator, type PreparedQuery } from '../services/queryParameters.mjs';
import { nativeQueryExecutionPolicy, sqlActionKind } from '../services/nativeQueryPolicy.mjs';

type Relationship = { from_table: string; from_field: string; to_table: string; to_field: string; from_fields?: string[]; to_fields?: string[] };

export const AccessQueryDesigner = React.memo(function AccessQueryDesigner({ name, dbInfo, onSaved, setStatus }: {
  name: string;
  dbInfo: DbInfo;
  onSaved: () => Promise<void>;
  setStatus: (status: string) => void;
}) {
  const object = dbInfo.objects.find((item) => item.kind === 'query' && item.name === name);
  const definition = object?.definition || {};
  const nativeAccess = Boolean(definition.nativeAccess);
  const nativeQueryType = String(definition.accessQueryType || 'UNKNOWN').toUpperCase();
  const nativePolicy = nativeQueryExecutionPolicy(nativeQueryType, String(definition.sql || ''));
  const canRunNative = nativePolicy.mode !== 'unsupported';
  const initialTables = (definition.tables as string[] | undefined) || (definition.table ? [definition.table] : []);
  const [tables, setTables] = useState<string[]>(nativeAccess ? [] : initialTables.length ? initialTables : dbInfo.tables.slice(0, 1));
  const [tableToAdd, setTableToAdd] = useState('');
  const [schemas, setSchemas] = useState<Record<string, Array<{ name: string; accessType?: string }>>>({});
  const [columns, setColumns] = useState<QueryColumnDesign[]>(Array.isArray(definition.columns) ? definition.columns : []);
  const [showTotals, setShowTotals] = useState(() => Array.isArray(definition.columns) && definition.columns.some((column: QueryColumnDesign) => column.total));
  const [joinTypes, setJoinTypes] = useState<Record<string, 'INNER' | 'LEFT' | 'RIGHT'>>(() => {
    const stored = definition.joinTypes && typeof definition.joinTypes === 'object' ? definition.joinTypes as Record<string, string> : {};
    return Object.fromEntries(Object.entries(stored).map(([table, type]) => [table, ['INNER', 'LEFT', 'RIGHT'].includes(type.toUpperCase()) ? type.toUpperCase() : 'INNER'])) as Record<string, 'INNER' | 'LEFT' | 'RIGHT'>;
  });
  const [relationships, setRelationships] = useState<Relationship[]>([]);
  const [mode, setMode] = useState<'design' | 'sql'>(() => definition.table || definition.tables?.length ? 'design' : 'sql');
  const [sql, setSql] = useState<string>(definition.sql || 'SELECT 1 AS Result;');
  const [result, setResult] = useState<any>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [actionConfirmation, setActionConfirmation] = useState<string | null>(null);
  const [parameterRun, setParameterRun] = useState<{ prepared: PreparedQuery; values: Record<string, string> } | null>(null);
  const [parameterDialogError, setParameterDialogError] = useState('');
  const parameterDialogRef = useRef<HTMLFormElement>(null);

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
          return defaults.map((column) => {
            const prior = previous.get(`${column.table}\u0000${column.field}`);
            return { ...column, total: prior?.total || (showTotals ? 'GROUP BY' : '') };
          });
        });
      } catch (reason: any) {
        if (active) setError(reason?.message || 'Could not load table fields and relationships.');
      }
    };
    if (tables.length) void load();
    else { setSchemas({}); setColumns([]); }
    return () => { active = false; };
  }, [tables, definition, showTotals]);

  useEffect(() => {
    if (!parameterRun) return;
    const previouslyFocused = document.activeElement as HTMLElement | null;
    parameterDialogRef.current?.focus();
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !busy) { event.preventDefault(); setParameterRun(null); }
      if (event.key === 'Tab' && parameterDialogRef.current) {
        const controls = [...parameterDialogRef.current.querySelectorAll<HTMLElement>('input:not(:disabled), button:not(:disabled)')];
        if (event.shiftKey && document.activeElement === controls[0]) { event.preventDefault(); controls.at(-1)?.focus(); }
        else if (!event.shiftKey && document.activeElement === controls.at(-1)) { event.preventDefault(); controls[0]?.focus(); }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => { window.removeEventListener('keydown', onKeyDown); previouslyFocused?.focus(); };
  }, [Boolean(parameterRun), busy]);

  const buildSql = useCallback(() => buildQuerySql({ tables, columns, relationships, joinTypes }), [tables, columns, relationships, joinTypes]);
  const joinWarnings = useMemo(() => tables.slice(1).filter((table) => !relationships.some((relationship) =>
    relationship.from_table === table && tables.slice(0, tables.indexOf(table)).includes(relationship.to_table) ||
    relationship.to_table === table && tables.slice(0, tables.indexOf(table)).includes(relationship.from_table)
  )), [tables, relationships]);

  const updateColumn = (table: string, field: string, patch: Partial<QueryColumnDesign>) => {
    setColumns((current) => current.map((column) => column.table === table && column.field === field ? { ...column, ...patch } : column));
  };

  const execute = async (prepared: PreparedQuery, values: Record<string, string> = {}) => {
    setError(null);
    setBusy(true);
    try {
      const executableSql = nativeAccess ? stripTrailingSqlTerminator(prepared.sql) : prepared.sql;
      const queryResult = await window.openAccess.runSql(executableSql, bindQueryParameterValues(prepared, values));
      setResult(queryResult);
      setStatus(queryResult.kind === 'exec' ? `Query ${name} completed · ${queryResult.changes ?? 0} rows affected` : `Query ${name} executed`);
      return true;
    } catch (reason: any) {
      setError(reason?.message || 'The query could not be run.');
      return false;
    } finally {
      setBusy(false);
    }
  };

  const run = async (confirmedAction = false) => {
    setError(null);
    setParameterDialogError('');
    try {
      const statement = mode === 'design' ? buildSql() : sql;
      if (mode === 'design') setSql(statement);
      const action = nativeAccess
        ? nativePolicy.mode === 'action' ? nativePolicy.action : null
        : sqlActionKind(statement);
      if (nativeAccess && !canRunNative) {
        setError(`The ${nativeQueryType} Access QueryDef is shown for inspection, but this SQL form is not enabled for execution in OpenAccess Studio.`);
        return;
      }
      if (action && !confirmedAction) { setActionConfirmation(action); return; }
      setActionConfirmation(null);
      const prepared = prepareQueryParameters(statement);
      if (prepared.prompts.length) {
        setParameterRun({ prepared, values: Object.fromEntries(prepared.prompts.map((prompt) => [prompt.key, ''])) });
        return;
      }
      await execute(prepared);
    } catch (reason: any) {
      setError(reason?.message || 'The query could not be prepared.');
    }
  };

  const runWithParameters = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!parameterRun) return;
    setParameterDialogError('');
    const ok = await execute(parameterRun.prepared, parameterRun.values);
    if (ok) setParameterRun(null);
    else setParameterDialogError('The database rejected this parameter value. Review the query error below and correct the value.');
  };

  const save = async () => {
    if (nativeAccess) return;
    setError(null);
    setBusy(true);
    try {
      const statement = mode === 'design' ? buildSql() : sql;
      setSql(statement);
      const savedDefinition = mode === 'design' ? {
        sql: statement,
        tables,
        columns,
        joinTypes,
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
          <div><h2>{nativeAccess ? 'Saved Access Query' : 'Query Design'}</h2><p>{nativeAccess ? `${name} · ${nativeQueryType} · Read only` : `${name} · ${tables.length} ${tables.length === 1 ? 'table' : 'tables'} · ${columns.filter((column) => column.show).length} output fields`}</p></div>
        </div>
        <div className="query-designer-actions">
          {!nativeAccess && <button className="btn-sec" onClick={() => {
            if (mode === 'design') {
              try { setSql(buildSql()); setError(null); } catch (reason: any) { setError(reason.message); return; }
            }
            setMode((current) => current === 'design' ? 'sql' : 'design');
          }}>{mode === 'design' ? <><Braces size={14} /> SQL View</> : <><Table2 size={14} /> Design View</>}</button>}
          {mode === 'design' && <button className={`btn-sec${showTotals ? ' is-active' : ''}`} aria-pressed={showTotals} title="Show or hide the Totals row" onClick={() => {
            const enable = !showTotals;
            setShowTotals(enable);
            setColumns((current) => current.map((column) => ({ ...column, total: enable ? (column.total || 'GROUP BY') : '' })));
          }}><Sigma size={14} /> Totals</button>}
          {!nativeAccess && <button className="btn-sec" disabled={busy} onClick={() => void save()}><Save size={14} /> Save</button>}
          <button className="btn-accent" disabled={busy || (nativeAccess && !canRunNative)} title={nativeAccess && !canRunNative ? 'This Access QueryDef type or SQL form is not supported for execution.' : ''} onClick={() => void run()}><Play size={14} /> {busy ? 'Working…' : 'Run'}</button>
        </div>
      </header>

      {nativeAccess && <div className="query-join-warning" role="note">Native Access QueryDef · {nativeQueryType} · Definition is read only{nativePolicy.mode === 'read' ? ' · Run executes its read query against the open database.' : nativePolicy.mode === 'action' ? ` · Run asks for confirmation before this ${nativePolicy.action} action changes records.` : ' · This query type or SQL form is not enabled for execution here.'}</div>}

      {mode === 'design' ? <>
        <div className="query-table-shelf">
          <div className="query-table-shelf-label"><Table2 size={14} /><strong>Tables</strong><span>Relationships become joins automatically</span></div>
          <div className="query-table-chips">
            {tables.map((table, index) => <span className="query-table-chip" key={table}><Table2 size={13} />{table}{index > 0 && <>
              {relationships.some((relation) => relation.from_table === table && tables.slice(0, index).includes(relation.to_table) || relation.to_table === table && tables.slice(0, index).includes(relation.from_table)) && <select className="query-join-type" aria-label={`Join type for ${table}`} title={`Choose how ${table} joins to the previous tables`} value={joinTypes[table] || 'INNER'} onChange={(event) => setJoinTypes((current) => ({ ...current, [table]: event.target.value as 'INNER' | 'LEFT' | 'RIGHT' }))}><option value="INNER">Inner</option><option value="LEFT">Left outer</option><option value="RIGHT">Right outer</option></select>}
              <button type="button" aria-label={`Remove ${table}`} onClick={() => setTables((current) => current.filter((item) => item !== table))}>×</button>
            </>}</span>)}
            {dbInfo.tables.length > tables.length && <div className="query-add-table"><select aria-label="Choose a table to add" value={tableToAdd} onChange={(event) => setTableToAdd(event.target.value)}><option value="">Add a table…</option>{dbInfo.tables.filter((table) => !tables.includes(table)).map((table) => <option key={table} value={table}>{table}</option>)}</select><button className="btn-sec" disabled={!tableToAdd} onClick={addTable}><Plus size={13} /> Add</button></div>}
          </div>
        </div>

        {joinWarnings.length > 0 && <p className="query-join-warning" role="note">{joinWarnings.length === 1 ? `No saved relationship connects ${joinWarnings[0]}; the query will use every matching row combination.` : `No saved relationships connect ${joinWarnings.join(', ')}; the query will use every matching row combination.`}</p>}

        <div className="query-grid-wrap">
          <table className="query-design-grid">
            <thead><tr><th>Field</th><th>Table</th>{showTotals && <th>Total</th>}<th>Sort</th><th className="query-show-heading">Show</th><th>Criteria</th><th>Or</th></tr></thead>
            <tbody>
              {columns.map((column) => <tr key={`${column.table}:${column.field}`}>
                <td><strong>{column.field}</strong><small>{schemas[column.table]?.find((field) => field.name === column.field)?.accessType || 'Field'}</small></td>
                <td>{column.table}</td>
                {showTotals && <td><select aria-label={`Total operation for ${column.table}.${column.field}`} value={column.total || 'GROUP BY'} onChange={(event) => updateColumn(column.table, column.field, { total: event.target.value as QueryColumnDesign['total'] })}><option value="GROUP BY">Group By</option><option value="SUM">Sum</option><option value="COUNT">Count</option><option value="AVERAGE">Average</option><option value="MIN">Min</option><option value="MAX">Max</option><option value="WHERE">Where</option></select></td>}
                <td><select aria-label={`Sort ${column.table}.${column.field}`} value={column.sort || ''} onChange={(event) => updateColumn(column.table, column.field, { sort: event.target.value as QueryColumnDesign['sort'] })}><option value="">(not sorted)</option><option value="Ascending">Ascending</option><option value="Descending">Descending</option></select></td>
                <td className="query-show-cell"><input type="checkbox" aria-label={`Show ${column.table}.${column.field}`} checked={column.show !== false} onChange={(event) => updateColumn(column.table, column.field, { show: event.target.checked })} /></td>
                <td><input aria-label={`Criteria for ${column.table}.${column.field}`} placeholder="e.g. > 100 or = 'Active'" value={column.criteria || ''} onChange={(event) => updateColumn(column.table, column.field, { criteria: event.target.value })} /></td>
                <td><input aria-label={`Or criteria for ${column.table}.${column.field}`} placeholder="optional" value={column.orCriteria || ''} onChange={(event) => updateColumn(column.table, column.field, { orCriteria: event.target.value })} /></td>
              </tr>)}
              {!columns.length && <tr><td colSpan={showTotals ? 7 : 6} className="query-grid-empty">Add a table to start choosing fields.</td></tr>}
            </tbody>
          </table>
        </div>
        <p className="query-grid-hint">Criteria examples: <code>&gt; 100</code>, <code>= 'Active'</code>, <code>Like 'Sam%'</code>, <code>Is Null</code>. Use the Or column for alternate values. Totals adds grouping, aggregate, or filter-only fields. Parameter prompts: <code>[Enter status:]</code> or <code>[Start date?]</code>.</p>
      </> : <label className="query-sql-editor-label">SQL statement<textarea aria-label="SQL query editor" rows={9} value={sql} spellCheck={false} readOnly={nativeAccess} onChange={(event) => setSql(event.target.value)} /></label>}

      {error && <div className="query-designer-error" role="alert">{error}</div>}
      {result?.kind === 'rows' && <section className="query-result-panel" aria-label="Query results">
        <div className="query-result-title"><strong>Results</strong><span>{result.rows.length.toLocaleString()} rows{result.truncated ? ' · preview limited to keep the app responsive' : ''}</span></div>
        {result.truncated && <p className="query-limit-note">Showing the first {result.rows.length} rows. Add criteria to narrow this query.</p>}
        <div className="query-results"><table className="grid-table"><thead><tr>{result.columns.map((column: string) => <th key={column}>{column}</th>)}</tr></thead><tbody>{result.rows.map((row: Record<string, any>, index: number) => <tr key={index}>{result.columns.map((column: string) => <td key={column}>{String(row[column] ?? '')}</td>)}</tr>)}</tbody></table></div>
      </section>}
      {result?.kind === 'exec' && <p className="query-exec-result">Query complete · {result.changes} rows affected</p>}
      {actionConfirmation && <div className="query-parameters-backdrop" role="presentation"><section className="query-parameters-dialog" role="alertdialog" aria-modal="true" aria-labelledby={`query-action-title-${name}`}>
        <p className="eyebrow">CONFIRM DATABASE CHANGE</p>
        <h3 id={`query-action-title-${name}`}>Run this {actionConfirmation} query?</h3>
        <p className="query-parameters-hint">This action will change data in <strong>{dbInfo.name}</strong>. Review the SQL before continuing.</p>
        <pre className="query-action-sql">{nativeAccess ? definition.sql : sql}</pre>
        <div className="query-parameters-actions"><button type="button" className="btn-sec" onClick={() => setActionConfirmation(null)}>Cancel</button><button type="button" className="btn-accent" disabled={busy} autoFocus onClick={() => void run(true)}><Play size={13} />Run {actionConfirmation} query</button></div>
      </section></div>}
      {parameterRun && <div className="query-parameters-backdrop" role="presentation">
        <form className="query-parameters-dialog" ref={parameterDialogRef} role="dialog" aria-modal="true" aria-labelledby={`query-parameters-title-${name}`} tabIndex={-1} onSubmit={runWithParameters}>
          <p className="eyebrow">QUERY PARAMETERS</p>
          <h3 id={`query-parameters-title-${name}`}>Enter values for {name}</h3>
          <p className="query-parameters-hint">Each prompt is asked once. Values are safely bound to this query.</p>
          {parameterRun.prepared.prompts.map((prompt) => <label className="query-parameter-field" key={prompt.key}><span>{prompt.label}</span><input autoFocus={parameterRun.prepared.prompts[0]?.key === prompt.key} value={parameterRun.values[prompt.key] ?? ''} onChange={(event) => setParameterRun((current) => current ? { ...current, values: { ...current.values, [prompt.key]: event.target.value } } : current)} /></label>)}
          {parameterDialogError && <p className="query-parameters-error" role="alert">{parameterDialogError}</p>}
          <div className="query-parameters-actions"><button type="button" className="btn-sec" disabled={busy} onClick={() => setParameterRun(null)}>Cancel</button><button type="submit" className="btn-accent" disabled={busy}><Play size={13} />{busy ? 'Running…' : 'Run Query'}</button></div>
        </form>
      </div>}
    </section>
  );
});
