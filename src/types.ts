export type ObjectKind = 'query' | 'form' | 'report' | 'macro' | 'module';

export interface FieldDef {
  name: string;
  accessType: string;
  sqlType?: string;
  fieldSize?: number | null;
  required?: boolean;
  defaultValue?: string;
  validationRule?: string;
  description?: string;
  isPrimary?: boolean;
    indexed?: 'No' | 'Yes (Duplicates OK)' | 'Yes (No Duplicates)';
}

export interface DbObject {
  kind: ObjectKind;
  name: string;
  definition: any;
  group_name: string;
  created_at: string;
  updated_at: string;
}

export interface DbInfo {
  path: string;
  name: string;
  sizeBytes: number;
  tables: string[];
  objects: DbObject[];
}

export interface OpenTab {
  id: string;
  title: string;
  type: 'table-datasheet' | 'table-design' | 'query' | 'form' | 'report' | 'macro' | 'module' | 'relationships';
  name: string;
}

export type UpdateStatus = {
  status: 'idle' | 'checking' | 'available' | 'current' | 'downloading' | 'downloaded' | 'manual-install' | 'development' | 'error';
  version?: string;
  percent?: number;
  message?: string;
};

declare global {
  interface Window {
    openAccess: {
      getAppVersion: () => Promise<string>;
      getUpdateState: () => Promise<UpdateStatus>;
      checkForUpdates: () => Promise<UpdateStatus>;
      installUpdate: () => Promise<boolean>;
      onUpdateState: (callback: (state: UpdateStatus) => void) => () => void;
      createDatabase: (p?: string) => Promise<DbInfo | null>;
      openDatabase: (p?: string) => Promise<DbInfo | null>;
      closeDatabase: () => Promise<boolean>;
      getDatabaseInfo: () => Promise<DbInfo>;
      createTable: (n: string, f: FieldDef[]) => Promise<FieldDef[]>;
      saveTableDesign: (n: string, f: FieldDef[]) => Promise<FieldDef[]>;
      getTableSchema: (n: string) => Promise<FieldDef[]>;
      dropTable: (n: string) => Promise<boolean>;
      renameTable: (o: string, n: string) => Promise<boolean>;
      getRows: (n: string, l?: number) => Promise<Record<string, any>[]>;
      getDatasheetPage: (n: string, l: number, o: number, s?: string, a?: boolean, f?: string) => Promise<{ rows: Record<string, any>[]; total: number; limit: number; offset: number; sortBy: string; sortAsc: boolean; filter: string }>;
      getRecordIndex: (n: string, field: string, value: unknown) => Promise<number | null>;
      getReportPage: (n: string, l: number, o: number, s?: string) => Promise<{ rows: Record<string, any>[]; total: number; limit: number; offset: number }>;
      insertRow: (n: string, r: Record<string, any>) => Promise<{ lastInsertRowid: number | string }>;
      updateRow: (n: string, id: number | string, p: Record<string, any>, original?: Record<string, any>) => Promise<{ changes: number }>;
      deleteRow: (n: string, id: number | string, original?: Record<string, any>) => Promise<{ changes: number }>;
      runSql: (s: string, p?: any[]) => Promise<{ kind: string; columns?: string[]; rows?: any[]; changes?: number; truncated?: boolean }>;
      saveObject: (k: ObjectKind, n: string, d: any, g?: string) => Promise<any>;
      listObjects: () => Promise<DbObject[]>;
      deleteObject: (k: ObjectKind, n: string) => Promise<boolean>;
      addRelationship: (fT: string, fF: string, tT: string, tF: string, ri: boolean) => Promise<any[]>;
      listRelationships: () => Promise<any[]>;
      deleteRelationship: (id: number) => Promise<any[]>;
      createUser: (u: string, p: string, r?: string) => Promise<any[]>;
      authenticateUser: (u: string, p: string) => Promise<{ id: number; username: string; role: string }>;
      changePassword: (u: string, p: string) => Promise<boolean>;
      listUsers: () => Promise<any[]>;
      deleteUser: (id: number) => Promise<any[]>;
      addReview: (e: string, r: number, c: string) => Promise<any[]>;
      listReviews: () => Promise<any[]>;
      compactAndRepair: () => Promise<{ ok: boolean; detail: string }>;
      backupDatabase: () => Promise<{ backupPath: string; sizeBytes: number } | null>;
      shareDatabase: (method: 'email' | 'whatsapp') => Promise<{ backupPath: string; sizeBytes: number; method: 'email' | 'whatsapp'; fileName: string } | null>;
      exportCsv: (t: string) => Promise<{ path: string } | null>;
      importCsv: (t?: string) => Promise<{ tableName: string; inserted: number } | null>;
      exportJson: (t: string) => Promise<{ path: string } | null>;
      importJson: (t?: string) => Promise<{ tableName: string; inserted: number } | null>;
      exportPdf: (n?: string) => Promise<{ path: string } | null>;
      exportExcel: (t: string) => Promise<{ path: string } | null>;
      importExcel: (t?: string) => Promise<{ tableName: string; inserted: number } | null>;
      importAccessDatabase: () => Promise<{ provider: string; tables: Array<string | { sourceName: string; tableName: string; rows: number }>; queries?: { sourceName: string; name: string; queryType: number }[]; skippedQueries?: { sourceName?: string; reason: string }[]; relationships?: { sourceName?: string; fromTable: string; fromField: string; toTable: string; toField: string; enforceRi: boolean; native: boolean; cascadeUpdates?: boolean; cascadeDeletes?: boolean }[]; skippedTables?: { sourceName?: string; reason: string }[]; skippedRelationships?: { sourceName?: string; reason: string }[]; warnings?: string[]; inserted: number } | null>;
      saveDatabaseDocumentation: (html: string, databaseName: string) => Promise<{ path: string } | null>;
    };
  }
}
