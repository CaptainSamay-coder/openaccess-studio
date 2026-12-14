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

export function buildQuerySql({ tables = [], columns = [], relationships = [] } = {}) {
  const selectedTables = [...new Set(tables.filter((name) => typeof name === 'string' && name.trim()))];
  if (!selectedTables.length) throw new Error('Add at least one table to the query.');

  const shown = columns.filter((column) => column.show !== false && column.table && column.field);
  const projection = shown.length
    ? shown.map((column) => {
      const expression = `${quoteIdentifier(column.table)}.${quoteIdentifier(column.field)}`;
      if (selectedTables.length === 1) return expression;
      const alias = `${column.table}.${column.field}`;
      return `${expression} AS ${quoteIdentifier(alias)}`;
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
      const leftField = relation.from_field;
      const rightTable = relation.to_table;
      const rightField = relation.to_field;
      from += ` INNER JOIN ${quoteIdentifier(table)} ON ${quoteIdentifier(leftTable)}.${quoteIdentifier(leftField)} = ${quoteIdentifier(rightTable)}.${quoteIdentifier(rightField)}`;
    } else {
      from += ` INNER JOIN ${quoteIdentifier(table)} ON 1 = 1`;
    }
    joined.add(table);
  }

  const conditions = [];
  for (const column of columns) {
    const field = `${quoteIdentifier(column.table)}.${quoteIdentifier(column.field)}`;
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
    if (parts.length === 1) conditions.push(parts[0]);
    if (parts.length === 2) conditions.push(`(${parts[0]} OR ${parts[1]})`);
  }

  const order = columns.filter((column) => column.sort === 'Ascending' || column.sort === 'Descending')
    .map((column) => `${quoteIdentifier(column.table)}.${quoteIdentifier(column.field)} ${column.sort === 'Ascending' ? 'ASC' : 'DESC'}`);
  return `SELECT ${projection} FROM ${from}${conditions.length ? ` WHERE ${conditions.join(' AND ')}` : ''}${order.length ? ` ORDER BY ${order.join(', ')}` : ''};`;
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
      orCriteria: prior?.orCriteria || ''
    };
  }));
}
