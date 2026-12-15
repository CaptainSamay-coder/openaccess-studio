const quoteIdentifier = (value) => `[${String(value).replaceAll(']', ']]')}]`;

function legacyFieldCriterion(where, field) {
  const source = String(where ?? '').trim();
  const escapedField = String(field).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const match = new RegExp('^(?:\\[' + escapedField + '\\]|"' + escapedField + '"|' + escapedField + ')\\s*(IS\\s+NOT\\s+NULL|IS\\s+NULL|NOT\\s+LIKE|LIKE|<>|!=|<=|>=|=|<|>)\\s*(.*)$', 'i').exec(source);
  if (!match) return '';
  const operator = match[1].toUpperCase().replace(/\s+/g, ' ');
  return operator === 'IS NULL' || operator === 'IS NOT NULL' ? operator : `${operator} ${match[2]}`.trim();
}

function criterionOperand(value) {
  const trimmed = String(value ?? '').trim();
  if (!trimmed) return '';
  if (/^(?:NULL|TRUE|FALSE)$/i.test(trimmed) || /^[-+]?\d+(?:\.\d+)?$/.test(trimmed) || /^'.*'$/.test(trimmed) || /^".*"$/.test(trimmed)) return trimmed;
  return `'${trimmed.replaceAll("'", "''")}'`;
}

export function buildQuerySql({ tables = [], columns = [], relationships = [], joinTypes = {} } = {}) {
  const selectedTables = [...new Set(tables.filter((name) => typeof name === 'string' && name.trim()))];
  if (!selectedTables.length) throw new Error('Add at least one table to the query.');

  const totalFunctions = { SUM: 'SUM', COUNT: 'COUNT', AVERAGE: 'AVG', MIN: 'MIN', MAX: 'MAX' };
  const hasTotals = columns.some((column) => column.total);
  const projectedColumns = columns.filter((column) => column.show !== false && column.table && column.field && column.total !== 'WHERE');
  if (hasTotals && !projectedColumns.length) throw new Error('Select at least one output field for a Totals query.');
  const projection = projectedColumns.length
    ? projectedColumns.map((column) => {
      const expression = `${quoteIdentifier(column.table)}.${quoteIdentifier(column.field)}`;
      const aggregate = totalFunctions[String(column.total || '').toUpperCase()];
      const value = aggregate ? `${aggregate}(${expression})` : expression;
      if (selectedTables.length === 1 && !aggregate) return value;
      const alias = `${aggregate ? `${column.total} of ` : ''}${column.table}.${column.field}`;
      return `${value} AS ${quoteIdentifier(alias)}`;
    }).join(', ')
    : '*';

  let from = quoteIdentifier(selectedTables[0]);
  const joined = new Set([selectedTables[0]]);
  for (const table of selectedTables.slice(1)) {
    const relation = relationships.find((item) =>
      (item.from_table === table && joined.has(item.to_table)) ||
      (item.to_table === table && joined.has(item.from_table))
    );
    if (relation) {
      const leftTable = relation.from_table;
      const rightTable = relation.to_table;
      const leftFields = relation.from_fields || [relation.from_field];
      const rightFields = relation.to_fields || [relation.to_field];
      if (leftFields.length !== rightFields.length || !leftFields.length) throw new Error(`Relationship between ${leftTable} and ${rightTable} has mismatched fields.`);
      const joinConditions = leftFields.map((field, index) => `${quoteIdentifier(leftTable)}.${quoteIdentifier(field)} = ${quoteIdentifier(rightTable)}.${quoteIdentifier(rightFields[index])}`);
      const requestedType = String(joinTypes[table] || 'INNER').toUpperCase();
      const joinType = ['INNER', 'LEFT', 'RIGHT'].includes(requestedType) ? requestedType : 'INNER';
      from += ` ${joinType} JOIN ${quoteIdentifier(table)} ON ${joinConditions.join(' AND ')}`;
    } else {
      from += ` INNER JOIN ${quoteIdentifier(table)} ON 1 = 1`;
    }
    joined.add(table);
  }

  const conditions = [];
  const havingConditions = [];
  for (const column of columns) {
    const fieldName = `${quoteIdentifier(column.table)}.${quoteIdentifier(column.field)}`;
    const aggregate = hasTotals ? totalFunctions[String(column.total || '').toUpperCase()] : '';
    const field = aggregate ? `${aggregate}(${fieldName})` : fieldName;
    const criterion = String(column.criteria ?? '').trim();
    const orCriterion = String(column.orCriteria ?? '').trim();
    const parts = [criterion, orCriterion].filter(Boolean).map((value) => {
      const match = /^(IS\s+NOT\s+NULL|IS\s+NULL|NOT\s+LIKE|LIKE|<>|!=|<=|>=|=|<|>)\s*(.*)$/i.exec(value);
      if (!match) return `${field} = ${criterionOperand(value)}`;
      const operator = match[1].toUpperCase().replace(/\s+/g, ' ');
      if (operator === 'IS NULL' || operator === 'IS NOT NULL') return `${field} ${operator}`;
      const operand = criterionOperand(match[2]);
      if (!operand) throw new Error(`Enter a value after ${operator} for ${column.field}.`);
      return `${field} ${operator} ${operand}`;
    });
    const destination = hasTotals && totalFunctions[String(column.total || '').toUpperCase()] ? havingConditions : conditions;
    if (parts.length === 1) destination.push(parts[0]);
    if (parts.length === 2) destination.push(`(${parts[0]} OR ${parts[1]})`);
  }

  const groupBy = hasTotals ? columns.filter((column) => column.total === 'GROUP BY' && column.field)
    .map((column) => `${quoteIdentifier(column.table)}.${quoteIdentifier(column.field)}`) : [];
  const order = columns.filter((column) => column.sort === 'Ascending' || column.sort === 'Descending')
    .map((column) => {
      const expression = `${quoteIdentifier(column.table)}.${quoteIdentifier(column.field)}`;
      const aggregate = totalFunctions[String(column.total || '').toUpperCase()];
      return `${aggregate ? `${aggregate}(${expression})` : expression} ${column.sort === 'Ascending' ? 'ASC' : 'DESC'}`;
    });
  return `SELECT ${projection} FROM ${from}${conditions.length ? ` WHERE ${conditions.join(' AND ')}` : ''}${groupBy.length ? ` GROUP BY ${groupBy.join(', ')}` : ''}${havingConditions.length ? ` HAVING ${havingConditions.join(' AND ')}` : ''}${order.length ? ` ORDER BY ${order.join(', ')}` : ''};`;
}

export function createQueryDesignRows(tableSchemas, definition = {}) {
  const selectedTables = definition.tables || (definition.table ? [definition.table] : []);
  const savedRows = Array.isArray(definition.columns) ? definition.columns : [];
  const oldSelected = new Set(definition.selectedCols || []);
  return selectedTables.flatMap((table) => (tableSchemas[table] || []).map((field) => {
    const prior = savedRows.find((item) => item.table === table && item.field === field.name);
    const isLegacySelected = definition.table === table && oldSelected.has(field.name);
    return {
      table,
      field: field.name,
      show: prior?.show ?? (savedRows.length ? false : oldSelected.size ? isLegacySelected : selectedTables.length === 1),
      sort: prior?.sort || (definition.table === table && definition.sortBy === field.name ? 'Ascending' : ''),
      criteria: prior?.criteria || (definition.table === table && !savedRows.length ? legacyFieldCriterion(definition.criteria, field.name) : ''),
      orCriteria: prior?.orCriteria || '',
      total: prior?.total || ''
    };
  }));
}
