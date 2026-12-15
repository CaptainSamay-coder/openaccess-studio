package studio.openaccess;

import com.google.gson.Gson;
import com.google.gson.GsonBuilder;
import com.google.gson.JsonObject;
import com.google.gson.JsonParser;
import io.github.spannm.jackcess.Relationship;
import io.github.spannm.jackcess.query.Query;
import net.ucanaccess.jdbc.UcanaccessConnection;
import java.io.BufferedReader;
import java.io.InputStreamReader;
import java.io.OutputStreamWriter;
import java.io.PrintWriter;
import java.nio.charset.StandardCharsets;
import java.sql.Connection;
import java.sql.DatabaseMetaData;
import java.sql.DriverManager;
import java.sql.PreparedStatement;
import java.sql.ResultSet;
import java.sql.ResultSetMetaData;
import java.sql.Statement;
import java.time.temporal.TemporalAccessor;
import java.util.ArrayList;
import java.util.Base64;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;

/** Line-oriented JDBC bridge. Each request and response is one JSON object. */
public final class AccessDbServer {
  private static final Gson JSON = new GsonBuilder().serializeNulls().create();
  private static final int QUERY_PREVIEW_LIMIT = 250;
  private Connection connection;

  public static void main(String[] args) throws Exception {
    AccessDbServer server = new AccessDbServer();
    try (BufferedReader input = new BufferedReader(new InputStreamReader(System.in, StandardCharsets.UTF_8));
         PrintWriter output = new PrintWriter(new OutputStreamWriter(System.out, StandardCharsets.UTF_8), true)) {
      String line;
      while ((line = input.readLine()) != null) {
        try {
          JsonObject request = JsonParser.parseString(line).getAsJsonObject();
          Object result = server.handle(request);
          output.println(JSON.toJson(Map.of("ok", true, "result", result == null ? Map.of() : result)));
        } catch (Throwable error) {
          output.println(JSON.toJson(Map.of("ok", false, "error", error.getMessage() == null ? error.toString() : error.getMessage())));
        }
      }
    } finally {
      try { server.close(); }
      finally { System.exit(0); }
    }
  }

  private Object handle(JsonObject request) throws Exception {
    String op = request.get("op").getAsString();
    if (op.equals("create") || op.equals("open")) {
      close();
      String path = request.get("path").getAsString().replace('\\', '/');
      String url = "jdbc:ucanaccess://" + path;
      if (op.equals("create")) url += ";newDatabaseVersion=V2010";
      connection = DriverManager.getConnection(url);
      return Map.of("opened", true);
    }
    if (op.equals("close")) { close(); return Map.of("closed", true); }
    if (connection == null || connection.isClosed()) throw new IllegalStateException("No Access database is open.");
    if (op.equals("tables")) return tables();
    if (op.equals("schema")) return schema(request.get("table").getAsString());
    if (op.equals("relationships")) return relationships();
    if (op.equals("nativeQueries")) return nativeQueries();
    if (op.equals("page")) return page(request);
    if (op.equals("insertRow")) return insertRow(request);
    if (op.equals("insertBatch")) return insertBatch(request);
    if (op.equals("recordIndex")) return recordIndex(request);
    if (op.equals("mutateKeylessRow")) return mutateKeylessRow(request);
    if (op.equals("sql")) return runSql(request.get("sql").getAsString(), request.has("params") ? JSON.fromJson(request.get("params"), List.class) : List.of());
    throw new IllegalArgumentException("Unknown Access database operation: " + op);
  }

  private List<String> tables() throws Exception {
    List<String> names = new ArrayList<>();
    DatabaseMetaData meta = connection.getMetaData();
    try (ResultSet rows = meta.getTables(null, null, "%", new String[] {"TABLE"})) {
      while (rows.next()) {
        String name = rows.getString("TABLE_NAME");
        if (name != null && !name.startsWith("MSys") && !name.startsWith("USys")) names.add(name);
      }
    }
    names.sort(String.CASE_INSENSITIVE_ORDER);
    return names;
  }

