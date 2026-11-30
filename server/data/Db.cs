using Microsoft.Data.Sqlite;

namespace Sumer.Server.Data;

/// <summary>
/// Thin helper around SQLite. Every call opens a short-lived connection;
/// SQLite pooling makes this cheap and keeps the code free of shared state.
/// </summary>
public sealed class Db
{
    private readonly string _connectionString;

    public Db(string databasePath)
    {
        Directory.CreateDirectory(Path.GetDirectoryName(databasePath)!);
        _connectionString = new SqliteConnectionStringBuilder
        {
            DataSource = databasePath,
            ForeignKeys = true,
            Pooling = true,
        }.ToString();

        using var conn = Open();
        using var cmd = conn.CreateCommand();
        cmd.CommandText = "PRAGMA journal_mode=WAL;";
        cmd.ExecuteNonQuery();
    }

    public SqliteConnection Open()
    {
        var conn = new SqliteConnection(_connectionString);
        conn.Open();
        using var cmd = conn.CreateCommand();
        cmd.CommandText = "PRAGMA busy_timeout=5000;";
        cmd.ExecuteNonQuery();
        return conn;
    }

    public int Execute(string sql, params (string Name, object? Value)[] args)
    {
        using var conn = Open();
        using var cmd = Build(conn, sql, args);
        return cmd.ExecuteNonQuery();
    }

    /// <summary>Runs an INSERT and returns the new row id.</summary>
    public long Insert(string sql, params (string Name, object? Value)[] args)
    {
        using var conn = Open();
        using var cmd = Build(conn, sql + "; SELECT last_insert_rowid();", args);
        return Convert.ToInt64(cmd.ExecuteScalar());
    }

    public T? Scalar<T>(string sql, params (string Name, object? Value)[] args)
    {
        using var conn = Open();
        using var cmd = Build(conn, sql, args);
        var value = cmd.ExecuteScalar();
        if (value is null || value is DBNull) return default;
        var target = Nullable.GetUnderlyingType(typeof(T)) ?? typeof(T);
        return (T)Convert.ChangeType(value, target);
    }

    /// <summary>Returns rows as dictionaries keyed by column alias (ready for JSON).</summary>
    public List<Dictionary<string, object?>> Query(string sql, params (string Name, object? Value)[] args)
    {
        using var conn = Open();
        using var cmd = Build(conn, sql, args);
        using var reader = cmd.ExecuteReader();
        var rows = new List<Dictionary<string, object?>>();
        while (reader.Read())
        {
            var row = new Dictionary<string, object?>(reader.FieldCount);
            for (var i = 0; i < reader.FieldCount; i++)
            {
                row[reader.GetName(i)] = reader.IsDBNull(i) ? null : reader.GetValue(i);
            }
            rows.Add(row);
        }
        return rows;
    }

    public Dictionary<string, object?>? QuerySingle(string sql, params (string Name, object? Value)[] args)
        => Query(sql, args).FirstOrDefault();

    public void Transaction(Action<SqliteConnection, SqliteTransaction> work)
    {
        using var conn = Open();
        using var tx = conn.BeginTransaction();
        work(conn, tx);
        tx.Commit();
    }

    public static SqliteCommand Build(SqliteConnection conn, string sql, (string Name, object? Value)[] args, SqliteTransaction? tx = null)
    {
        var cmd = conn.CreateCommand();
        cmd.CommandText = sql;
        cmd.Transaction = tx;
        foreach (var (name, value) in args)
        {
            cmd.Parameters.AddWithValue(name.StartsWith('$') ? name : "$" + name, value ?? DBNull.Value);
        }
        return cmd;
    }
}
