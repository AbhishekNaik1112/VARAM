import type { D1Database, D1DatabaseSession } from '@cloudflare/workers-types';
import { DatabaseSync, type SQLInputValue } from 'node:sqlite';

function toSqlParams(values: unknown[]): SQLInputValue[] {
  return values.map((v) => {
    if (v === undefined) {
      throw new TypeError('D1 bind() does not accept undefined values');
    }
    if (v === null || typeof v === 'string' || typeof v === 'number' || typeof v === 'bigint') {
      return v;
    }
    if (typeof v === 'boolean') {
      return v ? 1 : 0;
    }
    if (v instanceof Uint8Array) {
      return v;
    }
    return JSON.stringify(v);
  });
}

class SqliteD1PreparedStatement {
  private readonly db: DatabaseSync;
  private readonly sql: string;
  private readonly params: unknown[];

  constructor(db: DatabaseSync, sql: string, params: unknown[] = []) {
    this.db = db;
    this.sql = sql;
    this.params = params;
  }

  bind(...values: unknown[]): SqliteD1PreparedStatement {
    return new SqliteD1PreparedStatement(this.db, this.sql, values);
  }

  async first<T = Record<string, unknown>>(colName?: string): Promise<T | null> {
    const stmt = this.db.prepare(this.sql);
    const row = stmt.get(...toSqlParams(this.params)) as Record<string, unknown> | undefined;
    if (!row) {
      return null;
    }
    if (colName !== undefined) {
      return (row[colName] as T) ?? null;
    }
    return row as T;
  }

  async all<T = Record<string, unknown>>(): Promise<{
    results: T[];
    success: true;
    meta: Record<string, unknown>;
  }> {
    const stmt = this.db.prepare(this.sql);
    const results = stmt.all(...toSqlParams(this.params)) as T[];
    return {
      results,
      success: true,
      meta: { changes: 0, duration: 0 },
    };
  }

  async run(): Promise<{
    results: unknown[];
    success: true;
    meta: { changes: number; last_row_id: number };
  }> {
    const stmt = this.db.prepare(this.sql);
    const res = stmt.run(...toSqlParams(this.params));
    return {
      results: [],
      success: true,
      meta: {
        changes: Number(res.changes),
        last_row_id: Number(res.lastInsertRowid),
      },
    };
  }

  async raw<T = unknown[]>(options?: { columnNames?: boolean }): Promise<T[]> {
    const stmt = this.db.prepare(this.sql);
    const rows = stmt.all(...toSqlParams(this.params)) as Record<string, unknown>[];
    if (rows.length === 0) {
      return [];
    }
    const cols = Object.keys(rows[0]!);
    const matrix = rows.map((row) => cols.map((c) => row[c]));
    if (options?.columnNames) {
      return [cols as unknown as T, ...(matrix as unknown as T[])];
    }
    return matrix as unknown as T[];
  }
}

export function createInMemoryD1(): D1Database & { close: () => void } {
  const sqlite = new DatabaseSync(':memory:');
  sqlite.exec('PRAGMA foreign_keys = ON;');

  const d1 = {
    prepare(query: string) {
      return new SqliteD1PreparedStatement(sqlite, query);
    },
    async batch(statements: SqliteD1PreparedStatement[]) {
      sqlite.exec('BEGIN;');
      try {
        const out = [];
        for (const stmt of statements) {
          out.push(await stmt.all());
        }
        sqlite.exec('COMMIT;');
        return out;
      } catch (err) {
        sqlite.exec('ROLLBACK;');
        throw err;
      }
    },
    async exec(query: string) {
      sqlite.exec(query);
      return { count: 1, duration: 0 };
    },
    async dump() {
      return new ArrayBuffer(0);
    },
    withSession() {
      return d1 as unknown as D1DatabaseSession;
    },
    close() {
      sqlite.close();
    },
  };

  return d1 as unknown as D1Database & { close: () => void };
}
