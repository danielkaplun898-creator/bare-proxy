import { drizzle, type NodePgDatabase } from "drizzle-orm/node-postgres";
import { Pool } from "pg";

const databaseUrl = process.env.DATABASE_URL;

const globalForDb = globalThis as typeof globalThis & {
  __arenaNextJsPostgresqlPool?: Pool;
};

export const pool = databaseUrl
  ? globalForDb.__arenaNextJsPostgresqlPool ?? new Pool({ connectionString: databaseUrl })
  : null;

if (process.env.NODE_ENV !== "production" && pool) {
  globalForDb.__arenaNextJsPostgresqlPool = pool;
}

/**
 * `null` when DATABASE_URL is not configured. In that mode the app falls back to
 * an in-process history store so it can be deployed anywhere with zero setup.
 */
export const db: NodePgDatabase<Record<string, never>> | null = pool ? drizzle(pool) : null;
