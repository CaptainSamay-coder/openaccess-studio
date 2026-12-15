const isPromptParameter = (label) => {
  const trimmed = label.trim();
  return /[?:]\s*$/.test(trimmed);
};

const normalizePrompt = (label) => label.trim().replace(/[?:]\s*$/, '').trim();

/**
 * Convert explicit Access-style prompt identifiers such as [Enter date:] to
 * positional placeholders. Other bracketed identifiers remain untouched.
 */
export function prepareQueryParameters(sql) {
  const source = String(sql ?? '');
  const unique = new Map();
  const occurrences = [];
  let output = '';
  let index = 0;

  while (index < source.length) {
    const char = source[index];
    const next = source[index + 1];

    if (char === "'" || char === '"' || char === '`') {
      const quote = char;
      output += char;
      index += 1;
      while (index < source.length) {
        const current = source[index];
        output += current;
        index += 1;
        if (current === quote) {
          if (source[index] === quote) { output += source[index]; index += 1; }
          else break;
        } else if (current === '\\' && index < source.length) {
          output += source[index];
          index += 1;
        }
      }
      continue;
    }

    if (char === '-' && next === '-') {
      const end = source.indexOf('\n', index + 2);
      const stop = end < 0 ? source.length : end;
      output += source.slice(index, stop);
      index = stop;
      continue;
    }

    if (char === '/' && next === '*') {
      const end = source.indexOf('*/', index + 2);
      const stop = end < 0 ? source.length : end + 2;
      output += source.slice(index, stop);
      index = stop;
      continue;
    }

    if (char === '[') {
      const end = source.indexOf(']', index + 1);
      if (end >= 0) {
        const raw = source.slice(index + 1, end);
        if (isPromptParameter(raw)) {
          const label = normalizePrompt(raw);
          if (label) {
            const key = label.toLocaleLowerCase('en-US');
            if (!unique.has(key)) unique.set(key, { key, label });
            occurrences.push(key);
            output += '?';
            index = end + 1;
            continue;
          }
        }
        output += source.slice(index, end + 1);
        index = end + 1;
        continue;
      }
    }

    output += char;
    index += 1;
  }

  return { sql: output, prompts: [...unique.values()], parameterOrder: occurrences };
}

export function bindQueryParameterValues(prepared, values) {
  return prepared.parameterOrder.map((key) => values[key] ?? '');
}

/** UCanAccess accepts one statement per call but rejects Access's saved-SQL terminator. */
export function stripTrailingSqlTerminator(sql) {
  return String(sql ?? '').trimEnd().replace(/;$/, '');
}
