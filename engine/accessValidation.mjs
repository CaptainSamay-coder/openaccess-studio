function stripOuterParentheses(value) {
  let text = value.trim();
  while (text.startsWith('(') && text.endsWith(')')) {
    let depth = 0;
    let quote = '';
    let hash = false;
    let closesAtEnd = false;
    for (let index = 0; index < text.length; index += 1) {
      const char = text[index];
      if (hash) { if (char === '#') hash = false; continue; }
      if (quote) { if (char === quote && text[index + 1] === quote) index += 1; else if (char === quote) quote = ''; continue; }
      if (char === '"' || char === "'") { quote = char; continue; }
      if (char === '#') { hash = true; continue; }
      if (char === '(') depth += 1;
      if (char === ')') depth -= 1;
      if (depth === 0) { closesAtEnd = index === text.length - 1; break; }
    }
    if (!closesAtEnd) break;
    text = text.slice(1, -1).trim();
  }
  return text;
}

function splitLogical(rule) {
  const terms = [];
  const operators = [];
  let start = 0;
  let quote = '';
  let inDate = false;
  let depth = 0;
  let betweenAndConsumed = false;

  for (let index = 0; index < rule.length; index += 1) {
    const char = rule[index];
    if (inDate) { if (char === '#') inDate = false; continue; }
    if (quote) {
      if (char === quote && rule[index + 1] === quote) index += 1;
      else if (char === quote) quote = '';
      continue;
    }
    if (char === '"' || char === "'") { quote = char; continue; }
    if (char === '#') { inDate = true; continue; }
    if (char === '(') { depth += 1; continue; }
    if (char === ')') { depth -= 1; continue; }
    if (depth !== 0 || !/[a-z]/i.test(char)) continue;
    const match = rule.slice(index).match(/^(and|or)\b/i);
    if (!match || (index > 0 && /[\w]/.test(rule[index - 1]))) continue;
    const operator = match[1].toUpperCase();
    if (operator === 'AND' && /^\s*Between\b/i.test(rule.slice(start, index)) && !betweenAndConsumed) {
      betweenAndConsumed = true;
      index += match[1].length - 1;
      continue;
    }
    terms.push(rule.slice(start, index).trim());
    operators.push(operator);
    index += match[1].length - 1;
    start = index + 1;
    betweenAndConsumed = false;
  }
  terms.push(rule.slice(start).trim());
  return { terms, operators };
}

function splitList(text) {
  const values = [];
  let start = 0;
  let quote = '';
  for (let index = 0; index < text.length; index += 1) {
    const char = text[index];
    if (quote) {
      if (char === quote && text[index + 1] === quote) index += 1;
      else if (char === quote) quote = '';
      continue;
    }
    if (char === '"' || char === "'") quote = char;
    else if (char === ',') { values.push(text.slice(start, index).trim()); start = index + 1; }
  }
  values.push(text.slice(start).trim());
  return values;
}

function sqlLiteral(raw, dialect) {
  const value = raw.trim();
  if (/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?$/i.test(value)) return value;
  if (/^(?:true|false|yes|no)$/i.test(value)) return /^(?:true|yes)$/i.test(value) ? 'TRUE' : 'FALSE';
  if (/^null$/i.test(value)) return 'NULL';
  const quoted = value.match(/^(?:'((?:[^']|'')*)'|"((?:[^"]|"")*)")$/);
  if (quoted) return `'${(quoted[1] ?? quoted[2]).replaceAll("'", "''")}'`;
  const date = value.match(/^#(\d{4}-\d{2}-\d{2}(?:[ T]\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?)?|\d{1,2}\/\d{1,2}\/\d{4})#$/);
  if (date) {
    if (dialect === 'access') return value;
    const iso = date[1].includes('/') ? (() => { const [month, day, year] = date[1].split('/'); return `${year}-${month.padStart(2, '0')}-${day.padStart(2, '0')}`; })() : date[1].replace('T', ' ');
    return `'${iso.replaceAll("'", "''")}'`;
  }
  throw new Error(`Unsupported literal “${value}” in this validation rule.`);
}

