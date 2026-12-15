import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { DatabaseSync, backup as sqliteBackup } from 'node:sqlite';
import * as XLSX from 'xlsx';
import { parseCsv, parseJsonRecords, serializeCsv, uniqueFieldNames } from './dataTransfer.mjs';
import { assertAccessFieldRulesSync } from './accessValidation.mjs';

/**
 * Maps Access field types to SQLite column types + metadata.
 */
export const ACCESS_FIELD_TYPES = {
  'Short Text': 'TEXT',
  'Long Text': 'TEXT',
  Number: 'REAL',
  'Large Number': 'INTEGER',
  'Date/Time': 'TEXT',
  Currency: 'REAL',
  AutoNumber: 'INTEGER',
  'Yes/No': 'INTEGER',
  Hyperlink: 'TEXT',
  Attachment: 'TEXT',
  Calculated: 'TEXT'
};

function sqliteDefaultLiteral(field) {
  if (field.accessType === 'Yes/No') {
    const value = String(field.defaultValue ?? '').trim().toLowerCase();
    return ['1', '-1', 'true', 'yes', 'y', 'on'].includes(value) ? '1' : '0';
  }
  return `'${String(field.defaultValue).replace(/'/g, "''")}'`;
}

export class OpenAccessEngine {
  constructor() {
    this.db = null;
    this.dbPath = null;
  }

  _ensureOpen() {
    if (!this.db) throw new Error('No database is currently open.');
  }

  _quoteIdent(name) {
    if (!/^[A-Za-z_][A-Za-z0-9_ ]*$/.test(name)) {
      throw new Error(`Invalid identifier: "${name}"`);
    }
    return `"${name.replace(/"/g, '""')}"`;
  }

  _normalizeReadRow(row) {
    const maxSafeInteger = BigInt(Number.MAX_SAFE_INTEGER);
    return Object.fromEntries(Object.entries(row).map(([name, value]) => {
      if (typeof value !== 'bigint') return [name, value];
      return [name, value <= maxSafeInteger && value >= -maxSafeInteger ? Number(value) : value.toString()];
    }));
  }

  _readAll(sql, ...params) {
    const statement = this.db.prepare(sql);
    statement.setReadBigInts(true);
    return statement.all(...params).map((row) => this._normalizeReadRow(row));
  }

  createDatabase(filePath) {
    if (typeof filePath !== 'string' || !filePath.trim()) throw new Error('Choose a database file path.');
    const targetPath = path.resolve(filePath);
    fs.mkdirSync(path.dirname(targetPath), { recursive: true });
    let reservation;
    try {
      // Reserve the path atomically. Never replace an existing database or file.
      reservation = fs.openSync(targetPath, 'wx');
      fs.closeSync(reservation);
      reservation = undefined;
    } catch (error) {
      if (reservation !== undefined) {
        try { fs.closeSync(reservation); } catch {}
        try { fs.unlinkSync(targetPath); } catch {}
      }
      if (error?.code === 'EEXIST') throw new Error(`A file already exists at “${targetPath}”. Choose a different name; existing files are never overwritten.`);
      throw error;
    }

    let createdDb;
    try {
      createdDb = new DatabaseSync(targetPath);
      return this._activateDatabase(targetPath, createdDb);
    } catch (error) {
      if (createdDb && this.db === createdDb) {
        try { createdDb.close(); } catch {}
      }
      try { fs.unlinkSync(targetPath); } catch {}
      throw error;
    }
  }

  _activateDatabase(filePath, nextDb) {
    const previousDb = this.db;
    const previousPath = this.dbPath;
    this.db = nextDb;
    this.dbPath = filePath;
    try {
      this._initSystemTables();
      const info = this.getDatabaseInfo();
      if (previousDb && previousDb !== nextDb) previousDb.close();
      return info;
    } catch (error) {
      this.db = previousDb;
      this.dbPath = previousPath;
      try { nextDb.close(); } catch {}
      throw error;
    }
  }

  openDatabase(filePath) {
    if (!fs.existsSync(filePath)) throw new Error(`Database file not found: ${filePath}`);
    const nextDb = new DatabaseSync(filePath);
    return this._activateDatabase(filePath, nextDb);
  }

  closeDatabase() {
    if (this.db) {
      this.db.close();
      this.db = null;
      this.dbPath = null;
    }
  }

