import { stripTrailingSqlTerminator } from './queryParameters.mjs';

function firstStatement(sql) {
  return stripTrailingSqlTerminator(String(sql || ''))
    .replace(/\/\*[\s\S]*?\*\//g, ' ')
    .replace(/--[^\r\n]*/g, ' ')
    .trim();
}

export function nativeQueryExecutionPolicy(queryType, sql) {
  const type = String(queryType || '').trim().toUpperCase();
  const statement = firstStatement(sql);
  if (type === 'SELECT' && /^SELECT\b/i.test(statement)) return { mode: 'read' };
  if (type === 'UNION' && /^SELECT\b/i.test(statement) && /\bUNION\b/i.test(statement)) return { mode: 'read' };
  if (type === 'CROSS_TAB' && /^TRANSFORM\b/i.test(statement)) return { mode: 'read' };
  if (['APPEND', 'INSERT'].includes(type) && /^INSERT\s+INTO\b/i.test(statement)) return { mode: 'action', action: 'append' };
  if (type === 'UPDATE' && /^UPDATE\s+[^\s]+\s+SET\b/i.test(statement)) return { mode: 'action', action: 'update' };
  if (type === 'DELETE' && /^DELETE\s+(?:\*\s*)?FROM\b/i.test(statement)) return { mode: 'action', action: 'delete' };
  return { mode: 'unsupported' };
}

export function sqlActionKind(sql) {
  const firstWord = firstStatement(sql).match(/^([A-Z]+)/i)?.[1]?.toUpperCase();
  if (['INSERT', 'REPLACE'].includes(firstWord)) return 'append';
  if (firstWord === 'UPDATE') return 'update';
  if (firstWord === 'DELETE') return 'delete';
  if (['CREATE', 'ALTER', 'DROP', 'TRUNCATE'].includes(firstWord)) return 'schema change';
  return null;
}
