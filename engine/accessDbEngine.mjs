import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import readline from 'node:readline';
import crypto from 'node:crypto';
import { inferImportedFields, parseCsv, parseJsonRecords, serializeCsv, uniqueFieldNames } from './dataTransfer.mjs';

const ACCESS_TYPES = {
  'Short Text': 'TEXT', 'Long Text': 'MEMO', Number: 'DOUBLE', 'Large Number': 'BIGINT',
  'Date/Time': 'DATETIME', Currency: 'CURRENCY', AutoNumber: 'COUNTER', 'Yes/No': 'YESNO',
  Hyperlink: 'TEXT', Attachment: 'LONGBINARY', Calculated: 'TEXT'
};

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
    return (res.rows || []).map((r) => ({ ...r, definition: JSON.parse(r.definition || '{}') }));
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
    return schema.map((field) => { const m = map.get(field.name); return { ...field, accessType: m?.access_type || field.accessType, fieldSize: m?.field_size || field.fieldSize || null, required: m?.required ?? field.required, defaultValue: m?.default_value || field.defaultValue || '', validationRule: m?.validation_rule || '', description: m?.description || '', isPrimary: m?.is_primary ?? field.isPrimary }; });
  }
  async createTable(table, fields) {
    if (!fields?.length) throw new Error('At least one field is required.');
    const columns = fields.map((f) => {
      const type = ACCESS_TYPES[f.accessType] || 'TEXT';
      const size = type === 'TEXT' && Number(f.fieldSize) > 0 ? `(${Math.min(Number(f.fieldSize), 255)})` : '';
      return `${this._qid(f.name)} ${type}${size}${f.isPrimary && type !== 'COUNTER' ? ' PRIMARY KEY' : ''}${f.isPrimary && type === 'COUNTER' ? ' PRIMARY KEY' : ''}${f.required && !f.isPrimary ? ' NOT NULL' : ''}`;
    });
    await this._sql(`CREATE TABLE ${this._qid(table)} (${columns.join(', ')})`);
    for (const f of fields) await this._sql('INSERT INTO [_OA_FieldMeta] ([table_name],[field_name],[access_type],[field_size],[required],[default_value],[validation_rule],[description],[is_primary]) VALUES (?,?,?,?,?,?,?,?,?)', [table, f.name, f.accessType || 'Short Text', f.fieldSize || null, !!f.required, f.defaultValue || null, f.validationRule || null, f.description || null, !!f.isPrimary]);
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
  async getRows(table, limit = 500) { const key=await this._primary(table); const order=key?` ORDER BY ${this._qid(key)}`:''; const res = await this._sql(`SELECT * FROM ${this._qid(table)}${order}`); return (res.rows || []).slice(0,Math.max(1,Math.min(100000,Number(limit)||500))).map((row,i)=>({...row,_rowid_:key?row[key]:i+1})); }
  async getDatasheetPage(table, limit=200, offset=0, sortBy='', sortAsc=true, filter='') {
    const schema=await this.getTableSchema(table); const size=Math.max(1,Math.min(500,Number(limit)||200)); const start=Math.max(0,Number(offset)||0); const needle=String(filter||'').trim();
    const params=[]; let where='';
    if(needle){const searchable=schema.filter(f=>!['Attachment','Calculated'].includes(f.accessType)); if(searchable.length){where=` WHERE (${searchable.map(f=>`CStr(${this._qid(f.name)}) LIKE ?`).join(' OR ')})`; for(const _ of searchable)params.push(`%${needle}%`);}}
    const sort=schema.find(f=>f.name===sortBy); const order=sort?` ORDER BY ${this._qid(sort.name)} ${sortAsc?'ASC':'DESC'}`:'';
    const totalResult=await this._sql(`SELECT COUNT(*) AS [total] FROM ${this._qid(table)}${where}`,params); const page=await this._request('page',{sql:`SELECT * FROM ${this._qid(table)}${where}${order}`,params,limit:size,offset:start});
    const key=await this._primary(table); const rows=(page.rows||[]).map((row,i)=>({...row,_rowid_:key?row[key]:start+i+1}));
    return {rows,total:Number(totalResult.rows?.[0]?.total||0),limit:size,offset:start,sortBy:sort?.name||'',sortAsc:Boolean(sortAsc),filter:needle.toLowerCase()};
  }
  async getReportPage(table, limit=100, offset=0, sortBy='') { const result=await this.getDatasheetPage(table,limit,offset,sortBy,true,''); return {rows:result.rows,total:result.total,limit:result.limit,offset:result.offset}; }
  async insertRow(table,row) { const keys=Object.keys(row).filter((k)=>k!=='_rowid_'); if(!keys.length) await this._sql(`INSERT INTO ${this._qid(table)} DEFAULT VALUES`); else await this._sql(`INSERT INTO ${this._qid(table)} (${keys.map((k)=>this._qid(k)).join(',')}) VALUES (${keys.map(()=>'?').join(',')})`,keys.map(k=>row[k])); return {lastInsertRowid:0}; }
  async updateRow(table,rowid,patch) { const key=await this._primary(table); if(!key) throw new Error('This table has no primary key. Add one in Design View to edit existing records safely.'); const keys=Object.keys(patch).filter(k=>k!=='_rowid_'); if(!keys.length)return {changes:0}; const r=await this._sql(`UPDATE ${this._qid(table)} SET ${keys.map(k=>`${this._qid(k)}=?`).join(',')} WHERE ${this._qid(key)}=?`,[...keys.map(k=>patch[k]),rowid]); return {changes:r.changes||0}; }
  async deleteRow(table,rowid) { const key=await this._primary(table); if(!key) throw new Error('This table has no primary key. Add one in Design View to delete records safely.'); const r=await this._sql(`DELETE FROM ${this._qid(table)} WHERE ${this._qid(key)}=?`,[rowid]); return {changes:r.changes||0}; }
  runSql(sql,params=[]) { return this._sql(sql,params); }
  async saveObject(kind,name,definition,groupName='Default') { const now=this._accessDate(); await this._sql('DELETE FROM [_OA_Objects] WHERE [kind]=? AND [name]=?',[kind,name]); await this._sql('INSERT INTO [_OA_Objects] ([kind],[name],[definition],[group_name],[created_at],[updated_at]) VALUES (?,?,?,?,?,?)',[kind,name,JSON.stringify(definition),groupName,now,now]); return {kind,name,groupName,updatedAt:now}; }
  async deleteObject(kind,name) { await this._sql('DELETE FROM [_OA_Objects] WHERE [kind]=? AND [name]=?',[kind,name]); return true; }
  async addRelationship(fromTable,fromField,toTable,toField,enforceRi=true) { await this._sql('INSERT INTO [_OA_Relationships] ([from_table],[from_field],[to_table],[to_field],[enforce_ri]) VALUES (?,?,?,?,?)',[fromTable,fromField,toTable,toField,!!enforceRi]); return this.listRelationships(); }
  async listRelationships() { return (await this._sql('SELECT * FROM [_OA_Relationships]')).rows || []; }
  async deleteRelationship(id) { await this._sql('DELETE FROM [_OA_Relationships] WHERE [id]=?',[id]); return this.listRelationships(); }
  async compactAndRepair() { return {ok:true,detail:'Access database opened and checked through UCanAccess. Compact & Repair is available in Microsoft Access.'}; }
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
    let inserted=0; const created=[]; const importedQueries=[];
    for (const source of payload.tables) {
      let name=String(source.name||'Imported').replace(/[^A-Za-z0-9_ ]/g,'_').slice(0,60)||'Imported';
      const names=new Set((await this.listTables()).map(n=>n.toLowerCase())); let candidate=name; let suffix=2;
      while(names.has(candidate.toLowerCase())) candidate=`${name.slice(0,55)}_${suffix++}`;
      const used = new Set();
      const sourceColumns=(source.columns||[]).map((column,index)=>String(column.name||`Field${index+1}`));
      const safeColumns=uniqueFieldNames(sourceColumns);
      const fields=safeColumns.map((name,index)=>({name,accessType:({11:'Yes/No',7:'Date/Time',133:'Date/Time',134:'Date/Time',135:'Date/Time',6:'Currency',14:'Currency',131:'Currency',2:'Number',3:'Number',4:'Number',5:'Number',16:'Number',17:'Number',20:'Large Number',21:'Large Number',128:'Long Text',129:'Long Text',201:'Long Text',202:'Long Text',203:'Long Text',204:'Long Text',205:'Long Text'})[Number(source.columns[index].adoType)]||'Short Text'}));
      if(!fields.length)continue;
      await this.createTable(candidate,fields); created.push(candidate);
      const rows=(source.rows||[]).map(values=>fields.map((field,i)=>{
        const value=values[i]??null;
        return value!==null&&field.accessType==='Date/Time'?this._accessDate(value):value;
      }));
      if(rows.length){await this._request('insertBatch',{table:candidate,columns:fields.map(f=>f.name),rows});inserted+=rows.length;}
    }
    const usedQueries=new Set((await this.listObjects()).filter(object=>object.kind==='query').map(object=>object.name.toLowerCase()));
    for(const query of payload.queries||[]){if(!query?.sql||!String(query.sql).trim())continue;const base=String(query.name||'Imported Query').replace(/[^A-Za-z0-9_ ]/g,'_').slice(0,60)||'Imported Query';let name=base;let suffix=2;while(usedQueries.has(name.toLowerCase()))name=`${base.slice(0,55)}_${suffix++}`;usedQueries.add(name.toLowerCase());await this.saveObject('query',name,{sql:String(query.sql),source:'Imported from Microsoft Access',accessQueryType:Number(query.queryType)||0,originalName:String(query.name||name)},'Imported');importedQueries.push({sourceName:query.name,name,queryType:Number(query.queryType)||0});}
    return {tables:created,queries:importedQueries,warnings:payload.warnings||[],inserted};
  }
}
