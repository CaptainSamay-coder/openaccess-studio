export function parseCsv(text) {
  const source = String(text ?? '').replace(/^\uFEFF/, '');
  const rows = [];
  let row = [];
  let field = '';
  let quoted = false;
  let afterQuote = false;

  for (let i = 0; i < source.length; i += 1) {
    const char = source[i];
    if (quoted) {
      if (char === '"' && source[i + 1] === '"') { field += '"'; i += 1; }
      else if (char === '"') { quoted = false; afterQuote = true; }
      else field += char;
      continue;
    }

    if (afterQuote && char !== ',' && char !== '\r' && char !== '\n' && char !== ' ' && char !== '\t') {
      throw new Error('CSV has unexpected text after a quoted value.');
    }
    if (char === '"' && field.length === 0 && !afterQuote) { quoted = true; continue; }
    if (char === ',') { row.push(field); field = ''; afterQuote = false; continue; }
    if (char === '\r' || char === '\n') {
      if (char === '\r' && source[i + 1] === '\n') i += 1;
      row.push(field);
      if (row.some((value) => value !== '')) rows.push(row);
      row = []; field = ''; afterQuote = false;
      continue;
    }
    if (!afterQuote) field += char;
  }
  if (quoted) throw new Error('CSV contains an unterminated quoted value.');
  if (field.length || row.length || afterQuote) {
    row.push(field);
    if (row.some((value) => value !== '')) rows.push(row);
  }
  return rows;
}

export function serializeCsv(columns, rows) {
  const escape = (value) => {
    const text = value === null || value === undefined ? '' : String(value);
    return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
  };
  return [columns.map(escape).join(','), ...rows.map((row) => columns.map((column) => escape(row[column])).join(','))].join('\r\n');
}

export function uniqueFieldNames(names) {
  const used = new Set();
  return names.map((value, index) => {
    let base = String(value ?? '').trim().replace(/[^A-Za-z0-9_ ]/g, '_').trim().slice(0, 60);
    if (!base) base = `Field${index + 1}`;
    if (!/^[A-Za-z_]/.test(base)) base = `Field_${base}`;
    let name = base;
    let suffix = 2;
    while (used.has(name.toLowerCase())) name = `${base.slice(0, 55)}_${suffix++}`;
    used.add(name.toLowerCase());
    return name;
  });
}

export function parseJsonRecords(text) {
  const parsed = JSON.parse(String(text ?? '').replace(/^\uFEFF/, ''));
  const records = Array.isArray(parsed) ? parsed
    : Array.isArray(parsed?.records) ? parsed.records
      : Array.isArray(parsed?.data) ? parsed.data
        : parsed && typeof parsed === 'object' ? [parsed] : null;
  if (!records?.length || records.some((record) => !record || typeof record !== 'object' || Array.isArray(record))) {
    throw new Error('JSON must contain one or more record objects, an array, or an object with a records/data array.');
  }
  const columns = uniqueFieldNames([...new Set(records.flatMap((record) => Object.keys(record)))]);
  const sourceNames = [...new Set(records.flatMap((record) => Object.keys(record)))];
  const sourceToColumn = new Map(sourceNames.map((name, index) => [name, columns[index]]));
  return { records, columns, sourceToColumn };
}

export function inferImportedFields(columns, records) {
  return columns.map((name) => {
    const values = records.map((record) => record?.[name]).filter((value) => value !== null && value !== undefined && value !== '');
    let accessType = 'Short Text';
    if (values.some((value) => typeof value === 'object' || (typeof value === 'string' && value.length > 255))) accessType = 'Long Text';
    else if (values.length && values.every((value) => typeof value === 'boolean')) accessType = 'Yes/No';
    else if (values.length && values.every((value) => typeof value === 'number' && Number.isInteger(value))) accessType = 'Large Number';
    else if (values.length && values.every((value) => typeof value === 'number')) accessType = 'Number';
    return { name, accessType };
  });
}
