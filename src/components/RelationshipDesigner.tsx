import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { GitBranch, GripVertical, KeyRound, Link2, Plus, Trash2 } from 'lucide-react';
import type { DbInfo, FieldDef } from '../types';

type Relationship = {
  id: number | string;
  from_table: string;
  from_field: string;
  to_table: string;
  to_field: string;
  from_fields?: string[];
  to_fields?: string[];
  enforce_ri?: boolean;
  cascade_updates?: boolean;
  cascade_deletes?: boolean;
  native?: boolean;
  readOnly?: boolean;
};
type Point = { x: number; y: number };

const CARD_WIDTH = 236;
const FIELD_ROW = 26;
const HEADER_HEIGHT = 38;
const FOOTER_HEIGHT = 30;

function initialPositions(tables: string[], schemas: Record<string, FieldDef[]>) {
  const points: Record<string, Point> = {};
  let y = 24;
  for (let i = 0; i < tables.length; i += 1) {
    const table = tables[i];
    points[table] = { x: 24 + (i % 3) * 310, y };
    if (i % 3 === 2 || i === tables.length - 1) {
      const rowTables = tables.slice(Math.floor(i / 3) * 3, Math.min(tables.length, Math.floor(i / 3) * 3 + 3));
      y += Math.max(...rowTables.map((name) => HEADER_HEIGHT + (schemas[name]?.length || 0) * FIELD_ROW + FOOTER_HEIGHT), 180) + 56;
    }
  }
  return points;
}

