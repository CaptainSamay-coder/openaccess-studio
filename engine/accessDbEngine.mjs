import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import readline from 'node:readline';
import crypto from 'node:crypto';
import { inferImportedFields, parseCsv, parseJsonRecords, serializeCsv, uniqueFieldNames } from './dataTransfer.mjs';
import { assertAccessFieldRules } from './accessValidation.mjs';

const ACCESS_TYPES = {
  'Short Text': 'TEXT', 'Long Text': 'MEMO', Number: 'DOUBLE', 'Large Number': 'BIGINT',
  'Date/Time': 'DATETIME', Currency: 'CURRENCY', AutoNumber: 'COUNTER', 'Yes/No': 'YESNO',
  Hyperlink: 'TEXT', Attachment: 'LONGBINARY', Calculated: 'TEXT'
};
const ACCESS_NATIVE_TYPES = new Set(['TEXT','MEMO','DOUBLE','BIGINT','DATETIME','CURRENCY','COUNTER','YESNO','BYTE','INTEGER','LONG','SINGLE','GUID','BINARY','VARBINARY']);

function accessDefaultExpression(field) {
  const raw = String(field.defaultValue ?? '').trim();
  if (!raw) return null;
  const expression = raw.replace(/^\s*=/, '').trim();
  if (/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?$/i.test(expression)) return expression;
  if (/^(?:true|false|yes|no)$/i.test(expression)) return /^(?:true|yes)$/i.test(expression) ? 'TRUE' : 'FALSE';
  if (/^#(?:[^#]|##)+#$/.test(expression)) return expression;
  if (/^(?:Now|Date|Time|CurrentUser)\(\)$/i.test(expression)) return expression;
  const quoted = expression.match(/^(?:'((?:[^']|'')*)'|"((?:[^"]|"")*)")$/);
  const value = quoted ? (quoted[1] ?? quoted[2]) : expression;
  if (['Short Text', 'Long Text', 'Hyperlink'].includes(field.accessType) || quoted) return `'${value.replaceAll("'", "''")}'`;
  throw new Error(`Default value “${raw}” for field “${field.name}” is not a supported literal or Access default function.`);
}

// Keyless tables have no JDBC row locator, so the renderer-visible _rowid_ carries the row snapshot
// that AccessDbEngine later decodes into a value-matching predicate for the Java bridge.
const ROW_SNAPSHOT_PREFIX = 'oas1.';
const NON_COMPARABLE_TYPE = /binary|image|ole|attachment/i;

function uniqueAccessNames(values, fallback = 'Field', reserved = []) {
  const used = new Set(reserved.map((name) => String(name).toLocaleLowerCase('en-US')));
  return values.map((value, index) => {
    let raw = String(value ?? '').replace(/[^A-Za-z0-9_ ]/g, '_').trim().slice(0, 60);
    if (!raw) raw = `${fallback}${index + 1}`;
    if (!/^[A-Za-z_]/.test(raw)) raw = `${fallback}_${raw}`.slice(0, 60);
    const base = raw;
    let name = base;
    let suffix = 2;
    while (used.has(name.toLocaleLowerCase('en-US'))) {
      const tail = `_${suffix++}`;
      name = `${base.slice(0, 64 - tail.length)}${tail}`;
    }
    used.add(name.toLocaleLowerCase('en-US'));
    return name;
  });
}