  private List<Map<String, Object>> schema(String table) throws Exception {
    DatabaseMetaData meta = connection.getMetaData();
    Map<String, Boolean> primary = new LinkedHashMap<>();
    try (ResultSet rows = meta.getPrimaryKeys(null, null, table)) { while (rows.next()) primary.put(rows.getString("COLUMN_NAME"), true); }
    Map<String, String> indexes = new LinkedHashMap<>();
    try (ResultSet rows = meta.getIndexInfo(null, null, table, false, false)) {
      while (rows.next()) {
        String column = rows.getString("COLUMN_NAME");
        if (column == null || rows.getShort("TYPE") == DatabaseMetaData.tableIndexStatistic) continue;
        String value = rows.getBoolean("NON_UNIQUE") ? "Yes (Duplicates OK)" : "Yes (No Duplicates)";
        indexes.merge(column, value, (oldValue, newValue) -> oldValue.equals("Yes (No Duplicates)") || newValue.equals("Yes (No Duplicates)") ? "Yes (No Duplicates)" : "Yes (Duplicates OK)");
      }
    }
    List<Map<String, Object>> fields = new ArrayList<>();
    try (ResultSet rows = meta.getColumns(null, null, table, "%")) {
      while (rows.next()) {
        Map<String, Object> field = new LinkedHashMap<>();
        String name = rows.getString("COLUMN_NAME");
        field.put("name", name);
        field.put("sqlType", rows.getString("TYPE_NAME"));
        field.put("accessType", accessType(rows.getInt("DATA_TYPE"), rows.getString("TYPE_NAME")));
        field.put("fieldSize", rows.getInt("COLUMN_SIZE"));
        field.put("required", rows.getInt("NULLABLE") == DatabaseMetaData.columnNoNulls);
        field.put("defaultValue", rows.getString("COLUMN_DEF") == null ? "" : rows.getString("COLUMN_DEF"));
        field.put("validationRule", ""); field.put("description", "");
        field.put("isPrimary", primary.containsKey(name));
        field.put("indexed", indexes.getOrDefault(name, "No"));
        fields.add(field);
      }
    }
    return fields;
  }

  /** Reads Access's persisted relationship objects, including links without RI enforcement. */
  private List<Map<String, Object>> relationships() throws Exception {
    if (!(connection instanceof UcanaccessConnection)) throw new IllegalStateException("The active Access driver does not expose native relationship metadata.");
    List<Map<String, Object>> values = new ArrayList<>();
    for (Relationship relationship : ((UcanaccessConnection) connection).getDbIO().getRelationships()) {
      Map<String, Object> row = new LinkedHashMap<>();
      // Jackcess stores the primary/parent table as from and the related/child table as to.
      row.put("name", relationship.getName() == null ? "" : relationship.getName());
      row.put("from_table", relationship.getToTable().getName());
      row.put("from_fields", relationship.getToColumns().stream().map(column -> column.getName()).toArray(String[]::new));
      row.put("to_table", relationship.getFromTable().getName());
      row.put("to_fields", relationship.getFromColumns().stream().map(column -> column.getName()).toArray(String[]::new));
      row.put("enforce_ri", relationship.hasReferentialIntegrity());
      row.put("cascade_updates", relationship.cascadeUpdates());
      row.put("cascade_deletes", relationship.cascadeDeletes());
      row.put("cascade_null_on_delete", relationship.cascadeNullOnDelete());
      row.put("one_to_one", relationship.isOneToOne());
      row.put("source", "access");
      values.add(row);
    }
    return values;
  }

  /** Reads saved Access QueryDefs through Jackcess without converting or editing them. */
  private List<Map<String, Object>> nativeQueries() throws Exception {
    if (!(connection instanceof UcanaccessConnection)) return List.of();
    List<Map<String, Object>> values = new ArrayList<>();
    for (Query query : ((UcanaccessConnection) connection).getDbIO().getQueries()) {
      String name = query.getName();
      if (query.isHidden() || name == null || name.startsWith("~") || name.regionMatches(true, 0, "MSys", 0, 4)) continue;
      Map<String, Object> row = new LinkedHashMap<>();
      row.put("name", name);
      row.put("sql", query.toSQLString());
      row.put("queryType", query.getType().name());
      row.put("objectId", query.getObjectId());
      values.add(row);
    }
    return values;
  }

