export function buildDatabaseDocumentationHtml(input: {
  database: { name?: string; path?: string; sizeBytes?: number };
  tables: Array<{ name: string; fields: Array<Record<string, any>>; recordCount: number | null }>;
  relationships: Array<Record<string, any>>;
  objects: Array<Record<string, any>>;
  generatedAt?: string;
}): string;
