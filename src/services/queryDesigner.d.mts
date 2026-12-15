export type QueryColumnDesign = {
  table: string;
  field: string;
  show?: boolean;
  sort?: '' | 'Ascending' | 'Descending';
  criteria?: string;
  orCriteria?: string;
  total?: '' | 'GROUP BY' | 'SUM' | 'COUNT' | 'AVERAGE' | 'MIN' | 'MAX' | 'WHERE';
};

export function buildQuerySql(input: { tables?: string[]; columns?: QueryColumnDesign[]; relationships?: Array<Record<string, any>>; joinTypes?: Record<string, 'INNER' | 'LEFT' | 'RIGHT'> }): string;
export function createQueryDesignRows(tableSchemas: Record<string, Array<{ name: string }>>, definition?: Record<string, any>): QueryColumnDesign[];