export class AccessDbEngine {
  constructor() { this.db = null; this.dbPath = null; this.child = null; this.waiters = []; this.pending = []; }
  _accessDate(value = new Date()) {
    if (value instanceof Date) {
      if (Number.isNaN(value.getTime())) throw new Error('The imported date/time value is invalid.');
      return value.toISOString().slice(0, 19).replace('T', ' ');
    }
    const text = String(value ?? '').trim();
    const parts = /^(\d{4}-\d{2}-\d{2})(?:[T ](\d{2}:\d{2})(?::(\d{2}))?)?/.exec(text);
    if (parts) return `${parts[1]} ${parts[2] || '00:00'}:${parts[3] || '00'}`;
    const parsed = new Date(text);
    if (Number.isNaN(parsed.getTime())) throw new Error(`Could not import “${text}” as an Access date/time value.`);
    return parsed.toISOString().slice(0, 19).replace('T', ' ');
  }
  _qid(name) { if (typeof name !== 'string' || !name || name.includes(']')) throw new Error(`Invalid Access identifier: ${name}`); return `[${name}]`; }
  _jarPath() {
    const candidates = [path.join(process.resourcesPath || '', 'access-engine.jar'), path.resolve('access-engine', 'target', 'access-engine.jar')];
    return candidates.find((candidate) => fs.existsSync(candidate)) || candidates[1];
  }
  _start() {
    const jar = this._jarPath();
    if (!fs.existsSync(jar)) throw new Error('The Access database engine has not been built. Run npm run build:access-engine and make sure Java 11 or newer is installed.');
    const javaName = process.platform === 'win32' ? 'java.exe' : 'java';
    const candidates = [
      path.join(process.resourcesPath || '', 'java-runtime', 'bin', javaName),
      path.resolve('build', 'java-runtime', 'bin', javaName),
      ...(process.env.JAVA_HOME ? [path.join(process.env.JAVA_HOME, 'bin', javaName)] : [])
    ];
    const javaPath = candidates.find((candidate) => fs.existsSync(candidate)) || 'java';
    const child = spawn(javaPath, ['-jar', jar], { stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true });
    this.child = child;
    const lines = readline.createInterface({ input: child.stdout });
    lines.on('line', (line) => {
      const waiter = this.waiters.shift();
      if (!waiter) return;
      try {
        const response = JSON.parse(line);
        if (!response.ok) waiter.reject(new Error(response.error || 'Access engine request failed.'));
        else waiter.resolve(response.result);
      } catch (error) { waiter.reject(error); }
    });
    child.stderr.setEncoding('utf8');
    child.stderr.on('data', (data) => { this.lastStderr = `${this.lastStderr || ''}${data}`.slice(-4000); });
    child.on('error', (error) => { if (this.child === child) while (this.waiters.length) this.waiters.shift().reject(error); });
    child.on('exit', (code) => {
      if (this.child !== child) return;
      this.child = null;
      const message = `Access engine stopped (${code}). ${this.lastStderr || ''}`;
      while (this.waiters.length) this.waiters.shift().reject(new Error(message));
    });
  }
  _request(op, values = {}) {
    if (!this.child) this._start();
    return new Promise((resolve, reject) => {
      this.waiters.push({ resolve, reject });
      this.child.stdin.write(`${JSON.stringify({ op, ...values })}\n`, (error) => { if (error) { this.waiters.pop(); reject(error); } });
    });
  }
  async _initializeMeta() {
    await this._request('sql', { sql: 'CREATE TABLE [_OA_Objects] ([id] COUNTER PRIMARY KEY, [kind] TEXT(32), [name] TEXT(255), [definition] MEMO, [group_name] TEXT(255), [created_at] DATETIME, [updated_at] DATETIME)' }).catch((e) => { if (!/already exists|duplicate/i.test(e.message)) throw e; });
    await this._request('sql', { sql: 'CREATE TABLE [_OA_FieldMeta] ([table_name] TEXT(255), [field_name] TEXT(255), [access_type] TEXT(64), [field_size] INTEGER, [required] YESNO, [default_value] MEMO, [validation_rule] MEMO, [description] MEMO, [is_primary] YESNO)' }).catch((e) => { if (!/already exists|duplicate/i.test(e.message)) throw e; });
    await this._request('sql', { sql: 'ALTER TABLE [_OA_FieldMeta] ADD COLUMN [indexed] TEXT(64)' }).catch((e) => { if (!/already exists|duplicate|column already exists/i.test(e.message)) throw e; });
    await this._request('sql', { sql: 'CREATE TABLE [_OA_Relationships] ([id] COUNTER PRIMARY KEY, [from_table] TEXT(255), [from_field] TEXT(255), [to_table] TEXT(255), [to_field] TEXT(255), [enforce_ri] YESNO)' }).catch((e) => { if (!/already exists|duplicate/i.test(e.message)) throw e; });
    await this._request('sql', { sql: 'CREATE TABLE [_OA_Users] ([id] COUNTER PRIMARY KEY, [username] TEXT(255), [password_hash] TEXT(255), [role] TEXT(32), [created_at] DATETIME)' }).catch((e) => { if (!/already exists|duplicate/i.test(e.message)) throw e; });
  }
  async createDatabase(filePath) {
    if (!filePath) throw new Error('Choose a database file path.');
    const target = path.resolve(filePath.toLowerCase().endsWith('.accdb') ? filePath : `${filePath}.accdb`);
    if (fs.existsSync(target)) throw new Error(`A file already exists at “${target}”. Existing databases are never overwritten.`);
    fs.mkdirSync(path.dirname(target), { recursive: true });
    this._start();
    try { await this._request('create', { path: target }); this.dbPath = target; await this._initializeMeta(); return await this.getDatabaseInfo(); }
    catch (error) { await this.closeDatabase(); throw error; }
  }
  async openDatabase(filePath) {
    if (!fs.existsSync(filePath)) throw new Error(`Database file not found: ${filePath}`);
    if (!/\.(accdb|mdb)$/i.test(filePath)) throw new Error('This Access engine opens .accdb or .mdb databases.');
    await this.closeDatabase(); this._start();
    try { await this._request('open', { path: path.resolve(filePath) }); this.dbPath = path.resolve(filePath); await this._initializeMeta(); return await this.getDatabaseInfo(); }
    catch (error) { await this.closeDatabase(); throw error; }
  }
  async closeDatabase() {
    const child = this.child;
    if (child) {
      try { await this._request('close'); } catch {}
      child.stdin.end();
      if (child.exitCode === null && child.signalCode === null) {
        await new Promise((resolve) => {
          const timer = setTimeout(resolve, 3000);
          child.once('exit', () => { clearTimeout(timer); resolve(); });
        });
      }
      if (child.exitCode === null && child.signalCode === null) {
        child.kill();
        await new Promise((resolve) => child.once('exit', resolve));
      }
      if (this.child === child) this.child = null;
    }
    this.dbPath = null;
    return true;
  }
  async _sql(sql, params = []) { return this._request('sql', { sql, params }); }
  async listTables() { return (await this._request('tables')).filter((t) => !t.startsWith('_OA_')); }
  async listObjects() {
    const res = await this._sql('SELECT [kind],[name],[definition],[group_name],[created_at],[updated_at] FROM [_OA_Objects] ORDER BY [kind],[name]');
    const stored = (res.rows || []).map((r) => ({ ...r, definition: JSON.parse(r.definition || '{}') }));
    const nativeRows = await this._request('nativeQueries');
    const nativeNames = new Set((nativeRows || []).map((query) => String(query.name).toLocaleLowerCase('en-US')));
    const objects = stored.filter((object) => object.kind !== 'query' || !nativeNames.has(object.name.toLocaleLowerCase('en-US')));
    for (const query of nativeRows || []) objects.push({
      kind: 'query', name: query.name, group_name: 'Access Queries',
      definition: { sql: query.sql || '', source: 'Native Access QueryDef', nativeAccess: true, readOnly: true, accessQueryType: query.queryType, nativeObjectId: query.objectId },
      nativeAccess: true, queryType: query.queryType, objectId: query.objectId
    });
    return objects;
  }
  async getDatabaseInfo() {
    if (!this.dbPath) throw new Error('No database is currently open.');
    const stat = fs.statSync(this.dbPath);
    return { path: this.dbPath, name: path.basename(this.dbPath), sizeBytes: stat.size, tables: await this.listTables(), objects: await this.listObjects() };
  }
  async getTableSchema(table) {
    const schema = await this._request('schema', { table });
    const metas = await this._sql('SELECT * FROM [_OA_FieldMeta] WHERE [table_name]=?', [table]);
    const map = new Map((metas.rows || []).map((row) => [row.field_name, row]));
    return schema.map((field) => { const m = map.get(field.name); return { ...field, accessType: m?.access_type || field.accessType, fieldSize: m?.field_size || field.fieldSize || null, required: m?.required ?? field.required, defaultValue: m?.default_value || field.defaultValue || '', validationRule: m?.validation_rule || '', description: m?.description || '', isPrimary: m?.is_primary ?? field.isPrimary, indexed: m?.indexed || 'No' }; });
  }
  async createTable(table, fields) {
    if (!fields?.length) throw new Error('At least one field is required.');
    const columns = fields.map((f) => {
      const type = ACCESS_NATIVE_TYPES.has(String(f.nativeType || '').toUpperCase()) ? String(f.nativeType).toUpperCase() : (ACCESS_TYPES[f.accessType] || 'TEXT');
      const size = type === 'TEXT' && Number(f.fieldSize) > 0 ? `(${Math.min(Number(f.fieldSize), 255)})` : '';
      const parts = [`${this._qid(f.name)} ${type}${size}`, f.isPrimary ? 'PRIMARY KEY' : '', f.required && !f.isPrimary ? 'NOT NULL' : ''];
      if (type !== 'COUNTER') {
        const defaultExpression = accessDefaultExpression(f);
        if (defaultExpression) parts.push(`DEFAULT ${defaultExpression}`);
      }
      return parts.filter(Boolean).join(' ');
    });
    await this._sql(`CREATE TABLE ${this._qid(table)} (${columns.join(', ')})`);
    for (const f of fields) {
      await this._sql('INSERT INTO [_OA_FieldMeta] ([table_name],[field_name],[access_type],[field_size],[required],[default_value],[validation_rule],[description],[is_primary],[indexed]) VALUES (?,?,?,?,?,?,?,?,?,?)', [table, f.name, f.accessType || 'Short Text', f.fieldSize || null, !!f.required, f.defaultValue || null, f.validationRule || null, f.description || null, !!f.isPrimary, f.indexed || 'No']);
      if (f.indexed && f.indexed !== 'No' && !f.isPrimary) await this._sql(`CREATE ${f.indexed === 'Yes (No Duplicates)' ? 'UNIQUE ' : ''}INDEX ${this._qid(`oa_idx_${table}_${f.name}`)} ON ${this._qid(table)} (${this._qid(f.name)})`);
    }
    return this.getTableSchema(table);
  }
  async saveTableDesign(table, fields) {
    const old = await this.getTableSchema(table);
    if (!old.length) return this.createTable(table, fields);
    const existing = new Set(old.map((f) => f.name));
    const temp = `_oa_tmp_${crypto.randomBytes(5).toString('hex')}`;
    await this.createTable(temp, fields);
    const shared = fields.filter((f) => existing.has(f.name));
    if (shared.length) await this._sql(`INSERT INTO ${this._qid(temp)} (${shared.map((f) => this._qid(f.name)).join(',')}) SELECT ${shared.map((f) => this._qid(f.name)).join(',')} FROM ${this._qid(table)}`);
    await this._sql(`DROP TABLE ${this._qid(table)}`);
    await this._sql(`ALTER TABLE ${this._qid(temp)} RENAME TO ${this._qid(table)}`);
    await this._sql('DELETE FROM [_OA_FieldMeta] WHERE [table_name]=?', [table]);
    await this._sql('UPDATE [_OA_FieldMeta] SET [table_name]=? WHERE [table_name]=?', [table, temp]);
    return this.getTableSchema(table);
  }
  async dropTable(table) { await this._sql(`DROP TABLE ${this._qid(table)}`); await this._sql('DELETE FROM [_OA_FieldMeta] WHERE [table_name]=?', [table]); return true; }
  async renameTable(oldName, newName) { await this._sql(`ALTER TABLE ${this._qid(oldName)} RENAME TO ${this._qid(newName)}`); await this._sql('UPDATE [_OA_FieldMeta] SET [table_name]=? WHERE [table_name]=?', [newName, oldName]); return true; }
  async _primary(table) { const schema = await this.getTableSchema(table); return schema.find((field) => field.isPrimary)?.name || null; }
  _snapshotColumns(schema) { return schema.filter((field)=>!NON_COMPARABLE_TYPE.test(String(field.sqlType||''))&&!NON_COMPARABLE_TYPE.test(String(field.accessType||''))).map((field)=>field.name); }
  _encodeRowSnapshot(row, columns) {
    const names=[]; const values=[];
    for(const name of columns){ if(!Object.prototype.hasOwnProperty.call(row,name)) continue; names.push(name); const value=row[name]; values.push(value===undefined?null:value); }
    return `${ROW_SNAPSHOT_PREFIX}${Buffer.from(JSON.stringify([names,values]),'utf8').toString('base64url')}`;
  }
  _decodeRowSnapshot(table, token) {
    const stale=()=>new Error(`The record locator for table “${table}” is stale or unreadable. Reload the datasheet and try again.`);
    if(typeof token!=='string'||!token.startsWith(ROW_SNAPSHOT_PREFIX)) throw stale();
    let snapshot;
    try { snapshot=JSON.parse(Buffer.from(token.slice(ROW_SNAPSHOT_PREFIX.length),'base64url').toString('utf8')); } catch { throw stale(); }
    if(!Array.isArray(snapshot)||!Array.isArray(snapshot[0])||!Array.isArray(snapshot[1])||snapshot[0].length!==snapshot[1].length||snapshot[0].some((name)=>typeof name!=='string')) throw stale();
    return Object.fromEntries(snapshot[0].map((name,index)=>[name,snapshot[1][index]??null]));
  }
  _keylessSnapshot(table, rowid, originalRow) {
    if(typeof rowid==='string'&&rowid.startsWith(ROW_SNAPSHOT_PREFIX)) return this._decodeRowSnapshot(table,rowid);
    if(originalRow&&typeof originalRow==='object'&&Object.keys(originalRow).some((name)=>name!=='_rowid_')) return originalRow;
    throw new Error(`This table has no primary key and the record locator for table “${table}” is stale or unreadable. Reload the datasheet and try again.`);
  }
  async getRows(table, limit = 500) {
    const schema=await this.getTableSchema(table); const key=schema.find((field)=>field.isPrimary)?.name||null; const snapshotColumns=key?null:this._snapshotColumns(schema);
    const order=key?` ORDER BY ${this._qid(key)}`:''; const cap=Math.max(1,Math.min(100000,Number(limit)||500));
    const sql=`SELECT * FROM ${this._qid(table)}${order}`; const rows=[]; let offset=0;
    while(rows.length<cap){ const size=Math.min(1000,cap-rows.length); const page=await this._request('page',{sql,limit:size,offset}); const chunk=(page&&page.rows)||[]; if(!chunk.length)break; rows.push(...chunk); offset+=chunk.length; if(chunk.length<size)break; }
    return rows.map((row)=>({...row,_rowid_:key?row[key]:this._encodeRowSnapshot(row,snapshotColumns)}));
  }
  async getDatasheetPage(table, limit=200, offset=0, sortBy='', sortAsc=true, filter='') {
    const schema=await this.getTableSchema(table); const size=Math.max(1,Math.min(500,Number(limit)||200)); const start=Math.max(0,Number(offset)||0); const needle=String(filter||'').trim();
    const params=[]; let where='';
    if(needle){const searchable=schema.filter(f=>!['Attachment','Calculated'].includes(f.accessType)); if(searchable.length){where=` WHERE (${searchable.map(f=>`CStr(${this._qid(f.name)}) LIKE ?`).join(' OR ')})`; for(const _ of searchable)params.push(`%${needle}%`);}}
    const sort=schema.find(f=>f.name===sortBy); const primaryField=schema.find(f=>f.isPrimary)?.name;
    const stableFields=primaryField?[primaryField]:schema.filter(f=>['Short Text','Number','Large Number','Date/Time','Currency','Yes/No','Hyperlink'].includes(f.accessType)).map(f=>f.name);
    const orderFields=[...(sort?[sort.name]:stableFields),...(primaryField&&!sort?[]:primaryField?[primaryField]:stableFields.filter(name=>name!==sort?.name))].filter((name,index,all)=>all.indexOf(name)===index);
    const order=orderFields.length?` ORDER BY ${orderFields.map((name,index)=>`${this._qid(name)}${index===0&&sort?` ${sortAsc?'ASC':'DESC'}`:''}`).join(', ')}`:'';
    const totalResult=await this._sql(`SELECT COUNT(*) AS [total] FROM ${this._qid(table)}${where}`,params); const page=await this._request('page',{sql:`SELECT * FROM ${this._qid(table)}${where}${order}`,params,limit:size,offset:start});
    const key=await this._primary(table); const snapshotColumns=key?null:this._snapshotColumns(schema); const rows=(page.rows||[]).map((row)=>({...row,_rowid_:key?row[key]:this._encodeRowSnapshot(row,snapshotColumns)}));
    return {rows,total:Number(totalResult.rows?.[0]?.total||0),limit:size,offset:start,sortBy:sort?.name||'',sortAsc:Boolean(sortAsc),filter:needle.toLowerCase()};
  }
  async getReportPage(table, limit=100, offset=0, sortBy='') { const result=await this.getDatasheetPage(table,limit,offset,sortBy,true,''); return {rows:result.rows,total:result.total,limit:result.limit,offset:result.offset}; }
  async insertRow(table,row) {
    const schema=await this.getTableSchema(table); const primary=schema.find((field)=>field.isPrimary); const keys=Object.keys(row).filter((k)=>k!=='_rowid_');
    const validationValues={...row};
    for(const field of schema)if(!Object.prototype.hasOwnProperty.call(validationValues,field.name)&&field.defaultValue)validationValues[field.name]=field.defaultValue;
    await assertAccessFieldRules(schema,validationValues,async ({sql,params})=>{const result=await this._sql(`SELECT COUNT(*) AS [valid] FROM [_OA_FieldMeta] WHERE (${sql})`,params);return Number(result.rows?.[0]?.valid)>0;});
    const result=await this._request('insertRow',{table,columns:keys,values:keys.map((key)=>row[key]),primaryValue:primary&&Object.prototype.hasOwnProperty.call(row,primary.name)?row[primary.name]:null});
    return {lastInsertRowid:result.lastInsertRowid??0};
  }
  async getRecordIndex(table,field,value) {
    const primary=(await this.getTableSchema(table)).find((candidate)=>candidate.isPrimary);
    if(!primary||primary.name!==field)return null;
    const result=await this._request('recordIndex',{table,field,value});
    return Number(result||0);
  }
  async updateRow(table,rowid,patch,originalRow=null) {
    const schema=await this.getTableSchema(table); const key=schema.find((field)=>field.isPrimary)?.name||null; const keys=Object.keys(patch).filter((name)=>name!=='_rowid_'); if(!keys.length)return {changes:0};
    const original=!key?this._keylessSnapshot(table,rowid,originalRow):(await this._sql(`SELECT * FROM ${this._qid(table)} WHERE ${this._qid(key)}=?`,[rowid])).rows?.[0]||{};
    await assertAccessFieldRules(schema,{...original,...patch},async ({sql,params})=>{const result=await this._sql(`SELECT COUNT(*) AS [valid] FROM [_OA_FieldMeta] WHERE (${sql})`,params);return Number(result.rows?.[0]?.valid)>0;},keys);
    if(!key)return this._request('mutateKeylessRow',{table,originalRow:original,patch:Object.fromEntries(keys.map((name)=>[name,patch[name]])),action:'update'});
    const r=await this._sql(`UPDATE ${this._qid(table)} SET ${keys.map(k=>`${this._qid(k)}=?`).join(',')} WHERE ${this._qid(key)}=?`,[...keys.map(k=>patch[k]),rowid]); return {changes:r.changes||0};
  }
  async deleteRow(table,rowid,originalRow=null) {
    const key=await this._primary(table);
    if(!key){ const original=this._keylessSnapshot(table,rowid,originalRow); return this._request('mutateKeylessRow',{table,originalRow:original,patch:{},action:'delete'}); }
    const r=await this._sql(`DELETE FROM ${this._qid(table)} WHERE ${this._qid(key)}=?`,[rowid]); return {changes:r.changes||0};
  }
  runSql(sql,params=[]) { return this._sql(sql,params); }
  async saveObject(kind,name,definition,groupName='Default') { const now=this._accessDate(); await this._sql('DELETE FROM [_OA_Objects] WHERE [kind]=? AND [name]=?',[kind,name]); await this._sql('INSERT INTO [_OA_Objects] ([kind],[name],[definition],[group_name],[created_at],[updated_at]) VALUES (?,?,?,?,?,?)',[kind,name,JSON.stringify(definition),groupName,now,now]); return {kind,name,groupName,updatedAt:now}; }
  async deleteObject(kind,name) { await this._sql('DELETE FROM [_OA_Objects] WHERE [kind]=? AND [name]=?',[kind,name]); return true; }
  async addRelationship(fromTable,fromField,toTable,toField,enforceRi=true) { await this._sql('INSERT INTO [_OA_Relationships] ([from_table],[from_field],[to_table],[to_field],[enforce_ri]) VALUES (?,?,?,?,?)',[fromTable,fromField,toTable,toField,!!enforceRi]); return this.listRelationships(); }
  async listRelationships() {
    const [metadata, native] = await Promise.all([
      this._sql('SELECT * FROM [_OA_Relationships]'),
      this._request('relationships')
    ]);
    const records = metadata.rows || [];
    const fieldList = (value) => (Array.isArray(value) ? value : String(value ?? '').split(',')).map((field) => String(field).trim());
    const identity = (row) => [row.from_table, fieldList(row.from_fields ?? row.from_field).join('\u001e'), row.to_table, fieldList(row.to_fields ?? row.to_field).join('\u001e')]
      .map((value) => String(value ?? '').toLocaleLowerCase('en-US')).join('\u001f');
    const remaining = new Map(records.map((row) => [identity(row), row]));
    const result = (native || []).map((row, index) => {
      const fromFields = fieldList(row.from_fields ?? row.from_field);
      const toFields = fieldList(row.to_fields ?? row.to_field);
      const stored = remaining.get(identity({ from_table: row.from_table, from_fields: fromFields, to_table: row.to_table, to_fields: toFields }));
      if (stored) remaining.delete(identity(stored));
      const fields = (value) => fieldList(value).join(', ');
      const nativeIdentity = [row.name, row.from_table, fields(fromFields), row.to_table, fields(toFields)].join('\u001f');
      return {
        ...row,
        id: stored?.id ?? `native-${crypto.createHash('sha256').update(nativeIdentity).digest('hex').slice(0, 20)}`,
        from_field: fields(fromFields), from_fields: fromFields, to_field: fields(toFields), to_fields: toFields,
        native: true, readOnly: true, metadataId: stored?.id ?? null
      };
    });
    for (const row of remaining.values()) result.push({ ...row, from_fields: fieldList(row.from_field), to_fields: fieldList(row.to_field), source: 'openaccess', native: false, readOnly: false });
    return result;
  }
  _relationshipConstraintName(fromTable,fromField,toTable,toField) {
    const identity = [fromTable, fromField, toTable, toField].map((part) => String(part).toLocaleLowerCase('en-US'));
    return `OA_FK_${crypto.createHash('sha256').update(JSON.stringify(identity)).digest('hex').slice(0, 24)}`;
  }
  async addRelationship(fromTable,fromField,toTable,toField,enforceRi=true,options={}) {
    const fromSchema = await this.getTableSchema(fromTable);
    const toSchema = await this.getTableSchema(toTable);
    if (!fromSchema.some((field) => field.name.toLowerCase() === String(fromField).toLowerCase())) throw new Error(`Field “${fromField}” does not exist in table “${fromTable}”.`);
    if (!toSchema.some((field) => field.name.toLowerCase() === String(toField).toLowerCase())) throw new Error(`Field “${toField}” does not exist in table “${toTable}”.`);
    const current = await this.listRelationships();
    const existing = current.find((relationship) =>
      String(relationship.from_table).toLowerCase() === fromTable.toLowerCase() &&
      String(relationship.from_field).toLowerCase() === fromField.toLowerCase() &&
      String(relationship.to_table).toLowerCase() === toTable.toLowerCase() &&
      String(relationship.to_field).toLowerCase() === toField.toLowerCase()
    );
    if (existing) return current;
    const constraintName = this._relationshipConstraintName(fromTable, fromField, toTable, toField);
    if (enforceRi) {
      const cascade = options.cascadeUpdates ? ' ON UPDATE CASCADE' : '';
      const deleteRule = options.cascadeDeletes ? ' ON DELETE CASCADE' : options.cascadeNullOnDelete ? ' ON DELETE SET NULL' : '';
      await this._sql(`ALTER TABLE ${this._qid(fromTable)} ADD CONSTRAINT ${this._qid(constraintName)} FOREIGN KEY (${this._qid(fromField)}) REFERENCES ${this._qid(toTable)} (${this._qid(toField)})${cascade}${deleteRule}`);
    }
    try {
      await this._sql('INSERT INTO [_OA_Relationships] ([from_table],[from_field],[to_table],[to_field],[enforce_ri]) VALUES (?,?,?,?,?)',[fromTable,fromField,toTable,toField,!!enforceRi]);
    } catch (error) {
      if (enforceRi) await this._sql(`ALTER TABLE ${this._qid(fromTable)} DROP CONSTRAINT ${this._qid(constraintName)}`).catch(() => {});
      throw error;
    }
    return this.listRelationships();
  }
  async deleteRelationship(id) {
    const relationships = await this.listRelationships();
    const relationship = relationships.find((item) => String(item.id) === String(id) ||
      (Number.isFinite(Number(item.id)) && Number.isFinite(Number(id)) && Number(item.id) === Number(id)));
    if (!relationship) throw new Error('This relationship could not be found. Refresh the relationships view and try again.');
    if (relationship.native || relationship.readOnly) {
      throw new Error('Native Access relationships are read-only in OpenAccess Studio and cannot be deleted here.');
    }
    if (relationship && (relationship.enforce_ri === true || relationship.enforce_ri === 1)) {
      const constraintName = this._relationshipConstraintName(relationship.from_table, relationship.from_field, relationship.to_table, relationship.to_field);
      try { await this._sql(`ALTER TABLE ${this._qid(relationship.from_table)} DROP CONSTRAINT ${this._qid(constraintName)}`); }
      catch (error) {
        if (!/constraint.{0,80}(not found|does not exist|unknown)|(?:not found|does not exist|unknown).{0,80}constraint/i.test(error.message)) {
          throw new Error('This .accdb relationship is enforced by a native constraint, but the current UCanAccess engine cannot remove it safely. The relationship and database data were left unchanged.', { cause: error });
        }
      }
    }
    await this._sql('DELETE FROM [_OA_Relationships] WHERE [id]=?',[id]);
    return this.listRelationships();
  }
  _compactHelperPath(explicitPath) {
    const candidates = [
      ...(explicitPath ? [explicitPath] : []),
      path.join(process.resourcesPath || '', 'app.asar.unpacked', 'electron', 'compactAccess.ps1'),
      path.join(process.resourcesPath || '', 'electron', 'compactAccess.ps1'),
      path.resolve('electron', 'compactAccess.ps1')
    ];
    return candidates.find((candidate) => candidate && fs.existsSync(candidate)) || candidates[candidates.length - 1];
  }

