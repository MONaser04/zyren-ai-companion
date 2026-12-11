/**
 * Real SQLite-backed D1Database test harness using Node's native `node:sqlite`!
 * Runs the EXACT production `migrations/0001_init.sql` (including real FTS5 `porter unicode61`,
 * 3 SQLite sync triggers, JSON1 `CHECK(json_valid(...))`, `ON CONFLICT DO NOTHING`, and BLOBs).
 */

import { readdirSync, readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { resolve } from "node:path";

class SqlitePreparedStatement {
  private bound: unknown[] = [];

  constructor(
    private readonly db: DatabaseSync,
    private readonly sql: string
  ) {}

  bind(...values: unknown[]): this {
    this.bound = values.map((v) => {
      if (v === undefined) return null;
      if (v instanceof Uint8Array) return v;
      if (v instanceof ArrayBuffer) return new Uint8Array(v);
      return v;
    });
    return this;
  }

  private execRun() {
    const stmt = this.db.prepare(this.sql);
    const info = stmt.run(...(this.bound as never[]));
    const changes = Number(info.changes ?? 0);
    return {
      success: true,
      results: [],
      meta: {
        duration: 0.1,
        changes,
        rows_written: changes,
        rows_read: 0,
        changed_db: changes > 0,
        last_row_id: Number(info.lastInsertRowid ?? 0),
        size_after: 0,
      },
    };
  }

  async run() {
    return this.execRun();
  }

  async all<T = Record<string, unknown>>() {
    const stmt = this.db.prepare(this.sql);
    const rows = stmt.all(...(this.bound as never[])) as T[];
    return {
      success: true,
      results: rows,
      meta: {
        duration: 0.1,
        changes: 0,
        rows_written: 0,
        rows_read: rows.length,
        changed_db: false,
        last_row_id: 0,
        size_after: 0,
      },
    };
  }

  async first<T = Record<string, unknown>>(colName?: string): Promise<T | null> {
    const stmt = this.db.prepare(this.sql);
    const row = stmt.get(...(this.bound as never[])) as Record<string, unknown> | undefined;
    if (!row) return null;
    if (colName) return (row[colName] as T) ?? null;
    return row as T;
  }
}

export function createRealSqliteD1(): { db: D1Database; raw: DatabaseSync } {
  const raw = new DatabaseSync(":memory:");
  const migrationsDir = resolve(process.cwd(), "migrations");
  const files = readdirSync(migrationsDir)
    .filter((f) => f.endsWith(".sql"))
    .sort();
  for (const file of files) {
    raw.exec(readFileSync(resolve(migrationsDir, file), "utf-8"));
  }

  const d1 = {
    prepare(sql: string) {
      return new SqlitePreparedStatement(raw, sql);
    },
    async batch(statements: SqlitePreparedStatement[]) {
      raw.exec("BEGIN");
      try {
        const results = [];
        for (const s of statements) {
          results.push(await s.run());
        }
        raw.exec("COMMIT");
        return results;
      } catch (err) {
        raw.exec("ROLLBACK");
        throw err;
      }
    },
    async exec(sql: string) {
      raw.exec(sql);
      return { count: 1, duration: 0.1 };
    },
  } as unknown as D1Database;

  return { db: d1, raw };
}
