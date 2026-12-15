import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { BookOpen, Download, RefreshCw, Search, X } from 'lucide-react';
import type { DbInfo, FieldDef } from '../types';
import { buildDatabaseDocumentationHtml } from '../services/databaseDocumentation.mjs';

type DocumentedTable = { name: string; fields: FieldDef[]; recordCount: number | null; error?: string };
type Section = 'all' | 'tables' | 'relationships' | 'query' | 'form' | 'report' | 'macro' | 'module';

const SECTIONS: { id: Section; label: string }[] = [
  { id: 'all', label: 'All objects' }, { id: 'tables', label: 'Tables' }, { id: 'relationships', label: 'Relationships' },
  { id: 'query', label: 'Queries' }, { id: 'form', label: 'Forms' }, { id: 'report', label: 'Reports' },
  { id: 'macro', label: 'Macros' }, { id: 'module', label: 'Modules' }
];

export function DatabaseDocumenterDialog({ database, onClose, onExported }: { database: DbInfo; onClose: () => void; onExported: (path: string) => void }) {
  const [tables, setTables] = useState<DocumentedTable[]>([]);
  const [relationships, setRelationships] = useState<any[]>([]);
  const [objects, setObjects] = useState(database.objects || []);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [search, setSearch] = useState('');
  const [section, setSection] = useState<Section>('all');
  const [saving, setSaving] = useState(false);
  const dialogRef = useRef<HTMLElement>(null);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  const refresh = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const [links, savedObjects] = await Promise.all([window.openAccess.listRelationships(), window.openAccess.listObjects()]);
      const results: DocumentedTable[] = [];
      for (let start = 0; start < database.tables.length; start += 4) {
        const batch = database.tables.slice(start, start + 4);
        const batchResults = await Promise.all(batch.map(async (name): Promise<DocumentedTable> => {
          try {
            const [fields, page] = await Promise.all([
              window.openAccess.getTableSchema(name),
              window.openAccess.getDatasheetPage(name, 1, 0)
            ]);
            return { name, fields, recordCount: page.total };
          } catch (cause: any) {
            return { name, fields: [], recordCount: null, error: cause?.message || 'Table metadata could not be read.' };
          }
        }));
        results.push(...batchResults);
      }
      setTables(results);
      setRelationships(links);
      setObjects(savedObjects);
    } catch (cause: any) {
      setError(cause?.message || 'Database metadata could not be loaded.');
    } finally {
      setLoading(false);
    }
  }, [database.tables]);

  useEffect(() => { void refresh(); }, [refresh]);
  useEffect(() => {
    const previouslyFocused = document.activeElement as HTMLElement | null;
    dialogRef.current?.focus();
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') { event.preventDefault(); onCloseRef.current(); }
      if (event.key === 'Tab' && dialogRef.current) {
        const items = [...dialogRef.current.querySelectorAll<HTMLElement>('button:not(:disabled), input:not(:disabled), [tabindex]:not([tabindex="-1"])')];
        if (!items.length) return;
        if (event.shiftKey && document.activeElement === items[0]) { event.preventDefault(); items.at(-1)?.focus(); }
        else if (!event.shiftKey && document.activeElement === items.at(-1)) { event.preventDefault(); items[0].focus(); }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => { window.removeEventListener('keydown', onKeyDown); previouslyFocused?.focus(); };
  }, []);

  const filteredObjects = useMemo(() => objects.filter((object) => section === 'all' || object.kind === section)
    .filter((object) => `${object.kind} ${object.name} ${object.group_name} ${JSON.stringify(object.definition)}`.toLocaleLowerCase().includes(search.trim().toLocaleLowerCase())), [objects, section, search]);
  const filteredTables = useMemo(() => tables.filter((table) => section === 'all' || section === 'tables')
    .filter((table) => `${table.name} ${table.fields.map((field) => `${field.name} ${field.accessType} ${field.description}`).join(' ')}`.toLocaleLowerCase().includes(search.trim().toLocaleLowerCase())), [tables, section, search]);
  const filteredRelationships = useMemo(() => relationships.filter((link) => section === 'all' || section === 'relationships')
    .filter((link) => `${link.from_table} ${link.from_field} ${link.to_table} ${link.to_field}`.toLocaleLowerCase().includes(search.trim().toLocaleLowerCase())), [relationships, section, search]);
  const totalFields = tables.reduce((total, table) => total + table.fields.length, 0);

  const exportHtml = async () => {
    setSaving(true);
    setError('');
    try {
      const html = buildDatabaseDocumentationHtml({ database, tables, relationships, objects });
      const result = await window.openAccess.saveDatabaseDocumentation(html, database.name);
      if (result) onExported(result.path);
    } catch (cause: any) {
      setError(cause?.message || 'The documentation report could not be saved.');
    } finally {
      setSaving(false);
    }
  };

  return <div className="database-documenter-backdrop" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(); }}>
    <section ref={dialogRef} className="database-documenter-dialog" role="dialog" aria-modal="true" aria-labelledby="database-documenter-title" tabIndex={-1}>
      <header className="database-documenter-header">
        <div className="database-documenter-brand"><span><BookOpen size={20} aria-hidden="true" /></span><div><p className="eyebrow">DATABASE TOOLS</p><h2 id="database-documenter-title">Database Documenter</h2><p>{database.name} <span title={database.path}>· {database.path}</span></p></div></div>
        <div className="database-documenter-actions"><button type="button" className="btn-sec" onClick={() => void refresh()} disabled={loading} title="Reload current database metadata"><RefreshCw size={14} /> Refresh</button><button type="button" className="btn-sec" aria-label="Close Database Documenter" onClick={onClose}><X size={16} /></button></div>
      </header>
      <div className="database-documenter-summary">
        <div><strong>{database.tables.length}</strong><span>Tables</span></div><div><strong>{totalFields}</strong><span>Fields</span></div><div><strong>{relationships.length}</strong><span>Relationships</span></div><div><strong>{objects.length}</strong><span>OpenAccess objects</span></div>
      </div>
      <div className="database-documenter-toolbar">
        <label className="database-documenter-search"><Search size={15} aria-hidden="true" /><input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Search tables, fields, and objects" aria-label="Search database documentation" /></label>
        <button type="button" className="btn-accent" onClick={() => void exportHtml()} disabled={loading || saving}><Download size={15} />{saving ? 'Saving…' : 'Export HTML report'}</button>
      </div>
      <nav className="database-documenter-sections" aria-label="Documentation sections">{SECTIONS.map((item) => <button type="button" key={item.id} className={section === item.id ? 'active' : ''} aria-pressed={section === item.id} onClick={() => setSection(item.id)}>{item.label}</button>)}</nav>
      {error && <div className="database-documenter-error" role="alert">{error}</div>}
      <main className="database-documenter-content" aria-live="polite">
        {loading ? <div className="database-documenter-empty" role="status">Reading database structure and record counts…</div> : <>
          {(section === 'all' || section === 'tables') && <section><h3>Tables <span>{filteredTables.length}</span></h3>{filteredTables.length ? filteredTables.map((table) => <details className="database-documenter-table" key={table.name}><summary><strong>{table.name}</strong><span>{table.recordCount === null ? table.error : `${table.recordCount.toLocaleString()} records · ${table.fields.length} fields`}</span></summary><div className="database-documenter-fields"><table><thead><tr><th>Field</th><th>Type</th><th>Size</th><th>Key</th><th>Required</th><th>Default</th><th>Validation</th><th>Description</th></tr></thead><tbody>{table.fields.map((field) => <tr key={field.name}><th scope="row">{field.name}</th><td>{field.accessType || field.sqlType || 'Unknown'}</td><td>{field.fieldSize ?? '—'}</td><td>{field.isPrimary ? 'Primary key' : '—'}</td><td>{field.required ? 'Yes' : 'No'}</td><td>{field.defaultValue || '—'}</td><td>{field.validationRule || '—'}</td><td>{field.description || '—'}</td></tr>)}</tbody></table></div></details>) : <p className="database-documenter-empty">No matching tables.</p>}</section>}
          {(section === 'all' || section === 'relationships') && <section><h3>Relationships <span>{filteredRelationships.length}</span></h3>{filteredRelationships.length ? <div className="database-documenter-relationships">{filteredRelationships.map((link, index) => <article key={`${link.id ?? link.from_table}-${index}`}><strong>{link.from_table}.{link.from_field}</strong><span aria-hidden="true">→</span><strong>{link.to_table}.{link.to_field}</strong><small>{link.native ? 'Native Access relationship' : 'OpenAccess relationship'} · {link.enforce_ri ? 'Referential integrity enforced' : 'No referential integrity'}</small></article>)}</div> : <p className="database-documenter-empty">No matching relationships.</p>}</section>}
          {SECTIONS.filter((item) => !['all', 'tables', 'relationships'].includes(item.id) && (section === 'all' || section === item.id)).map((item) => {
            const group = filteredObjects.filter((object) => object.kind === item.id);
            return <section key={item.id}><h3>{item.label} <span>{group.length}</span></h3><p className="database-documenter-object-note">Saved {item.label.toLowerCase()} shown here use OpenAccess Studio metadata. Native Access object definitions are not yet surfaced by this engine.</p>{group.length ? <div className="database-documenter-objects">{group.map((object) => <details key={`${object.kind}:${object.name}`}><summary>{object.name}{object.group_name && <small>· {object.group_name}</small>}</summary><pre>{JSON.stringify(object.definition, null, 2)}</pre></details>)}</div> : <p className="database-documenter-empty">No matching {item.label.toLowerCase()}.</p>}</section>;
          })}
        </>}
      </main>
      <footer className="database-documenter-footer"><span>Read-only report of metadata available to OpenAccess Studio. Native Access objects that are not exposed by the engine may be absent.</span><button type="button" className="btn-sec" onClick={onClose}>Done</button></footer>
    </section>
  </div>;
}