export function RelationshipDesigner({ database, setStatus }: { database: DbInfo; setStatus: (message: string) => void }) {
  const tables = database.tables;
  const storageKey = `oas:relationship-layout:${database.path}`;
  const [schemas, setSchemas] = useState<Record<string, FieldDef[]>>({});
  const [relationships, setRelationships] = useState<Relationship[]>([]);
  const [positions, setPositions] = useState<Record<string, Point>>({});
  const [fromTable, setFromTable] = useState(tables[0] || '');
  const [fromField, setFromField] = useState('');
  const [toTable, setToTable] = useState(tables[1] || tables[0] || '');
  const [toField, setToField] = useState('');
  const [enforceRi, setEnforceRi] = useState(true);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  const refresh = useCallback(async () => {
    setLoading(true);
    try {
      const [nextRelationships, ...tableSchemas] = await Promise.all([
        window.openAccess.listRelationships(),
        ...tables.map((table) => window.openAccess.getTableSchema(table)),
      ]);
      const nextSchemas = Object.fromEntries(tables.map((table, index) => [table, tableSchemas[index] as FieldDef[]]));
      setRelationships(nextRelationships as Relationship[]);
      setSchemas(nextSchemas);
      const defaults = initialPositions(tables, nextSchemas);
      let stored: Record<string, Point> = {};
      try { stored = JSON.parse(localStorage.getItem(storageKey) || '{}'); } catch { stored = {}; }
      setPositions(Object.fromEntries(tables.map((table) => [table, stored[table] || defaults[table]])));
      setFromTable((current) => tables.includes(current) ? current : tables[0] || '');
      setToTable((current) => tables.includes(current) ? current : tables[1] || tables[0] || '');
      setStatus(`${tables.length} tables · ${nextRelationships.length} relationships`);
    } catch (error) {
      setStatus(`Could not load relationships: ${error instanceof Error ? error.message : String(error)}`);
    } finally { setLoading(false); }
  }, [database.path, setStatus, storageKey, tables]);

  useEffect(() => { void refresh(); }, [refresh]);
  useEffect(() => {
    if (Object.keys(positions).length) localStorage.setItem(storageKey, JSON.stringify(positions));
  }, [positions, storageKey]);
  useEffect(() => {
    const fields = schemas[fromTable] || [];
    if (!fields.some((field) => field.name === fromField)) setFromField(fields[0]?.name || '');
  }, [fromTable, fromField, schemas]);
  useEffect(() => {
    const fields = schemas[toTable] || [];
    if (!fields.some((field) => field.name === toField)) setToField(fields[0]?.name || '');
  }, [toTable, toField, schemas]);

  const canvasSize = useMemo(() => {
    const values = Object.entries(positions);
    const width = Math.max(980, ...values.map(([name, point]) => point.x + CARD_WIDTH + 32));
    const height = Math.max(540, ...values.map(([name, point]) => point.y + HEADER_HEIGHT + (schemas[name]?.length || 0) * FIELD_ROW + FOOTER_HEIGHT + 40));
    return { width, height };
  }, [positions, schemas]);

  const pointFor = (table: string) => {
    const point = positions[table] || { x: 24, y: 24 };
    const fieldCount = schemas[table]?.length || 0;
    return { x: point.x + CARD_WIDTH / 2, y: point.y + HEADER_HEIGHT + fieldCount * FIELD_ROW / 2 };
  };

  const createRelationship = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!fromTable || !toTable || !fromField || !toField) {
      setStatus('Choose a table and field at both ends of the relationship.');
      return;
    }
    setSaving(true);
    try {
      const next = await window.openAccess.addRelationship(fromTable, fromField, toTable, toField, enforceRi);
      setRelationships(next as Relationship[]);
      setStatus(`Relationship created: ${fromTable}.${fromField} → ${toTable}.${toField}`);
    } catch (error) {
      setStatus(`Relationship could not be created: ${error instanceof Error ? error.message : String(error)}`);
    } finally { setSaving(false); }
  };

  const removeRelationship = async (relationship: Relationship) => {
    if (relationship.readOnly || relationship.native) return;
    if (!window.confirm(`Delete the relationship from ${relationship.from_table}.${relationship.from_field} to ${relationship.to_table}.${relationship.to_field}?`)) return;
    const relationshipId = Number(relationship.id);
    if (!Number.isSafeInteger(relationshipId)) {
      setStatus('This relationship has no writable local identifier.');
      return;
    }
    try {
      setRelationships(await window.openAccess.deleteRelationship(relationshipId) as Relationship[]);
      setStatus('Relationship deleted.');
    } catch (error) {
      setStatus(`Relationship could not be deleted: ${error instanceof Error ? error.message : String(error)}`);
    }
  };

  const beginDrag = (event: React.PointerEvent<HTMLButtonElement>, table: string) => {
    event.preventDefault();
    event.currentTarget.setPointerCapture(event.pointerId);
    const start = positions[table] || { x: 24, y: 24 };
    const origin = { x: event.clientX, y: event.clientY };
    const move = (moveEvent: PointerEvent) => setPositions((current) => ({
      ...current,
      [table]: { x: Math.max(8, start.x + moveEvent.clientX - origin.x), y: Math.max(8, start.y + moveEvent.clientY - origin.y) },
    }));
    const end = () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', end);
      window.removeEventListener('pointercancel', end);
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', end, { once: true });
    window.addEventListener('pointercancel', end, { once: true });
  };

  return (
    <section className="relationship-designer" aria-labelledby="relationship-designer-title">
      <header className="relationship-designer-heading">
        <div><span className="relationship-eyebrow"><GitBranch size={14} /> DATABASE DESIGN</span><h2 id="relationship-designer-title">Relationships</h2><p>Arrange tables, inspect their fields, and connect related data.</p></div>
        <div className="relationship-count"><strong>{relationships.length}</strong><span>relationships</span><strong>{tables.length}</strong><span>tables</span></div>
      </header>

      <form className="relationship-create" onSubmit={(event) => void createRelationship(event)}>
        <div className="relationship-create-title"><Link2 size={16} /><strong>Create relationship</strong><span>Link a foreign key to its matching primary key.</span></div>
        <label>Related table<select value={fromTable} onChange={(event) => setFromTable(event.target.value)} required>{tables.map((table) => <option key={table} value={table}>{table}</option>)}</select></label>
        <label>Related field<select value={fromField} onChange={(event) => setFromField(event.target.value)} required>{(schemas[fromTable] || []).map((field) => <option key={field.name} value={field.name}>{field.name}{field.isPrimary ? ' · Primary key' : ''}</option>)}</select></label>
        <span className="relationship-arrow" aria-hidden="true">→</span>
        <label>Primary table<select value={toTable} onChange={(event) => setToTable(event.target.value)} required>{tables.map((table) => <option key={table} value={table}>{table}</option>)}</select></label>
        <label>Primary field<select value={toField} onChange={(event) => setToField(event.target.value)} required>{(schemas[toTable] || []).map((field) => <option key={field.name} value={field.name}>{field.name}{field.isPrimary ? ' · Primary key' : ''}</option>)}</select></label>
        <label className="relationship-enforce"><input type="checkbox" checked={enforceRi} onChange={(event) => setEnforceRi(event.target.checked)} /> Enforce referential integrity</label>
        <button className="btn-accent" type="submit" disabled={saving || loading || !tables.length}><Plus size={15} />{saving ? 'Creating…' : 'Create'}</button>
      </form>

      <div className="relationship-canvas-toolbar"><div><strong>Diagram</strong><span>Drag a table by its title bar to arrange the workspace.</span></div><button type="button" className="btn-sec" onClick={() => { setPositions(initialPositions(tables, schemas)); setStatus('Diagram layout reset.'); }}>Reset layout</button></div>
      <div className="relationship-canvas-viewport" aria-label="Relationship diagram">
        {loading ? <div className="relationship-canvas-empty">Loading database schema…</div> : !tables.length ? <div className="relationship-canvas-empty">Create or import a table to start a relationship diagram.</div> : (
          <div className="relationship-canvas" style={{ width: canvasSize.width, height: canvasSize.height }}>
            <svg className="relationship-connectors" width={canvasSize.width} height={canvasSize.height} aria-hidden="true">
              <defs><marker id="relationship-arrowhead" markerWidth="9" markerHeight="9" refX="7" refY="4.5" orient="auto"><path d="M0,0 L9,4.5 L0,9 z" className="relationship-arrowhead" /></marker></defs>
              {relationships.map((relationship, index) => {
                const from = pointFor(relationship.from_table);
                const to = pointFor(relationship.to_table);
                if (!positions[relationship.from_table] || !positions[relationship.to_table]) return null;
                const bend = Math.max(42, Math.abs(to.x - from.x) * 0.34);
                const direction = to.x >= from.x ? 1 : -1;
                const path = `M ${from.x} ${from.y} C ${from.x + bend * direction} ${from.y}, ${to.x - bend * direction} ${to.y}, ${to.x} ${to.y}`;
                return <g key={`${String(relationship.id)}-${index}`} className="relationship-connector"><path d={path} markerEnd="url(#relationship-arrowhead)" /><title>{relationship.from_table}.{relationship.from_field} → {relationship.to_table}.{relationship.to_field}{relationship.enforce_ri ? ' · Enforced' : ''}</title></g>;
              })}
            </svg>
            {tables.map((table) => {
              const point = positions[table] || { x: 24, y: 24 };
              const fields = schemas[table] || [];
              return <article className="relationship-table-card" key={table} style={{ left: point.x, top: point.y, width: CARD_WIDTH }}>
                <button className="relationship-table-title" type="button" onPointerDown={(event) => beginDrag(event, table)} aria-label={`Drag ${table} table`}><GripVertical size={15} /><span>{table}</span><small>{fields.length} fields</small></button>
                <div className="relationship-table-fields">{fields.map((field) => <div className={`relationship-table-field${field.isPrimary ? ' is-primary' : ''}`} key={field.name}><span>{field.isPrimary && <KeyRound size={12} />}{field.name}</span><small>{field.accessType}</small></div>)}</div>
                <footer><span>{relationships.filter((relationship) => relationship.from_table === table || relationship.to_table === table).length} links</span><span>TABLE</span></footer>
              </article>;
            })}
          </div>
        )}
      </div>

      <section className="relationship-list" aria-label="Saved relationships">
        <div className="relationship-list-heading"><h3>Saved relationships</h3><span>{relationships.length}</span></div>
        {!relationships.length ? <p className="relationship-list-empty">No relationships yet. Choose fields above to create one.</p> : relationships.map((relationship, index) => <article className="relationship-list-row" key={`${String(relationship.id)}-${index}`}>
          <div className="relationship-list-endpoint"><small>RELATED</small><strong>{relationship.from_table}.{relationship.from_field}</strong></div><span className="relationship-list-arrow">→</span><div className="relationship-list-endpoint"><small>PRIMARY</small><strong>{relationship.to_table}.{relationship.to_field}</strong></div>
          <span className={`relationship-integrity${relationship.enforce_ri ? ' active' : ''}`}>{relationship.enforce_ri ? 'Integrity enforced' : 'No integrity rule'}{relationship.cascade_updates ? ' · Cascade updates' : ''}{relationship.cascade_deletes ? ' · Cascade deletes' : ''}</span>
          <span className="relationship-source">{relationship.native ? 'Access' : 'OpenAccess'}</span><button type="button" className="relationship-delete" disabled={!!(relationship.readOnly || relationship.native)} title={relationship.native ? 'Native Access relationship is read-only here' : 'Delete relationship'} aria-label={`Delete ${relationship.from_table}.${relationship.from_field} relationship`} onClick={() => void removeRelationship(relationship)}><Trash2 size={14} /></button>
        </article>)}
      </section>
    </section>
  );
}