  private String accessType(int type, String name) {
    if (name != null && name.toUpperCase().contains("COUNTER")) return "AutoNumber";
    if (name != null && name.equalsIgnoreCase("BIGINT")) return "Large Number";
    if (name != null && name.equalsIgnoreCase("CURRENCY")) return "Currency";
    switch (type) {
      case java.sql.Types.BOOLEAN: case java.sql.Types.BIT: return "Yes/No";
      case java.sql.Types.DATE: case java.sql.Types.TIMESTAMP: return "Date/Time";
      case java.sql.Types.TINYINT: case java.sql.Types.SMALLINT: case java.sql.Types.INTEGER: return "Number";
      case java.sql.Types.BIGINT: return "Large Number";
      case java.sql.Types.DECIMAL: case java.sql.Types.NUMERIC: return "Currency";
      case java.sql.Types.DOUBLE: case java.sql.Types.FLOAT: case java.sql.Types.REAL: return "Number";
      case java.sql.Types.CLOB: case java.sql.Types.LONGVARCHAR: return "Long Text";
      default: return "Short Text";
    }
  }

  private Object runSql(String sql, List<Object> params) throws Exception {
    try (PreparedStatement statement = connection.prepareStatement(sql)) {
      for (int i = 0; i < params.size(); i++) statement.setObject(i + 1, params.get(i));
      boolean hasRows = statement.execute();
      if (!hasRows) return Map.of("kind", "exec", "changes", statement.getUpdateCount());
      try (ResultSet result = statement.getResultSet()) {
        ResultSetMetaData meta = result.getMetaData();
        List<String> columns = new ArrayList<>();
        for (int i = 1; i <= meta.getColumnCount(); i++) columns.add(meta.getColumnLabel(i));
        List<Map<String, Object>> values = new ArrayList<>();
        while (values.size() <= QUERY_PREVIEW_LIMIT && result.next()) {
          Map<String, Object> row = new LinkedHashMap<>();
          for (int i = 1; i <= meta.getColumnCount(); i++) {
            Object value = jsonValue(result, meta, i);
            row.put(columns.get(i - 1), value);
          }
          values.add(row);
        }
        boolean truncated = values.size() > QUERY_PREVIEW_LIMIT;
        if (truncated) values.remove(values.size() - 1);
        return Map.of("kind", "rows", "columns", columns, "rows", values, "truncated", truncated);
      }
    }
  }

  private Object page(JsonObject request) throws Exception {
    String sql = request.get("sql").getAsString();
    List<Object> params = request.has("params") ? JSON.fromJson(request.get("params"), List.class) : List.of();
    int offset = Math.max(0, request.get("offset").getAsInt());
    int limit = Math.min(1000, Math.max(1, request.get("limit").getAsInt()));
    try (PreparedStatement statement = connection.prepareStatement(sql, ResultSet.TYPE_SCROLL_INSENSITIVE, ResultSet.CONCUR_READ_ONLY)) {
      for (int i = 0; i < params.size(); i++) statement.setObject(i + 1, params.get(i));
      try (ResultSet result = statement.executeQuery()) {
        ResultSetMetaData meta = result.getMetaData();
        List<String> columns = new ArrayList<>();
        for (int i = 1; i <= meta.getColumnCount(); i++) columns.add(meta.getColumnLabel(i));
        int total = 0;
        try { result.last(); total = result.getRow(); result.beforeFirst(); }
        catch (Exception unsupportedScroll) { while (result.next()) total++; result.beforeFirst(); }
        if (offset > 0) result.absolute(offset);
        List<Map<String, Object>> values = new ArrayList<>();
        while (values.size() < limit && result.next()) {
          Map<String, Object> row = new LinkedHashMap<>();
          for (int i = 1; i <= meta.getColumnCount(); i++) {
            Object value = jsonValue(result, meta, i);
            row.put(columns.get(i - 1), value);
          }
          values.add(row);
        }
        return Map.of("kind", "rows", "columns", columns, "rows", values, "total", total);
      }
    }
  }

  private Object jsonValue(ResultSet result, ResultSetMetaData meta, int column) throws Exception {
    if (meta.getColumnType(column) == java.sql.Types.BIGINT) {
      String exact = result.getString(column);
      if (result.wasNull()) return null;
      java.math.BigInteger integer = new java.math.BigInteger(exact);
      java.math.BigInteger maxSafe = java.math.BigInteger.valueOf(9007199254740991L);
      if (integer.abs().compareTo(maxSafe) <= 0) return integer.longValue();
      return exact;
    }
    Object value = result.getObject(column);
    if (value instanceof byte[]) return Base64.getEncoder().encodeToString((byte[]) value);
    if (value instanceof java.sql.Timestamp || value instanceof java.sql.Date) return value.toString();
    return value;
  }

