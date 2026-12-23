import { drizzle, type NodePgDatabase } from "drizzle-orm/node-postgres";
import pg from "pg";
import * as schema from "./schema";

const g = globalThis as unknown as { ccrPool?: pg.Pool };

export function pool(): pg.Pool {
  if (!g.ccrPool) {
    if (!process.env.DATABASE_URL) throw new Error("DATABASE_URL is not set.");
    g.ccrPool = new pg.Pool({
      connectionString: process.env.DATABASE_URL,
      max: Number(process.env.DATABASE_POOL_MAX ?? 10),
      ssl: process.env.DATABASE_SSL === "true" ? { rejectUnauthorized: true } : undefined,
    });
    g.ccrPool.on("error", (e) => console.error("Database connection error:", e.message));
  }
  return g.ccrPool;
}

let instance: NodePgDatabase<typeof schema> | undefined;
/** Connects on first use, so `next build` does not need a database. */
export const db = new Proxy({} as NodePgDatabase<typeof schema>, {
  get(_t, prop) {
    instance ??= drizzle(pool(), { schema });
    const v = Reflect.get(instance, prop);
    return typeof v === "function" ? v.bind(instance) : v;
  },
});
export type Tx = Parameters<Parameters<NodePgDatabase<typeof schema>["transaction"]>[0]>[0];
export type Db = NodePgDatabase<typeof schema> | Tx;
export * from "./schema";
