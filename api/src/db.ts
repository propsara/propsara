import { mkdirSync } from "node:fs";
import pg from "pg";

/** Queries on one connection: what a transaction's callback gets. */
export interface Tx {
  query<T = any>(text: string, params?: unknown[]): Promise<{ rows: T[] }>;
  exec(sql: string): Promise<void>;
}

export interface Db extends Tx {
  /**
   * Runs `fn` in a transaction: every query on `tx` uses the same connection, between BEGIN and COMMIT,
   * and everything is rolled back if `fn` throws. Use this instead of separate db.query("BEGIN") and
   * db.query("COMMIT") calls, which a connection pool may run on different connections.
   */
  transaction<T>(fn: (tx: Tx) => Promise<T>): Promise<T>;
  close(): Promise<void>;
}

/** Neon/Postgres when a URL is given, otherwise embedded Postgres (PGlite). */
export async function openDb(databaseUrl?: string, dataDir?: string): Promise<Db> {
  if (databaseUrl) {
    const pool = new pg.Pool({ connectionString: databaseUrl, max: process.env.VERCEL ? 3 : 10 });
    return {
      query: (text, params) => pool.query(text, params as any[]) as any,
      exec: async (sql) => void (await pool.query(sql)),
      transaction: async (fn) => {
        const client = await pool.connect();
        let broken: Error | undefined;
        try {
          await client.query("BEGIN");
          const out = await fn({
            query: (text, params) => client.query(text, params as any[]) as any,
            exec: async (sql) => void (await client.query(sql)),
          });
          await client.query("COMMIT");
          return out;
        } catch (e) {
          // If even the rollback fails, the connection is unusable: release it as broken so the pool discards it.
          try { await client.query("ROLLBACK"); } catch (r) { broken = r as Error; }
          throw e;
        } finally {
          client.release(broken);
        }
      },
      close: () => pool.end(),
    };
  }
  // Loaded lazily so the deployed (Postgres-only) bundle never pulls in the embedded database.
  const { PGlite } = await import("@electric-sql/pglite");
  if (dataDir) mkdirSync(dataDir, { recursive: true });
  const lite = new PGlite(dataDir);
  await lite.waitReady;
  return {
    query: (text, params) => lite.query(text, params as any[]) as any,
    exec: async (sql) => void (await lite.exec(sql)),
    transaction: (fn) => lite.transaction((tx) => fn({
      query: (text, params) => tx.query(text, params as any[]) as any,
      exec: async (sql) => void (await tx.exec(sql)),
    })),
    close: () => lite.close(),
  };
}
