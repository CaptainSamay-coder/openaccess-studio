export type PreparedQuery = {
  sql: string;
  prompts: Array<{ key: string; label: string }>;
  parameterOrder: string[];
};

export function prepareQueryParameters(sql: string): PreparedQuery;
export function bindQueryParameterValues(prepared: PreparedQuery, values: Record<string, string>): string[];
export function stripTrailingSqlTerminator(sql: string): string;
