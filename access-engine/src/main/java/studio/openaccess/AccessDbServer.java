package studio.openaccess;

import com.google.gson.Gson;
import com.google.gson.GsonBuilder;
import com.google.gson.JsonObject;
import com.google.gson.JsonParser;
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
import java.util.Map;

/** Line-oriented JDBC bridge. Each request and response is one JSON object. */
public final class AccessDbServer {
  private static final Gson JSON = new GsonBuilder().serializeNulls().create();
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
    if (op.equals("page")) return page(request);
    if (op.equals("insertBatch")) return insertBatch(request);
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
        fields.add(field);
      }
    }
    return fields;
  }

  private String accessType(int type, String name) {
    if (name != null && name.toUpperCase().contains("COUNTER")) return "AutoNumber";
    switch (type) {
      case java.sql.Types.BOOLEAN: case java.sql.Types.BIT: return "Yes/No";
      case java.sql.Types.DATE: case java.sql.Types.TIMESTAMP: return "Date/Time";
      case java.sql.Types.INTEGER: case java.sql.Types.BIGINT: return "Number";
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
        while (result.next() && values.size() < 100000) {
          Map<String, Object> row = new LinkedHashMap<>();
          for (int i = 1; i <= meta.getColumnCount(); i++) {
            Object value = result.getObject(i);
            if (value instanceof byte[]) value = Base64.getEncoder().encodeToString((byte[]) value);
            else if (value instanceof java.sql.Timestamp || value instanceof java.sql.Date) value = value.toString();
            row.put(columns.get(i - 1), value);
          }
          values.add(row);
        }
        return Map.of("kind", "rows", "columns", columns, "rows", values);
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
            Object value = result.getObject(i);
            if (value instanceof byte[]) value = Base64.getEncoder().encodeToString((byte[]) value);
            else if (value instanceof java.sql.Timestamp || value instanceof java.sql.Date) value = value.toString();
            row.put(columns.get(i - 1), value);
          }
          values.add(row);
        }
        return Map.of("kind", "rows", "columns", columns, "rows", values, "total", total);
      }
    }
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

  private String quoteIdentifier(String name) {
    if (name == null || name.isEmpty() || name.contains("]")) throw new IllegalArgumentException("Invalid Access identifier: " + name);
    return "[" + name + "]";
  }

  private void close() throws Exception {
    if (connection != null) { connection.close(); connection = null; }
  }
}