  // Jet/ACE compaction needs the file closed and DAO, so the UCanAccess bridge is
  // stopped first, the compacted copy is verified, and the original is only replaced
  // after a recoverable backup exists.
  async compactAndRepair(options = {}) {
    const databasePath = this.dbPath;
    if (!databasePath) throw new Error('Open an Access database before running Compact & Repair.');
    if (process.platform !== 'win32') {
      return { ok: false, detail: 'Compact & Repair for .accdb requires Windows with Microsoft Access or the Access Database Engine installed. The database was left unchanged.' };
    }
    const helperPath = this._compactHelperPath(options.helperPath);
    if (!fs.existsSync(helperPath)) throw new Error('The Access compact helper is missing from this build. Reinstall OpenAccess Studio.');
    const directory = path.dirname(databasePath);
    const base = path.basename(databasePath);
    const stamp = new Date().toISOString().replace(/[-:.TZ]/g, '').slice(0, 14);
    const compactedPath = path.join(directory, `.${base}.compact-${crypto.randomBytes(4).toString('hex')}`);
    const resultPath = `${compactedPath}.json`;
    const backupPath = path.join(directory, `${base}.pre-compact-${stamp}.bak`);
    const beforeBytes = fs.statSync(databasePath).size;

    await this.closeDatabase();
    try {
      await new Promise((resolve, reject) => {
        const child = spawn('powershell.exe', [
          '-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', helperPath,
          '-DatabasePath', databasePath, '-OutputPath', compactedPath, '-ResultPath', resultPath
        ], { windowsHide: true });
        let stderr = '';
        child.stderr.setEncoding('utf8');
        child.stderr.on('data', (chunk) => { stderr += chunk; });
        child.on('error', (error) => reject(new Error(`Could not start the Access compact helper: ${error.message}`)));
        child.on('close', (code) => {
          let result = null;
          try { result = JSON.parse(fs.readFileSync(resultPath, 'utf8').replace(/^\uFEFF/, '')); } catch {}
          if (code !== 0 || !result?.ok) {
            reject(new Error(result?.error || stderr.trim() || `The Access compact helper exited with code ${code}.`));
            return;
          }
          resolve(result);
        });
      });
      if (!fs.existsSync(compactedPath)) throw new Error('Compact & Repair did not produce a compacted file. The original database was left unchanged.');
      fs.copyFileSync(databasePath, backupPath);
      fs.rmSync(databasePath, { force: true });
      fs.renameSync(compactedPath, databasePath);
      await this.openDatabase(databasePath);
      const afterBytes = fs.statSync(databasePath).size;
      return {
        ok: true,
        detail: `Compacted successfully: ${(beforeBytes / 1024).toFixed(1)} KB to ${(afterBytes / 1024).toFixed(1)} KB. The previous copy is saved as ${path.basename(backupPath)}.`,
        beforeBytes,
        afterBytes,
        backupPath
      };
    } catch (error) {
      fs.rmSync(compactedPath, { force: true });
      if (!this.dbPath) await this.openDatabase(databasePath).catch(() => {});
      throw error;
    } finally {
      fs.rmSync(resultPath, { force: true });
    }
  }
  async backupDatabase(dest) { fs.copyFileSync(this.dbPath,dest); return {backupPath:dest,sizeBytes:fs.statSync(dest).size}; }
  _hashPassword(password) { const salt=crypto.randomBytes(16).toString('hex'); return `${salt}:${crypto.scryptSync(password,salt,64).toString('hex')}`; }
  _verifyPassword(password,stored) { const [salt,key]=String(stored||'').split(':'); if(!salt||!key)return false; return crypto.timingSafeEqual(Buffer.from(key,'hex'),crypto.scryptSync(password,salt,64)); }
  async createUser(username,password,role='user') { if(!username||!password)throw new Error('Username and password are required.'); await this._sql('INSERT INTO [_OA_Users] ([username],[password_hash],[role],[created_at]) VALUES (?,?,?,?)',[username.trim(),this._hashPassword(password),role,this._accessDate()]); return this.listUsers(); }
  async authenticateUser(username,password) { const rows=(await this._sql('SELECT * FROM [_OA_Users] WHERE [username]=?',[username.trim()])).rows||[]; const u=rows[0]; if(!u||!this._verifyPassword(password,u.password_hash))throw new Error('Invalid username or password.'); return {id:u.id,username:u.username,role:u.role}; }
  async changePassword(username,password) { await this._sql('UPDATE [_OA_Users] SET [password_hash]=? WHERE [username]=?',[this._hashPassword(password),username]); return true; }
  async listUsers() { return (await this._sql('SELECT [id],[username],[role],[created_at] FROM [_OA_Users] ORDER BY [id]')).rows||[]; }
  async deleteUser(id) { await this._sql('DELETE FROM [_OA_Users] WHERE [id]=?',[id]); return this.listUsers(); }
  async addReview(email,rating,comment) { await this._sql('CREATE TABLE [_OA_Reviews] ([id] COUNTER PRIMARY KEY,[author_email] TEXT(254),[rating] INTEGER,[comment] MEMO,[created_at] DATETIME)').catch(()=>{}); await this._sql('INSERT INTO [_OA_Reviews] ([author_email],[rating],[comment],[created_at]) VALUES (?,?,?,?)',[email,Number(rating)||5,comment,this._accessDate()]); return this.listReviews(); }
  async listReviews() { await this._sql('CREATE TABLE [_OA_Reviews] ([id] COUNTER PRIMARY KEY,[author_email] TEXT(254),[rating] INTEGER,[comment] MEMO,[created_at] DATETIME)').catch(()=>{}); return (await this._sql('SELECT * FROM [_OA_Reviews] ORDER BY [id] DESC')).rows||[]; }
  async exportCsv(table) { const rows=(await this._sql(`SELECT * FROM ${this._qid(table)}`)).rows||[]; const cols=rows.length?Object.keys(rows[0]):(await this.getTableSchema(table)).map(field=>field.name); return serializeCsv(cols,rows); }
  async exportJson(table) { return JSON.stringify((await this._sql(`SELECT * FROM ${this._qid(table)}`)).rows||[],null,2); }
  async importJson(table,json) { const {records,columns,sourceToColumn}=parseJsonRecords(json); const sources=[...sourceToColumn.keys()]; const normalized=records.map(record=>Object.fromEntries(sources.map((source,index)=>[columns[index],record[source]]))); return this._importRecords(table,columns,normalized); }
  async _importRecords(table, sourceColumns, records) {
    const headers = uniqueFieldNames(sourceColumns);
    const fieldDefinitions = inferImportedFields(headers, records);
    const names = await this.listTables();
    const existingName = names.find((name) => name.toLowerCase() === table.toLowerCase());
    const targetTable = existingName || table;
    let schema = existingName ? await this.getTableSchema(existingName) : [];
    const targetColumns = existingName ? headers.map((header, index) => {
      const match = schema.find((field) => field.name.toLowerCase() === header.toLowerCase() || field.name.toLowerCase() === String(sourceColumns[index]).toLowerCase());
      if (!match) throw new Error(`Imported column “${sourceColumns[index]}” does not match a field in table “${targetTable}”.`);
      return match.name;
    }) : headers;
    if (!existingName) await this.createTable(targetTable, fieldDefinitions);
    else {
      let changed = false;
      const widenedSchema = schema.map((field) => {
        const importedField = fieldDefinitions.find((candidate) => candidate.name.toLowerCase() === field.name.toLowerCase());
        if (importedField?.accessType !== 'Long Text' || field.accessType !== 'Short Text') return field;
        if (field.isPrimary) throw new Error(`Imported values for “${field.name}” exceed the 255-character limit of its primary key. Change the field type to Long Text or import into a new table.`);
        changed = true;
        return { ...field, accessType: 'Long Text', fieldSize: null };
      });
      if (changed) {
        await this.saveTableDesign(targetTable, widenedSchema);
        schema = await this.getTableSchema(targetTable);
      }
    }
    const values = records.map((record) => sourceColumns.map((column, index) => {
      const value = record[column] ?? record[index];
      return value !== null && typeof value === 'object' ? JSON.stringify(value) : value ?? null;
    }));
    if (values.length) await this._request('insertBatch', { table: targetTable, columns: targetColumns, rows: values });
    return { tableName: targetTable, inserted: values.length };
  }
  async importJson(table,json) {
    const { records, columns, sourceToColumn } = parseJsonRecords(json);
    const sourceColumns = [...sourceToColumn.keys()];
    const imported = await this._importRecords(table, columns, records.map((record) => Object.fromEntries(sourceColumns.map((key, index) => [columns[index], record[key]]))));
    return imported;
  }
  async importCsv(table,text) {
    const [headerRow, ...dataRows] = parseCsv(text);
    if (!headerRow?.length || !dataRows.length) throw new Error('CSV must include column headers and at least one record.');
    const sourceColumns = headerRow.map((header, index) => String(header).trim() || `Field${index + 1}`);
    const records = dataRows.map((values, index) => {
      if (values.length !== sourceColumns.length) throw new Error(`CSV record ${index + 2} has ${values.length} values; expected ${sourceColumns.length}.`);
      return Object.fromEntries(sourceColumns.map((column, columnIndex) => [column, values[columnIndex]]));
    });
    return this._importRecords(table, sourceColumns, records);
  }
  async exportExcel(table) { const XLSX=await import('xlsx'); const wb=XLSX.utils.book_new(); XLSX.utils.book_append_sheet(wb,XLSX.utils.json_to_sheet((await this._sql(`SELECT * FROM ${this._qid(table)}`)).rows||[]),table.slice(0,31)); return XLSX.write(wb,{type:'buffer',bookType:'xlsx'}); }
  async importExcel(table,buffer) { const XLSX=await import('xlsx'); const wb=XLSX.read(buffer,{type:'buffer'}); const name=wb.SheetNames[0]; const rows=name?XLSX.utils.sheet_to_json(wb.Sheets[name]):[]; if(!rows.length)throw new Error('Excel workbook has no records.'); return this.importJson(table,JSON.stringify(rows)); }
  async importAccessDatabase(payload) {
    if (!payload || !Array.isArray(payload.tables)) throw new Error('The Access import file could not be read.');
    let inserted=0; const created=[]; const importedQueries=[]; const importedRelationships=[]; const skippedRelationships=[]; const skippedTables=[];
    const importedTableNames=new Map(); const importedFieldNames=new Map();
    for (const source of payload.tables) {
      const unsupportedColumn=(source.columns||[]).find(column=>[9,11,17,101,102,103,104,105,106,107,108,109].includes(Number(column.daoType)));
      if(unsupportedColumn){skippedTables.push({sourceName:source.name,reason:`Field “${unsupportedColumn.name}” uses an Access binary or complex type (DAO ${unsupportedColumn.daoType}) that this importer cannot preserve safely.`});continue;}
      const existingNames=(await this.listTables()).map(n=>n.toLowerCase());
      const name=String(source.name||'Imported').trim().slice(0,60)||'Imported';
      const [candidate]=uniqueAccessNames([name], 'Imported', existingNames);
      const sourceColumns=(source.columns||[]).map((column,index)=>String(column.name||`Field${index+1}`));
      const safeColumns=uniqueAccessNames(sourceColumns);
      const fields=safeColumns.map((name,index)=>{
        const column=source.columns[index];
        const accessType=column.isAutoNumber?'AutoNumber':({1:'Yes/No',2:'Number',3:'Number',4:'Number',5:'Currency',6:'Number',7:'Number',8:'Date/Time',9:'Short Text',10:'Short Text',11:'Long Text',12:'Long Text',15:'Short Text',16:'Large Number'})[Number(column.daoType)]||({11:'Yes/No',7:'Date/Time',133:'Date/Time',134:'Date/Time',135:'Date/Time',6:'Currency',14:'Currency',131:'Currency',2:'Number',3:'Number',4:'Number',5:'Number',16:'Number',17:'Number',20:'Large Number',21:'Large Number',128:'Long Text',129:'Long Text',201:'Long Text',202:'Long Text',203:'Long Text',204:'Long Text',205:'Long Text'})[Number(column.adoType)]||'Short Text';
        const nativeType=column.isAutoNumber?'COUNTER':({2:'BYTE',3:'INTEGER',4:'LONG',5:'CURRENCY',6:'SINGLE',7:'DOUBLE',8:'DATETIME',10:'TEXT',12:'MEMO',15:'GUID',16:'BIGINT'})[Number(column.daoType)];
        return {name,accessType,nativeType,isPrimary:Boolean(column.isPrimary),required:Boolean(column.required),indexed:column.indexed||'No',fieldSize:accessType==='Short Text'&&Number(column.size)>0?Math.min(Number(column.size),255):null,defaultValue:column.defaultValue||'',validationRule:column.validationRule||''};
      });
      if(!fields.length)continue;
      importedTableNames.set(String(source.name||'').toLocaleLowerCase('en-US'),candidate);
      importedFieldNames.set(String(source.name||'').toLocaleLowerCase('en-US'),new Map(sourceColumns.map((column,index)=>[column.toLocaleLowerCase('en-US'),safeColumns[index]])));
      await this.createTable(candidate,fields); created.push(candidate);
      const rows=(source.rows||[]).map(values=>fields.map((field,i)=>{
        const value=values[i]??null;
        return value!==null&&field.accessType==='Date/Time'?this._accessDate(value):value;
      }));
      if(rows.length){
        const groups=new Map();
        for(const values of rows){
          const selected=fields.map((field,index)=>({field,index})).filter(({field,index})=>field.accessType!=='AutoNumber'||values[index]!==null);
          const columns=selected.map(({field})=>field.name); const key=columns.join('\u001f');
          if(!groups.has(key))groups.set(key,{columns,rows:[]});
          groups.get(key).rows.push(selected.map(({index})=>values[index]));
        }
        const hasExplicitCounter=[...groups.values()].some(group=>group.columns.some(name=>fields.some(field=>field.name===name&&field.accessType==='AutoNumber')));
        if(hasExplicitCounter)await this._sql(`DISABLE AUTOINCREMENT ON ${this._qid(candidate)}`);
        try { for(const group of groups.values())await this._request('insertBatch',{table:candidate,columns:group.columns,rows:group.rows}); }
        finally { if(hasExplicitCounter)await this._sql(`ENABLE AUTOINCREMENT ON ${this._qid(candidate)}`); }
        inserted+=rows.length;
      }
    }
    const usedQueries=new Set((await this.listObjects()).filter(object=>object.kind==='query').map(object=>object.name.toLowerCase()));
    const skippedQueries=[];
    const remappedNames=[];
    for(const [sourceName,targetName] of importedTableNames){if(sourceName!==targetName.toLocaleLowerCase('en-US'))remappedNames.push(sourceName);}
    for(const source of payload.tables){const fieldMap=importedFieldNames.get(String(source.name||'').toLocaleLowerCase('en-US'));if(!fieldMap)continue;for(const column of source.columns||[]){const original=String(column.name||'');if(fieldMap.get(original.toLocaleLowerCase('en-US'))!==original)remappedNames.push(original);}}
    for(const query of payload.queries||[]){
      if(!query?.sql||!String(query.sql).trim())continue;
      const sql=String(query.sql);
      const renamedDependency=remappedNames.find((sourceName)=>sourceName&&sql.toLocaleLowerCase('en-US').includes(sourceName.toLocaleLowerCase('en-US')));
      if(renamedDependency){skippedQueries.push({sourceName:query.name,reason:`The query references “${renamedDependency}”, which had to be renamed for the target database. Its SQL was not imported because UCanAccess does not support this source identifier safely.`});continue;}
      const base=String(query.name||'Imported Query').replace(/[^A-Za-z0-9_ ]/g,'_').slice(0,60)||'Imported Query';let name=base;let suffix=2;while(usedQueries.has(name.toLowerCase()))name=`${base.slice(0,55)}_${suffix++}`;usedQueries.add(name.toLowerCase());await this.saveObject('query',name,{sql,source:'Imported from Microsoft Access',accessQueryType:Number(query.queryType)||0,originalName:String(query.name||name)},'Imported');importedQueries.push({sourceName:query.name,name,queryType:Number(query.queryType)||0});
    }
    for (const relationship of payload.relationships || []) {
      const childName=String(relationship.fromTable||''); const parentName=String(relationship.toTable||'');
      const importedChild=importedTableNames.get(childName.toLocaleLowerCase('en-US')); const importedParent=importedTableNames.get(parentName.toLocaleLowerCase('en-US'));
      const childFields=Array.isArray(relationship.fromFields)?relationship.fromFields:[relationship.fromField].filter(Boolean);
      const parentFields=Array.isArray(relationship.toFields)?relationship.toFields:[relationship.toField].filter(Boolean);
      if(!importedChild||!importedParent){skippedRelationships.push({sourceName:relationship.name,reason:'One or both related tables were not imported (for example, a linked or system table).'});continue;}
      if(childFields.length!==1||parentFields.length!==1){skippedRelationships.push({sourceName:relationship.name,reason:'Composite relationships are retained in the import summary but cannot yet be recreated by this importer.'});continue;}
      const childField=importedFieldNames.get(childName.toLocaleLowerCase('en-US'))?.get(String(childFields[0]).toLocaleLowerCase('en-US'));
      const parentField=importedFieldNames.get(parentName.toLocaleLowerCase('en-US'))?.get(String(parentFields[0]).toLocaleLowerCase('en-US'));
      if(!childField||!parentField){skippedRelationships.push({sourceName:relationship.name,reason:'A related field was not found after imported field names were normalized.'});continue;}
      try {
        const enforceRi=Boolean(relationship.enforceRi);
        await this.addRelationship(importedChild,childField,importedParent,parentField,enforceRi,relationship);
        const result=(await this.listRelationships()).find((item)=>String(item.from_table).toLowerCase()===importedChild.toLowerCase()&&String(item.from_field).toLowerCase()===childField.toLowerCase()&&String(item.to_table).toLowerCase()===importedParent.toLowerCase()&&String(item.to_field).toLowerCase()===parentField.toLowerCase());
        importedRelationships.push({sourceName:relationship.name,fromTable:importedChild,fromField:childField,toTable:importedParent,toField:parentField,enforceRi,native:Boolean(result?.native),cascadeUpdates:Boolean(result?.cascade_updates),cascadeDeletes:Boolean(result?.cascade_deletes)});
      } catch(error) { skippedRelationships.push({sourceName:relationship.name,reason:error.message||'The target database rejected this relationship.'}); }
    }
    return {tables:created,queries:importedQueries,relationships:importedRelationships,skippedTables,skippedQueries,skippedRelationships,warnings:payload.warnings||[],inserted};
  }
}