  private Object insertBatch(JsonObject request) throws Exception {
    String table = quoteIdentifier(request.get("table").getAsString());
    List<String> columns = JSON.fromJson(request.get("columns"), List.class);
    List<List<Object>> rows = JSON.fromJson(request.get("rows"), List.class);
    if (columns == null || columns.isEmpty() || rows == null) throw new IllegalArgumentException("A batch import needs column names and records.");
    StringBuilder sql = new StringBuilder("INSERT INTO ").append(table).append(" (");
    for (int i = 0; i < columns.size(); i++) {
      if (i > 0) sql.append(',');
      sql.append(quoteIdentifier(columns.get(i)));
    }
    sql.append(") VALUES (");
    for (int i = 0; i < columns.size(); i++) { if (i > 0) sql.append(','); sql.append('?'); }
    sql.append(')');
    boolean autoCommit = connection.getAutoCommit();
    try {
      connection.setAutoCommit(false);
      try (PreparedStatement statement = connection.prepareStatement(sql.toString())) {
        for (List<Object> row : rows) {
          if (row.size() != columns.size()) throw new IllegalArgumentException("A record has a different number of values than the imported columns.");
          for (int i = 0; i < row.size(); i++) statement.setObject(i + 1, row.get(i));
          statement.addBatch();
        }
        int[] changes = statement.executeBatch();
        connection.commit();
        return Map.of("inserted", changes.length);
      }
    } catch (Exception error) {
      connection.rollback();
      throw error;
    } finally {
      connection.setAutoCommit(autoCommit);
    }
  }

  private Object insertRow(JsonObject request) throws Exception {
    String table = quoteIdentifier(request.get("table").getAsString());
    List<String> columns = request.has("columns") ? JSON.fromJson(request.get("columns"), List.class) : List.of();
    List<Object> values = request.has("values") ? JSON.fromJson(request.get("values"), List.class) : List.of();
    if (columns == null || values == null || columns.size() != values.size()) throw new IllegalArgumentException("The record fields and values do not match.");
    StringBuilder sql = new StringBuilder("INSERT INTO ").append(table);
    if (columns.isEmpty()) sql.append(" DEFAULT VALUES");
    else {
      sql.append(" (");
      for (int i = 0; i < columns.size(); i++) { if (i > 0) sql.append(','); sql.append(quoteIdentifier(columns.get(i))); }
      sql.append(") VALUES (");
      for (int i = 0; i < columns.size(); i++) { if (i > 0) sql.append(','); sql.append('?'); }
      sql.append(')');
    }
    Object generatedKey = null;
    PreparedStatement insert;
    try { insert = connection.prepareStatement(sql.toString(), Statement.RETURN_GENERATED_KEYS); }
    catch (java.sql.SQLFeatureNotSupportedException unsupported) { insert = connection.prepareStatement(sql.toString()); }
    try (PreparedStatement statement = insert) {
      for (int i = 0; i < values.size(); i++) statement.setObject(i + 1, values.get(i));
      statement.executeUpdate();
      try (ResultSet keys = statement.getGeneratedKeys()) { if (keys != null && keys.next()) generatedKey = keys.getObject(1); }
      catch (java.sql.SQLException ignored) { /* Insert already succeeded; use an explicitly supplied key if present. */ }
    }
    if (request.has("primaryValue") && !request.get("primaryValue").isJsonNull()) generatedKey = JSON.fromJson(request.get("primaryValue"), Object.class);
    Map<String, Object> result = new LinkedHashMap<>();
    result.put("lastInsertRowid", generatedKey);
    return result;
  }

  private Object recordIndex(JsonObject request) throws Exception {
    String tableName = request.get("table").getAsString();
    String fieldName = request.get("field").getAsString();
    String table = quoteIdentifier(tableName);
    String field = quoteIdentifier(fieldName);
    Object value = JSON.fromJson(request.get("value"), Object.class);
    try (PreparedStatement statement = connection.prepareStatement("SELECT COUNT(*) FROM " + table + " WHERE " + field + " < ?")) {
      statement.setObject(1, value);
      try (ResultSet result = statement.executeQuery()) { result.next(); return result.getLong(1); }
    }
  }