  _initSystemTables() {
    this.db.exec(`
      PRAGMA foreign_keys = ON;
      CREATE TABLE IF NOT EXISTS _oa_objects (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        kind TEXT NOT NULL,
        name TEXT NOT NULL,
        definition TEXT NOT NULL,
        group_name TEXT NOT NULL DEFAULT 'Default',
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        UNIQUE(kind, name)
      );
      CREATE TABLE IF NOT EXISTS _oa_field_meta (
        table_name TEXT NOT NULL,
        field_name TEXT NOT NULL,
        access_type TEXT NOT NULL,
        field_size INTEGER,
        required INTEGER NOT NULL DEFAULT 0,
        default_value TEXT,
        validation_rule TEXT,
        description TEXT,
        is_primary INTEGER NOT NULL DEFAULT 0,
        PRIMARY KEY (table_name, field_name)
      );
      CREATE TABLE IF NOT EXISTS _oa_relationships (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        from_table TEXT NOT NULL,
        from_field TEXT NOT NULL,
        to_table TEXT NOT NULL,
        to_field TEXT NOT NULL,
        enforce_ri INTEGER NOT NULL DEFAULT 1
      );
      CREATE TABLE IF NOT EXISTS _oa_users (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        username TEXT UNIQUE NOT NULL,
        password_hash TEXT NOT NULL,
        role TEXT NOT NULL DEFAULT 'user',
        created_at TEXT NOT NULL
      );
      CREATE TABLE IF NOT EXISTS _oa_reviews (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        author_email TEXT NOT NULL,
        rating INTEGER NOT NULL,
        comment TEXT NOT NULL,
        created_at TEXT NOT NULL
      );
    `);
    try { this.db.exec("ALTER TABLE _oa_field_meta ADD COLUMN indexed TEXT NOT NULL DEFAULT 'No'"); } catch (error) { if (!/duplicate column/i.test(error.message)) throw error; }
  }

  _hashPassword(password) {
    const salt = crypto.randomBytes(16).toString('hex');
    const derived = crypto.scryptSync(password, salt, 64).toString('hex');
    return `${salt}:${derived}`;
  }

  _verifyPassword(password, stored) {
    const [salt, key] = stored.split(':');
    if (!salt || !key) return false;
    const derived = crypto.scryptSync(password, salt, 64);
    return crypto.timingSafeEqual(Buffer.from(key, 'hex'), derived);
  }

  createUser(username, password, role = 'user') {
    this._ensureOpen();
    if (!username || !password) throw new Error('Username and password are required.');
    const hash = this._hashPassword(password);
    this.db.prepare('INSERT INTO _oa_users (username, password_hash, role, created_at) VALUES (?, ?, ?, ?)')
      .run(username.trim(), hash, role, new Date().toISOString());
    return this.listUsers();
  }

  authenticateUser(username, password) {
    this._ensureOpen();
    const user = this.db.prepare('SELECT * FROM _oa_users WHERE username = ?').get(username.trim());
    if (!user || !this._verifyPassword(password, user.password_hash)) {
      throw new Error('Invalid username or password.');
    }
    return { id: user.id, username: user.username, role: user.role };
  }

  changePassword(username, newPassword) {
    this._ensureOpen();
    const hash = this._hashPassword(newPassword);
    this.db.prepare('UPDATE _oa_users SET password_hash = ? WHERE username = ?').run(hash, username);
    return true;
  }

  listUsers() {
    this._ensureOpen();
    return this.db.prepare('SELECT id, username, role, created_at FROM _oa_users ORDER BY id').all();
  }

  deleteUser(id) {
    this._ensureOpen();
    this.db.prepare('DELETE FROM _oa_users WHERE id = ?').run(id);
    return this.listUsers();
  }

  addReview(authorEmail, rating, comment) {
    this._ensureOpen();
    if (!authorEmail || !comment) throw new Error('Email and review comment are required.');
    this.db.prepare('INSERT INTO _oa_reviews (author_email, rating, comment, created_at) VALUES (?, ?, ?, ?)')
      .run(authorEmail.trim(), Number(rating) || 5, comment.trim(), new Date().toISOString());
    return this.listReviews();
  }

  listReviews() {
    this._ensureOpen();
    return this.db.prepare('SELECT * FROM _oa_reviews ORDER BY id DESC').all();
  }

  getDatabaseInfo() {
    this._ensureOpen();
    const stats = fs.statSync(this.dbPath);
    return {
      path: this.dbPath,
      name: path.basename(this.dbPath),
      sizeBytes: stats.size,
      tables: this.listTables(),
      objects: this.listObjects()
    };
  }

  listTables() {
    this._ensureOpen();
    return this.db
      .prepare(`SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE '_oa_%' AND name NOT LIKE 'sqlite_%' ORDER BY name`)
      .all()
      .map((r) => r.name);
  }

