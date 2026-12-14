export type QueryColumnDesign = {
  table: string;
  field: string;
  show?: boolean;
  sort?: '' | 'Ascending' | 'Descending';
  criteria?: string;
  orCriteria?: string;
};

export function buildQuerySql(input: { tables?: string[]; columns?: QueryColumnDesign[]; relationships?: Array<Record<string, any>> }): string;
export function createQueryDesignRows(tableSchemas: Record<string, Array<{ name: string }>>, definition?: Record<string, any>): QueryColumnDesign[];