  /** Update or delete a keyless row only when its complete original value snapshot identifies exactly one row. */
  private Object mutateKeylessRow(JsonObject request) throws Exception {
    String table = quoteIdentifier(request.get("table").getAsString());
    String action = request.get("action").getAsString();
    if (!action.equals("update") && !action.equals("delete")) throw new IllegalArgumentException("Unsupported keyless-row operation.");
    JsonObject original = request.getAsJsonObject("originalRow");
    if (original == null) throw new IllegalArgumentException("The original row snapshot is missing. Reload the row and try again.");

    DatabaseMetaData meta = connection.getMetaData();
    List<String> predicates = new ArrayList<>();
    List<Object> values = new ArrayList<>();
    try (ResultSet columns = meta.getColumns(null, null, request.get("table").getAsString(), "%")) {
      while (columns.next()) {
        String column = columns.getString("COLUMN_NAME");
        if (!original.has(column) || column.equalsIgnoreCase("_rowid_")) continue;
        int type = columns.getInt("DATA_TYPE");
        String typeName = columns.getString("TYPE_NAME");
        boolean binary = type == java.sql.Types.BINARY || type == java.sql.Types.VARBINARY || type == java.sql.Types.LONGVARBINARY || type == java.sql.Types.BLOB
            || (typeName != null && typeName.toUpperCase(Locale.ROOT).matches(".*(BINARY|IMAGE|OLE).*"));
        // Binary and OLE values cannot be compared through JDBC, so they stay out of the predicate.
        // The uniqueness check below still fails closed when only such fields would tell two rows apart.
        if (binary) continue;
        Object value = JSON.fromJson(original.get(column), Object.class);
        if (value == null) predicates.add(quoteIdentifier(column) + " IS NULL");
        else { predicates.add(quoteIdentifier(column) + "=?"); values.add(value); }
      }
    }
    if (predicates.isEmpty()) throw new IllegalArgumentException("No comparable fields were found in " + table + ". Add a primary key, or a text, number, or date field, before editing or deleting this row.");
    String where = String.join(" AND ", predicates);
    boolean autoCommit = connection.getAutoCommit();
    try {
      connection.setAutoCommit(false);
      int matches;
      try (PreparedStatement count = connection.prepareStatement("SELECT COUNT(*) FROM " + table + " WHERE " + where)) {
        for (int i = 0; i < values.size(); i++) count.setObject(i + 1, values.get(i));
        try (ResultSet result = count.executeQuery()) { result.next(); matches = result.getInt(1); }
      }
      if (matches != 1) throw new IllegalStateException(matches == 0
        ? "This keyless record changed or is no longer present. Refresh the datasheet and retry."
        : "This row is indistinguishable from " + (matches - 1) + " other record(s). Add a primary key before editing or deleting it.");

      String sql;
      List<Object> parameters = new ArrayList<>();
      if (action.equals("delete")) sql = "DELETE FROM " + table + " WHERE " + where;
      else {
        JsonObject patch = request.getAsJsonObject("patch");
        if (patch == null || patch.size() == 0) { connection.rollback(); return Map.of("changes", 0); }
        List<String> assignments = new ArrayList<>();
        for (Map.Entry<String, com.google.gson.JsonElement> entry : patch.entrySet()) {
          String column = entry.getKey();
          if (column.equalsIgnoreCase("_rowid_")) continue;
          assignments.add(quoteIdentifier(column) + "=?");
          parameters.add(JSON.fromJson(entry.getValue(), Object.class));
        }
        if (assignments.isEmpty()) { connection.rollback(); return Map.of("changes", 0); }
        sql = "UPDATE " + table + " SET " + String.join(",", assignments) + " WHERE " + where;
      }
      parameters.addAll(values);
      int changes;
      try (PreparedStatement statement = connection.prepareStatement(sql)) {
        for (int i = 0; i < parameters.size(); i++) statement.setObject(i + 1, parameters.get(i));
        changes = statement.executeUpdate();
      }
      if (changes != 1) throw new IllegalStateException("The row changed while the operation was running. No data was saved; refresh and retry.");
      connection.commit();
      return Map.of("changes", changes);
    } catch (Exception error) {
      try { connection.rollback(); } catch (Exception rollbackFailure) { error.addSuppressed(rollbackFailure); }
      throw error;
    } finally {
      connection.setAutoCommit(autoCommit);
    }
  }

  private String quoteIdentifier(String name) {
    if (name == null || name.isEmpty() || name.contains("]")) throw new IllegalArgumentException("Invalid Access identifier: " + name);
    return "[" + name + "]";
  }

  private void close() throws Exception {
    if (connection != null) { connection.close(); connection = null; }
  }
}
