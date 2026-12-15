export type NativeQueryExecutionPolicy =
  | { mode: 'read' }
  | { mode: 'action'; action: 'append' | 'update' | 'delete' }
  | { mode: 'unsupported' };
export function nativeQueryExecutionPolicy(queryType: string, sql: string): NativeQueryExecutionPolicy;
export function sqlActionKind(sql: string): 'append' | 'update' | 'delete' | 'schema change' | null;