function compileTerm(term, value, dialect) {
  const text = stripOuterParentheses(term);
  const between = text.match(/^Between\s+(.+?)\s+And\s+(.+)$/i);
  if (between) return { sql: `? BETWEEN ${sqlLiteral(between[1], dialect)} AND ${sqlLiteral(between[2], dialect)}`, params: [value] };
  if (/^Is\s+(?:Not\s+)?Null$/i.test(text)) return { sql: `? ${text.replace(/^Is\s+/i, 'IS ').toUpperCase()}`, params: [value] };
  const inMatch = text.match(/^(Not\s+)?In\s*\((.*)\)$/i);
  if (inMatch) {
    const entries = splitList(inMatch[2]);
    if (!entries.length || entries.some((entry) => !entry)) throw new Error('An In validation rule needs one or more literal values.');
    return { sql: `? ${inMatch[1] ? 'NOT ' : ''}IN (${entries.map((entry) => sqlLiteral(entry, dialect)).join(', ')})`, params: [value] };
  }
  const likeMatch = text.match(/^(Not\s+)?Like\s+(.+)$/i);
  if (likeMatch) {
    let pattern = sqlLiteral(likeMatch[2], dialect);
    if (pattern.startsWith("'") && pattern.endsWith("'")) {
      pattern = `'${pattern.slice(1, -1).replace(dialect === 'access' ? /\*/g : /[?*]/g, (char) => char === '*' ? '%' : '_')}'`;
    }
    return { sql: `? ${likeMatch[1] ? 'NOT ' : ''}LIKE ${pattern}`, params: [value] };
  }
  const comparison = text.match(/^(<>|!=|>=|<=|=|>|<)\s*(.+)$/);
  if (comparison) {
    const operator = comparison[1] === '!=' ? '<>' : comparison[1];
    return { sql: `? ${operator} ${sqlLiteral(comparison[2], dialect)}`, params: [value] };
  }
  throw new Error(`Unsupported validation expression “${text}”. Use a comparison, Between, In, Like, or Is Null rule.`);
}

export function compileAccessValidation(rule, value, dialect = 'sqlite') {
  let expression = String(rule ?? '').trim().replace(/^\s*=/, '').trim();
  if (!expression) return null;
  expression = stripOuterParentheses(expression);
  const { terms, operators } = splitLogical(expression);
  if (terms.some((term) => !term)) throw new Error('This validation rule has an empty condition.');
  const compiled = terms.map((term) => compileTerm(term, value, dialect));
  return {
    sql: compiled.map((part) => `(${part.sql})`).reduce((sql, part, index) => index === 0 ? part : `${sql} ${operators[index - 1]} ${part}`, ''),
    params: compiled.flatMap((part) => part.params)
  };
}

function validationRuleFor(field, values) {
  if (!Object.prototype.hasOwnProperty.call(values, field.name) && field.accessType === 'AutoNumber') return null;
  const value = Object.prototype.hasOwnProperty.call(values, field.name) ? values[field.name] : null;
  try { return compileAccessValidation(field.validationRule, value); }
  catch (error) { throw new Error(`Could not evaluate the validation rule for “${field.name}”: ${error.message}`); }
}

export function assertAccessFieldRulesSync(schema, values, evaluate, fieldsToCheck = null) {
  const names = fieldsToCheck ? new Set(fieldsToCheck) : null;
  for (const field of schema) {
    if (!field.validationRule || (names && !names.has(field.name))) continue;
    const compiled = validationRuleFor(field, values);
    if (!compiled) continue;
    let valid;
    try { valid = evaluate(compiled); }
    catch (error) { throw new Error(`Could not evaluate the validation rule for “${field.name}”: ${error.message}`); }
    if (!valid) throw new Error(`Value for “${field.name}” does not satisfy its validation rule: ${field.validationRule}`);
  }
}

export async function assertAccessFieldRules(schema, values, evaluate, fieldsToCheck = null) {
  const names = fieldsToCheck ? new Set(fieldsToCheck) : null;
  for (const field of schema) {
    if (!field.validationRule || (names && !names.has(field.name))) continue;
    const compiled = validationRuleFor(field, values);
    if (!compiled) continue;
    let valid;
    try { valid = await evaluate(compiled); }
    catch (error) { throw new Error(`Could not evaluate the validation rule for “${field.name}”: ${error.message}`); }
    if (!valid) throw new Error(`Value for “${field.name}” does not satisfy its validation rule: ${field.validationRule}`);
  }
}
