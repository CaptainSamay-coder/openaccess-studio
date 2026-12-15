import { describe, expect, it } from 'vitest';
import { buildDatabaseDocumentationHtml } from '../src/services/databaseDocumentation.mjs';

describe('database documenter', () => {
  it('creates a complete, self-contained and escaped HTML dictionary', () => {
    const html = buildDatabaseDocumentationHtml({
      database: { name: 'Sales <North>', path: 'C:\\data\\sales.accdb', sizeBytes: 1024 * 1024 },
      tables: [{ name: 'Order <Header>', recordCount: 12, fields: [
        { name: 'OrderID', accessType: 'AutoNumber', isPrimary: true, required: true },
        { name: 'Note', accessType: 'Long Text', description: '<img src=x onerror=alert(1)>' }
      ] }],
      relationships: [{ from_table: 'Order <Header>', from_field: 'CustomerID', to_table: 'Customers', to_field: 'ID', enforce_ri: true, cascade_updates: true }],
      objects: [{ kind: 'query', name: 'Open Orders', group_name: 'Sales', definition: { sql: 'SELECT * FROM [Order <Header>]' }, created_at: '2026-01-01' }],
      generatedAt: '2026-12-14T00:00:00.000Z'
    });

    expect(html).toContain('Database documentation');
    expect(html).toContain('12 records');
    expect(html).toContain('Primary key');
    expect(html).toContain('Referential integrity');
    expect(html).toContain('Open Orders');
    expect(html).toContain('SELECT * FROM [Order &lt;Header&gt;]');
    expect(html).toContain('&lt;img src=x onerror=alert(1)&gt;');
    expect(html).not.toContain('<img src=x');
    expect(html).not.toContain('<script');
    expect(html).toContain("default-src 'none'");
  });

  it('handles empty databases and non-serializable saved definitions', () => {
    const circular = {};
    circular.self = circular;
    const html = buildDatabaseDocumentationHtml({
      database: { name: 'Empty', path: '', sizeBytes: 0 },
      tables: [], relationships: [],
      objects: [{ kind: 'module', name: 'Broken Definition', definition: circular }]
    });
    expect(html).toContain('This database has no tables.');
    expect(html).toContain('No relationships are defined.');
    expect(html).toContain('[Definition could not be serialized]');
  });
});
