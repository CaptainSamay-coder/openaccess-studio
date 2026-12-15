const escapeHtml = (value) => String(value ?? '')
  .replaceAll('&', '&amp;')
  .replaceAll('<', '&lt;')
  .replaceAll('>', '&gt;')
  .replaceAll('"', '&quot;')
  .replaceAll("'", '&#39;');

const printable = (value) => value === null || value === undefined || value === '' ? '—' : String(value);

const jsonDefinition = (definition) => {
  try {
    const text = JSON.stringify(definition ?? {}, null, 2) ?? '{}';
    return text.length > 500_000 ? `${text.slice(0, 500_000)}\n… definition truncated at 500,000 characters` : text;
  } catch {
    return '[Definition could not be serialized]';
  }
};

/** Build a self-contained, script-free HTML database dictionary from live database metadata. */
export function buildDatabaseDocumentationHtml({ database, tables, relationships, objects, generatedAt = new Date().toISOString() }) {
  const tableRows = (tables || []).map(({ name, fields = [], recordCount = null }) => `
    <section class="object" id="table-${escapeHtml(name)}">
      <h2>Table: ${escapeHtml(name)}</h2>
      <p class="meta">${recordCount === null ? 'Record count unavailable' : `${Number(recordCount).toLocaleString()} records`} · ${fields.length} fields</p>
      <table><thead><tr><th>Field</th><th>Data type</th><th>Size</th><th>Key</th><th>Required</th><th>Default</th><th>Validation</th><th>Description</th></tr></thead><tbody>
        ${fields.map((field) => `<tr><th>${escapeHtml(field.name)}</th><td>${escapeHtml(field.accessType || field.sqlType || 'Unknown')}</td><td>${escapeHtml(printable(field.fieldSize))}</td><td>${field.isPrimary ? 'Primary key' : '—'}</td><td>${field.required ? 'Yes' : 'No'}</td><td>${escapeHtml(printable(field.defaultValue))}</td><td>${escapeHtml(printable(field.validationRule))}</td><td>${escapeHtml(printable(field.description))}</td></tr>`).join('')}
      </tbody></table>
    </section>`).join('\n');

  const relationRows = (relationships || []).map((relation) => {
    const fromTable = relation.from_table ?? relation.fromTable ?? 'Unknown';
    const fromField = relation.from_field ?? relation.from_fields ?? relation.fromField ?? 'Unknown';
    const toTable = relation.to_table ?? relation.toTable ?? 'Unknown';
    const toField = relation.to_field ?? relation.to_fields ?? relation.toField ?? 'Unknown';
    const enforced = relation.enforce_ri ?? relation.enforceRi;
    const status = relation.native ? 'Native Access relationship' : relation.source === 'openaccess' ? 'OpenAccess metadata relationship' : 'Relationship';
    return `<tr><td>${escapeHtml(status)}</td><td>${escapeHtml(fromTable)}.${escapeHtml(Array.isArray(fromField) ? fromField.join(', ') : fromField)}</td><td>${escapeHtml(toTable)}.${escapeHtml(Array.isArray(toField) ? toField.join(', ') : toField)}</td><td>${enforced === undefined ? 'Unknown' : enforced ? 'Enforced' : 'Not enforced'}</td><td>${relation.cascade_updates ?? relation.cascadeUpdates ? 'Yes' : 'No'}</td><td>${relation.cascade_deletes ?? relation.cascadeDeletes ? 'Yes' : 'No'}</td></tr>`;
  }).join('\n');

  const objectGroups = ['query', 'form', 'report', 'macro', 'module'].map((kind) => {
    const matching = (objects || []).filter((object) => object.kind === kind);
    if (!matching.length) return '';
    return `<section class="object-group"><h2>${escapeHtml(kind[0].toUpperCase() + kind.slice(1))} objects (${matching.length})</h2>${matching.map((object) => `<details class="object-entry"><summary>${escapeHtml(object.name)}${object.group_name ? ` <span class="meta">· ${escapeHtml(object.group_name)}</span>` : ''}</summary><dl><dt>Created</dt><dd>${escapeHtml(printable(object.created_at))}</dd><dt>Updated</dt><dd>${escapeHtml(printable(object.updated_at))}</dd></dl><pre>${escapeHtml(jsonDefinition(object.definition))}</pre></details>`).join('')}</section>`;
  }).join('\n');

  const safeDatabaseName = escapeHtml(database?.name || 'Database');
  const safePath = escapeHtml(database?.path || '');
  const sizeBytes = Number(database?.sizeBytes || 0);
  const sizeLabel = sizeBytes ? `${(sizeBytes / 1024 / 1024).toFixed(2)} MB` : 'Unknown';
  const totals = { tables: (tables || []).length, fields: (tables || []).reduce((total, table) => total + (table.fields || []).length, 0), relationships: (relationships || []).length, objects: (objects || []).length };

  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'"><title>Database Documenter — ${safeDatabaseName}</title>
<style>
:root{font:14px/1.5 "Segoe UI",Arial,sans-serif;color:#1d2939;background:#f5f7fa}body{max-width:1100px;margin:0 auto;padding:36px 28px}header{padding:26px 30px;background:#14283d;color:#fff;border-radius:12px}header h1{margin:0 0 6px;font-size:28px}header p{margin:4px 0;color:#d4e0ed;overflow-wrap:anywhere}.summary{display:grid;grid-template-columns:repeat(4,1fr);gap:10px;margin:18px 0}.summary div,section.object,section.object-group{background:#fff;border:1px solid #dbe2ea;border-radius:9px;padding:16px}.summary strong{display:block;font-size:22px}.summary span,.meta{color:#667085;font-size:12px}h2{margin:0 0 10px;font-size:18px}section.object,section.object-group{margin:12px 0}table{width:100%;border-collapse:collapse;font-size:12px}th,td{padding:7px 8px;border-bottom:1px solid #e6eaf0;text-align:left;vertical-align:top;overflow-wrap:anywhere}thead th{background:#f2f5f8}tbody th{font-weight:600}details.object-entry{border-top:1px solid #e6eaf0;padding:10px 0}summary{cursor:pointer;font-weight:600}dl{display:grid;grid-template-columns:100px 1fr;font-size:12px}dt{color:#667085}dd{margin:0;overflow-wrap:anywhere}pre{max-height:440px;overflow:auto;padding:12px;border-radius:6px;background:#f5f7fa;white-space:pre-wrap;overflow-wrap:anywhere;font-size:11px}.empty{padding:14px;color:#667085;background:#fff;border:1px solid #dbe2ea;border-radius:8px}footer{margin:20px 0;color:#667085;font-size:11px}@media(max-width:700px){body{padding:16px 10px}.summary{grid-template-columns:repeat(2,1fr)}section.object,section.object-group{overflow:auto}}
</style></head><body>
<header><h1>Database documentation</h1><p><strong>${safeDatabaseName}</strong> · ${sizeLabel}</p><p>${safePath}</p><p>Generated ${escapeHtml(generatedAt)}</p></header>
<section class="summary" aria-label="Database summary"><div><strong>${totals.tables}</strong><span>Tables</span></div><div><strong>${totals.fields}</strong><span>Fields</span></div><div><strong>${totals.relationships}</strong><span>Relationships</span></div><div><strong>${totals.objects}</strong><span>OpenAccess Studio objects</span></div></section>
<h2>Relationships</h2>${relationRows ? `<section class="object"><table><thead><tr><th>Source</th><th>From</th><th>To</th><th>Referential integrity</th><th>Cascade updates</th><th>Cascade deletes</th></tr></thead><tbody>${relationRows}</tbody></table></section>` : '<p class="empty">No relationships are defined.</p>'}
<h2>Tables and fields</h2>${tableRows || '<p class="empty">This database has no tables.</p>'}
<h2>OpenAccess Studio saved objects</h2>${objectGroups || '<p class="empty">This database has no saved queries, forms, reports, macros, or modules in OpenAccess Studio metadata.</p>'}
<footer>Generated by OpenAccess Studio. This report describes database metadata currently exposed by the application; native Access features that are not imported or supported will not appear here.</footer>
</body></html>`;
}
