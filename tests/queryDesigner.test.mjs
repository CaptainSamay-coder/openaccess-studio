import { describe, expect, it } from 'vitest';
import { buildQuerySql, createQueryDesignRows } from '../src/services/queryDesigner.mjs';

describe('Access-style query designer SQL generation', () => {
  it('builds a single-table query with selected fields, criteria, and sorting', () => {
    const sql = buildQuerySql({
      tables: ['Orders'],
      columns: [
        { table: 'Orders', field: 'Order ID', show: true, criteria: '>= 10', sort: 'Descending' },
        { table: 'Orders', field: 'Status', show: false, criteria: "= 'Open'", orCriteria: "= 'Pending'" }
      ]
    });
    expect(sql).toBe('SELECT [Orders].[Order ID] FROM [Orders] WHERE [Orders].[Order ID] >= 10 AND ([Orders].[Status] = \'Open\' OR [Orders].[Status] = \'Pending\') ORDER BY [Orders].[Order ID] DESC;');
  });

  it('builds grouped aggregate queries with HAVING, pre-aggregation filters, and aggregate sorting', () => {
    const sql = buildQuerySql({ tables: ['People'], columns: [
      { table: 'People', field: 'Department', show: true, total: 'GROUP BY' },
      { table: 'People', field: 'Salary', show: true, total: 'SUM', criteria: '>= 500', sort: 'Descending' },
      { table: 'People', field: 'Active', show: false, total: 'WHERE', criteria: '= true' }
    ] });
    expect(sql).toBe('SELECT [People].[Department], SUM([People].[Salary]) AS [SUM of People.Salary] FROM [People] WHERE [People].[Active] = true GROUP BY [People].[Department] HAVING SUM([People].[Salary]) >= 500 ORDER BY SUM([People].[Salary]) DESC;');
  });

  it('requires at least one visible output field in a totals query', () => {
    expect(() => buildQuerySql({ tables: ['People'], columns: [{ table: 'People', field: 'Age', show: false, total: 'GROUP BY' }] })).toThrow('Select at least one output field for a Totals query.');
  });

  it('joins related tables and disambiguates output column names', () => {
    const sql = buildQuerySql({
      tables: ['Customers', 'Orders'],
      columns: [
        { table: 'Customers', field: 'ID', show: true },
        { table: 'Orders', field: 'ID', show: true }
      ],
      relationships: [{ from_table: 'Orders', from_field: 'CustomerID', to_table: 'Customers', to_field: 'ID' }]
    });
    expect(sql).toContain('FROM [Customers] INNER JOIN [Orders] ON [Orders].[CustomerID] = [Customers].[ID]');
    expect(sql).toContain('[Customers].[ID] AS [Customers.ID]');
    expect(sql).toContain('[Orders].[ID] AS [Orders.ID]');
  });

  it('joins every column in a native composite relationship', () => {
    const sql = buildQuerySql({
      tables: ['LineItems', 'ProductVersions'],
      columns: [],
      relationships: [{
        from_table: 'LineItems', from_fields: ['ProductID', 'VersionID'],
        to_table: 'ProductVersions', to_fields: ['ProductID', 'VersionID']
      }]
    });
    expect(sql).toBe('SELECT * FROM [LineItems] INNER JOIN [ProductVersions] ON [LineItems].[ProductID] = [ProductVersions].[ProductID] AND [LineItems].[VersionID] = [ProductVersions].[VersionID];');
  });

  it.each([['INNER', 'INNER JOIN'], ['LEFT', 'LEFT JOIN'], ['RIGHT', 'RIGHT JOIN']])('builds a %s join selected for the added table', (joinType, sqlJoin) => {
    const sql = buildQuerySql({
      tables: ['Customers', 'Orders'], columns: [],
      relationships: [{ from_table: 'Orders', from_field: 'CustomerID', to_table: 'Customers', to_field: 'ID' }],
      joinTypes: { Orders: joinType }
    });
    expect(sql).toContain(`${sqlJoin} [Orders]`);
  });

  it('uses a cartesian join when no relationship exists, preserving the user warning path', () => {
    expect(buildQuerySql({ tables: ['A', 'B'], columns: [] })).toBe('SELECT * FROM [A] INNER JOIN [B] ON 1 = 1;');
  });

  it('escapes identifiers and quotes bare text criteria safely', () => {
    expect(buildQuerySql({
      tables: ['Odd"Table'],
      columns: [{ table: 'Odd"Table', field: 'Owner', criteria: "O'Brien" }]
    })).toBe('SELECT [Odd"Table].[Owner] FROM [Odd"Table] WHERE [Odd"Table].[Owner] = \'O\'\'Brien\';');
  });

  it('rejects missing comparison operands and missing tables', () => {
    expect(() => buildQuerySql({ tables: ['People'], columns: [{ table: 'People', field: 'Age', criteria: '>' }] })).toThrow('Enter a value after > for Age.');
    expect(() => buildQuerySql()).toThrow('Add at least one table to the query.');
  });

  it('restores legacy single-table query objects into field rows', () => {
    const rows = createQueryDesignRows({ People: [{ name: 'Name' }, { name: 'Age' }] }, {
      table: 'People', selectedCols: ['Name'], sortBy: 'Age', criteria: "Age > 18"
    });
    expect(rows).toEqual([
      { table: 'People', field: 'Name', show: true, sort: '', criteria: '', orCriteria: '', total: '' },
      { table: 'People', field: 'Age', show: false, sort: 'Ascending', criteria: '> 18', orCriteria: '', total: '' }
    ]);
  });
});