  createTable(tableName, fields) {
    this._ensureOpen();
    if (!Array.isArray(fields) || fields.length === 0) {
      throw new Error('At least one field is required.');
    }
    const cols = fields.map((f) => {
      const sqlType = ACCESS_FIELD_TYPES[f.accessType] || 'TEXT';
      const parts = [this._quoteIdent(f.name), sqlType];
      if (f.isPrimary && f.accessType === 'AutoNumber') {
        parts.push('PRIMARY KEY AUTOINCREMENT');
      } else if (f.isPrimary) {
        parts.push('PRIMARY KEY');
      }
      if (f.required && !f.isPrimary) parts.push('NOT NULL');
      if (f.defaultValue !== undefined && f.defaultValue !== '') {
        parts.push(`DEFAULT ${sqliteDefaultLiteral(f)}`);
      }
      return parts.join(' ');
    });
    this.db.exec(`CREATE TABLE ${this._quoteIdent(tableName)} (${cols.join(', ')});`);
    const insMeta = this.db.prepare(`
      INSERT OR REPLACE INTO _oa_field_meta
      (table_name, field_name, access_type, field_size, required, default_value, validation_rule, description, is_primary)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);
    for (const f of fields) {
      insMeta.run(
        tableName,
        f.name,
        f.accessType || 'Short Text',
        f.fieldSize || null,
        f.required ? 1 : 0,
        f.defaultValue ?? null,
        f.validationRule ?? null,
        f.description ?? null,
        f.isPrimary ? 1 : 0
      );
      if (f.indexed && f.indexed !== 'No' && !f.isPrimary) {
        const unique = f.indexed === 'Yes (No Duplicates)' ? 'UNIQUE ' : '';
        this.db.exec(`CREATE ${unique}INDEX ${this._quoteIdent(`oa_idx_${tableName}_${f.name}`)} ON ${this._quoteIdent(tableName)} (${this._quoteIdent(f.name)})`);
      }
    }
    return this.getTableSchema(tableName);
  }

  saveTableDesign(tableName, fields) {
    this._ensureOpen();
    if (!Array.isArray(fields) || fields.length === 0) throw new Error('A table must have at least one field.');
    const existing = this.getTableSchema(tableName);
    if (!existing.length) return this.createTable(tableName, fields);
    const existingNames = new Set(existing.map((field) => field.name));
    const tempName = `_oa_design_${crypto.randomBytes(8).toString('hex')}`;
    const createdFields = fields.map((field) => ({ ...field }));

    // Required fields added to a populated table need a default so old records can be migrated safely.
    for (const field of createdFields) {
      if (!existingNames.has(field.name) && field.required && !(field.defaultValue ?? '').toString().length && !(field.isPrimary && field.accessType === 'AutoNumber')) {
        throw new Error(`Field “${field.name}” is required. Set a default value before adding it to a table that already has records.`);
      }
    }

    const createSql = (name) => {
      const columns = createdFields.map((field) => {
        const parts = [this._quoteIdent(field.name), ACCESS_FIELD_TYPES[field.accessType] || 'TEXT'];
        if (field.isPrimary && field.accessType === 'AutoNumber') parts.push('PRIMARY KEY AUTOINCREMENT');
        else if (field.isPrimary) parts.push('PRIMARY KEY');
        if (field.required && !field.isPrimary) parts.push('NOT NULL');
        if (field.defaultValue !== undefined && field.defaultValue !== '') parts.push(`DEFAULT ${sqliteDefaultLiteral(field)}`);
        return parts.join(' ');
      });
      this.db.exec(`CREATE TABLE ${this._quoteIdent(name)} (${columns.join(', ')});`);
    };

    this.db.exec('BEGIN IMMEDIATE');
    try {
      createSql(tempName);
      const insertFields = createdFields.filter((field) => !(field.isPrimary && field.accessType === 'AutoNumber' && !existingNames.has(field.name)));
      const expressions = insertFields.map((field) => {
        if (existingNames.has(field.name)) return this._quoteIdent(field.name);
        if (field.defaultValue !== undefined && field.defaultValue !== '') return sqliteDefaultLiteral(field);
        return 'NULL';
      });
      if (insertFields.length) {
        this.db.exec(`INSERT INTO ${this._quoteIdent(tempName)} (${insertFields.map((field) => this._quoteIdent(field.name)).join(', ')}) SELECT ${expressions.join(', ')} FROM ${this._quoteIdent(tableName)};`);
      } else {
        const count = this.db.prepare(`SELECT COUNT(*) AS count FROM ${this._quoteIdent(tableName)}`).get().count;
        if (count) throw new Error('Could not preserve existing records: add a field that can receive the existing data.');
      }
      this.db.exec(`DROP TABLE ${this._quoteIdent(tableName)};`);
      this.db.exec(`ALTER TABLE ${this._quoteIdent(tempName)} RENAME TO ${this._quoteIdent(tableName)};`);
      this.db.prepare('DELETE FROM _oa_field_meta WHERE table_name IN (?, ?)').run(tableName, tempName);
      const addMeta = this.db.prepare(`INSERT INTO _oa_field_meta (table_name, field_name, access_type, field_size, required, default_value, validation_rule, description, is_primary, indexed) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`);
      for (const field of createdFields) {
        addMeta.run(tableName, field.name, field.accessType || 'Short Text', field.fieldSize || null, field.required ? 1 : 0, field.defaultValue ?? null, field.validationRule ?? null, field.description ?? null, field.isPrimary ? 1 : 0, field.indexed || 'No');
        if (field.indexed && field.indexed !== 'No' && !field.isPrimary) {
          const unique = field.indexed === 'Yes (No Duplicates)' ? 'UNIQUE ' : '';
          this.db.exec(`CREATE ${unique}INDEX ${this._quoteIdent(`oa_idx_${tableName}_${field.name}`)} ON ${this._quoteIdent(tableName)} (${this._quoteIdent(field.name)})`);
        }
      }
      this.db.exec('COMMIT');
    } catch (error) {
      try { this.db.exec('ROLLBACK'); } catch {}
      throw error;
    }
    return this.getTableSchema(tableName);
  }

  getTableSchema(tableName) {
    this._ensureOpen();
    const pragma = this.db.prepare(`PRAGMA table_info(${this._quoteIdent(tableName)})`).all();
    const metaRows = this.db.prepare(`SELECT * FROM _oa_field_meta WHERE table_name = ?`).all(tableName);
    const metaMap = new Map(metaRows.map((m) => [m.field_name, m]));
    const indexes = new Map();
    for (const index of this.db.prepare(`PRAGMA index_list(${this._quoteIdent(tableName)})`).all()) {
      const info = this.db.prepare(`PRAGMA index_info(${this._quoteIdent(index.name)})`).all();
      if (info.length === 1 && !index.origin?.includes('pk')) indexes.set(info[0].name, index.unique ? 'Yes (No Duplicates)' : 'Yes (Duplicates OK)');
    }
    return pragma.map((col) => {
      const m = metaMap.get(col.name);
      return {
        name: col.name,
        sqlType: col.type,
        accessType: m?.access_type || (col.type === 'INTEGER' ? 'Number' : 'Short Text'),
        fieldSize: m?.field_size || null,
        required: Boolean(m?.required ?? col.notnull),
        defaultValue: m?.default_value ?? col.dflt_value ?? '',
        validationRule: m?.validation_rule ?? '',
        description: m?.description ?? '',
        isPrimary: Boolean(m?.is_primary ?? col.pk),
        indexed: (m?.indexed && m.indexed !== 'No' ? m.indexed : null) || indexes.get(col.name) || 'No'
      };
    });
  }

  dropTable(tableName) {
    this._ensureOpen();
    this.db.exec(`DROP TABLE IF EXISTS ${this._quoteIdent(tableName)};`);
    this.db.prepare(`DELETE FROM _oa_field_meta WHERE table_name = ?`).run(tableName);
  }

  renameTable(oldName, newName) {
    this._ensureOpen();
    this.db.exec(`ALTER TABLE ${this._quoteIdent(oldName)} RENAME TO ${this._quoteIdent(newName)};`);
    this.db.prepare(`UPDATE _oa_field_meta SET table_name = ? WHERE table_name = ?`).run(newName, oldName);
  }

  getRows(tableName, limit = 500) {
    this._ensureOpen();
    const rows = this._readAll(`SELECT rowid AS _rowid_, * FROM ${this._quoteIdent(tableName)} LIMIT ?`, limit);
    return rows;
  }

  getReportPage(tableName, limit = 100, offset = 0, sortBy = '') {
    this._ensureOpen();
    const quotedTable = this._quoteIdent(tableName);
    const schema = this.getTableSchema(tableName);
    const sort = sortBy && schema.some((field) => field.name === sortBy)
      ? ` ORDER BY ${this._quoteIdent(sortBy)} COLLATE NOCASE`
      : ' ORDER BY rowid';
    const safeLimit = Math.max(1, Math.min(250, Number(limit) || 100));
    const safeOffset = Math.max(0, Number(offset) || 0);
    const total = Number(this.db.prepare(`SELECT COUNT(*) AS total FROM ${quotedTable}`).get().total);
    const rows = this._readAll(`SELECT rowid AS _rowid_, * FROM ${quotedTable}${sort} LIMIT ? OFFSET ?`, safeLimit, safeOffset);
    return { rows, total, limit: safeLimit, offset: safeOffset };
  }

  getDatasheetPage(tableName, limit = 200, offset = 0, sortBy = '', sortAsc = true, filter = '') {
    this._ensureOpen();
    const quotedTable = this._quoteIdent(tableName);
    const schema = this.getTableSchema(tableName);
    const safeLimit = Math.max(1, Math.min(500, Number(limit) || 200));
    const safeOffset = Math.max(0, Math.trunc(Number(offset) || 0));
    const needle = String(filter ?? '').trim().toLocaleLowerCase();
    const predicate = needle
      ? schema.map((field) => `instr(lower(coalesce(CAST(${this._quoteIdent(field.name)} AS TEXT), '')), ?) > 0`).join(' OR ')
      : '';
    const whereSql = predicate ? ` WHERE (${predicate})` : '';
    const filterParams = needle ? schema.map(() => needle) : [];
    const total = Number(this.db.prepare(`SELECT COUNT(*) AS total FROM ${quotedTable}${whereSql}`).get(...filterParams).total);
    const sortField = schema.find((field) => field.name === sortBy);
    const primaryField = schema.find((field) => field.isPrimary);
    const sortSql = sortField
      ? ` ORDER BY ${this._quoteIdent(sortField.name)} COLLATE NOCASE ${sortAsc ? 'ASC' : 'DESC'}, rowid ASC`
      : primaryField
        ? ` ORDER BY ${this._quoteIdent(primaryField.name)} ASC, rowid ASC`
        : ' ORDER BY rowid ASC';
    const rows = this._readAll(`SELECT rowid AS _rowid_, * FROM ${quotedTable}${whereSql}${sortSql} LIMIT ? OFFSET ?`, ...filterParams, safeLimit, safeOffset);
    return { rows, total, limit: safeLimit, offset: safeOffset, sortBy: sortField?.name || '', sortAsc: Boolean(sortAsc), filter: needle };
  }

  insertRow(tableName, row) {
    this._ensureOpen();
    const schema = this.getTableSchema(tableName);
    assertAccessFieldRulesSync(schema, row, ({ sql, params }) => Boolean(this.db.prepare(`SELECT CASE WHEN (${sql}) THEN 1 ELSE 0 END AS valid`).get(...params).valid));
    const keys = Object.keys(row).filter((k) => k !== '_rowid_');
    if (keys.length === 0) {
      const res = this.db.prepare(`INSERT INTO ${this._quoteIdent(tableName)} DEFAULT VALUES`).run();
      return { lastInsertRowid: Number(res.lastInsertRowid) };
    }
    const cols = keys.map((k) => this._quoteIdent(k)).join(', ');
    const placeholders = keys.map(() => '?').join(', ');
    const vals = keys.map((k) => row[k]);
    const res = this.db.prepare(`INSERT INTO ${this._quoteIdent(tableName)} (${cols}) VALUES (${placeholders})`).run(...vals);
    return { lastInsertRowid: Number(res.lastInsertRowid) };
  }

  getRecordIndex(tableName, fieldName, value) {
    this._ensureOpen();
    const primary = this.getTableSchema(tableName).find((field) => field.isPrimary);
    if (!primary || primary.name !== fieldName) return null;
    const result = this.db.prepare(`SELECT COUNT(*) AS recordIndex FROM ${this._quoteIdent(tableName)} WHERE ${this._quoteIdent(fieldName)} < ?`).get(value);
    return Number(result?.recordIndex ?? 0);
  }

  updateRow(tableName, rowid, patch) {
    this._ensureOpen();
    const schema = this.getTableSchema(tableName);
    const keys = Object.keys(patch).filter((k) => k !== '_rowid_');
    if (keys.length === 0) return { changes: 0 };
    const current = this.db.prepare(`SELECT * FROM ${this._quoteIdent(tableName)} WHERE rowid = ?`).get(rowid) || {};
    assertAccessFieldRulesSync(schema, { ...current, ...patch }, ({ sql, params }) => Boolean(this.db.prepare(`SELECT CASE WHEN (${sql}) THEN 1 ELSE 0 END AS valid`).get(...params).valid), keys);
    const sets = keys.map((k) => `${this._quoteIdent(k)} = ?`).join(', ');
    const vals = [...keys.map((k) => patch[k]), rowid];
    const res = this.db.prepare(`UPDATE ${this._quoteIdent(tableName)} SET ${sets} WHERE rowid = ?`).run(...vals);
    return { changes: res.changes };
  }

  deleteRow(tableName, rowid) {
    this._ensureOpen();
    const res = this.db.prepare(`DELETE FROM ${this._quoteIdent(tableName)} WHERE rowid = ?`).run(rowid);
    return { changes: res.changes };
  }

  runSql(sql, params = []) {
    this._ensureOpen();
    const trimmed = sql.trim();
    const isRead = /^(SELECT|PRAGMA|WITH|EXPLAIN)\b/i.test(trimmed);
    if (isRead) {
      const rows = [];
      const statement = this.db.prepare(trimmed);
      statement.setReadBigInts(true);
      const iterator = statement.iterate(...params);
      let truncated = false;
      for (const row of iterator) {
        if (rows.length === 250) { truncated = true; break; }
        rows.push(this._normalizeReadRow(row));
      }
      const columns = rows.length > 0 ? Object.keys(rows[0]) : [];
      return { kind: 'rows', columns, rows, truncated };
    }
    const res = this.db.prepare(trimmed).run(...params);
    return { kind: 'exec', changes: res.changes, lastInsertRowid: Number(res.lastInsertRowid || 0) };
  }

  saveObject(kind, name, definition, groupName = 'Default') {
    this._ensureOpen();
    const now = new Date().toISOString();
    this.db.prepare(`
      INSERT INTO _oa_objects (kind, name, definition, group_name, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?)
      ON CONFLICT(kind, name) DO UPDATE SET definition = excluded.definition, group_name = excluded.group_name, updated_at = excluded.updated_at
    `).run(kind, name, JSON.stringify(definition), groupName, now, now);
    return { kind, name, groupName, updatedAt: now };
  }

  listObjects() {
    this._ensureOpen();
    return this.db
      .prepare(`SELECT kind, name, definition, group_name, created_at, updated_at FROM _oa_objects ORDER BY kind, name`)
      .all()
      .map((r) => ({ ...r, definition: JSON.parse(r.definition) }));
  }

  deleteObject(kind, name) {
    this._ensureOpen();
    this.db.prepare(`DELETE FROM _oa_objects WHERE kind = ? AND name = ?`).run(kind, name);
  }

  addRelationship(fromTable, fromField, toTable, toField, enforceRi = true) {
    this._ensureOpen();
    this.db.prepare(`
      INSERT INTO _oa_relationships (from_table, from_field, to_table, to_field, enforce_ri)
      VALUES (?, ?, ?, ?, ?)
    `).run(fromTable, fromField, toTable, toField, enforceRi ? 1 : 0);
    return this.listRelationships();
  }

  listRelationships() {
    this._ensureOpen();
    return this.db.prepare(`SELECT * FROM _oa_relationships ORDER BY id`).all();
  }

  deleteRelationship(id) {
    this._ensureOpen();
    this.db.prepare(`DELETE FROM _oa_relationships WHERE id = ?`).run(id);
    return this.listRelationships();
  }

  compactAndRepair() {
    this._ensureOpen();
    this.db.exec('VACUUM;');
    const check = this.db.prepare('PRAGMA integrity_check;').get();
    return { ok: check.integrity_check === 'ok', detail: check.integrity_check };
  }

  async backupDatabase(destPath) {
    this._ensureOpen();
    fs.mkdirSync(path.dirname(destPath), { recursive: true });
    await sqliteBackup(this.db, destPath);
    return { backupPath: destPath, sizeBytes: fs.statSync(destPath).size };
  }

  exportCsv(tableName) {
    this._ensureOpen();
    const rows = this._readAll(`SELECT * FROM ${this._quoteIdent(tableName)}`);
    const cols = rows.length ? Object.keys(rows[0]) : this.getTableSchema(tableName).map((field) => field.name);
    return serializeCsv(cols, rows);
  }

  importCsv(tableName, csvText) {
    this._ensureOpen();
    const [headerRow, ...dataRows] = parseCsv(csvText);
    if (!headerRow?.length || !dataRows.length) throw new Error('CSV must include column headers and at least one record.');
    const sourceHeaders = headerRow.map((header, index) => String(header).trim() || `Field${index + 1}`);
    const headers = uniqueFieldNames(sourceHeaders);
    for (const [index, values] of dataRows.entries()) {
      if (values.length !== sourceHeaders.length) throw new Error(`CSV record ${index + 2} has ${values.length} values; expected ${sourceHeaders.length}.`);
    }
    const exists = this.listTables().some((name) => name.toLowerCase() === tableName.toLowerCase());
    const schema = exists ? this.getTableSchema(tableName) : [];
    const targetColumns = exists ? headers.map((header, index) => {
      const match = schema.find((field) => field.name.toLowerCase() === header.toLowerCase() || field.name.toLowerCase() === sourceHeaders[index].toLowerCase());
      if (!match) throw new Error(`CSV column “${sourceHeaders[index]}” does not match a field in table “${tableName}”.`);
      return match.name;
    }) : headers;
    this.db.exec('BEGIN IMMEDIATE');
    try {
      if (!exists) this.createTable(tableName, headers.map((name) => ({ name, accessType: 'Short Text' })));
      const insert = this.db.prepare(`INSERT INTO ${this._quoteIdent(tableName)} (${targetColumns.map((name) => this._quoteIdent(name)).join(', ')}) VALUES (${targetColumns.map(() => '?').join(', ')})`);
      for (const values of dataRows) insert.run(...values);
      this.db.exec('COMMIT');
      return { tableName, inserted: dataRows.length };
    } catch (error) {
      try { this.db.exec('ROLLBACK'); } catch {}
      throw error;
    }
  }

  exportJson(tableName) {
    this._ensureOpen();
    const rows = this._readAll(`SELECT * FROM ${this._quoteIdent(tableName)}`);
    return JSON.stringify(rows, null, 2);
  }

  importJson(tableName, jsonText) {
    this._ensureOpen();
    const { records, columns, sourceToColumn } = parseJsonRecords(jsonText);
    const exists = this.listTables().some((name) => name.toLowerCase() === tableName.toLowerCase());
    const schema = exists ? this.getTableSchema(tableName) : [];
    const targetColumns = exists ? columns.map((column, index) => {
      const sourceName = [...sourceToColumn.entries()].find(([, name]) => name === column)?.[0];
      const match = schema.find((field) => field.name.toLowerCase() === column.toLowerCase() || field.name.toLowerCase() === sourceName?.toLowerCase());
      if (!match) throw new Error(`JSON property “${sourceName || column}” does not match a field in table “${tableName}”.`);
      return match.name;
    }) : columns;
    this.db.exec('BEGIN IMMEDIATE');
    try {
      if (!exists) this.createTable(tableName, columns.map((name) => ({ name, accessType: 'Short Text' })));
      const insert = this.db.prepare(`INSERT INTO ${this._quoteIdent(tableName)} (${targetColumns.map((name) => this._quoteIdent(name)).join(', ')}) VALUES (${targetColumns.map(() => '?').join(', ')})`);
      for (const record of records) {
        insert.run(...[...sourceToColumn.entries()].map(([source, column]) => {
          const value = record[source];
          return value === undefined || value === null ? null : typeof value === 'object' ? JSON.stringify(value) : value;
        }));
      }
      this.db.exec('COMMIT');
      return { tableName, inserted: records.length };
    } catch (error) {
      try { this.db.exec('ROLLBACK'); } catch {}
      throw error;
    }
  }

  exportExcel(tableName) {
    this._ensureOpen();
    const rows = this._readAll(`SELECT * FROM ${this._quoteIdent(tableName)}`);
    const ws = XLSX.utils.json_to_sheet(rows);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, tableName.slice(0, 31));
    return XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' });
  }

  importExcel(tableName, buffer) {
    this._ensureOpen();
    const wb = XLSX.read(buffer, { type: 'buffer' });
    const firstSheet = wb.SheetNames[0];
    if (!firstSheet) throw new Error('Excel workbook has no sheets.');
    const data = XLSX.utils.sheet_to_json(wb.Sheets[firstSheet]);
    if (!Array.isArray(data) || data.length === 0) throw new Error('Excel sheet is empty.');
    const headers = Object.keys(data[0]);
    if (!this.listTables().includes(tableName)) {
      this.createTable(
        tableName,
        headers.map((h) => ({ name: h, accessType: 'Short Text' }))
      );
    }
    let inserted = 0;
    for (const item of data) {
      const row = {};
      for (const h of headers) row[h] = item[h] ?? '';
      this.insertRow(tableName, row);
      inserted++;
    }
    return { tableName, inserted };
  }

  importAccessDatabase(payload) {
    this._ensureOpen();
    if (!payload || !Array.isArray(payload.tables)) throw new Error('The Access import file is invalid.');
    const existing = new Set(this.listTables().map((name) => name.toLowerCase()));
    const cleanName = (value, fallback) => {
      const cleaned = String(value || '').normalize('NFKD').replace(/[^A-Za-z0-9_ ]/g, '_').trim();
      return (cleaned || fallback).slice(0, 60);
    };
    const uniqueName = (value, used) => {
      const base = cleanName(value, 'Imported');
      let name = base;
      let suffix = 2;
      while (used.has(name.toLowerCase())) name = `${base.slice(0, 55)}_${suffix++}`;
      used.add(name.toLowerCase());
      return name;
    };
    const typeFor = (adoType) => {
      const type = Number(adoType);
      if (type === 11) return 'Yes/No';
      if (type === 7 || type === 133 || type === 134 || type === 135) return 'Date/Time';
      if (type === 6 || type === 14 || type === 131) return 'Currency';
      if ([2, 3, 16, 17, 20, 21].includes(type)) return 'Large Number';
      if ([4, 5, 131, 139].includes(type)) return 'Number';
      if ([128, 129, 204, 205].includes(type)) return 'Long Text';
      if ([201, 202, 203, 130].includes(type)) return 'Long Text';
      return 'Short Text';
    };
    const usedTables = new Set(existing);
    const plans = payload.tables.map((source) => {
      const unsupportedColumn = (source.columns || []).find((column) => [9, 11, 17, 101, 102, 103, 104, 105, 106, 107, 108, 109].includes(Number(column.daoType)));
      if (unsupportedColumn) return { sourceName: source.name, skippedReason: `Field “${unsupportedColumn.name}” uses an Access binary or complex type (DAO ${unsupportedColumn.daoType}) that this importer cannot preserve safely.` };
      const tableName = uniqueName(source.name, usedTables);
      const usedColumns = new Set();
      const columns = (source.columns || []).map((column, index) => ({
        name: uniqueName(column.name, usedColumns),
        accessType: column.isAutoNumber ? 'AutoNumber' : typeFor(column.adoType),
        fieldSize: Number(column.size) > 0 && Number(column.size) < 32768 ? Number(column.size) : null,
        isPrimary: Boolean(column.isPrimary),
        required: Boolean(column.required),
        defaultValue: column.defaultValue || '',
        validationRule: column.validationRule || '',
        sourceName: column.name,
        index
      }));
      if (columns.length === 0) return { sourceName: source.name, skippedReason: 'The table has no importable fields.' };
      return { sourceName: source.name, tableName, columns, rows: source.rows || [] };
    }).filter(Boolean);
    const skippedTables = plans.filter((plan) => plan.skippedReason).map(({ sourceName, skippedReason }) => ({ sourceName, reason: skippedReason }));
    const usablePlans = plans.filter((plan) => !plan.skippedReason);
    const importedTableNames = new Map(usablePlans.map((plan) => [String(plan.sourceName).toLocaleLowerCase('en-US'), plan.tableName]));
    const importedFieldNames = new Map(usablePlans.map((plan) => [String(plan.sourceName).toLocaleLowerCase('en-US'), new Map(plan.columns.map((column) => [String(column.sourceName).toLocaleLowerCase('en-US'), column.name]))]));

    const existingQueries = new Set(this.listObjects().filter((object) => object.kind === 'query').map((object) => object.name.toLowerCase()));
    const queries = [];
    const relationships = [];
    const skippedRelationships = [];
    const relationshipWarnings = [];
    this.db.exec('BEGIN IMMEDIATE');
    try {
      let inserted = 0;
      for (const plan of usablePlans) {
        this.createTable(plan.tableName, plan.columns.map(({ name, accessType, fieldSize, isPrimary, required, defaultValue, validationRule }) => ({ name, accessType, fieldSize, isPrimary, required, defaultValue, validationRule })));
        const insert = this.db.prepare(`INSERT INTO ${this._quoteIdent(plan.tableName)} (${plan.columns.map((column) => this._quoteIdent(column.name)).join(', ')}) VALUES (${plan.columns.map(() => '?').join(', ')})`);
        for (const values of plan.rows) {
          insert.run(...plan.columns.map((column) => values[column.index] ?? null));
          inserted++;
        }
      }
      for (const source of payload.queries || []) {
        if (!source?.sql || !String(source.sql).trim()) continue;
        const name = uniqueName(source.name, existingQueries);
        this.saveObject('query', name, {
          sql: String(source.sql),
          source: 'Imported from Microsoft Access',
          accessQueryType: Number(source.queryType) || 0,
          originalName: String(source.name || name)
        }, 'Imported');
        queries.push({ sourceName: source.name, name, queryType: Number(source.queryType) || 0 });
      }
      for (const relation of payload.relationships || []) {
        const childName = String(relation.fromTable || '');
        const parentName = String(relation.toTable || '');
        const childTable = importedTableNames.get(childName.toLocaleLowerCase('en-US'));
        const parentTable = importedTableNames.get(parentName.toLocaleLowerCase('en-US'));
        const childFields = Array.isArray(relation.fromFields) ? relation.fromFields : [relation.fromField].filter(Boolean);
        const parentFields = Array.isArray(relation.toFields) ? relation.toFields : [relation.toField].filter(Boolean);
        if (!childTable || !parentTable) { skippedRelationships.push({ sourceName: relation.name, reason: 'One or both related tables were not imported (for example, a linked or system table).' }); continue; }
        if (childFields.length !== 1 || parentFields.length !== 1) { skippedRelationships.push({ sourceName: relation.name, reason: 'Composite relationships are retained in the import summary but cannot yet be recreated by this importer.' }); continue; }
        const childField = importedFieldNames.get(childName.toLocaleLowerCase('en-US'))?.get(String(childFields[0]).toLocaleLowerCase('en-US'));
        const parentField = importedFieldNames.get(parentName.toLocaleLowerCase('en-US'))?.get(String(parentFields[0]).toLocaleLowerCase('en-US'));
        if (!childField || !parentField) { skippedRelationships.push({ sourceName: relation.name, reason: 'A related field was not found after imported field names were normalized.' }); continue; }
        // SQLite stores the imported join definition as OpenAccess metadata; this
        // engine does not retrofit native constraints onto existing tables.
        this.addRelationship(childTable, childField, parentTable, parentField, false);
        relationships.push({ sourceName: relation.name, fromTable: childTable, fromField: childField, toTable: parentTable, toField: parentField, enforceRi: false, native: false });
        if (relation.enforceRi) relationshipWarnings.push(`Relationship “${relation.name || `${childName} → ${parentName}`}” was imported for query joins, but SQLite referential integrity was not enabled.`);
        if (relation.cascadeUpdates || relation.cascadeDeletes) relationshipWarnings.push(`Cascade actions on “${relation.name || `${childName} → ${parentName}`}” were not preserved in the SQLite metadata copy.`);
      }
      this.db.exec('COMMIT');
      return { provider: payload.provider || 'Microsoft Access Database Engine', tables: usablePlans.map(({ sourceName, tableName, rows }) => ({ sourceName, tableName, rows: rows.length })), queries, relationships, skippedTables, skippedRelationships, warnings: [...(payload.warnings || []), ...relationshipWarnings], inserted };
    } catch (error) {
      this.db.exec('ROLLBACK');
      throw error;
    }
  }
}
